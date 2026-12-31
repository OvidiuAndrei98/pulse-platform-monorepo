import { geometryError } from '../maps/venueGeometry';
import type { Design } from '../maps/venues';

type Destination = {
  latitude?: number | null;
  longitude?: number | null;
  locationDisputed?: boolean;
  venueId?: string;
  venueDesign?: unknown;
  association?: { status: string };
  status?: string;
  endTime?: string;
};

// Take the event itself, never a marker adjusted for a map cluster. The public
// API only attaches a published design matching the confirmed venue revision.
export function eventDirections(event?: Destination, now = Date.now()): string | undefined {
  if (!event || event.locationDisputed || event.association?.status === 'disputed') return;
  const { latitude, longitude } = event;
  if (
    latitude == null ||
    longitude == null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return;
  const url = (lat: number, lon: number) =>
    'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(lat + ',' + lon);
  const design = event.venueDesign as Design | undefined;
  if (
    event.venueId &&
    (!event.status || event.status === 'published') &&
    (!event.association || event.association.status === 'confirmed') &&
    event.endTime &&
    Date.parse(event.endTime) > now &&
    (design?.schemaVersion === 2 || design?.schemaVersion === 3) &&
    design.confirmed &&
    design.entrance &&
    design.anchor &&
    Math.abs(design.anchor.latitude - latitude) <= 1e-8 &&
    Math.abs(design.anchor.longitude - longitude) <= 1e-8
  ) {
    try {
      if (!geometryError(design, true)) {
        return url(design.entrance.latitude, design.entrance.longitude);
      }
    } catch {
      // Older caches or a malformed geometry must not break factual navigation.
    }
  }
  return url(latitude, longitude);
}
