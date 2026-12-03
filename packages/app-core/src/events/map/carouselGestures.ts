export const MAP_CARD_GAP = 10;
export const MAP_CARD_PEEK = 20;
export const MAP_CARD_PADDING = MAP_CARD_GAP + MAP_CARD_PEEK;
export const MAP_CARD_MAX_VIEWPORT = 560;
export const MAP_CARD_HEIGHT = 160;
export const MAP_PILL_HEIGHT = 44;
export const MAP_RAIL_SPRING = { mass: 1, stiffness: 340, damping: 35, overshootClamping: true };

export function clampCarousel(value: number, min: number, max: number) {
  'worklet';
  return Math.max(min, Math.min(max, value));
}

export function carouselIndex(events: readonly { id: string }[], id: string | null, previousIndex: number) {
  const index = events.findIndex(event => event.id === id);
  return index >= 0 ? index : clampCarousel(previousIndex, 0, events.length - 1);
}

export function carouselRailWindow(length: number, anchor: number, target: number) {
  const indexes = new Set<number>();
  for (const center of [anchor, target]) {
    for (let index = Math.max(0, center - 2); index < Math.min(length, center + 3); index++) indexes.add(index);
  }
  return [...indexes].sort((a, b) => a - b);
}

export function carouselRebase(position: number, before: readonly string[], after: readonly string[], fallback: number) {
  'worklet';
  const index = Math.round(position);
  const id = before[index];
  const next = id === undefined ? -1 : after.indexOf(id);
  return next < 0 ? fallback : clampCarousel(next + position - index, 0, after.length - 1);
}

export function carouselAxis(dx: number, dy: number, horizontal: boolean) {
  'worklet';
  if (Math.abs(dy) > Math.abs(dx) * 1.15) return 'vertical';
  return horizontal ? 'horizontal' : 'ignored';
}

export function carouselReleaseTarget(start: { progress: number; target: number }, progress: number, velocity: number, travel: number) {
  'worklet';
  // Velocity is expressed in progress per second (positive opens). A slow
  // interruption under 32% of the travel goes back to the original target.
  if (velocity * travel >= 550) return 1;
  if (velocity * travel <= -550) return 0;
  const delta = progress - start.progress;
  return Math.abs(delta) >= 0.32 ? Number(delta > 0) : start.target;
}

export function carouselNeighborReveal(progress: number) {
  'worklet';
  return clampCarousel((progress - 0.46) / 0.54, 0, 1);
}

export function carouselNeedsSettle(progress: number, target: number) {
  'worklet';
  return Math.abs(progress - target) > .001;
}

export function carouselPresentationSpring(target: number, releaseVelocity?: number) {
  'worklet';
  const slowRelease = releaseVelocity !== undefined && Math.abs(releaseVelocity) < 1.2;
  return {
    // Reanimated and Motion have different default masses. Use one physical
    // model so a restrained settle on web does not ring on the native path.
    mass: 1,
    stiffness: target ? 330 : 430,
    damping: target ? (slowRelease ? 36 : 29) : 40,
    ...(releaseVelocity === undefined ? {} : { velocity: clampCarousel(releaseVelocity, -6, 6) }),
  };
}

function smoothstep(start: number, end: number, value: number) {
  'worklet';
  const t = clampCarousel((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
}

export function mapCardPresentation(progress: number, cardWidth: number, cardHeight: number, pillWidth: number, pillHeight: number, reducedMotion: boolean) {
  'worklet';
  progress = Number.isFinite(progress) ? progress : 0;
  cardWidth = Number.isFinite(cardWidth) && cardWidth > 0 ? cardWidth : 1;
  cardHeight = Number.isFinite(cardHeight) && cardHeight > 0 ? cardHeight : MAP_CARD_HEIGHT;
  pillWidth = Number.isFinite(pillWidth) ? clampCarousel(pillWidth, 1, cardWidth) : cardWidth;
  pillHeight = Number.isFinite(pillHeight) ? clampCarousel(pillHeight, 1, cardHeight) : Math.min(MAP_PILL_HEIGHT, cardHeight);
  const p = clampCarousel(progress, 0, 1);
  const settle = reducedMotion ? 0 : .016 * Math.tanh(Math.max(0, progress - 1) / .016);
  const width = pillWidth + (cardWidth - pillWidth) * (p + settle);
  const height = pillHeight + (cardHeight - pillHeight) * (p + settle);
  const artworkOpacity = reducedMotion ? smoothstep(.08, .62, p) : smoothstep(.035, .55, p);
  const detailsOpacity = reducedMotion ? smoothstep(.38, .77, p) : smoothstep(.29, .66, p);
  return {
    width,
    height,
    radius: Math.min(width / 2, height / 2, pillHeight / 2 + (21 - pillHeight / 2) * p),
    scale: reducedMotion ? 1 : width / cardWidth,
    artworkOpacity,
    detailsOpacity,
    // Text shares the artwork transform and multiplies its parent's opacity.
    detailsWithinArtwork: artworkOpacity > 0 ? Math.min(1, detailsOpacity / artworkOpacity) : 0,
    pillOpacity: 1 - (reducedMotion ? smoothstep(.10, .36, p) : smoothstep(.02, .27, p)),
  };
}

export function mapCardToggleBounds(progress: number, presentation: ReturnType<typeof mapCardPresentation>, viewport: number, cardWidth: number, cardHeight: number) {
  'worklet';
  if (progress < .55) {
    return { left: (viewport - presentation.width) / 2, bottom: 0, width: presentation.width, height: presentation.height };
  }
  // Follow the centre of the visual chevron while keeping its touch target 44pt.
  return {
    left: viewport / 2 + (cardWidth / 2 - 27) * presentation.scale - 22,
    bottom: (cardHeight - 26) * presentation.scale - 22,
    width: 44,
    height: 44,
  };
}

export function isIPhoneBrowser(userAgent: string) {
  return /\biPhone\b/i.test(userAgent);
}
