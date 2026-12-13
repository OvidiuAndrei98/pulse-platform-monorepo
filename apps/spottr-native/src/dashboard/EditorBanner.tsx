import React, { useState } from "react";
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, View } from "react-native";
import { Images, Trash2 } from "lucide-react-native";
import { sessionController } from "../auth/AuthProvider";
import { Text } from "../ui/Text";
import { uploadDashboardImage } from "./media";
import { e, useEditorText } from "../studio/StudioEditorControls";
import { flowColors as c, useFlowLayout } from "../studio/flowTheme";

type Props = {
  value?: string;
  onChange(url: string): void;
  disabled: boolean;
  onBusy(busy: boolean): void;
  picking: React.RefObject<boolean>;
  preview?: boolean;
  error?: string;
};

/** The poster itself opens the system picker, including on the first tap on web. */
export function EditorBanner({ value, onChange, disabled, onBusy, picking, preview, error }: Props) {
  const { t, copy } = useEditorText();
  const { wide } = useFlowLayout();
  const [failed, setFailed] = useState(false);
  const label = t(value ? "changePhoto" : "addPhoto");
  const pick = async () => {
    if (picking.current || disabled) return;
    const token = sessionController.getToken();
    picking.current = true;
    Keyboard.dismiss();
    setFailed(false);
    onBusy(true);
    try {
      const url = await uploadDashboardImage("event-banner");
      if (url && sessionController.getToken() === token) onChange(url);
    } catch {
      if (sessionController.getToken() === token) setFailed(true);
    } finally {
      picking.current = false;
      onBusy(false);
    }
  };
  return <>
    <Pressable testID={preview ? "flow-preview-cover" : "flow-cover"} accessibilityRole="button" accessibilityLabel={label}
      accessibilityHint={copy("media.supportedImages")} accessibilityState={{ busy: picking.current, disabled }}
      disabled={disabled} onPress={pick}
      style={[StyleSheet.absoluteFill, { left: wide && !preview ? 66 : 0 }]} />
    {!preview && <View pointerEvents="box-none"
      style={[e.line, { gap: 7, position: "absolute", right: wide ? 15 : 10, top: wide ? 15 : 10, maxWidth: "80%" }]}>
      {!!value && <Pressable testID="flow-remove-cover" accessibilityRole="button" disabled={disabled}
        accessibilityLabel={copy("media.deleteImage")} onPress={() => { setFailed(false); onChange(""); }}
        style={[e.chip, { width: 44, height: 44, justifyContent: "center", flexShrink: 0 }]}>
        <Trash2 size={17} color={c.ink} />
      </Pressable>}
      <View pointerEvents="none" style={[e.chip, { minHeight: 44 }]}>
        {picking.current ? <ActivityIndicator size="small" color={c.ink} /> : <Images color={c.ink} size={16} />}
        <Text style={[e.strong, { fontSize: 13 }]}>{label}</Text>
      </View>
    </View>}
    {(failed || error) && <View pointerEvents="none" style={{ marginTop: 6 }}>
      <Text testID="flow-cover-error" style={[e.error, { backgroundColor: c.bg, padding: 8, borderRadius: 10 }]}
        accessibilityLiveRegion="polite">{failed ? t("photoError") : error}</Text>
    </View>}
  </>;
}
