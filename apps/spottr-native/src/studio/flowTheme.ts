import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const flowColors = {
  bg: "#070709", panel: "#19191D", ink: "#FBFBFC", muted: "#B9B9C6",
  line: "#ffffff1c", pink: "#FF0446", green: "#63E6B4",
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
  const pad = Math.max(safe.left, safe.right, desktop ? 28 : wide ? 24 : width < 360 ? 16 : 20);
  const top = wide ? Math.max(safe.top + 8, desktop ? 34 : 26) :
    Platform.OS === "web" && height >= 800 ? Math.max(height >= 860 ? 70 : 54, safe.top) : safe.top + 8;
  const inset = Math.max(safe.bottom, wide ? 16 : 20);
  const dockHeight = Math.max(63, Math.ceil(44 + 17 * fontScale));
  const narrow = width < 350 * Math.max(1, fontScale);
  return { width, height, wide, desktop, narrow, pad, top, inset, dockHeight, bottom: wide ? inset + 8 : inset + dockHeight + 15 };
}
