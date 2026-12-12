import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, Modal, Platform, Pressable, ScrollView, View, type ScrollViewInstance, type ViewInstance } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight, CalendarClock, CalendarDays, Check, ChevronLeft, ChevronRight, Copy, FileText, House,
  Megaphone, Pencil, Send, SlidersHorizontal, Tickets,
} from "lucide-react-native";
import { dashboardEventCapabilities, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { inventoryErrorKey } from "@packages/app-core/events/ticketInventory";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { dashboardApi, useAction, useDashboardQuery } from "../dashboard/common";
import { AGREEMENT_VERSION, eventPath, type DashboardEvent, type EventDraft, type OrganizerProfile } from "../dashboard/data";
import { EditorLineup } from "../dashboard/EditorLineup";
import { EditorBanner } from "../dashboard/EditorBanner";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { FormScrollView, KeyboardFooter } from "../ui/KeyboardForms";
import { Text } from "../ui/Text";
import { FlowBack } from "./FlowControls";
import { Meter } from "./FlowHome";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { studioDraftPrefix } from "./editorDraftKey";
import { editionPayload, editorDraft, orderedIssues, restoreDraft, stepForError, validateEdition } from "./editorDraft";
import { displayDate, e, EditorAction, EditorCard, EditorFocus, EditorPoster, summary, useEditorText, type FocusRequest } from "./StudioEditorControls";
import { CoverButtons, DetailsStep, ReviewStep, Templates, VenueStep } from "./StudioEditorSteps";
import { FeeStep, TicketStep, TierStep } from "./StudioEditorTickets";
import { StudioEditorReview } from "./StudioEditorReview";

type Props = {
  event?: DashboardEvent;
  events?: readonly DashboardEvent[];
  template?: boolean;
  active?: boolean;
  initialStep?: "details" | "tickets" | "lineup";
  exit(): void;
  onSaved(eventId: string): void;
  dock?: React.ReactNode;
  open?(page: "event" | "promotions"): void;
};
type Panel = "template" | "lineup" | "cover" | "fees" | "menu" | "review" | number;
type Dialog = "exit" | "resume" | "saved" | "remove";

export function FlowEditor(props: Props) {
  const { user } = useAuth("account");
  const { event, exit, active = true } = props;
  const { t, copy } = useEditorText();
  const { top, pad } = useFlowLayout();
  const allowed = !!user && ["organizer", "admin"].includes(user.role) && (!event || event.organizerId === user.id);
  const detail = useQuery({
    queryKey: ["dashboard", user?.id, user?.role, "studio-editor", event?.id],
    queryFn: ({ signal }) => dashboardApi.event(event!.id, signal),
    refetchOnMount: "always", refetchOnWindowFocus: false, gcTime: 0, retry: false,
    enabled: !!event && allowed && active,
  });
  if (!allowed || (event && (!detail.data || detail.data.organizerId !== user.id ||
    detail.data.id !== event.id || detail.isError))) {
    return <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: top, paddingHorizontal: pad, gap: 24 }}>
      <FlowBack onPress={exit} />
      {allowed && detail.isPending ? <ActivityIndicator color={c.pink} /> : <>
        <Text style={e.title}>{t("blocked")}</Text>
        {allowed && detail.isError && <EditorAction id="flow-retry" icon={ArrowRight} label={copy("common.retry")}
          secondary onPress={() => void detail.refetch()} />}
      </>}
    </View>;
  }
  const identity = studioDraftPrefix(user.id) + user.role + "." +
    (props.template ? "template." : "") + (event?.id ?? "new");
  return <EditorWorkspace key={identity} {...props} event={detail.data} account={user.id} identity={identity} />;
}

