import {
  EVENT_MARKER_HEIGHT, EVENT_MARKER_BODY_CENTER_Y, LIVE_BADGE_BACKGROUND, CLUSTER_BACKGROUND,
  IOS_EVENT_PIN_AURA_BLUR_PT, IOS_EVENT_PIN_AURA_ORIGIN_Y, IOS_EVENT_PIN_CENTER_Y, IOS_EVENT_PIN_COLOR,
  IOS_EVENT_PIN_GLOW_RADIUS_X, IOS_EVENT_PIN_GLOW_RADIUS_Y, IOS_EVENT_PIN_GLOW_STOPS,
  IOS_EVENT_PIN_HEIGHT, IOS_EVENT_PIN_HIT_SIZE, IOS_EVENT_PIN_OUTLINE_COLOR, IOS_EVENT_PIN_OUTLINE_STROKE,
  IOS_EVENT_PIN_PATH, IOS_EVENT_PIN_SELECTED_HIT_SIZE, IOS_EVENT_PIN_SELECTED_SCALE, IOS_EVENT_PIN_SELECT_MS,
  IOS_EVENT_PIN_TIP_ORIGIN_Y, IOS_EVENT_PIN_VIEW_BOX, IOS_EVENT_PIN_WIDTH,
  LIVE_PIN_AURA_START_MS, LIVE_PIN_AURA_PEAK_MS, LIVE_PIN_AURA_END_MS, LIVE_PIN_AURA_PEAK,
  LIVE_PIN_GLOW_END_MS, LIVE_PIN_GLOW_INITIAL_SCALE, LIVE_PIN_GLOW_MAX_SCALE,
  LIVE_PIN_GLOW_PEAK_MS, LIVE_PIN_GLOW_TRAVEL_MS,
  LIVE_PIN_MAX_SCALE, LIVE_PIN_PERIOD_MS, LIVE_PIN_STATIC_OPACITY, LIVE_PIN_STATIC_SCALE,
} from '@packages/app-core/maps/eventPin';

const svgNs = 'http://www.w3.org/2000/svg';
let pinLayerId = 0;

function svgShape(name: string) {
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', IOS_EVENT_PIN_VIEW_BOX);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('spottr-ios-pin-shape', name);
  return svg;
}

export function iosEventPinShape(aura = false) {
  const svg = svgShape(aura ? 'spottr-ios-pin-aura' : 'spottr-ios-pin-body');
  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute('d', IOS_EVENT_PIN_PATH);
  path.setAttribute('fill', IOS_EVENT_PIN_COLOR);
  svg.append(path);
  return svg;
}

export function iosEventPinGlow() {
  const svg = svgShape('spottr-ios-pin-glow');
  const id = ++pinLayerId;
  const defs = document.createElementNS(svgNs, 'defs');
  const clip = pinInteriorClip(id);
  const gradient = document.createElementNS(svgNs, 'radialGradient'); gradient.id = `spottr-pin-core-${id}`;
  for (const { offset, color, opacity } of IOS_EVENT_PIN_GLOW_STOPS) {
    const stop = document.createElementNS(svgNs, 'stop');
    stop.setAttribute('offset', String(offset)); stop.setAttribute('stop-color', color);
    stop.setAttribute('stop-opacity', String(opacity)); gradient.append(stop);
  }
  defs.append(clip, gradient);
  const masked = document.createElementNS(svgNs, 'g'); masked.setAttribute('clip-path', `url(#${clip.id})`);
  const core = document.createElementNS(svgNs, 'ellipse'); core.classList.add('spottr-ios-pin-glow-core');
  core.setAttribute('cx', '16'); core.setAttribute('cy', String(IOS_EVENT_PIN_CENTER_Y));
  core.setAttribute('rx', String(IOS_EVENT_PIN_GLOW_RADIUS_X)); core.setAttribute('ry', String(IOS_EVENT_PIN_GLOW_RADIUS_Y));
  core.setAttribute('fill', `url(#${gradient.id})`);
  masked.append(core); svg.append(defs, masked);
  return svg;
}

function pinInteriorClip(id: number) {
  const clip = document.createElementNS(svgNs, 'clipPath'); clip.id = `spottr-pin-mask-${id}`;
  const path = document.createElementNS(svgNs, 'path'); path.setAttribute('d', IOS_EVENT_PIN_PATH);
  clip.append(path);
  return clip;
}

