import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  Clock3, CloudDownload, Copy, History, LayoutGrid, Megaphone, Pencil,
  ScanLine, Settings2, Share2, Shirt, Tickets, UsersRound, type LucideIcon,
} from "lucide-react-native";
import { dashboardEventStatus } from "@packages/app-core/events/dashboardEvents";
import { studioEdition, studioOverview } from "@packages/app-core/studio/flow";
import { type StudioOperations } from "@packages/app-core/studio/operations";
import { useQuery } from "@tanstack/react-query";
import { dashboardApi } from "../dashboard/common";
import { Loading } from "../ui/common";
import { useAuth } from "../auth/AuthProvider";
import { useEventClock } from "../data/useEventClock";
import type { DashboardEvent } from "../dashboard/data";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { usePreferences } from "../usePreferences";
import { ProfileSettingsRow } from "../profile/ProfileSettingsRow";
import { MobileEventNav } from "./MobileEventNav";
import { profilePanel } from "../profile/settingsStyles";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { FlowBack, FlowButton, useFlowText } from "./FlowControls";
import { EditionPicker } from "./FlowHome";
import { EventSummary } from "./LiveOverview";
import { GlassInputSurface } from "../ui/GlassInputSurface";
import { formatAmount } from "./FlowMetrics";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import { accessLost, useOperations } from "./useOperations";

type Props = {
  workspace?: import("./FlowManage").ManageProps;
  content?: (props: EditionProps) => React.ReactNode;
  event: DashboardEvent;
  active?: boolean;
  prepared?: boolean;
  exit(): void;
  open(page: "edit" | "promotions" | "scanner" | "scans" | "wardrobe" | "social" | "offline" | "team" | "finance" | "event"): void;
  onTickets?(): void;
  onTemplate?(): void;
  onLive?(): void;
  onUnclaimed?(): void;
};

export type EditionProps = Props & {
  state: ReturnType<typeof studioEdition>;
  now: number;
  data?: StudioOperations;
  retry?(): void;
  refreshOperations?(): void;
};

function EditionToolbar({ event, state, now, open, exit }: EditionProps) {
  const { t } = useFlowText();
  const { copy } = usePreferences("copy");
  const { wide, narrow } = useFlowLayout();
  const status = state.live ? t("live") : state.prepare && event.status === "published"
    ? t("filter.upcoming") : copy(dashboardEventStatus(event, now));
  const shortcut = (edit: boolean) => {
    const Icon = edit ? Pencil : Megaphone;
    const label = t(edit ? "summaryEdit" : "edition.promote");
    const action = edit ? "edit" : "promotions";
    return <Pressable testID={"flow-edition-" + action} onPress={() => open(action)}
      accessibilityRole="button" accessibilityLabel={label} style={s.shortcut}>
      <Icon size={16} color={c.ink} />
      {!narrow && <Text style={s.shortcutText} numberOfLines={1}>{label}</Text>}
    </Pressable>;
  };
  return <>
    <FlowBack onPress={exit} />
    {state.editable && <GlassInputSurface interactive={false} style={[s.toolbar, wide && { maxWidth: 290 }]}>
      {shortcut(true)}
      {state.promote && <><View style={s.rule} />{shortcut(false)}</>}
    </GlassInputSurface>}
    {state.live ? <EditionPicker count={1} /> :
      <Text style={s.status}>{status}</Text>}
  </>;
}

type Row = { label: string; icon: LucideIcon; info?: string; run?: () => void };

