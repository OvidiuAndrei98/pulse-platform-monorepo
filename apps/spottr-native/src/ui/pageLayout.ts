import tokens from "../../../../packages/design-system/tokens.json";

export const pageLayout = tokens.layout;

export function pageTop(safeTop: number) {
  return Math.max(pageLayout.top, safeTop + pageLayout.safeGap);
}

export function pageGutter(width: number, safe: { left: number; right: number }) {
  const edge = width >= 1300 ? pageLayout.desktopGutter : width >= 760 ? pageLayout.tabletGutter : pageLayout.gutter;
  return Math.max(edge, safe.left, safe.right);
}
