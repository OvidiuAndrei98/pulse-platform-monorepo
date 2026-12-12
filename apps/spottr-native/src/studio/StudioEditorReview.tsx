import React from "react";
import { View } from "react-native";
import { CalendarDays, LockKeyhole, Mic2, Pencil, ShieldCheck, Ticket, Tickets } from "lucide-react-native";
import { dashboardEventCapabilities, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import type { DashboardEvent, EventDraft } from "../dashboard/data";
import { Text } from "../ui/Text";
import { displayDate, e, EditorCard, EditorPoster, summary, useEditorText } from "./StudioEditorControls";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { editorDraft } from "./editorDraft";

type Props = {
  event: DashboardEvent; draft: EventDraft; locked: boolean; review: boolean;
  go(step: number, panel?: "lineup" | number): void;
};

export function StudioEditorReview({ event, draft, locked, review, go }: Props) {
  const { t, copy, language } = useEditorText();
  const { wide, desktop } = useFlowLayout();
  const original = editorDraft(event);
  const metrics = studioEventMetrics(event);
  if (locked) return <View style={[e.box, { marginTop: 25, padding: 22, minHeight: 294, alignItems: "center", gap: 25, justifyContent: "center" }]}>
    <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: "#322C29", alignItems: "center", justifyContent: "center" }}>
      <LockKeyhole color="#FFBF77" size={32} />
    </View>
    <Text style={e.title}>{t("paused")}</Text>
    <Text style={[e.label, { textAlign: "center" }]}>{event.status === "cancel_pending" ? t("locked") :
      ["refunding", "cancelled"].includes(event.status) ? copy("eventCancellation.locked") : t("finished")}</Text>
  </View>;
  const date = displayDate(draft.startTime, language);
  const caption = summary(draft.locationName, date, draft.startTime.slice(11));
  const joined = { icon: Pencil, color: c.pink, flat: true, style: { minHeight: desktop ? 87 : wide ? 73 : 77, borderBottomWidth: 1, borderColor: c.line } };
  const total = (value: EventDraft) => value.ticketTypes?.reduce((sum, type) => sum + type.capacity, 0) ?? 0;
  const diff = (from: string | number, to: string | number) => from + " → " + to;
  const rows = [
    { key: 0, label: t("details"), icon: Pencil, hint: t("basics"), fields: ["title", "category", "description", "vibe", "bannerUrl"] },
    { key: 1, label: t("date"), icon: CalendarDays, hint: summary(date, draft.locationName), fields: ["startTime", "endTime", "locationName", "city", "googlePlaceId", "latitude", "longitude"] },
    { key: 0, label: t("lineup"), icon: Mic2, hint: copy("eventEditor.artistCount", { count: draft.lineup?.length ?? 0 }), fields: ["lineup"] },
    { key: 2, label: t("ticketsAccess"), icon: Tickets, hint: metrics.capacity ?
      (metrics.sold ?? "—") + " / " + metrics.capacity : t("tickets"), fields: ["externalTicketUrl", "vatPercentage", "organizerAbsorbsServiceFee"] },
  ];
  return <View style={{ gap: review ? 30 : 15 }}>
    <EditorPoster title={draft.title} caption={caption} size={desktop ? 58 : wide ? 52 : 48} height={desktop ? 218 : wide ? 177 : 193}
      uri={draft.bannerUrl}>
      {!review && dashboardEventCapabilities(event, Date.now()).live &&
        <Text style={[e.strong, { padding: 8, borderRadius: 18, backgroundColor: "#08080CDC" }]}>{copy("studioFlow.live")}</Text>}
    </EditorPoster>
    <Text style={[e.section, { marginTop: 12 }]}>{t(review ? "changes" : "change")}</Text>
    <View style={[e.box, { overflow: "hidden" }]}>
      {rows.map(({ key, label, icon, hint, fields }, i) => {
        const changes = fields.filter(field =>
          JSON.stringify(original[field as keyof EventDraft]) !== JSON.stringify(draft[field as keyof EventDraft]));
        if (review && !changes.length) return null;
        const content = review && i === 0 ? summary(...changes.map(field => field === "bannerUrl" ?
          copy("eventEditor.poster") : String(draft[field as keyof EventDraft]))) : hint;
        return <EditorCard key={label} {...joined} label={label} icon={icon} id={"flow-edit-" + i}
          hint={i < 2 ? content : undefined} value={i >= 2 ? content : undefined} onPress={() => go(key, i === 2 ? "lineup" : undefined)} />;
      })}
      {review && draft.ticketTypes?.map((row, i) => {
        const before = original.ticketTypes?.find(item => item.id === row.id);
        if (JSON.stringify(row) === JSON.stringify(before)) return null;
        const value = before ? [before.capacity !== row.capacity && diff(before.capacity, row.capacity),
          before.priceRon !== row.priceRon && diff(before.priceRon, row.priceRon) + " RON",
          before.startSales !== row.startSales && row.startSales.replace("T", " "), before.endSales !== row.endSales && row.endSales.replace("T", " ")]
          .filter(Boolean).join(" · ") : "+ " + row.capacity;
        return <EditorCard {...joined} key={row.id ?? i} icon={Ticket} label={row.name} value={value}
          onPress={() => go(2, i)} />;
      })}
      {review && original.ticketTypes?.filter(item => item.id && draft.removedTicketTypeIds?.includes(item.id)).map(item =>
        <EditorCard {...joined} key={item.id} icon={Ticket} label={item.name} value={"− " + item.capacity} />)}
      {review && total(draft) !== total(original) &&
        <EditorCard {...joined} icon={Tickets} label={t("capacity")} value={diff(total(original), total(draft))} />}
    </View>
    {review && metrics.sold != null ? <EditorCard color={c.green} icon={ShieldCheck} label={t("sold", { count: metrics.sold })}
      hint={t("preserved")} style={{ minHeight: 112, backgroundColor: "#13221F" }} /> : <Text style={e.label}>{t("linked")}</Text>}
  </View>;
}
