import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  CalendarDays, ChartSpline, ChevronRight, Clock3, CloudDownload, Copy, Files, History,
  LayoutGrid, Megaphone, Package, Pencil, ReceiptText, ScanLine, Settings2, Share2,
  Shirt, Tickets, UsersRound, type LucideIcon,
} from "lucide-react-native";
import { dashboardEventCapabilities, dashboardEventStatus, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import { studioScanChart, type StudioOperations } from "@packages/app-core/studio/operations";
import { useAuth } from "../auth/AuthProvider";
import { useEventClock } from "../data/useEventClock";
import type { DashboardEvent } from "../dashboard/data";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { usePreferences } from "../usePreferences";
import { EventImage } from "../ui/common";
import { GlassPressable } from "../ui/GlassPressable";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { FlowBack, FlowButton, PosterTitle, useFlowText } from "./FlowControls";
import { Meter } from "./FlowHome";
import { formatAmount } from "./FlowMetrics";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { useOperations } from "./useOperations";

type Props = {
  event: DashboardEvent;
  active?: boolean;
  prepared?: boolean;
  dock?: React.ReactNode;
  exit(): void;
  open(page: "edit" | "promotions" | "scanner" | "scans" | "wardrobe" | "social" | "offline" | "team" | "finance" | "event"): void;
  onTickets?(): void;
  onTemplate?(): void;
  onLive?(): void;
  onCloakroomTeam?(): void;
  onUnclaimed?(): void;
};

function editionStats(event: DashboardEvent, data?: StudioOperations) {
  const fallback = studioEventMetrics(event);
  const external = !!event.externalTicketUrl?.trim();
  const sold = external ? undefined : data?.totalTicketsSold ?? fallback.sold;
  const scanned = external ? undefined : data?.scans.totalScanned ?? fallback.scanned;
  const revenue = external ? undefined : data ? data.totalRevenueBani == null ? undefined : data.totalRevenueBani / 100 : fallback.revenue;
  // Per-tier inventory includes active checkout holds. Issued tickets alone cannot tell us the available stock.
  const { capacity } = fallback;
  const held = event.ticketTypes?.reduce((sum, type) => sum + (type.ticketsSold ?? NaN), 0);
  const available = capacity != null && Number.isSafeInteger(held) && held >= (sold ?? 0)
    ? Math.max(0, capacity - held) : undefined;
  return { external, sold, scanned, revenue, capacity, available };
}

type Details = Props & {
  data?: StudioOperations;
  state: ReturnType<typeof dashboardEventCapabilities>;
  stats: ReturnType<typeof editionStats>;
  day: string;
  time: string;
  status: string;
  retry?: () => void;
};

type Row = { label: string; icon: LucideIcon; info?: string; run?: () => void; current?: boolean };

function Actions({ rows, archive, sidebar }: { rows: Row[]; archive?: boolean; sidebar?: boolean }) {
  const { wide, desktop } = useFlowLayout();
  const { t } = useFlowText();
  const large = wide && !archive;
  const height = sidebar ? 76 : archive ? wide && !desktop ? 57 : 64 : large ? desktop ? 98 : 88 : 60;
  return <View style={[s.rows, archive && { backgroundColor: c.panel }]}>
    {rows.map(({ icon: Icon, label, info, run, current }, i) => {
      const body = <View style={[s.line, current && { backgroundColor: "#47172B" }, {
        paddingLeft: large ? 21 : 15, gap: large ? 18 : archive ? 15 : 12,
      }]}>
        <Icon color={current ? "#FF7996" : c.pink} size={large ? 24 : 20} strokeWidth={1.8} />
        <View style={[s.line, { flex: 1, gap: 9, paddingRight: large ? 18 : 13,
          minHeight: height - (i === 0 || i === rows.length - 1 ? 1 : 0), paddingVertical: 9,
          borderTopWidth: i ? 1 : 0, borderColor: "#FBFBFC17" }]}>
          <Text style={[s.rowLabel, large && s.largeLabel, current && { color: "#FF7996" }]}>{t(label)}</Text>
          {!!info && <Text style={[s.note, { textAlign: "right", maxWidth: "48%" }, large && { fontSize: 16 }]}>{info}</Text>}
          {(run || current) && <ChevronRight color="#8D8D98" size={large ? 19 : 17} />}
        </View>
      </View>;
      return run ? <MotionPressable key={label} testID={"flow-edition-" + label} accessibilityRole="button"
        onPress={run}>{body}</MotionPressable> : <View key={label} accessibilityState={{ selected: current }}>{body}</View>;
    })}
  </View>;
}

function Shortcut({ edit, header, open }: { edit?: boolean; header?: boolean; open: Props["open"] }) {
  const { wide } = useFlowLayout();
  const { t } = useFlowText();
  const Icon = edit ? Pencil : header ? Settings2 : Megaphone;
  const target = edit ? "edit" : header ? "event" : "promotions";
  return <GlassPressable accessibilityRole="button" testID={"flow-edition-" + target}
    hitSlop={header ? 5 : undefined} onPress={() => open(target)}
    style={[s.line, s.pill, {
      minHeight: header ? wide ? 46 : 34 : wide ? 48 : 44,
      minWidth: header ? wide ? 143 : 106 : wide ? edit ? 140 : 126 : edit ? 105 : 94,
      backgroundColor: header ? "#202025" : "#15151BF0",
    }]}>
    <Icon color={c.ink} size={wide ? 19 : 15} />
    <Text style={[s.pillText, wide && { fontSize: 16 }]}>{t(edit ? "edition.edit" : header ? "manage" : "edition.promote")}</Text>
  </GlassPressable>;
}

function Cover({ details, earlyEdit }: { details: Details; earlyEdit: boolean }) {
  const { event, open, state, exit, day, time, status } = details;
  const { wide, desktop, width, height, top, pad } = useFlowLayout();
  const location = event.locationName || event.city;
  const titleSize = Math.min(desktop ? 90 : wide ? 78 : Math.min(width * .16, 62),
    Math.max(34, (wide ? 90 : 62) * Math.sqrt(15 / Math.max(1, event.title.length))));
  return <View testID="flow-edition-cover" style={[s.cover, {
    minHeight: wide ? Math.max(338, Math.round(height * (desktop ? .547 : .546))) : top + 233,
    paddingTop: wide ? 16 : top + 6, paddingBottom: wide ? 29 : 24,
    paddingHorizontal: wide ? 16 : pad, borderRadius: wide ? 28 : 0,
  }]}>
    <EventImage style={StyleSheet.absoluteFill} uri={event.bannerUrl} fadeIn={false} fallback="neutral" />
    <LinearGradient style={StyleSheet.absoluteFill} colors={["#07070940", "#0707090A", "#070709CA", c.bg]} locations={[0, .35, .89, 1]} />
    <View style={[s.line, { gap: wide ? 10 : 6, flexWrap: "wrap" }]}>
      <FlowBack onPress={exit} />
      {earlyEdit && state.editable && <Shortcut edit open={open} />}
      {state.editable && event.status === "published" && <Shortcut open={open} />}
      <View style={[s.line, s.badge]}>
        {state.live && <View style={s.dot} />}
        <Text style={s.badgeText}>{status}</Text>
      </View>
    </View>
    <View style={{ paddingHorizontal: wide ? 10 : 0, gap: wide ? desktop ? 15 : 28 : 12 }}>
      <PosterTitle title={event.title} size={titleSize} />
      <Text style={[s.meta, wide && { fontSize: 18, lineHeight: 23 }]}>{[location, day, time].filter(Boolean).join("    ·    ")}</Text>
    </View>
  </View>;
}

function Sales({ data, state, stats, time }: Details) {
  const { t, language } = useFlowText();
  const { wide, desktop, width } = useFlowLayout();
  const { capacity, sold, revenue, available, scanned, external } = stats;
  const num = (n?: number) => formatAmount(n, language);
  const live = state.live;
  const scale = desktop ? 38 : wide ? Math.min(31, width * .026) : Math.min(25, width * .064);
  const recent = live && data ? studioScanChart(data).total : undefined;
  const values = [
    { label: "edition.sold", text: num(sold) + (capacity ? " / " + num(capacity) : ""), ratio: .36 },
    { label: live ? "admitted" : "edition.available", text: num(live ? scanned : available), ratio: wide ? .33 : .31 },
    { label: "revenue", text: num(revenue), ratio: wide ? .31 : .33 },
  ];
  return <View testID="flow-edition-sales" style={wide ? [s.summary, { minHeight: desktop ? 360 : 312 }] : { marginTop: 11 }}>
    {external ? <Text style={s.note}>{t("edition.external")}</Text> : <>
      <View style={[s.line, { alignItems: "flex-start" }]}>
        {values.map(({ label, text, ratio }, i) => {
          const size = i === 0 ? scale * (wide ? .94 : .88) : scale;
          return <View key={label} style={{ flex: ratio, gap: wide ? 17 : 7 }}>
            <Text style={[s.note, wide && { fontSize: 16, lineHeight: 20 }]}>{t(label)}</Text>
            <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 5 }}>
              <Text style={[s.number, { fontSize: size, lineHeight: Math.round(scale * 1.26), letterSpacing: -size * .052 }]}>{text}</Text>
              {i === 2 && revenue != null && <Text style={{ color: c.ink, fontWeight: "600", fontSize: wide ? 14 : 11, letterSpacing: -.4 }}>RON</Text>}
            </View>
          </View>;
        })}
      </View>
      {capacity != null && sold != null && <View style={{ marginTop: desktop ? 37 : wide ? 25 : 19 }}>
        <Meter value={sold} max={capacity} />
      </View>}
      {wide && <View style={{ marginTop: 37, gap: 22 }}>
        <View style={[s.line, { justifyContent: "space-between", flexWrap: "wrap", gap: 7 }]}>
          {available != null && <Text style={s.summaryText}>{t("edition.availableTickets", { count: available })}</Text>}
          {!!capacity && sold != null && <Text style={[s.note, { fontSize: 17 }]}>{Math.round(sold / capacity * 100)}% {t("filter.sold")}</Text>}
        </View>
        {(live ? recent != null : !!time) && <View style={[s.line, s.footnote]}>
          {live ? <ScanLine size={21} color={c.pink} /> : <CalendarDays size={21} color={c.pink} />}
          <Text style={s.summaryText}>{live ? t("edition.entries", { count: recent! }) : t("edition.doors", { time })}</Text>
        </View>}
      </View>}
    </>}
  </View>;
}

