import React, { createContext, useContext } from "react";
import { View } from "react-native";
import { phoneTabs, type PhoneTab } from "@packages/app-core/studio/phoneEvent";
import type { studioEdition } from "@packages/app-core/studio/flow";
import { type EditionPage, type WorkspacePage, type workspaceOptions } from "@packages/app-core/studio/workspace";
import { FlowBack, FlowBrand, useFlowText } from "./FlowControls";
import { EventSegments } from "./EventSegments";
import { StudioPicker } from "./StudioPicker";
import { useFlowLayout } from "./flowTheme";

type EventNavigation = {
  id: string;
  state: ReturnType<typeof studioEdition>;
  pages: WorkspacePage[];
  options: ReturnType<typeof workspaceOptions>;
  draft: boolean;
  editable: boolean;
  open(page: "entries" | WorkspacePage | "edit" | "history", id: string): void;
};

export const MobileEventContext = createContext<EventNavigation | null>(null);

export function MobileEventNav({ page, disabled = false, horizontal = 0, phonePage, onTab, onBack }: {
  phonePage?: PhoneTab; onTab?(value:PhoneTab):void;
  page: WorkspacePage | "more"; disabled?: boolean; horizontal?: number; readOnly?: boolean;
  onSection?(section: EditionPage): void;
  onBack?(): void;
}) {
  const nav = useContext(MobileEventContext);
  const { t,language } = useFlowText();
  const { height, wide } = useFlowLayout();
  if (!nav || wide || !phonePage) return null;
  const tabs=phoneTabs(nav.state,language==="ro");
  return <View style={{gap:12, marginBottom:16, paddingHorizontal:horizontal}}
    pointerEvents={disabled ? "none" : "auto"} accessibilityElementsHidden={disabled} importantForAccessibility={disabled ? "no-hide-descendants" : "auto"}>
    {(height > 560 || onBack) && <View style={{flexDirection:"row", alignItems:"center", justifyContent:"space-between", gap:12}}>
      {onBack && <FlowBack onPress={onBack} />}
      <View style={onBack ? {flex:1} : {width:"38%"}}><FlowBrand large /></View>
      <View style={{width:"48%"}}>
        <StudioPicker eventPicker hideLabel label={t("railEvent")} placeholder={t("choose")} testID="flow-mobile-event"
          value={nav.id} options={nav.options} disabled={disabled}
          triggerStyle={{ minHeight:44, borderRadius:22, paddingVertical:6, paddingHorizontal:10, gap:7 }}
          onChange={next => nav.open(phonePage, next)} />
      </View>
    </View>}
    {tabs.length > 1 && <EventSegments<PhoneTab> id="studio-event-sections" value={phonePage}
      disabled={disabled} options={tabs.map(({ value, label }) => ({
        value, label, testID: "flow-shortcut-" + value,
      }))} onChange={value => onTab?.(value)} />}
  </View>;
}
