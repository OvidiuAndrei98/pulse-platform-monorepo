import React from "react";
import { Pressable, View } from "react-native";
import { ImagePlus, Plus, Trash2 } from "lucide-react-native";
import { ActionButton } from "../ui/ActionButton";
import { LinearGradient } from "expo-linear-gradient";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { EventImage } from "../ui/common";
import { colors } from "../ui/theme";
import { useAction } from "./common";
import { uploadDashboardImage } from "./media";
import { e } from "./EditorControls";

export function EditorBanner({
  value,
  onChange,
  disabled,
  onBusy,
  error,
}: {
  value?: string;
  onChange: (url: string) => void;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  error?: string;
}) {
  const { copy } = usePreferences(),
    upload = useAction();
  const pick = async () => {
    onBusy(true);
    try {
      await upload.run(
        () => uploadDashboardImage(),
        undefined,
        (url) => {
          if (url) onChange(url);
        },
      );
    } finally {
      onBusy(false);
    }
  };
  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          overflow: "hidden",
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.surface,
        }}
      >
        {value ? (
          <View style={{ aspectRatio: 16 / 7 }}>
            <EventImage uri={value} style={{ width: "100%", height: "100%" }} />
            <LinearGradient
              colors={["transparent", "#000000b3"]}
              style={{ position: "absolute", inset: 0 }}
            />
            <View
              style={{
                position: "absolute",
                right: 12,
                bottom: 12,
                flexDirection: "row",
                gap: 8,
              }}
            >
              <Pressable
                accessibilityRole="button"
                disabled={disabled || upload.busy}
                onPress={() => void pick()}
                style={{
                  minHeight: 44,
                  justifyContent: "center",
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: "#ffffff33",
                  backgroundColor: "#00000099",
                  paddingHorizontal: 12,
                }}
              >
                <Text style={[e.text, { color: "white", fontWeight: "600" }]}>
                  {copy("media.replaceImage")}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={copy("media.deleteImage")}
                disabled={disabled || upload.busy}
                onPress={() => onChange("")}
                style={{
                  width: 44,
                  height: 44,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: "#ffffff33",
                  backgroundColor: "#00000099",
                }}
              >
                <Trash2 size={16} color="white" />
              </Pressable>
            </View>
          </View>
        ) : (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              padding: 16,
            }}
          >
            <ImagePlus size={18} color={colors.muted} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[e.text, { fontWeight: "600" }]}>
                {copy("eventEditor.poster")}
              </Text>
              <Text style={[e.small, { fontSize: 13, lineHeight: 18 }]}>
                {copy("eventEditor.posterFormats")}
              </Text>
            </View>
            <ActionButton
              testID="editor-banner-upload"
              accessibilityLabel={copy("media.addEventImage")}
              accessibilityHint={copy("media.supportedImages")}
              tone="secondary"
              disabled={disabled || upload.busy}
              icon={upload.busy ? undefined : <Plus size={18} />}
              busy={upload.busy}
              title={upload.busy ? undefined : copy("eventEditor.addPoster")}
              onPress={() => void pick()}
              style={{ paddingHorizontal: 14, maxWidth: "48%" }}
            />
          </View>
        )}
      </View>
      {upload.feedback}
      {error && <Text style={e.error}>{error}</Text>}
    </View>
  );
}
