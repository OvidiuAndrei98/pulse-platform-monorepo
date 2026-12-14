import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { pageGutter, pageTop } from "./pageLayout";

// Apply top once, on the page or its pinned header. A floating tab bar or
// keyboard still owns the extra space below the page.
export function usePageInsets() {
  const safe = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  return { top: pageTop(safe.top), gutter: pageGutter(width, safe), bottom: safe.bottom };
}
