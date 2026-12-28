/** Use the actual camera viewport, including the space left by scan feedback. */
export function scannerFrameSize(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return 0;
  return Math.max(0, Math.min(340, Math.min(width, height) * 0.76));
}

type Rectangle = { x:number; y:number; width:number; height:number };

// Native Expo supplies points in the preview's coordinates after rotation
// and mirroring. Empty bounds provide no information. Expo Web's detector
// reports image-space coordinates without the CSS cover crop, so don't use
// those for gating.
export function insideScannerFrame(
  bounds?: {origin:{x:number;y:number};size:{width:number;height:number}},
  frame?: Rectangle,
) {
  if (!frame || !bounds?.size?.width || !bounds?.size.height || !bounds.origin) return true;
  const x = bounds.origin.x + bounds.size.width / 2;
  const y = bounds.origin.y + bounds.size.height / 2;
  return x >= frame.x && y >= frame.y && x < frame.x + frame.width && y < frame.y + frame.height;
}

// Expo dispatches one callback per result for the same detection frame.
export function singleCandidate(codes: readonly string[]) {
  const values = [...new Set(codes.map(value => value.trim()).filter(Boolean))];
  return values.length === 1 ? values[0] : undefined;
}