function EditorWorkspace({ account, identity, event, events = [], exit, open, onSaved, template, initialStep, active = true }: Props & {
  account: string; identity: string;
}) {
  const { t, copy, language } = useEditorText();
  const { wide, desktop, width, height, pad, top, inset } = useFlowLayout();
  const now = Date.now();
  // Keep the original revision fixed while the user is editing, even after a query refresh.
  const [original] = useState(template ? undefined : event);
  const [source, setSource] = useState(template ? event?.title : undefined);
  const [draft, setDraft] = useState(() => editorDraft(event, template));
  const [external, setExternal] = useState(!!draft.externalTicketUrl);
  const [step, setStep] = useState(initialStep === "tickets" ? 2 : 0);
  const editing = !!original && original.status !== "draft";
  const locked = !!event && (template ? !dashboardEventCapabilities(event, now).canUseTemplate :
    !dashboardEventCapabilities(event, now).editable);
  const [panel, setPanel] = useState<Panel | undefined>(initialStep === "lineup" ? "lineup" :
    template && !event ? "template" : editing && !initialStep ? "menu" : undefined);
  const [selected, select] = useState<string>();
  const [dialog, show] = useState<Dialog>();
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState("");
  const [validated, setValidated] = useState(false);
  const [saved, setSaved] = useState<ReturnType<typeof restoreDraft>>();
  const [pendingTier, setPendingTier] = useState<number>();
  const [footer, setFooter] = useState(70);
  const action = useAction();
  const profile = useDashboardQuery<OrganizerProfile>("/dashboard/organizer/profile/" + encodeURIComponent(account), active && !locked);
  const scroll = useRef<ScrollViewInstance>(null);
  const content = useRef<ViewInstance>(null);
  const artist = useRef<ViewInstance>(null);
  const [focus, requestFocus] = useState<FocusRequest>();
  const completed = useRef(false);
  const candidates = events.filter(row => row.organizerId === account && dashboardEventCapabilities(row, now).canUseTemplate);
  const choice = candidates.length === 1 ? candidates[0] : candidates.find(row => row.id === selected);
  const busy = action.busy || loading || uploading;
  const currentPanel = locked ? "menu" : panel;
  const menu = currentPanel === "menu" || currentPanel === "review";
  const issues = React.useMemo(() => validated || (wide && !editing && step > 0) ?
    validateEdition(draft, external, original).errors : {}, [validated, wide, editing, step, draft, external, original]);
  const errors = validated ? issues : {};
  const error = (key: string) => errors[key] ? copy(errors[key]!) : undefined;
  const clear = () => { setFailed(""); requestFocus(undefined); action.clear(); };
  const update = (patch: Partial<EventDraft>) => {
    if (locked || action.busy) return;
    clear();
    setDirty(true);
    setDraft(old => ({ ...old, ...patch }));
  };
  const go = (next: number, panel?: Panel) => {
    if (busy) return;
    Keyboard.dismiss();
    clear();
    setValidated(false);
    setPanel(panel);
    setStep(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const close = () => dirty ? show("exit") : exit();
  const back = () => {
    if (busy) return;
    if (dialog) return show(undefined);
    if (locked) return exit();
    if (panel === "template" && template && !event && !source) return close();
    if (panel === "menu") return close();
    if (panel === "review") return go(0, "menu");
    if (panel !== undefined) return go(step);
    if (editing) return go(0, "menu");
    if (step > 0) return go(step - 1);
    close();
  };
  const boundary = useStudioBack(active, back);
  useEffect(() => {
    if (!focus?.field.startsWith("lineup.")) return;
    const frame = requestAnimationFrame(() => { if (artist.current) focus.reveal(artist.current); });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  useEffect(() => {
    let alive = true;
    void AsyncStorage.getItem(identity).then(raw => {
      if (!alive || locked) return;
      const stored = restoreDraft(raw, original);
      if (stored) { setSaved(stored); show("resume"); }
    }).catch(() => undefined).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [identity, original, locked]);
  useEffect(() => {
    if (Platform.OS !== "web" || !active || !dirty) return;
    const prevent = (event: BeforeUnloadEvent) => { if (!completed.current) event.preventDefault(); };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty, active]);
  const applyTemplate = async () => {
    if (!choice) return;
    await action.run(async () => {
      const detail = await dashboardApi.event(choice.id);
      if (detail.id !== choice.id || detail.organizerId !== account ||
        !dashboardEventCapabilities(detail, Date.now()).canUseTemplate) throw new Error("Unavailable edition");
      return detail;
    }, undefined, detail => {
      setDraft(editorDraft(detail, true));
      setValidated(false);
      setDirty(true);
      setExternal(false);
      setSource(detail.title);
      go(0);
    });
  };
  const local = () => {
    if (busy || locked) return;
    show(undefined);
    void action.run(async () => {
      const data = JSON.stringify({ draft, external, updatedAt: original?.updatedAt });
      await AsyncStorage.setItem(identity, data);
    }, undefined, () => { setDirty(false); show("saved"); });
  };
  const report = (key: string, issues: Record<string, string>) => {
    const ticket = key.match(/^ticketTypes\.(\d+)/);
    go(stepForError(key), ticket ? Number(ticket[1]) : key.startsWith("lineup") ? "lineup" :
      key === "vatPercentage" ? "fees" : key === "bannerUrl" ? "cover" : undefined);
    requestFocus({
      field: ticket ? key.split(".")[2]! : key === "latitude" || key === "longitude" ? "locationName" : key,
      reveal(view) {
        const parent = content.current;
        if (!parent) return;
        view.measureLayout(parent, (_x, y) => {
          if (content.current === parent) scroll.current?.scrollTo({ y: Math.max(0, y - 4), animated: false });
        });
      },
    });
    setValidated(true);
    setFailed(copy(issues[key]!));
  };
  const save = (asDraft = false) => {
    if (busy || locked || completed.current || (editing && asDraft)) return;
    const status = asDraft ? "draft" : editing ? original.status : draft.status === "scheduled" ? "scheduled" : "published";
    const outgoing = { ...draft, status };
    const issues = validateEdition(outgoing, external, original).errors;
    const first = orderedIssues(issues)[0];
    const legal = profile.data;
    const paid = !external && draft.ticketTypes?.some(type => type.priceRon > 0);
    const requirement = !legal ? t("reconnect") : !legal.isVerified || legal.verificationStatus !== "approved" ? t("approved") :
      paid && (!legal.stripeChargesEnabled || !legal.stripePayoutsEnabled) ? copy("ticketForm.configureStripePaid") : "";
    if (asDraft && (first || requirement)) return local();
    if (first) return report(first, issues);
    if (requirement) return setFailed(requirement);
    clear();
    void action.run(async () => {
      try {
        const saved = await accountApi<DashboardEvent>(original ? eventPath(original.id) : "/dashboard/events", {
          method: "POST", body: editionPayload(outgoing, external, original),
        });
        if (!saved.id || (original && original.id !== saved.id)) throw new Error("Unexpected saved event");
        completed.current = true;
        await AsyncStorage.removeItem(identity).catch(() => undefined);
        return saved.id;
      } catch (reason) {
        const code = (reason as { code?: string })?.code;
        const inventory = inventoryErrorKey(code);
        if (inventory) setFailed(copy(inventory));
        else setFailed(t(code === "EVENT_CONFIGURATION_CHANGED" ? "changed" : "error"));
        throw reason;
      }
    }, undefined, id => { setDirty(false); onSaved(id); });
  };
  const advance = () => {
    if (locked) return event?.status === "cancel_pending" && open ? open("event") : exit();
    if (panel === "template") return void applyTemplate();
    if (panel === "menu") return dirty ? go(3, "review") : exit();
    if (panel === "review") return save();
    if (!editing && step === 3 && panel === undefined) return save();
    const issues = validateEdition(draft, external, original).errors;
    const first = orderedIssues(issues).find(key => typeof panel === "number" ? key.startsWith("ticketTypes." + panel + ".") :
      panel === "fees" ? key === "vatPercentage" : panel === "lineup" ? key.startsWith("lineup") :
      panel === "cover" ? key === "bannerUrl" : stepForError(key) === step);
    if (first) return report(first, issues);
    if (panel !== undefined) return go(step);
    if (editing) return dirty ? go(3, "review") : go(0, "menu");
    go(step + 1);
  };
  const remove = () => {
    if (typeof panel !== "number") return;
    const id = draft.ticketTypes?.[panel]?.id;
    update({ ticketTypes: draft.ticketTypes?.filter((_, i) => i !== panel),
      removedTicketTypeIds: id ? [...(draft.removedTicketTypeIds ?? []), id] : draft.removedTicketTypeIds });
    show(undefined);
    go(2);
  };
  const steps = ["details", "date", "tickets", "review"] as const;
  const stepTitles = steps.map(key => t(key));
  const scheduled = draft.status === "scheduled";
  const heading = locked ? t("blocked") : panel === "menu" ? t("edit") : panel === "review" ? t("check") :
    panel === "template" ? t("useTemplate") : panel === "lineup" ? t("lineup") : panel === "fees" ? t("fees") :
    panel === "cover" ? t("editCover") : typeof panel === "number" ? t(panel === pendingTier ? "tier" : "editTier") :
    source && step === 0 ? t("asTemplate") : scheduled && step === 3 ? t("schedule") : stepTitles[step];
  const missingDates = typeof panel === "number" && (!draft.ticketTypes?.[panel]?.startSales || !draft.ticketTypes[panel]?.endSales);
  const next = locked ? (event?.status === "cancel_pending" && open ? t("request") : t("back")) :
    panel === "menu" ? t(dirty ? "check" : "back") : panel === "review" ? t("save") :
    panel === "template" ? t("use", { name: choice?.title ?? "" }) : missingDates ? t("dates") : panel !== undefined ? copy("common.confirm") :
    editing ? t("check") : step === 3 ? t(scheduled ? "schedule" : "publish") : step === 2 ? t("reviewEvent") : stepTitles[step + 1]!;
  const date = displayDate(draft.startTime, language);
  const caption = summary(date, draft.startTime.slice(11), draft.locationName);
  const shared = { draft, update, error };
  const add = () => {
    const current = draft.ticketTypes ?? [];
    update({ ticketTypes: [...current, { name: "", capacity: 50, priceRon: 0, description: "", startSales: "", endSales: "" }] });
    setPendingTier(current.length);
    go(2, current.length);
  };
  const body = menu && event ? <StudioEditorReview event={event} draft={draft} locked={locked} review={panel === "review"} go={go} /> :
    panel === "template" ? <Templates events={candidates} selected={choice?.id} change={select} /> :
    panel === "cover" ? <EditorBanner value={draft.bannerUrl} onChange={bannerUrl => update({ bannerUrl })}
      disabled={busy} onBusy={setUploading} error={error("bannerUrl")} /> :
    panel === "lineup" ? <EditorLineup value={draft.lineup ?? []} onChange={lineup => update({ lineup })}
      target={focus?.field.startsWith("lineup.") ? { index: Number(focus.field.split(".")[1]), ref: artist } : undefined}
      disabled={busy} onBusy={setUploading} errors={errors} /> :
    panel === "fees" ? <FeeStep {...shared} /> :
    typeof panel === "number" ? <TierStep {...shared} index={panel} remove={() => show("remove")} /> :
    step === 0 ? <DetailsStep {...shared} source={source} template={original || source ? undefined : () => go(0, "template")}
      edit={() => go(0, "cover")} lineup={() => go(0, "lineup")} /> :
    step === 1 ? <VenueStep {...shared} /> :
    step === 2 ? <TicketStep {...shared} external={external} edit={i => go(2, i)} add={add} fees={() => go(2, "fees")}
      setExternal={value => { setExternal(value); setDirty(true); clear(); }} /> :
    <ReviewStep {...shared} external={external} navigate={go} />;
  const info = [summary(draft.title, draft.category, draft.vibe), summary(date, draft.locationName) || t("fresh"),
    external ? t("external") : summary(t("types", { count: draft.ticketTypes?.length ?? 0 }),
      t("count", { count: draft.ticketTypes?.reduce((sum, item) => sum + (item.capacity || 0), 0) ?? 0 })), t("chooseWhen")];
  const metrics = original && studioEventMetrics(original);
  const sidebar = wide && <ScrollView showsVerticalScrollIndicator={false} style={{ width: (width - 3 * pad) * (editing ? .465 : .44), flexGrow: 0 }}
    contentContainerStyle={{ gap: 18 }}>
    <EditorPoster title={draft.title || t("newEvent")} uri={draft.bannerUrl} size={desktop ? 69 : 58}
      caption={step === 0 ? summary(draft.category, draft.vibe) : caption} height={desktop ? 394 : 318}>
      <FlowBack onPress={boundary.back} />
      <Text style={e.strong}>{t(source ? "fromPast" : editing ? "edit" : "newEvent")}</Text>
      {!menu && <CoverButtons edit={() => go(step, "cover")} />}
    </EditorPoster>
    {editing && metrics ? <View style={[e.box, { padding: 14, gap: 9 }]}>
      <View style={[e.line, { justifyContent: "space-between", paddingVertical: 12 }]}>
        {[["sold", (metrics.sold ?? "—") + " / " + (metrics.capacity ?? "—")],
          ["revenue", metrics.revenue == null ? "—" : metrics.revenue.toLocaleString(language) + " RON"], ["admitted", metrics.scanned ?? "—"]].map(([key, value]) =>
          <View key={key} style={{ gap: 8, flexShrink: 1 }}><Text style={e.label}>{copy("studioFlow." + key)}</Text><Text style={e.section}>{value}</Text></View>)}
      </View>
      <Meter value={metrics.sold} max={metrics.capacity} />
      <EditorCard flat label={copy("studioFlow.edition.overview")} icon={House} onPress={close} />
      {open && !dirty && <EditorCard flat label={copy("eventEditor.admin")} icon={SlidersHorizontal} onPress={() => open("event")} />}
      <EditorCard flat label={t("edit")} icon={Pencil} style={{ backgroundColor: "#3A1522", borderRadius: 16 }} onPress={() => go(0, "menu")} />
      {open && !dirty && !locked && <EditorCard flat label={copy("studioFlow.edition.promote")} icon={Megaphone} onPress={() => open("promotions")} />}
    </View> : <View style={{ gap: 5 }}>
      {stepTitles.map((label, index) => {
        const chosen = index === step;
        const complete = index < step && !Object.keys(issues).some(key => stepForError(key) === index);
        const Icon = complete ? Check : [Pencil, CalendarDays, Tickets, Send][index]!;
        return <Pressable key={label} testID={"flow-step-" + index} accessibilityRole="button"
          accessibilityState={{ selected: chosen }} onPress={() => go(index)}
          style={[e.line, { minHeight: desktop ? 116 : 107, borderRadius: 20, borderWidth: 1, borderColor: chosen ? "#782237" : "transparent",
            paddingHorizontal: 18, gap: 15, backgroundColor: chosen ? "#2B131E" : "transparent" }]}>
          <View style={{ backgroundColor: chosen ? c.pink : complete ? "#103930" : "#1C1C21",
            borderRadius: 15, padding: 13 }}><Icon size={20} color={chosen ? c.ink : complete ? c.green : c.muted} /></View>
          <View style={{ flex: 1, gap: 6 }}><Text style={e.section}>{label}</Text><Text style={e.label}>{info[index]}</Text></View>
          {!chosen && <ChevronRight color={c.muted} size={18} />}
        </Pressable>;
      })}
    </View>}
  </ScrollView>;
  return <StudioBackBoundary {...boundary} enabled={active}>
    <View testID="flow-editor" style={{ flex: 1, flexDirection: "row", backgroundColor: c.bg, gap: pad, paddingHorizontal: pad,
      paddingTop: wide ? pad : top + 6, paddingBottom: wide ? pad : inset + (height > 700 ? 10 : 0) }}>
      {sidebar}
      <View style={[{ flex: 1, minWidth: 0 }, wide && [e.box, { padding: pad, borderRadius: 29, backgroundColor: "#111115" }]]}>
        <View style={[e.line, { gap: 12, minHeight: wide ? desktop ? 81 : 69 : 44, alignItems: "flex-start" }, wide && { borderBottomWidth: 1, borderColor: c.line }]}>
          {!wide && <FlowBack onPress={boundary.back} />}
          <View style={{ flex: 1, gap: 3 }}>
            <Text accessibilityRole="header" style={[e.title, wide && { fontSize: desktop ? 30 : 27, lineHeight: 34 }]}>{heading}</Text>
            <Text style={e.label}>{editing ? original.title : copy("checkout.stepOf", { step: step + 1, total: 4 })}</Text>
          </View>
          {!editing && !locked && <Pressable testID="flow-save-draft" accessibilityRole="button" disabled={busy}
            style={{ minHeight: 44, maxWidth: "35%", justifyContent: "center" }} onPress={() => save(true)}>
            <Text style={e.link}>{t("saveDraft")}</Text>
          </Pressable>}
        </View>
        {!wide && !editing && <View style={[e.line, { gap: 6, marginTop: 16 }]}>
          {steps.map((key, index) => <View key={key} style={{ flex: 1, height: 4, borderRadius: 4, backgroundColor: index <= step ? c.pink : "#292930" }} />)}
        </View>}
        <FormScrollView ref={scroll} style={{ flex: 1 }} showsVerticalScrollIndicator={false} bottomOffset={footer + 10}
          contentContainerStyle={{ paddingTop: wide ? 16 : 23, paddingBottom: 16 }}>
          {loading ? <ActivityIndicator color={c.pink} /> : <View ref={content} collapsable={false} pointerEvents={action.busy || locked && !menu ? "none" : "auto"}>
            <EditorFocus.Provider value={focus}>{body}</EditorFocus.Provider>
            {step === 3 && !editing && !!profile.data && profile.data.organizerAgreementVersion !== AGREEMENT_VERSION &&
              <Text style={[e.label, { marginTop: 12 }]}>{t("agreement")}</Text>}
          </View>}
        </FormScrollView>
        <KeyboardFooter>
          <View onLayout={event => setFooter(event.nativeEvent.layout.height)} style={{ gap: 8, backgroundColor: wide ? "#111115" : c.bg }}>
            {failed ? <Text style={e.error} accessibilityLiveRegion="polite">{failed}</Text> : action.feedback}
            <EditorAction id="flow-advance" label={next} icon={locked ? FileText : panel === "menu" && !dirty ? ChevronLeft :
              panel === "template" ? Copy : missingDates ? CalendarDays : panel !== undefined ? Check : step === 3 ? scheduled ? CalendarClock : Send : ArrowRight}
              onPress={advance} secondary={locked || (panel === "menu" && !dirty)} disabled={busy || (panel === "template" && !choice)} />
          </View>
        </KeyboardFooter>
      </View>
      <Modal visible={!!dialog} transparent animationType="none" onRequestClose={() => show(undefined)}>
        <View style={{ flex: 1, backgroundColor: "#000000B8", justifyContent: "center", alignItems: "center", padding: 20 }}>
          <View accessibilityViewIsModal style={[e.box, { width: "100%", maxWidth: 430, padding: 20, gap: 14 }]}>
            <Text style={e.section}>{dialog === "remove" ? copy("ticketForm.deleteType") : t(dialog === "resume" ? "resume" : dialog === "saved" ? "savedHere" : "unsaved")}</Text>
            {dialog === "exit" && <EditorAction id="flow-save-local" label={t("local")} icon={Check} onPress={local} />}
            {dialog === "resume" && saved && <EditorAction id="flow-resume" label={t("keep")} icon={Check} onPress={() => {
              setDraft(saved.draft); setExternal(saved.external); show(undefined); setDirty(true); go(0);
            }} />}
            {dialog === "remove" ? <EditorAction id="flow-remove-confirm" label={copy("ticketForm.deleteType")} icon={Check} onPress={remove} /> :
              <EditorAction id="flow-discard" label={t(dialog === "saved" ? "leave" : "discard")} icon={ChevronLeft} secondary
                onPress={() => {
                  if (dialog !== "saved") void AsyncStorage.removeItem(identity).catch(() => undefined);
                  if (dialog !== "resume") exit();
                  show(undefined);
                }} />}
            {dialog !== "resume" && <EditorAction id="flow-continue" label={t("keep")} icon={Pencil} secondary onPress={() => show(undefined)} />}
          </View>
        </View>
      </Modal>
    </View>
  </StudioBackBoundary>;
}
