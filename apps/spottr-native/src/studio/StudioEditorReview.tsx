import React from "react";
import { View } from "react-native";
import { CalendarDays, LockKeyhole, Mic2, Pencil, ShieldCheck, Ticket, Tickets } from "lucide-react-native";
import { dashboardEventCapabilities, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import type { DashboardEvent, EventDraft } from "../dashboard/data";
import { sameEditorValues } from "@packages/app-core/events/editorSections";
import { accessFields, accessSummary, scheduleChanged } from "@packages/app-core/events/accessSchedule";
import { ProfileSettingsRow } from "../profile/ProfileSettingsRow";
import { profilePanel } from "../profile/settingsStyles";
import { Text } from "../ui/Text";
import { displayDate, e, EditorCard, EditorPoster, summary, useEditorText } from "./StudioEditorControls";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { DesktopEditorSections, type EditorSection } from "./DesktopEditorSections";
import { artistCount } from "./editorDraft";

type Props = {
  event: DashboardEvent; initial: EventDraft; draft: EventDraft; locked: boolean; review: boolean;
  cover?: React.ReactNode;
  ticketSummary: string;
  busy: boolean;
  go(step: number, panel?: "lineup" | number): void;
};

export function StudioEditorReview({ event, initial, draft, locked, review, go, cover, ticketSummary, busy }: Props) {
  const { t, copy, language } = useEditorText();
  const { wide } = useFlowLayout();
  const metrics = studioEventMetrics(event);
  if (locked) return <View style={[e.box, { marginTop: 26, padding: 22, minHeight: 294, alignItems: "center", gap: 25, justifyContent: "center" }]}>
    <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: "#322C29", alignItems: "center", justifyContent: "center" }}>
      <LockKeyhole color="#FFBF77" size={32} />
    </View>
    <Text style={[e.title, { fontSize: 23, lineHeight: 29, textAlign: "center" }]}>{t("paused")}</Text>
    <Text style={[e.label, { textAlign: "center", fontSize: 14, lineHeight: 19 }]}>{event.status === "cancel_pending" ? t("locked") :
      ["refunding", "cancelled"].includes(event.status) ? copy("eventCancellation.locked") : t("finished")}</Text>
  </View>;
  const date = displayDate(draft.startTime, language, false);
  const end = displayDate(draft.endTime, language, false);
  const range = date && end && date !== end ?
    (draft.startTime.slice(0, 7) === draft.endTime.slice(0, 7) ? date.split(" ")[0] : date) + " – " + end : date;
  const caption = summary(draft.locationName, date, draft.startTime.slice(11));
  const total = (value: EventDraft) => value.ticketTypes?.reduce((sum, type) => sum + type.capacity, 0) ?? 0;
  const diff = (from: string | number, to: string | number) => from + " → " + to;
  const sections = [
    { key: 0, label: t("details"), icon: Pencil, hint: t("basics"), fields: ["title", "category", "description", "vibe", "bannerUrl"] },
    { key: 1, label: t("date"), icon: CalendarDays, hint: summary(range, draft.locationName, draft.program && t(draft.program.mode)), fields: ["startTime", "endTime", "program", "locationName", "city", "googlePlaceId", "latitude", "longitude", "locationAddress", "locationSelection"] },
    { key: 0, label: t("lineup"), icon: Mic2, hint: artistCount(language, draft.lineup?.length ?? 0), fields: ["lineup"] },
    { key: 2, label: t("ticketsAccess"), icon: Tickets, hint: wide ? ticketSummary : metrics.capacity ?
      (metrics.sold ?? "—") + " / " + metrics.capacity : t("tickets"), fields: ["externalTicketUrl", "vatPercentage", "organizerAbsorbsServiceFee"] },
  ] as const;
  const rows: EditorSection[] = [];
  sections.forEach(({ key, label, icon, hint, fields }, index) => {
    const changes = fields.filter(field => !sameEditorValues(initial[field], draft[field]));
    if (review && !changes.length) return;
    const caption = review && index === 0 ? summary(...changes.map(field => {
      if (field === "bannerUrl") return copy("eventEditor.poster");
      if (wide && field === "title") return diff(initial.title, draft.title);
      return String(draft[field]);
    })) : hint;
    rows.push({
      id: fields[0], icon, title: label, testID: "flow-edit-" + index,
      ...(index < 2 ? { hint: caption } : { value: caption }),
      onPress: () => go(key, index === 2 ? "lineup" : undefined),
    });
  });
  if (review) {
    if (accessFields.some(field=>initial[field]!==draft[field])) rows.push({
      id:"accessHours", icon: CalendarDays, title:t("program"), hint: accessSummary(draft)+" · "+t("zone"), onPress:()=>go(2),
    });
    draft.ticketTypes?.forEach((row, i) => {
      const before = row.id ? initial.ticketTypes?.find(item => item.id === row.id) : undefined;
      if (sameEditorValues(row, before)) return;
      const value = before ? [
        !sameEditorValues(before.groupOffer,row.groupOffer) && t("groupOffer"),
        (!sameEditorValues(before.accessPolicy,row.accessPolicy) || row.accessCode) && t(row.accessPolicy?"protectedSale":"publicSale"),
        before.capacity !== row.capacity && diff(before.capacity, row.capacity),
        before.priceRon !== row.priceRon && diff(before.priceRon, row.priceRon) + " RON",
        before.startSales !== row.startSales && row.startSales.replace("T", " "),
        before.endSales !== row.endSales && row.endSales.replace("T", " "),
      ].filter(Boolean).join(" · ") : "+ " + row.capacity;
      rows.push({ id: "ticket-" + (row.id ?? i), icon: Ticket, title: row.name, value, onPress: () => go(2, i) });
    });
    for (const item of initial.ticketTypes ?? []) {
      if (item.id && draft.removedTicketTypeIds?.includes(item.id)) {
        rows.push({ id: "removed-" + item.id, icon: Ticket, title: item.name, value: "− " + item.capacity });
      }
    }
    const before = total(initial);
    const after = total(draft);
    if (before !== after) rows.push({ id: "capacity", icon: Tickets, title: t("capacity"), value: diff(before, after) });
  }
  const impact = review && scheduleChanged(initial,draft) && <View style={{gap:8,marginTop:16}}>
    <Text style={e.label}>{t("accessImpact")}</Text>
    {!!event.preparedPackCount && <Text style={e.strong}>{t("packImpact",{total:event.preparedPackCount})}</Text>}
  </View>;
  if (wide) return <View style={{ gap: 20 }}>
    <DesktopEditorSections layout={review ? "review" : "menu"} rows={rows} disabled={busy} />
    {impact}
    {review && metrics.sold != null && metrics.sold > 0 ?
      <View style={[e.line, { gap: 12 }]}>
        <ShieldCheck color={c.green} size={20} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={e.strong}>{t("sold", { count: metrics.sold })}</Text>
          <Text style={e.label}>{t("preserved")}</Text>
        </View>
      </View> : <Text style={e.label}>{t("linked")}</Text>}
  </View>;
  return <View>
    <EditorPoster title={draft.title} caption={caption} size={49}
      height={review ? 186 : 197}
      uri={draft.bannerUrl} cover={cover}>
      {!review && dashboardEventCapabilities(event, Date.now()).live &&
        <View style={[e.line, { gap: 7, minHeight: 29, paddingHorizontal: 13, borderRadius: 18, borderWidth: 1, borderColor: c.line, backgroundColor: "#08080CC9" }]}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: "#FF3663" }} />
          <Text style={[e.strong, { fontSize: 11.5, lineHeight: 15, letterSpacing: -.17 }]}>{copy("studioFlow.live")}</Text>
        </View>}
    </EditorPoster>
    <Text style={[e.section, { marginTop: review ? 33 : 28, marginBottom: review ? 23 : 24 }]}>{t(review ? "changes" : "change")}</Text>
    <View style={profilePanel}>
      {rows.map(({ id, ...row }, index) =>
        <ProfileSettingsRow key={id} {...row} tileColor={c.pink} separator={index > 0} trailing={row.onPress ? undefined : false} />)}
    </View>
    {impact}
    {review && metrics.sold != null ? <EditorCard color={c.green} icon={ShieldCheck} label={t("sold", { count: metrics.sold })}
      hint={t("preserved")} style={{ marginTop: 37, paddingTop: 16, alignItems: "flex-start",
        minHeight: 124, backgroundColor: "#12201E" }} /> :
      <Text style={[e.label, { marginTop: 15, fontSize: 13.5 }]}>{t("linked")}</Text>}
  </View>;
}
