import React, { useEffect, useRef, useState } from "react";
import {
  Pressable,
  type ScrollViewInstance,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ArrowRight,
  ChevronDown,
  Copy,
  MapPin,
  Plus,
  Trash2,
} from "lucide-react-native";
import { GroupBack } from "../groups/GroupBack";
import { ActionButton } from "../ui/ActionButton";
import { FormScrollView, KeyboardFooter } from "../ui/KeyboardForms";
import { DashboardDropdown } from "./DashboardDropdown";
import { useStudioBackStep } from "./StudioBack";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { categories } from "../data/events";
import { eventCities, eventVibes } from "@packages/app-core/events/constants";
import { Confirm, Field, dashboardApi, dColors, useAction } from "./common";
import {
  draftFromEvent,
  emptyEvent,
  type DashboardEvent,
  type EventDraft,
} from "./data";
import { EventManagement } from "./EventManagement";
import { DateTimeField } from "./DateTimeField";
import { PlacesField } from "./PlacesField";
import {
  EditorChoice,
  EditorGrid,
  EditorHeading,
  EditorSelect,
  e,
} from "./EditorControls";
import { EditorLineup } from "./EditorLineup";
import { EditorTickets } from "./EditorTickets";
import { inventoryErrorKey } from "@packages/app-core/events/ticketInventory";
import { ApiError } from "../data/http";
import { EditorBanner } from "./EditorBanner";
import {
  editorErrors,
  canAdvanceEditorStep,
  errorsForStep,
  errorDestination,
  type EditorSection,
} from "./editorModel";

