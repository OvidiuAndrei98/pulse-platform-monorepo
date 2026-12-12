type Bounds = { top: number; height: number };

// Coordinates are measured in the window, after the keyboard has settled.
// On Android the window may already be resized, on iOS the footer translates.
export function setupFieldScrollDelta(viewport: Bounds, footer: Bounds, field: Bounds, keyboardTop = Infinity) {
  const top = viewport.top + 12;
  const bottom = Math.min(viewport.top + viewport.height, footer.top, keyboardTop - footer.height) - 12;
  if (bottom <= top || field.height <= 0) return 0;
  if (field.top < top || field.height > bottom - top) return field.top - top;
  return Math.max(0, field.top + field.height - bottom);
}
