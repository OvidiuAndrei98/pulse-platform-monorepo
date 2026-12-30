'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, ChevronRight } from 'lucide-react';
import { ApiClient } from '@packages/api-client/client';
import { useDataProvider } from '@/core/DataProviderContext';
import { VenuePicker } from '@packages/app-core/venues/picker';
import type { LocationPatch, Control } from '@packages/app-core/venues/domain';
import { dragPreview, projection, type Preview } from '@packages/app-core/venues/preview';
import styles from './clubs.module.css';
import dynamic from 'next/dynamic';
const PinMap = dynamic(() => import('@/features/events/map/VectorEventMap').then((m) => m.VectorEventMap), {
  ssr: false,
});
const noop = () => {};
function Pin({ pin }: { pin: Extract<Control, { kind: 'pin' }> }) {
  const [view, setView] = useState<{ center: typeof pin.center; zoom: number }>();
  const label = pin.ro ? 'Alege pe hartă' : 'Choose on map';
  if (!view)
    return (
      <button type="button" onClick={() => setView({ center: pin.center, zoom: pin.zoom })}>
        <MapPin size={18} />
        &nbsp;{label}
      </button>
    );
  return (
    <>
      <div className={styles.pinMap}>
        <PinMap
          {...view}
          events={[]}
          location={null}
          selected={null}
          label={label}
          errorLabel={pin.ro ? 'Harta nu este disponibilă' : 'Map unavailable'}
          retryLabel={pin.ro ? 'Reîncearcă' : 'Retry'}
          clusterLabel={() => ''}
          onViewport={(center, zoom) => setView({ center, zoom })}
          onGroup={noop}
          onSelect={noop}
          onSelectedPoint={noop}
        />
        <MapPin aria-hidden size={34} fill="#ff0050" color="white" />
      </div>
      <button
        type="button"
        className={styles.action}
        disabled={view.zoom < 14}
        onClick={() => {
          pin.select(view.center.latitude, view.center.longitude);
          setView(undefined);
        }}
      >
        {view.zoom < 14
          ? pin.ro
            ? 'Apropie harta pentru precizie'
            : 'Zoom in for precision'
          : pin.ro
            ? 'Fixează pinul aici'
            : 'Set pin here'}
      </button>
      <button type="button" onClick={() => setView(undefined)}>
        {pin.ro ? 'Închide harta' : 'Close map'}
      </button>
    </>
  );
}
function Model({ preview }: { preview: Preview }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [temp, set] = useState(preview.design);
  useEffect(() => set(preview.design), [preview.design]);
  const p = projection({ ...preview, design: temp });
  function pos(e: React.PointerEvent<SVGSVGElement>) {
    const m = e.currentTarget.getScreenCTM()!.inverse();
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
  }
  return (
    <svg
      viewBox="0 0 320 212"
      className={styles.preview}
      style={{ touchAction: preview.plan ? 'none' : 'pan-y' }}
      onPointerDown={(e) => {
        if (preview.plan) {
          start.current = pos(e);
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }}
      onPointerMove={(e) => {
        if (start.current) set(dragPreview(preview, start.current, pos(e)));
      }}
      onPointerCancel={() => {
        start.current = null;
        set(preview.design);
      }}
      onPointerUp={(e) => {
        if (start.current) {
          preview.commit?.(dragPreview(preview, start.current, pos(e)));
          start.current = null;
        }
      }}
    >
      {p.faces.map((face, i) => (
        <g key={i}>
          <polygon points={face.points} fill={face.fill} />
          <polygon points={face.points} fill="black" opacity={face.shade} stroke="#ffffff" strokeWidth=".5" />
        </g>
      ))}
      {p.vertices.map((pt, i) => (
        <circle key={i} cx={pt.x} cy={pt.y} r={5} fill="white" />
      ))}
      {p.door && <circle cx={p.door.x} cy={p.door.y} r={5} fill="#ff0050" stroke="white" />}
      {p.sign && (
        <text x={p.sign.x} y={p.sign.y} fill="white" textAnchor="middle" fontSize="10">
          {temp.sign}
        </text>
      )}
    </svg>
  );
}
export function Item({ item: c }: { item: Control }) {
  switch (c.kind) {
    case 'pin':
      return <Pin pin={c} />;
    case 'range':
      return (
        <label className={styles.range}>
          <span>{c.text}</span>
          <input
            type="range"
            min={c.min}
            max={c.max}
            value={c.value}
            step={c.step}
            onChange={(e) => c.change(e.target.valueAsNumber)}
          />
          <output>{Number(c.value.toFixed(2))}</output>
        </label>
      );
    case 'heading':
      return <h2>{c.text}</h2>;
    case 'warning':
    case 'status':
    case 'hint':
      return (
        <p role={c.kind === 'warning' ? 'alert' : undefined} className={styles[c.kind]}>
          {c.text}
        </p>
      );
    case 'preview':
      return <Model preview={c.preview} />;
    case 'field':
      return (
        <label>
          {c.text}
          <input value={c.value} onChange={(e) => c.change(e.target.value)} />
        </label>
      );
    case 'chips':
      return (
        <div className={c.compact ? styles.segments : styles.chips}>
          {c.items.map(({ label, active, press }, i) => (
            <button type="button" aria-label={label} aria-pressed={active} key={i} onClick={press}>
              {label.startsWith('#') ? <i style={{ background: label }} /> : label}
            </button>
          ))}
        </div>
      );
    case 'row':
      return (
        <button type="button" className={styles.row} onClick={c.press}>
          {c.picture ? <img alt="" src={c.picture} width={48} height={48} /> : <MapPin size={18} />}
          <span>
            {c.text}
            {c.note && <small>{c.note}</small>}
          </span>
          <ChevronRight size={17} />
        </button>
      );
    default:
      return (
        <button type="button" className={styles[c.kind]} onClick={c.press}>
          {c.text}
        </button>
      );
  }
}

export function ClubPicker({ ro, choose }: { ro: boolean; choose: (patch: LocationPatch) => void }) {
  const uid = useDataProvider().user?.properties.id;
  const [, render] = useState(0);
  const picker = useMemo(
    () =>
      new VenuePicker(
        (q, cursor) =>
          ApiClient.instance.get('/venues', { params: { query: { q, cursor } }, cache: 'no-store' }),
        () => render((n) => n + 1),
        (f, ms) => setTimeout(f, ms),
      ),
    [uid],
  );
  useEffect(() => {
    const key = 'club-picker:' + uid;
    picker.start(sessionStorage.getItem(key) ?? undefined);
    sessionStorage.removeItem(key);
    return () => picker.dispose();
  }, [picker, uid]);
  const controls = picker.controls(ro, choose);
  return controls.length ? (
    <div className={styles.shell} style={{ padding: 0, margin: 0 }}>
      <section>
        {controls.map((item, i) => (
          <Item item={item} key={item.kind + i} />
        ))}
      </section>
    </div>
  ) : null;
}
