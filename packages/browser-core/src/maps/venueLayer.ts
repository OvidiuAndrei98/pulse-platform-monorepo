import type { Map as LibreMap, GeoJSONSource } from 'maplibre-gl';
import { compileVenues, buildingMix, type VenueEvent } from '@packages/app-core/maps/venues';

const layer = 'spottr-club-surfaces';
export function venueLayer(map: LibreMap) {
  let ids = new Set<string>(),
    last = '',
    failed = false;
  function update(events: readonly VenueEvent[], live: ReadonlySet<string>, refresh: boolean) {
    if (
      failed ||
      map.getZoom() < 16.35 ||
      (!events.some((e) => e.venueDesign) && !ids.size) ||
      !map.getStyle?.()?.layers?.length
    )
      return;
    try {
      const bounds = map.getBounds(),
        center = map.getCenter();
      const nearby = events.filter(
        (e) =>
          e.venueDesign &&
          e.latitude != null &&
          e.longitude != null &&
          bounds.contains([e.longitude, e.latitude]),
      );
      const signature = nearby.map((e) => e.id + ':' + Number(live.has(e.id))).join(',');
      if (!refresh && signature === last && map.getLayer(layer)) return;
      if (!nearby.length && !ids.size) return;
      last = signature;
      const compiled = compileVenues(nearby, Date.now(), { latitude: center.lat, longitude: center.lng });
      const source = map.getSource<GeoJSONSource>(layer);
      if (!source) map.addSource(layer, { type: 'geojson', data: compiled.data });
      else source.setData(compiled.data);
      if (!map.getLayer(layer))
        map.addLayer({
          id: layer,
          type: 'fill-extrusion',
          source: layer,
          minzoom: 16.5,
          paint: {
            'fill-extrusion-color': ['get', 'color'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-height': ['get', 'top'],
            'fill-extrusion-opacity': [
              'interpolate',
              ['linear'],
              ['zoom'],
              16.5,
              0,
              16.825,
              0.15625,
              17.15,
              0.5,
              17.475,
              0.84375,
              17.8,
              1,
            ],
          },
        });
      ids = compiled.ids;
    } catch {
      failed = true;
      ids.clear();
    }
  }
  function markerOpacity(events: readonly VenueEvent[]) {
    const e = events[0];
    if (
      events.length !== 1 ||
      !e?.venueId ||
      !ids.has(e.venueId) ||
      !map.getLayer(layer) ||
      !map.isSourceLoaded(layer)
    )
      return 1;
    return 1 - buildingMix(map.getZoom());
  }
  function hit(x: number, y: number) {
    if (!ids.size || map.getZoom() <= 16.5 || !map.getLayer(layer)) return;
    const features = map.queryRenderedFeatures([x, y], { layers: [layer] });
    return features.map((f) => String(f.properties?.venue ?? '')).find((id) => ids.has(id));
  }
  return {
    update,
    markerOpacity,
    hit,
    dispose() {
      if (!ids.size && !last) return;
      if (map.getLayer(layer)) map.removeLayer(layer);
      if (map.getSource(layer)) map.removeSource(layer);
    },
  };
}
