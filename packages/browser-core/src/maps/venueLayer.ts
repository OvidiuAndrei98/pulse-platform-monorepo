import type { Map as LibreMap } from 'maplibre-gl';
import {
  compileVenues,
  buildingMix,
  confirmedVenueId,
  type VenueEvent,
} from '@packages/app-core/maps/venues';
import { venueRenderer } from './venueDetail';
const layer = 'spottr-club-surfaces';

export function venueLayer(map: LibreMap, redraw: () => void = () => {}) {
  let signature = '',
    frame = 0,
    retryAt = 0,
    stopped = false,
    events: readonly VenueEvent[] = [];
  let retry: ReturnType<typeof setTimeout> | undefined;
  let previousIds: string[] = [];
  let series: { row: VenueEvent; key: string }[] = [];
  const markerRedraw = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!stopped) redraw();
    });
  };
  const renderer = venueRenderer(layer, buildingMix, (ok) => {
    if (!ok) recover();
    else markerRedraw();
  });
  function recover() {
    signature = '';
    renderer.ready.clear();
    retryAt = Date.now() + 2000;
    clearTimeout(retry);
    retry = setTimeout(markerRedraw, 2010);
    markerRedraw();
  }
  function update(
    next: readonly VenueEvent[],
    live: ReadonlySet<string>,
    refresh: boolean,
    selectedEventId?: string,
  ) {
    if (stopped || !map.getStyle?.()?.layers?.length || Date.now() < retryAt) return;
    try {
      if (map.getZoom() < 16.35) {
        if (signature && map.getLayer(layer)) map.removeLayer(layer);
        events = [];
        series = [];
        signature = '';
        return;
      }
      const now = Date.now();
      if (refresh || events !== next) {
        events = next;
        // Keep the full revision signature off the gesture path. A catalogue
        // refresh may change an outline or a program without changing its id.
        series = next
          .filter((row) => confirmedVenueId(row) && row.latitude != null && row.longitude != null)
          .map((row) => ({
            row,
            key: JSON.stringify([
              row.id,
              row.venueId,
              row.latitude,
              row.longitude,
              row.status,
              row.startTime,
              row.endTime,
              row.program,
              row.venueDesign,
              row.bannerUrl,
            ]),
          }));
      }
      const bounds = map.getBounds(),
        center = map.getCenter();
      const nearby = series.filter(
        ({ row: e }) => Date.parse(e.endTime ?? '') > now && bounds.contains([e.longitude!, e.latitude!]),
      );
      if (!nearby.some(({ row }) => row.venueDesign)) {
        if (signature && map.getLayer(layer)) map.removeLayer(layer);
        signature = '';
        return;
      }
      const key = JSON.stringify([
        selectedEventId,
        nearby.map(({ row: e }) => [e.id, live.has(e.id)]),
        nearby.length > 8 ? [center.lng.toFixed(4), center.lat.toFixed(4)] : null,
      ]);
      if (
        !retryAt &&
        key === signature &&
        map.getLayer(layer) &&
        nearby.every((item, i) => item.key === previousIds[i])
      )
        return;
      previousIds = nearby.map((item) => item.key);
      signature = key;
      const { models } = compileVenues(
        nearby.map((item) => item.row),
        now,
        { latitude: center.lat, longitude: center.lng },
        selectedEventId,
        false,
      );
      if (retryAt && map.getLayer(layer)) map.removeLayer(layer);
      if (!map.getLayer(layer)) map.addLayer(renderer.layer);
      renderer.set(models);
      retryAt = 0;
    } catch {
      recover();
    }
  }
  function reset() {
    if (stopped) return;
    signature = '';
    retryAt = 0;
    clearTimeout(retry);
    if (map.getLayer(layer)) map.removeLayer(layer);
    if (events.length) redraw();
  }
  map.on?.('style.load', reset);
  map.on?.('webglcontextrestored', reset);
  function hits(x: number, y: number) {
    return map.getZoom() > 16.5 && map.getLayer(layer) ? renderer.hits(x, y) : [];
  }
  return {
    update,
    hits,
    hit: (x: number, y: number) => hits(x, y)[0],
    markerOpacity(rows: readonly VenueEvent[]) {
      if (
        !rows.length ||
        !renderer.ready.size ||
        !map.getLayer(layer) ||
        !rows.every((row) => {
          const id = confirmedVenueId(row);
          return id && renderer.ready.has(id);
        })
      )
        return 1;
      return 1 - buildingMix(map.getZoom());
    },
    dispose() {
      stopped = true;
      clearTimeout(retry);
      cancelAnimationFrame(frame);
      map.off?.('style.load', reset);
      map.off?.('webglcontextrestored', reset);
      if (map.getLayer(layer)) map.removeLayer(layer);
    },
  };
}
