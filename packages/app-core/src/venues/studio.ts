import { defaultDesign, fitEntrance, presets, validDesign, type Design } from '../maps/venues';
import type { Control, Workspace } from './domain';

export class VenueStudio {
  design: Design;
  past: Design[] = [];
  future: Design[] = [];
  tab = 0;
  angle = 30;
  live = true;
  plan = false;
  dirty = false;
  constructor(
    readonly space: Workspace,
    private update: () => void,
    private save: (mode: 'draft' | 'publish' | 'restore', version?: number) => void,
  ) {
    this.design = space.draft ?? defaultDesign();
  }
  private edit(patch: Partial<Design>) {
    this.past = [...this.past.slice(-39), this.design];
    this.future = [];
    this.design = { ...this.design, ...patch };
    this.dirty = true;
    this.update();
  }
  controls(ro: boolean): Control[] {
    const d = this.design,
      t = (a: string, b: string) => (ro ? a : b);
    const out: Control[] = [];
    const row = (text: string, press: () => void, note?: string) =>
      out.push({ kind: 'row', text, press, note });
    const chips = (labels: string[], active: number, choose: (index: number) => void, compact = false) =>
      out.push({
        kind: 'chips',
        compact,
        items: labels.map((label, i) => ({ label, active: i === active, press: () => choose(i) })),
      });
    const step = (
      title: string,
      value: number,
      min: number,
      max: number,
      by: number,
      changed: (n: number) => void,
    ) => {
      out.push({ kind: 'range', text: title, min, max, value, step: by, change: changed });
    };
    out.push({
      kind: 'preview',
      preview: {
        design: d,
        angle: this.angle,
        live: this.live,
        plan: this.plan,
        commit: (patch) => this.edit(patch),
      },
    });
    chips(
      ['↶', '↷', this.plan ? '3D' : t('Plan', 'Plan'), '−30°', '+30°', this.live ? 'Live' : t('Zi', 'Day')],
      5,
      (i) => {
        if (i === 0 && this.past.length) {
          this.future.push(d);
          this.design = this.past.pop()!;
          this.dirty = true;
        }
        if (i === 1 && this.future.length) {
          this.past.push(d);
          this.design = this.future.pop()!;
          this.dirty = true;
        }
        if (i === 2) this.plan = !this.plan;
        if (i === 3 || i === 4) {
          this.angle += i === 3 ? -30 : 30;
          this.plan = false;
        }
        if (i === 5) this.live = !this.live;
        this.update();
      },
    );
    const tabs = ro
      ? ['Stil', 'Clădire', 'Intrare', 'Firmă', 'Decor', 'Lumini']
      : ['Style', 'Building', 'Entrance', 'Sign', 'Decor', 'Lights'];
    chips(
      tabs,
      this.tab,
      (i) => {
        this.tab = i;
        this.plan = i === 1 || i === 2;
        this.update();
      },
      true,
    );
    const colors = ['#252031', '#595962', '#866858', '#a07954', '#ff0050', '#ffc777', '#b990ff', '#48e7ce'];
    const palette = (key: 'facade' | 'roof' | 'light', title: string) => {
      out.push({ kind: 'heading', text: title });
      chips(colors, colors.indexOf(d[key]), (i) => this.edit({ [key]: colors[i] }));
    };
    const walls =
      d.footprint.length === 4
        ? ro
          ? ['Față', 'Dreapta', 'Spate', 'Stânga']
          : ['Front', 'Right', 'Back', 'Left']
        : d.footprint.map((_, i) => String(i + 1));
    switch (this.tab) {
      case 0:
        chips(
          presets.map((p) => p[0]),
          presets.findIndex((p) => p[0] === d.style),
          (i) => {
            const [style, facade, roof, light] = presets[i]!;
            this.edit({
              style,
              facade,
              roof,
              light,
              ...(i === 4 ? { placement: 'roof' } : i === 5 ? { placement: 'outdoor' } : {}),
            });
          },
        );
        palette('facade', t('Fațadă', 'Facade'));
        palette('roof', t('Acoperiș', 'Roof'));
        row(t('Ferestre', 'Windows'), () => this.edit({ windows: !d.windows }), d.windows ? '●' : '○');
        break;
      case 1: {
        out.push({
          kind: 'hint',
          text: t(
            'Desenează conturul mutând colțurile în plan. Centrul este pinul locației. Confirmă doar geometria reală.',
            'Drag vertices in plan view. The center is the location pin. Confirm only the actual footprint.',
          ),
        });
        const options = ['whole', 'ground', 'upper', 'top', 'roof', 'outdoor'] as const;
        chips(
          ro
            ? ['Integral', 'Parter', 'Etaj', 'Ultimul', 'Terasă', 'Exterior']
            : ['Whole', 'Ground', 'Floor', 'Top', 'Roof', 'Outdoor'],
          options.indexOf(d.placement),
          (i) => this.edit({ placement: options[i], confirmed: false }),
        );
        step(t('Niveluri', 'Levels'), d.levels, 1, 60, 1, (levels) =>
          this.edit({ levels, level: Math.min(d.level, levels - 1), confirmed: false }),
        );
        if (d.placement === 'upper')
          step(t('Etaj', 'Floor'), d.level, 0, d.levels - 1, 1, (level) =>
            this.edit({ level, confirmed: false }),
          );
        step(t('Înălțime nivel · m', 'Storey height · m'), d.height, 2.5, 8, 0.1, (height) =>
          this.edit({ height, confirmed: false }),
        );
        if (d.footprint.length < 32)
          row(t('Adaugă un colț', 'Add corner'), () => {
            const footprint = [...d.footprint],
              a = footprint[d.side]!,
              b = footprint[(d.side + 1) % footprint.length]!;
            footprint.splice(d.side + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
            this.edit({ footprint, confirmed: false });
          });
        if (d.footprint.length > 3)
          row(t('Elimină ultimul colț', 'Remove last corner'), () =>
            this.edit({ footprint: d.footprint.slice(0, -1), side: 0, signSide: 0, confirmed: false }),
          );
        row(
          t('Confirm amprenta reală', 'Confirm actual footprint'),
          () => this.edit({ confirmed: !d.confirmed }),
          d.confirmed ? '✓' : '○',
        );
        break;
      }
      case 2: {
        out.push({
          kind: 'hint',
          text: t(
            'Trage punctul roz pe orice latură. Intrarea rămâne la nivelul străzii.',
            'Drag the pink dot onto any edge. The door stays at street level.',
          ),
        });
        const door = (side: number, fraction: number, width: number) => {
          const fit = fitEntrance(d.footprint, side, fraction, width);
          if (fit) this.edit({ side, width, fraction: fit.fraction });
        };
        chips(walls, d.side, (i) => door(i, 0.5, d.width), walls.length === 4);
        step(t('Lățime · m', 'Width · m'), d.width, 1, 12, 0.25, (n) => door(d.side, d.fraction, n));
        step(t('Poziție · %', 'Position · %'), Math.round(d.fraction * 100), 0, 100, 1, (n) =>
          door(d.side, n / 100, d.width),
        );
        row(t('Centrează', 'Center'), () => door(d.side, 0.5, d.width));
        break;
      }
      case 3:
        out.push({
          kind: 'field',
          text: t('Nume pe clădire', 'Sign text'),
          value: d.sign,
          change: (sign) => this.edit({ sign: sign.slice(0, 32) }),
        });
        chips(walls, d.signSide, (signSide) => this.edit({ signSide }));
        step(t('Dimensiune · m', 'Size · m'), d.signSize, 0.5, 4, 0.25, (signSize) =>
          this.edit({ signSize }),
        );
        break;
      case 4:
        ['canopy', 'plants', 'steps', 'bar', 'tables', 'pool', 'dj'].forEach((item, i) =>
          row(
            (ro
              ? ['Copertină', 'Plante', 'Trepte', 'Bar', 'Mese', 'Piscină', 'DJ']
              : ['Canopy', 'Plants', 'Steps', 'Bar', 'Tables', 'Pool', 'DJ'])[i]!,
            () =>
              this.edit({
                decor: d.decor.includes(item) ? d.decor.filter((v) => v !== item) : [...d.decor, item],
              }),
            d.decor.includes(item) ? '✓' : '○',
          ),
        );
        break;
      case 5:
        row(
          t('Iluminat LIVE', 'Live lighting'),
          () => this.edit({ lights: !d.lights }),
          d.lights ? '●' : '○',
        );
        palette('light', t('Lumină', 'Light'));
        step(t('Intensitate', 'Intensity'), d.intensity, 0, 1, 0.1, (intensity) => this.edit({ intensity }));
    }
    if (!validDesign(d))
      out.push({
        kind: 'warning',
        text: t('Verifică laturile și lățimea intrării.', 'Check the footprint and door width.'),
      });
    else {
      row(t('Salvează schița', 'Save draft'), () => this.save('draft'));
      if (this.space.role !== 'designer') {
        if (d.confirmed)
          out.push({
            kind: 'action',
            text: t('Publică modelul', 'Publish design'),
            press: () => this.save('publish'),
          });
        else
          out.push({
            kind: 'hint',
            text: t(
              'Confirmă amprenta în Clădire înainte de publicare.',
              'Confirm the footprint in Building before publishing.',
            ),
          });
        for (const version of this.space.versions)
          row(t('Restaurează versiunea ', 'Restore version ') + version, () => this.save('restore', version));
      }
    }
    return out;
  }
}
