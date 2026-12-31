import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance, type ViewInstance } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";
import { withStudioVenue, type Venue } from "@packages/app-core/venues/domain";
import { changedLocationError } from "@packages/app-core/venues/association";
import { useStudioClubs } from "./useStudioClubs";
import {
  ArrowRight, CalendarClock, CalendarDays, Check, ChevronLeft, ChevronRight, FileText,
  Pencil, Send, Tickets,
} from "lucide-react-native";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import { sameEditorValues } from "@packages/app-core/events/editorSections";
import { inventoryErrorKey } from "@packages/app-core/events/ticketInventory";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { dashboardApi, useAction, useDashboardQuery } from "../dashboard/common";
import { AGREEMENT_VERSION, eventPath, type DashboardEvent, type EventDraft, type OrganizerProfile } from "../dashboard/data";
import { StudioLineup } from "./StudioLineup";
import { EditorBanner } from "../dashboard/EditorBanner";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { FormScrollView, KeyboardFooter } from "../ui/KeyboardForms";
import { AppModal } from "../ui/AppModal";
import { Text } from "../ui/Text";
import { FlowBack } from "./FlowControls";
import { StudioEditorWorkspace } from "./StudioEditorWorkspace";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { studioDraftPrefix } from "./editorDraftKey";
import { redactOfferCode } from "@packages/app-core/events/ticketOffers";
import { editionPayload, editorDraft, editorKeyboard, orderedIssues, restoreDraft, stepForError, templateSources, validateEdition } from "./editorDraft";
import { displayDate, e, EditorAction, EditorFocus, EditorPoster, summary, useEditorText, type FocusRequest } from "./StudioEditorControls";
import { DetailsStep, PublishTime, ReviewStep, VenueStep } from "./StudioEditorSteps";
import { StudioCreate } from "./StudioCreate";
import { FeeStep, TicketStep, TierStep } from "./StudioEditorTickets";
import { StudioEditorReview } from "./StudioEditorReview";
import { StudioPages, type PageActions } from "./StudioPages";

type Props = {
  event?: DashboardEvent;
  events?: readonly DashboardEvent[];
  template?: boolean;
  active?: boolean;
  initialStep?: "details" | "date" | "tickets" | "lineup";
  fromPreparation?: boolean;
  exit(): void;
  previous?(): void;
  onSaved(eventId: string): void;
  dock?: React.ReactNode;
  open?(page: "event" | "promotions"): void;
};
type Panel = "lineup" | "fees" | number;
type Dialog = "exit" | "resume" | "saved" | "remove";

export function FlowEditor(props: Props) {
  const { user } = useAuth("account");
  const { event, exit, active = true } = props;
  const { t, copy } = useEditorText();
  const { top, pad } = useFlowLayout();
  const allowed = !!user && ["organizer", "admin"].includes(user.role) && (!event || event.organizerId === user.id);
  const creating = !props.events && (!event || !!props.template);
  const clubs = useStudioClubs(user?.id, allowed && creating && active, true);
  const detail = useQuery({
    queryKey: ["dashboard", user?.id, user?.role, "studio-editor", event?.id],
    queryFn: ({ signal }) => dashboardApi.event(event!.id, signal),
    refetchOnMount: "always", refetchOnWindowFocus: false, gcTime: 0, retry: false,
    enabled: !!event && allowed && active,
  });
  if (!allowed || (event && (!detail.data || detail.data.organizerId !== user.id ||
    detail.data.id !== event.id || detail.isError || (props.template && !templateSources([detail.data], user.id, Date.now()).length)))) {
    return <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: top, paddingHorizontal: pad, gap: 24 }}>
      <FlowBack onPress={props.previous ?? exit} />
      {allowed && detail.isPending ? <ActivityIndicator color={c.pink} /> : <>
        <Text style={e.title}>{t("blocked")}</Text>
        {allowed && detail.isError && <EditorAction id="flow-retry" icon={ArrowRight} label={copy("common.retry")}
          secondary onPress={() => void detail.refetch()} />}
      </>}
    </View>;
  }
  if (!event && props.events) return <StudioCreate key={user.id} candidates={templateSources(props.events, user.id, Date.now())}
    active={active} template={props.template} exit={exit} form={(focused, source, previous) =>
      <FlowEditor {...props} events={undefined} event={source} template={!!source} previous={previous} active={focused} />} />;
  if (creating && clubs.isPending) return <View style={{ flex: 1, paddingTop: top, paddingHorizontal: pad }}>
    <FlowBack onPress={props.previous ?? exit} />
    <ActivityIndicator color={c.pink} />
  </View>;
  const identity = studioDraftPrefix(user.id) + user.role + "." +
    (props.template ? "template." : "") + (event?.id ?? "new");
  return <EditorWorkspace key={identity} {...props} event={detail.data} account={user.id} identity={identity}
    venues={creating ? clubs.data?.venues ?? [] : []} preferred={clubs.data?.preferred} />;
}

