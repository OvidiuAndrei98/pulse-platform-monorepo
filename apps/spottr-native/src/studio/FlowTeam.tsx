import React, { useEffect, useRef, useState } from "react";
import { Alert, Keyboard, Platform, Pressable, StyleSheet, View, type ViewInstance } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { usePreventRemove } from "@react-navigation/native";
import {
  ChevronRight,
  House,
  Settings2,
  Share2,
  SlidersHorizontal,
  UserPlus,
  UsersRound,
} from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import type { Overview, Command } from "@packages/app-core/wardrobe/model";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import { matchesTeamMember, teamFilterGroups, teamStatus } from "@packages/app-core/studio/scanReport";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import { formatToDatetimeLocal } from "@packages/app-core/events/dateTimeValues";
import { accountApi, useAuth } from "../auth/AuthProvider";
import type { DashboardEvent } from "../dashboard/data";
import { GateAccess } from "./GateAccess";
import { ActionButton } from "../ui/ActionButton";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { useDashboardPolling } from "../dashboard/useDashboardPolling";
import { scannerApi } from "../scanner/runtime";
import { FormInput } from "../ui/FormInput";
import { FormScrollView } from "../ui/KeyboardForms";
import { Feedback, Loading } from "../ui/common";
import { AppModal, AppSideMenu } from "../ui/AppModal";
import { DesktopTeam } from "./DesktopTeam";
import { StudioPicker } from "./StudioPicker";
import { TeamMemberAccess } from "./TeamMemberAccess";
import { desktopCopy, teamInitials, type Assignment } from "@packages/app-core/studio/desktopEvent";
import { Text } from "../ui/Text";
import { studioPageHeading, flowColors as c, useFlowLayout } from "./flowTheme";
import { FlowBack, useFlowText } from "./FlowControls";
import { StudioFilterTabs, StudioFilterButton, StudioFilterChips } from "./StudioFilters";
import { StudioFilterPanel } from "./StudioFilterPanel";
import { StationCover } from "./StationCover";

type Props = {
  initialSection?: string;
  events?: readonly DashboardEvent[];
  selectEvent?(id:string):void;
  event: DashboardEvent;
  active: boolean;
  exit: () => void;
  dock: React.ReactNode;
  open: (page: "event" | "manage" | "social") => void;
};
type Member = Assignment & { subtitle: string };
type GateLink = { role: "link"; id: string; name: string };
type Removal = Assignment | GateLink;

