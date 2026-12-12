import React, { startTransition, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { studioTabs } from "@packages/app-core/navigation/organizerWorkspace";
import type { StudioTab } from "./studioNavigation";

type SceneProps = {
  tab: StudioTab;
  visible: boolean;
  width: number;
  children: (tab: StudioTab, visible: boolean) => React.ReactNode;
};

function StudioScene({ tab, visible, width, children }: SceneProps) {
  const [mounted, setMounted] = useState(visible);
  const focused = useIsFocused();
  useEffect(() => {
    if (mounted) return;
    if (visible) { setMounted(true); return; }
    // Only prepare local content while idle. Don't start a scanner, request
    // permissions or contact the cloakroom before the user visits that tab.
    if (!focused || tab === "scanner" || tab === "wardrobe") return;
    const id = requestIdleCallback(() => startTransition(() => setMounted(true)));
    return () => cancelIdleCallback(id);
  }, [tab, visible, mounted, focused]);

  // Match PersistentTabScenes.ios: keep native glass and layout attached,
  // never reorder siblings or set opacity/display on a glass ancestor.
  return <View collapsable={false} testID={"studio-scene-" + tab}
    style={[StyleSheet.absoluteFill, { transform: [{ translateX: visible ? 0 : width * 2 }] }]}
    pointerEvents={visible ? "auto" : "none"} accessibilityElementsHidden={!visible}
    importantForAccessibility={visible ? "auto" : "no-hide-descendants"}>
    {(visible || mounted) && children(tab, visible)}
  </View>;
}

export function StudioScenes({ active, width, children }: Pick<SceneProps, "children" | "width"> & { active: StudioTab }) {
  return <View style={{ flex: 1, overflow: "hidden" }}>
    {studioTabs.map(tab => <StudioScene key={tab} tab={tab} visible={active === tab} width={width}>
      {children}
    </StudioScene>)}
  </View>;
}
