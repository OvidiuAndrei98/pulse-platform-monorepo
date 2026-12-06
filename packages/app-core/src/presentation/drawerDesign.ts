// Platform-independent dimensions and shade stops shared by web and native sheets.
export type SheetSurfaceVariant = 'profile' | 'event-details';

export const drawerDesign = {
  handleAreaHeight: 32,
  pillWidth: 48,
  pillHeight: 6,
  pillColor: 'rgba(255,255,255,0.7)',
  shadeHeight: 64,
  shadeOpacity: [0.6, 0.46, 0.24, 0.08, 0.015, 0, 0],
  shadeLocations: [0, 0.15, 0.35, 0.6, 0.8, 0.92, 1],
} as const;
export function drawerShadeColors(hex: string): readonly [string, string, string, string, string, string, string] {
  const rgb = Number.parseInt(hex.slice(1), 16);
  const tint = (alpha: number) => `rgba(${rgb >> 16},${(rgb >> 8) & 255},${rgb & 255},${alpha})`;
  const [a, b, c, d, e, f, g] = drawerDesign.shadeOpacity;
  return [tint(a), tint(b), tint(c), tint(d), tint(e), tint(f), tint(g)];
}
export const drawerShadeCss = `linear-gradient(180deg, ${drawerDesign.shadeOpacity
  .map((alpha, index) => `color-mix(in srgb, var(--spottr-sheet-background) ${alpha * 100}%, transparent) ${drawerDesign.shadeLocations[index]! * 100}%`).join(', ')})`;
