import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Ellipsis, ScanLine, Share2, Shirt, UsersRound } from "lucide-react-native";
import { studioUpNext, studioDateParts, studioOverview } from "@packages/app-core/studio/flow";
import { heldPlacesLabel, studioWardrobeAvailability } from "@packages/app-core/wardrobe/flow";
import { studioScanChart } from "@packages/app-core/studio/operations";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { parseScanHistory } from "../scanner/data";
import { EventImage } from "../ui/common";
import { Text } from "../ui/Text";
import { DesktopTableRow } from "./DesktopTableRow";
import { FlowChart, formatAmount, PlaceMeter } from "./FlowMetrics";
import { FlowButton, useFlowText } from "./FlowControls";
import { OverviewProgress, type LiveProps } from "./LiveOverview";
import { useStudioDesktop } from "./useStudioDesktop";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";

function RecentAdmissions({ id, count, active, more }: { id: string; count?: number; active: boolean; more(): void }) {
  const { t } = useFlowText();
  const { user } = useAuth("account");
  const { desktop } = useFlowLayout();
  // Share the operations refresh cadence. Fetch the latest three only when the count changes.
  const history = useQuery({
    queryKey: ["studio-recent", user?.id, user?.role, id, count],
    enabled: active && !!user && !!count,
    staleTime: 15000, gcTime: 30000, retry: false,
    queryFn: async ({ signal }) => parseScanHistory(await accountApi<unknown>(
      "/dashboard/ticket-validation/events/" + encodeURIComponent(id) + "/scans?scope=all&limit=3", { signal })),
  });
  const row = (type: string, actor: string, time: string, key?: string) =>
    <View key={key} style={[s.line, { gap: 12, minHeight: key ? desktop ? 49 : 43 : 38 }, !!key && s.divider]}>
      <Text style={[s.cell, key ? { color: c.ink } : s.column]}>{type}</Text>
      <Text style={[s.cell, !key && s.column]}>{actor}</Text>
      <Text style={[s.cell, !key && s.column, { flex: .5, textAlign: "right" }]}>{time}</Text>
    </View>;
  return <View style={[s.card, { padding: desktop ? 23 : 18, paddingBottom: 6 }]}>
    <View style={[s.line, { justifyContent: "space-between", marginBottom: 8 }]}>
      <Text style={s.heading}>{t("recentAdmissions")}</Text>
      <Pressable onPress={more} hitSlop={9} accessibilityRole="button" testID="flow-recent-all">
        <Text style={s.link}>{t("seeAll")}</Text>
      </Pressable>
    </View>
    {history.isError ? <Pressable onPress={() => void history.refetch()} style={s.empty} accessibilityRole="button">
      <Text style={s.note}>{t("loadError")} · {t("retry")}</Text>
    </Pressable> : count && history.data?.scans?.length ? <>
      {row(t("ticketColumn"), t("validatedBy"), t("latestTime"))}
      {history.data.scans.slice(0, 3).map(scan =>
        row(scan.ticketType, scan.scannedBy.name || "—", studioDateParts(scan.validatedAt, "en").time, scan.ticketId))}
    </> : <Text style={[s.note, s.empty]}>{history.isFetching && count ? "…" : t("noScans")}</Text>}
  </View>;
}

