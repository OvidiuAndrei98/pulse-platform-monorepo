import { useCallback, useEffect, useRef } from "react";
import type { Map as LibreMap } from "maplibre-gl";

type Camera = {
  center: [number, number]; zoom: number; bearing: number; pitch: number;
  padding: ReturnType<LibreMap["getPadding"]>;
};
type Snapshot = { map: LibreMap; scope: string; camera: Camera };

/** A desktop selection temporarily focuses the map without replacing its overview. */
export function useMapFocusReturn(map: LibreMap | null, enabled: boolean, scope: string) {
  const previous = useRef<Snapshot | null>(null);
  useEffect(() => { previous.current = null; }, [map, enabled, scope]);

  const remember = useCallback(() => {
    if (!map || !enabled) return;
    if (previous.current?.map === map && previous.current.scope === scope) return;
    map.stop();
    const center = map.getCenter();
    previous.current = { map, scope, camera: {
      center: [center.lng, center.lat], zoom: map.getZoom(),
      bearing: map.getBearing(), pitch: map.getPitch(), padding: { ...map.getPadding() },
    } };
  }, [map, enabled, scope]);

  const restore = useCallback(() => {
    const saved = previous.current;
    previous.current = null;
    if (!enabled || !map || saved?.map !== map || saved.scope !== scope) return;
    map.stop();
    map.flyTo({ ...saved.camera, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450 });
  }, [map, enabled, scope]);

  return { remember, restore };
}
