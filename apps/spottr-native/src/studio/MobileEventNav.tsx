import React, { createContext, useContext, useState } from "react";
import { View } from "react-native";
import { mobileEventActions, mobileTabs, type EditionPage, type MobileTab, type WorkspacePage, type workspaceOptions } from "@packages/app-core/studio/workspace";
import { FlowBack, FlowBrand, useFlowText } from "./FlowControls";
import { EventSegments } from "./EventSegments";
import { StudioPicker } from "./StudioPicker";
import { MobileEventMore } from "./MobileEventMore";
import { useFlowLayout } from "./flowTheme";

type EventNavigation = {
  id: string;
  pages: WorkspacePage[];
  options: ReturnType<typeof workspaceOptions>;
  draft: boolean;
  editable: boolean;
  open(page: WorkspacePage | "edit" | "history", id: string): void;
};

export const MobileEventContext = createContext<EventNavigation | null>(null);

export function MobileEventNav({ page, disabled = false, horizontal = 0, readOnly, onSection, onBack }: {
  page: WorkspacePage | "more"; disabled?: boolean; horizontal?: number; readOnly?: boolean;
  onSection?(section: EditionPage): void;
  onBack?(): void;
}) {
  const nav = useContext(MobileEventContext);
  const { t } = useFlowText();
  const { height, wide } = useFlowLayout();
  const [menu, setMenu] = useState<string>();
  if (!nav || wide) return null;
  const open = !disabled && menu === nav.id;
  const hasActions = mobileEventActions(nav.pages, nav.editable && !readOnly).length > 0;
  const tab = page === "team" || page === "scans" || page === "wardrobe" ? "more" : page;
  return <View style={{gap:12, marginBottom:16, paddingHorizontal:horizontal}}
    pointerEvents={disabled ? "none" : "auto"} accessibilityElementsHidden={disabled} importantForAccessibility={disabled ? "no-hide-descendants" : "auto"}>
    {(height > 560 || onBack) && <View style={{flexDirection:"row", alignItems:"center", justifyContent:"space-between", gap:12}}>
      {onBack && <FlowBack onPress={onBack} />}
      <View style={onBack ? {flex:1} : {width:"38%"}}><FlowBrand large /></View>
      <View style={{width:"48%"}}>
        <StudioPicker eventPicker hideLabel label={t("railEvent")} placeholder={t("choose")} testID="flow-mobile-event"
          value={nav.id} options={nav.options} disabled={disabled}
          triggerStyle={{ minHeight:44, borderRadius:22, paddingVertical:6, paddingHorizontal:10, gap:7 }}
          onChange={next => nav.open(page === "more" ? "summary" : page, next)} />
      </View>
    </View>}
    <EventSegments<MobileTab> id="studio-event-sections" value={open ? "more" : tab}
      disabled={disabled} options={mobileTabs(nav.pages, hasActions).map(({ value, label }) => ({
        value, label: t(label), testID: value === "more" ? "flow-edition-manageEvent" : "flow-shortcut-" + value,
      }))}
      onChange={value => {
        if (value === "more") setMenu(nav.id);
        else if (onSection) onSection(value);
        else if (page !== value) nav.open(value, nav.id);
      }} />
    {open && hasActions && <MobileEventMore id={nav.id} pages={nav.pages} draft={nav.draft}
      editable={nav.editable} readOnly={readOnly} close={() => setMenu(undefined)}
      select={target => { if (page !== target) nav.open(target, nav.id); }} />}
  </View>;
}
