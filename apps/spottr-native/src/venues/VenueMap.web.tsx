import React, { useEffect, useRef } from 'react';
import { mountVenueEditor } from '@packages/browser-core/maps/venueEditor';
import type { EditorMapProps } from '@packages/app-core/venues/editorMap';
import { loadMapStyles } from '../map/mapStyles.web';

export function VenueMap(props: EditorMapProps) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof mountVenueEditor> | undefined>(undefined);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    let active = true;
    void loadMapStyles().then(() => {
      if (!active || !host.current) return;
      scene.current = mountVenueEditor(host.current, latest.current.spec, action => {
        if (active) latest.current.onAction(action);
      });
    }).catch(() => {
      if (active) latest.current.onAction({ kind: 'status', status: 'error' });
    });
    return () => {
      active = false;
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, []);
  useEffect(() => { scene.current?.update(props.spec); }, [props.spec]);
  return <div ref={host} role="region" aria-label={props.spec.ro ? 'Harta clubului' : 'Club map'}
    className="spottr-vector-map" data-testid="venue-editor-map"
    style={{ height: '100%', width: '100%', position: 'relative', touchAction: 'none' }} />;
}
