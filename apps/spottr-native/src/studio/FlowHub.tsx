import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  ArrowUpRight, CalendarDays, ChevronRight, CircleUserRound, CloudDownload, Files,
  LayoutGrid, Megaphone, Pencil, Plus, ReceiptText, Settings, Settings2, Shield,
  Shirt, Ticket, UsersRound, Wallet, WalletCards, type LucideIcon,
} from "lucide-react-native";
import { studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import type { StudioHomeMode } from "@packages/app-core/studio/flow";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import type { DashboardEvent } from "../dashboard/data";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { EventImage } from "../ui/common";
import { FlowBack, PosterTitle, useFlowText } from "./FlowControls";
import { Meter } from "./FlowHome";
import { formatAmount } from "./FlowMetrics";
import { flowColors as c, useFlowLayout } from "./flowTheme";

const organize = [
  { page: "promotions", icon: Megaphone, color: c.pink },
  { page: "finance", icon: Wallet, color: c.green },
  { page: "invoicing", icon: ReceiptText, color: "#FFC66C" },
] as const;
const accountLinks = [
  { page: "profile", icon: CircleUserRound, color: c.pink },
  { page: "purchases", icon: WalletCards, color: c.green },
] as const;
type Link = (typeof organize | typeof accountLinks)[number];
type Props = {
  account: string;
  mode: StudioHomeMode;
  event?: DashboardEvent;
  live?: readonly DashboardEvent[];
  draftCount?: number;
  data?: StudioOperations;
  prepared?: boolean;
  open(page: Link["page"] | "new" | "edit" | "event"): void;
  close(): void;
  admin?(): void;
  onEvents?(): void;
  onEvent?(id: string): void;
  onTemplate?(): void;
  onPrepare?(page: "team" | "wardrobe" | "offline"): void;
};

type NavigationProps = {
  account: string;
  open(page: Link["page"]): void;
  close(): void;
  admin?(): void;
  current?: Link["page"];
  overview?(): void;
  disabled?: boolean;
  profileLayout?: boolean;
  hideBack?: boolean;
};
export function HubNavigation({ account, open, close, admin, current, overview, disabled, profileLayout, hideBack }: NavigationProps) {
  const { t } = useFlowText();
  const { desktop, wide } = useFlowLayout();
  const row = desktop ? 63 : 57;
  const links = (items: readonly Link[]) => <View style={wide ? { gap: 5 } : s.group}>
    {items.map(({ page, icon, color }, i) => {
      const Icon = wide && page === "profile" ? Settings : icon;
      const selected = wide && page === current;
      return <MotionPressable key={page} testID={"flow-hub-" + page} accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled}
        style={[s.line, wide ? { paddingHorizontal: 18, gap: 16, minHeight: row } : { gap: 14, paddingHorizontal: 15 }, selected && s.highlight]}
        onPress={() => open(page)}>
        <Icon size={20} color={selected ? c.pink : wide ? c.muted : color} strokeWidth={1.8} />
        {wide ? <Text style={[s.nav, selected && { color: c.ink, fontWeight: "600" }]}>{t("hub." + page)}</Text> :
          <View style={[s.line, { flex: 1, gap: 6, minHeight: (items === organize ? 65 : 67) - (i === 0 || i === items.length - 1 ? 1 : 0),
            paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderColor: c.line }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.label}>{t("hub." + page)}</Text>
              <Text style={s.hint}>{t("hub." + page + "Hint")}</Text>
            </View>
            <ChevronRight size={16} color="#878795" />
          </View>}
        {selected && <View style={s.dot} />}
      </MotionPressable>;
    })}
  </View>;
  return <>
    {!wide && <Text style={s.mobileTitle} accessibilityRole="header">{t("studio")}</Text>}
    <View style={[s.line, wide && s.user, !!current && !profileLayout && !hideBack && { paddingLeft: 0, gap: 22 }]}>
      {current && !profileLayout && !hideBack && <FlowBack onPress={close} />}
      <MotionPressable accessibilityRole="button" disabled={disabled} onPress={() => open("profile")} testID="flow-hub-user"
        style={[s.line, { gap: 14, flex: 1 }]}>
        <View style={[s.avatar, wide && s.wideAvatar]}><Text style={s.initials}>{account.slice(0, 2)}</Text></View>
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={[s.name, wide && { fontSize: 20, lineHeight: 25 }]}>{account}</Text>
          <Text style={s.secondary}>{t("organizer")}</Text>
        </View>
      </MotionPressable>
    </View>
    <Text accessibilityRole="header" style={wide ? [s.section, { marginTop: desktop ? 36 : 30 }] : s.heading}>
      {t(wide ? "hub.workspace" : "hub.organize")}
    </Text>
    {wide && (current && overview ? <MotionPressable accessibilityRole="button" disabled={disabled} onPress={overview}
      style={[s.line, { minHeight: row, paddingHorizontal: 18, gap: 16, marginBottom: 5 }]}>
      <LayoutGrid color={c.muted} size={20} /><Text style={s.nav}>{t("hub.overview")}</Text>
    </MotionPressable> : <View accessibilityState={{ selected: true }} style={[s.line, s.highlight, { minHeight: row, marginBottom: 5 }]}>
      <LayoutGrid color={c.pink} size={20} />
      <Text style={[s.nav, { color: c.ink, fontWeight: "600" }]}>{t("hub.overview")}</Text>
      <View style={s.dot} />
    </View>)}
    {links(organize)}
    <Text accessibilityRole="header" style={wide ? [s.section, { marginTop: desktop ? 22 : 15 }] :
      [s.heading, { marginTop: 37, marginBottom: 19 }]}>{t("account")}</Text>
    {links(accountLinks)}
    {admin && <MotionPressable accessibilityRole="button" disabled={disabled} onPress={admin} testID="flow-hub-admin"
      style={[s.line, { minHeight: row, gap: 16, paddingHorizontal: 18 }]}>
      <Shield color={c.muted} size={20} /><Text style={s.nav}>{t("hub.admin")}</Text>
    </MotionPressable>}
    {wide ? !profileLayout && <>
      <View style={{ flexGrow: 1, minHeight: 16 }} />
      <MotionPressable accessibilityRole="button" disabled={disabled} testID="flow-hub-actions" style={[s.line, s.actions]} onPress={() => open("profile")}>
        <CircleUserRound size={20} color={c.muted} />
        <Text style={s.nav}>{t("hub.actions")}</Text>
        <ChevronRight color={c.muted} size={16} />
      </MotionPressable>
    </> : <MotionPressable accessibilityRole="button" disabled={disabled} testID="flow-hub-close" onPress={close}
      style={[s.line, { gap: 10, minHeight: 44, marginTop: 16, alignSelf: "flex-start" }]}>
      <ArrowUpRight color={c.muted} size={19} /><Text style={s.secondary}>{t("hub.spottr")}</Text>
    </MotionPressable>}
  </>;
}

function Cover({ event, mode, account }: Pick<Props, "event" | "mode" | "account">) {
  const { t, language } = useFlowText();
  const { desktop, width } = useFlowLayout();
  const live = mode === "live";
  const minHeight = desktop ? { live: 387, upcoming: 291, draft: 338, empty: 319 } :
    { live: 334, upcoming: 251, draft: 292, empty: 275 };
  const date = event && new Date(event.startTime);
  const valid = date && Number.isFinite(date.getTime());
  const day = valid && !live && date.toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB",
    { timeZone: DISCOVERY_TIME_ZONE, day: "numeric", month: "short" });
  const time = valid && date.toLocaleTimeString("en-GB", { timeZone: DISCOVERY_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
  const info = event ? [day, event.locationName || event.city, time] : [account, t("organizer")];
  const title = event ? event.title || t("filter.noTitle") : "SPOTTR STUDIO";
  const titleSize = Math.min(72, width * .061, Math.max(34, 72 * Math.sqrt(15 / title.length)));
  return <View style={[s.cover, { minHeight: minHeight[mode] }]}>
    <EventImage style={StyleSheet.absoluteFill} uri={event?.bannerUrl} fadeIn={false} fallback={event ? "neutral" : undefined} />
    <LinearGradient style={StyleSheet.absoluteFill} colors={["#07070922", "#0707091F", "#070709EA", c.bg]} locations={[0, .35, .91, 1]} />
    {event && <View style={[s.line, s.badge]}>
      {live && <View style={s.dot} />}
      <Text style={s.badgeText}>{t(live ? "live" : mode === "draft" ? "filter.draft" : "filter.upcoming")}</Text>
    </View>}
    <View style={{ marginTop: "auto", paddingHorizontal: 3, gap: 18 }}>
      <PosterTitle title={title} size={titleSize} />
      <Text style={s.meta}>{info.filter(Boolean).join("   ·   ")}</Text>
    </View>
  </View>;
}

function LiveCards({ events, account, select }: { events: readonly DashboardEvent[]; account: string; select(id: string): void }) {
  const { t, language } = useFlowText();
  const { desktop, width } = useFlowLayout();
  const gap = desktop ? 22 : 18;
  return <View style={[s.cards, { marginHorizontal: -gap / 2 }]}>
    {events.map(item => {
      const { sold, scanned, capacity } = studioEventMetrics(item);
      return <MotionPressable key={item.id} accessibilityRole="button" testID={"flow-hub-event-" + item.id}
        onPress={() => select(item.id)} style={{ width: events.length > 1 && width >= 1050 ? "50%" : "100%", paddingHorizontal: gap / 2 }}>
        <Cover mode="live" account={account} event={item} />
        {!item.externalTicketUrl && <View style={{ paddingHorizontal: 4, paddingTop: desktop ? 26 : 22 }}>
          <View style={[s.line, { justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: desktop ? 28 : 26 }]}>
            <View style={{ gap: desktop ? 17 : 10 }}>
              <Text style={s.stat}>{t("sold")}</Text>
              <Text style={[s.value, desktop && s.large]}>{formatAmount(sold, language)}{capacity ? " / " + formatAmount(capacity, language) : ""}</Text>
            </View>
            <View style={{ gap: desktop ? 17 : 10, alignItems: "flex-end" }}>
              <Text style={s.stat}>{t("admitted")}</Text>
              <Text style={[s.value, desktop && s.large]}>{formatAmount(scanned, language)}</Text>
            </View>
          </View>
          <Meter value={sold} max={capacity} />
        </View>}
      </MotionPressable>;
    })}
  </View>;
}

type Step = { icon: LucideIcon; label: string; value?: string; run(): void };

function Checklist({ steps, tall }: { steps: Step[]; tall?: boolean }) {
  const { t } = useFlowText();
  const { desktop } = useFlowLayout();
  return <View style={[s.group, { paddingHorizontal: 15 }]}>
    {steps.map(({ icon: Icon, label, value, run }, i) => <MotionPressable key={label} accessibilityRole="button"
      testID={"flow-hub-" + label} onPress={run} style={[s.line, { gap: 14 }]}>
      <Icon color={c.pink} size={20} />
      <View style={[s.line, { flex: 1, gap: 8, minHeight: tall ? desktop ? 91 : 79 : desktop ? 70 : 61,
        borderColor: c.line, borderTopWidth: i ? 1 : 0 }]}>
        <Text style={[s.label, { flex: 1, fontSize: 16 }]}>{t(label)}</Text>
        {!!value && <Text style={s.stat}>{t(value)}</Text>}
        <ChevronRight color="#878795" size={16} />
      </View>
    </MotionPressable>)}
  </View>;
}

function Preparation({ account, data, event, mode, onTemplate, open, onPrepare, prepared }: Props) {
  const { t, language } = useFlowText();
  const { desktop } = useFlowLayout();
  const draft = mode === "draft";
  const primary = () => open(draft ? "edit" : event ? "event" : "new");
  const prepare = (page: "team" | "wardrobe" | "offline") => () => onPrepare ? onPrepare(page) : primary();
  const steps: Step[] = [
    { label: "team", icon: UsersRound, value: data && (data.scans.staff ? "assigned" : "setup"), run: prepare("team") },
    { label: "wardrobe", icon: Shirt, value: data && (data.cloakroom.zones ? "configured" : "setup"), run: prepare("wardrobe") },
  ];
  if (!event?.externalTicketUrl) steps.push({ label: "offline", icon: CloudDownload,
    value: prepared == null ? undefined : prepared ? "prepared" : "hub.prepare", run: prepare("offline") });
  const { sold, capacity } = event ? studioEventMetrics(event) : {};
  const count = data?.totalTicketsSold ?? sold;
  return <>
    <MotionPressable onPress={primary} accessibilityRole="button" testID="flow-hub-cover">
      <Cover {...{ account, mode, event }} />
    </MotionPressable>
    {!event ? <View style={{ marginTop: desktop ? 42 : 36, gap: desktop ? 32 : 25 }}>
      <Text style={s.subheading}>{t("hub.start")}</Text>
      <Text style={s.meta}>{t("hub.startHint")}</Text>
      {onTemplate && <View style={{ marginTop: desktop ? 30 : 22 }}>
        <Checklist tall steps={[{ label: "hub.template", icon: Files, run: onTemplate }]} />
      </View>}
    </View> : draft ? <View style={{ marginTop: desktop ? 32 : 26, gap: desktop ? 20 : 16 }}>
      <Text style={s.subheading}>{t("hub.before")}</Text>
      <Checklist tall steps={[
        { label: "venue", icon: CalendarDays, run: primary,
          value: event.locationName && Number.isFinite(Date.parse(event.startTime)) ? "saved" : "review" },
        { label: "access", icon: Ticket, run: primary, value: "review" },
      ]} />
    </View> : <View style={{ marginTop: desktop ? 22 : 19, gap: desktop ? 32 : 27 }}>
      {!event.externalTicketUrl && <View style={{ gap: desktop ? 25 : 19 }}>
        <View style={[s.line, { justifyContent: "space-between", gap: 10 }]}>
          <Text style={s.actionText}>{t("sold")}</Text>
          <Text style={s.actionText}>{formatAmount(count, language)}{capacity ? " / " + formatAmount(capacity, language) : ""}</Text>
        </View>
        <Meter value={count} max={capacity} />
      </View>}
      <Checklist steps={steps} />
    </View>}
  </>;
}

function Overview(props: Props) {
  const { account, event, mode, onEvent, onEvents, open } = props;
  const { t } = useFlowText();
  const { desktop } = useFlowLayout();
  const live = mode === "live", draft = mode === "draft";
  const editions = props.live?.length && onEvent ? props.live : event ? [event] : [];
  const title = live ? "hub.live" : draft ? "resumeAction" : event ? "next" : "firstAction";
  const sub = live ? t("hub.progress", { count: editions.length }) :
    draft ? t("hub.drafts", { count: props.draftCount ?? 1 }) : t(event ? "ready" : "hub.organizer");
  const Icon = draft ? Pencil : live || !event ? Plus : Settings2;
  return <View style={{ flex: 1, minWidth: 0 }}>
    <View style={{ minHeight: 96, paddingTop: 3, paddingBottom: 10 }}>
      <Text accessibilityRole="header" style={[s.title, desktop && { fontSize: 37, letterSpacing: -1.6 }]}>{t(title)}</Text>
      <Text style={[s.stat, { fontSize: 15.5, lineHeight: 20 }]}>{sub}</Text>
    </View>
    {live ? <LiveCards account={account} events={editions} select={id => onEvent ? onEvent(id) : open("event")} /> :
      <Preparation {...props} />}
    <View style={{ flexGrow: 1, minHeight: 22 }} />
    <View style={[s.line, { gap: 14, marginBottom: 6 }]}>
      {live && onEvents && <MotionPressable accessibilityRole="button" onPress={onEvents}
        testID="flow-hub-events" style={[s.action, s.all]}>
        <CalendarDays color={c.ink} size={19} /><Text style={s.actionText}>{t("hub.all")}</Text>
      </MotionPressable>}
      <MotionPressable accessibilityRole="button" testID="flow-hub-primary" style={s.action}
        onPress={() => open(draft ? "edit" : live || !event ? "new" : "event")}>
        <Icon size={19} color={c.ink} />
        <Text style={s.actionText}>{t(draft ? "resumeAction" : live ? "hub.new" : event ? "manageEvent" : "newEvent")}</Text>
      </MotionPressable>
    </View>
  </View>;
}

export function FlowHub(props: Props) {
  const { wide, desktop, top, bottom, pad, width, height } = useFlowLayout();
  const space = desktop ? 37 : 26;
  const offset = wide && !desktop ? Math.max(top - 6, 8) : top;
  const sidebar = Math.min(desktop ? 378 : 328, width * .31);
  return <ScrollView testID="flow-hub" showsVerticalScrollIndicator={false} style={{ flex: 1 }}
    contentContainerStyle={{ paddingHorizontal: pad, paddingTop: offset, paddingBottom: bottom }}>
    {wide ? <View style={{ flexDirection: "row", gap: space, minHeight: height - offset - bottom - (desktop ? 36 : 10) }}>
      <View style={{ width: sidebar, paddingBottom: 4 }}><HubNavigation {...props} /></View>
      <Overview {...props} />
    </View> : <HubNavigation {...props} />}
  </ScrollView>;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  user: { minHeight: 97, paddingLeft: 12, borderBottomWidth: 1, borderColor: "#FBFBFC17" },
  avatar: { width: 58, height: 58, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: "#232328" },
  wideAvatar: { width: 56, height: 56, backgroundColor: "#28262E", borderWidth: 1, borderColor: "#FBFBFC21" },
  initials: { color: c.ink, fontWeight: "600", fontSize: 21, letterSpacing: -.63 },
  name: { color: c.ink, fontWeight: "700", fontSize: 18, lineHeight: 23, letterSpacing: -.8 },
  secondary: { color: c.muted, fontSize: 14, lineHeight: 18, letterSpacing: -.23 },
  mobileTitle: { color: c.ink, fontSize: 29, lineHeight: 37, fontWeight: "700", letterSpacing: -1.28, marginTop: 10, marginBottom: 30 },
  heading: { color: c.ink, fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -.84, marginTop: 33, marginBottom: 15 },
  group: { backgroundColor: c.panel, borderRadius: 21, borderCurve: "continuous", borderWidth: 1, borderColor: "#FBFBFC0D" },
  label: { color: c.ink, fontSize: 15, lineHeight: 19, fontWeight: "600", letterSpacing: -.4 },
  hint: { color: c.muted, fontSize: 12, lineHeight: 15, letterSpacing: -.16 },
  section: { marginLeft: 15, marginBottom: 12, fontSize: 13, lineHeight: 17, color: c.muted, letterSpacing: -.2 },
  highlight: { gap: 16, paddingHorizontal: 17, paddingRight: 20, backgroundColor: "#33141F", borderWidth: 1,
    borderColor: "#FF326429", borderRadius: 16, borderCurve: "continuous" },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#FF3663" },
  nav: { color: "#D6D6DF", fontSize: 16, lineHeight: 20, fontWeight: "500", letterSpacing: -.35, flex: 1 },
  actions: { minHeight: 58, gap: 16, paddingHorizontal: 18, borderTopWidth: 1, borderColor: "#FBFBFC17" },
  title: { color: c.ink, fontSize: 33, lineHeight: 47, fontWeight: "700", letterSpacing: -1.42 },
  cards: { flexDirection: "row", flexWrap: "wrap", rowGap: 32 },
  cover: { overflow: "hidden", borderWidth: 1, borderColor: "#FBFBFC0F", borderRadius: 24, borderCurve: "continuous",
    paddingHorizontal: 19, paddingTop: 18, paddingBottom: 19, gap: 14 },
  badge: { alignSelf: "flex-start", gap: 7, minHeight: 29, paddingHorizontal: 12, backgroundColor: "#0A0A11C2",
    borderRadius: 20, borderWidth: 1, borderColor: "#FBFBFC1F" },
  badgeText: { color: c.ink, fontSize: 11.5, lineHeight: 15, fontWeight: "600", letterSpacing: -.17 },
  meta: { color: c.ink, fontSize: 15, lineHeight: 20, letterSpacing: -.24 },
  stat: { color: c.muted, fontSize: 15, lineHeight: 19, letterSpacing: -.24, flexShrink: 1 },
  value: { color: c.ink, fontSize: 25, lineHeight: 32, fontWeight: "600", letterSpacing: -1.1 },
  large: { fontSize: 29, lineHeight: 37, letterSpacing: -1.28 },
  subheading: { color: c.ink, fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -.9 },
  action: { flex: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center",
    minHeight: 54, borderRadius: 27, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: c.pink },
  all: { backgroundColor: "#24242A", borderWidth: 1, borderColor: "#FBFBFC14" },
  actionText: { color: c.ink, fontSize: 16, lineHeight: 20, fontWeight: "600", letterSpacing: -.4, flexShrink: 1 },
});
