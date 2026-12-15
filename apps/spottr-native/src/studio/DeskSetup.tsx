import React, { useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { Check, ChevronDown, ChevronRight, SlidersHorizontal, Shirt, Tags, UsersRound } from "lucide-react-native";
import { wardrobeError, wardrobeText } from "@packages/app-core/wardrobe/model";
import { wardrobeLabelSample, wardrobeZoneIssues, type WardrobeSetupDraft } from "@packages/app-core/wardrobe/setup";
import { placeRange } from "@packages/app-core/wardrobe/settings";
import { FormInput } from "../ui/FormInput";
import { FormScrollView } from "../ui/KeyboardForms";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import type { WardrobeDeskProps } from "../wardrobe/WardrobeScreen";
import { StudioCapsule, useFlowText } from "./FlowControls";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type ZoneDraft = WardrobeSetupDraft["zones"][number];
type Props = Pick<WardrobeDeskProps, "store" | "state"> & {
  zone: ZoneDraft;
  edit(zone: ZoneDraft): void;
  dock?: React.ReactNode;
  team?: () => void;
};

function LabelPreview({ zone, compact }: { zone: ZoneDraft; compact: boolean }) {
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const labels = wardrobeLabelSample(zone, [zone]);
  const count = Number(zone.capacity);
  return (
    <View style={s.panel}>
      <View style={s.row}>
        <Tags size={18} color="#ff567d" />
        <Text style={s.title}>{t("labelPreview")}</Text>
      </View>
      <View style={[s.line, { gap: 4 }]}>
        <Text style={s.text}>{zone.name.trim() || t("zoneName")}</Text>
        <Text style={s.note}>{wardrobeText(language === "ro")[zone.kind]}</Text>
      </View>
      {!compact && (
        <View style={s.tags} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {(labels.length ? labels : ["—", "—", "—"]).map((label, index) => (
            <React.Fragment key={index}>
              {index === 2 && count > 3 && !!labels.length && <Text style={s.note}>···</Text>}
              <View style={s.tag}>
                <View style={s.hole} />
                <Shirt color="#ff668b" size={18} />
                <Text style={[s.text, { color: "#ffd0dc" }]}>{label}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>
      )}
      <Text accessibilityLiveRegion="polite" style={s.text}>
        {labels.length ? placeRange(zone.prefix.trim().toUpperCase(), count) : t("rangeHint")}
      </Text>
      <Text style={s.note}>{copy("wardrobeSetup.zoneHint")}</Text>
    </View>
  );
}

export function DeskSetup({ store, state, dock, team, zone, edit }: Props) {
  const { t, language } = useFlowText();
  const { wide, bottom, inset } = useFlowLayout();
  const [columns, setColumns] = useState(false);
  const [details, expand] = useState(false);
  const labels = wardrobeText(language === "ro");
  const issues = wardrobeZoneIssues(zone, [zone]);
  const valid = !Object.values(issues).some(Boolean);
  const save = async () => {
    Keyboard.dismiss();
    if (!valid || state.busy || !state.overview?.canManage || state.overview.zones.length) return;
    await store.command({
      action: "zone",
      name: zone.name.trim(),
      prefix: zone.prefix.trim().toUpperCase(),
      capacity: Number(zone.capacity),
      kind: zone.kind,
      enabled: true,
    });
  };
  return (
    <>
      <FormScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: wide && dock ? bottom : inset }}
      >
        <View onLayout={e => setColumns(e.nativeEvent.layout.width > 730)} style={[s.layout, columns && s.columns]}>
          <View style={[s.editor, columns && { flex: 1.65 }]}>
            <View style={s.panel}>
              <Text style={s.heading}>{t("firstCapacity")}</Text>
              <Text style={s.note}>{t("capacityHint")}</Text>
              <Text style={s.label}>{labels.capacity}</Text>
              <FormInput
                testID="flow-capacity"
                accessibilityLabel={labels.capacity}
                placeholder="0"
                value={zone.capacity}
                keyboardType="number-pad"
                returnKeyType="done"
                invalid={!!zone.capacity && issues.capacity}
                editable={!state.busy}
                onSubmitEditing={Keyboard.dismiss}
                onChangeText={value => edit({ ...zone, capacity: value })}
              />
              {!!zone.capacity && issues.capacity && <Text accessibilityRole="alert" style={s.error}>{t("maxCapacity")}</Text>}
            </View>
            <View style={s.panel}>
              <MotionPressable accessibilityRole="button" testID="flow-zone-details" accessibilityState={{ expanded: details }}
                disabled={state.busy} onPress={() => expand(!details)} style={s.option}>
                <SlidersHorizontal color="#ff567d" size={19} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={s.text}>{t("zoneDetails")}</Text>
                  {!details && <Text style={s.note}>{[zone.name, zone.prefix, labels[zone.kind]].join(" · ")}</Text>}
                </View>
                {details ? <ChevronDown color={c.muted} size={18}/> : <ChevronRight color={c.muted} size={18}/>}
              </MotionPressable>
              {details && <>
                {(["name", "prefix"] as const).map(field => {
                  const label = t(field === "name" ? "zoneName" : "prefix");
                  return <View key={field} style={{ gap: 7 }}>
                    <Text style={s.label}>{label}</Text>
                    <FormInput
                      accessibilityLabel={label}
                      testID={"flow-zone-" + field}
                      value={zone[field]}
                      placeholder={label}
                      invalid={issues[field]}
                      editable={!state.busy}
                      maxLength={field === "name" ? 60 : 8}
                      onChangeText={value => edit({ ...zone, [field]: field === "prefix" ? value.toUpperCase() : value })}
                    />
                  </View>;
                })}
                <Text style={s.label}>{labels.kind}</Text>
                <View style={s.kinds}>
                  {(["any", "coat", "bag"] as const).map(kind => (
                    <StudioCapsule key={kind} accessibilityRole="radio" disabled={state.busy}
                      accessibilityState={{ checked: kind === zone.kind }}
                      style={[s.pill, kind === zone.kind && s.selected]} onPress={() => edit({ ...zone, kind })}>
                      <Text style={s.label}>{labels[kind]}</Text>
                    </StudioCapsule>
                  ))}
                </View>
              </>}
              {(issues.name || issues.prefix) && <Text accessibilityRole="alert" style={s.error}>{t("zoneInvalid")}</Text>}
              {team && (
                <MotionPressable accessibilityRole="button" style={[s.option, s.line]} disabled={state.busy} onPress={team}>
                  <UsersRound color="#ff567d" size={19} />
                  <Text style={[s.text, { flex: 1 }]}>{t("teamMember")}</Text>
                  <ChevronRight color={c.muted} size={18} />
                </MotionPressable>
              )}
            </View>
            {!columns && <LabelPreview zone={zone} compact />}
            {!!state.error && <Text accessibilityLiveRegion="polite" style={s.error}>{wardrobeError(state.error, language === "ro")}</Text>}
            <StudioCapsule testID="flow-zone-save" accessibilityRole="button" disabled={!valid || state.busy}
              style={[s.save, columns && { alignSelf: "flex-end" }, (!valid || state.busy) && { opacity: 0.4 }]}
              onPress={() => void save()}>
              <Check size={18} color={c.ink} />
              <Text style={[s.text, { textAlign: "center" }]}>{t("saveZone")}</Text>
            </StudioCapsule>
          </View>
          {columns && <View style={{ flex: 1, minWidth: 320 }}><LabelPreview zone={zone} compact={false} /></View>}
        </View>
      </FormScrollView>
      {wide && dock}
    </>
  );
}

const s = StyleSheet.create({
  layout: { width: "100%", maxWidth: 1080, alignSelf: "center", gap: 24 },
  columns: { flexDirection: "row", alignItems: "flex-start" },
  editor: { gap: 16 },
  panel: { padding: 18, gap: 14, backgroundColor: "#141418", borderWidth: 1, borderColor: c.line, borderRadius: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  option: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 44 },
  line: { borderColor: c.line, borderTopWidth: 1, paddingTop: 14 },
  heading: { color: c.ink, fontSize: 20, fontWeight: "700", letterSpacing: -0.6 },
  title: { color: c.ink, fontSize: 16, fontWeight: "600", flexShrink: 1 },
  text: { color: c.ink, fontSize: 15, fontWeight: "600", flexShrink: 1 },
  note: { color: c.muted, fontSize: 13, lineHeight: 19, flexShrink: 1 },
  label: { color: c.ink, fontSize: 13, fontWeight: "500", flexShrink: 1 },
  tags: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 8, paddingVertical: 6 },
  tag: { alignItems: "center", borderRadius: 12, borderWidth: 1, borderColor: "#753047", backgroundColor: "#2b1922", minWidth: 68, padding: 10, gap: 8 },
  hole: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#141418", borderWidth: 1, borderColor: "#753047" },
  kinds: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: { justifyContent: "center", paddingHorizontal: 12, borderRadius: 23, backgroundColor: "#24242b", borderWidth: 1, borderColor: c.line },
  selected: { backgroundColor: "#421528", borderColor: c.pink },
  error: { color: "#ff9aab", fontSize: 13 },
  save: { paddingHorizontal: 18, paddingVertical: 12, minHeight: 48, borderRadius: 26, backgroundColor: c.pink, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
});
