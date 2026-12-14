import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { StudioFilterTabs } from "./StudioFilters";
import { useQuery } from "@tanstack/react-query";
import { usePreventRemove } from "@react-navigation/native";
import {
  AlertCircle,
  ChevronRight,
  CloudDownload,
  Copy,
  Ellipsis,
  Megaphone,
  MicVocal,
  Pencil,
  ScanLine,
  Share2,
  Shirt,
  Ticket,
  UsersRound,
  type LucideIcon,
} from "lucide-react-native";
import { desktopCopy, availableSections, type EventSection } from "@packages/app-core/studio/desktopEvent";
import { studioOverview } from "@packages/app-core/studio/flow";
import { studioWardrobeAvailability } from "@packages/app-core/wardrobe/flow";
import { studioScanChart } from "@packages/app-core/studio/operations";
import { dashboardEventStatus } from "@packages/app-core/events/dashboardEvents";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { eventPath } from "../dashboard/data";
import { AppModal, AppSideMenu } from "../ui/AppModal";
import { EventImage, Feedback, Loading } from "../ui/common";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { useRailLock } from "./StudioRail";
import type { EditionProps } from "./FlowEdition";
import type { Cancellation } from "./FlowManage";
import { FlowChart, formatAmount } from "./FlowMetrics";
import { useFlowText } from "./FlowControls";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import { GuestList } from "./GuestList";
import { FlowCancellation, FlowUpdates } from "./FlowPublishing";
import { DesktopTickets } from "./DesktopTickets";