function Retry({ retry }: Pick<Details, "retry">) {
  const { t } = useFlowText();
  return retry ? <MotionPressable onPress={retry} accessibilityRole="button" testID="flow-edition-retry"
    style={{ minHeight: 44, justifyContent: "center" }}>
    <Text style={s.note}>{t("opsError")} · {t("retry")}</Text>
  </MotionPressable> : null;
}

function CurrentEdition(details: Details) {
  const { event, open, onTickets, state, data, stats, prepared, onCloakroomTeam, onLive } = details;
  const { t, language } = useFlowText();
  const { wide, desktop, width, pad, height, inset, top } = useFlowLayout();
  const { live } = state;
  const { external, sold, scanned } = stats;
  const setup = live && data?.cloakroom.zones === 0;
  const earlyEdit = !live || setup;
  const num = (n: number) => formatAmount(n, language);
  const attribution = data?.social.attributedTickets;
  const rows: Row[] = [];
  if (live) {
    if (!setup && !external && onTickets) rows.push({ icon: Tickets, label: "edition.ticketList", run: onTickets,
      info: sold != null ? num(sold) + " " + t("filter.sold") : undefined });
    if (!external) rows.push({ icon: ScanLine, label: "edition.report", run: () => open("scans"),
      info: scanned != null ? num(scanned) + " " + t("filter.scanned") : undefined });
    rows.push({ icon: setup ? UsersRound : Share2, label: setup ? "edition.via" : "social", run: () => open("social"),
      info: attribution != null ? num(attribution) + " " + t("tickets") : undefined });
    if (setup) {
      rows.push({ icon: Shirt, label: "wardrobe", info: t("setup"), run: () => open("wardrobe") },
        { icon: UsersRound, label: "edition.crew", info: data.cloakroom.staff ? num(data.cloakroom.staff) : t("edition.addStaff"),
          run: onCloakroomTeam ?? (() => open("wardrobe")) });
      if (onLive) rows.push({ icon: LayoutGrid, label: "edition.dashboard", info: event.title, run: onLive });
    } else {
      rows.push({ icon: UsersRound, label: "edition.team", info: t("edition.staff"), run: () => open("team") },
        { icon: Settings2, label: "manageEvent", run: () => open("event") });
    }
  } else {
    rows.push({ icon: UsersRound, label: "team", run: () => open("team"), info: data && t(data.scans.staff ? "assigned" : "setup") },
      { icon: Shirt, label: "wardrobe", run: () => open("wardrobe"), info: data && t(data.cloakroom.zones ? "configured" : "setup") });
    if (!external) rows.push({ icon: CloudDownload, label: "offline", run: () => open("offline"),
      info: prepared == null ? undefined : t(prepared ? "prepared" : "hub.prepare") },
      { icon: Clock3, label: "edition.scanning", info: t("edition.later") });
  }
  const frame = wide ? Math.max(pad, top - (desktop ? 6 : 2), inset) : 0;
  const heightFloor = height - (wide ? frame * 2 : Math.max(inset + 8, 28));
  return <ScrollView testID="flow-edition" showsVerticalScrollIndicator={false} contentContainerStyle={{
    paddingHorizontal: wide ? pad : 0, paddingTop: frame, paddingBottom: wide ? frame : Math.max(inset + 8, 28),
  }}>
    <View style={{ minHeight: heightFloor, flexDirection: wide ? "row" : "column", gap: wide ? desktop ? 26 : 22 : 23 }}>
      <View style={wide && { width: "50.45%", gap: 19 }}>
        <Cover details={details} earlyEdit={earlyEdit} />
        <View style={wide ? { flexGrow: 1 } : { paddingHorizontal: pad }}><Sales {...details} /></View>
      </View>
      <View style={wide ? s.panel : { flexGrow: 1, paddingHorizontal: pad }}>
        <View style={[s.line, { gap: width < 360 ? 5 : 10, marginBottom: wide ? desktop ? 52 : 34 : 10 }]}>
          <Text accessibilityRole="header" style={[s.heading, wide && s.wideHeading, width < 360 && { fontSize: 18 }]}>
            {t(live ? "edition.overview" : "ready")}
          </Text>
          <Shortcut header edit={!earlyEdit} open={open} />
        </View>
        <Actions rows={rows} />
        {!live && !external && <Text style={[s.note, { marginTop: 19, fontSize: wide ? 16 : 13.5, lineHeight: wide ? 21 : 18 }]}>
          {t("edition.download")}
        </Text>}
        <Retry retry={details.retry} />
        <View style={{ flexGrow: 1, minHeight: 19 }} />
        <View style={[s.line, { gap: 12 }]}>
          {live ? <>
            {!external && <FlowButton id="flow-edition-scan" icon={ScanLine} label={t("scan")} wide={wide} onPress={() => open("scanner")} />}
            <FlowButton id="flow-edition-wardrobe" icon={Shirt} label={t(setup ? "edition.configure" : "wardrobe")}
              light wide={wide} onPress={() => open("wardrobe")} />
          </> : external ? <FlowButton id="flow-edition-wardrobe" icon={Shirt} label={t("wardrobe")} wide={wide} onPress={() => open("wardrobe")} /> :
            <FlowButton id="flow-edition-prepare" icon={CloudDownload} wide={wide} label={t(prepared ? "offline" : "edition.device")} onPress={() => open("offline")} />}
        </View>
      </View>
    </View>
  </ScrollView>;
}

