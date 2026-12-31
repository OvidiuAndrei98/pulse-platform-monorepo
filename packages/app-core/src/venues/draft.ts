import type { Design } from '../maps/venues';
import { geometryError } from '../maps/venueGeometry';
import { message, type Control, type Transport, type Workspace } from './domain';
import { VenueStudio, type SaveAction, type ViewState } from './studio';

type Snapshot = { revision: number; design?: Design; view: ViewState };
type Pending = { revision: number; design: Design; key: string };
type Decision = { action: SaveAction | 'leave'; version?: number };

// A session is scoped to one authenticated membership and one address revision.
// Neither a camera move nor a view transition schedules a model write.
export class DraftSession {
  readonly editor: VenueStudio;
  private last: Design;
  private timer = 0;
  private local: string;
  private pending?: Pending;
  private recovery?: Snapshot;
  private decision?: Decision;
  private storeQueue: Promise<void> = Promise.resolve();
  private conflict = false;
  private closed = false;
  private localFailed = false;
  private error = '';
  private sending = false;
  constructor(
    private api: Transport,
    private ro: boolean,
    uid: string,
    private space: Workspace,
    private emit: () => void,
    private defer: (work: () => void, ms: number) => void,
    private close: (action: 'leave' | 'reload' | 'forbidden' | 'public') => void,
  ) {
    this.local = ['studio-venue-v2', uid, space.venue.id, space.venue.locationRevision].join(':');
    this.editor = new VenueStudio(
      space,
      this.changed,
      (action, version) => this.ask(action, version),
      () => this.back(),
    );
    this.last = this.editor.design;
    void this.read();
  }
  private t = (ro: string, en: string) => (this.ro ? ro : en);
  get dirty() {
    return this.editor.dirty || !!this.pending || !!this.recovery;
  }
  get busy() {
    return this.sending;
  }
  get needsBackGuard() {
    const { expanded, mode, design } = this.editor;
    return (
      this.sending ||
      this.locked ||
      this.dirty ||
      expanded ||
      this.editor.hasSelection ||
      (mode !== 'inspect' && (mode !== 'select' || !!design.footprint.length))
    );
  }
  private comparing = false;
  private compareError = '';
  private published?: Design;

  private async compare() {
    this.compareError = '';
    this.comparing = true;
    this.emit();
    try {
      const current = await this.api.public(this.space.venue.id);
      if (this.closed || !this.comparing) return;
      if (current.design && current.locationRevision === this.space.venue.locationRevision) {
        this.published = current.design;
      } else {
        this.comparing = false;
        this.compareError = this.t('Modelul nu mai este public.', 'The model is no longer public.');
      }
    } catch (error) {
      if (this.closed || !this.comparing) return;
      this.comparing = false;
      this.compareError = message(error, this.ro);
    }
    this.emit();
  }

