import React from "react";
import { View } from "react-native";
import { operationEventOptions, showOperationEventPicker, type OperationCatalog } from "@packages/app-core/studio/operationEvents";
import { Text } from "../ui/Text";
import { useFlowText } from "./FlowControls";
import { flowColors as c } from "./flowTheme";
import { StudioPicker } from "./StudioPicker";

type Props = {
  event: { id: string; title: string };
  catalog: OperationCatalog;
  onChange(id: string): void;
  disabled?: boolean;
};

export function StudioEventPicker({ event, catalog, onChange, disabled }: Props) {
  const { t, language } = useFlowText();
  const options = operationEventOptions(catalog, event.id, language === "ro");
  const team = catalog.area === "team";
  if (!showOperationEventPicker(catalog.area, options.length)) {
    return (
      <Text numberOfLines={1} style={{ color: team ? c.ink : c.pink, marginRight: "auto", maxWidth: team ? 260 : "33%", fontWeight: "600" }}>
        {!team && "•  "}{event.title}
      </Text>
    );
  }
  return (
    <View style={{ width: 200, maxWidth: "100%", marginRight: "auto", marginLeft: team ? 0 : 14 }}>
      <StudioPicker
        eventPicker
        hideLabel
        label={t("switchEvent")}
        placeholder={t("switchEvent")}
        value={event.id}
        options={options}
        testID={catalog.area + "-event-picker"}
        disabled={disabled}
        onChange={id => {
          if (!disabled && id !== event.id && options.some(option => option.value === id)) onChange(id);
        }}
        triggerStyle={{ borderRadius: 24, minHeight: 42, paddingHorizontal: 12, paddingVertical: 5 }}
      />
    </View>
  );
}
