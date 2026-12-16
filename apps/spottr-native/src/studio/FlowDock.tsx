import React, { useMemo } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CalendarDays, CircleUserRound, House } from "lucide-react-native";
import { studioFlowTabs, type StudioFlowTab } from "@packages/app-core/studio/flow";
import { useAuth } from "../auth/AuthProvider";
import { useTabBarMotion } from "../navigation/MainTabBar";
import { TabBar } from "../navigation/TabBar";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";

const icons = { home: House, events: CalendarDays, studio: CircleUserRound };
const routes = studioFlowTabs.map(name => ({ name, key: name }));

type Props = {
  tab: StudioFlowTab;
  select(tab: StudioFlowTab): void;
  enabled?: boolean;
};

export const FlowDock = React.memo(function FlowDock({ tab, select, enabled = true }: Props) {
  const { copy } = usePreferences("copy");
  const { user } = useAuth("account");
  const insets = useSafeAreaInsets();
  const index = studioFlowTabs.indexOf(tab);
  const state = useMemo(() => ({ routes, index }), [index]);
  const artwork = useMemo(() => studioFlowTabs.map(name => {
    const Icon = icons[name];
    const label = copy("studioFlow." + (name === "studio" ? "account" : name));
    return { testID: "flow-tab-" + name, label, icon:
      <View pointerEvents="none" style={{ alignItems: "center", gap: 2 }}>
        <Icon size={19} color="white" />
        <Text numberOfLines={1} style={{ color: "white", fontSize: 10, lineHeight: 12, fontWeight: "600" }}>{label}</Text>
      </View> };
  }), [copy]);

  // Keep the gesture id until the destination commits. The capsule already
  // started moving on the UI thread, even if React is still rendering the page.
  const { motion, select: onSelectTab } = useTabBarMotion(index, user?.id ?? "", name => {
    const target = studioFlowTabs.find(item => item === name);
    if (!enabled || !target) return false;
    select(target);
    return true;
  });
  return <TabBar insets={insets} interactionEnabled={enabled} state={state}
    artwork={artwork} onSelectTab={onSelectTab} indicatorMotion={motion} />;
});