export function WideOverview({ event, upcoming, onEvent, onEvents, data, switcher, open, error, retry, active, preparation }: LiveProps & {
  preparation?: { mode: "draft" | "upcoming"; action: React.ReactNode; content: React.ReactNode };
}) {
  const draft = preparation?.mode === "draft";
  const { desktop, top, width, inset } = useFlowLayout();
  const { t, language } = useFlowText();
  const { sold, capacity, scanned, eligible, revenue } = studioOverview(event, data);
  const internal = !event.externalTicketUrl?.trim();
  const desk = data?.cloakroom;
  const wardrobe = studioWardrobeAvailability(desk, language === "ro");
  const { day, month, time } = studioDateParts(event.startTime, language);
  const compact = width <= 940;
  const studio = useStudioDesktop();
  const opening = studio && internal && !!data && scanned === 0;
  const next = opening || (studio && !internal) ? studioUpNext(upcoming,event.id).slice(0,3) : [];
  const gap = studio ? Math.min(22,Math.max(12,width*.0152)) : desktop ? 22 : compact ? 10 : 16;
  const padding = studio ? Math.max(gap,14) : desktop ? 23 : compact ? 12 : 18;
  const edge = studio ? Math.min(44,Math.max(22,width*.025)) : desktop ? 36 : 24;
  const steps = Math.min(desk?.capacity ?? 0, 22);
  const amount = (n?: number) => formatAmount(n, language);
  const stat = (label: string, value: number | undefined, target: "event" | "social" | "scans", max?: number) =>
    <Pressable key={label} testID={"flow-stat-" + target} accessibilityRole="button" onPress={() => open(preparation ? "event" : target)}
      style={[s.card, { flex: 1, padding, paddingVertical:studio?15:padding, minHeight: studio ? 112 : desktop ? 145 : 123, gap: 4 }]}>
      <Text style={s.label}>{t(label)}</Text>
      <Text style={[s.value, { fontSize: studio ? Math.min(34,Math.max(23,width*.024)) : desktop ? 38 : compact ? 24 : 32 }]}>
        {amount(value)}<Text style={s.note}>{max ? "  / " + amount(max) : target === "social" && value != null ? "  RON" : ""}</Text>
      </Text>
      <View style={{ flexGrow: 1 }} />
      {target === "social" && data?.social.attributedRevenueBani != null ?
        <View style={[s.line, { gap: 7 }]}>
          <Share2 color="#ff3266" size={15} />
          <Text style={[s.note, { flexShrink: 1, fontSize: 13 }]}>{amount(data.social.attributedRevenueBani / 100)} RON {t("viaFriends")}</Text>
        </View> : <OverviewProgress value={value} max={max} white={target === "scans"} />}
    </Pressable>;
  const members = (count: number, target: "team" | "wardrobe") => <Pressable style={[s.line, { gap: 7 }]} hitSlop={6}
    accessibilityRole="button" onPress={() => open(target)}>
    <UsersRound size={17} color={c.muted} />
    <Text style={[s.note, { fontSize: 13 }]}>{count} {t("staff")}</Text>
  </Pressable>;
  const box = studio ? {padding,paddingVertical:14,minHeight:opening?160:201} : { padding, minHeight: desktop ? 250 : 230, paddingBottom: desktop ? 22 : 16 };
  const button = { width: studio ? 150 : desktop ? 165 : 135, minHeight: studio ? 44 : desktop ? 50 : 46, flexGrow: compact ? 1 : 0 };
  return <ScrollView {...studioScrollProps} testID={"flow-home-" + (preparation?.mode ?? "live")} style={s.screen}
    contentContainerStyle={{ paddingHorizontal: edge, paddingTop: Math.max(top - (desktop ? 11 : 3), 23), paddingBottom: Math.max(edge, inset) }}>
    <View style={[s.line, { justifyContent: "space-between", marginBottom: studio ? 22 : desktop ? 39 : 24 }]}>
      <Text accessibilityRole="header" style={[s.title, { fontSize: studio ? 30 : desktop ? 34 : 28, paddingBottom: 5 }]}>{t("overviewTitle")}</Text>
      {switcher}
    </View>
    <View style={{ flexDirection: compact ? "column" : "row", alignItems: compact ? "stretch" : "center", gap: 16, marginBottom: studio ? 22 : desktop ? 34 : 30 }}>
      <Pressable style={[s.line, { flexGrow: 1, flexShrink: 1, gap: 20 }]} testID="flow-featured" onPress={() => open(draft ? "edit" : "event")} accessibilityRole="button">
        <EventImage uri={event.bannerUrl} fallback="neutral" fadeIn={false} style={{ width: studio ? 94 : desktop ? 116 : 104, height: studio ? 70 : desktop ? 92 : 80, borderRadius: 16 }} />
        <View style={{ flex: 1, gap: 7, paddingBottom: 4 }}>
          <Text style={[s.title, { fontSize: studio ? 24 : desktop ? 30 : 26 }]}>{event.title || t("draft")}{studio && !preparation && <Text style={{fontSize:13,color:"#ff4170",fontWeight:"500",letterSpacing:-.2}}>　●  {t("live")}</Text>}</Text>
          <Text style={[s.note, { fontSize: desktop ? 15 : 13 }]}>
            {[event.locationName || event.city, day + " " + month, time].filter(Boolean).join("   ·   ")}
          </Text>
        </View>
      </Pressable>
      {preparation ? preparation.action : <View style={[s.line, { gap: 12 }]}>
        {internal && <FlowButton squircle compactStyle={button} id="flow-scan" icon={ScanLine} label={t("scan")} onPress={() => open("scanner")} />}
        <FlowButton squircle compactStyle={button} light id="flow-cloakroom" icon={Shirt} label={t("wardrobe")} onPress={() => open("wardrobe")} />
        {!studio && <Pressable accessibilityRole="button" accessibilityLabel={t("manageEvent")} testID="flow-manage" onPress={() => open("event")}
          style={[s.button, { backgroundColor: "#25252B", height: 44, width: 44 }]}><Ellipsis size={22} color={c.ink} /></Pressable>}
      </View>}
    </View>
    <View style={{ gap }}>
      {draft ? null : internal ? <View style={{ flexDirection: "row", gap }}>
        {!preparation && stat("admitted", scanned, "scans", eligible)}
        {stat("sold", sold, "event", capacity)}
        {stat("ticketRevenue", revenue, "social")}
      </View> : <Pressable accessibilityRole="button" onPress={() => open("social")}><Text style={s.note}>{t("edition.external")} · {t("social")} ›</Text></Pressable>}
      {error && <Pressable accessibilityRole="button" onPress={retry}><Text style={s.note}>{t("opsError")} · {t("retry")}</Text></Pressable>}
      {preparation ? preparation.content : <>
      <View style={{ flexDirection: compact ? "column" : "row", gap }}>
        {internal && <View style={[s.card, box, !compact && { flexGrow: 2, flexBasis: gap + 4 * padding }, { paddingBottom: studio ? 14 : desktop ? 29 : 24 }]}>
          <View style={[s.line, { justifyContent: "space-between" }]}>
            <Pressable testID="flow-scans" accessibilityRole="button" onPress={() => open("scans")} hitSlop={6}>
              <Text style={s.heading}>{t("scans")}</Text>
            </Pressable>
            {opening ? <Pressable accessibilityRole="button" onPress={() => open("offline")}><Text style={s.link}>{language === "ro" ? "Acces offline" : "Offline access"}</Text></Pressable> : !!data?.scans.staff && members(data.scans.staff, "team")}
          </View>
          {opening ? <View style={{gap:12,marginTop:24}}><Text style={[s.note,{fontSize:16}]}>{language==="ro"?"Pregătit pentru primul invitat":"Ready for the first guest"}</Text><Text style={s.note}>{language==="ro"?"Intrările apar aici pe măsură ce scanezi biletele.":"Check-ins will appear here as tickets are scanned."}</Text></View> : <>
          <Text style={[s.total, { marginTop: 8 }]}>{data ? studioScanChart(data).total : "—"}<Text style={s.note}>  {t("period")}</Text></Text>
          {data && <View style={{ marginTop: "auto" }}><FlowChart data={data} overview /></View>}</>}
        </View>}
        <View style={[s.card, box, !compact && { flex: 1 }, { justifyContent: "space-between", gap: 10 }]}>
          <Pressable style={[s.line, { justifyContent: "space-between" }]} hitSlop={6} accessibilityRole="button" onPress={() => open("wardrobe")}>
            <Text style={s.heading}>{t("wardrobe")}</Text><ChevronRight size={17} color={c.muted} />
          </Pressable>
          {desk && steps > 0 ? <>
            <Text style={s.total}>
              {amount(desk.occupied)}<Text style={s.note}> / {amount(desk.capacity)} {t("used")}</Text>
              {desk.reserved > 0 && <Text style={[s.note, { color: "#ffbf64" }]}> · {heldPlacesLabel(desk.reserved, language === "ro")}</Text>}
            </Text>
            <PlaceMeter count={steps} large overview filled={Math.round(steps * desk.occupied / desk.capacity)}
              held={Math.round(steps * (desk.occupied + desk.reserved) / desk.capacity)} />
            <View style={[s.line, { justifyContent: "space-between", flexWrap: "wrap" }]}>
              <Text style={[s.note, { color: wardrobe.color }]}>{wardrobe.label}</Text>
              <Text style={s.note}>{desk.storedItems} {t("items")}</Text>
            </View>
          </> : <Pressable onPress={() => open("wardrobe")} accessibilityRole="button"><Text style={[s.link, { color: wardrobe.color }]}>{wardrobe.label}</Text></Pressable>}
          {!!desk && (!studio || desk.staff > 0) && <View style={[s.divider, { paddingTop: studio ? 7 : 13, minHeight: studio ? 30 : 40 }]}>{members(desk.staff, "wardrobe")}</View>}
        </View>
      </View>
      {internal && !opening && <RecentAdmissions id={event.id} count={scanned} active={active} more={() => open("scans")} />}
      {!!next.length && <View style={[s.card, { overflow: "hidden" }]}>
        <View style={[s.line, { justifyContent: "space-between", paddingHorizontal: padding, paddingTop: padding, paddingBottom: 10 }]}>
          <Text style={s.heading}>{t("upNextTitle")}</Text>
          <Pressable onPress={onEvents} accessibilityRole="button"><Text style={s.link}>{language==="ro"?"Toate evenimentele":"All events"}</Text></Pressable>
        </View>
        {next.map((item,i) => {
          const date = studioDateParts(item.startTime,language);
          return <DesktopTableRow key={item.id} testID={"flow-upcoming-" + item.id} first={i === 0} inset={padding}
            onPress={() => onEvent(item.id)} style={{ gap: 14, minHeight: 60, paddingVertical: 10 }}>
            <EventImage uri={item.bannerUrl} fallback="neutral" fadeIn={false} style={{width:54,height:40,borderRadius:9}}/>
            <Text style={[s.cell,{color:c.ink,fontWeight:"600"}]}>{item.title}</Text>
            <Text style={[s.cell,{flex:1.4}]}>{item.locationName||item.city}</Text>
            <Text style={[s.note, {fontVariant:["tabular-nums"]}]}>{date.day} {date.month}{date.time && " · " + date.time}</Text>
            <ChevronRight color={c.muted} size={16}/>
          </DesktopTableRow>;
        })}
      </View>}
      </>}
    </View>
  </ScrollView>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#09090B" },
  line: { flexDirection: "row", alignItems: "center" },
  title: { color: c.ink, fontWeight: "700", letterSpacing: -1.15 },
  heading: { color: c.ink, fontSize: 18, fontWeight: "600", lineHeight: 23, letterSpacing: -.45 },
  card: { backgroundColor: "#18181D", borderRadius: 20, borderCurve: "continuous", minWidth: 0 },
  divider: { borderTopWidth: 1, borderTopColor: "#303037" },
  label: { fontSize: 15, color: "#ACACBA", letterSpacing: -.38 },
  note: { fontSize: 14, color: "#ACACBA", letterSpacing: -.3, fontWeight: "500" },
  cell: { flex: 1, fontSize: 14, color: "#ACACBA", letterSpacing: -.3 },
  column: { fontSize: 13, fontWeight: "500" },
  empty: { paddingVertical: 18 },
  value: { fontWeight: "600", color: c.ink, letterSpacing: -1.3 },
  total: { fontSize: 27, fontWeight: "600", color: c.ink, letterSpacing: -1 },
  button: { flexDirection: "row", justifyContent: "center", alignItems: "center", paddingHorizontal: 9, paddingVertical: 8, gap: 8, borderRadius: 40 },
  link: { fontSize: 14, color: "#FF416B", fontWeight: "600" },
});