  get locked() {
    return !!(this.recovery || this.decision || this.conflict || this.comparing);
  }
  get status() {
    if (this.error || this.conflict || this.localFailed) return this.t('Nesalvat', 'Unsaved');
    if (this.sending) return this.t('Salvare…', 'Saving…');
    if (this.dirty) return this.t('Schiță locală', 'Local draft');
    return this.space.designRevision ? this.t('Schiță salvată', 'Draft saved') : this.t('Schiță', 'Draft');
  }
  private async read() {
    try {
      const json = await this.api.drafts?.read(this.local);
      if (!json || this.closed || this.editor.dirty) return;
      const snapshot: Snapshot = JSON.parse(json);
      if (snapshot.design) {
        const a = snapshot.design.anchor,
          v = this.space.venue;
        if (
          !a ||
          a.latitude !== v.latitude ||
          a.longitude !== v.longitude ||
          a.locationRevision !== v.locationRevision ||
          geometryError(snapshot.design)
        )
          return;
        this.recovery = snapshot;
      } else if (snapshot.revision === this.space.designRevision) this.editor.restoreView(snapshot.view);
      this.emit();
    } catch {
      this.localFailed = true;
      this.emit();
    }
  }
  checkpoint() {
    if (this.recovery || this.closed || !this.api.drafts) return;
    const snapshot: Snapshot = {
      revision: this.space.designRevision,
      design: this.dirty ? this.editor.design : undefined,
      view: this.editor.view,
    };
    this.store(JSON.stringify(snapshot));
  }
  private store(value: string | null) {
    this.storeQueue = this.storeQueue
      .then(() => this.api.drafts?.write(this.local, value))
      .catch(() => {
        this.localFailed = true;
        if (!this.closed) this.emit();
      });
  }
  dispose(revoke = false) {
    if (this.closed) return;
    if (revoke) this.store(null);
    else this.checkpoint();
    this.closed = true;
    this.timer++;
  }
  changed = () => {
    if (this.closed) return;
    if (this.editor.design !== this.last) {
      this.last = this.editor.design;
      this.checkpoint();
      const token = ++this.timer;
      this.defer(() => {
        if (
          token === this.timer &&
          !this.closed &&
          !this.locked &&
          !this.error &&
          !this.sending &&
          this.editor.dirty
        )
          void this.flush();
      }, 1200);
    }
    this.emit();
  };
  private ask(action: SaveAction, version?: number) {
    if (this.locked || this.sending) return;
    if (action === 'draft') {
      void this.flush();
      return;
    }
    this.decision = { action, version };
    this.emit();
  }
  back() {
    if (this.comparing) {
      this.comparing = false;
      this.published = undefined;
      this.emit();
      return;
    }
    if (this.sending && this.decision) return;
    if (this.decision) {
      this.decision = undefined;
      this.finalKey = undefined;
      this.emit();
      return;
    }
    if (!this.locked && this.editor.cancelMode()) return;
    if (this.dirty && !this.recovery) {
      this.decision = { action: 'leave' };
      this.emit();
      return;
    }
    this.close('leave');
  }
  revalidate(updated: Workspace) {
    if (this.closed) return;
    if (this.space.designRevision !== updated.designRevision && !this.sending) {
      if (!this.dirty) {
        this.close('reload');
        return;
      }
      this.conflict = true;
      this.checkpoint();
      this.emit();
    }
  }
  private async flush(final?: Decision) {
    if (this.closed || this.sending || this.conflict || this.recovery) return;
    this.sending = true;
    this.error = '';
    this.emit();
    try {
      while (!this.closed && (this.pending || this.editor.dirty)) {
        const request = (this.pending ??= {
          key: this.api.uuid(),
          revision: this.space.designRevision,
          design: this.editor.design,
        });
        const result = await this.api.change(
          {
            action: 'draft',
            venueId: this.space.venue.id,
            revision: request.revision,
            design: request.design,
            designSchemaVersion: 3,
            idempotencyKey: request.key,
          },
          false,
        );
        if (this.closed) return;
        this.pending = undefined;
        this.space.designRevision = result.revision;
        this.space.draft = request.design;
        this.editor.dirty = request.design !== this.editor.design;
        this.checkpoint();
      }
      if (!final || this.closed) return;
      if (final.action === 'leave') {
        this.close('leave');
        return;
      }
      const action = final.action;
      const result = await this.api.change(
        {
          action,
          venueId: this.space.venue.id,
          revision: this.space.designRevision,
          designSchemaVersion: 3,
          version: final.version,
          design: action === 'publish' ? this.editor.design : undefined,
          idempotencyKey: (this.finalKey ??= this.api.uuid()),
        },
        false,
      );
      if (this.closed) return;
      this.space.designRevision = result.revision;
      this.api.invalidate?.();
      this.store(null);
      this.close(action === 'unpublish' ? 'reload' : 'public');
    } catch (error) {
      if (this.closed) return;
      const status = Number((error as { status?: number })?.status);
      if ([403, 404].includes(status)) {
        this.dispose(true);
        this.close('forbidden');
        return;
      }
      if (status === 409 || String(error).includes('CONFLICT')) this.conflict = true;
      if (status === 400 || status === 422) {
        this.pending = undefined;
        this.finalKey = undefined;
        this.decision = undefined;
      }
      this.error = message(error, this.ro);
      this.checkpoint();
    } finally {
      this.sending = false;
      if (!this.closed) this.emit();
    }
  }
  private finalKey?: string;
  footer(): Control | undefined {
    if (this.locked || !this.editor.design.footprint.length) return;
    const designer = this.space.role === 'designer',
      review = this.editor.tab === 4;
    if (review && !designer && !this.editor.canPublish) return;
    const text = designer
      ? this.t('Salvează schița', 'Save draft')
      : review
        ? this.t('Publică modelul', 'Publish model')
        : this.t('Verifică și publică', 'Review and publish');
    return { kind: 'action', text, press: () => this.editor.primary() };
  }
  controls() {
    const t = this.t,
      items: Control[] = [];
    const row = (text: string, press: () => void) => items.push({ kind: 'row', text, press });
    const hint = (text: string) => items.push({ kind: 'hint', text });
    if (this.localFailed)
      hint(
        t(
          'Copierea locală a eșuat. Salvează înainte să închizi.',
          'Local storage unavailable. Save before closing.',
        ),
      );
    if (this.compareError && this.editor.tab === 4) items.push({ kind: 'warning', text: this.compareError });
    if (this.error) items.push({ kind: 'warning', text: this.error });
    const recovery = this.recovery,
      decision = this.decision;
    if (recovery) {
      hint(
        recovery.revision === this.space.designRevision
          ? t('Ai o schiță locală nesalvată.', 'You have an unsaved draft.')
          : t(
              'Versiunea serverului s-a schimbat. Verifică înainte de salvare.',
              'The server version changed. Review before saving.',
            ),
      );
      row(t('Recuperează pentru editare', 'Recover for editing'), () => {
        this.recovery = undefined;
        this.editor.design = recovery.design!;
        this.editor.dirty = true;
        this.editor.restoreView(recovery.view);
        this.last = this.editor.design;
        this.checkpoint();
        this.emit();
      });
      row(t('Renunță la copia locală', 'Discard local copy'), () => {
        this.recovery = undefined;
        this.store(null);
        this.emit();
      });
    } else if (this.conflict) {
      hint(
        t(
          'Există o versiune mai nouă. Copia locală este păstrată.',
          'A newer version exists. Your local copy is retained.',
        ),
      );
      row(t('Reîncarcă și compară versiunile', 'Reload to review versions'), () => this.close('reload'));
      row(t('Renunță la copia locală', 'Discard local copy'), () => {
        this.dispose(true);
        this.close('reload');
      });
    } else if (this.comparing) {
      if (this.published) {
        const preview = this.editor.controls(this.ro).find((c) => c.kind === 'preview');
        if (preview?.kind === 'preview') {
          const { spec, onAction } = preview.preview;
          items.push({
            kind: 'preview',
            preview: {
              spec: { ...spec, session:undefined,design: this.published, mode: 'visit', cut:false,interior:false,canUndo: false, canRedo: false },
              onAction,
            },
          });
        }
        hint(t('Versiune publicată v', 'Published version v') + this.space.venue.designVersion);
      } else hint(t('Se încarcă modelul public…', 'Loading public model…'));
      row(t('Revino la schiță', 'Back to draft'), () => this.back());
    } else if (decision) {
      const leave = decision.action === 'leave';
      hint(
        leave
          ? t('Ai modificări nesalvate.', 'You have unsaved changes.')
          : decision.action === 'restore'
            ? t('Republici versiunea ', 'Republish version ') + decision.version + '?'
            : decision.action === 'unpublish'
              ? t('Retragi modelul public? Pinul rămâne.', 'Unpublish model and keep the pin?')
              : t('Publici această versiune pe hartă?', 'Publish this version to the map?'),
      );
      row(leave ? t('Salvează și ieși', 'Save and exit') : t('Confirmă', 'Confirm'), () => {
        void this.flush(decision);
      });
      if (!this.sending)
        row(t('Continuă editarea', 'Keep editing'), () => {
          this.decision = undefined;
          this.finalKey = undefined;
          this.emit();
        });
      if (leave && !this.sending)
        row(t('Renunță', 'Discard'), () => {
          this.dispose(true);
          this.close('leave');
        });
    } else {
      if (this.error) row(t('Reîncearcă salvarea', 'Retry save'), () => void this.flush());
      items.push(...this.editor.controls(this.ro));
      if (this.editor.tab === 4 && this.space.venue.designVersion) {
        row(
          t('Compară cu versiunea publicată v', 'Compare with published version v') +
            this.space.venue.designVersion,
          () => void this.compare(),
        );
      }
    }
    return items;
  }
}
