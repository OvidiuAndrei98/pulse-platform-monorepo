import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ChevronRight, Pencil, ScanLine, Shirt, UsersRound, X } from "lucide-react-native";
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

const icons = { team: UsersRound, scans: ScanLine, wardrobe: Shirt, edit: Pencil };

export function MobileEventMore({ id, pages, draft, editable, readOnly, close, select }: {
  id: string; pages: WorkspacePage[]; draft: boolean; editable: boolean; readOnly?: boolean;
  close(): void; select(action: MobileEventAction): void;
}) {
  const { copy } = usePreferences("copy");
  const { height, inset } = useFlowLayout();
  const reduced = useReducedMotionPreference();
  const { blocked } = useStudioCancellation(id, draft, editable && readOnly === undefined);
  const actions = mobileEventActions(pages, editable && !(readOnly ?? blocked));
  const [measured, measure] = useState(58 + actions.length * 65 + Math.max(inset, 22));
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
        {actions.map(({ value, label }, index) => (
          <MotionPressable key={value} testID={"event-more-" + value} accessibilityRole="button"
            onPress={() => { close(); select(value); }} style={[s.row, index > 0 && s.separator]}>
            <View style={s.tile}>{React.createElement(icons[value], { size: 19, color: "#ff4778" })}</View>
            <Text style={s.label}>{copy("studioFlow." + label)}</Text>
            <ChevronRight size={16} color={c.muted}/>
          </MotionPressable>
        ))}
      </View>
    </AppSheetScrollView>
  </AppSheet>;
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", marginBottom: 14 },
  title: { flex: 1, fontSize: 19, fontWeight: "700", color: c.ink, letterSpacing: -.5 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: "#44444f", backgroundColor: "#ffffff0b" },
  row: { flexDirection: "row", gap: 12, alignItems: "center", minHeight: 64, paddingVertical: 12 },
  separator: { borderTopWidth: 1, borderTopColor: "#ffffff14" },
  tile: { alignItems: "center", justifyContent: "center", width: 40, height: 40, borderRadius: 13, backgroundColor: "#321623" },
  label: { flex: 1, fontWeight: "600", color: c.ink, fontSize: 15, letterSpacing: -.35 },
});
