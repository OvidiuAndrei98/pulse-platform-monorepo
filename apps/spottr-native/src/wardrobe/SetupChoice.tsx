import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Platform, Pressable, StyleSheet, View } from "react-native";
import { Check, ChevronDown } from "lucide-react-native";
import { GroupActionSheet } from "../groups/GroupActionSheet";
import { Text } from "../ui/Text";
import { colors, tokens } from "../ui/theme";

type Props<T extends string> = {
  id: string;
  label: string;
  value: T;
  options: { value: T; label: string; detail?: string }[];
  onChange(value: T): void;
  onOpen(): void;
  onDismiss(): void;
};

export function SetupChoice<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  onOpen,
  onDismiss,
}: Props<T>) {
  const [stage, setStage] = useState<"closed" | "waiting" | "open" | "closing">("closed");
  const next = useRef<T | undefined>(undefined);
  const current = options.find((option) => option.value === value);
  useEffect(() => {
    if (stage !== "waiting") return;
    const show = () => setStage("open");
    const hide = Keyboard.addListener("keyboardDidHide", show);
    if (!Keyboard.isVisible()) show();
    return () => hide.remove();
  }, [stage]);
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        testID={id}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: current?.label }}
        accessibilityState={{ expanded: stage !== "closed" }}
        style={styles.trigger}
        onPress={() => {
          next.current = undefined;
          const wait = Platform.OS !== "web" && Keyboard.isVisible();
          onOpen();
          setStage(wait ? "waiting" : "open");
        }}
      >
        <Text style={styles.value}>{current?.label}</Text>
        <ChevronDown size={18} color={colors.muted} />
      </Pressable>
      {(stage === "open" || stage === "closing") && (
        <GroupActionSheet
          title={label}
          testID={id + "-sheet"}
          contentEstimate={options.length * 52}
          closing={stage === "closing"}
          onRequestClose={() => setStage("closing")}
          onDismiss={() => {
            setStage("closed");
            if (next.current !== undefined && next.current !== value) onChange(next.current);
            onDismiss();
          }}
        >
          <View accessibilityRole="radiogroup" accessibilityLabel={label}>
            {options.map((option) => (
              <Pressable
                key={option.value}
                testID={id + "-" + option.value}
                accessibilityRole="radio"
                aria-checked={option.value === value}
                accessibilityState={{ checked: option.value === value }}
                disabled={stage === "closing"}
                style={styles.option}
                onPress={() => {
                  next.current = option.value;
                  setStage("closing");
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.value}>{option.label}</Text>
                  {option.detail && <Text style={styles.detail}>{option.detail}</Text>}
                </View>
                {option.value === value && <Check size={20} color={colors.accent} />}
              </Pressable>
            ))}
          </View>
        </GroupActionSheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 14, lineHeight: 21, color: colors.text, fontWeight: "600" },
  value: { flexShrink: 1, fontSize: 16, lineHeight: 22, color: colors.text },
  detail: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  trigger: {
    minHeight: 48,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: tokens.control.fieldPaddingInline,
    borderRadius: tokens.radius.field,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.inputBorder,
  },
  option: { minHeight: 52, flexDirection: "row", alignItems: "center", paddingVertical: 12, gap: 12 },
});