function EditionContent(props: EditionProps) {
  const { event, open, state, data, prepared, onTickets, onUnclaimed, onLive, onTemplate, retry } = props;
  const { wide, desktop, pad, top, inset, narrow } = useFlowLayout();
  const { t, language } = useFlowText();
  const { sold, scanned } = studioOverview(event, data);
  const number = (n?: number) => formatAmount(n, language);
  const setup = data?.cloakroom.zones === 0;
  const rows: Row[] = [];
  if (state.canInspectTickets && onTickets) rows.push({
    icon: Tickets, label: "edition.ticketList", run: onTickets,
    info: sold != null ? number(sold) + " " + t(sold === 1 ? "filter.soldOne" : "filter.sold") : undefined,
  });
  if (state.canInspectTickets) rows.push({
    icon: state.live ? ScanLine : History, label: state.live ? "scans" : "edition.history", run: () => open("scans"),
    info: scanned != null ? number(scanned) + " " + t("checkLabel") : undefined,
  });
  if (state.showSocial) rows.push({
    icon: Share2, label: "social", run: () => open("social"),
    info: data && t(data.social.shares === 1 ? "summaryShare" : "summaryShares", { count: data.social.shares }),
  });
  if (state.live || state.prepare) rows.push({
    icon: UsersRound, label: "edition.team", run: () => open("team"),
    info: data && t(data.scans.staff || data.cloakroom.staff ? "assigned" : "summaryUnassigned"),
  });
  if (state.prepare || state.archive) rows.push({
    icon: Shirt, label: state.archive ? "edition.unclaimed" : "wardrobe",
    info: state.archive ? number(data?.cloakroom.storedItems) : data && t(setup ? "setup" : "configured"),
    run: state.archive && onUnclaimed ? onUnclaimed : () => open("wardrobe"),
  });
  if (state.canPrepare) rows.push(
    { icon: CloudDownload, label: "offline", run: () => open("offline"),
      info: prepared == null ? undefined : t(prepared ? "prepared" : "hub.prepare") },
    { icon: Clock3, label: "edition.scanning", info: t("edition.later") },
  );
  if (state.live && setup && onLive) rows.push({ icon: LayoutGrid, label: "edition.dashboard", run: onLive });
  if (wide) rows.push({ icon: Settings2, label: "manageEvent", run: () => open("event") });
  const note = state.canPrepare ? "edition.download" : state.archive && state.internal ? "edition.closed" : undefined;
  return <ScrollView {...studioScrollProps} testID={state.archive ? "flow-edition-archive" : "flow-edition"}
    bounces={false} showsVerticalScrollIndicator={false}
    contentContainerStyle={{ flexGrow: 1, paddingTop: top, paddingHorizontal: pad, paddingBottom: Math.max(40, inset + 6) }}>
    <MobileEventNav page="summary" />
    <View style={[s.body, wide && s.wide, desktop && { gap: 22 }]}>
      <View style={wide && s.column}>
        <EventSummary event={event} data={data} onTickets={state.canInspectTickets ? onTickets : undefined}
          header={<EditionToolbar {...props} />} />
      </View>
      <View style={wide ? s.column : s.controls}>
        <View style={profilePanel}>
          {rows.map(({ icon, label, info, run }, index) =>
            <ProfileSettingsRow key={label} testID={"flow-edition-" + label} separator={index > 0} compact={narrow}
              icon={icon} tileColor={c.pink} title={t(label)} value={info} onPress={run}
              trailing={run ? undefined : <View style={s.chevronSpace} />} />)}
        </View>
        {note && <Text style={[s.note, { marginTop: 16 }]}>{t(note)}</Text>}
        {retry && <MotionPressable accessibilityRole="button" onPress={retry} testID="flow-edition-retry" style={s.retry}>
          <Text style={s.note}>{t("opsError")} · {t("retry")}</Text>
        </MotionPressable>}
        <View style={{ flexGrow: wide ? 0 : 1, minHeight: 16 }} />
        <View style={{ gap: 10, flexDirection: narrow ? "column" : "row" }}>
          {state.canScan && <FlowButton squircle id="flow-edition-scan" stacked={narrow} icon={ScanLine} label={t("scan")} onPress={() => open("scanner")} />}
          {(state.live || state.prepare && !state.internal) && <FlowButton squircle id="flow-edition-wardrobe" stacked={narrow}
            icon={Shirt} label={t(setup ? "edition.configure" : "wardrobe")} light={state.canScan} onPress={() => open("wardrobe")} />}
          {state.canPrepare && <FlowButton id="flow-edition-prepare" stacked={narrow} icon={CloudDownload}
            label={t(prepared ? "offline" : "edition.device")} onPress={() => open("offline")} />}
          {state.canUseTemplate && onTemplate && <FlowButton id="flow-edition-template" stacked={narrow}
            icon={Copy} label={t("edition.template")} onPress={onTemplate} />}
          {state.draft && state.editable && <FlowButton id="flow-edition-edit-draft" stacked={narrow}
            icon={Pencil} label={t("resumeAction")} onPress={() => open("edit")} />}
        </View>
      </View>
    </View>
  </ScrollView>;
}

