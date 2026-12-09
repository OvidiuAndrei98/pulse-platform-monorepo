import boundaries from './homeCityBoundaries.json';
import { eventCities } from './constants';

export const DEFAULT_HOME_CITY = 'Bucuresti';

function normalized(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Event rows with no country field belong to the existing Romanian venue catalog. */
export function canonicalHomeCity(name: string, country?: string | null): string | null {
  if (country && !['ro', 'rou', 'romania'].includes(normalized(country))) return null;
  const city = normalized(name).replace(/[\s,-]+/g, ' ').trim().replace(/^municipiul /, '');
  if (/^(?:(?:bucharest|bucuresti) )?sector(?:ul)? ?[1-6]$/.test(city) ||
      /^sector(?:ul)? ?[1-6] (?:bucharest|bucuresti)$/.test(city) || city === 'bucharest') return 'Bucuresti';
  if (city === 'cluj' || city === 'cluj napoca') return 'Cluj-Napoca';
  return eventCities.find(item => normalized(item) === city) ?? null;
}

type PositionResolution =
  | { status: 'confirmed'; city: string }
  | { status: 'imprecise' | 'unresolved' };

// Coordinates in the boundary file are [longitude, latitude] (GeoJSON order).
// Use a local tangent plane for the uncertainty circle; the winding test uses the original rings.
function classifyRing(ring: number[][], lat: number, lon: number, uncertainty: number) {
  const xMetres = 111320 * Math.cos(lat * Math.PI / 180);
  let inside = false;
  let nearBoundary = false;
  let previous = ring[0];
  for (const point of ring) {
    const [x0, y0] = previous ?? [];
    const [x1, y1] = point;
    previous = point;
    if (x0 === undefined || y0 === undefined || x1 === undefined || y1 === undefined) continue;
    if ((y0 > lat) !== (y1 > lat) && lon < (x1 - x0) * (lat - y0) / (y1 - y0) + x0) inside = !inside;
    const x = (x0 - lon) * xMetres;
    const y = (y0 - lat) * 111320;
    const dx = (x1 - x0) * xMetres;
    const dy = (y1 - y0) * 111320;
    const squared = dx * dx + dy * dy;
    const t = squared > 0 ? Math.max(0, Math.min(1, -(x * dx + y * dy) / squared)) : 0;
    if ((x + t * dx) ** 2 + (y + t * dy) ** 2 <= uncertainty ** 2) nearBoundary = true;
  }
  return { inside, nearBoundary };
}

export function resolveHomePosition(latitude: number, longitude: number, accuracy: number | null): PositionResolution {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return { status: 'unresolved' };
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 2000) return { status: 'imprecise' };
  for (const [city, polygons] of Object.entries(boundaries)) {
    for (const polygon of polygons) {
      const [exterior, ...holes] = polygon.map(ring => classifyRing(ring, latitude, longitude, Math.max(accuracy, 100)));
      if (!exterior) continue;
      if (exterior.nearBoundary || holes.some(hole => hole.nearBoundary)) return { status: 'imprecise' };
      if (exterior.inside && !holes.some(hole => hole.inside)) return { status: 'confirmed', city };
    }
  }
  return { status: 'unresolved' };
}