export function FlowTeam({ event, active, exit, dock, open, events, selectEvent, initialSection }: Props) {
  const { t, language } = useFlowText();
  const ui=desktopCopy(language==="ro");
  const [both,combine]=useState(false);
  const [partial,partialGrant]=useState(false);
  const { wide, top, pad, inset, bottom } = useFlowLayout();
  const { user, controller } = useAuth("account"),
    token = controller.getToken();
  const owner =
    user?.id === event.organizerId && !!token && (user.role === "organizer" || user.role === "admin");
  const directLink = initialSection === "temporary" && !event.externalTicketUrl && !events;
  const [page, show] = useState<"team" | "link" | "member">(directLink ? "link" : "team");
  const [role, assign] = useState<"entry" | "desk">("entry"),
    [lead, supervise] = useState(false);
  const [email, setEmail] = useState(""),
    [label, setLabel] = useState("");
  const [start, from] = useState(formatToDatetimeLocal(event.startTime)),
    [end, until] = useState(formatToDatetimeLocal(event.endTime));
  const [link, setLink] = useState(""),
    [copied, mark] = useState(false);
  const [dialog, setDialog] = useState<GateLink | { role: "member"; id: string }>(),
    [error, fail] = useState(false),
    [busy, lock] = useState(false);
  const [filters, filter] = useState<StudioFilterValues>(initialSection === "entry" && !event.externalTicketUrl ? { role: "entry" } : {}),
    [panel, setPanel] = useState(false);
  const anchor = useRef<ViewInstance>(null),
    pending = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const id = event.id,
    path = "/wardrobe/events/" + id;
  const read = owner && active;
  const entry = useQuery({
    queryKey: ["scanner-staff", id, user?.id],
    enabled: read && !event.externalTicketUrl,
    retry: false,
    queryFn: ({ signal }) => scannerApi.staff(id, token!, signal),
  });
  const desk = useQuery({
    queryKey: ["studio-desk-staff", id, user?.id],
    enabled: read,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const data = await accountApi<Overview>(path + "?includeAudit=false", { token, signal });
      if (data.eventId !== id || !data.canManage) throw new Error("WARDROBE_MANAGEMENT_UNAVAILABLE");
      return data.staff ?? [];
    },
  });
  const links = useQuery({
    queryKey: ["scanner-accesses", id, user?.id],
    enabled: read && page === "link",
    retry: false,
    queryFn: () => scannerApi.accesses(id, token!),
  });
  const external = !!event.externalTicketUrl;
  const watchTeam = read && !events && page === "team" && Date.parse(event.endTime) > Date.now();
  useDashboardPolling(entry.refetch, watchTeam && !external, 30_000);
  useDashboardPolling(desk.refetch, watchTeam, 30_000);
  const canEntry = !external && entry.isSuccess,
    canDesk = desk.isSuccess;
  const editable =
    dashboardEventCapabilities(event, Date.now()).editable &&
    ["published", "scheduled"].includes(event.status);
  const rows: Member[] = [
    ...(canEntry
      ? entry.data.map((p) => ({
          id: p.id,
          name: p.username || p.email,
          role: "entry" as const,
          online: p.online,
          subtitle: t("gateCamera"),
        }))
      : []),
    ...(canDesk
      ? desk.data.map((p) => ({
          id: p.id,
          name: p.name,
          role: "desk" as const,
          online: p.online,
          supervisor: p.role === "supervisor",
          subtitle: t(p.role === "supervisor" ? "deskLead" : "deskRole"),
        }))
      : []),
  ];
  const choices = [
    ...(!external ? [{ value: "entry" as const, label: t("entryRole") }] : []),
    { value: "desk" as const, label: t("wardrobe") },
  ];
  const groups = teamFilterGroups(external, !!filters.availability || rows.some(m => typeof m.online === "boolean"), t);
  const go = (next: typeof page) => {
    combine(false);
    partialGrant(false);
    setPanel(false);
    show(next);
    fail(false);
    setLink("");
    mark(false);
    from(formatToDatetimeLocal(event.startTime));
    until(formatToDatetimeLocal(event.endTime));
    setLabel("");
    setEmail("");
    assign(canEntry ? "entry" : "desk");
    supervise(false);
  };
  const inspect = (id: string) => { fail(false); setDialog({ role: "member", id }); };
  const dismissDialog = () => {
    if (pending.current) return;
    setDialog(undefined);
    fail(false);
  };
  const back = useStudioBack(true, () => {
    if (pending.current) return;
    if (panel) return setPanel(false);
    if (dialog) return dismissDialog();
    if (page !== "team" && !directLink) return go("team");
    exit();
  }, !!panel || !!dialog || page !== "team");
  usePreventRemove(busy, () => {});
  const act = async (operation: () => Promise<unknown>, done?: () => void) => {
    if (pending.current || !owner || !active || controller.getToken() !== token) return;
    pending.current = true;
    lock(true);
    fail(false);
    Keyboard.dismiss();
    try {
      await operation();
      if (mounted.current && controller.getToken() === token) done?.();
    } catch {
      if (mounted.current) fail(true);
    } finally {
      pending.current = false;
      if (mounted.current) lock(false);
    }
  };
  const wardrobe = (body: Command) => accountApi(path + "/commands", { method: "POST", body, token });
  const refresh = async (kind: Removal["role"]) => {
    if (kind === "desk") await desk.refetch();
    if (kind === "entry") await entry.refetch();
    if (kind === "link") await links.refetch();
  };
  const erase = (row: Removal) =>
    act(
      async () => {
        if (row.role === "link") await scannerApi.revokeAccess(id, row.id, token!);
        else if (row.role === "entry") await scannerApi.removeStaff(id, row.id, token!);
        else await wardrobe({ action: "remove-staff", userId: row.id });
        await refresh(row.role);
      },
      () => {
        setDialog(undefined);
        if (row.role === "link") {
          setLink("");
          mark(false);
        }
      },
    );
  const add = () =>
    act(
      async () => {
        if (role === "entry" || both) await scannerApi.addStaff(id, email.trim(), token!);
        if (both && mounted.current && controller.getToken() === token) {
          combine(false);assign("desk");partialGrant(true);
          await refresh("entry");
        }
        if (role==="desk" && mounted.current && controller.getToken()===token) {
          await wardrobe({ action: "staff", email: email.trim(), role: lead ? "supervisor" : "operator" });
        }
        await refresh(role);
      },
      () => {
        filter({});
        go("team");
      },
    );
  const asDate = (date: string, original: string) =>
    date === formatToDatetimeLocal(original) ? original : date;
  const a = asDate(start, event.startTime),
    b = asDate(end, event.endTime);
  const validTime =
    Date.parse(a) >= Date.parse(event.startTime) &&
    Date.parse(a) < Date.parse(b) &&
    Date.parse(b) <= Date.parse(event.endTime) &&
    Date.parse(b) > Date.now();
  const make = () =>
    act(async () => {
      if (link || !editable || !canEntry || !validTime || !label.trim() || !links.isSuccess) return;
      const result = await scannerApi.createAccess(
        {
          id,
          title: event.title,
          startTime: event.startTime,
          endTime: event.endTime,
          locationName: event.locationName ?? "",
          status: event.status,
          canManage: canEntry,
        },
        label.trim(),
        a,
        b,
        token!,
      );
      if (!result.url) throw new Error("LINK_MISSING");
      if (mounted.current && controller.getToken() === token) {
        setLink(result.url);
      }
      await links.refetch();
    });
  const button = (key: string, run: () => void, disabled = false, secondary = false) => (
    <Pressable
      testID={"flow-team-" + key}
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={run}
      style={({ pressed }) => [
        s.button,
        {
          opacity: busy || disabled ? 0.44 : pressed ? 0.83 : 1,
          backgroundColor: secondary ? "#29292F" : c.pink,
        },
      ]}
    >
      {key === "addTeammate" ? (
        <UserPlus color={c.ink} size={19} />
      ) : null}
      <Text style={s.text}>{t(key)}</Text>
    </Pressable>
  );
  const retry = (
    <Feedback
      title={t("loadError")}
      retry={() => {
        if (!external) void entry.refetch();
        void desk.refetch();
        if (page === "link") void links.refetch();
      }}
    />
  );
  const team = (
    <>
      <StudioFilterChips values={filters} groups={groups} onApply={filter} wrap />
      {choices
        .filter((x) => !filters.role || filters.role === x.value)
        .map((choice) => {
          const gate = choice.value === "entry",
            query = gate ? entry : desk;
          const people = rows.filter((m) => m.role === choice.value && matchesTeamMember(m, filters));
          return (
            <View key={choice.value}>
              <View style={[s.row, { minHeight: 50 }]}>
                <Text style={[s.sub, { flex: 1 }]}>{choice.label}</Text>
                {gate && canEntry && (
                  <Pressable
                    accessibilityRole="button"
                    testID="flow-gate-link"
                    style={s.tap}
                    onPress={() => go("link")}
                  >
                    <Text style={[s.text, { color: c.pink }]}>{t("gateLink")}</Text>
                  </Pressable>
                )}
              </View>
              {query.isPending ? (
                <Loading />
              ) : query.isError ? (
                retry
              ) : !people.length ? (
                <Text style={s.note}>{t(filters.availability ? "filter.noResults" : "unassigned")}</Text>
              ) : (
                people.map((m) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={[m.name, m.subtitle, t(teamStatus(m.online)), ui.eventAccess].join(" · ")}
                    key={m.id}
                    testID={"flow-person-" + m.role}
                    disabled={busy}
                    onPress={() => inspect(m.id)}
                    style={[s.row, s.line]}
                  >
                    <View style={[s.avatar, m.online === false && { opacity: 0.58 }]}>
                      <Text style={s.text}>{teamInitials(m.name)}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={s.text}>{m.name}</Text>
                      <Text style={s.note}>{m.subtitle}</Text>
                    </View>
                    <View style={[s.row, { gap: 6 }]}>
                      {m.online === true && <View style={s.online} />}
                      <Text style={[s.note, { fontSize: 13, fontWeight: "600" }, m.online === true && { color: c.green }]}>
                        {typeof m.online === "boolean" ? t(teamStatus(m.online)) : "—"}
                      </Text>
                      <ChevronRight size={14} color={c.muted} />
                    </View>
                  </Pressable>
                ))
              )}
            </View>
          );
        })}
    </>
  );
  const member = (
    <>
      {events ? <StudioPicker label={ui.eventAccess} placeholder={ui.eventAccess} disabled={busy || partial}
        testID="team-role-picker" value={both?"both":role}
        options={[...choices.filter(v=>v.value==="entry"?canEntry:canDesk).map(v=>v.value==="entry"?{...v,label:t("scans")}:v),
          ...(canEntry&&canDesk?[{value:"both",label:ui.both}]:[])]}
        onChange={value=>{combine(value==="both");assign(value==="entry"?"entry":"desk");}}/> :
      <StudioFilterTabs<"entry" | "desk">
        value={role}
        options={choices.filter((v) => (v.value === "entry" ? canEntry : canDesk))}
        onChange={assign}
      />}
      <FormInput
        testID="flow-member-email"
        accessibilityLabel={t("memberEmail")}
        placeholder={t("memberEmail")}
        value={email}
        onChangeText={setEmail}
        editable={!partial}
        autoCorrect={false}
        autoCapitalize="none"
        maxLength={254}
        keyboardType="email-address"
        returnKeyType="done"
        onSubmitEditing={Keyboard.dismiss}
      />
      {role === "desk" && (
        <>
          <StudioFilterTabs
            value={lead ? "lead" : "operator"}
            options={[
              { value: "operator", label: t("deskRole") },
              { value: "lead", label: t("deskLead") },
            ]}
            onChange={(value) => supervise(value === "lead")}
          />
          <Text style={s.note}>{t("roleHint")}</Text>
        </>
      )}
      <Text style={s.note}>{t("teamRoleOnly")}</Text>
    </>
  );
  const temporary = <>
    {links.isError && !link && retry}
    <GateAccess editable={editable} busy={busy} valid={validTime} disabled={!canEntry || !links.isSuccess}
      label={label} start={start} end={end} created={!!link} copied={copied} entries={links.isSuccess ? links.data : []}
      onLabel={setLabel} onStart={from} onEnd={until} onCreate={make} onReset={() => go("link")}
      onCopy={() => void act(async () => {
        mark(false);
        // Expo's legacy web fallback can report success when the browser refused the copy.
        if (Platform.OS === "web") await navigator.clipboard.writeText(link);
        else if (!(await Clipboard.setStringAsync(link))) throw new Error("COPY_FAILED");
      }, () => mark(true))}
      onRevoke={item => { fail(false); setDialog({ role: "link", name: item.label, id: item.id }); }} />
  </>;
  const footer =
    page === "team"
      ? editable && (canDesk || canEntry) && button("addTeammate", () => go("member"))
      : page === "member"
        ? button(
            "addTeammate",
            () => void add(),
            !editable || !(role === "entry" ? canEntry : canDesk) || !/^\S+@\S+\.\S+$/.test(email.trim()),
          )
        : null;
  const title = t(page === "team" ? "edition.team" : page === "link" ? "gateTemporary" : "addTeammate");
  const problem = error && (
    <Text accessibilityLiveRegion="polite" style={[s.note, { color: "#FF829E" }]}>
        {partial ? ui.partial : page !== "link" ? t("teamFailure") :
          t(dialog ? "gateRemoveError" : link ? "gateClipboard" : "gateFailure")}
    </Text>
  );
  const accessDialog = dialog?.role === "member" ? (
    <TeamMemberAccess id={dialog.id} eventTitle={event.title} rows={rows}
      partial={(!external && !canEntry) || !canDesk} busy={busy} error={error}
      onClose={dismissDialog} onRevoke={erase} />
  ) : dialog && (
    <AppModal title={t("memberRemove")} presentation={events ? "dialog" : "sheet"}
      dismissible={!busy} open onClose={dismissDialog}>
      <View style={{ gap: 14 }}>
        <Text style={s.text}>{t("gateRevoke", { name: dialog.name })}</Text>
        {problem}
        <ActionButton tone="danger" title={t("memberRemove")} testID="flow-team-memberRemove" busy={busy}
          onPress={() => void erase(dialog)} />
        {!events && button("teamCancel", dismissDialog, false, true)}
      </View>
    </AppModal>
  );
  if(events && selectEvent && owner){
    const dismiss=()=>{
      if(busy)return;
      if(email || (!!label&&!link)){
        if(Platform.OS==="web"){if(!window.confirm(ui.discard))return;}
        else return Alert.alert(ui.discard,undefined,[{text:ui.cancel,style:"cancel"},{text:language==="ro"?"Renunță":"Discard",style:"destructive",onPress:()=>go("team")}]);
      }
      go("team");
    };
    const failed=(!external&&entry.isError)||desk.isError;
    const feedback=failed?<Feedback title={t("loadError")} retry={()=>{if(!external)void entry.refetch();void desk.refetch();}}/>:
      (!external&&entry.isPending)||desk.isPending?<Loading/>:null;
    return <StudioBackBoundary enabled {...back}>
      <DesktopTeam event={event} events={events} selectEvent={selectEvent} busy={busy} feedback={feedback}
        unavailable={{entry:!canEntry,desk:!canDesk}}
        rows={rows}
        add={editable&&(canDesk||canEntry)?()=>go("member"):undefined} gate={canEntry?()=>go("link"):undefined}
        inspect={inspect}>
        {page!=="team" && <AppSideMenu open title={title} onClose={dismiss}>
          <View style={{gap:20}}>{page==="member"?member:temporary}{!dialog && problem}{footer}</View>
        </AppSideMenu>}
        {accessDialog}
      </DesktopTeam>
    </StudioBackBoundary>;
  }
  return (
    <StudioBackBoundary enabled {...back}>
      <View
        style={{
          flex: 1,
          paddingTop: top,
          paddingHorizontal: pad,
          paddingBottom: wide ? bottom : inset,
          backgroundColor: c.bg,
        }}
      >
        {owner ? (
          <View style={{ flex: 1, flexDirection: wide ? "row" : "column", gap: wide ? 22 : 0 }}>
            {wide && (
              <View style={{ flex: 1, gap: 20 }}>
                <StationCover event={event} />
                <View style={[s.card, { gap: 0, padding: 0, overflow: "hidden" }]}>
                  {(
                    [
                      ["event", "edition.overview", House],
                      ["social", "social", Share2],
                      ["team", "edition.team", UsersRound],
                      ["manage", "manageEvent", Settings2],
                    ] as const
                  ).map(([dest, key, Icon]) => (
                    <Pressable
                      key={dest}
                      disabled={busy}
                      accessibilityRole="button"
                      style={[
                        s.row,
                        s.line,
                        { paddingHorizontal: 18, backgroundColor: dest === "team" ? "#47172B" : c.panel },
                      ]}
                      onPress={() => (dest === "team" ? go("team") : open(dest))}
                    >
                      <Icon color={c.pink} size={22} />
                      <Text style={[s.text, { flex: 1 }]}>{t(key)}</Text>
                      <ChevronRight size={16} color={c.muted} />
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
            <View
              style={[{ flex: 1 }, wide && { padding: 24, borderRadius: 25, backgroundColor: "#101014" }]}
            >
              <View style={studioPageHeading}>
                <FlowBack onPress={back.back} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text accessibilityRole="header" style={s.title}>
                    {title}
                  </Text>
                  <Text style={s.note} numberOfLines={1}>
                    {event.title}
                  </Text>
                </View>
                {page === "team" && groups.length > 0 && (
                  <StudioFilterButton
                    id="flow-team-filter"
                    ref={anchor}
                    icon={SlidersHorizontal}
                    label={t("reportFilters")}
                    badge={Object.keys(filters).length}
                    onPress={() => setPanel(true)}
                  />
                )}
              </View>
              <FormScrollView
                key={page}
                contentContainerStyle={{ gap: 26, paddingBottom: 20 }}
                style={{ flex: 1 }}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
              >
                {page === "team" ? team : page === "link" ? temporary : member}
                {!dialog && problem}
              </FormScrollView>
              {!!footer && <View style={{ paddingTop: 14 }}>{footer}</View>}
            </View>
            {panel && (
              <StudioFilterPanel
                title={title}
                groups={groups}
                values={filters}
                anchor={anchor}
                onClose={() => setPanel(false)}
                onApply={filter}
                count={() => null}
              />
            )}
            {accessDialog}
          </View>
        ) : (
          <>
            <FlowBack onPress={exit} />
            <Text style={s.note}>{t("edition.denied")}</Text>
          </>
        )}
        {wide && !busy && dock}
      </View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 12, alignItems: "center" },
  online: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.green },
  tap: { minHeight: 44, justifyContent: "center" },
  line: { minHeight: 68, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line },
  button: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 45,
    gap: 8,
    padding: 12,
  },
  title: { fontSize: 24, fontWeight: "700", letterSpacing: -0.8, color: c.ink },
  card: { padding: 17, borderRadius: 20, borderCurve: "continuous", gap: 14, backgroundColor: c.panel },
  sub: { fontSize: 19, letterSpacing: -0.5, fontWeight: "600", color: c.ink },
  note: { fontSize: 14, lineHeight: 20, color: c.muted, flexShrink: 1 },
  text: { fontSize: 16, fontWeight: "600", color: c.ink, flexShrink: 1 },
  avatar: {
    height: 44,
    width: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#27272D",
  },
});