function Archive(details: Details) {
  const { event, state, stats, open, exit, day, status, data, onUnclaimed, onTemplate, dock } = details;
  const { wide, desktop, pad, top, bottom, height, inset } = useFlowLayout();
  const { t, language } = useFlowText();
  const location = event.locationName || event.city;
  const num = (n?: number) => formatAmount(n, language);
  const template = state.canUseTemplate ? onTemplate : undefined;
  const rows: Row[] = [];
  if (state.past && !stats.external) rows.push({ icon: History, label: "edition.history", info: num(stats.scanned), run: () => open("scans") });
  if (state.past) rows.push({
    icon: Shirt, label: "edition.unclaimed", info: data ? num(data.cloakroom.storedItems) : "—", run: onUnclaimed ?? (() => open("wardrobe")),
  });
  if (stats.revenue != null) rows.push({ icon: ReceiptText, label: "revenue", info: num(stats.revenue) + " RON" });
  const menu: Row[] = [{ label: "edition.results", icon: ChartSpline, current: true },
    ...rows.filter(row => row.run).map(row => ({ ...row, info: undefined, icon: row.icon === Shirt ? Package : row.icon }))];
  if (template) menu.push({ icon: Files, label: "edition.template", run: template });
  const offset = wide && !desktop ? Math.max(top - 6, 8) : top;
  const foot = wide ? bottom + (desktop ? 36 : 10) : inset + 6;
  return <>
    <ScrollView testID="flow-edition-archive" showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: pad, paddingTop: offset, paddingBottom: foot }}>
      <View style={{ flexDirection: wide ? "row" : "column", minHeight: height - offset - foot, gap: desktop ? 26 : 22 }}>
        {wide && <View style={{ width: desktop ? "52.53%" : "51%", gap: 25 }}>
          <View style={[s.cover, { borderRadius: 28, padding: 9, minHeight: desktop ? 382 : 303 }]}>
            <EventImage style={StyleSheet.absoluteFill} uri={event.bannerUrl} fallback="neutral" fadeIn={false} />
            <LinearGradient style={StyleSheet.absoluteFill} colors={["#0707090A", "#07070918", c.bg]} locations={[0, .36, 1]} />
            <FlowBack onPress={exit} />
            <View style={{ padding: 17, gap: 11 }}>
              <PosterTitle title={event.title} size={79} />
              <Text style={s.meta}>{[location, day, status].filter(Boolean).join("   ·   ")}</Text>
            </View>
          </View>
          <Actions rows={menu} archive sidebar />
        </View>}
        <View style={wide ? [s.panel, { paddingHorizontal: desktop ? 25 : 21, paddingTop: desktop ? 12 : 8, paddingBottom: 15 }] : { flexGrow: 1 }}>
          <View style={[s.line, { gap: 12, marginTop: wide ? 0 : 6, marginBottom: 34 }]}>
            {!wide && <FlowBack onPress={exit} />}
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={[s.heading, { flex: undefined, fontSize: 24, lineHeight: 30 }]}>{t("edition.results")}</Text>
              <Text style={s.note}>{state.past && !state.cancelled ? t("edition.complete") : status}</Text>
            </View>
          </View>
          <View style={[s.cover, { borderRadius: 22, minHeight: wide && !desktop ? 146 : 162, justifyContent: "flex-end", padding: 16, paddingBottom: 28, gap: 4 }]}>
            <EventImage style={StyleSheet.absoluteFill} uri={event.bannerUrl} fallback="neutral" fadeIn={false} />
            <LinearGradient style={StyleSheet.absoluteFill} colors={["#0707094D", "#07070955", c.bg]} />
            <Text style={s.archiveTitle}>{event.title}</Text>
            <Text style={s.meta}>{[day, location].filter(Boolean).join("  ·  ")}</Text>
          </View>
          {!stats.external && <View style={[s.line, { marginTop: 25, marginBottom: wide && !desktop ? 37 : 55 }]}>
            {[{ key: "sold", count: stats.sold }, { key: "admitted", count: stats.scanned }].map(({ key, count }) =>
              <View key={key} style={{ flex: 1, gap: 5 }}>
                <Text style={s.note}>{t(key)}</Text><Text style={s.number}>{num(count)}</Text>
              </View>)}
          </View>}
          {rows.length > 0 && <Actions archive rows={rows} />}
          <Retry retry={details.retry} />
          {state.past && !stats.external && <Text style={[s.note, { marginTop: 30, maxWidth: 350, fontSize: 14, lineHeight: 18 }]}>{t("edition.closed")}</Text>}
          <View style={{ flexGrow: 1, minHeight: 24 }} />
          {template && <View style={[s.line, { paddingTop: 16, borderTopWidth: 1, borderColor: c.line }]}>
            <FlowButton id="flow-edition-template" icon={Copy} label={t("edition.template")} onPress={template} />
          </View>}
        </View>
      </View>
    </ScrollView>
    {wide && dock}
  </>;
}

