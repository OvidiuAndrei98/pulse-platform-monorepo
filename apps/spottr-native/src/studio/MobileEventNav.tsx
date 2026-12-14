import React, { createContext, useContext } from "react";
import { View } from "react-native";
import { mobileTabs, type MobileTab, type WorkspacePage, type workspaceOptions } from "@packages/app-core/studio/workspace";
import { FlowBrand, useFlowText } from "./FlowControls";
import { StudioFilterTabs } from "./StudioFilters";
import { StudioPicker } from "./StudioPicker";
import { useFlowLayout } from "./flowTheme";

type EventNavigation = {
  id: string;
  pages: WorkspacePage[];
  options: ReturnType<typeof workspaceOptions>;
  open(page: WorkspacePage | "more", id: string): void;
};

export const MobileEventContext = createContext<EventNavigation | null>(null);

export function MobileEventNav({ page, disabled = false, horizontal = 0 }: {
  page: WorkspacePage | "more"; disabled?: boolean; horizontal?: number;
}) {
  const nav = useContext(MobileEventContext);
  const { t } = useFlowText();
  const { height, wide } = useFlowLayout();
  if (!nav || wide) return null;
  const tab = page === "team" || page === "scans" || page === "wardrobe" ? "more" : page;
  return <View style={{gap:12, marginBottom:16, paddingHorizontal:horizontal}}
    pointerEvents={disabled ? "none" : "auto"} accessibilityElementsHidden={disabled} importantForAccessibility={disabled ? "no-hide-descendants" : "auto"}>
    {height > 560 && <View style={{flexDirection:"row", alignItems:"center", justifyContent:"space-between"}}>
      <View style={{width:"38%"}}><FlowBrand large /></View>
      <View style={{width:"56%"}}>
        <StudioPicker eventPicker hideLabel label={t("railEvent")} placeholder={t("choose")} testID="flow-mobile-event"
          value={nav.id} options={nav.options} disabled={disabled}
          triggerStyle={{ minHeight:44, borderRadius:22, paddingVertical:6, paddingHorizontal:10, gap:7 }}
          onChange={next => nav.open(page, next)} />
      </View>
    </View>}
    <StudioFilterTabs<MobileTab> value={tab} variant="events"
      options={mobileTabs(nav.pages).map(item => ({ ...item, label:t(item.label),
        testID:item.value === "more" ? "flow-edition-manageEvent" : "flow-shortcut-" + item.value }))}
      onChange={target => { if (!disabled && page !== target) nav.open(target, nav.id); }} />
  </View>;
}