type WorkspaceProps = Props & { account: string; identity: string; venues: Venue[]; preferred?: string | null };
type EditPage = { step: number; panel?: Panel };

// The steps and their child routes edit one draft. Popping a route only discards
// its presentation state (keyboard, scroll refs, validation focus).
function useEditorSession({ identity, event, template, account, venues: available, preferred, active = true }: WorkspaceProps) {
  // Keep the original revision fixed while the user is editing, even after a query refresh.
  const [original] = useState(template ? undefined : event);
  const source = template ? event?.title : undefined;
  const [venues] = useState(available);
  const [initial] = useState(() => withStudioVenue(editorDraft(event, template), venues, preferred, !!event || !!template));
  const [draft, setDraft] = useState(initial);
  const [external, setExternal] = useState(!!draft.externalTicketUrl);
  const now = Date.now();
  const locked = !!event && (template ? !dashboardEventCapabilities(event, now).canUseTemplate :
    !dashboardEventCapabilities(event, now).editable);
  const [dialog, show] = useState<Dialog>();
  const dirty = external !== !!initial.externalTicketUrl || !sameEditorValues(initial, draft);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const picking = useRef(false);
  const [saved, setSaved] = useState<ReturnType<typeof restoreDraft>>();
  const [pendingTier, setPendingTier] = useState<number>();
  const action = useAction();
  const profile = useDashboardQuery<OrganizerProfile>("/dashboard/organizer/profile/" + encodeURIComponent(account), active && !locked);
  const completed = useRef(false);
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
  return { original, initial, source, venues, draft, setDraft, external, setExternal, locked, dirty,
    dialog, show, loading, uploading, setUploading, picking, saved, pendingTier, setPendingTier, action, profile, completed };
}

function EditorWorkspace(props: WorkspaceProps) {
  const session = useEditorSession(props);
  const { initialStep } = props;
  if (!session.original || session.original.status === "draft" || session.locked)
    return <EditorPage {...props} session={session} />;
  const initial = { step: initialStep === "tickets" ? 2 : initialStep === "date" ? 1 : 0 };
  const child: EditPage | undefined = initialStep === "lineup" ? { step: 0, panel: "lineup" } : undefined;
  return <StudioPages<EditPage> initial={initial} child={child} exit={props.exit}>
    {pages => <EditorPage {...props} session={session} pages={pages} active={props.active !== false && pages.focused} />}
  </StudioPages>;
}

