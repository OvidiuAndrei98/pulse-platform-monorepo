import type { components } from '@packages/api-client/schema';
import type { Review, Venue } from '../venues/domain';
import { idOK } from './console';

type Change = components['schemas']['VenueReview'];
type VenueCase = components['schemas']['VenueCase'];
type Cases = { items: VenueCase[]; nextCursor?: string };
type Action = Exclude<Change['action'], 'editorial'>;
type Queue = { items: Review[]; nextCursor?: string };
export type ReviewAPI = {
  list: (status: string, city: string, cursor?: string) => Promise<Queue>;
  cases?: (cursor?: string) => Promise<Cases>;
  candidates: (name: string) => Promise<{ items: Venue[] }>;
  decide: (change: Change) => Promise<unknown>;
  uuid: () => string;
};
type Button = { label: string; press: () => void; primary?: boolean; danger?: boolean };
export type ReviewBlock =
  | { kind: 'title' | 'note' | 'error' | 'success' | 'empty'; text: string }
  | { kind: 'tabs'; tabs: Button[]; selected: number }
  | { kind: 'facts'; values: [string, string][] }
  | { kind: 'row'; name: string; status: string; note: string; detail: string; press: () => void }
  | { kind: 'input'; label: string; value: string; change: (value: string) => void }
  | { kind: 'filter'; label: string; value: string; change: (value: string) => void; apply: Button }
  | { kind: 'buttons'; buttons: Button[] };

const statuses = ['pending', 'needs_info', 'approved', 'rejected', 'conflict', 'withdrawn', ''] as const;
const labels: Record<string, [string, string]> = {
  confirm_location: ['Confirmă locația', 'Confirm location'],
  deny_location: ['Refuză locația', 'Deny location'],
  decline: ['Refuz', 'Declined'],
  dispute: ['Contestare', 'Dispute'],
  appeal: ['Reverificare', 'Review requested'],
  accept_once: ['Confirmare ediție', 'Edition confirmed'],
  accept_partner: ['Parteneriat', 'Partnership'],
  pending: ['În așteptare', 'Pending'],
  needs_info: ['Informații solicitate', 'More info requested'],
  approved: ['Aprobate', 'Approved'],
  rejected: ['Respinse', 'Rejected'],
  conflict: ['Conflict', 'Conflict'],
  withdrawn: ['Retrase', 'Withdrawn'],
  '': ['Toate', 'All'],
  new: ['Club nou', 'New club'],
  ownership: ['Proprietate contestată', 'Ownership dispute'],
  claim: ['Revendicare', 'Claim'],
  location: ['Schimbare adresă', 'Address change'],
  approve: ['Aprobă', 'Approve'],
  reject: ['Respinge', 'Reject'],
  attach: ['Solicită reconfirmarea', 'Request reconfirmation'],
  suspend: ['Suspendă', 'Suspend'],
  restore: ['Reactivează', 'Restore'],
  archive: ['Arhivează', 'Archive'],
};
const address = (p: Review['proposal']) => [p.address, p.city, p.floor].filter(Boolean).join(' · ');

