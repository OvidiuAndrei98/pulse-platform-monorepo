import { Event } from "@/core/DataProvider";
import { Coordinates } from "@packages/app-core/events/types";

export function hasEventLocation(event: Event):event is Event & {latitude:number;longitude:number} {
  return !event.locationDisputed && Number.isFinite(event.latitude) && Number.isFinite(event.longitude);
}

export function getDistanceKm(from: Coordinates, event: Event) {
  if (!hasEventLocation(event)) return undefined;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const latitudeDelta = toRadians(event.latitude - from[0]);
  const longitudeDelta = toRadians(event.longitude - from[1]);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(from[0])) *
      Math.cos(toRadians(event.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;

  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistance(distanceKm: number | undefined) {
  if (distanceKm === undefined) return "";
  if (distanceKm < 1) return `${Math.round(distanceKm * 1000)} m away`;
  return `${distanceKm.toFixed(distanceKm < 10 ? 1 : 0)} km away`;
}
