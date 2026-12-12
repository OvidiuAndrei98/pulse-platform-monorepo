export const IOS_EVENT_PIN_PATH = 'M10 4H21L27 10V20Q27 24 23 27L17 32Q16 33 15 32L9 27Q5 24 5 20V9Q5 4 10 4Z';
export const IOS_EVENT_PIN_COLOR = '#FF0050';
export const IOS_EVENT_PIN_VIEW_BOX = '0 0 32 36';
// Render the original 28×32 artwork at 115%, independently of the tap box.
export const IOS_EVENT_PIN_WIDTH = 32.2;
export const IOS_EVENT_PIN_HEIGHT = 36.8;
// The artwork frame reserves space for the aura. Interaction uses a separate 44 pt square.
export const MAP_MARKER_HIT_SIZE = 44;
export const IOS_EVENT_PIN_HIT_SIZE = 64;
export const IOS_EVENT_PIN_SELECTED_HIT_SIZE = 64;
export const IOS_EVENT_PIN_SELECTED_SCALE = 1.15;
export const IOS_EVENT_PIN_SELECT_MS = 220;
export const IOS_EVENT_PIN_OUTLINE_COLOR = '#FFF4F7';

// The quadratic at the tip peaks at y=32.5 (not at its control point y=33).
// The SVG is centered in its view and preserves its width-limited aspect ratio.
const units = IOS_EVENT_PIN_WIDTH / 32;
// Clip a centered stroke to keep 1 pt inside the path at the selected scale.
export const IOS_EVENT_PIN_OUTLINE_STROKE = 2 / (units * IOS_EVENT_PIN_SELECTED_SCALE);
export const IOS_EVENT_PIN_OFFSET_Y = (18 - 32.5) * units;
export const IOS_EVENT_PIN_TIP_ORIGIN_Y = IOS_EVENT_PIN_HEIGHT / 2 - IOS_EVENT_PIN_OFFSET_Y;
export const IOS_EVENT_PIN_CENTER_Y = 18.25;
export const IOS_EVENT_PIN_AURA_ORIGIN_Y = IOS_EVENT_PIN_HEIGHT / 2 + (IOS_EVENT_PIN_CENTER_Y - 18) * units;
export const IOS_EVENT_PIN_AURA_BLUR = 0.9;
export const IOS_EVENT_PIN_AURA_BLUR_PT = IOS_EVENT_PIN_AURA_BLUR * units;
export const IOS_EVENT_PIN_GLOW_RADIUS_X = 11;
export const IOS_EVENT_PIN_GLOW_RADIUS_Y = 32.5 - IOS_EVENT_PIN_CENTER_Y;
// Compositing this tint at 85% over #FF0050 gives #FF5578 at the peak.
const glowTint = '#FF647F';
export const IOS_EVENT_PIN_GLOW_STOPS = [
  { offset: 0, color: glowTint, opacity: 0.85 },
  { offset: 0.25, color: glowTint, opacity: 0.74 },
  { offset: 0.50, color: glowTint, opacity: 0.46 },
  { offset: 0.75, color: glowTint, opacity: 0.14 },
  { offset: 1, color: glowTint, opacity: 0 },
] as const;

export const LIVE_PIN_PERIOD_MS = 2200;
export const LIVE_PIN_AURA_START_MS = 240;
export const LIVE_PIN_GLOW_TRAVEL_MS = 495;
export const LIVE_PIN_GLOW_PEAK_MS = LIVE_PIN_AURA_START_MS - 150;
export const LIVE_PIN_GLOW_END_MS = 560;
export const LIVE_PIN_GLOW_INITIAL_SCALE = 0.18;
// Let the glowing shoulder travel beyond the mask before the light fades out.
// The color at the center is already established while the field is still small.
export const LIVE_PIN_GLOW_MAX_SCALE = 2.55;
export const LIVE_PIN_AURA_DURATION_MS = 900;
export const LIVE_PIN_AURA_PEAK_MS = 350;
export const LIVE_PIN_AURA_END_MS = LIVE_PIN_AURA_START_MS + LIVE_PIN_AURA_DURATION_MS;
export const LIVE_PIN_MAX_SCALE = 1.38;
export const LIVE_PIN_AURA_PEAK = 0.42;
export const LIVE_PIN_STATIC_SCALE = 1.22;
export const LIVE_PIN_STATIC_OPACITY = 0.42;

function grow(t: number, start: number, end: number) {
  'worklet';
  const remaining = 1 - Math.max(0, Math.min(1, t));
  return start + (end - start) * (1 - remaining * remaining * remaining);
}

function fade(t: number, start: number, peak: number, end: number, opacity: number) {
  'worklet';
  if (t <= start || t >= end) return 0;
  return opacity * (t <= peak ? (t - start) / (peak - start) : (end - t) / (end - peak));
}

export function livePinAuraFrame(elapsed: number) {
  'worklet';
  const t = Math.max(0, Math.min(1, elapsed / LIVE_PIN_GLOW_TRAVEL_MS));
  const glowOpacity = elapsed <= LIVE_PIN_AURA_START_MS
    ? Math.max(0, Math.min(1, elapsed / LIVE_PIN_GLOW_PEAK_MS))
    : Math.max(0, (LIVE_PIN_GLOW_END_MS - elapsed) / (LIVE_PIN_GLOW_END_MS - LIVE_PIN_AURA_START_MS));
  return {
    glowScale: LIVE_PIN_GLOW_INITIAL_SCALE + (LIVE_PIN_GLOW_MAX_SCALE - LIVE_PIN_GLOW_INITIAL_SCALE) * t * t * (3 - 2 * t),
    glowOpacity,
    auraScale: grow((elapsed - LIVE_PIN_AURA_START_MS) / LIVE_PIN_AURA_DURATION_MS, 1, LIVE_PIN_MAX_SCALE),
    auraOpacity: fade(elapsed, LIVE_PIN_AURA_START_MS, LIVE_PIN_AURA_PEAK_MS, LIVE_PIN_AURA_END_MS, LIVE_PIN_AURA_PEAK),
  };
}

export type PinViewport = readonly [west: number, south: number, east: number, north: number];

export function pinIsInViewport(latitude: number, longitude: number, bounds?: PinViewport) {
  if (!bounds || !bounds.every(Number.isFinite)) return true;
  const [west, south, east, north] = bounds;
  if (latitude < south || latitude > north) return false;
  if (east - west >= 360) return true;
  const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;
  return wrap(longitude - west) <= wrap(east - west);
}

// Fixed frame includes the LIVE badge and complete glow on every platform.
export const EVENT_MARKER_HEIGHT = 80;
export const EVENT_MARKER_BODY_CENTER_Y = 48;
export const EVENT_MARKER_OFFSET_Y = IOS_EVENT_PIN_OFFSET_Y + EVENT_MARKER_HEIGHT / 2 - EVENT_MARKER_BODY_CENTER_Y;
export const CLUSTER_MARKER_OFFSET_Y = EVENT_MARKER_HEIGHT / 2 - EVENT_MARKER_BODY_CENTER_Y;
export const LIVE_BADGE_BACKGROUND = '#8f123d';
export const CLUSTER_BACKGROUND = '#25171f';

export function mapMarkerCount(count:number, cluster:boolean) {
  const limit=cluster?999:99;
  return count>limit ? limit+'+' : String(count);
}