function EditorPage({ identity, event, exit, previous, open, onSaved, initialStep, fromPreparation, active = true,
  session, pages }: WorkspaceProps & { session: ReturnType<typeof useEditorSession>; pages?: PageActions<EditPage> }) {
  const { t, copy, language } = useEditorText();
  const { wide, desktop, width, height, pad, top, inset } = useFlowLayout();
  const { original, initial, source, draft, setDraft, external, setExternal, locked, dirty,
    dialog, show, loading, uploading, setUploading, picking, saved, pendingTier, setPendingTier, action, profile, completed } = session;
  const editing = !!original && original.status !== "draft";
  const [creation, setCreation] = useState<EditPage>(() => ({
    step: initialStep === "tickets" ? 2 : initialStep === "date" ? 1 : 0,
    panel: initialStep === "lineup" ? "lineup" : undefined,
  }));
  const { step, panel } = pages?.current ?? creation;
  const compact = locked && wide && width < 1024;
  const [failed, setFailed] = useState("");
  const [validated, setValidated] = useState(false);
  const [footer, setFooter] = useState(70);
  const scroll = useRef<ScrollViewInstance>(null);
  const sidebarScroll = useRef<ScrollViewInstance>(null);
  const offsets = useRef(new Map<string, number>());
  const scrollY = useRef(0);
  const content = useRef<ViewInstance>(null);
  const formHeight = useRef(0);
  const artist = useRef<ViewInstance>(null);
  const [focus, requestFocus] = useState<FocusRequest>();
  const busy = action.busy || loading || uploading;
  const reviewing = editing && step === 3;
  const canReview = dirty || original?.status === "scheduled";
  const issues = React.useMemo(() => validated || (wide && !editing && step > 0) ?
    validateEdition(draft, external, original).errors : {}, [validated, wide, editing, step, draft, external, original]);
  const errors = validated ? issues : {};
  const error = (key: string) => errors[key] ? copy(errors[key]!) : undefined;
  const clear = () => { setFailed(""); requestFocus(undefined); action.clear(); };
  const update = (patch: Partial<EventDraft>) => {
    if (locked || action.busy) return;
    clear();
    setDraft(old => ({ ...old, ...patch }));
  };
  const go = (next: number, nextPanel?: Panel, forValidation = false) => {
    if (busy) return;
    if (step !== next || panel !== nextPanel || !forValidation) Keyboard.dismiss();
    clear();
    setValidated(false);
    if (typeof nextPanel !== "number") setPendingTier(undefined);
    const destination = { step: next, panel: nextPanel };
    if (pages && forValidation) {
      // The error and focus request belong to this mounted form.
      pages.replace(destination);
    } else if (pages) {
      if (pages.parent && pages.parent.step === next && pages.parent.panel === nextPanel) return pages.back();
      if (panel === undefined && nextPanel !== undefined && !(wide && nextPanel === "lineup"))
        return pages.push(destination);
      pages.replace(destination, pages.parent && nextPanel === undefined ? "root" : "current");
      scroll.current?.scrollTo({ y: 0, animated: false });
    } else if (step !== next || panel !== nextPanel) {
      setCreation(destination);
      const y = forValidation ? 0 : offsets.current.get(next + "/" + nextPanel) ?? 0;
      scrollY.current = y;
      requestAnimationFrame(() => scroll.current?.scrollTo({ y, animated: false }));
    }
  };
  const close = () => {
    if (dirty) return show("exit");
    if (pages && !pages.parent) return pages.back();
    (previous ?? exit)();
  };
  // The checklist can enter Tickets directly, without visiting Date & venue.
  const hasPreviousStep = step > 0 && !(fromPreparation && editing && initialStep === "tickets" && step === 2);
  const back = () => {
    if (busy) return;
    if (dialog) return show(undefined);
    if (locked) return exit();
    if (pages?.parent) return pages.back();
    if (panel !== undefined) return go(step);
    if (hasPreviousStep) return go(step - 1);
    close();
  };
  // The arrow walks the form. A native swipe can leave a clean edit in one pop.
  const guard = busy || !!dialog || (!locked && !pages?.parent &&
    (dirty || panel !== undefined || (!editing && hasPreviousStep)));
  const boundary = useStudioBack(active, back, guard);
  useEffect(() => {
    if (!focus?.field.startsWith("lineup.")) return;
    const frame = requestAnimationFrame(() => { if (artist.current) focus.reveal(artist.current); });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  const local = () => {
    if (busy || locked) return;
    show(undefined);
    void action.run(async () => {
      const data = JSON.stringify({ draft, external, updatedAt: original?.updatedAt },redactOfferCode);
      await AsyncStorage.setItem(identity, data);
    }, undefined, () => show("saved"));
  };
  const report = (key: string, issues: Record<string, string>) => {
    const ticket = key.match(/^ticketTypes\.(\d+)/);
    go(stepForError(key), ticket ? Number(ticket[1]) : key.startsWith("lineup") ? "lineup" :
      key === "vatPercentage" ? "fees" : undefined, true);
    if (key === "bannerUrl") {
      Keyboard.dismiss();
      (compact ? scroll : sidebarScroll).current?.scrollTo({ y: 0, animated: false });
    }
    requestFocus({
      field: ticket ? key.split(".")[2]! : ["latitude", "longitude", "city"].includes(key) ? "locationName" : key,
      reveal(view) {
        const parent = content.current;
        if (!parent) return;
        view.measureLayout(parent, (_x, y, _w, h) => {
          if (content.current !== parent) return;
          // The viewport already excludes the header and measured action bar.
          const current = scrollY.current;
          const top = y + contentPadding;
          const end = top + h + 14 - formHeight.current;
          const target = Math.max(0, Math.min(top - 4, Math.max(current, end)));
          if (target !== current) scroll.current?.scrollTo({ y: target, animated: false });
        });
      },
    });
    setValidated(true);
    if (!ticket || !/\.(startSales|endSales)$/.test(key)) setFailed(copy(issues[key]!));
  };
  const save = (asDraft = false) => {
    if (busy || locked || completed.current || (editing && (asDraft || !reviewing || !dirty))) return;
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
        const location = changedLocationError(reason, language === "ro");
        if (location) { go(1); setFailed(location); }
        else if (inventory) setFailed(copy(inventory));
        else setFailed(t(code === "EVENT_CONFIGURATION_CHANGED" ? "changed" : "error"));
        throw reason;
      }
    }, undefined, onSaved);
  };
  const advance = () => {
    if (locked) return event?.status === "cancel_pending" && open ? open("event") : exit();
    if (step === 3 && panel === undefined) return save();
    const issues = validateEdition(draft, external, original).errors;
    const first = orderedIssues(issues).find(key => typeof panel === "number" ? key.startsWith("ticketTypes." + panel + ".") :
      panel === "fees" ? key === "vatPercentage" : panel === "lineup" ? key.startsWith("lineup") :
      stepForError(key) === step);
    if (first) return report(first, issues);
    if (panel !== undefined) return go(step);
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
  const stepTitles = steps.map(key => t(editing && key === "review" ? "check" : key));
  const scheduled = draft.status === "scheduled";
  const heading = locked ? t("blocked") : reviewing ? t("check") :
    panel === "lineup" ? t("lineup") : panel === "fees" ? t("fees") :
    typeof panel === "number" ? t(panel === pendingTier ? "tier" : "editTier") :
    source && step === 0 ? t("asTemplate") : scheduled && step === 3 ? t("schedule") : stepTitles[step];
  const missingDates = typeof panel === "number" && (!draft.ticketTypes?.[panel]?.startSales || !draft.ticketTypes[panel]?.endSales);
  const hasFooter = !locked || event?.status === "cancel_pending" && !!open;
  const next = locked ? t("request") :
    reviewing ? t("save") :
    !wide && panel==="lineup" ? (language==="ro"?"Confirmă programul":"Confirm lineup") :
    missingDates ? t("dates") : panel !== undefined ? copy("common.confirm") :
    editing && step === 2 ? t("check") : step === 3 ? t(scheduled ? "schedule" : "publish") : step === 2 ? t("reviewEvent") : stepTitles[step + 1]!;
  const date = displayDate(draft.startTime, language);
  const caption = summary(date, draft.startTime.slice(11), draft.locationName);
  const shared = { draft, update, error };
  const add = () => {
    const current = draft.ticketTypes ?? [];
    update({ ticketTypes: [...current, { name: "", capacity: 50, priceRon: 0, description: "", startSales: "", endSales: "" }] });
    setPendingTier(current.length);
    go(2, current.length);
  };
  const photo = (preview = false) => !locked && <EditorBanner picking={picking} preview={preview}
    value={draft.bannerUrl} onChange={bannerUrl => update({ bannerUrl })}
    disabled={busy || !active} onBusy={setUploading} error={preview ? undefined : error("bannerUrl")} />;
  const ticketSummary = external ? t("external") : summary(t("types", { count: draft.ticketTypes?.length ?? 0 }),
    t("count", { count: draft.ticketTypes?.reduce((sum, item) => sum + (item.capacity || 0), 0) ?? 0 }));
  const info = [summary(draft.title, draft.category, draft.vibe), summary(date, editing ? draft.startTime.slice(11, 16) : undefined, draft.locationName) || t("fresh"),
    ticketSummary,
    editing ? t("changes") : scheduled && draft.publishAt ? summary(displayDate(draft.publishAt, language), draft.publishAt.slice(11)) : t("chooseWhen")];
  const body = (locked || reviewing) && event ? <StudioEditorReview event={event} initial={initial} draft={draft} locked={locked} review={reviewing} go={go}
    busy={busy} ticketSummary={ticketSummary} cover={!wide && photo()} /> :
    panel === "lineup" ? <StudioLineup starts={draft.startTime} value={draft.lineup ?? []} onChange={lineup => update({ lineup })}
      target={focus?.field.startsWith("lineup.") ? { index: Number(focus.field.split(".")[1]), ref: artist } : undefined}
      disabled={busy} onBusy={setUploading} errors={errors} /> :
    panel === "fees" ? <FeeStep {...shared} /> :
    typeof panel === "number" ? <TierStep {...shared} index={panel} remove={panel === pendingTier ? undefined : () => show("remove")} /> :
    step === 0 ? <DetailsStep {...shared} source={source} cover={photo()} lineup={() => go(0, "lineup")} /> :
    step === 1 ? <VenueStep {...shared} venues={session.venues} /> :
    step === 2 ? <TicketStep {...shared} legacy={!!original && !original.accessStartsAt} external={external} edit={i => go(2, i)} add={add} fees={() => go(2, "fees")}
      setExternal={value => { setExternal(value); clear(); }} /> :
    <ReviewStep {...shared} external={external} navigate={go} cover={photo()} />;
  const workspace = wide && locked && original ? <StudioEditorWorkspace compact={compact} event={original}
    caption={summary(draft.locationName, date, draft.startTime.slice(11))} back={boundary.back} disabled={busy} /> : null;
  const sidebar = wide && !compact && <ScrollView ref={sidebarScroll} showsVerticalScrollIndicator={false} style={editing ? { flex: .86, minWidth: 0 } : { width: (width - 2 * pad) * .433, flexGrow: 0 }}
    contentContainerStyle={{ gap: 20, flexGrow: 1 }}>
    {workspace ?? <>
    <EditorPoster title={draft.title || t("newEvent")} uri={draft.bannerUrl} size={desktop ? 69 : 60} cover={photo()}
      caption={step === 0 ? summary(draft.category, draft.vibe) : caption} height={editing ? Math.max(220, Math.min(height * .38, 410)) : desktop ? 396 : 318}>
      <FlowBack onPress={boundary.back} />
      {width > 1020 && !editing && <Text style={[e.strong, { fontSize: 17, marginRight: 178 }]}>{t(source ? "fromPast" : "newEvent")}</Text>}
    </EditorPoster>
    <View style={{ gap: 4 }}>
      {stepTitles.map((label, index) => {
        const chosen = index === step;
        const complete = index < step && !Object.keys(issues).some(key => stepForError(key) === index);
        const Icon = complete ? Check : [Pencil, CalendarDays, Tickets, Send][index]!;
        return <Pressable key={label} testID={"flow-step-" + index} accessibilityRole="button"
          accessibilityState={{ selected: chosen }} disabled={busy || (editing && index === 3 && !canReview)} onPress={() => go(index)}
          style={[e.line, { minHeight: editing ? Math.min(height * .13, 110) : desktop ? 118 : 108, borderRadius: 21, borderWidth: 1, borderColor: chosen ? "#782237" : "transparent",
            paddingHorizontal: 18, gap: 15, opacity: editing && index === 3 && !canReview ? .58 : 1, backgroundColor: chosen ? "#2B111E" : "transparent" }]}>
          <View style={{ backgroundColor: chosen ? c.pink : complete ? "#103930" : "#1C1C21",
            borderRadius: 15, padding: 13 }}><Icon size={20} color={chosen ? c.ink : complete ? c.green : c.muted} /></View>
          <View style={{ flex: 1, gap: 6 }}><Text style={[e.section, { fontSize: 20, lineHeight: 25 }]}>{label}</Text><Text style={e.label} numberOfLines={2}>{info[index]}</Text></View>
          {!chosen && !complete && <ChevronRight color={c.muted} size={18} />}
        </Pressable>;
      })}
    </View></>}
  </ScrollView>;
  const stepText = copy("checkout.stepOf", { step: step + 1, total: 4 });
  const sub = locked ? original?.title :
    typeof panel === "number" ? summary(stepText, t("tickets")) :
    source && step === 0 ? summary(t("newEdition"), stepText) : stepText;
  const bottomPad = wide ? pad : inset + (height > 700 ? editing ? 5 : 10 : 0);
  const framed = wide && !locked;
  const panelPad = framed ? editing ? 25 : pad : 0;
  const keyboard = editorKeyboard(bottomPad + panelPad + (framed ? 1 : 0), footer);
  const contentPadding = compact ? 0 : editing ? wide ? 18 : 22 : wide ? 16 : 23;
  const inlineAction = wide && locked;
  const actionBar = hasFooter && <View onLayout={inlineAction ? undefined : event => setFooter(event.nativeEvent.layout.height)}
    style={[{ gap: 8, backgroundColor: framed ? editing ? "#101014" : "#111115" : c.bg },
      inlineAction && { marginTop: 20, paddingTop: 16, borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }]}>
    {failed ? <Text style={e.error} accessibilityLiveRegion="polite">{failed}</Text> : action.feedback}
    <EditorAction id="flow-advance" label={next} icon={locked ? FileText :
      missingDates ? CalendarDays : panel !== undefined || reviewing ? Check : step === 3 ? scheduled ? CalendarClock : Send : ArrowRight}
      onPress={advance} secondary={locked} disabled={busy || (editing && panel === undefined && (step === 2 && !canReview || reviewing && !dirty))} />
  </View>;
  // Place search, lineup and date pickers manage their own keyboard in a sheet.
  const keyboardForm = active && !dialog && !locked && (typeof panel === "number" ||
    (panel === undefined && (step === 0 || step === 2 && external)));
  return <StudioBackBoundary {...boundary} enabled={active}>
    <View testID="flow-editor" style={{ flex: 1, flexDirection: "row", backgroundColor: c.bg, gap: editing ? desktop ? 26 : 22 : pad, paddingHorizontal: pad,
      paddingTop: top, paddingBottom: bottomPad }}>
      {sidebar}
      <View style={[{ flex: 1, minWidth: 0 }, framed && [e.box, { paddingHorizontal: editing ? 25 : pad - 1, paddingTop: 23, paddingBottom: panelPad,
        borderRadius: editing ? 25 : 29, backgroundColor: editing ? "#101014" : "#111115" }]]}>
        {!compact && <View style={[e.line, { gap: 12, minHeight: wide ? editing ? 38 : desktop ? 85 : 68 : editing ? 48 : 47 },
          wide && !editing && { borderBottomWidth: 1, borderColor: c.line, alignItems: "flex-start" }]}>
          {!wide && <FlowBack onPress={boundary.back} />}
          <View style={{ flex: 1, gap: editing ? wide ? 9 : 2 : 5 }}>
            <Text accessibilityRole="header" style={[e.title, editing && { fontSize: 23, lineHeight: 29 },
              wide && { fontSize: editing ? 28 : desktop ? 30 : 27, lineHeight: editing ? 34 : desktop ? 38 : 34 }]}>{heading}</Text>
            {!(wide && locked) && <Text style={[e.label, wide && { fontSize: 14, lineHeight: 18 }]}>{sub}</Text>}
          </View>
          {editing && !locked && dirty && !reviewing && panel === undefined && <Pressable testID="flow-check-changes" accessibilityRole="button" accessibilityLabel={t("check")}
            disabled={busy} style={{ minHeight: 44, maxWidth: "35%", justifyContent: "center" }} onPress={() => go(3)}>
            <Text style={e.link}>{t("checkShort")}</Text>
          </Pressable>}
          {!editing && !locked && <Pressable testID="flow-save-draft" accessibilityRole="button" disabled={busy}
            style={{ minHeight: 44, maxWidth: "35%", justifyContent: "center" }} onPress={() => save(true)}>
            <Text style={[e.link, wide && { fontSize: 16 }]}>{t("saveDraft")}</Text>
          </Pressable>}
        </View>}
        {!wide && !locked && <View style={[e.line, { gap: 6, marginTop: 3, marginBottom: -13 }]}>
          {steps.map((key, index) => <Pressable key={key} disabled={busy || index >= step} accessibilityRole="button"
            accessibilityLabel={stepTitles[index]} testID={"flow-step-" + index}
            onPress={() => go(index)} style={{ flex: 1, paddingVertical: 13 }}>
            <View style={{ height: 4, borderRadius: 4, backgroundColor: index <= step ? c.pink : "#292930" }} />
          </Pressable>)}
        </View>}
        <FormScrollView ref={scroll} onLayout={event => { formHeight.current = event.nativeEvent.layout.height; }}
          style={{ flex: 1, ...(Platform.OS === "web" && { scrollPaddingBottom: 14 }) }} showsVerticalScrollIndicator={false}
          mode="layout" enabled={keyboardForm} extraKeyboardSpace={keyboard.extraKeyboardSpace} bottomOffset={keyboard.bottomOffset}
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : Platform.OS === "android" ? "on-drag" : "none"}
          automaticallyAdjustKeyboardInsets={false} contentInsetAdjustmentBehavior="never" bounces={false}
          onScroll={event => {
            scrollY.current = Math.max(0, event.nativeEvent.contentOffset.y);
            if (!pages) offsets.current.set(step + "/" + panel, scrollY.current);
          }}
          scrollEventThrottle={32}
          contentContainerStyle={{ paddingTop: contentPadding, paddingBottom: 14 }}>
          {loading ? <ActivityIndicator color={c.pink} /> : <View ref={content} collapsable={false} pointerEvents={action.busy ? "none" : "auto"}>
            {compact && workspace}
            <View style={compact && { marginTop: 24 }}>
              {compact && <Text accessibilityRole="header" style={[e.title, { fontSize: 28, lineHeight: 34, marginBottom: 18 }]}>{heading}</Text>}
              <EditorFocus.Provider value={focus}>
                {body}
                {reviewing && !locked && original.status === "scheduled" &&
                  <PublishTime {...shared} previous={initial.publishAt ?? ""} />}
              </EditorFocus.Provider>
              {inlineAction && actionBar}
            </View>
            {step === 3 && !editing && !!profile.data && profile.data.organizerAgreementVersion !== AGREEMENT_VERSION &&
              <Text style={[e.label, { marginTop: 12 }]}>{t("agreement")}</Text>}
          </View>}
        </FormScrollView>
        {!inlineAction && hasFooter && <KeyboardFooter enabled={keyboardForm} offset={{ opened: keyboard.opened }}>
          {actionBar}
        </KeyboardFooter>}
      </View>
      {active && dialog && <AppModal open presentation="sheet" dismissible={!busy} onClose={() => show(undefined)}
        title={dialog === "remove" ? copy("ticketForm.deleteType") : t(dialog === "resume" ? "resume" : dialog === "saved" ? "savedHere" : "unsaved")}>
          <View pointerEvents={busy ? "none" : "auto"} style={{ gap: 14 }}>
            {dialog === "exit" && <EditorAction id="flow-save-local" label={t("local")} icon={Check} onPress={local} />}
            {dialog === "resume" && saved && <EditorAction id="flow-resume" label={t("keep")} icon={Check} onPress={() => {
              setDraft(withStudioVenue(saved.draft, session.venues, null, true)); setExternal(saved.external); show(undefined); go(0);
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
      </AppModal>}
    </View>
  </StudioBackBoundary>;
}
