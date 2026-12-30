import { defaultDesign, validDesign } from '../maps/venues';
import { VenueStudio } from './studio';
import {
  pinControl,
  message,
  profileFields,
  readProfile,
  type Account,
  type Claim,
  type Command,
  type Control,
  type Directory,
  type Input,
  type Profile,
  type Public,
  type Review,
  type Transport,
  type Venue,
  type Workspace,
} from './domain';

type Page =
  | 'home'
  | 'public'
  | 'space'
  | 'claim'
  | 'team'
  | 'design'
  | 'profile'
  | 'review'
  | 'organize'
  | 'requests'
  | 'queue'
  | 'confirm';
export class ClubFlow {
  private stack: Page[] = ['home'];
  private version = 0;
  private subscribers = new Set<() => void>();
  private account?: Account;
  private space?: Workspace;
  private venue?: Public;
  private list?: Directory;
  private claim?: Claim;
  private review?: Review;
  private queue?: { items: Review[]; nextCursor?: string };
  private filter = 'pending';
  private cursor?: string;
  private q = '';
  private form: Record<string, string> = {};
  private queued?: { text: string; input: Input; admin: boolean };
  private retry?: { body: string; key: string };
  private generation = 0;
  private searchGeneration = 0;
  private saveGeneration = 0;
  private disposed = false;
  private draft?: VenueStudio;
  private working = false;
  private error = '';
  private notice = '';
  private defer: (task: () => void, ms: number) => void;
  constructor(
    private api: Transport,
    private ro: boolean,
    private uid: string,
    private admin: boolean,
    defer: (task: () => void, ms: number) => void,
  ) {
    this.defer = defer;
  }
  get page() {
    return this.stack[this.stack.length - 1]!;
  }
  get busy() {
    return this.working;
  }
  get key() {
    return this.stack.join('/');
  }
  subscribe = (callback: () => void) => {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  };
  snapshot = () => this.version;
  private emit = () => {
    this.version++;
    this.subscribers.forEach((cb) => cb());
  };
  private t = (ro: string, en: string) => (this.ro ? ro : en);
  get title() {
    const titles = {
      home: ['Cluburile mele', 'My clubs'],
      public: ['Club', 'Club'],
      space: ['Administrare', 'Workspace'],
      team: ['Echipă și parteneri', 'Team & partners'],
      requests: ['Ediții', 'Editions'],
      design: ['Club 3D', '3D studio'],
      claim: ['Înregistrează un club', 'Register a club'],
      profile: ['Profil public', 'Public profile'],
      queue: ['Verificări cluburi', 'Club reviews'],
      review: ['Verificare', 'Review'],
      organize: ['Organizează aici', 'Organize here'],
      confirm: ['Confirmare', 'Confirm'],
    };
    return titles[this.page][this.ro ? 0 : 1]!;
  }
  start(id?: string, remembered?: string) {
    this.disposed = false;
    if (id) {
      this.stack = ['public'];
      void this.loadPublic(id);
      return;
    }
    void this.run(async () => {
      await this.refreshAccount();
      if (
        remembered &&
        this.account?.memberships.some((m) => m.venue.id === remembered && m.venue.status === 'active')
      ) {
        this.space = await this.api.space(remembered);
        this.stack = ['home', 'space'];
      }
    });
    this.search('');
  }
  stop() {
    this.disposed = true;
    this.generation++;
    this.searchGeneration++;
    this.saveGeneration++;
    this.working = false;
  }
  private async refreshAccount() {
    const account = await this.api.mine();
    if (this.disposed || account.userId !== this.uid) throw Error('VENUE_FORBIDDEN');
    this.account = account;
  }
  private async run(task: () => Promise<void>) {
    if (this.working || this.disposed) return;
    const epoch = ++this.generation;
    this.working = true;
    this.error = '';
    this.emit();
    try {
      await task();
    } catch (e) {
      if (epoch === this.generation) {
        this.error = message(e, this.ro);
        if ([403, 404].includes(Number((e as { status?: number })?.status))) {
          this.space = undefined;
          this.account = undefined;
          this.draft = undefined;
          this.review = undefined;
          this.queue = undefined;
          this.stack = ['home'];
          this.form = {};
          this.queued = undefined;
          this.api.remember('');
        }
      }
    } finally {
      if (epoch === this.generation) {
        this.working = false;
        this.emit();
      }
    }
  }
  private go = (page: Page) => {
    this.stack.push(page);
    this.error = '';
    this.notice = '';
    this.emit();
  };
  back = () => {
    if (this.working) return;
    if (this.stack.length === 1) {
      this.api.leave();
      return;
    }
    if (this.page === 'space') this.api.remember('');
    if (this.page === 'design') {
      this.saveGeneration++;
      this.draft = undefined;
    }
    this.stack.pop();
    this.error = '';
    this.notice = '';
    this.emit();
  };
  resume = () => {
    if (this.working || this.disposed) return;
    if (this.page === 'public' && this.venue) {
      void this.loadPublic(this.venue.id);
      return;
    }
    if (!this.uid) return;
    void this.run(async () => {
      await this.refreshAccount();
      if (this.stack.includes('queue')) {
        const queue = await this.api.queue(this.filter, this.form.filterCity ?? '');
        this.queue = queue;
        if (this.review) {
          const current = queue.items.find((r) => r.id === this.review!.id);
          if (!current || current.revision !== this.review.revision) {
            this.review = undefined;
            this.queued = undefined;
            this.stack = ['home', 'queue'];
            this.form = {};
          } else this.review = current;
        }
      }
      if (this.space) {
        const updated = await this.api.space(this.space.venue.id);
        if (this.draft && this.space.designRevision !== updated.designRevision)
          throw Error('DESIGN_VERSION_CONFLICT');
        this.space = updated;
      }
    });
  };
  private search(q: string, cursor?: string) {
    this.q = q;
    this.emit();
    const epoch = ++this.searchGeneration;
    this.defer(
      () => {
        if (epoch !== this.searchGeneration || this.disposed) return;
        void this.api
          .directory(q, cursor)
          .then((results) => {
            if (epoch !== this.searchGeneration) return;
            this.list =
              cursor && this.list ? { ...results, items: [...this.list.items, ...results.items] } : results;
            this.emit();
          })
          .catch((err) => {
            if (epoch === this.searchGeneration) {
              this.error = message(err, this.ro);
              this.emit();
            }
          });
      },
      q ? 240 : 0,
    );
  }
  private loadPublic(id: string) {
    return this.run(async () => {
      this.venue = await this.api.public(id);
      if (this.uid && !this.account) await this.refreshAccount();
      if (this.page !== 'public') this.go('public');
    });
  }
  private enter(id: string) {
    void this.run(async () => {
      this.space = await this.api.space(id);
      if (this.disposed) return;
      this.api.remember(id);
      this.stack = ['home', 'space'];
    });
  }
  private openQueue(status = 'pending', cursor?: string) {
    void this.run(async () => {
      this.filter = status;
      const queue = await this.api.queue(status, this.form.filterCity ?? '', cursor);
      this.queue = cursor && this.queue ? { ...queue, items: [...this.queue.items, ...queue.items] } : queue;
      if (this.page !== 'queue') this.go('queue');
    });
  }
  private ask(text: string, input: Input, admin = false) {
    this.queued = { text, input, admin };
    this.go('confirm');
  }
  private submit(input: Input, admin = false) {
    void this.run(async () => {
      const body = JSON.stringify(input);
      if (!this.retry || this.retry.body !== body) this.retry = { body, key: this.api.uuid() };
      const result = await this.api.change({ ...input, idempotencyKey: this.retry.key } as Command, admin);
      if (this.disposed) return;
      this.retry = undefined;
      if (this.draft && ['draft', 'restore', 'publish'].includes(input.action)) {
        this.space!.designRevision = result.revision;
        this.draft.dirty = input.design !== this.draft.design;
        if (input.action === 'draft') {
          this.space!.draft = input.design;
          this.notice = this.t('Schiță salvată', 'Draft saved');
          return;
        }
      }
      this.queued = undefined;
      this.draft = undefined;
      this.form = {};
      if (admin) {
        this.stack = ['home', 'queue'];
        this.queue = await this.api.queue(this.filter, '');
      } else {
        const id = this.space?.venue.id;
        this.stack = ['home'];
        this.space = undefined;
        await this.refreshAccount();
        if (id && this.account?.memberships.some((m) => m.venue.id === id && m.venue.status === 'active')) {
          this.space = await this.api.space(id);
          this.stack.push('space');
        }
      }
      this.notice =
        input.action === 'organize'
          ? this.t(
              'Cerere trimisă. Reconectează-te pentru Studio.',
              'Application sent. Sign in again to open Studio.',
            )
          : this.t('Modificările au fost salvate.', 'Changes saved.');
      this.search('');
    });
  }
  private editor() {
    const space = this.space!;
    const save = (action: 'draft' | 'publish' | 'restore', version?: number) => {
      const input = {
        action,
        venueId: space.venue.id,
        revision: space.designRevision,
        ...(version ? { version } : { design: this.draft!.design }),
      };
      if (action === 'draft') this.submit(input);
      else this.ask(this.t('Publici această versiune pe hartă?', 'Publish this version to the map?'), input);
    };
    this.draft = new VenueStudio(
      space,
      () => {
        this.notice = '';
        this.emit();
        const generation = ++this.saveGeneration;
        const saveIdle = () => {
          if (
            this.disposed ||
            generation !== this.saveGeneration ||
            !this.draft?.dirty ||
            this.page !== 'design' ||
            !validDesign(this.draft.design)
          )
            return;
          if (this.busy) {
            this.defer(saveIdle, 800);
            return;
          }
          save('draft');
        };
        this.defer(saveIdle, 1600);
      },
      save,
    );
    this.go('design');
  }
  private begin(profile?: Profile, claim?: Claim, edit = false) {
    this.claim = claim;
    this.form = {};
    if (profile) for (const [k, v] of Object.entries(profile)) this.form[k] = String(v);
    this.search(profile?.name ?? '');
    this.go(edit ? 'profile' : 'claim');
  }
  controls(): Control[] {
    const t = this.t,
      items: Control[] = [],
      a = this.account,
      w = this.space,
      v = this.venue,
      f = this.form;
    const heading = (text: string) => items.push({ kind: 'heading', text });
    const hint = (text: string) => items.push({ kind: 'hint', text });
    const row = (text: string, press: () => void, note?: string, picture?: string, active = false) =>
      items.push({ kind: 'row', text, press, note, picture, active });
    const button = (text: string, press: () => void, kind: 'action' | 'danger' | 'plain' = 'action') =>
      items.push({ kind, text, press });
    const field = (key: string, text: string, change?: (v: string) => void) =>
      items.push({
        kind: 'field',
        text,
        value: f[key] ?? '',
        change: (value) => {
          f[key] = value;
          change?.(value);
          this.emit();
        },
      });
    const chips = (labels: string[], active: number, select: (i: number) => void) =>
      items.push({
        kind: 'chips',
        items: labels.map((label, i) => ({ label, active: i === active, press: () => select(i) })),
      });
    const address = (p: Profile) => [p.address, p.city, p.floor].filter(Boolean).join(' · ');
    const date = (iso: string) =>
      new Date(iso).toLocaleString(this.ro ? 'ro-RO' : 'en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    const labels: Record<string, string> = {
      conflict: 'Altă revendicare aprobată',
      pending: 'În așteptare',
      active: 'Activ',
      rejected: 'Respinsă',
      approved: 'Aprobată',
      needs_info: 'Informații necesare',
      withdrawn: 'Retrasă',
      unclaimed: 'Nerevendicat',
      owner: 'Proprietar',
      manager: 'Manager',
      designer: 'Designer',
      suspended: 'Suspendat',
      confirmed: 'Confirmată',
      disputed: 'Contestată',
      transfer: 'Transfer',
      invite: 'Invitație',
      access: 'Cerere acces',
      ownership: 'Proprietate',
      location: 'Locație',
      new: 'Nou',
      claim: 'Revendicare',
    };
    const state = (s: string) => (this.ro ? (labels[s] ?? s) : s.replaceAll('_', ' '));
    const directory = () => {
      for (const club of this.list?.items ?? [])
        row(
          club.name,
          () => void this.loadPublic(club.id),
          address(club) + ' · ' + state(club.status),
          club.photo,
        );
      if (this.list?.nextCursor)
        button(t('Mai multe', 'Load more'), () => this.search(this.q, this.list?.nextCursor), 'plain');
    };
    if (this.notice) items.push({ kind: 'status', text: this.notice });
    if (this.error) {
      items.push({ kind: 'warning', text: this.error });
      button(t('Verifică din nou', 'Refresh'), this.resume, 'plain');
    }
    if (this.page === 'home') {
      if (!a) return items;
      if (a.memberships.length) {
        heading(t('Alege clubul', 'Switch club'));
        for (const m of a.memberships)
          row(
            m.venue.name,
            () => this.enter(m.venue.id),
            state(m.role) + ' · ' + state(m.venue.status),
            m.venue.photo,
          );
      }
      if (a.invitations.length) heading(t('Invitații și acces', 'Invitations & access'));
      for (const inv of a.invitations) {
        const props = { id: inv.id, venueId: inv.venueId };
        row(
          inv.venueName + ' · ' + state(inv.kind),
          () =>
            this.ask(t('Accepți? ', 'Accept? ') + inv.name + ' · ' + state(inv.role), {
              action: 'accept',
              ...props,
            }),
          inv.name + ' · ' + state(inv.role) + (inv.expires ? ' · ' + date(inv.expires) : ''),
        );
        button(
          t('Refuză', 'Decline'),
          () => this.ask(t('Refuzi invitația?', 'Decline invitation?'), { action: 'reject', ...props }),
          'plain',
        );
      }
      if (a.claims.length) heading(t('Cererile tale', 'Your applications'));
      for (const c of a.claims) {
        row(
          c.proposal.name,
          () => this.begin(c.proposal, c),
          [state(c.status), c.reason].filter(Boolean).join(' · '),
        );
      }
      if (a.disputedEditions?.length) heading(t('Locații de verificat', 'Locations to verify'));
      for (const e of a.disputedEditions ?? []) {
        if (!e.event) continue;
        row(e.event.title, () => this.api.event(e.eventId), e.reason);
        field(e.id, t('Explică situația clubului', 'Explain the situation to the club'));
        if (f[e.id]?.trim())
          button(t('Solicită reverificarea', 'Request a review'), () =>
            this.ask(e.event!.title, {
              action: 'appeal',
              venueId: e.venueId,
              id: e.id,
              revision: e.revision,
              reason: f[e.id],
            }),
          );
      }
      if (a.partnerships.length) heading(t('Organizezi la', 'You promote at'));
      for (const p of a.partnerships)
        row(
          p.name,
          () =>
            this.ask(
              t(
                'Oprești confirmarea automată pentru ediții viitoare?',
                'Stop automatic confirmation for future editions?',
              ),
              { action: 'unlink', id: p.id, venueId: p.venueId, revision: p.revision },
            ),
          t('Partener', 'Partner'),
        );
      if (this.admin) row(t('Verificări cluburi', 'Club reviews'), () => this.openQueue(), 'SPOTTR Admin');
      heading(t('Caută în Spottr', 'Find a club'));
      items.push({
        kind: 'field',
        text: t('Nume, adresă sau oraș', 'Name, address or city'),
        value: this.q,
        change: (q) => this.search(q),
      });
      directory();
      if (this.list?.management) button(t('Înregistrează un club', 'Register a club'), () => this.begin());
    } else if (this.page === 'public' && v) {
      row(v.name, () => {}, address(v), v.photo);
      if (v.description) hint(v.description);
      if (v.directions) hint(v.directions);
      if (v.design)
        items.push({
          kind: 'preview',
          preview: { design: v.design, plan: false, live: v.events.some((e) => e.isLive), angle: 30 },
        });
      heading(t('Evenimente', 'Events'));
      if (!v.events.length) hint(t('Nicio ediție confirmată momentan.', 'No confirmed editions yet.'));
      for (const e of v.events)
        row(e.title, () => this.api.event(e.id), date(e.startTime) + ' · ' + e.organizer, e.bannerUrl);
      if (a?.memberships.some((m) => m.venue.id === v.id))
        button(t('Administrează', 'Manage'), () => this.enter(v.id));
      else if (a) {
        if (v.status === 'active')
          button(t('Solicită acces', 'Request access'), () =>
            this.ask(v.name, { action: 'access', venueId: v.id }),
          );
        button(
          v.status === 'active'
            ? t('Contestă proprietatea', 'Report an ownership problem')
            : t('Revendică acest club', 'Claim this club'),
          () => this.begin(v),
          'plain',
        );
      }
      if (this.admin) {
        field('reason', t('Motiv administrativ', 'Review reason'));
        button(
          t('Suspendă', 'Suspend'),
          () =>
            this.ask(
              v.name,
              { action: 'suspend', venueId: v.id, revision: v.revision, reason: f.reason },
              true,
            ),
          'danger',
        );
      }
    } else if (this.page === 'claim' || this.page === 'profile') {
      const claim = this.claim,
        edit = this.page === 'profile',
        p = readProfile(f);
      if (claim && claim.status !== 'needs_info') {
        heading(claim.proposal.name);
        hint(address(claim.proposal));
        hint(state(claim.status) + ' ' + claim.reason);
        if (claim.status === 'pending')
          button(
            t('Retrage cererea', 'Withdraw application'),
            () =>
              this.ask(claim.proposal.name, { action: 'withdraw', id: claim.id, revision: claim.revision }),
            'danger',
          );
        return items;
      }
      heading(t('Detalii publice', 'Public details'));
      for (const [key, labels] of Object.entries(profileFields)) {
        if (key === 'latitude') items.push(pinControl(f, this.ro, this.emit));
        field(key, labels[this.ro ? 0 : 1]!, key === 'name' ? (q) => this.search(q) : undefined);
      }
      if (edit && w) {
        const covers = w.requests.filter((r) => r.status === 'confirmed' && r.event?.bannerUrl);
        if (covers.length) {
          heading(t('Copertă din program', 'Cover from schedule'));
          for (const entry of covers)
            if (entry.event)
              row(
                entry.event.title,
                () => {
                  f.coverEventId = entry.event!.id;
                  this.emit();
                },
                f.coverEventId === entry.event.id ? '✓' : '',
                entry.event.bannerUrl,
              );
          if (f.coverEventId)
            button(
              t('Șterge coperta', 'Remove cover'),
              () => {
                delete f.coverEventId;
                this.emit();
              },
              'plain',
            );
        }
      }
      if (!f.id && this.list?.items.length) {
        heading(t('Este unul dintre acestea?', 'Is this your club?'));
        directory();
      }
      if (edit && w?.role === 'manager') {
        hint(
          t(
            'Schimbările de adresă necesită acordul proprietarului.',
            'Only the owner can request address changes.',
          ),
        );
      } else {
        heading(t('Verificare privată', 'Private verification'));
        hint(
          t(
            'Aceste date sunt folosite doar pentru verificări. Nu încărca documente.',
            'Used only for verification. Do not send documents.',
          ),
        );
        field('contact', t('Contact profesional', 'Business contact'));
        field('relation', t('Legătura cu locația', 'Your role'));
        field('channel', t('Canal oficial', 'Official website or channel'));
      }
      if (p && this.admin && !claim && !edit && !f.id) {
        field('editorial', t('Motiv pentru adăugare editorială', 'Editorial reason'));
        if (f.editorial?.trim())
          button(
            t('Adaugă fără proprietar', 'Create unclaimed venue'),
            () => this.ask(p.name, { action: 'editorial', reason: f.editorial, profile: p }, true),
            'plain',
          );
      }
      if (p) {
        heading(p.name);
        hint(address(p) + ' · ' + p.latitude + ', ' + p.longitude);
        button(t('Revizuiește', 'Review'), () =>
          this.ask(p.name + ' · ' + address(p), {
            profile: p,
            action: edit ? 'profile' : claim ? 'resubmit' : 'claim',
            id: claim?.id,
            revision: claim?.revision ?? (edit ? w?.venue.revision : undefined),
            venueId: claim?.venueId ?? f.id,
            contact: f.contact,
            relation: f.relation,
            channel: f.channel,
          }),
        );
      } else
        hint(
          t(
            'Completează numele, orașul, adresa și ambele coordonate.',
            'Complete the name, city, address and both coordinates.',
          ),
        );
    } else if (w && this.page === 'space') {
      const club = w.venue;
      row(club.name, () => void this.loadPublic(club.id), state(w.role) + ' · ' + address(club), club.photo);
      if (w.role !== 'designer') {
        heading(t('Program', 'Schedule'));
        row(
          t('Ediții și cereri', 'Editions & requests'),
          () => {
            this.form = {};
            this.go('requests');
          },
          w.pending + ' ' + state('pending'),
        );
      }
      heading(t('Clubul tău', 'Your club'));
      row(
        t('Editor 3D', '3D studio'),
        () => this.editor(),
        club.designVersion ? 'v' + club.designVersion : t('Creează modelul', 'Create a model'),
      );
      if (w.role !== 'designer')
        row(
          t('Profil public', 'Public profile'),
          () => this.begin(club, undefined, true),
          t('Detalii, adresă, acces', 'Details, address, directions'),
        );
      if (w.role === 'owner') {
        row(t('Echipă și parteneri', 'Team & partners'), () => {
          this.form = {};
          this.go('team');
        });
        button(t('Organizează aici', 'Organize here'), () => {
          if (a?.organizer === 'user') {
            this.form = {};
            this.go('organize');
          } else this.api.organize(club);
        });
      }
      button(t('Schimbă clubul', 'Switch club'), this.back, 'plain');
    } else if (w && this.page === 'requests') {
      const venueId = w.venue.id;
      if (!w.requests.length)
        hint(
          t(
            'Aici apar edițiile publicate de organizatori.',
            'Published editions from organizers will appear here.',
          ),
        );
      for (const entry of w.requests) {
        const e = entry.event;
        if (!e) continue;
        const props = { venueId, id: entry.id, revision: entry.revision };
        row(
          e.title,
          () => this.api.event(e.id),
          e.organizer + ' · ' + date(e.startTime) + ' – ' + date(e.endTime),
          e.bannerUrl,
        );
        if (e.program?.mode === 'daily')
          for (const s of e.program.sessions)
            if (!s.cancelled) hint(date(s.startTime) + ' – ' + date(s.endTime));
        hint(state(entry.status) + (entry.reason ? ' · ' + entry.reason : ''));
        if (entry.status === 'pending') {
          button(t('Confirmă doar ediția', 'Confirm this edition'), () =>
            this.ask(e.title, { ...props, action: 'accept_once' }),
          );
          if (w.role === 'owner')
            button(
              t('Confirmă și adaugă partener', 'Confirm and trust organizer'),
              () =>
                this.ask(
                  t(
                    'Edițiile viitoare ale acestui organizator vor fi confirmate automat.',
                    'Future editions by this organizer will be approved automatically.',
                  ),
                  { ...props, action: 'accept_partner' },
                ),
              'plain',
            );
        }
        if (entry.status === 'pending' || entry.status === 'confirmed') {
          field(entry.id, t('Motiv pentru contestare', 'Reason for dispute'));
          button(
            t('Contestă locația', 'Dispute location'),
            () =>
              this.ask(
                t(
                  'Adresa se ascunde. Biletele rămân valabile.',
                  'The address will be hidden. Tickets remain valid.',
                ),
                { ...props, action: entry.status === 'pending' ? 'decline' : 'dispute', reason: f[entry.id] },
              ),
            'danger',
          );
        }
      }
      if (w.requests.length === 40)
        button(
          t('Următoarele ediții', 'Next editions'),
          () =>
            void this.run(async () => {
              this.space = await this.api.space(venueId, w.requests.at(-1)?.eventId);
            }),
        );
    } else if (w && this.page === 'organize') {
      hint(
        t(
          'Solicită un profil de organizator pe același cont. Vânzarea de bilete necesită aprobarea firmei și configurarea Stripe.',
          'Apply on this account. Ticket sales require business approval and Stripe setup.',
        ),
      );
      field('cui', 'CUI');
      field('companyName', t('Denumirea firmei', 'Company name'));
      button(t('Solicită verificarea', 'Apply for review'), () =>
        this.ask(f.companyName ?? '', {
          action: 'organize',
          venueId: w.venue.id,
          cui: f.cui,
          companyName: f.companyName,
        }),
      );
    } else if (w && this.page === 'team') {
      const venueId = w.venue.id;
      heading(t('Membri', 'Members'));
      for (const m of w.team) {
        const props = { id: m.id, venueId, revision: m.revision };
        hint(m.name + ' · ' + state(m.role));
        if (m.kind !== 'member')
          row(
            t('Retrage invitația', 'Revoke invitation'),
            () => this.ask(m.name, { action: 'revoke', ...props }),
            m.expires && date(m.expires),
          );
        else if (m.role !== 'owner') {
          row(
            t('Schimbă rolul', 'Change role'),
            () =>
              this.ask(m.name, {
                action: 'role',
                role: m.role === 'manager' ? 'designer' : 'manager',
                ...props,
              }),
            m.role === 'manager' ? 'Designer' : 'Manager',
          );
          button(t('Elimină', 'Remove'), () => this.ask(m.name, { action: 'remove', ...props }), 'danger');
        }
      }
      heading(t('Invită un coleg', 'Invite a teammate'));
      field('username', t('Nume utilizator Spottr', 'Spottr username'));
      chips(['Manager', 'Designer'], f.role === 'manager' ? 0 : 1, (i) => {
        f.role = i === 0 ? 'manager' : 'designer';
        this.emit();
      });
      hint(
        f.role === 'manager'
          ? t('Profil, editor și aprobări individuale.', 'Profile, design and single approvals.')
          : t('Poate edita doar schița 3D.', 'May only edit 3D drafts.'),
      );
      button(t('Trimite invitația', 'Send invitation'), () =>
        this.ask(f.username ?? '', {
          action: 'invite',
          venueId,
          username: f.username,
          role: f.role === 'manager' ? 'manager' : 'designer',
        }),
      );
      heading(t('Parteneri', 'Partners'));
      for (const p of w.partners)
        row(
          p.name,
          () =>
            this.ask(
              t('Revoci aprobarea automată pentru ediții viitoare?', 'Revoke trust for future editions?'),
              { venueId, action: 'unlink', id: p.id, revision: p.revision },
            ),
          t('Revocă', 'Revoke'),
        );
      heading(t('Transfer de proprietate', 'Transfer ownership'));
      field('newOwner', t('Noul proprietar', 'New owner'));
      button(
        t('Transferă clubul', 'Transfer club'),
        () =>
          this.ask(
            t(
              'După acceptare pierzi accesul. Echipa, invitațiile și parteneriatele se resetează.',
              'After acceptance you lose access. The team, invitations and partnerships reset.',
            ) +
              ' ' +
              (f.newOwner ?? ''),
            { venueId, action: 'transfer', username: f.newOwner },
          ),
        'danger',
      );
    } else if (this.page === 'design' && this.draft) {
      items.push(...this.draft.controls(this.ro));
    } else if (this.page === 'queue' && this.admin) {
      field('filterCity', t('Oraș', 'City'));
      const options = ['pending', 'needs_info', 'approved', 'rejected', 'conflict', ''];
      chips(
        options.map((k) => (k ? state(k) : t('Toate', 'All'))),
        options.indexOf(this.filter),
        (i) => this.openQueue(options[i]),
      );
      for (const c of this.queue?.items ?? [])
        row(
          c.proposal.name,
          () => {
            this.review = c;
            this.form = {};
            this.search(c.proposal.name);
            this.go('review');
          },
          state(c.kind) + ' · ' + address(c.proposal),
        );
      if (this.queue?.nextCursor)
        button(t('Mai multe', 'Load more'), () => this.openQueue(this.filter, this.queue?.nextCursor));
      heading(t('Administrare prin ID', 'Manage by ID'));
      field('target', t('ID club', 'Club ID'));
      field('revision', t('Revizie', 'Revision'));
      field('reason', t('Motiv', 'Reason'));
      for (const action of ['suspend', 'restore', 'archive'] as const)
        button(
          t({ suspend: 'Suspendă', restore: 'Reactivează', archive: 'Arhivează' }[action], action),
          () =>
            this.ask(
              f.target ?? '',
              { action, venueId: f.target, revision: Number(f.revision), reason: f.reason },
              true,
            ),
          'plain',
        );
    } else if (this.page === 'review' && this.review && this.admin) {
      const c = this.review;
      heading(c.proposal.name);
      hint(address(c.proposal));
      hint(c.applicant + ' · ' + c.contact);
      hint(c.relation + ' · ' + c.channel);
      if (c.venueId) hint(c.venueId);
      for (const h of c.history) hint(date(h.at) + ' · ' + h.action + ' · ' + h.reason);
      if (c.venueId && c.venueRevision && c.venueStatus === 'suspended') {
        field('reason', t('Motiv administrativ', 'Review reason'));
        const ref = { venueId: c.venueId, revision: c.venueRevision, reason: f.reason };
        button(t('Reactivează clubul', 'Restore club'), () =>
          this.ask(c.proposal.name, { action: 'restore', ...ref }, true),
        );
        button(
          t('Arhivează clubul', 'Archive club'),
          () => this.ask(c.proposal.name, { action: 'archive', ...ref }, true),
          'danger',
        );
      }
      if (c.status === 'pending') {
        field('reason', t('Mesaj pentru solicitant', 'Message for applicant'));
        field('internalReason', t('Notă internă', 'Internal note'));
        if (c.kind === 'new') {
          heading(t('Verifică dublurile', 'Check duplicates'));
          for (const club of this.list?.items ?? [])
            if (club.status === 'unclaimed')
              row(
                club.name,
                () =>
                  this.ask(
                    t('Ceri reconfirmarea locației?', 'Ask applicant to confirm this venue?'),
                    { action: 'attach', venueId: club.id, id: c.id, revision: c.revision, reason: f.reason },
                    true,
                  ),
                address(club),
              );
        }
        for (const action of ['approve', 'needs_info', 'reject'] as const)
          button(
            t(
              { approve: 'Aprobă', needs_info: 'Solicită informații', reject: 'Respinge' }[action],
              action.replace('_', ' '),
            ),
            () =>
              this.ask(
                c.proposal.name,
                {
                  action,
                  id: c.id,
                  revision: c.revision,
                  reason: f.reason,
                  internalReason: f.internalReason,
                },
                true,
              ),
            action === 'approve' ? 'action' : action === 'reject' ? 'danger' : 'plain',
          );
      }
    } else if (this.page === 'confirm' && this.queued) {
      const { input, admin, text } = this.queued;
      heading(text);
      if (input.reason) hint(input.reason);
      if (input.profile) {
        hint(input.profile.description);
        hint(input.profile.directions);
      }
      button(t('Confirmă', 'Confirm'), () => this.submit(input, admin));
      button(t('Înapoi', 'Back'), this.back, 'plain');
    }
    return items;
  }
}