export function DesktopEvent({ event, state, now, data, retry, workspace, active = true }: EditionProps) {
  const { initialSection, onSection, list, open, onTemplate } = workspace!;
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const { user } = useAuth("account");
  const { width, height, top, pad, inset } = useFlowLayout();
  const ui = desktopCopy(language === "ro");
  const tabs = availableSections(state);
  const [selected, update] = useState(initialSection);
  useEffect(() => {
    update(initialSection);
  }, [initialSection]);
  const section = tabs.find((key) => key === selected) ?? "summary";
  const [dialog, show] = useState<"more" | "cancel" | "method">();
  const [guests, switchGuests] = useState<"invites" | "codes">("invites");
  const [busy, lock] = useState(false);
  usePreventRemove(busy, () => {});
  useRailLock(busy);
  const path = eventPath(event.id) + "/cancellation-request";
  const request = useQuery({
    queryKey: ["dashboard", user?.id, path],
    enabled: active && !state.draft,
    retry: false,
    queryFn: async ({ signal }) => (await accountApi<Cancellation | null>(path, { signal })) ?? null,
  });
  const pending = !!request.data && ["pending", "refunding", "failed"].includes(request.data.status);
  const readOnly = !state.editable || pending || (!state.draft && !request.isSuccess);
  const promotable = state.prepare && state.promote && !readOnly;
  const cancel = !!request.data || (!readOnly && ["published", "scheduled"].includes(event.status));
  const select = (key: EventSection) => {
    if (key === section || busy) return;
    update(key);
    onSection?.(key);
  };
  const n = (value?: number | null) => formatAmount(value, language);
  const { sold, scanned, capacity, eligible, revenue, free } = studioOverview(event, data);
  const availability = studioWardrobeAvailability(data?.cloakroom, language === "ro");
  const status = state.live
    ? ui.live
    : state.prepare && event.status === "published"
      ? t("filter.upcoming")
      : copy(dashboardEventStatus(event, now));
  const start = new Date(event.startTime);
  const date = Number.isFinite(start.getTime())
    ? [
        event.locationName,
        start.toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB", {
          day: "numeric",
          month: "short",
          timeZone: "Europe/Bucharest",
        }),
        start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest" }),
      ]
        .filter(Boolean)
        .join("　·　")
    : event.locationName;
  const showScans = state.live && state.internal && data && data.scans.totalScanned > 0;
  const line = (Icon: LucideIcon, title: string, action: () => void, meta?: string, color?: string) => (
    <Pressable accessibilityRole="button" disabled={busy} onPress={action} style={s.line}>
      <Icon color={c.pink} size={18} />
      <Text style={[s.strong, { flex: 1 }]}>{title}</Text>
      {meta != null && <Text style={[s.note, color ? { color } : undefined]}>{meta}</Text>}
      <ChevronRight color={c.muted} size={14} />
    </Pressable>
  );
  const action = (Icon: LucideIcon, title: string, run: () => void, tone: "pink" | "white" | "muted" = "pink") => (
    <Pressable
      accessibilityRole="button"
      onPress={run}
      disabled={busy}
      style={[s.button, { backgroundColor: tone === "pink" ? c.pink : tone === "white" ? c.ink : "#25252B" }]}
    >
      <Icon color={tone === "white" ? c.bg : c.ink} size={17} />
      <Text style={[s.strong, { color: tone === "white" ? c.bg : c.ink }]}>{title}</Text>
    </Pressable>
  );
  const part = { event, readOnly, busy: lock, exit: () => show(undefined), embedded: true };
  const first = width >= 992 ? { width: "38%" as const } : undefined;
  const hero = section === "summary";
  const header = (
    <>
      <View style={[s.row, { flexWrap: "wrap" }]}>
        <View style={[{ gap: 8, flexGrow: 1, flexShrink: 1, minWidth: 285 }, hero && s.poster]}>
          {hero && <>
            <EventImage uri={event.bannerUrl} fadeIn={false} style={StyleSheet.absoluteFill} />
            <LinearGradient colors={["#09090BEB", "#09090B77"]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          </>}
          <View style={[s.row, { flexWrap: "wrap" }]}>
            <Pressable testID="flow-edition-back" accessibilityRole="button" onPress={list} disabled={busy}>
              <Text style={[s.note, hero && { color: c.ink }, { fontSize: 23, fontWeight: "600", letterSpacing: -0.9 }]}>{ui.events}</Text>
            </Pressable>
            <ChevronRight color={c.muted} size={18} />
            <Text accessibilityRole="header" style={[s.title, { flexShrink: 1 }]}>
              {event.title}
            </Text>
            <Text style={[s.note, { fontSize: 13, color: state.live ? "#FF3068" : c.muted }]}>●　{status}</Text>
          </View>
          <Text style={[s.note, hero && { color: c.ink }]}>{date}</Text>
        </View>
        <View style={[s.row, { flexWrap: "wrap", marginLeft: "auto" }]}>
          {state.canScan && action(ScanLine, t("scan"), () => open("scanner"))}
          {state.live && action(Shirt, t("wardrobe"), () => open("wardrobe"), "white")}
          {promotable && action(Megaphone, t("edition.promote"), () => open("promotions"))}
          {!readOnly && action(Pencil, t("mEdit"), () => open("edit"), "muted")}
          {(cancel || state.canUseTemplate || (state.live && state.internal)) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={ui.more}
              style={[s.button, { paddingHorizontal: 12 }]}
              disabled={busy}
              onPress={() => show("more")}
            >
              <Ellipsis size={18} color={c.ink} />
            </Pressable>
          )}
        </View>
      </View>
      <View style={s.nav}>
        {tabs.map((key) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            disabled={busy}
            accessibilityState={{ selected: section === key }}
            testID={"event-tab-" + key}
            onPress={() => select(key)}
            style={[s.tab, section === key && { borderBottomColor: c.pink }]}
          >
            <Text style={[section === key ? s.strong : s.note, { fontSize: 15 }]}>{ui[key]}</Text>
          </Pressable>
        ))}
      </View>
      {request.isError && <Feedback title={t("loadError")} retry={() => void request.refetch()} />}
    </>
  );
  const summary = (
    <View style={{ gap: 20 }}>
      {state.internal && !state.draft && (
        <View style={[s.row, { flexWrap: "wrap", alignItems: "stretch" }]}>
          {[
            { label: t("sold"), value: sold, detail: capacity != null ? "/ " + n(capacity) : "" },
            { label: t("ticketRevenue"), value: revenue, detail: revenue != null ? "RON" : "" },
            { label: t("admitted"), value: scanned, detail: eligible != null ? "/ " + n(eligible) : "" },
            ...(free != null ? [{ label: t("freePlaces"), value: free, detail: "" }] : []),
          ].map(item => <View key={item.label} style={s.stat}>
            <Text style={s.note}>{item.label}</Text>
            <Text style={s.amount}>{n(item.value)} <Text style={s.note}>{item.detail}</Text></Text>
          </View>)}
        </View>
      )}
      <View style={[s.columns, !first && s.stacked]}>
        <View style={[s.panel, first && { flex: 1 }]}>
          {state.internal ? (
            <>
              <Text style={s.heading}>{t("quickTickets")}</Text>
              {!!capacity && sold != null && <Meter total={capacity} value={sold} />}
              <View style={s.row}>
                <Text style={[s.note, { flex: 1.55 }]}>{ui.type}</Text>
                <Text style={[s.note, { flex: 1 }]}>{ui.price}</Text>
                <Text style={s.note}>{ui.sold}</Text>
              </View>
              {event.ticketTypes?.map((item) => (
                <View style={[s.row, s.tier]} key={item.id}>
                  <Ticket size={17} color={c.pink} />
                  <Text style={[s.strong, { flex: 1.55 }]}>{item.name}</Text>
                  <Text style={[s.note, { flex: 1 }]}>
                    {item.priceRon != null ? n(item.priceRon) + " RON" : "—"}
                  </Text>
                  <Text style={s.strong}>
                    {n(item.ticketsSold)} / {n(item.capacity)}
                  </Text>
                </View>
              ))}
              {!event.ticketTypes?.length && <Text style={s.note}>{copy("dashboardNav.noTicketTypes")}</Text>}
            </>
          ) : (
            <Text style={s.heading}>{copy("dashboardNav.externalTickets")}</Text>
          )}
        </View>
        <View style={[s.panel, first]}>
          <Text style={s.heading}>{state.prepare ? ui.before : state.archive ? ui.details : ui.venue}</Text>
          <View>
            {state.internal &&
              !state.prepare &&
              !state.draft &&
              line(ScanLine, t("admitted"), () => open("scans"), n(scanned) + " / " + n(eligible))}
            {(state.prepare || state.live) &&
              line(
                UsersRound,
                ui.team,
                () => open("team"),
                data ? t(data.scans.staff || data.cloakroom.staff ? "assigned" : "summaryUnassigned") : undefined,
              )}
            {!state.draft &&
              line(
                Shirt,
                t(state.archive ? "deskEnded" : "wardrobe"),
                () => open("wardrobe"),
                state.archive ? n(data?.cloakroom.storedItems) : availability.label,
                state.archive ? undefined : availability.color,
              )}
            {state.canPrepare && line(CloudDownload, t("offline"), () => open("offline"))}
          </View>
        </View>
      </View>
      {showScans && (
          <View style={s.panel}>
            <Text style={s.heading}>{t("scans")}</Text>
            <Text style={s.amount}>
              {studioScanChart(data).total} <Text style={s.note}>{t("period")}</Text>
            </Text>
            <View style={{ marginTop: "auto" }}>
              <FlowChart data={data} overview />
            </View>
            {data.scans.latest && line(ScanLine, t("lastAdmission"), () => open("scans"),
              data.scans.latest.ticketType + " · " + new Date(data.scans.latest.at).toLocaleTimeString(language, {
                timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit",
              }))}
          </View>
      )}
      {retry && <Feedback title={t("loadError")} retry={retry} />}
    </View>
  );
  return (
    <ScrollView
      {...studioScrollProps}
      keyboardShouldPersistTaps="handled"
      testID="flow-management"
      contentContainerStyle={{
        paddingHorizontal: pad,
        paddingTop: top,
        paddingBottom: inset + 6,
      }}
    >
      {header}
      {section === "summary" && summary}
      {section === "tickets" && (
        <View style={{ height: Math.max(450, height - 210) }}>
          <DesktopTickets
            event={event}
            active={active}
            editTypes={readOnly ? undefined : () => open("edit", "tickets")}
          />
        </View>
      )}
      {section === "guests" && (
        <View key={event.id} style={{ gap: 22 }}>
          <View style={{ width: "100%", maxWidth: 380 }}>
            <StudioFilterTabs value={guests} options={[
              { value: "invites", label: t("quickInvites") }, { value: "codes", label: t("discountCodes") },
            ]} onChange={value => { if (!busy) switchGuests(value); }} />
          </View>
          <GuestList key={guests} {...part} invitations={guests === "invites"} />
        </View>
      )}
      {section === "updates" && (
        <View style={{ gap: 14 }}>
          <FlowUpdates {...part} />
        </View>
      )}
      {section === "lineup" && (
        <>
          <View style={[s.row, { marginBottom: 22 }]}>
            <Text style={[s.heading, { flex: 1 }]}>{ui.runningOrder}</Text>
            {!readOnly && action(MicVocal, ui.editLineup, () => open("edit", "lineup"))}
          </View>
          <View style={[s.panel, { minHeight: 0, paddingVertical: 6, gap: 0 }]}>
            {event.lineup?.length ? (
              event.lineup.map((artist, i) => (
                <View key={artist.id ?? i} style={[s.row, { minHeight: 82 }, i > 0 && s.tier]}>
                  <MicVocal size={18} color={c.pink} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={s.strong}>{artist.name}</Text>
                    {!!artist.stage && <Text style={s.note}>{artist.stage}</Text>}
                  </View>
                  <Text style={s.strong}>{artist.performanceTime}</Text>
                </View>
              ))
            ) : (
              <Text style={[s.note, { padding: 18 }]}>{ui.noLineup}</Text>
            )}
          </View>
        </>
      )}
      {section === "social" &&
        (!data ? (
          retry ? (
            <Feedback title={t("loadError")} retry={retry} />
          ) : (
            <Loading />
          )
        ) : (
          <>
            <View style={[s.columns, { marginBottom: 20 }]}>
              {(
                [
                  ["shares", "shareHelp"],
                  ["groups", "groupHelp"],
                  ["confirmations", "goingHelp"],
                ] as const
              ).map(([field, hint]) => (
                <View key={field} style={[s.panel, { flex: 1, minHeight: 118, gap: 6 }]}>
                  <Text style={s.note}>{t(field)}</Text>
                  <Text style={s.amount}>{n(data.social[field])}</Text>
                  <Text style={s.note}>{t(hint)}</Text>
                </View>
              ))}
            </View>
            <View style={[s.columns, !first && s.stacked]}>
              <View style={[s.panel, { flex: 1 }]}>
                <Text style={s.heading}>{t("sales")}</Text>
                <Text style={s.amount}>
                  {data.social.attributedRevenueBani == null
                    ? "—"
                    : n(data.social.attributedRevenueBani / 100) + " RON"}
                </Text>
                {data.social.attributedTickets != null && (
                  <>
                    <Text style={s.strong}>
                      {n(data.social.attributedTickets)} {t("socialAmount", { n: data.totalTicketsSold })}
                    </Text>
                    {!!data.totalTicketsSold && (
                      <Meter value={data.social.attributedTickets} total={data.totalTicketsSold} />
                    )}
                  </>
                )}
                {data.social.attributedRevenueBani != null && <Text style={s.note}>{ui.included}</Text>}
              </View>
              <View style={[s.panel, first]}>
                <Text style={s.heading}>{ui.attribution}</Text>
                <Text style={s.strong}>{t("attributionHelp")}</Text>
                <Text style={s.note}>{t("aggregatedHelp")}</Text>
                {line(Share2, t("method"), () => show("method"))}
              </View>
            </View>
          </>
        ))}
      {dialog === "more" && (
        <AppModal open title={ui.more} onClose={() => show(undefined)}>
          {state.live &&
            state.internal &&
            line(CloudDownload, t("offline"), () => {
              show(undefined);
              open("offline");
            })}
          {state.canUseTemplate &&
            onTemplate &&
            line(Copy, t("edition.template"), () => {
              show(undefined);
              onTemplate();
            })}
          {cancel && line(AlertCircle, t(request.data ? "mRequest" : "mCancel"), () => show("cancel"))}
        </AppModal>
      )}
      {dialog === "method" && (
        <AppModal open title={t("method")} onClose={() => show(undefined)}>
          <Text style={s.strong}>{t("attributionHelp")}</Text>
          <Text style={s.note}>{t("attributionExample")}</Text>
          <Text style={s.note}>{t("aggregatedHelp")}</Text>
        </AppModal>
      )}
      {dialog === "cancel" && (
        <AppSideMenu
          open
          title={t(request.data ? "mRequest" : "mCancel")}
          onClose={() => {
            if (!busy) show(undefined);
          }}
        >
          <View style={{ gap: 18 }}>
            <FlowCancellation
              {...part}
              finance={() => open("finance")}
              request={request.data}
              refresh={() => void request.refetch()}
            />
          </View>
        </AppSideMenu>
      )}
    </ScrollView>
  );
}

