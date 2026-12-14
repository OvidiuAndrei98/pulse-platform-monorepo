import React, { useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { usePreventRemove } from "@react-navigation/native";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import {
  AlertCircle,
  BadgePercent,
  ChartLine,
  ChevronLeft,
  CloudDownload,
  ImagePlus,
  Link2,
  Megaphone,
  MicVocal,
  Pencil,
  ScanLine,
  Settings2,
  Share2,
  Shirt,
  Smartphone,
  Ticket,
  Tickets,
  UsersRound,
  Volume2,
  type LucideIcon,
} from "lucide-react-native";
import type { components } from "@packages/api-client/schema";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import { editionSummary, isEditionSection, type EditionSection } from "@packages/app-core/studio/editionSummary";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { eventPath, type DashboardEvent } from "../dashboard/data";
import { useDashboardQuery } from "../dashboard/common";
import { useGateExperience } from "../scanner/useGateExperience";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { ProfileSettingsRow } from "../profile/ProfileSettingsRow";
import { profilePanel, settingsStyles } from "../profile/settingsStyles";
import { StudioPages, type PageActions } from "./StudioPages";
import { MobileEventNav } from "./MobileEventNav";
import { FormScrollView } from "../ui/KeyboardForms";
import { Text } from "../ui/Text";
import { Feedback } from "../ui/common";
import { FlowBack, useFlowText } from "./FlowControls";
import { usePreferences } from "../usePreferences";
import { StudioEditorWorkspace } from "./StudioEditorWorkspace";
import { artistCount } from "./editorDraft";
import { studioPageHeading, flowColors as c, useFlowLayout } from "./flowTheme";
import { GuestList } from "./GuestList";
import { FlowUpdates, FlowCancellation } from "./FlowPublishing";
import { DesktopEvent } from "./DesktopEvent";
import { useStudioDesktop } from "./useStudioDesktop";
import { FlowEdition } from "./FlowEdition";
import { FlowEditionSummary } from "./FlowEditionSummary";

type Child = EditionSection | "mTickets" | "mPromo" | "mUpdates" | "mOps" | "mEntry" | "mCancel";
type ManagePage = { child?: Child };
type Target =
  "finance" | "event" | "edit" | "promotions" | "scanner" | "wardrobe" | "team" | "scans" | "offline" | "social";
export type ManageProps = {
  initialSection?: string;
  onSection?(section:string):void;
  list?():void;
  onTemplate?():void;
  event: DashboardEvent;
  active: boolean;
  exit: () => void;
  open: (page: Target, step?: "details" | "tickets" | "lineup", section?: "setup" | "entry" | "temporary") => void;
};
export type Cancellation = components["schemas"]["EventCancellationRequestResponse"];
export type ManagementPart = {
  embedded?: boolean;
  event: DashboardEvent;
  readOnly: boolean;
  busy: (b: boolean) => void;
  exit: () => void;
};
type Row = [string, LucideIcon, () => void, string?, boolean?];
export function FlowManage(props: ManageProps) {
  const desktop = useStudioDesktop();
  if (desktop) return <FlowEdition event={props.event} active={props.active} exit={props.exit}
    open={page => { if (page !== "social") props.open(page); }}
    content={DesktopEvent} workspace={props} />;
  return <ManagePages {...props} />;
}

function ManagePages(props: ManageProps) {
  const { event, active, exit } = props;
  const { user } = useAuth("account");
  const owner = user?.id === event.organizerId && !!user && ["admin", "organizer"].includes(user.role);
  const path = eventPath(event.id) + "/cancellation-request";
  const cancel = useQuery({
    queryKey: ["dashboard", user?.id, path],
    enabled: active && owner && event.status !== "draft",
    retry: false,
    queryFn: async ({ signal }) => (await accountApi<Cancellation | null>(path, { signal })) ?? null,
  });
  const shortcut = !event.externalTicketUrl && (props.initialSection === "mTickets" ||
    (props.initialSection === "tickets" && event.status !== "draft")) ? props.initialSection : undefined;
  return <StudioPages<ManagePage> initial={{ child: shortcut }} exit={exit}>
    {pages => <ManageContent {...props} pages={pages} active={active && pages.focused} owner={owner} cancel={cancel} />}
  </StudioPages>;
}

function ManageContent({ event, active, open, pages, owner, cancel }: ManageProps & {
  pages: PageActions<ManagePage>;
  owner: boolean;
  cancel: UseQueryResult<Cancellation | null>;
}) {
  const { t } = useFlowText();
  const { copy, language } = usePreferences("copy");
  const { top, wide, desktop, pad, inset } = useFlowLayout();
  const { child } = pages.current;
  const go = (child: Child) => pages.push({ child });
  const [busy, lock] = useState(false);
  const exit = () => { if (!busy) pages.back(); };
  const back = useStudioBack(active, exit);
  usePreventRemove(busy, () => {});
  const caps = dashboardEventCapabilities(event, Date.now());
  const ongoing = !!cancel.data && ["pending", "refunding", "failed"].includes(cancel.data.status);
  const readOnly = !caps.editable || ongoing || (event.status !== "draft" && !cancel.isSuccess);
  const showRequest = !!cancel.data || (!readOnly && ["published", "scheduled"].includes(event.status));
  const external = !!event.externalTicketUrl;
  const posts = useDashboardQuery<components["schemas"]["OrganizerEventUpdateResponse"][] | null>(
    "/events/" + event.id + "/updates", active && owner && !child && !readOnly && event.status === "published",
  );
  const activePosts = posts.data?.filter(item => item.eventId === event.id && Date.parse(item.expiresAt) > Date.now()).length;
  const group = (rows: Row[]) => rows.length > 0 && (
    <View style={profilePanel}>
      {rows.map(([key, icon, run, value, checked], i) =>
        <ProfileSettingsRow key={key} testID={"flow-manage-" + key} separator={i > 0}
          icon={icon} tileColor={c.pink} title={t(key)} value={value} onPress={run}
          disabled={busy} checked={checked} />)}
    </View>
  );
  const access: Row[] = [["edition.team", UsersRound, () => open("team")]];
  if (!external && (caps.live || !readOnly)) access.push(["mEntry", ScanLine, () => go("mEntry")]);
  access.push(readOnly ? ["wardrobe", Shirt, () => open("wardrobe")] :
    ["mDesk", Shirt, () => open("wardrobe", undefined, "setup")]);
  const reporting: Row[] = [];
  if (event.status !== "draft") {
    if (!external) reporting.push(["scans", ChartLine, () => open("scans")]);
    reporting.push(["social", Share2, () => open("social")]);
  }
  const details: Row[] = [
    ["mLineup", MicVocal, () => go("lineup"), event.lineup && artistCount(language, event.lineup.length)],
    ["mTypes", Tickets, () => go("tickets"),
      !external && event.ticketTypes ? t("editor.types", { count: event.ticketTypes.length }) : undefined],
  ];
  if (!readOnly) details.unshift(["mEdit", Pencil, () => open("edit", "details")]);
  const guests: Row[] = [];
  if (!external)
    guests.push(["mTickets", Ticket, () => go("mTickets")], ["mPromo", BadgePercent, () => go("mPromo")]);
  if (!readOnly) guests.push(["mNewPromo", Megaphone, () => open("promotions")]);
  guests.push(["mUpdates", ImagePlus, () => go("mUpdates"),
    activePosts && posts.isSuccess ? copy("invitations.statusCount.active", { count: activePosts }) : undefined]);
  const menu = (
    <>
      <View style={s.group}>
        <View style={s.row}>
          <Text style={[s.section, { flex: 1 }]}>{t("mEvent")}</Text>
          <Pressable
            accessibilityRole="button"
            testID="flow-manage-mDetails"
            onPress={() => go("overview")}
            hitSlop={{ top: 10, bottom: 10 }}
            style={{ minHeight: 24, justifyContent: "center" }}
          >
            <Text style={[s.text, { color: "#FF3663", fontSize: 14 }]}>{t("mDetails")}</Text>
          </Pressable>
        </View>
        {group(details)}
      </View>
      <View style={[s.group, { marginTop: 24 }]}>
        <Text style={s.section}>{t("mGuests")}</Text>
        {group(guests)}
      </View>
      <View style={{ marginTop: desktop ? 18 : wide ? 15 : 16 }}>
        {group([["mOps", Settings2, () => go("mOps")]])}
      </View>
      {cancel.isError ? (
        <Feedback title={t("loadError")} retry={() => void cancel.refetch()} />
      ) : (
        showRequest &&
        cancel.isSuccess && (
          <Pressable
            testID="flow-manage-mCancel"
            accessibilityRole="button"
            onPress={() => go("mCancel")}
            style={[s.row, s.cancel, { marginTop: desktop ? 29 : wide ? 26 : 27 }]}
          >
            <AlertCircle size={18} color={c.ink} />
            <Text style={[s.text, wide && { fontSize: 16 }]}>{t(cancel.data ? "mRequest" : "mCancel")}</Text>
          </Pressable>
        )
      )}
    </>
  );
  const part = {
    event,
    readOnly,
    busy: lock,
    exit,
  };
  const summary = isEditionSection(child) ? editionSummary(event, child, language, t, Date.now()) : undefined;
  const inside =
    child === "mTickets" || child === "mPromo" ? (
      <GuestList key={child} {...part} invitations={child === "mTickets"} />
    ) : child === "mUpdates" ? (
      <FlowUpdates {...part} />
    ) : child === "mCancel" ? (
      <FlowCancellation
        {...part}
        finance={() => open("finance")}
        request={cancel.data}
        refresh={() => void cancel.refetch()}
      />
    ) : (
      <>
        {(!child || child === "tickets") && <MobileEventNav page={child === "tickets" ? "tickets" : "more"} disabled={busy} />}
        <View style={studioPageHeading}>
          {(!wide || !!child) && <FlowBack onPress={back.back} />}
          <View style={{ flex: 1, gap: wide ? 9 : 2 }}>
            <Text accessibilityRole="header" style={[s.title, wide && { fontSize: 30, lineHeight: 38, letterSpacing: -1.29 }]}>
              {summary?.title ?? t(child ?? "manageEvent")}
            </Text>
            <Text style={[s.note, wide && { fontSize: 15.5, lineHeight: 20 }]}>{event.title}</Text>
          </View>
        </View>
        {summary && isEditionSection(child) ? (
          <FlowEditionSummary event={event} section={child} summary={summary}
            edit={readOnly ? undefined : () => open("edit", child === "overview" ? "details" : child)} />
        ) : child === "mOps" ? (
          <>
            <Text style={s.section}>{t("mAccess")}</Text>
            <View style={{ marginTop: 12 }}>{group(access)}</View>
            {!!reporting.length && <>
              <Text style={[s.section, { marginTop: 24 }]}>{t("mReporting")}</Text>
              <View style={{ marginTop: 12 }}>{group(reporting)}</View>
            </>}
            <View style={{ marginTop: "auto", paddingTop: 32 }}>
              <Pressable testID="flow-manage-mBackEvent" accessibilityRole="button" onPress={() => open("event")}
                style={[s.row, s.cancel, { backgroundColor: "#24242B" }]}>
                <ChevronLeft size={18} color={c.ink} /><Text style={s.text}>{t("mBackEvent")}</Text>
              </Pressable>
            </View>
          </>
        ) : child === "mEntry" && !external ? (
          <EntrySettings key={active ? "visible" : "hidden"} group={group} scan={caps.live} offline={!readOnly} open={open} />
        ) : menu}
      </>
    );
  return (
    <StudioBackBoundary enabled={active} {...back}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        {!owner ? (
          <View style={{ padding: pad, paddingTop: top }}>
            <FlowBack onPress={exit} />
            <Text style={s.note}>{t("edition.denied")}</Text>
          </View>
        ) : (
          <FormScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: pad,
              paddingTop: top,
              paddingBottom: wide ? pad : inset + 5,
              flexDirection: wide ? "row" : "column",
              gap: desktop ? 26 : 22,
            }}
          >
            {wide && (
              <View style={{ width: "45.6%" }}>
                <StudioEditorWorkspace event={event} disabled={busy} selected={child ? undefined : "manageEvent"}
                  back={!child ? back.back : undefined} overview={child ? () => open("event") : undefined}
                  manage={child ? () => pages.replace({}, "root") : undefined}
                  edit={readOnly ? undefined : () => open("edit")} promote={readOnly ? undefined : () => open("promotions")} />
              </View>
            )}
            <View
              testID="flow-management"
              style={
                wide
                  ? { flex: 1, padding: 25, paddingTop: 23, borderRadius: 25, borderWidth: 1, borderColor: "#FBFBFC0F", backgroundColor: "#101014" }
                  : { flexGrow: 1 }
              }
            >
              {inside}
            </View>
          </FormScrollView>
        )}
      </View>
    </StudioBackBoundary>
  );
}

