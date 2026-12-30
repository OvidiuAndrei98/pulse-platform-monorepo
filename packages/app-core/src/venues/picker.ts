import {
  pinControl,
  profileFields,
  readProfile,
  venuePatch,
  type Control,
  type Directory,
  type LocationPatch,
  type Transport,
} from './domain';

export class VenuePicker {
  private mode = 0;
  private result?: Directory;
  private search = '';
  private form: Record<string, string> = {};
  private sequence = 0;
  private error = false;
  private failed = false;
  private selected?: LocationPatch;
  private pending?: string;
  constructor(
    private load: Transport['directory'],
    private refresh: () => void,
    private timer: (f: () => void, ms: number) => void,
  ) {}
  start(id?: string) {
    this.pending = id;
    this.query('');
  }
  dispose() {
    this.sequence++;
  }
  private query(q: string, cursor?: string) {
    const n = ++this.sequence;
    this.search = q;
    this.failed = false;
    this.refresh();
    this.timer(
      () => {
        if (n !== this.sequence) return;
        void this.load(q, cursor)
          .then((results) => {
            if (n !== this.sequence) return;
            this.result =
              cursor && this.result
                ? { ...results, items: [...this.result.items, ...results.items] }
                : results;
            const match = this.pending && results.items.find((v) => v.id === this.pending);
            this.pending = undefined;
            if (match) {
              this.mode = 1;
              this.selected = venuePatch(match);
            }
            this.refresh();
          })
          .catch(() => {
            if (n === this.sequence) {
              this.failed = true;
              this.refresh();
            }
          });
      },
      q ? 240 : 0,
    );
  }
  controls(ro: boolean, choose: (v: LocationPatch) => void): Control[] {
    if (!this.result?.selection) return [];
    const t = (r: string, en: string) => (ro ? r : en);
    const rows: Control[] = [
      {
        kind: 'chips',
        items: ['Spottr', t('Pin manual', 'Manual pin')].map((label, i) => ({
          label,
          active: this.mode === i + 1,
          press: () => {
            this.mode = this.mode === i + 1 ? 0 : i + 1;
            this.error = false;
            this.selected = undefined;
            this.refresh();
          },
        })),
      },
    ];
    if (!this.mode) return rows;
    if (this.mode === 1) {
      rows.push({
        kind: 'field',
        text: t('Nume, adresă sau oraș', 'Name, address or city'),
        value: this.search,
        change: (v) => {
          this.selected = undefined;
          this.query(v);
        },
      });
      if (this.failed)
        rows.push({ kind: 'plain', text: t('Reîncearcă', 'Retry'), press: () => this.query(this.search) });
      else if (!this.result.items.length)
        rows.push({
          kind: 'hint',
          text: t('Niciun club. Poți folosi un pin manual.', 'No clubs found. You can set a manual pin.'),
        });
      for (const v of this.result.items)
        rows.push({
          kind: 'row',
          text: v.name,
          note: [v.address, v.city, v.floor, v.status === 'unclaimed' ? t('Nerevendicat', 'Unclaimed') : '']
            .filter(Boolean)
            .join(' · '),
          picture: v.photo,
          press: () => {
            this.selected = venuePatch(v);
            this.refresh();
          },
        });
      if (this.result.nextCursor)
        rows.push({
          kind: 'plain',
          text: t('Mai multe', 'Load more'),
          press: () => this.query(this.search, this.result?.nextCursor),
        });
    } else {
      rows.push({
        kind: 'hint',
        text: t(
          'Adresa și pinul vor fi publice. Introdu coordonatele exacte ale intrării.',
          'The address and pin will be public. Enter the exact entrance coordinates.',
        ),
      });
      rows.push(pinControl(this.form, ro, this.refresh));
      for (const key of ['name', 'city', 'address', 'latitude', 'longitude'] as const)
        rows.push({
          kind: 'field',
          text: profileFields[key][ro ? 0 : 1]!,
          value: this.form[key] ?? '',
          change: (v) => {
            this.form[key] = v;
            this.error = false;
            this.refresh();
          },
        });
    }
    const p = readProfile(this.form),
      resolved = this.mode === 2 ? (p ? venuePatch(p) : undefined) : this.selected;
    if (resolved)
      rows.push({
        kind: 'hint',
        text:
          resolved.locationName +
          ' · ' +
          resolved.locationAddress +
          ' · ' +
          resolved.latitude +
          ', ' +
          resolved.longitude,
      });
    if (this.error)
      rows.push({
        kind: 'warning',
        text: t('Verifică locația și coordonatele.', 'Check location and coordinates.'),
      });
    if (resolved || this.mode === 2)
      rows.push({
        kind: 'action',
        text: t('Confirmă locația', 'Confirm location'),
        press: () => {
          if (!resolved) this.error = true;
          else {
            choose(resolved);
            this.mode = 0;
            this.selected = undefined;
          }
          this.refresh();
        },
      });
    rows.push({
      kind: 'plain',
      text: t('Anulează', 'Cancel'),
      press: () => {
        this.mode = 0;
        this.refresh();
      },
    });
    return rows;
  }
}
