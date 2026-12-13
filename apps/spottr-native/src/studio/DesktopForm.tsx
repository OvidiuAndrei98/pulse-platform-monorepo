import React from "react";
import { Alert, Platform, View } from "react-native";
import { desktopCopy } from "@packages/app-core/studio/desktopEvent";
import { useFlowText } from "./FlowControls";
import { AppSideMenu } from "../ui/AppModal";

export function DesktopForm({
  title,
  dirty,
  busy,
  close,
  children,
}: React.PropsWithChildren<{ title: string; dirty: boolean; busy: boolean; close(): void }>) {
  const { language } = useFlowText();
  const ui = desktopCopy(language === "ro");
  function dismiss() {
    if (busy) return;
    if (!dirty) return close();
    if (Platform.OS === "web") {
      if (window.confirm(ui.discard)) close();
      return;
    }
    Alert.alert(ui.discard, undefined, [
      { text: ui.cancel, style: "cancel" },
      { text: language === "ro" ? "Renunță" : "Discard", style: "destructive", onPress: close },
    ]);
  }
  return (
    <AppSideMenu open title={title} onClose={dismiss}>
      <View style={{ gap: 18 }}>{children}</View>
    </AppSideMenu>
  );
}
