import React, { createContext, useContext } from "react";
import { Platform, ScrollView, StyleSheet, View, type ScrollViewProps } from "react-native";
import { useNavbarScroll } from "../navigation/useNavbarScroll";

export const StudioTabActive = createContext(true);

// Keep iPhone scroll views laid out when switching tabs. A covered route can
// still be visible during a swipe back, but must not handle scroll or touches.
export function StudioTabPane({ visible, active, children }: {
  visible: boolean;
  active: boolean;
  children: React.ReactNode;
}) {
  const enabled = visible && active;
  return <StudioTabActive.Provider value={enabled}>
    <View style={[styles.page, !visible && styles.hidden]}
      pointerEvents={enabled ? "auto" : "none"} aria-hidden={!enabled}
      importantForAccessibility={enabled ? "auto" : "no-hide-descendants"}>
      {children}
    </View>
  </StudioTabActive.Provider>;
}

// Only the scroll listener needs a focus update, not every chart and poster.
export function OverviewScroll({ live, ...props }: ScrollViewProps & { live?: boolean }) {
  const active = useContext(StudioTabActive);
  const navbar = useNavbarScroll(active && !!live);
  return <ScrollView {...props} {...(live && navbar)} scrollsToTop={active} />;
}

const retainLayout = Platform.OS === "ios" && !Platform.isPad;
const styles = StyleSheet.create({
  page: retainLayout ? StyleSheet.absoluteFill : { flex: 1 },
  hidden: retainLayout ? { opacity: 0 } : { display: "none" },
});
