import {DraftSession} from './draft';
import type {EditorMap} from './editorMap';
import { VenuePicker } from './picker';
import {
  activeMemberships,
  clubTools,
  pinControl,
  message,
  profileFields,
  readProfile,
  type Account,
  type Claim,
  type Command,
  type Control,
  type LocationPatch,
  type Input,
  type Profile,
  type Public,
  type Transport,
  type Venue,
  type Workspace,
} from './domain';

type Page =
  | 'home'
  | 'public'
  | 'space'
  | 'claim'
  | 'location'
  | 'team'
  | 'design'
  | 'profile'
  | 'requests'
  | 'confirm';
export class ClubFlow {
  private stack: Page[] = ['home'];
  private version = 0;
  private subscribers = new Set<() => void>();
  private account?: Account;
  private space?: Workspace;
  private venue?: Public;
  private picker?: VenuePicker;
  private editingPin?: VenuePicker;
  private position?: Pick<Profile, 'latitude' | 'longitude'>;
  private originalProfile?: Profile;
  private profileRevision?: number;
  private claim?: Claim;

  private form: Record<string, string> = {};
  private queued?: { text: string; input: Input; admin: boolean };
  private retry?: { body: string; key: string };
  private generation = 0;

  private visit?:EditorMap;
  private visibility=false;
  private target?:string;
  private disposed = false;
  private draft?:DraftSession;
  get protecting(){return !!this.draft?.dirty}
  get interceptBack(){return this.stack.length>1||!!this.draft?.needsBackGuard||!!this.visit||!!this.picker?.onMap||!!this.editingPin?.onMap}
  get footer(){return this.page==='design'?this.draft?.footer():undefined}
  get saveStatus(){return this.page==='design'?this.draft?.status:undefined}
  checkpoint=()=>this.draft?.checkpoint();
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
    private organizer = false,
  ) {
    this.defer = defer;
  }
  get page() {
    return this.stack[this.stack.length - 1]!;
  }
  get busy() {
    return this.working||!!this.draft?.busy;
  }
  get key() {
    const map = (this.page === 'home' && this.picker?.onMap) || (this.page === 'location' && this.editingPin?.onMap);
    return this.stack.join('/') + (map ? '/map' : '')+(this.page==='design'?'/'+this.space?.venue.id:'');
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
      requests: ['Ediții și cereri', 'Editions & requests'],
      design: [this.space?.venue.name??'Club 3D', this.space?.venue.name??'3D studio'],
      claim: this.claim && this.claim.status !== 'needs_info'
        ? ['Cererea ta', 'Your application'] : ['Verifică și trimite', 'Review and submit'],
      location: ['Schimbă locația', 'Change location'],
      profile: ['Profil public', 'Public profile'],
      confirm: ['Confirmare', 'Confirm'],
    };
    return titles[this.page][this.ro ? 0 : 1]!;
  }
  start(id?: string, remembered?: string, tool?: string,inboxOnly=false,object?:string) {
    this.target=object;
    if(inboxOnly)remembered=undefined;
    this.disposed = false;
    if (id) {
      this.stack = ['public'];
      void this.loadPublic(id);
      return;
    }
    void this.run(async () => {
      await this.refreshAccount();
      const selected = activeMemberships(this.account, this.uid).find(m => m.venue.id === remembered);
      const inbox = this.account?.invitations.length || this.account?.claims.some(
        claim => claim.status === 'pending' || claim.status === 'needs_info',
      );
      if (selected && (tool || !inbox)) {
        await this.openWorkspace(selected.venue.id, tool);
        if(this.target&&tool==='requests'){
          const space=this.space!;
          const idx=space.requests.findIndex(v=>v.id===this.target||v.eventId===this.target);
          if(idx>0)space.requests.unshift(...space.requests.splice(idx,1));
          if(idx===-1)this.notice=this.t('Cererea nu mai este în lista curentă. Verifică și programul.','Request not in current list. Check the programme too.')
        }
      } else if (tool) {
        throw Object.assign(Error('VENUE_FORBIDDEN'), { status: 403 });
      } else {
        if(this.target&&inboxOnly){
          const account=this.account!;
          const idx=account.invitations.findIndex(v=>v.id===object);
          if(idx>0)account.invitations.unshift(...account.invitations.splice(idx,1));
          if(idx===-1&&!account.claims.some(v=>v.id===object))this.notice=this.t('Această solicitare nu mai este disponibilă.','This request is no longer available.')
        }
        if(this.organizer)this.search('')
      }
    });
  }
  stop() {
    this.disposed = true;
    this.generation++;
    this.picker?.dispose();
    this.editingPin?.dispose();
    this.draft?.dispose();
    this.draft=undefined;
    this.working = false;
  }
  private resetWorkspace() {
    this.draft?.dispose(true);this.visit=undefined;
    this.space = undefined;
    this.draft = undefined;
    this.queued = undefined;
    this.form = {};
    this.stack = ['home'];
    this.api.remember('');
  }
  private async refreshAccount() {
    const epoch = this.generation;
    const account = await this.api.mine();
    if (this.disposed || epoch !== this.generation) throw Error('VENUE_REQUEST_SUPERSEDED');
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
          this.resetWorkspace();
          this.account = undefined;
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
    if(this.visit){this.visit=undefined;this.visibility=false;this.emit();return}
    if(this.page==='design'&&this.draft)return this.draft.back();
    if (this.page === 'home' && this.picker?.onMap) return this.picker.cancel();
    if (this.page === 'location') {
      if (this.editingPin?.onMap) return this.editingPin.cancel();
      this.editingPin?.dispose();
      this.editingPin = undefined;
    }
    if (this.stack.length === 1) {
      this.api.leave();
      return;
    }
    if (this.page === 'space') {
      this.resetWorkspace();
      this.error = this.notice = '';
      this.search('');
      return;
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
      if (this.space) {
        const current = this.space;
        if (!activeMemberships(this.account,this.uid).some(m=>m.venue.id===current.venue.id)) {
          this.resetWorkspace();
          this.notice=this.t('Nu mai ai acces la acest club.', 'You no longer have access to this club.');
          this.search('');
          return;
        }
        const updated = await this.readWorkspace(current.venue.id);
        if (this.disposed) return;
        if (updated.role !== current.role||updated.venue.locationRevision!==current.venue.locationRevision) {
          this.draft?.dispose(true);
          this.space = updated;
          this.draft = undefined;
          this.queued = undefined;
          this.form = {};
          this.stack = ['home','space'];
          this.notice = this.t('Rolul tău a fost actualizat.', 'Your role has changed.');
          return;
        }
        if(this.draft){this.draft.revalidate(updated);return}
        this.space = updated;
      } else if (this.page === 'home' && this.organizer && !this.picker?.onMap)
        this.search(this.picker?.queryText ?? '');
    });
  };
  private search(q: string) {
    this.picker?.dispose();
    if (!this.organizer) return;
    const pending = (v: Venue) => this.account?.claims.find(c =>
      (c.status === 'pending' || c.status === 'needs_info') &&
      (c.venueId === v.id || (!c.venueId && c.proposal.name === v.name &&
        c.proposal.address === v.address && c.proposal.city === v.city)));
    const member = (v: Venue) => activeMemberships(this.account, this.uid).some(m => m.venue.id === v.id);
    this.picker = new VenuePicker(this.api.directory, this.emit, this.defer, {
      mode: 'register', ro: this.ro, places: this.api.places, management: this.account?.management,
      clubAction: v => member(v) ? this.t('Administrează', 'Manage')
        : pending(v) ? this.t('Vezi cererea', 'View application')
        : v.status === 'unclaimed' ? this.t('Acesta este clubul meu', 'This is my club')
        : this.t('Solicită acces', 'Request access'),
      openClub: v => {
        const claim = pending(v);
        if (member(v)) this.enter(v.id);
        else if (claim) this.begin(claim.proposal, claim);
        else if (v.status === 'unclaimed') this.begin(v);
        else void this.loadPublic(v.id);
      },
    });
    this.picker.start(q);
  }
  private newLocation = (patch: LocationPatch) => {
    this.begin({
      name: patch.locationName, city: patch.city, address: patch.locationAddress,
      latitude: patch.latitude, longitude: patch.longitude, category: 'Club',
      description: '', floor: '', directions: '',
    });
  };
  private changeLocation = () => {
    this.editingPin?.dispose();
    this.editingPin = new VenuePicker(this.api.directory, this.emit, this.defer, {
      mode: 'profile', ro: this.ro, places: this.api.places, current: {
        ...this.position, locationName: this.form.name,
        locationAddress: this.form.address, city: this.form.city,
      },
    });
    this.go('location');
    this.editingPin.start();
  };
  private changedLocation = (patch: LocationPatch) => {
    this.position = { latitude: patch.latitude, longitude: patch.longitude };
    Object.assign(this.form, { name: patch.locationName, city: patch.city, address: patch.locationAddress });
    this.editingPin?.dispose();
    this.editingPin = undefined;
    this.back();
  };
  private loadPublic(id: string) {
    return this.run(async () => {
      const epoch = this.generation;
      const venue = await this.api.public(id);
      if (this.disposed || epoch !== this.generation) return;
      this.venue = venue;
      if (this.visit) this.showMap(venue);
      if (this.uid && !this.account) await this.refreshAccount();
      if (this.page !== 'public') this.go('public');
    });
  }
  private async readWorkspace(id: string, cursor?: string, programCursor?: string) {
    const data = await this.api.space(id, cursor, programCursor);
    if(data.venue.id!==id || data.venue.status!=='active' || !['owner','manager','designer'].includes(data.role)) {
      throw Object.assign(Error('VENUE_FORBIDDEN'),{status:403});
    }
    return data;
  }
  private moreEditions(section: 'program' | 'requests') {
    const space = this.space;
    if (!space) return;
    const cursor = section === 'program' ? space.nextProgramCursor : space.nextCursor;
    if (!cursor) return;
    void this.run(async () => {
      const next = await this.readWorkspace(space.venue.id,
        section === 'requests' ? cursor : undefined, section === 'program' ? cursor : undefined);
      if (this.disposed || this.space !== space) return;
      if (next.role !== space.role) throw Object.assign(Error('VENUE_FORBIDDEN'), { status: 403 });
      if (next.venue.revision !== space.venue.revision) throw Error('VENUE_CHANGED');
      const combined = [...(space[section] ?? []), ...(next[section] ?? [])];
      const unique = [...new Map(combined.map(item => [item.eventId, item])).values()];
      this.space = section === 'requests'
        ? { ...space, requests: unique, nextCursor: next.nextCursor, pending: next.pending }
        : { ...space, program: unique, nextProgramCursor: next.nextProgramCursor };
    });
  }
  private async openWorkspace(id: string, tool?: string) {
    const epoch = this.generation;
    const space = await this.readWorkspace(id);
    if (this.disposed || epoch !== this.generation) return;
    this.picker?.dispose();
    this.space = space;
    this.form = {};
    if (tool) {
      const link = clubTools(space.role, this.ro).find(item => item.key === tool);
      if (!link) throw Object.assign(Error('VENUE_FORBIDDEN'), { status: 403 });
      // Studio already owns the parent screen. Back goes directly to Account.
      this.stack = [];
      if (link.key === 'design') this.editor();
      else if (link.key === 'profile') this.begin(space.venue, undefined, true);
      else this.go(link.key);
      return;
    }
    this.api.remember(id);
    this.stack = ['home', 'space'];
  }
  private enter(id: string) {
    void this.run(() => this.openWorkspace(id));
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
      if (input.action === 'organize') {
        await this.api.reloadSession?.();
        if (this.disposed) return;
      }
      this.api.invalidate?.();
      this.queued = undefined;
      this.draft = undefined;
      this.form = {};
      if (admin) {
        this.stack = ['home'];
        this.api.reviews();
        return;
      } else {
        const id = this.space?.venue.id;
        const tool = this.stack.includes('space') ? undefined : this.stack[0];
        this.stack = ['home'];
        this.space = undefined;
        await this.refreshAccount();
        if (id && this.account?.memberships.some((m) => m.venue.id === id && m.venue.status === 'active')) {
          await this.openWorkspace(id, tool);
        }
      }
      this.notice = input.action === 'claim' || input.action === 'resubmit' || (input.action === 'profile' && result.status === 'pending')
        ? this.t('Cererea a fost trimisă și așteaptă verificarea.', 'Your application is awaiting review.')
        : input.action === 'organize'
          ? this.t('Cont de organizator creat. Poți continua cu invitația.', 'Organizer account created. Continue with the invitation.')
          : this.t('Modificările au fost salvate.', 'Changes saved.');
      if(!this.space)this.search('');
    });
  }
  private editor(){
    const space=this.space!;
    const id=space.venue.id;
    this.draft=new DraftSession(this.api,this.ro,this.uid,space,this.emit,this.defer,action=>{
      this.draft?.dispose();this.draft=undefined;
      if(action==='forbidden'){
        this.resetWorkspace();this.account=undefined;this.error=this.t('Acces retras.','Access revoked.');this.emit();return
      }
      if(this.stack.length>1)this.stack.pop();
      else if(action==='leave'){this.api.leave();return}
      else this.stack=['space'];
      this.emit();
      if(action!=='leave'){
        const refresh=()=>{if(this.disposed)return;if(this.working){this.defer(refresh,100);return}
          void this.run(async()=>{
            this.space=await this.readWorkspace(id);
            if(action==='public'){
              this.venue=await this.api.public(id);
              this.go('public');this.showMap(this.venue);
              this.notice=this.t('Model publicat.','Model published.')
            }else this.editor()
          })
        };
        refresh()
      }
    });
    this.go('design')
  }
  private showMap(v:Public){
    this.visit={ro:this.ro,plan:!v.design,mode:'visit',live:v.events.some(e=>e.isLive),design:v.design,
     logo:v.events.find(e=>e.id===v.design?.appearance?.logoEventId)?.bannerUrl,
     anchor:{latitude:v.latitude,longitude:v.longitude,locationRevision:v.locationRevision,axes:'ENU',units:'m'}};
    this.emit()
  }
  private begin(profile: Profile, claim?: Claim, edit = false) {
    this.claim = claim;
    this.originalProfile = profile;
    this.profileRevision = edit ? this.space?.venue.revision : undefined;
    this.position = { latitude: profile.latitude, longitude: profile.longitude };
    this.form = {};
    for (const [k, v] of Object.entries(profile)) {
      if (typeof v !== 'string') continue;
      if (k in profileFields || k === 'coverEventId' || (!claim && !edit && (k === 'id' || k === 'status')))
        this.form[k] = v;
    }
    this.form.contact = claim?.contact ?? (this.organizer ? this.api.contact ?? '' : '');
    this.form.channel = claim?.channel ?? '';
    this.form.relation = claim?.relation ?? '';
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
        testID: 'club-input-' + key,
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
    if (this.notice) items.push({ kind: 'status', text: this.notice });
    if (this.error) {
      items.push({ kind: 'warning', text: this.error });
      button(t('Verifică din nou', 'Refresh'), this.resume, 'plain');
    }
    if (this.page === 'home') {
      if (!a) return items;
      if (this.organizer && this.picker?.onMap)
        return [...items, ...this.picker.controls(this.ro, this.newLocation)];
      if (!this.organizer && !a.memberships.length && !a.claims.length && !a.invitations.length)
        hint(t('Poți înregistra un club din contul de organizator, în Studio → Cont.', 'Register a club with your organizer account in Studio → Account.'));
      if (a.memberships.length) {
        heading(t('Alege clubul', 'Switch club'));
        for (const m of a.memberships)
          row(
            m.venue.name,
            () => this.enter(m.venue.id),
            [state(m.role), address(m.venue), state(m.venue.status)].filter(Boolean).join(' · '),
            m.venue.photo,
          );
      }
      if (a.invitations.length) heading(t('Invitații și acces', 'Invitations & access'));
      for (const inv of a.invitations) {
        const props = { id: inv.id, venueId: inv.venueId };
        const access = inv.kind === 'access';
        const transfer = inv.kind === 'transfer';
        const role = f[inv.id] === 'manager' ? 'manager' : 'designer';
        heading(inv.venueName + ' · ' + state(inv.kind));
        hint([inv.name, !access && state(inv.role), inv.expires && date(inv.expires)].filter(Boolean).join(' · '));
        if (access) {
          hint(t('Alege rolul pe care îl oferi prin invitație.', 'Choose which role to offer in the invitation.'));
          chips(['Designer', 'Manager'], role === 'designer' ? 0 : 1, i => {
            f[inv.id] = i === 1 ? 'manager' : 'designer';
            this.emit();
          });
          hint(role === 'designer'
            ? t('Poate edita doar schița 3D.', 'May only edit 3D drafts.')
            : t('Poate publica, edita profilul și confirma ediții.', 'May publish, edit the profile and confirm individual events.'));
        }
        if (transfer && !this.organizer) {
          hint(t('Creează un cont de organizator cu profilul actual. După înregistrare revii aici pentru acceptarea transferului.',
            'Set up an organizer account on your current profile. Return here afterwards to accept the transfer.'));
          field('company-' + inv.id, t('Denumirea firmei', 'Company name'));
          field('cui-' + inv.id, t('Cod fiscal', 'Tax ID'));
          if (f['company-' + inv.id]?.trim() && f['cui-' + inv.id]?.trim()) {
            button(t('Continuă ca organizator', 'Continue as organizer'), () =>
              this.ask(t('Înregistrezi firma pentru verificare?', 'Register this company for verification?'), {
                action: 'organize', ...props, cui: f['cui-' + inv.id], companyName: f['company-' + inv.id],
              }));
          }
        } else {
          const label = access ? t('Invită ca ', 'Invite as ') + state(role)
            : transfer ? t('Acceptă transferul', 'Accept transfer') : t('Acceptă invitația', 'Accept invitation');
          button(label, () => this.ask(
            transfer
              ? inv.venueName + ' · ' + t('Vei deveni proprietar. Echipa, invitațiile și parteneriatele curente se încheie.',
                  'You will become the owner. Current team access, invitations and partnerships will end.')
              : label + ' · ' + inv.name + ' · ' + inv.venueName,
            { action: 'accept', ...props, ...(access && { role }) },
          ));
        }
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
        if (e.reviewRequested || e.canAppeal === false) {
          hint(e.reviewRequested ? t('Reverificare solicitată', 'Review requested') : t('Locație contestată', 'Disputed location'));
          continue;
        }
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
      if (this.admin) row(t('Verificări cluburi', 'Club reviews'), this.api.reviews, 'SPOTTR Admin');
      if (!this.organizer) return items;
      if (a.management !== false) {
        heading(t('Găsește clubul', 'Find a club'));
        if (this.picker) items.push(...this.picker.controls(this.ro, this.newLocation));
      }
    } else if (this.page === 'location' && this.editingPin) {
      items.push(...this.editingPin.controls(this.ro, this.changedLocation));
    } else if (this.page === 'public' && v) {
      row(v.name, () => {}, address(v), v.photo);
      if (v.description) hint(v.description);
      if (v.directions) hint(v.directions);
      if(this.visit){
        const spec=this.visit;
        items.push({kind:'preview',preview:{spec,onAction:a=>{
          if(a.kind==='control'&&a.control==='plan')spec.plan=!spec.plan;
          else if(a.kind==='control'&&a.control==='expand')spec.expanded=!spec.expanded;
          else if(a.kind==='camera'){spec.camera=a.camera;return}
          else if(a.kind==='status'&&(a.status==='error'||a.status==='graphics'))this.error=t('Harta nu este disponibilă.','Map unavailable.');
          else return;
          this.visit={...spec};this.emit()
        }}});
        hint(v.design?t('Model public. Luminile urmează programul confirmat.','Published model. Lights follow the confirmed programme.'):t('Locație cu pin. Nu există un model public.','Location pin. No public model.'));
        row(t('Verifică vizibilitatea','Check visibility'),()=>{this.visibility=true;this.resume()});
        if(this.visibility){
          if(!v.design)hint(v.designVersion?t('Modelul public nu este disponibil pentru locația curentă. Verifică poziția și publicarea.','The model is unavailable for this location. Check the address and publication.'):t('Încă nu ai publicat un model.','No model has been published yet.'));
          else {
            hint(t('Versiune publicată v','Published version v')+v.designVersion);
            hint(v.events.length?t('În Descoperă, modelul apare la apropiere când o ediție confirmată corespunde filtrelor.','Zoom in on Discover when a confirmed edition matches your filters.'):t('Modelul se vede aici. În Descoperă va apărea când există o ediție confirmată în filtrele alese.','The model is visible here. It appears on Discover when a confirmed edition matches your filters.'));
          }
        }
        button(t('Închide harta','Close map'),this.back,'plain')
      }else row(t('Vezi pe hartă','View on map'),()=>this.showMap(v),v.designVersion?'v'+v.designVersion:undefined);
      heading(t('Evenimente', 'Events'));
      if (!v.events.length) hint(t('Nicio ediție confirmată momentan.', 'No confirmed editions yet.'));
      for (const e of v.events)
        row(e.title, () => this.api.event(e.id), date(e.startTime) + ' · ' + e.organizer, e.bannerUrl);
      if (a?.memberships.some((m) => m.venue.id === v.id))
        button(t('Administrează', 'Manage'), () => this.enter(v.id));
      else if (a) {
        if (v.status === 'active')
          button(t('Solicită acces ca designer', 'Request designer access'), () =>
            this.ask(v.name, { action: 'access', venueId: v.id }),
          );
        if (this.organizer) button(
          v.status === 'active'
            ? t('Contestă proprietatea', 'Report an ownership problem')
            : t('Acesta este clubul meu', 'This is my club'),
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
        p = readProfile(f, this.position);
      if (claim && claim.status !== 'needs_info') {
        heading(claim.proposal.name);
        hint(address(claim.proposal));
        hint(state(claim.status) + ' ' + claim.reason);
        if (claim.status === 'approved' && claim.venueId &&
            activeMemberships(a, this.uid).some(m => m.venue.id === claim.venueId)) {
          button(t('Personalizează pe hartă', 'Customize on map'), () =>
            void this.run(() => this.openWorkspace(claim.venueId!, 'design')));
          button(t('Mai târziu', 'Later'), this.back, 'plain');
        }
        if (claim.status === 'pending')
          button(
            t('Retrage cererea', 'Withdraw application'),
            () =>
              this.ask(claim.proposal.name, { action: 'withdraw', id: claim.id, revision: claim.revision }),
            'danger',
          );
        return items;
      }
      if (claim) {
        heading(t('Mai avem nevoie de informații', 'We need more information'));
        if (claim.reason) items.push({ kind: 'warning', text: claim.reason });
      }
      const manager = edit && w?.role === 'manager';
      if (p) {
        heading(p.name);
        hint(address(p));
        items.push(pinControl(this.position!, this.ro));
      }
      if (!manager) button(t('Schimbă', 'Change'), this.changeLocation, 'plain');
      if (edit) {
        for (const key of ['category', 'floor', 'description', 'directions'] as const) {
          if (key !== 'floor' || !manager) field(key, profileFields[key][this.ro ? 0 : 1]!);
        }
      }
      if (edit && w) {
        const covers = (w.program ?? w.requests).filter((r) => r.status === 'confirmed' && r.event?.bannerUrl);
        if (covers.length || w.nextProgramCursor || f.coverEventId) {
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
          if (w.nextProgramCursor)
            button(t('Mai multe ediții', 'More events'), () => this.moreEditions('program'), 'plain');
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
      const base = this.originalProfile;
      const moved = p && base && (
        p.latitude !== base.latitude || p.longitude !== base.longitude ||
        (['name', 'address', 'city', 'floor'] as const).some(key =>
          p[key].trim().toLowerCase() !== base[key].trim().toLowerCase()));
      const verify = !edit || !!moved;
      if (manager) {
        hint(t('Schimbările de adresă necesită acordul proprietarului.', 'Only the owner can request address changes.'));
      } else if (verify) {
        heading(t('Verificare privată', 'Private verification'));
        hint(edit
          ? t('Schimbarea locației necesită verificare. Datele de contact rămân private.', 'Location changes require review. Your contact details stay private.')
          : t('Folosim aceste date doar pentru verificarea cererii.', 'We use these details only to verify your application.'));
        field('contact', t('Contact profesional', 'Business contact'));
        const relations = [t('Proprietar', 'Owner'), t('Manager', 'Manager'), t('Reprezentant', 'Representative')];
        heading(t('Legătura cu clubul', 'Your role at the club'));
        if (f.relation && !relations.includes(f.relation)) relations.push(f.relation);
        chips(relations, relations.indexOf(f.relation ?? ''), i => { f.relation = relations[i]!; this.emit(); });
        field('channel', t('Site sau pagină oficială', 'Website or official page'));
        if ((f.status === 'active' || claim?.kind === 'ownership') && !edit)
          field('reason', t('De ce contești proprietatea?', 'Why are you disputing ownership?'));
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
      if (!p) hint(t('Completează numele și alege o adresă pe hartă.', 'Enter a name and choose a place on the map.'));
      else if (edit && w?.venue.revision !== this.profileRevision) {
        hint(t('Profilul s-a modificat. Redeschide-l pentru a vedea schimbările.', 'The profile changed. Reopen it to review the latest details.'));
      } else {
        const send = () => {
          if (verify && (!f.contact?.trim() || !f.channel?.trim() || !f.relation?.trim() ||
              ((f.status === 'active' || claim?.kind === 'ownership') && !edit && !f.reason?.trim()))) {
            this.error = t('Completează datele de verificare și alege relația cu clubul.', 'Complete the verification fields and choose your role.');
            this.emit();
            return;
          }
          this.submit({
            profile: p, action: edit ? 'profile' : claim ? 'resubmit' : 'claim',
            id: claim?.id, revision: claim?.revision ?? this.profileRevision,
            venueId: claim?.venueId || f.id,
            ...(verify && { contact: f.contact, relation: f.relation, channel: f.channel, reason: f.reason }),
          });
        };
        items.push({ kind: 'action', press: send, testID: 'club-submit',
          text: verify ? t('Trimite cererea', 'Submit application') : t('Salvează profilul', 'Save profile') });
        if (claim?.status === 'needs_info') button(t('Retrage cererea', 'Withdraw application'), () =>
          this.ask(claim.proposal.name, { action: 'withdraw', id: claim.id, revision: claim.revision }), 'danger');
      }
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
        if (this.organizer) button(t('Organizează aici', 'Organize here'), () => this.api.organize(club));
      }
      button(t('Schimbă clubul', 'Switch club'), this.back, 'plain');
    } else if (w && this.page === 'requests' && w.role !== 'designer') {
      const venueId = w.venue.id;
      const program = w.program ?? w.requests.filter(entry => entry.status === 'confirmed');
      const requests = w.requests.filter(entry => entry.status === 'pending' || entry.reviewRequested);
      const schedule = f.schedule === 'program' || (!f.schedule && !requests.length);
      const labels = [t('Programul clubului', 'Club schedule'), t('Cereri de aprobat', 'Requests to review') + ' · ' + w.pending];
      chips(labels, schedule ? 0 : 1, i => { f.schedule = i ? 'requests' : 'program'; this.emit(); });
      const entries = schedule ? program : requests;
      if (!entries.length)
        hint(schedule ? t('Nu ai încă ediții confirmate.', 'No confirmed editions yet.')
          : t('Nu ai cereri de aprobat.', 'No requests to review.'));
      for (const entry of entries) {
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
        if (entry.canDecide === false) continue;
        if (entry.reviewRequested) {
          heading(t('Reverificare solicitată', 'Review requested'));
          if (entry.appealReason) hint(entry.appealReason);
          field(entry.id, t('Motivul deciziei', 'Reason for this decision'));
          if (f[entry.id]?.trim()) {
            button(t('Confirmă doar ediția', 'Confirm this edition'), () =>
              this.ask(e.title, { ...props, action: 'accept_once', reason: f[entry.id] }));
            button(t('Menține contestația', 'Keep location disputed'), () =>
              this.ask(e.title, { ...props, action: 'decline', reason: f[entry.id] }), 'danger');
          }
          continue;
        }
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
          if (!f[entry.id]?.trim()) continue;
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
      if (schedule ? w.nextProgramCursor : w.nextCursor)
        button(t('Mai multe ediții', 'More events'), () => this.moreEditions(schedule ? 'program' : 'requests'));
    } else if (w && this.page === 'team' && w.role === 'owner') {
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
      items.push(...this.draft.controls());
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
