export type MapCoordinateEvent = { id: string; latitude?: number | null; longitude?: number | null };
export type Coordinate = { latitude: number; longitude: number };
export const DEFAULT_CENTER: Coordinate = { latitude: 44.4323, longitude: 26.1063 };
export function validCoordinate(value: Coordinate | null | undefined): value is Coordinate {
  return !!value && Number.isFinite(value.latitude) && Number.isFinite(value.longitude) && Math.abs(value.latitude) <= 90 && Math.abs(value.longitude) <= 180;
}
export function project(point: Coordinate, zoom: number) {
  const size = 256 * 2 ** zoom, sin = Math.sin(Math.max(-85.0511, Math.min(85.0511, point.latitude)) * Math.PI / 180);
  return { x: (point.longitude + 180) / 360 * size, y: (.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}
export function zoomForDistance(km: number) { return Math.max(3, Math.min(18, Math.log2(40075 / Math.max(1, km * 2)))) }
export type Point = { x: number; y: number };
export function unproject(point: Point, zoom: number): Coordinate {
  const size = 256 * 2 ** zoom;
  return { longitude: point.x / size * 360 - 180, latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * point.y / size))) * 180 / Math.PI };
}
