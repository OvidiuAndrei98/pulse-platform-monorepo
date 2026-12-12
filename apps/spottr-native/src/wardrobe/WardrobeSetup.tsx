import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Switch, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CalendarDays } from "lucide-react-native";
import { FormScrollView, KeyboardFooter } from "../ui/KeyboardForms";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { usePreferences } from "../usePreferences";
import { ActionButton } from "../ui/ActionButton";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { Card, Field } from "../dashboard/common";
import { DashboardDropdown } from "../dashboard/DashboardDropdown";
import { wardrobeText, type WardrobeStore } from "@packages/app-core/wardrobe/model";
import {
  newWardrobeZone, readWardrobeSetupDraft, saveWardrobeSetup, wardrobeSetupCanContinue, wardrobeSetupStoragePrefix,
  wardrobeZoneIssues, type WardrobeSetupDraft,
} from "@packages/app-core/wardrobe/setup";

export function WardrobeSetup({ account, eventId, title, metadata, embedded, store, onExit, onFinished }: {
  account: string; eventId: string; title: string; metadata: string; embedded: boolean; store: WardrobeStore;
  onExit(): void;
  onFinished(kind: "saved" | "existing" | "incomplete"): void;
}) {
  const { copy, language } = usePreferences();
  const c = wardrobeText(language.startsWith("ro"));
  const safe = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const groupedFields = width >= 380 && fontScale < 1.3;
  const gutter = width >= 640 ? 32 : 20;
  const [footerHeight, setFooterHeight] = useState(0);
  const [draft, setDraft] = useState<WardrobeSetupDraft>();
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [draftError, setDraftError] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const key = wardrobeSetupStoragePrefix(account) + eventId;
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).then(raw => {
      if (active) setDraft(readWardrobeSetupDraft(raw));
    }, () => {
      if (!active) return;
      setDraft(readWardrobeSetupDraft(null));
      setDraftError(true);
    });
    return () => { active = false; generation.current++; };
  }, [key]);

  if (!draft) return <Text accessibilityLiveRegion="polite" style={s.body}>{copy("common.loading")}</Text>;
  const persist = (next: WardrobeSetupDraft) => {
    setDraft(next);
    const version = ++generation.current;
    void AsyncStorage.setItem(key, JSON.stringify(next)).then(() => {
      if (generation.current === version) setDraftError(false);
    }, () => {
      if (generation.current === version) setDraftError(true);
    });
  };
  const changeZone = (index: number, patch: Partial<WardrobeSetupDraft["zones"][number]>) =>
    persist({ ...draft, zones: draft.zones.map((zone, i) => i === index ? { ...zone, ...patch } : zone) });
  const changeMember = (index: number, patch: Partial<WardrobeSetupDraft["staff"][number]>) =>
    persist({ ...draft, staff: draft.staff.map((member, i) => i === index ? { ...member, ...patch } : member) });
  const go = (step: WardrobeSetupDraft["step"]) => {
    setShowErrors(false);
    setError("");
    persist({ ...draft, step });
  };
  const next = async () => {
    setShowErrors(true);
    if (!wardrobeSetupCanContinue(draft) || lock.current) return;
    if (draft.step < 2) {
      go(draft.step === 0 ? 1 : 2);
      return;
    }
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await saveWardrobeSetup(store, eventId, draft);
      if (result.kind === "saved" || result.kind === "existing" ||
          (result.kind === "incomplete" && store.snapshot().overview?.zones.length)) {
        if (result.kind === "saved") void AsyncStorage.removeItem(key).catch(() => undefined);
        onFinished(result.kind);
      } else setError(copy(`wardrobeSetup.${result.kind}`));
    } catch {
      setError(copy("wardrobeSetup.uncertain"));
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };
  const titles = ["zonesTitle", "teamTitle", "reviewTitle"] as const;

  return <View testID="wardrobe-setup-wizard" style={{ flex: 1, paddingTop: embedded ? 0 : safe.top }}>
    <FormScrollView style={{ flex: 1 }} bottomOffset={footerHeight + 12} contentContainerStyle={{ paddingBottom: 24 }}>
      <View style={[s.stack, { paddingHorizontal: gutter }]}>
        <Text accessibilityRole="header" style={[s.screenTitle, width >= 1024 && { fontSize: 32, lineHeight: 38 }]}>
          {copy("wardrobeSetup.title")}
        </Text>
        <View style={[s.row, { alignItems: "center", justifyContent: "space-between" }]}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 150, flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
            <CalendarDays size={18} color={colors.muted} style={{ marginTop: 2 }} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.eventTitle}>{title}</Text>
              {!!metadata && <Text style={s.body}>{metadata}</Text>}
            </View>
          </View>
          <ActionButton tone="ghost" disabled={saving} onPress={onExit} title={copy("wardrobeSetup.changeEvent")} />
        </View>
        <View style={s.row}>
          {(["zones", "team", "review"] as const).map((step, index) => <View key={step} style={{ flex: 1, gap: 8 }}>
            <View style={{ height: 2, borderRadius: 2, backgroundColor: index <= draft.step ? colors.action : colors.line }} />
            <Text aria-current={draft.step === index ? "step" : undefined}
              style={[s.body, index === draft.step && { color: colors.text, fontWeight: "600" }]}>{copy(`wardrobeSetup.${step}`)}</Text>
          </View>)}
        </View>
        <Text accessibilityRole="header" style={s.title}>{copy(`wardrobeSetup.${titles[draft.step]}`)}</Text>
        {draft.step === 0 && <>
      {draft.zones.map((zone, index) => {
        const issues = wardrobeZoneIssues(zone, draft.zones);
        const fieldError = (key: keyof typeof issues) => showErrors && issues[key]
          ? copy(`wardrobeSetup.${key}Error`) : undefined;
        return <Card key={index} style={{ borderRadius: 20, borderCurve: "continuous" }}>
          <Field label={c.zoneName} value={zone.name} maxLength={60} placeholder={copy("wardrobeSetup.zoneExample")}
            error={fieldError("name")} onChange={name => changeZone(index, { name })} />
          <View style={{ flexDirection: groupedFields ? "row" : "column", gap: 12 }}>
            <Field label={c.prefix} value={zone.prefix} maxLength={8} style={groupedFields && { flex: 1 }}
              error={fieldError("prefix")} onChange={prefix => changeZone(index, { prefix: prefix.toUpperCase() })} />
            <Field label={c.capacity} value={zone.capacity} numeric style={groupedFields && { flex: 1 }}
              error={fieldError("capacity")} onChange={capacity => changeZone(index, { capacity })} />
          </View>
          <DashboardDropdown label={c.kind} placeholder={c.kind} value={zone.kind}
            options={["any", "coat", "bag"].map(value => ({ value, label: c[value as typeof zone.kind] }))}
            onChange={kind => changeZone(index, { kind: kind as typeof zone.kind })} />
          <View style={[s.row, { alignItems: "center", justifyContent: "space-between" }]}>
            <Text style={[s.body, { flexShrink: 1 }]}>{copy("wardrobeSetup.available")}</Text>
            <Switch value={zone.enabled} accessibilityLabel={copy("wardrobeSetup.available")}
              onValueChange={enabled => changeZone(index, { enabled })} />
          </View>
          {!issues.prefix && !issues.capacity && <Text style={s.body}>
            {copy("wardrobeSetup.zoneNumbers", { first: `${zone.prefix.trim()}001`, last: `${zone.prefix.trim()}${zone.capacity.padStart(3, "0")}` })}
          </Text>}
          {index===0 && <Text style={[s.body,{fontSize:13,lineHeight:20}]}>{copy("wardrobeSetup.zoneHint")}</Text>}
          {draft.zones.length > 1 && <ActionButton tone="ghost" title={c.remove} onPress={() =>
            persist({ ...draft, zones: draft.zones.filter((_, n) => n !== index) })} />}
        </Card>;
      })}
      <ActionButton tone="secondary" disabled={draft.zones.length >= 20} onPress={() =>
        persist({ ...draft, zones: [...draft.zones, newWardrobeZone()] })} title={copy("wardrobeSetup.addZone")} />
    </>}
    {draft.step === 1 && <>
      <Text style={s.body}>{copy("wardrobeSetup.teamHint")}</Text>
      {draft.staff.map((member, index) => <Card key={index}>
        <Field label={c.email} maxLength={254} value={member.email} onChange={email => changeMember(index, { email })} />
        <DashboardDropdown label={c.team} placeholder={c.team} value={member.role}
          onChange={role => changeMember(index, { role: role as typeof member.role })} options={[
            { value: "operator", label: c.operator }, { value: "supervisor", label: c.supervisor },
          ]} />
        <ActionButton tone="ghost" title={c.remove} onPress={() => persist({ ...draft, staff: draft.staff.filter((_, n) => n !== index) })} />
      </Card>)}
      {showErrors && !wardrobeSetupCanContinue(draft) && <Text accessibilityLiveRegion="assertive" style={s.error}>{copy("wardrobeSetup.emailError")}</Text>}
      <ActionButton tone="secondary" onPress={() => persist({ ...draft, staff: [...draft.staff, { email: "", role: "operator" }] })}
        title={copy("wardrobeSetup.addMember")} />
    </>}
    {draft.step === 2 && <>
      <Card>
        <Text style={s.title}>{copy("wardrobeSetup.zones")}</Text>
        {draft.zones.map(zone => <Text style={s.body} key={zone.prefix}>
          {zone.name} · {c[zone.kind]} · {zone.prefix}001 – {zone.prefix}{zone.capacity.padStart(3, "0")}
        </Text>)}
        <ActionButton tone="ghost" disabled={saving} onPress={() => go(0)} title={`${copy("common.back")} · ${copy("wardrobeSetup.zones")}`} />
      </Card>
      <Card>
        <Text style={s.title}>{copy("wardrobeSetup.team")}</Text>
        {draft.staff.length ? draft.staff.map(member => <Text style={s.body} key={member.email}>{member.email} · {c[member.role]}</Text>)
          : <Text style={s.body}>{copy("wardrobeSetup.noMembers")}</Text>}
        <ActionButton tone="ghost" disabled={saving} onPress={() => go(1)} title={`${copy("common.back")} · ${copy("wardrobeSetup.team")}`} />
      </Card>
    </>}
    {(error || draftError) && <Text accessibilityLiveRegion="assertive" style={s.error}>{error || copy("wardrobeSetup.draftError")}</Text>}
      </View>
    </FormScrollView>
    <KeyboardFooter onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} style={s.footer}>
      <View style={[s.footerContent, { paddingHorizontal: gutter, paddingBottom: Math.max(safe.bottom, 16) }]}>
        {draft.step > 0 && <ActionButton tone="secondary" disabled={saving}
          onPress={() => go(draft.step === 2 ? 1 : 0)} title={copy("common.back")} />}
        <ActionButton size="large" busy={saving} style={{ flex: 1 }}
          title={copy(draft.step === 2 ? "wardrobeSetup.save" : "wardrobeSetup.continue")} onPress={() => void next()} />
      </View>
    </KeyboardFooter>
  </View>;
}

const s = StyleSheet.create({
  stack: { width: "100%", maxWidth: 752, alignSelf: "center", gap: 24, paddingTop: 24 },
  screenTitle: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: "700" },
  eventTitle: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: "600" },
  footer: { backgroundColor: colors.bg, borderTopWidth: 1, borderColor: colors.line },
  footerContent: { width: "100%", maxWidth: 752, alignSelf: "center", flexDirection: "row", gap: 12, paddingTop: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  title: { color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: "600" },
  body: { color: colors.muted, fontSize: 14, lineHeight: 22 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 22 },
});