export function FlowEdition(props: Props) {
  const { event, active = true, exit } = props;
  const { user } = useAuth("account");
  const { language, t } = useFlowText();
  const { copy } = usePreferences("copy");
  const { pad, top } = useFlowLayout();
  const now = useEventClock(event);
  const state = dashboardEventCapabilities(event, now);
  const owner = user?.id === event.organizerId && (user?.role === "organizer" || user?.role === "admin");
  const query = useOperations(event.id, active && owner, state.live);
  const back = useStudioBack(active, exit);
  const data = query.data?.eventId === event.id ? query.data : undefined;
  const start = new Date(event.startTime);
  const valid = Number.isFinite(start.getTime());
  const day = valid ? start.toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB",
    { timeZone: DISCOVERY_TIME_ZONE, day: "numeric", month: "short" }) : "";
  const time = valid ? start.toLocaleTimeString("en-GB", { timeZone: DISCOVERY_TIME_ZONE, hour: "2-digit", minute: "2-digit" }) : "";
  const status = state.live ? t("live") : event.status === "published" && !state.past ? t("filter.upcoming") : copy(dashboardEventStatus(event, now));
  const details: Details = { ...props, day, time, status, state, data, stats: editionStats(event, data),
    retry: query.isError ? () => void query.refetch() : undefined };
  const archive = state.past || state.cancelled;
  return <StudioBackBoundary {...back} enabled={active}>
    <View key={event.id} style={{ flex: 1, backgroundColor: c.bg }}>
      {!owner || query.denied ? <View style={{ padding: pad, paddingTop: top, gap: 18 }}>
        <FlowBack onPress={exit} /><Text style={s.note}>{t("edition.denied")}</Text>
      </View> : archive ? <Archive {...details} /> :
        state.cancellationPending || !["published", "scheduled"].includes(event.status) ?
          <View style={{ padding: pad, paddingTop: top, gap: 18 }}>
            <FlowBack onPress={exit} /><Text style={s.archiveTitle}>{event.title}</Text><Text style={s.meta}>{status}</Text>
            <View style={s.line}><FlowButton id="flow-edition-event" icon={Settings2} label={t("manageEvent")} onPress={() => props.open("event")} /></View>
          </View> : <CurrentEdition {...details} />}
    </View>
  </StudioBackBoundary>;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  cover: { overflow: "hidden", justifyContent: "space-between", gap: 16, borderCurve: "continuous" },
  meta: { color: c.ink, fontSize: 15, lineHeight: 19, letterSpacing: -.24 },
  pill: { justifyContent: "center", gap: 7, borderWidth: 1, borderColor: "#FBFBFC29",
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 28, flexShrink: 1 },
  pillText: { color: c.ink, fontWeight: "600", fontSize: 13, letterSpacing: -.36, flexShrink: 1 },
  badge: { borderWidth: 1, borderColor: "#FBFBFC1F", borderRadius: 20, backgroundColor: "#0A0A11C2",
    paddingHorizontal: 12, minHeight: 29, marginLeft: "auto", gap: 7, flexShrink: 1 },
  badgeText: { color: c.ink, fontWeight: "600", fontSize: 11.5, lineHeight: 15, letterSpacing: -.17, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#FF3663" },
  summary: { backgroundColor: "#16161B", borderColor: "#FBFBFC14", borderWidth: 1, borderRadius: 23,
    borderCurve: "continuous", paddingHorizontal: 24, paddingVertical: 23, flexGrow: 1 },
  number: { color: c.ink, fontWeight: "600", fontSize: 24, lineHeight: 30, letterSpacing: -.84 },
  summaryText: { color: c.ink, fontWeight: "600", fontSize: 18, lineHeight: 23, letterSpacing: -.63, flexShrink: 1 },
  footnote: { paddingTop: 21, gap: 15, borderColor: c.line, borderTopWidth: 1 },
  panel: { flex: 1, backgroundColor: "#111114", borderRadius: 27, borderCurve: "continuous", borderWidth: 1,
    borderColor: "#FBFBFC14", paddingHorizontal: 25, paddingTop: 23, paddingBottom: 26 },
  heading: { color: c.ink, fontWeight: "700", fontSize: 21, lineHeight: 27, letterSpacing: -.92, flex: 1 },
  wideHeading: { fontSize: 30, lineHeight: 38, letterSpacing: -1.32 },
  archiveTitle: { color: c.ink, fontWeight: "700", fontSize: 25, lineHeight: 32, letterSpacing: -.88 },
  rows: { borderRadius: 22, borderCurve: "continuous", overflow: "hidden", borderWidth: 1, borderColor: "#FBFBFC12", backgroundColor: "#1B1B20" },
  rowLabel: { color: c.ink, fontSize: 15.5, lineHeight: 20, letterSpacing: -.54, fontWeight: "600", flex: 1 },
  largeLabel: { fontSize: 19, lineHeight: 24, letterSpacing: -.66 },
  note: { color: c.muted, fontSize: 13.5, lineHeight: 17, letterSpacing: -.21, flexShrink: 1 },
});
