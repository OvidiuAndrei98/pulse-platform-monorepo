import React, { useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  View,
  useWindowDimensions,
  type TextInputProps,
} from "react-native";
import { usePageInsets } from '../ui/usePageInsets';
import { Check, ChevronDown, Info, Plus } from "lucide-react-native";
import { FormScrollView, KeyboardFooter } from "../ui/KeyboardForms";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { usePreferences } from "../usePreferences";
import { ActionButton } from "../ui/ActionButton";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { Field } from "../ui/Field";
import { FormInput } from "../ui/FormInput";
import { GroupBack } from "../groups/GroupBack";
import { SetupChoice } from "./SetupChoice";
import { setupCopy } from "./setupCopy";
import { useSetupViewport } from "./useSetupViewport";
import { useStudioBackStep } from "../dashboard/StudioBack";
import { wardrobeText, type WardrobeStore } from "@packages/app-core/wardrobe/model";
import {
  newWardrobeZone,
  readWardrobeSetupDraft,
  saveWardrobeSetup,
  wardrobeSetupCanContinue,
  wardrobeSetupStoragePrefix,
  wardrobeZoneIssues,
  type WardrobeSetupDraft,
} from "@packages/app-core/wardrobe/setup";

export function WardrobeSetup({
  account,
  eventId,
  title,
  metadata,
  embedded,
  store,
  onExit,
  onBack,
  onFinished,
}: {
  account: string;
  eventId: string;
  title: string;
  metadata: string;
  embedded: boolean;
  store: WardrobeStore;
  onExit(): void;
  onBack?: () => void;
  onFinished(kind: "saved" | "existing" | "incomplete"): void;
}) {
  const { copy, language } = usePreferences();
  const c = wardrobeText(language.startsWith("ro"));
  const page = usePageInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const compact = height < 540;
  const labels = setupCopy(language.startsWith("ro"));
  const form = useSetupViewport();
  const returnOffset = useRef(0);
  const groupedFields = width >= 380 && fontScale < 1.3;
  const gutter = page.gutter;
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
    void AsyncStorage.getItem(key).then(
      (raw) => {
        if (active) setDraft(readWardrobeSetupDraft(raw));
      },
      () => {
        if (!active) return;
        setDraft(readWardrobeSetupDraft(null));
        setDraftError(true);
      },
    );
    return () => {
      active = false;
      generation.current++;
    };
  }, [key]);

  const back = () => {
    if (lock.current || saving || !draft) return;
    if (draft.step > 0) go(draft.step === 2 ? 1 : 0);
    else {
      form.stopEditing();
      (onBack ?? onExit)();
    }
  };
  useStudioBackStep(onBack ? back : undefined);
  if (!draft)
    return (
      <Text accessibilityLiveRegion="polite" style={s.body}>
        {copy("common.loading")}
      </Text>
    );
  const persist = (next: WardrobeSetupDraft) => {
    setDraft(next);
    const version = ++generation.current;
    void AsyncStorage.setItem(key, JSON.stringify(next)).then(
      () => {
        if (generation.current === version) setDraftError(false);
      },
      () => {
        if (generation.current === version) setDraftError(true);
      },
    );
  };
  const changeZone = (index: number, patch: Partial<WardrobeSetupDraft["zones"][number]>) =>
    persist({ ...draft, zones: draft.zones.map((zone, i) => (i === index ? { ...zone, ...patch } : zone)) });
  const changeMember = (index: number, patch: Partial<WardrobeSetupDraft["staff"][number]>) =>
    persist({ ...draft, staff: draft.staff.map((member, i) => (i === index ? { ...member, ...patch } : member)) });
  const go = (step: WardrobeSetupDraft["step"]) => {
    form.stopEditing();
    form.scroll.current?.scrollTo({ y: 0, animated: false });
    setShowErrors(false);
    setError("");
    persist({ ...draft, step });
  };
  const zoneIssues = draft.zones.map((zone) => wardrobeZoneIssues(zone, draft.zones));
  const seen = new Set<string>();
  const staffIssues = draft.staff.map((member) => {
    const email = member.email.trim().toLowerCase();
    const invalid = seen.has(email) || !wardrobeSetupCanContinue({ ...draft, step: 1, staff: [member] });
    seen.add(email);
    return invalid;
  });
  const next = async () => {
    if (lock.current) return;
    if (!wardrobeSetupCanContinue(draft)) {
      const zoneIndex = zoneIssues.findIndex((issues) => Object.values(issues).some(Boolean));
      if (draft.step !== 1 && zoneIndex !== -1) {
        const issue = zoneIssues[zoneIndex]!;
        if (draft.step !== 0) go(0);
        form.focus(`${issue.name ? "name" : issue.prefix ? "prefix" : "capacity"}-${zoneIndex}`);
      } else {
        if (draft.step !== 1) go(1);
        form.focus(`email-${staffIssues.indexOf(true)}`);
      }
      setShowErrors(true);
      return;
    }
    if (draft.step < 2) {
      go(draft.step === 0 ? 1 : 2);
      return;
    }
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await saveWardrobeSetup(store, eventId, draft);
      if (
        result.kind === "saved" ||
        result.kind === "existing" ||
        (result.kind === "incomplete" && store.snapshot().overview?.zones.length)
      ) {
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
  const changeEvent = () => {
    if (lock.current) return;
    form.stopEditing();
    onExit();
  };
  const sheet = {
    onOpen() {
      returnOffset.current = form.offset.current;
      form.stopEditing();
    },
    onDismiss() {
      form.scroll.current?.scrollTo({ y: returnOffset.current, animated: false });
    },
  };
  const input = (id: string, label: string, props: TextInputProps, issue?: string) => (
    <View
      {...form.fieldProps(id)}
      style={groupedFields && (id.startsWith("prefix") || id.startsWith("capacity")) && { flex: 1 }}
    >
      <Field label={label} error={showErrors ? issue : undefined}>
        {(accessibility) => (
          <FormInput
            {...accessibility}
            {...form.inputProps(id)}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ minHeight: 48 }}
            {...props}
          />
        )}
      </Field>
    </View>
  );
  const summary = !zoneIssues.some((issue) => issue.capacity)
    ? draft.zones.reduce((sum, zone) => sum + Number(zone.capacity), 0).toLocaleString(language)
    : "—";
  const eventLabel = [title, metadata].filter(Boolean).join(" · ");
  const header = (["title", "teamTitle", "reviewTitle"] as const)[draft.step];
  const submitLabel =
    draft.step === 2
      ? copy("wardrobeSetup.save")
      : draft.step === 1 && !draft.staff.length
        ? labels.noStaff
        : copy("wardrobeSetup.continue");
  const insets = { paddingHorizontal: gutter };
  return (
    <View testID="wardrobe-setup-wizard" style={{ flex: 1, paddingTop: embedded ? 0 : page.top }}>
      <View testID="setup-header" style={[s.container, s.header, insets, compact && { paddingVertical: 8 }, !embedded && { paddingTop: 0 }]}>
        <GroupBack testID="setup-back" onPress={back} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" numberOfLines={compact ? 1 : undefined} style={s.title}>
            {copy(`wardrobeSetup.${header}`)}
          </Text>
          <Pressable
            testID="setup-change-event"
            accessibilityRole="button"
            accessibilityLabel={copy("wardrobeSetup.changeEvent")}
            accessibilityValue={{ text: eventLabel }}
            disabled={saving}
            onPress={changeEvent}
            hitSlop={6}
            style={s.event}
          >
            <Text style={[s.body, { flex: 1 }]} numberOfLines={compact ? 1 : 2}>
              {eventLabel}
            </Text>
            <ChevronDown size={18} color={colors.muted} />
          </Pressable>
        </View>
      </View>
      <View ref={form.viewport} collapsable={false} style={{ flex: 1 }} onLayout={form.measure}>
        <FormScrollView
          testID="setup-scroll"
          ref={form.scroll}
          style={{ flex: 1 }}
          bottomOffset={footerHeight + 12}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={form.measure}
          scrollEventThrottle={16}
          onScroll={(event) => {
            form.offset.current = event.nativeEvent.contentOffset.y;
          }}
          contentContainerStyle={{ paddingBottom: 24 }}
        >
          <View style={[s.container, s.stack, insets]}>
            <View style={s.progress}>
              {(["zones", "team", "review"] as const).map((step, index) => (
                <View key={step} style={s.progressStep}>
                  <View
                    style={{
                      flexDirection: fontScale > 1.15 || width < 360 ? "column" : "row",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <View style={[s.badge, index === draft.step && { backgroundColor: "#241119" }]}>
                      {index < draft.step ? (
                        <Check size={14} color={colors.accent} />
                      ) : (
                        <Text style={s.badgeText}>{index + 1}</Text>
                      )}
                    </View>
                    <Text
                      aria-current={draft.step === index ? "step" : undefined}
                      style={[s.label, { flexShrink: 1 }, index !== draft.step && { color: colors.muted }]}
                    >
                      {copy(`wardrobeSetup.${step}`)}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
            <View style={s.line}>
              <View
                style={{
                  width: `${((draft.step + 1) * 100) / 3}%`,
                  height: "100%",
                  backgroundColor: colors.accent,
                  borderRadius: 3,
                }}
              />
            </View>
            {draft.step === 0 && (
              <>
                <Text accessibilityRole="header" style={s.title}>
                  {labels.zones}
                </Text>
                {draft.zones.map((zone, index) => {
                  const issues = zoneIssues[index]!;
                  return (
                    <View key={index} testID={`setup-zone-${index}`} style={s.stack}>
                      {draft.zones.length > 1 && (
                        <View style={s.row}>
                          <Text style={s.label}>
                            {labels.zone} {index + 1}
                          </Text>
                          <ActionButton
                            tone="ghost"
                            style={s.textButton}
                            title={labels.remove}
                            testID={`setup-remove-zone-${index}`}
                            onPress={() => {
                              form.stopEditing();
                              persist({ ...draft, zones: draft.zones.filter((_, n) => n !== index) });
                            }}
                          />
                        </View>
                      )}
                      {input(
                        `name-${index}`,
                        c.zoneName,
                        {
                          value: zone.name,
                          maxLength: 60,
                          placeholder: copy("wardrobeSetup.zoneExample"),
                          autoCapitalize: "sentences",
                          onChangeText: (name) => changeZone(index, { name }),
                          returnKeyType: "next",
                          submitBehavior: "submit",
                          onSubmitEditing: () => form.focus(`prefix-${index}`),
                        },
                        issues.name ? copy("wardrobeSetup.nameError") : undefined,
                      )}
                      <View style={{ flexDirection: groupedFields ? "row" : "column", gap: 12 }}>
                        {input(
                          `prefix-${index}`,
                          c.prefix,
                          {
                            value: zone.prefix,
                            maxLength: 8,
                            autoCapitalize: "characters",
                            onChangeText: (prefix) => changeZone(index, { prefix: prefix.toUpperCase() }),
                            returnKeyType: "next",
                            submitBehavior: "submit",
                            onSubmitEditing: () => form.focus(`capacity-${index}`),
                          },
                          issues.prefix ? copy("wardrobeSetup.prefixError") : undefined,
                        )}
                        {input(
                          `capacity-${index}`,
                          c.capacity,
                          {
                            value: zone.capacity,
                            placeholder: "1–2000",
                            keyboardType: "number-pad",
                            onChangeText: (capacity) => changeZone(index, { capacity }),
                          },
                          issues.capacity ? copy("wardrobeSetup.capacityError") : undefined,
                        )}
                      </View>
                      <Text style={s.hint}>
                        {!issues.prefix && !issues.capacity
                          ? copy("wardrobeSetup.zoneNumbers", {
                              first: `${zone.prefix.trim()}001`,
                              last: `${zone.prefix.trim()}${zone.capacity.padStart(3, "0")}`,
                            })
                          : labels.capacityHint}
                      </Text>
                      <SetupChoice
                        {...sheet}
                        id={`setup-kind-${index}`}
                        label={c.kind}
                        value={zone.kind}
                        options={
                          [
                            { value: "any", label: c.any },
                            { value: "coat", label: c.coat },
                            { value: "bag", label: c.bag },
                          ] as const
                        }
                        onChange={(kind) => changeZone(index, { kind })}
                      />
                      <View style={s.row}>
                        <Text style={[s.label, { flexShrink: 1 }]}>{copy("wardrobeSetup.available")}</Text>
                        <Switch
                          value={zone.enabled}
                          accessibilityLabel={copy("wardrobeSetup.available")}
                          thumbColor="white"
                          {...(Platform.OS === "web" && { activeThumbColor: "white" })}
                          trackColor={{ true: colors.accent, false: colors.raised }}
                          onValueChange={(enabled) => changeZone(index, { enabled })}
                        />
                      </View>
                    </View>
                  );
                })}
                <ActionButton
                  tone="ghost"
                  style={s.add}
                  disabled={draft.zones.length >= 20}
                  testID="setup-add-zone"
                  title={copy("wardrobeSetup.addZone")}
                  icon={<Plus size={16} />}
                  onPress={() => {
                    setShowErrors(false);
                    persist({ ...draft, zones: [...draft.zones, newWardrobeZone()] });
                    form.focus(`name-${draft.zones.length}`);
                  }}
                />
                <View style={[s.panel, s.row]}>
                  <Text style={s.label}>{labels.total}</Text>
                  <Text testID="setup-total" style={s.label}>
                    {summary}
                  </Text>
                </View>
                <Text style={s.hint}>{copy("wardrobeSetup.zoneHint")}</Text>
              </>
            )}
            {draft.step === 1 && (
              <>
                <View style={[s.panel, { flexDirection: "row", gap: 12 }]}>
                  <Info size={18} color={colors.muted} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={s.label}>{labels.optional}</Text>
                    <Text style={s.body}>{copy("wardrobeSetup.teamHint")}</Text>
                  </View>
                </View>
                <View style={[s.panel, s.row]}>
                  <View style={{ gap: 4, flex: 1 }}>
                    <Text style={s.label}>{labels.owner}</Text>
                    <Text style={s.body}>{copy("dashboardNav.organizer")}</Text>
                  </View>
                  <Text style={[s.label, { flexShrink: 1 }]}>{labels.fullAccess}</Text>
                </View>
                {draft.staff.map((member, index) => (
                  <View key={index} testID={`setup-member-${index}`} style={s.stack}>
                    <View style={s.row}>
                      <Text style={[s.title, { flexShrink: 1 }]}>
                        {labels.coworker} {index + 1}
                      </Text>
                      <ActionButton
                        tone="ghost"
                        title={labels.remove}
                        style={s.textButton}
                        testID={`setup-remove-member-${index}`}
                        onPress={() => {
                          form.stopEditing();
                          persist({ ...draft, staff: draft.staff.filter((_, n) => n !== index) });
                        }}
                      />
                    </View>
                    {input(
                      `email-${index}`,
                      c.email,
                      {
                        value: member.email,
                        maxLength: 254,
                        keyboardType: "email-address",
                        autoComplete: "off",
                        placeholder: "name@example.com",
                        onChangeText: (email) => changeMember(index, { email }),
                      },
                      staffIssues[index] ? copy("wardrobeSetup.emailError") : undefined,
                    )}
                    <SetupChoice
                      {...sheet}
                      id={`setup-role-${index}`}
                      label={labels.role}
                      value={member.role}
                      onChange={(role) => changeMember(index, { role })}
                      options={[
                        { value: "operator", label: c.operator, detail: labels.operator },
                        { value: "supervisor", label: c.supervisor, detail: labels.supervisor },
                      ]}
                    />
                    <Text style={s.hint}>{labels[member.role]}</Text>
                  </View>
                ))}
                <ActionButton
                  tone="ghost"
                  style={s.add}
                  icon={<Plus size={16} />}
                  testID="setup-add-member"
                  onPress={() => {
                    setShowErrors(false);
                    persist({ ...draft, staff: [...draft.staff, { email: "", role: "operator" }] });
                    form.focus(`email-${draft.staff.length}`);
                  }}
                  title={copy("wardrobeSetup.addMember")}
                />
              </>
            )}
            {draft.step === 2 && (
              <>
                <View style={s.panel}>
                  <View style={s.row}>
                    <Text style={s.title}>{copy("wardrobeSetup.zones")}</Text>
                    <ActionButton
                      tone="ghost"
                      style={s.textButton}
                      disabled={saving}
                      testID="setup-edit-zones"
                      onPress={() => go(0)}
                      title={labels.edit}
                    />
                  </View>
                  {draft.zones.map((zone, index) => (
                    <View key={index} style={s.summary}>
                      <Text style={s.label}>
                        {zone.name} · {zone.capacity}
                      </Text>
                      <Text style={s.body}>
                        {c[zone.kind]} · {zone.prefix}001 – {zone.prefix}
                        {zone.capacity.padStart(3, "0")}
                      </Text>
                      {!zone.enabled && <Text style={s.body}>{labels.inactive}</Text>}
                    </View>
                  ))}
                  <View style={[s.summary, s.row]}>
                    <Text style={s.label}>{labels.total}</Text>
                    <Text style={s.label}>{summary}</Text>
                  </View>
                </View>
                <View style={s.panel}>
                  <View style={s.row}>
                    <Text style={s.title}>{copy("wardrobeSetup.team")}</Text>
                    <ActionButton
                      tone="ghost"
                      style={s.textButton}
                      disabled={saving}
                      testID="setup-edit-team"
                      onPress={() => go(1)}
                      title={labels.edit}
                    />
                  </View>
                  {draft.staff.length ? (
                    draft.staff.map((member, index) => (
                      <Text style={s.body} key={index}>
                        {member.email} · {c[member.role]}
                      </Text>
                    ))
                  ) : (
                    <Text style={s.body}>{copy("wardrobeSetup.noMembers")}</Text>
                  )}
                </View>
              </>
            )}
            {(error || draftError) && (
              <Text accessibilityLiveRegion="assertive" style={s.error}>
                {error || copy("wardrobeSetup.draftError")}
              </Text>
            )}
          </View>
        </FormScrollView>
      </View>
      <KeyboardFooter>
        <View
          testID="setup-footer"
          ref={form.footer}
          collapsable={false}
          onLayout={(event) => {
            setFooterHeight(event.nativeEvent.layout.height);
            form.measure();
          }}
          style={s.footer}
        >
          <View style={[s.container, s.footerContent, insets, { paddingBottom: Math.max(page.bottom, 16) }]}>
            <ActionButton
              tone="ghost"
              disabled={saving}
              style={[s.textButton, { flex: draft.step === 0 ? 1 : 0.5 }]}
              onPress={draft.step === 0 ? changeEvent : back}
              title={draft.step === 0 ? labels.cancel : copy("common.back")}
            />
            <ActionButton
              busy={saving}
              testID="setup-continue"
              title={submitLabel}
              disabled={
                draft.step === 0 && draft.zones.length === 1 && !draft.zones[0]?.name && !draft.zones[0]?.capacity
              }
              style={{ flex: 1, minHeight: 48, paddingHorizontal: 12 }}
              onPress={() => void next()}
            />
          </View>
        </View>
      </KeyboardFooter>
    </View>
  );
}

const s = StyleSheet.create({
  container: { width: "100%", maxWidth: 752, alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16 },
  event: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 4, minHeight: 32 },
  progress: { flexDirection: "row", gap: 8, paddingTop: 8 },
  progressStep: { flex: 1, alignItems: "flex-start", justifyContent: "center" },
  line: { height: 5, backgroundColor: colors.profilePanel, borderRadius: 3 },
  badge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  badgeText: { color: colors.accent, fontSize: 13, fontWeight: "700" },
  stack: { gap: 16 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  panel: {
    padding: 16,
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.line,
  },
  summary: { paddingTop: 12, borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth, gap: 4 },
  title: { color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: "700", letterSpacing: -0.4 },
  label: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: "700" },
  body: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: -8 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  textButton: { paddingHorizontal: 8, minHeight: 44 },
  add: { alignSelf: "flex-start", paddingHorizontal: 8 },
  footer: { backgroundColor: colors.bg, borderTopWidth: 1, borderColor: colors.line },
  footerContent: { flexDirection: "row", gap: 12, alignItems: "center", paddingTop: 12 },
});