export function EventEditor({
  event,
  template,
  onSaved,
  onDeleted,
  onBack,
  onUseAsTemplate,
  onNavigate,
  onDirtyChange,
}: {
  event?: DashboardEvent;
  template?: DashboardEvent;
  onSaved: () => void;
  onDeleted: () => void;
  onBack?: () => void;
  onUseAsTemplate?: () => void;
  onNavigate?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { copy, language } = usePreferences(),
    action = useAction(),
    { width, fontScale } = useWindowDimensions(),
    wide = width >= 640;
  const safe = useSafeAreaInsets();
  const wizard = useRef<ScrollViewInstance>(null);
  const [footerHeight, setFooterHeight] = useState(0);
  const toTop = () => {
    if (event) onNavigate?.();
    else wizard.current?.scrollTo({ y: 0, animated: true });
  };
  const [draft, setDraft] = useState<EventDraft>(() =>
    event
      ? draftFromEvent(event)
      : template
        ? draftFromEvent(template, true)
        : emptyEvent(),
  );
  const [section, setSection] = useState<EditorSection>("details"),
    [inventoryError, setInventoryError] = useState<string>(),
    [step, setStep] = useState(0),
    [lineupOpen, setLineupOpen] = useState(false),
    [validationFailed, setValidationFailed] = useState(false),
    [validated, setValidated] = useState<string[]>([]),
    [confirm, setConfirm] = useState(false),
    [artistBusy, setArtistBusy] = useState(false),
    [bannerBusy, setBannerBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [external, setExternal] = useState(
      !!(event ?? template)?.externalTicketUrl,
    );
  const completed =
    !!event &&
    (Date.parse(event.endTime) <= Date.now() || event.status === "completed");
  const locked =
    !!event &&
    ["cancel_pending", "refunding", "cancelled"].includes(event.status);
  const readOnly = completed || locked,
    busy = action.busy || bannerBusy || artistBusy,
    disabled = readOnly || action.busy;
  useEffect(() => {
    onDirtyChange?.(dirty && !readOnly);
  }, [dirty, readOnly, onDirtyChange]);
  const allErrors = editorErrors(draft, external);
  const nextBlocked =
    !event && step < 2 && !canAdvanceEditorStep(draft, external, step);
  const errors = Object.fromEntries(
    Object.entries(allErrors).filter(
      ([key]) => validated.includes(key) || validated.includes("*"),
    ),
  );
  const change = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) => {
    setDirty(true);
    setInventoryError(undefined);
    action.clear();
    setDraft((old) => ({ ...old, [key]: value }));
  };
  const errorText = (key: string) =>
    errors[key] ? copy(errors[key]) : undefined;
  const report = (nextErrors: Record<string, string>, navigate = false) => {
    setValidated((previous) => [
      ...new Set([...previous, ...Object.keys(nextErrors)]),
    ]);
    if (Object.keys(nextErrors).some((key) => key.startsWith("lineup")))
      setLineupOpen(true);
    if (navigate) {
      const destination = errorDestination(nextErrors, !!event);
      if (destination) {
        setStep(destination.step);
        setSection(destination.section);
      }
    }
    setValidationFailed(true);
    toTop();
  };
  const go = (next: number) => {
    if (busy) return;
    if (next > step) {
      const currentErrors = errorsForStep(allErrors, step);
      if (Object.keys(currentErrors).length) {
        report(currentErrors);
        return;
      }
    }
    setValidationFailed(false);
    setStep(next);
    toTop();
  };
  useStudioBackStep(
    busy || (!event && step > 0)
      ? () => {
          if (!busy) go(step - 1);
        }
      : undefined,
  );
  const save = () => {
    if (readOnly || busy) return;
    if (Object.keys(allErrors).length) {
      setValidated(["*"]);
      report(allErrors, true);
      return;
    }
    setValidationFailed(false);
    setInventoryError(undefined);
    void action.run(
      async () => {
        try {
          return await dashboardApi.saveEvent(draft, event?.id);
        } catch (error) {
          const issue =
            error instanceof ApiError && inventoryErrorKey(error.code);
          if (issue) {
            setInventoryError(issue);
            setSection("tickets");
          }
          throw error;
        }
      },
      event ? "eventForm.eventSaved" : "eventForm.eventCreated",
      onSaved,
    );
  };
  const date = (
    key: "startTime" | "endTime" | "publishAt",
    label: string,
    placeholder: string,
  ) => (
    <DateTimeField
      label={copy(label)}
      placeholder={copy(placeholder)}
      value={draft[key] ?? ""}
      onChange={(value) => change(key, value)}
      disabled={disabled}
      error={errorText(key)}
    />
  );
  const basics = (
    <View style={styles.basics}>
      <Field
        testID="editor-title"
        label={copy("eventEditor.name")}
        placeholder={copy("eventForm.titlePlaceholder")}
        value={draft.title}
        onChange={(value) => change("title", value)}
        disabled={disabled}
        error={errorText("title")}
        inputStyle={styles.field}
      />
      <EditorBanner
        value={draft.bannerUrl}
        onChange={(url) => change("bannerUrl", url)}
        disabled={disabled}
        onBusy={setBannerBusy}
        error={errorText("bannerUrl")}
      />
      <EditorGrid gap={12} always={width >= 52 + 296 * fontScale}>
        <DashboardDropdown
          testID="editor-category"
          label={copy("eventForm.category")}
          value={draft.category}
          onChange={(v) => change("category", v)}
          options={categories.map((v) => ({ value: v, label: v }))}
          placeholder={copy("eventEditor.select")}
          triggerStyle={styles.select}
          disabled={disabled}
          error={errorText("category")}
        />
        <DashboardDropdown
          testID="editor-vibe"
          label={copy("eventEditor.atmosphere")}
          value={draft.vibe}
          onChange={(v) => change("vibe", v)}
          options={eventVibes.map((v) => ({ value: v, label: v }))}
          placeholder={copy("eventEditor.select")}
          triggerStyle={styles.select}
          disabled={disabled}
          error={errorText("vibe")}
        />
      </EditorGrid>
      <Field
        testID="editor-description"
        label={copy("eventForm.description")}
        placeholder={copy("eventForm.descriptionPlaceholder")}
        value={draft.description ?? ""}
        onChange={(value) => change("description", value)}
        multiline
        disabled={disabled}
        error={errorText("description")}
        inputStyle={[styles.field, { minHeight: 120 }]}
      />
    </View>
  );
  const schedule = (
    <View style={e.section}>
      <EditorHeading
        title={copy("eventEditor.scheduleTitle")}
        hint={copy("eventEditor.scheduleHint")}
      />
      <EditorGrid>
        {date("startTime", "eventForm.startDate", "eventForm.chooseStart")}
        {date("endTime", "eventForm.endDate", "eventForm.chooseEnd")}
      </EditorGrid>
      <EditorGrid lastWidth={208}>
        <PlacesField
          value={draft.locationName}
          disabled={disabled}
          error={
            errorText("locationName") ||
            errorText("latitude") ||
            errorText("longitude")
          }
          onChange={(locationName) => {
            setDirty(true);
            setDraft((old) => ({
              ...old,
              locationName,
              googlePlaceId: "",
              latitude: NaN,
              longitude: NaN,
            }));
          }}
          onSelect={(place) => {
            setDirty(true);
            setDraft((old) => ({
              ...old,
              locationName: place.name,
              googlePlaceId: place.placeId,
              latitude: place.lat,
              longitude: place.lng,
            }));
          }}
        />
        <EditorSelect
          testID="editor-city"
          label={copy("eventForm.city")}
          value={draft.city}
          options={eventCities.map((v) => ({ value: v, label: v }))}
          placeholder={copy("eventForm.cityPlaceholder")}
          icon={MapPin}
          onChange={(value) => change("city", value)}
          disabled={disabled}
          error={errorText("city")}
        />
      </EditorGrid>
    </View>
  );
  const publication = (
    <View style={[e.divider, { gap: 20 }]}>
      {!event && (
        <View testID="editor-review" style={{ gap: 8, paddingBottom: 12 }}>
          <EditorHeading title={copy("eventEditor.review")} />
          <Text style={[e.text, { fontSize: 16, fontWeight: "500" }]}>
            {draft.title}
          </Text>
          <Text style={[e.text, { color: dColors.muted }]}>
            {[draft.locationName, draft.city].filter(Boolean).join(" · ")}
          </Text>
          {Number.isFinite(Date.parse(draft.startTime)) && (
            <Text style={[e.text, { color: dColors.muted }]}>
              {new Intl.DateTimeFormat(language === "ro" ? "ro-RO" : "en-GB", {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(draft.startTime))}
            </Text>
          )}
          <Text style={[e.text, { color: dColors.muted }]}>
            {copy("eventEditor.ticketCount", {
              count: draft.ticketTypes?.length ?? 0,
            })}{" "}
            ·{" "}
            {copy("eventEditor.artistCount", {
              count: draft.lineup?.length ?? 0,
            })}
          </Text>
        </View>
      )}
      <EditorHeading
        title={copy("eventEditor.publication")}
        hint={copy("eventEditor.publicationHint")}
      />
      <EditorGrid columns={3} gap={12}>
        {(completed ? ["completed"] : ["draft", "scheduled", "published"]).map(
          (status) => (
            <EditorChoice
              key={status}
              testID={`editor-status-${status}`}
              selected={
                draft.status === status || (completed && status === "completed")
              }
              label={copy(
                status === "completed"
                  ? "organizerEvents.completed"
                  : `eventForm.${status}`,
              )}
              disabled={disabled}
              onPress={() => change("status", status)}
            />
          ),
        )}
      </EditorGrid>
      {draft.status === "scheduled" &&
        date("publishAt", "eventForm.publishAt", "eventForm.choosePublishTime")}
    </View>
  );
  const form = (
    <View testID="event-editor">
      <View style={styles.heading}>
        {onBack && <GroupBack testID="editor-close" onPress={onBack} />}
        <View style={{ flex: 1, gap: 4 }}>
          <Text accessibilityRole="header" style={styles.title}>
            {copy(event ? "eventForm.editEvent" : "organizerEvents.newEvent")}
          </Text>
          {!event && (
            <Text
              style={styles.subtitle}
              testID="editor-progress"
              accessibilityLiveRegion="polite"
            >
              {copy("checkout.stepOf", { step: step + 1, total: 3 })}
            </Text>
          )}
        </View>
      </View>
      {readOnly && (
        <View
          style={{
            marginTop: 24,
            padding: 16,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: "#ffffff1a",
            backgroundColor: "#ffffff05",
            gap: 4,
          }}
        >
          <Text style={[e.text, { fontWeight: "500" }]}>
            {copy(
              completed
                ? "organizerEvents.completed"
                : `eventCancellation.eventStatus.${event!.status}`,
            )}
          </Text>
          <Text style={e.hint}>
            {copy(
              completed
                ? "eventForm.completedReadOnly"
                : "eventCancellation.locked",
            )}
          </Text>
        </View>
      )}
      <View
        testID="editor-navigation"
        accessibilityLabel={copy("eventEditor.navigation")}
        style={[styles.navigation, event && styles.tabs]}
      >
        {event
          ? (["details", "lineup", "tickets", "admin"] as const).map(
              (value) => (
                <Pressable
                  key={value}
                  testID={`editor-section-${value}`}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: section === value,
                    disabled: busy,
                  }}
                  disabled={busy}
                  onPress={() => {
                    setSection(value);
                    setValidationFailed(false);
                    onNavigate?.();
                  }}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    borderBottomWidth: 2,
                    borderBottomColor:
                      section === value ? colors.accent : "transparent",
                    paddingHorizontal: 4,
                    paddingBottom: 16,
                  }}
                >
                  <Text
                    style={{
                      textAlign: "center",
                      fontSize: wide ? 14 : 12,
                      fontWeight: "500",
                      color: section === value ? dColors.text : dColors.muted,
                    }}
                  >
                    {copy(`eventEditor.${value}`)}
                  </Text>
                </Pressable>
              ),
            )
          : (["details", "datePlace", "entry"] as const).map((label, i) => (
              <Pressable
                key={label}
                testID={`editor-step-${i}`}
                accessibilityRole="button"
                accessibilityState={{
                  selected: step === i,
                  disabled: i > step || busy,
                }}
                disabled={i > step || busy}
                onPress={() => go(i)}
                style={styles.step}
              >
                <Text
                  style={[
                    styles.stepLabel,
                    step === i && { color: dColors.text },
                  ]}
                >
                  {copy(`eventEditor.${label}`)}
                </Text>
                <View
                  style={[
                    styles.track,
                    i <= step && { backgroundColor: colors.accent },
                  ]}
                />
              </Pressable>
            ))}
      </View>
      {validationFailed && (
        <Text
          testID="editor-validation-error"
          accessibilityRole="alert"
          style={[e.error, { fontSize: 14, marginTop: 20 }]}
        >
          {copy("eventEditor.fixErrors")}
        </Text>
      )}
      <View style={{ paddingTop: 16 }}>
        {(event ? section === "details" : step === 0) && basics}
        {(event ? section === "details" : step === 1) && (
          <View style={event ? e.divider : undefined}>{schedule}</View>
        )}
        {(event ? section === "lineup" : step === 0) && (
          <View style={!event && { marginTop: 16 }}>
            {!event && (
              <ActionButton
                testID="editor-lineup-toggle"
                title={copy("eventEditor.addLineup")}
                tone="secondary"
                icon={
                  lineupOpen ? <ChevronDown size={18} /> : <Plus size={18} />
                }
                accessibilityState={{ expanded: lineupOpen }}
                disabled={busy}
                onPress={() => setLineupOpen(!lineupOpen)}
                style={{ minHeight: 48 }}
              />
            )}
            {(event || lineupOpen) && (
              <View style={!event ? { paddingTop: 20 } : undefined}>
                <EditorLineup
                  value={draft.lineup ?? []}
                  onChange={(artists) => change("lineup", artists)}
                  disabled={disabled}
                  showHeading={!!event}
                  errors={errors}
                  onBusy={setArtistBusy}
                />
              </View>
            )}
          </View>
        )}
        {(event ? section === "tickets" : step === 2) && (
          <EditorTickets
            draft={draft}
            change={change}
            external={external}
            onExternal={(value) => {
              setExternal(value);
              setDirty(true);
              setDraft((old) =>
                value
                  ? {
                      ...old,
                      ticketTypes: [],
                      organizerAbsorbsServiceFee: false,
                    }
                  : { ...old, externalTicketUrl: "" },
              );
            }}
            disabled={disabled}
            errors={errors}
          />
        )}
        {(event ? section === "details" : step === 2) && publication}
        {event && section === "admin" && (
          <>
            <EventManagement event={event} readOnly={readOnly} />
            {!readOnly && (
              <View
                style={{
                  marginTop: 32,
                  borderTopWidth: 1,
                  borderTopColor: "#ffffff1a",
                  paddingTop: 24,
                }}
              >
                <Pressable
                  testID="editor-delete"
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => setConfirm(true)}
                  style={[e.ghost, { alignSelf: "flex-start" }]}
                >
                  <Trash2 size={16} color="#f87171" />
                  <Text
                    style={[e.text, { color: "#f87171", fontWeight: "500" }]}
                  >
                    {copy("eventForm.deleteEvent")}
                  </Text>
                </Pressable>
              </View>
            )}
          </>
        )}
      </View>
      {inventoryError ? (
        <Text accessibilityLiveRegion="polite" style={e.error}>
          {copy(inventoryError)}
        </Text>
      ) : (
        action.feedback
      )}
      {event && (!readOnly || onUseAsTemplate) && section !== "admin" && (
        <View style={styles.editActions}>
          {!readOnly && wide && (
            <Text style={[e.small, { flex: 1 }]}>
              {copy(dirty ? "eventEditor.unsaved" : "eventEditor.editHint")}
            </Text>
          )}
          <ActionButton
            testID="editor-submit"
            disabled={busy}
            busy={action.busy}
            onPress={readOnly ? onUseAsTemplate : save}
            style={!wide || readOnly ? { flex: 1 } : undefined}
            icon={readOnly ? <Copy size={16} /> : undefined}
            title={copy(
              action.busy
                ? "eventEditor.saving"
                : readOnly
                  ? "eventForm.useAsTemplate"
                  : "eventForm.saveChanges",
            )}
          />
        </View>
      )}
      {confirm && (
        <Confirm
          title={copy("eventForm.deleteDialogTitle")}
          detail={copy("eventForm.deleteDialogHint")}
          busy={action.busy}
          onClose={() => setConfirm(false)}
          onConfirm={() =>
            void action.run(
              () => dashboardApi.deleteEvent(event!.id),
              "eventForm.eventDeleted",
              onDeleted,
            )
          }
        />
      )}
    </View>
  );
  if (event) return form;
  const pageWidth = { paddingHorizontal: wide ? 32 : 20 };
  const submitLabel =
    draft.status === "published"
      ? "eventEditor.publish"
      : draft.status === "scheduled"
        ? "eventEditor.schedule"
        : "eventEditor.saveDraft";
  return (
    <>
      <FormScrollView
        ref={wizard}
        bottomOffset={footerHeight + 16}
        testID="dashboard-content"
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: width >= 1024 ? 32 : 16,
          paddingBottom: 20,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View testID="dashboard-page" style={[styles.content, pageWidth]}>
          {form}
        </View>
      </FormScrollView>
      <KeyboardFooter>
        <View
          onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
          style={[styles.footer, { paddingBottom: Math.max(safe.bottom, 16) }]}
        >
          <View style={[styles.content, pageWidth, styles.actions]}>
            {onBack && (
              <ActionButton
                testID={step > 0 ? "editor-back" : "editor-cancel"}
                tone="ghost"
                disabled={busy}
                title={copy(step > 0 ? "common.back" : "eventEditor.cancel")}
                onPress={() => (step > 0 ? go(step - 1) : onBack())}
                style={{ flex: 1, paddingHorizontal: 4 }}
              />
            )}
            <ActionButton
              testID={step < 2 ? "editor-next" : "editor-submit"}
              busy={action.busy}
              disabled={busy || nextBlocked}
              title={copy(
                action.busy
                  ? "eventEditor.saving"
                  : step < 2
                    ? "eventEditor.continue"
                    : submitLabel,
              )}
              icon={step < 2 ? <ArrowRight size={18} /> : undefined}
              onPress={() => (step < 2 ? go(step + 1) : save())}
              style={{ flex: 2, minHeight: 48, paddingHorizontal: 8 }}
            />
          </View>
        </View>
      </KeyboardFooter>
    </>
  );
}

const styles = StyleSheet.create({
  content: { width: "100%", maxWidth: 768, alignSelf: "center" },
  heading: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: {
    color: dColors.text,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "700",
    letterSpacing: -0.6,
  },
  subtitle: { color: dColors.muted, fontSize: 14, lineHeight: 20 },
  navigation: { marginTop: 4, flexDirection: "row", gap: 12 },
  tabs: {
    marginTop: 24,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  step: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    justifyContent: "space-between",
    paddingTop: 12,
    gap: 8,
  },
  stepLabel: {
    color: dColors.muted,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
  },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.raised },
  basics: { gap: 16 },
  field: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
  },
  select: { minHeight: 48, borderRadius: 12, paddingHorizontal: 16 },
  editActions: {
    marginTop: 32,
    paddingTop: 24,
    borderTopWidth: 1,
    borderColor: colors.line,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  footer: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.line,
    paddingTop: 12,
  },
  actions: { flexDirection: "row", alignItems: "center", gap: 12 },
});
