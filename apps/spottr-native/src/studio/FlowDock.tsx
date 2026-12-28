import React, { useMemo } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CalendarDays, CircleUserRound, House, ScanLine } from "lucide-react-native";
import { studioMobileTabs } from "@packages/app-core/studio/flow";
import { useAuth } from "../auth/AuthProvider";
import { useTabBarMotion } from "../navigation/MainTabBar";
import { TabBar } from "../navigation/TabBar";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";

export type StudioMobileTab = (typeof studioMobileTabs)[number];
const icons = { home: House, events: CalendarDays, scan: ScanLine, studio: CircleUserRound };
const routes = studioMobileTabs.map(name => ({ name, key: name }));

type Props = {
  tab: StudioMobileTab;
  select(tab: StudioMobileTab): void;
  enabled?: boolean;
};

export const FlowDock = React.memo(function FlowDock({ tab, select, enabled = true }: Props) {
  const { copy } = usePreferences("copy");
  const { user } = useAuth("account");
  const insets = useSafeAreaInsets();
  const index = studioMobileTabs.indexOf(tab);
  const state = useMemo(() => ({ routes, index }), [index]);
  const artwork = useMemo(() => studioMobileTabs.map(name => {
    const Icon = icons[name];
    const label = copy("studioFlow." + (name === "studio" ? "account" : name === "scan" ? "scanTab" : name));
    return { testID: "flow-tab-" + name, label, icon:
      <View pointerEvents="none" style={{ alignItems: "center", gap: 2 }}>
        <Icon size={19} color="white" />
        <Text numberOfLines={1} style={{ color: "white", fontSize: 10, lineHeight: 12, fontWeight: "600" }}>{label}</Text>
      </View> };
  }), [copy]);

  // Keep the gesture id until the destination commits. The capsule already
  // started moving on the UI thread, even if React is still rendering the page.
  const { motion, select: onSelectTab } = useTabBarMotion(index, user?.id ?? "", name => {
    const target = studioMobileTabs.find(item => item === name);
    if (!enabled || !target) return false;
    select(target);
    return true;
  });
  return <TabBar insets={insets} interactionEnabled={enabled} state={state}
    artwork={artwork} onSelectTab={onSelectTab} indicatorMotion={motion} />;
});
