'use client';
import { useEffect, useRef } from 'react';
import { mountVenueEditor } from '@packages/browser-core/maps/venueEditor';
import type { EditorMapProps } from '@packages/app-core/venues/editorMap';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@packages/browser-core/maps/style.css';

export default function VenueMap({ spec, onAction }: EditorMapProps) {
  const node = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof mountVenueEditor> | undefined>(undefined);
  const latest = useRef({ spec, onAction });
  useEffect(() => {
    latest.current = { spec, onAction };
    scene.current?.update(spec);
  }, [spec, onAction]);
  useEffect(() => {
    if (!node.current) return;
    const controller = mountVenueEditor(node.current, latest.current.spec, (a) => latest.current.onAction(a));
    scene.current = controller;
    return () => {
      controller.dispose();
      scene.current = undefined;
    };
  }, []);
  return (
    <div
      className="spottr-vector-map"
      role="region"
      aria-label={spec.ro ? 'Harta clubului' : 'Club map'}
      data-testid="venue-editor-map"
      ref={node}
      style={{ width: '100%', height: '100%', position: 'relative', touchAction: 'none' }}
    />
  );
}