function Meter({ value, total }: { value: number; total: number }) {
  return (
    <View style={{ height: 6, backgroundColor: "#373740", borderRadius: 4 }}>
      <View
        style={{
          height: 6,
          backgroundColor: c.pink,
          borderRadius: 4,
          width: (Math.max(0, Math.min(100, (value / total) * 100)) + "%") as `${number}%`,
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { fontSize: 30, fontWeight: "700", lineHeight: 38, letterSpacing: -1.35, color: c.ink },
  note: { fontSize: 14, fontWeight: "500", letterSpacing: -0.35, color: "#aaaab6" },
  heading: { fontSize: 18, fontWeight: "700", color: c.ink, letterSpacing: -0.7 },
  amount: { fontSize: 33, fontWeight: "700", letterSpacing: -1.42, color: c.ink },
  strong: { fontSize: 14, fontWeight: "600", letterSpacing: -0.28, color: c.ink },
  button: {
    minHeight: 44,
    backgroundColor: "#19191E",
    paddingHorizontal: 19,
    borderRadius: 24,
    borderCurve: "continuous",
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  columns: { flexDirection: "row", gap: 20 },
  stacked: { flexDirection: "column" },
  stat: { flexGrow: 1, flexBasis: 185, gap: 6, backgroundColor: "#17171C", padding: 18, borderRadius: 17, borderCurve: "continuous" },
  line: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 54,
    borderTopWidth: 1,
    borderTopColor: c.line,
    gap: 14,
  },
  panel: {
    minWidth: 0,
    gap: 14,
    minHeight: 160,
    padding: 21,
    borderRadius: 17,
    borderCurve: "continuous",
    backgroundColor: "#17171C",
  },
  poster: {
    minHeight: 184, flexBasis: "100%", padding: 24, justifyContent: "flex-end",
    backgroundColor: c.panel,
    borderRadius: 17,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  nav: {
    flexDirection: "row",
    gap: 24,
    rowGap: 0,
    flexWrap: "wrap",
    borderBottomColor: c.line,
    borderBottomWidth: 1,
    marginTop: 10,
    marginBottom: 25,
  },
  tier: { borderTopColor: c.line, borderTopWidth: 1, paddingVertical: 10 },
  tab: { minHeight: 47, borderBottomWidth: 3, borderBottomColor: "transparent", justifyContent: "center" },
});