// Only mounted behind the verified Admin session. The queue is independent of the personal club account.
export class VenueReviews {
  private version = 0;
  private listeners = new Set<() => void>();
  private generation = 0;
  private queue?: Queue;
  private disputes?: Cases;
  private selectedCase?: VenueCase;
  private status: string = 'pending';
  private city = '';
  private draftCity = '';
  private fields: Record<string, string> = {};
  private selected?: Review;
  private matches: Venue[] = [];
  private matchError = false;
  private manage = false;
  private confirmation?: { body: Change; title: string };
  private error = '';
  private notice = '';
  private retry = false;
  busy = false;
  constructor(
    private api: ReviewAPI,
    private ro: boolean,
    private username: string,
  ) {}
  private t = (ro: string, en: string) => (this.ro ? ro : en);
  private label = (key: string) => labels[key]?.[this.ro ? 0 : 1] ?? key;
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };
  snapshot = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((cb) => cb());
  }
  get screen() {
    return this.confirmation
      ? 'confirm'
      : this.selected || this.selectedCase
        ? 'review'
        : this.manage
          ? 'manage'
          : 'list';
  }
  stop = () => {
    this.generation++;
    this.busy = false;
  };
  private resetDetail() {
    this.confirmation = undefined;
    this.selected = undefined;
    this.selectedCase = undefined;
    this.manage = false;
    this.fields = {};
    this.matches = [];
    this.matchError = false;
    this.error = '';
    this.retry = false;
  }
  back = () => {
    if (this.busy) return;
    if (this.confirmation) {
      this.confirmation = undefined;
      this.error = '';
    } else {
      this.generation++;
      this.resetDetail();
    }
    this.emit();
  };
  private failed(e: unknown, write: boolean) {
    const t = this.t;
    const status = (e as { status?: number })?.status;
    const code = String(e instanceof Error ? e.message : e);
    if (status === 403 || status === 401 || status === 404 || status === 409 || !write) {
      this.resetDetail();
      this.queue = undefined;
      this.disputes = undefined;
      this.retry = true;
    }
    if (/VENUE_REAUTH|ADMIN_REAUTH|ADMIN_MFA_REQUIRED/.test(code) || status === 401)
      this.error = t(
        'Autentifică-te din nou pentru a verifica cererea.',
        'Sign in again before reviewing the request.',
      );
    else if (code.includes('preview proxy'))
      this.error = t(
        'Serverul local Expo nu acceptă încă această rută. Repornește Metro.',
        'The local Expo server does not support this route yet. Restart Metro.',
      );
    else if (status === 403 && write && code.includes('VENUE_FORBIDDEN'))
      this.error = t(
        'Decizia a fost refuzată. Verifică rolul Owner și legătura contului cu acest club.',
        'Decision denied. Check your Owner role and whether this account is linked to the club.',
      );
    else if (status === 403)
      this.error = t(
        'Accesul la verificările de club a fost refuzat. Verifică permisiunile din Admin.',
        'Club review access denied. Check your Admin permissions.',
      );
    else if (code.includes('VENUE_OWNER_EXISTS'))
      this.error = t(
        'Clubul are deja un proprietar. Verifică revendicarea.',
        'This club already has an owner. Check the claim.',
      );
    else if (status === 409)
      this.error = t(
        'Cererea s-a schimbat sau nu mai poate fi procesată. Reîncarcă lista.',
        'The request changed or is no longer available. Reload the list.',
      );
    else if (!write) this.error = t('Nu am putut încărca cererile de club.', 'Could not load club requests.');
    else if (status === 400)
      this.error = t('Verifică mesajul și datele introduse.', 'Check your message and the submitted fields.');
    else
      this.error = t(
        'Decizia nu a fost confirmată. Verifică lista înainte de a reîncerca.',
        'Decision not confirmed. Check the list before trying again.',
      );
  }
  load = async (status = this.status, city = this.city, cursor?: string, notice = '') => {
    if (this.busy) return;
    const epoch = ++this.generation;
    this.busy = true;
    this.resetDetail();
    this.notice = notice;
    this.status = status;
    this.city = this.draftCity = city;
    if (!cursor) {
      this.queue = undefined;
      this.disputes = undefined;
    }
    this.emit();
    try {
      if (status === 'cases' && this.api.cases) {
        const data = await this.api.cases(cursor);
        if (epoch !== this.generation) return;
        if (!Array.isArray(data?.items)) throw Error('INVALID_QUEUE');
        this.disputes =
          cursor && this.disputes ? { ...data, items: [...this.disputes.items, ...data.items] } : data;
        return;
      }
      const data = await this.api.list(status, city, cursor);
      if (epoch !== this.generation) return;
      if (!Array.isArray(data?.items)) throw Error('INVALID_QUEUE');
      this.queue = cursor && this.queue ? { ...data, items: [...this.queue.items, ...data.items] } : data;
    } catch (e) {
      if (epoch === this.generation) this.failed(e, false);
    } finally {
      if (epoch === this.generation) {
        this.busy = false;
        this.emit();
      }
    }
  };
  private async open(row: Review) {
    if (this.busy) return;
    const epoch = ++this.generation;
    this.resetDetail();
    this.notice = '';
    this.selected = row;
    this.emit();
    if (row.status !== 'pending' || row.kind !== 'new' || this.own(row)) return;
    try {
      const data = await this.api.candidates(row.proposal.name);
      if (epoch !== this.generation) return;
      this.matches = data.items.filter((v) => v.status === 'unclaimed');
    } catch {
      if (epoch !== this.generation) return;
      this.matchError = true;
    }
    this.emit();
  }
  private own(row: Review) {
    return row.applicant === this.username;
  }
  private ask(action: Action, venue?: Venue) {
    if (this.busy || this.confirmation) return;
    const row = this.selected;
    if (row && (this.own(row) || row.status !== 'pending')) return;
    const t = this.t;
    const reason =
      this.fields.reason?.trim() ||
      (action === 'approve' ? t('Cererea a fost aprobată.', 'Your request has been approved.') : '');
    if (!reason) {
      this.error = t('Completează motivul deciziei.', 'Enter a reason for this decision.');
      this.emit();
      return;
    }
    const dispute = this.selectedCase;
    const id = this.manage ? this.fields.id?.trim() : (venue?.id ?? row?.venueId ?? dispute?.venueId);
    const revision = this.manage ? Number(this.fields.revision) : (row?.revision ?? dispute?.revision);
    if (this.manage && (!idOK(id) || !Number.isSafeInteger(revision) || !revision || revision < 1)) {
      this.error = t('Verifică ID-ul și revizia clubului.', 'Check the club ID and revision.');
      this.emit();
      return;
    }
    const moderation = action === 'suspend' || action === 'restore' || action === 'archive';
    this.error = '';
    this.confirmation = {
      title: [
        action === 'needs_info' ? t('Solicită informații', 'Request more information') : this.label(action),
        venue?.name ?? row?.proposal.name ?? dispute?.event.title ?? id,
      ].join(' · '),
      body: {
        action,
        reason,
        revision: moderation && !this.manage ? row?.venueRevision : revision,
        id: moderation ? undefined : (row?.id ?? dispute?.id),
        venueId: moderation || action === 'attach' || dispute ? id : undefined,
        internalReason: this.fields.internal?.trim() || undefined,
        idempotencyKey: this.api.uuid(),
      },
    };
    this.emit();
  }
  private async submit() {
    if (!this.confirmation || this.busy) return;
    const epoch = ++this.generation;
    this.busy = true;
    this.error = '';
    this.emit();
    try {
      await this.api.decide(this.confirmation.body);
    } catch (e) {
      if (epoch === this.generation) {
        this.busy = false;
        this.failed(e, true);
        this.emit();
      }
      return;
    }
    if (epoch !== this.generation) return;
    this.busy = false;
    await this.load(this.status, this.city, undefined, this.t('Decizia a fost salvată.', 'Decision saved.'));
  }
  blocks(): ReviewBlock[] {
    const blocks: ReviewBlock[] = [],
      t = this.t;
    const buttons = (...buttons: Button[]) => blocks.push({ kind: 'buttons', buttons });
    const note = (text: string) => blocks.push({ kind: 'note', text });
    const title = (text: string) => blocks.push({ kind: 'title', text });
    const field = (key: string, label: string) =>
      blocks.push({
        kind: 'input',
        label,
        value: this.fields[key] ?? '',
        change: (value) => {
          this.fields[key] = value;
          if (key === 'reason' && value.trim()) this.error = '';
          this.emit();
        },
      });
    const decision = (action: Action): Button => ({
      label:
        action === 'needs_info' ? t('Solicită informații', 'Request more information') : this.label(action),
      press: () => this.ask(action),
      primary: action === 'approve' || action === 'confirm_location',
      danger: ['reject', 'suspend', 'archive', 'deny_location'].includes(action),
    });
    const date = (v: string) =>
      new Date(v).toLocaleString(this.ro ? 'ro-RO' : 'en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    if (this.notice) blocks.push({ kind: 'success', text: this.notice });
    if (this.error) blocks.push({ kind: 'error', text: this.error });
    if (this.retry) {
      buttons({ label: t('Reîncearcă', 'Try again'), press: () => void this.load() });
      return blocks;
    }
    if (this.confirmation) {
      title(this.confirmation.title);
      note(this.confirmation.body.reason);
      buttons(
        { label: t('Confirmă', 'Confirm'), primary: true, press: () => void this.submit() },
        { label: t('Înapoi', 'Back'), press: this.back },
      );
      return blocks;
    }
    const dispute = this.selectedCase;
    if (dispute) {
      buttons({ label: t('Înapoi la cazuri', 'Back to disputes'), press: this.back });
      title(dispute.event.title);
      note([dispute.venueName, date(dispute.event.startTime)].join(' · '));
      blocks.push({
        kind: 'facts',
        values: [
          [t('Organizator', 'Organizer'), dispute.event.organizer],
          [t('Deschis la', 'Opened'), date(dispute.openedAt)],
          [t('Revizie', 'Revision'), String(dispute.revision)],
          [t('Bilete', 'Tickets'), String(dispute.tickets)],
          [t('Motiv', 'Reason'), dispute.reason],
          [t('Reverificare', 'Review requested'), dispute.appealReason ?? ''],
        ],
      });
      for (const h of dispute.history)
        note([date(h.at), this.label(h.action), h.reason].filter(Boolean).join(' · '));
      if (dispute.event.organizer === this.username) {
        note(
          t(
            'Un alt administrator Owner trebuie să verifice ediția ta.',
            'Another Owner must review your event.',
          ),
        );
        return blocks;
      }
      note(
        t(
          'Confirmarea face locația publică. Refuzul păstrează adresa ascunsă. Biletele rămân valabile.',
          'Confirmation makes the location public. Denial keeps it hidden. Tickets stay valid.',
        ),
      );
      field('reason', t('Motiv pentru organizator', 'Reason for organizer'));
      buttons(...(dispute.canConfirm ? [decision('confirm_location')] : []), decision('deny_location'));
      return blocks;
    }
    const row = this.selected;
    if (row || this.manage) buttons({ label: t('Înapoi la cereri', 'Back to requests'), press: this.back });
    if (this.manage) {
      title(t('Administrare prin ID', 'Manage by ID'));
      field('id', t('ID club', 'Club ID'));
      field('revision', t('Revizie', 'Revision'));
      field('reason', t('Motiv', 'Reason'));
      buttons(decision('suspend'), decision('restore'), decision('archive'));
      return blocks;
    }
    if (row) {
      const p = row.proposal;
      title(p.name);
      note([this.label(row.kind), this.label(row.status), date(row.createdAt)].join(' · '));
      blocks.push({
        kind: 'facts',
        values: [
          [t('Adresă', 'Address'), address(p)],
          [t('Categorie', 'Category'), p.category],
          [t('Descriere', 'Description'), p.description ?? ''],
          [t('Acces', 'Directions'), p.directions ?? ''],
          [t('Solicitant', 'Applicant'), row.applicant],
          [t('Rol', 'Role'), row.relation],
          [t('Contact profesional', 'Business contact'), row.contact],
          [t('Canal oficial', 'Official channel'), row.channel],
          [t('ID club', 'Club ID'), row.venueId ?? ''],
          [t('Mesaj', 'Message'), row.reason],
          [t('Notă internă', 'Internal note'), row.internalReason],
        ],
      });
      for (const h of row.history)
        note([date(h.at), this.label(h.action), h.reason].filter(Boolean).join(' · '));
      if (this.own(row)) {
        note(
          t(
            'Un alt administrator Owner trebuie să verifice cererea ta.',
            'Another Owner must review your application.',
          ),
        );
        return blocks;
      }
      const suspended = row.venueId && row.venueRevision && row.venueStatus === 'suspended';
      if (row.status === 'pending' || suspended)
        field('reason', t('Mesaj pentru solicitant', 'Message for applicant'));
      if (row.status === 'pending') {
        field('internal', t('Notă internă (opțional)', 'Internal note (optional)'));
        if (this.matchError) note(t('Nu am putut verifica dublurile.', 'Could not check for duplicates.'));
        if (this.matches.length)
          title(t('Este același club? Solicită reconfirmarea.', 'Same club? Request reconfirmation.'));
        for (const v of this.matches)
          buttons({ label: v.name + ' · ' + address(v), press: () => this.ask('attach', v) });
        buttons(decision('approve'), decision('needs_info'), decision('reject'));
      }
      if (suspended) buttons(decision('restore'), decision('archive'));
      return blocks;
    }
    if (this.api.cases) {
      blocks.push({
        kind: 'tabs',
        tabs: [
          { label: t('Cereri de club', 'Club requests'), press: () => void this.load('pending') },
          { label: t('Locații contestate', 'Location disputes'), press: () => void this.load('cases') },
        ],
        selected: this.status === 'cases' ? 1 : 0,
      });
      if (this.status === 'cases') {
        if (!this.disputes) return blocks;
        buttons({ label: t('Actualizează', 'Refresh'), press: () => void this.load('cases') });
        if (!this.disputes.items.length)
          blocks.push({ kind: 'empty', text: t('Nu sunt cazuri deschise', 'No open disputes') });
        for (const entry of this.disputes.items) {
          blocks.push({
            kind: 'row',
            name: entry.event.title,
            status: entry.urgent ? t('Urgent', 'Urgent') : t('Deschis', 'Open'),
            note: entry.venueName + ' · ' + date(entry.event.startTime),
            detail: [
              entry.tickets + ' ' + t('bilete', 'tickets'),
              t('Deschis la ', 'Opened ') + date(entry.openedAt),
            ].join(' · '),
            press: () => {
              this.resetDetail();
              this.notice = '';
              this.selectedCase = entry;
              this.emit();
            },
          });
        }
        if (this.disputes.nextCursor)
          buttons({
            label: t('Mai multe', 'Load more'),
            press: () => void this.load('cases', '', this.disputes?.nextCursor),
          });
        return blocks;
      }
    }
    blocks.push({
      kind: 'tabs',
      tabs: statuses.map((s) => ({
        label: this.label(s),
        press: () => void this.load(s, this.draftCity.trim()),
      })),
      selected: statuses.findIndex((s) => s === this.status),
    });
    blocks.push({
      kind: 'filter',
      label: t('Oraș', 'City'),
      value: this.draftCity,
      change: (value) => {
        this.draftCity = value;
        this.emit();
      },
      apply: {
        label:
          this.draftCity.trim() !== this.city
            ? t('Aplică filtrul', 'Apply filter')
            : t('Actualizează', 'Refresh'),
        press: () => void this.load(this.status, this.draftCity.trim()),
      },
    });
    if (!this.queue) return blocks;
    if (!this.queue.items.length)
      blocks.push({
        kind: 'empty',
        text:
          this.status === 'pending'
            ? t('Nicio cerere în așteptare', 'No pending requests')
            : t('Nicio cerere pentru filtrul ales', 'No matching requests'),
      });
    for (const entry of this.queue.items)
      blocks.push({
        kind: 'row',
        name: entry.proposal.name,
        status: this.label(entry.status),
        note: address(entry.proposal),
        detail: [this.label(entry.kind), entry.applicant, date(entry.createdAt)].join(' · '),
        press: () => void this.open(entry),
      });
    if (this.queue.nextCursor)
      buttons({
        label: t('Mai multe', 'Load more'),
        press: () => void this.load(this.status, this.city, this.queue?.nextCursor),
      });
    buttons({
      label: t('Administrare prin ID', 'Manage by ID'),
      press: () => {
        this.manage = true;
        this.notice = '';
        this.emit();
      },
    });
    return blocks;
  }
}
