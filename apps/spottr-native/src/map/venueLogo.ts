import { confirmedVenueId, type VenueEvent } from '@packages/app-core/maps/venues';
import { localPoint } from '@packages/app-core/maps/venueGeometry';
import type { Coordinate } from '@packages/app-core/maps/geometry';

// A sign may only reference an owned event image served by this build's API.
// Neither arbitrary remote URLs nor local paths go through ImageManipulator.
export function allowedVenueBanner(uri: string | undefined, api: string) {
  if (!uri || uri.length > 1024) return false;
  try {
    const source = new URL(uri),
      base = new URL(api);
    const prefix = base.pathname.replace(/\/+$/, '') + '/media/events/';
    return (
      source.protocol === 'https:' &&
      source.origin === base.origin &&
      !source.username &&
      !source.password &&
      !source.search &&
      !source.hash &&
      source.pathname.startsWith(prefix) &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/[a-f0-9]{32}\.(?:webp|jpe?g|png)$/i.test(
        source.pathname.slice(prefix.length),
      )
    );
  } catch {
    return false;
  }
}

export function mapVenueLogos(
  events: readonly VenueEvent[],
  center: Coordinate,
  zoom: number,
  now: number,
  selected: string | null,
) {
  const sources = new Map<string, string>();
  if (zoom < 16.35) return sources;
  const rows = events.filter(
    (row) =>
      confirmedVenueId(row) &&
      (!row.status || row.status === 'published') &&
      Date.parse(row.endTime ?? '') > now &&
      row.latitude != null &&
      row.longitude != null,
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const focus = selected ? byId.get(selected)?.venueId : undefined;
  const logos = rows.flatMap((row) => {
    const ref = row.venueDesign?.appearance?.logoEventId,
      source = ref && byId.get(ref);
    if (!row.venueDesign?.confirmed || !source || source.venueId !== row.venueId || !source.bannerUrl)
      return [];
    const p = localPoint(center, [row.longitude!, row.latitude!]);
    return [
      {
        eventId: source.id,
        url: source.bannerUrl,
        priority: row.venueId === focus ? -1 : Math.hypot(p.x, p.y),
      },
    ];
  });
  for (const item of logos.sort((a, b) => a.priority - b.priority)) {
    if (item.priority > 1000) break;
    sources.set(item.eventId, item.url);
    if (sources.size === 8) break;
  }
  return sources;
}
