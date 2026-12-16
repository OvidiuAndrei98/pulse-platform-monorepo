import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { History, Pencil, ScanLine, Shirt, UsersRound, X } from "lucide-react-native";
import { drawerDesign } from "@packages/app-core/presentation/drawerDesign";
import { mobileEventActions, type MobileEventAction, type WorkspacePage } from "@packages/app-core/studio/workspace";
import { AppSheet } from "../ui/AppSheet";
import { AppSheetScrollView } from "../ui/AppSheetScrollView";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";
import { usePreferences } from "../usePreferences";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { useStudioCancellation } from "./useStudioCancellation";
import { PhoneAccountGroup, PhoneAccountRow } from "./AccountSections";

const icons = { team: UsersRound, scans: ScanLine, history: History, wardrobe: Shirt, edit: Pencil };

export function MobileEventMore({ id, pages, draft, editable, readOnly, close, select }: {
  id: string; pages: WorkspacePage[]; draft: boolean; editable: boolean; readOnly?: boolean;
  close(): void; select(action: MobileEventAction): void;
}) {
  const { copy } = usePreferences("copy");
  const { height, inset } = useFlowLayout();
  const reduced = useReducedMotionPreference();
  const { blocked } = useStudioCancellation(id, draft, editable && readOnly === undefined);
  const actions = mobileEventActions(pages, editable && !(readOnly ?? blocked));
  const [measured, measure] = useState(58 + actions.length * 50 + Math.max(inset, 22));
  const [closing, dismiss] = useState(false);
  return <AppSheet open contentSized label={copy("common.close")} animateOnMount={!reduced}
    height={Math.min(.9, (drawerDesign.handleAreaHeight + measured) / Math.max(height, 1))}
    closing={closing} onRequestClose={() => dismiss(true)} onClose={close}>
    <AppSheetScrollView keyboardShouldPersistTaps="handled">
      <View style={{ paddingHorizontal: 20, paddingBottom: Math.max(inset, 22) }} pointerEvents={closing ? "none" : "auto"}
        onLayout={({ nativeEvent }) => measure(Math.ceil(nativeEvent.layout.height))}>
        <View style={s.header}>
          <Text accessibilityRole="header" style={s.title}>{copy("studioFlow.mEvent")}</Text>
          <MotionPressable testID="studio-more-close" accessibilityRole="button" accessibilityLabel={copy("common.close")}
            onPress={() => dismiss(true)} style={s.close}><X size={18} color={c.ink}/></MotionPressable>
        </View>
        <PhoneAccountGroup>
          {actions.map(({ value, label }, index) => (
            <PhoneAccountRow key={value} first={index === 0} testID={"event-more-" + value}
              icon={icons[value]} title={copy("studioFlow." + label)} onPress={() => { close(); select(value); }} />
          ))}
        </PhoneAccountGroup>
      </View>
    </AppSheetScrollView>
  </AppSheet>;
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", marginBottom: 14 },
  title: { flex: 1, fontSize: 19, fontWeight: "700", color: c.ink, letterSpacing: -.5 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: "#44444f", backgroundColor: "#ffffff0b" },
});
