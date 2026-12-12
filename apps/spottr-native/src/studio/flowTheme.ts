import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const flowColors = {
  bg: "#070709", panel: "#19191D", ink: "#FBFBFC", muted: "#B9B9C6",
  line: "#ffffff1c", pink: "#FF0446", green: "#63E6B4",
} as const;

export function useFlowLayout() {
  const { width, height, fontScale } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const wide = width >= 900 && width >= 760 * fontScale;
  const desktop = wide && width >= 1300;
  const pad = Math.max(safe.left, safe.right, desktop ? 28 : wide ? 24 : width < 360 ? 16 : 20);
  const top = wide ? Math.max(safe.top + 8, desktop ? 34 : 26) :
    Platform.OS === "web" && height >= 800 ? Math.max(52, safe.top) : safe.top + 8;
  const inset = Math.max(safe.bottom, wide ? 16 : 20);
  const dockHeight = Math.max(63, Math.ceil(44 + 17 * fontScale));
  return { width, height, wide, desktop, pad, top, inset, dockHeight, bottom: inset + dockHeight + 15 };
}