export function FlowEdition(props: Props) {
  const { event, active = true, exit } = props;
  const { user } = useAuth("account");
  const { t } = useFlowText();
  const { pad, top } = useFlowLayout();
  const now = useEventClock(event);
  const state = studioEdition(event, now);
  const owner = user?.id === event.organizerId && (user?.role === "organizer" || user?.role === "admin");
  const query = useOperations(event.id, active && owner, state.live, state.live && state.internal ? "summary" : undefined);
  // A missing statistics route does not establish access to the event itself.
  // Confirm it with the authenticated detail endpoint before showing a fallback.
  const check = useQuery({
    queryKey: ["studio-event-access", user?.id, user?.role, event.id],
    enabled: active && owner && query.missing,
    retry: false, gcTime: 0, refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      const verified = await dashboardApi.event(event.id, signal);
      if (!verified?.id || !verified.organizerId) throw new Error("INVALID_STUDIO_EDITION");
      return verified;
    },
  });
  const back = useStudioBack(active, exit);
  const data = query.data?.eventId === event.id ? query.data : undefined;
  const verify = owner && query.missing;
  const Content = props.content ?? EditionContent;
  const denied = !owner || query.denied || (verify && (accessLost(check.error) ||
    !!check.data && (check.data.organizerId !== user?.id || check.data.id !== event.id)));
  return <StudioBackBoundary {...back} enabled={active}>
    <View key={event.id} style={{ flex: 1, backgroundColor: "#09090B" }}>
      {verify && check.isPending ? <Loading /> :
      verify && check.isError && !denied ? <View style={{ padding: pad, paddingTop: top, gap: 18 }}>
        <FlowBack onPress={exit} />
        <MotionPressable accessibilityRole="button" onPress={() => void check.refetch()}>
          <Text style={s.note}>{t("loadError")} · {t("retry")}</Text>
        </MotionPressable>
      </View> : denied ? <View testID="flow-edition-denied" style={{ padding: pad, paddingTop: top, gap: 18 }}>
        <FlowBack onPress={exit} /><Text style={s.note}>{t("edition.denied")}</Text>
      </View> : <Content {...props} event={verify && check.data ? check.data : event} data={data}
        state={verify && check.data ? studioEdition(check.data, now) : state} now={now}
        refreshOperations={() => void query.refetch()}
        retry={query.isError ? () => void query.refetch() : undefined} />}
    </View>
  </StudioBackBoundary>;
}

const s = StyleSheet.create({
  body: { flexGrow: 1, gap: 19 },
  wide: { flexDirection: "row", alignItems: "flex-start", gap: 16 },
  column: { flex: 1, minWidth: 0 },
  controls: { flexGrow: 1 },
  chevronSpace: { width: 16 },
  toolbar: { flexDirection: "row", alignItems: "center", flex: 1, minHeight: 44, borderRadius: 24,
    backgroundColor: "#25252B", borderColor: c.line, borderWidth: 1 },
  shortcut: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 42, minWidth: 44, flexGrow: 1,
    flexShrink: 1, justifyContent: "center", paddingHorizontal: 6 },
  shortcutText: { color: c.ink, fontWeight: "500", fontSize: 13, letterSpacing: -.36, flexShrink: 1 },
  rule: { width: 1, height: 16, backgroundColor: c.line },
  status: { fontSize: 13, fontWeight: "600", flexShrink: 1, color: c.muted },
  note: { color: c.muted, fontSize: 14, lineHeight: 19 },
  retry: { minHeight: 44, justifyContent: "center" },
});
