import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { tabPageInsets } from "../navigation/tabCapsuleGeometry";
import { pageGutter, pageLayout } from "../ui/pageLayout";

export const studioTitleRow = {
  minHeight: pageLayout.headerHeight,
  gap: pageLayout.headerGap,
  flexDirection: "row",
  alignItems: "center",
} as const;

export const studioPageHeading = {
  ...studioTitleRow,
  marginBottom: pageLayout.sectionGap,
} as const;

export const studioHeader = {
  ...studioPageHeading,
  justifyContent: "space-between",
} as const;

export const flowColors = {
  bg: "#070709", panel: "#19191D", ink: "#FBFBFC", muted: "#B9B9C6",
  line: "#ffffff1c", pink: "#FF0446", green: "#63E6B4",
  lightButton: "#F6F6F8", onLightButton: "#101014",
} as const;

// Studio pages already reserve the safe areas and the floating dock.
// On iOS keep the normal scroll gesture only when there is overflow.
export const studioScrollProps = {
  contentInsetAdjustmentBehavior: "never",
  automaticallyAdjustContentInsets: false,
  alwaysBounceVertical: false,
  overScrollMode: "never",
} as const;

export function useFlowLayout() {
  const { width, height, fontScale } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const wide = width >= 760 && (Platform.OS === "web" || width >= 760 * fontScale);
  const desktop = wide && width >= 1300;
  const pad = pageGutter(width, safe);
  const page = tabPageInsets(safe);
  const top = page.paddingTop;
  const inset = Math.max(safe.bottom, pageLayout.bottom);
  const narrow = width < 350 * Math.max(1, fontScale);
  return { width, height, wide, desktop, narrow, pad, top, inset, bottom: wide ? inset + 8 : page.paddingBottom };
}
