'use client';
import { useEffect, useRef, useState } from 'react';
import { styleGlyph } from '@packages/app-core/maps/venueScene';
import { MapPin, ChevronRight } from 'lucide-react';
import type { Control } from '@packages/app-core/venues/domain';
import type { EditorMapProps } from '@packages/app-core/venues/editorMap';
import styles from './clubs.module.css';
import dynamic from 'next/dynamic';
const PinMap = dynamic(() => import('@/features/events/map/VectorEventMap').then((m) => m.VectorEventMap), {
  ssr: false,
});
const noop = () => {};
const noEvents: never[] = [];
function Pin({ pin }: { pin: Extract<Control, { kind: 'pin' }> }) {
  const [locating, setLocating] = useState(false);
  const [denied, setDenied] = useState(false);
  const pending = useRef(0);
  useEffect(
    () => () => {
      pending.current++;
    },
    [],
  );
  const locate = () => {
    const n = ++pending.current;
    setDenied(false);
    setLocating(true);
    function fail() {
      if (n !== pending.current) return;
      setLocating(false);
      setDenied(true);
    }
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (n !== pending.current) return;
        setLocating(false);
        pin.select?.({ latitude: coords.latitude, longitude: coords.longitude }, 17);
      },
      fail,
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  return (
    <>
      <div className={styles.pinMap} data-still={!pin.select || undefined}>
        <PinMap
          center={pin.center}
          zoom={pin.zoom}
          events={noEvents}
          location={null}
          selected={null}
          label={pin.ro ? 'Locație' : 'Location'}
          errorLabel={pin.ro ? 'Harta nu este disponibilă' : 'Map unavailable'}
          retryLabel={pin.ro ? 'Reîncearcă' : 'Retry'}
          clusterLabel={() => ''}
          onViewport={pin.select ?? noop}
          onGroup={noop}
          onSelect={noop}
          onSelectedPoint={noop}
        />
        <MapPin aria-hidden size={34} fill="#ff0050" color="white" />
      </div>
      {pin.select && (
        <div className={styles.chips}>
          <button
            type="button"
            aria-label={pin.ro ? 'Apropie' : 'Zoom in'}
            onClick={() => pin.select?.(pin.center, Math.min(20, pin.zoom + (pin.zoom < 14 ? 3 : 1)))}
          >
            +
          </button>
          <button
            type="button"
            aria-label={pin.ro ? 'Depărtează' : 'Zoom out'}
            onClick={() => pin.select?.(pin.center, Math.max(3, pin.zoom - 1))}
          >
            −
          </button>
          <button type="button" disabled={locating} onClick={locate} data-testid="venue-locate">
            {locating ? '…' : pin.ro ? 'Folosește poziția mea' : 'Use my location'}
          </button>
        </div>
      )}
      {denied && (
        <p role="status" className={styles.hint}>
          {pin.ro
            ? 'Poziția nu este disponibilă. Mută harta sub pin.'
            : 'Your location is unavailable. Move the map under the pin.'}
        </p>
      )}
    </>
  );
}
const VenueMap = dynamic(() => import('./VenueMap'), { ssr: false });
function Model({ preview }: { preview: EditorMapProps }) {
  return <VenueMap key={preview.spec.version} spec={preview.spec} onAction={preview.onAction} />;
}
function Range({ c }: { c: Extract<Control, { kind: 'range' }> }) {
  const [value, setValue] = useState<number>();
  const pending = useRef<number | undefined>(undefined);
  const end = () => {
    const v = pending.current;
    pending.current = undefined;
    setValue(undefined);
    if (v !== undefined && v !== c.value) c.change(v);
  };
  return (
    <label className={styles.range}>
      <span>{c.text}</span>
      <input
        type="range"
        min={c.min}
        max={c.max}
        value={value ?? c.value}
        step={c.step}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pending.current = c.value;
        }}
        onChange={(e) => {
          const v = e.target.valueAsNumber;
          if (pending.current === undefined) c.change(v);
          else {
            pending.current = v;
            setValue(v);
          }
        }}
        onPointerUp={end}
        onBlur={end}
        onPointerCancel={() => {
          pending.current = undefined;
          setValue(undefined);
        }}
      />
      <output>{Number((value ?? c.value).toFixed(2))}</output>
    </label>
  );
}
export function Item({ item: c }: { item: Control }) {
  switch (c.kind) {
    case 'pin':
      return <Pin pin={c} />;
    case 'range':
      return <Range c={c} />;
    case 'heading':
      return <h2>{c.text}</h2>;
    case 'warning':
    case 'status':
    case 'hint':
      return (
        <p
          data-testid={c.testID}
          role={c.kind === 'warning' ? 'alert' : undefined}
          className={styles[c.kind]}
        >
          {c.text}
        </p>
      );
    case 'preview':
      return <Model preview={c.preview} />;
    case 'field':
      return (
        <label>
          {c.text}
          <input
            data-testid={c.testID}
            placeholder={c.placeholder}
            autoComplete="off"
            data-dialog-initial-focus={c.testID === 'event-venue-input' || undefined}
            value={c.value}
            onChange={(e) => c.change(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
        </label>
      );
    case 'chips':
      return (
        <div
          className={
            c.variant === 'styles'
              ? styles.swatches
              : c.variant === 'steps'
                ? styles.steps
                : c.compact
                  ? styles.segments
                  : styles.chips
          }
        >
          {c.items.map(({ label, active, press }, i) => (
            <button type="button" aria-label={label} aria-pressed={active} key={i} onClick={press}>
              {c.variant === 'styles' && (
                <svg aria-hidden viewBox="0 0 120 62" width="100%" height={56}>
                  {styleGlyph(i).map(({ path, fill }, j) => (
                    <path key={j} d={path} fill={fill} />
                  ))}
                </svg>
              )}
              {label.startsWith('#') ? <i style={{ background: label }} /> : label}
            </button>
          ))}
        </div>
      );
    case 'row':
      if (c.toggle !== undefined)
        return (
          <button
            type="button"
            className={styles.row}
            onClick={c.press}
            data-testid={c.testID}
            role="switch"
            aria-checked={c.toggle}
          >
            {c.text}
            <i aria-hidden className={styles.toggle} />
          </button>
        );
      return (
        <button type="button" data-testid={c.testID} className={styles.row} onClick={c.press}>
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
        <button type="button" data-testid={c.testID} className={styles[c.kind]} onClick={c.press}>
          {c.text}
        </button>
      );
  }
}

export function LocationControls({ items }: { items: Control[] }) {
  return (
    <div className={styles.shell} style={{ padding: 0, margin: 0 }}>
      <section>
        {items.map((item, i) => (
          <Item item={item} key={item.testID ?? item.kind + i} />
        ))}
      </section>
    </div>
  );
}