export function iosEventPinOutline() {
  const svg = svgShape('spottr-ios-pin-outline');
  const defs = document.createElementNS(svgNs, 'defs');
  const clip = pinInteriorClip(++pinLayerId);
  defs.append(clip);
  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute('d', IOS_EVENT_PIN_PATH);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', IOS_EVENT_PIN_OUTLINE_COLOR);
  path.setAttribute('stroke-width', String(IOS_EVENT_PIN_OUTLINE_STROKE));
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('clip-path', `url(#${clip.id})`);
  svg.append(defs, path);
  return svg;
}

const time = (ms: number) => `${100 * ms / LIVE_PIN_PERIOD_MS}%`;
// Linear t for x produces the same cubic ease-out as the native worklet.
const scaleEase = 'cubic-bezier(0.333333, 1, 0.666667, 1)';
// With linear x this reproduces the native glow's t²(3−2t) curve.
const glowTravelEase = 'cubic-bezier(0.333333, 0, 0.666667, 1)';
const running = '.spottr-vector-map[data-pin-motion="true"] [data-pin-in-view="true"]';
const staticAura = `animation:none;opacity:${LIVE_PIN_STATIC_OPACITY};transform:scale(${LIVE_PIN_STATIC_SCALE})`;
export const iosEventPinStyles = `
.spottr-map-pin.spottr-ios-pin, .spottr-map-pin.spottr-ios-pin[data-selected="true"] {
  padding:0;border:0;background:transparent;box-shadow:none;overflow:visible;
}
.spottr-map-pin.spottr-ios-pin {width:${IOS_EVENT_PIN_HIT_SIZE}px;height:${EVENT_MARKER_HEIGHT}px}
.spottr-map-pin.spottr-ios-pin[data-selected="true"] {width:${IOS_EVENT_PIN_SELECTED_HIT_SIZE}px;height:${EVENT_MARKER_HEIGHT}px}
.spottr-map-pin.spottr-ios-pin::after {content:none}
.spottr-ios-pin-artwork {
  position:absolute;left:50%;top:${EVENT_MARKER_BODY_CENTER_Y}px;margin-left:-${IOS_EVENT_PIN_WIDTH / 2}px;margin-top:-${IOS_EVENT_PIN_HEIGHT / 2}px;
  width:${IOS_EVENT_PIN_WIDTH}px;height:${IOS_EVENT_PIN_HEIGHT}px;pointer-events:none;overflow:visible;
  transform:scale(1);transform-origin:50% ${IOS_EVENT_PIN_TIP_ORIGIN_Y}px;
  transition:transform ${IOS_EVENT_PIN_SELECT_MS}ms ${scaleEase};
}
.spottr-ios-pin[data-selected="true"] .spottr-ios-pin-artwork {transform:scale(${IOS_EVENT_PIN_SELECTED_SCALE})}
.spottr-ios-pin svg.spottr-ios-pin-shape {
  position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;stroke:none;
}
.spottr-ios-pin-aura {opacity:0;filter:blur(${IOS_EVENT_PIN_AURA_BLUR_PT}px);transform-origin:50% ${IOS_EVENT_PIN_AURA_ORIGIN_Y}px}
.spottr-ios-pin-outline {z-index:1}
.spottr-ios-pin-glow-core {opacity:0;transform-box:view-box;transform-origin:16px ${IOS_EVENT_PIN_CENTER_Y}px}
.spottr-ios-pin[data-live="true"] .spottr-ios-pin-aura {animation:spottr-ios-pin-aura-scale ${LIVE_PIN_PERIOD_MS}ms linear infinite,spottr-ios-pin-aura-fade ${LIVE_PIN_PERIOD_MS}ms linear infinite;animation-play-state:paused}
.spottr-ios-pin[data-live="true"] .spottr-ios-pin-glow-core {animation:spottr-ios-pin-glow-scale ${LIVE_PIN_PERIOD_MS}ms linear infinite,spottr-ios-pin-glow-fade ${LIVE_PIN_PERIOD_MS}ms linear infinite;animation-play-state:paused}
${running} .spottr-ios-pin-aura,${running} .spottr-ios-pin-glow-core {animation-play-state:running}
@keyframes spottr-ios-pin-aura-scale {
  0%,${time(LIVE_PIN_AURA_START_MS)} {transform:scale(1);animation-timing-function:${scaleEase}}
  ${time(LIVE_PIN_AURA_END_MS)},100% {transform:scale(${LIVE_PIN_MAX_SCALE})}
}
@keyframes spottr-ios-pin-aura-fade {
  0%,${time(LIVE_PIN_AURA_START_MS)},${time(LIVE_PIN_AURA_END_MS)},100% {opacity:0}
  ${time(LIVE_PIN_AURA_PEAK_MS)} {opacity:${LIVE_PIN_AURA_PEAK}}
}
@keyframes spottr-ios-pin-glow-scale {
  0% {transform:scale(${LIVE_PIN_GLOW_INITIAL_SCALE});animation-timing-function:${glowTravelEase}}
  ${time(LIVE_PIN_GLOW_TRAVEL_MS)},100% {transform:scale(${LIVE_PIN_GLOW_MAX_SCALE})}
}
@keyframes spottr-ios-pin-glow-fade {
  0%,${time(LIVE_PIN_GLOW_END_MS)},100% {opacity:0}
  ${time(LIVE_PIN_GLOW_PEAK_MS)},${time(LIVE_PIN_AURA_START_MS)} {opacity:1}
}
.spottr-vector-map[data-pin-reduced="true"] .spottr-ios-pin-aura {${staticAura}}
.spottr-vector-map[data-pin-reduced="true"] .spottr-ios-pin-artwork {transition:none}
.spottr-vector-map[data-pin-reduced="true"] .spottr-ios-pin-glow-core {animation:none}
@media (prefers-reduced-motion: reduce) {
  .spottr-ios-pin-artwork {transition:none}
  .spottr-ios-pin[data-live="true"] .spottr-ios-pin-aura {${staticAura}}
  .spottr-ios-pin[data-live="true"] .spottr-ios-pin-glow-core {animation:none}
}

.spottr-ios-pin-idle {opacity:.16;filter:blur(1px);transform:scale(1.09);transform-origin:50% ${IOS_EVENT_PIN_AURA_ORIGIN_Y}px}
.spottr-map-live-badge {position:absolute;z-index:4;left:50%;top:12px;transform:translateX(-50%);white-space:nowrap;box-sizing:border-box;min-height:20px;padding:2px 6px;border:1px solid #ff7ca33b;border-radius:7px;background:${LIVE_BADGE_BACKGROUND};box-shadow:inset 0 1px 0 #ffffff17,0 2px 5px #0005;color:#fff;font:600 11px/14px Inter,system-ui,sans-serif;letter-spacing:.25px;pointer-events:auto}
.spottr-ios-pin[data-selected="true"] .spottr-map-live-badge {top:7px}
.spottr-map-cluster {width:64px;height:80px;padding:0;border:0;background:transparent;box-shadow:none;overflow:visible;color:white}
.spottr-map-cluster-body,.spottr-map-cluster-back,.spottr-map-cluster-aura {position:absolute;left:10px;top:26px;width:44px;height:44px;border-radius:50%;box-sizing:border-box;pointer-events:none}
.spottr-map-cluster-back {transform:translate(3px,3px);background:#361722;border:1px solid #b9426452}
.spottr-map-cluster-body {display:grid;place-items:center;z-index:1;background:linear-gradient(155deg,#38232e 0%,${CLUSTER_BACKGROUND} 56%,#1b151b 100%);border:1px solid #e34b745c;box-shadow:inset 0 1px 0 #ffffff29,0 3px 9px #0007;font:700 14px/1 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;transition:opacity 160ms ease-out}
.spottr-map-cluster-count {padding:0 3px}
.spottr-map-cluster .spottr-map-live-badge {top:4px}
.spottr-map-cluster-aura {background:#ff0050;filter:blur(2px);opacity:0}
.spottr-map-cluster[data-live="true"] .spottr-map-cluster-aura {animation:spottr-cluster-pulse 2200ms ease-in-out infinite;animation-play-state:paused}
${running} .spottr-map-cluster-aura {animation-play-state:running}
.spottr-map-cluster:active .spottr-map-cluster-body {opacity:.76}
@keyframes spottr-cluster-pulse {0%,100%{opacity:.07;transform:scale(1.07)}25%{opacity:.23;transform:scale(1.22)}65%{opacity:.07;transform:scale(1.34)}}
.spottr-vector-map[data-pin-reduced="true"] .spottr-map-cluster-aura {animation:none;opacity:.12;transform:scale(1.12)}
@media(prefers-reduced-motion:reduce){.spottr-map-cluster[data-live="true"] .spottr-map-cluster-aura {animation:none;opacity:.12;transform:scale(1.12)}}
`;