function EntrySettings({ group, scan, offline, open }: {
  group(rows: Row[]): React.ReactNode; scan: boolean; offline: boolean; open: ManageProps["open"];
}) {
  const { t } = useFlowText();
  const { settings, toggle, soundAvailable } = useGateExperience({ visible: false, active: false, error: "", busy: false });
  const scanner: Row[] = [];
  if (soundAvailable) scanner.push(["sound", Volume2, () => toggle("sound"), t(settings.sound ? "mOn" : "mOff"), settings.sound]);
  if (Platform.OS !== "web" || typeof navigator.vibrate === "function") {
    scanner.push(["vibration", Smartphone, () => toggle("vibration"), t(settings.vibration ? "mOn" : "mOff"), settings.vibration]);
  }
  if (offline) scanner.push(["offline", CloudDownload, () => open("offline")]);
  if (scan) scanner.push(["scan", ScanLine, () => open("scanner")]);
  return <>
    {!!scanner.length && <View style={s.group}>
      <Text style={s.section}>{t("mScanner")}</Text>
      {group(scanner)}
    </View>}
    <View style={[s.group, { marginTop: 24 }]}>
      <Text style={s.section}>{t("railTeam")}</Text>
      {group([
        ["mGateStaff", UsersRound, () => open("team", undefined, "entry")],
        ["gateTemporary", Link2, () => open("team", undefined, "temporary")],
      ])}
      <Text style={s.note}>{t("mGateHint")}</Text>
    </View>
  </>;
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  group: { gap: 12 },
  cancel: { backgroundColor: "#30141D", borderWidth: 1, borderColor: "#FBFBFC17", borderRadius: 27,
    padding: 14, minHeight: 54, justifyContent: "center", gap: 9 },
  text: { color: c.ink, fontWeight: "500", fontSize: 15, lineHeight: 19, letterSpacing: -.36, flexShrink: 1 },
  note: { fontSize: 13, lineHeight: 17, letterSpacing: -.21, color: "#A8A8B3", flexShrink: 1 },
  section: { ...settingsStyles.section, marginTop: 0, marginBottom: 0 },
  title: { fontSize: 23, lineHeight: 29, color: c.ink, fontWeight: "700", letterSpacing: -.99 },
});
