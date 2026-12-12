import React, { useState } from "react";
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import {
  ScanLine,
  Shirt,
  Megaphone,
  Plus,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { EventImage, Feedback } from "../ui/common";
import { formatDate } from "../data/events";
import { Action, dColors as colors } from "./common";
import type { DashboardEvent } from "./data";
import { useAuth } from "../auth/AuthProvider";
import { Logo } from "../ui/Logo";
import { GlassPressable } from "../ui/GlassPressable";
import { Grid } from "./managementUi";
import { DashboardDropdown } from "./DashboardDropdown";
import { GroupActionSheet } from "../groups/GroupActionSheet";
import { OperationThumbnail } from "./OperationEventPicker";
import { ORGANIZER_DESKTOP_MIN_WIDTH } from '@packages/app-core/navigation/organizerWorkspace';
import {
  dashboardTicketCounts,
  isDashboardEventLive,
  selectDashboardEvent,
} from "@packages/app-core/events/dashboardFeatured";
import { useEventClock } from "../data/useEventClock";
import {
  dashboardEventGroups,
  dashboardEventCapabilities,
  studioEventMetrics,
  type DashboardEventFilter,
} from "@packages/app-core/events/dashboardEvents";

const styles = StyleSheet.create({
  liveLabel: { color: colors.accent, fontSize: 13, lineHeight:18, fontWeight:"700", textTransform:"uppercase" },
  circle: { width:44, height:44, alignItems:"center", justifyContent:"center", backgroundColor:colors.profilePanel, borderRadius:22, borderWidth:1, borderColor:colors.line },
  hero: { flexDirection: "row", borderRadius: 20, borderCurve: "continuous", overflow: "hidden", backgroundColor: colors.surface },
  heroContent: { flex: 1, justifyContent: "space-between", gap: 16 },
  heroStatus: { color: colors.text, fontSize: 13, lineHeight: 18 },
  heroMetadata: { color: "#c5c5cb", fontSize: 14, lineHeight: 20 },
  heroCounts: { flexDirection: "row", flexWrap: "wrap", columnGap: 24, rowGap: 12, paddingTop: 16, borderTopWidth: 1, borderColor: "#ffffff1a" },
  heroCountLabel: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  heroArrow: { position: "absolute", right: 20, bottom: 24, width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#ffffff1a", backgroundColor: "#121213ed" },
  panel: { backgroundColor: colors.surface, borderRadius: 20, borderCurve: "continuous", borderWidth: 1, borderColor: "#ffffff0d", paddingHorizontal: 16 },
  secondary: { backgroundColor: colors.profilePanel, borderColor: "#ffffff1a" },
  rowTitle: { color: colors.text, fontWeight: "700", fontSize: 14, lineHeight: 20 },
  metadata: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  preview: { alignItems: "center", justifyContent: "center", width: 72, height: 72, overflow: "hidden", borderRadius: 12, backgroundColor: colors.profilePanel },
});

export function DashboardTitle({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  const { width } = useWindowDimensions();
  return (
    <View style={{ gap: 4 }}>
      <Text
        style={{
          fontSize: width >= ORGANIZER_DESKTOP_MIN_WIDTH ? 32 : 28,
          lineHeight: width >= ORGANIZER_DESKTOP_MIN_WIDTH ? 38 : 34,
          fontWeight: "700",
          letterSpacing: -0.6,
          color: colors.text,
        }}
      >
        {title}
      </Text>
      {subtitle && (
        <Text style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>
          {subtitle}
        </Text>
      )}
    </View>
  );
}
export function DashboardOverview({
  selectedLiveId, onSelectLive,
  events,
  loading,
  error,
  onRetry,
  onEvent,
  onTemplate,
  onNew,
  onPromotions,
  onEvents,
  onCompany, onProfile, onOperation,
}: {
  events: DashboardEvent[];
  selectedLiveId?: string;
  onSelectLive(id: string): void;
  loading: boolean;
  error: boolean;
  onRetry(): void;
  onEvent(id: string): void;
  onTemplate(event: DashboardEvent): void;
  onNew(): void;
  onPromotions(): void;
  onCompany(): void;
  onProfile(): void;
  onOperation(section: "scanner" | "wardrobe", id: string): void;
  onEvents(filter: DashboardEventFilter): void;
}) {
  const { copy, language } = usePreferences('copy'),
    { width, fontScale } = useWindowDimensions(),
    wide = width >= 640;
  const desktop = width >= ORGANIZER_DESKTOP_MIN_WIDTH;
  const { user } = useAuth("account");
  const [picker, setPicker] = useState<"open" | "closing">();
  const [failedPoster, setFailedPoster] = useState<string>();
  const current = Date.now();
  const deadline = events.reduce((next, event) => {
    const start = Date.parse(event.startTime), end = Date.parse(event.endTime);
    return Math.min(next, start > current ? start : Infinity, end > current ? end : Infinity);
  }, Infinity);
  const now = useEventClock(undefined, deadline);
  const { upcoming, past: recent } = dashboardEventGroups(events, now);
  const liveEvents = events.filter(event => isDashboardEventLive(event, now));
  const featured = liveEvents.find(event => event.id === selectedLiveId) ?? selectDashboardEvent(events, now);
  const poster = featured?.bannerUrl && featured.bannerUrl !== failedPoster ? featured.bannerUrl : undefined;
  const live = featured ? isDashboardEventLive(featured, now) : false;
  const counts = dashboardTicketCounts(featured ?? {});
  const liveCount = liveEvents.length;
  const few = language === "ro" && liveCount > 1 && liveCount % 100 > 0 && liveCount % 100 < 20;
  const liveLabel = copy(few ? "dashboardNav.liveCount_few" : "dashboardNav.liveCount", { count: liveCount });
  const empty = !error && !loading && !events.length;
  const hasCounts = counts.sold !== undefined || counts.scanned !== undefined;
  const today = new Date(now).toLocaleDateString(language, { weekday:"long", day:"numeric", month:"long" });
  const name = user?.username || copy("dashboardNav.organizer");
  const tiny = { fontSize: 12, lineHeight: 16, color: colors.muted } as const;
  function eventGroup(
    title: string,
    items: DashboardEvent[],
    limit: number,
    filter: DashboardEventFilter,
  ) {
    return (
      <View
        testID={`dashboard-group-${filter}`}
        style={{
          paddingTop: 12,
          gap: filter === "completed" ? 24 : 4,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text
              style={{ color: colors.text, fontSize: 20, fontWeight: "700" }}
            >
              {copy(title)}
            </Text>

          </View>
          {items.length > limit && (
            <Pressable
              accessibilityRole="button"
              testID={`dashboard-see-all-${filter}`}
              onPress={() => onEvents(filter)}
            >
              <Text
                style={{
                  color: desktop ? colors.text : colors.accent,
                  fontSize: 14,
                }}
              >
                {copy("common.seeAll")}
              </Text>
            </Pressable>
          )}
        </View>
        {items.length && filter === "completed" ? (
          <View style={{gap: 12}}>
            {items.slice(0, limit).map(event => (
              <ArchiveEvent key={event.id} event={event} now={now}
                onPress={() => onEvent(event.id)} onTemplate={() => onTemplate(event)} />
            ))}
          </View>
        ) : items.length ? (
          <Grid sm={2} gap={wide ? 12 : 0}>
            {items.slice(0, limit).map((event) => (
              <DashboardMiniEvent
                key={event.id}
                event={event}
                onPress={() => onEvent(event.id)}
              />
            ))}
          </Grid>
        ) : (
          <View
            style={{
              borderWidth: 1,
              borderStyle: "dashed",
              borderColor: "#ffffff26",
              borderRadius: 8,
              padding: 20,
              gap: 12,
              flexDirection: wide ? "row" : "column",
              alignItems: wide ? "center" : "flex-start",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ ...tiny, fontSize: 14, flexShrink: 1 }}>
              {copy(
                title === "dashboard.nextEvents"
                  ? "dashboard.noUpcomingEvents"
                  : "dashboard.noRecentEvents",
              )}
            </Text>
            {title === "dashboard.nextEvents" && (
              <Action
                title={copy("dashboard.addEvent")}
                icon={Plus}
                secondary
                onPress={onNew}
                style={{
                  minHeight: 36,
                  paddingVertical: 8,
                  paddingHorizontal: 12,
                  borderColor: "#ff004459",
                  backgroundColor: "transparent",
                }}
                textStyle={{ fontSize: 12, color: colors.accent }}
              />
            )}
          </View>
        )}
      </View>
    );
  }
  return (
    <>
      {desktop ? <>
        <Text style={tiny}>{name}    ›    Dashboard</Text>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 24 }}>
          <DashboardTitle title="Dashboard" subtitle={today} />
          {!empty && <Action title={copy("dashboardNav.newPromotion")} secondary icon={Megaphone} onPress={onPromotions} style={styles.secondary}/>}
        </View>
      </> : empty ? <DashboardTitle title="Dashboard" subtitle={name} /> : <>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1 }}><Logo size={32} /></View>
          <GlassPressable style={styles.circle} accessibilityRole="button" accessibilityLabel={copy("dashboardNav.newPromotion")} onPress={onPromotions}>
            <Megaphone color={colors.text} size={20}/>
          </GlassPressable>
          <GlassPressable style={styles.circle} accessibilityRole="button" accessibilityLabel={copy("dashboardNav.newEvent")} onPress={onNew}>
            <Plus color={colors.accent} size={20}/>
          </GlassPressable>
        </View>
        <View style={{ gap: 4, marginTop: -4 }}>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: "700" }}>{name}</Text>
          {liveCount > 1 ? <Pressable testID="dashboard-live-picker" accessibilityRole="button"
            accessibilityState={{expanded:picker === "open"}} accessibilityLabel={liveLabel}
            style={{alignSelf:"flex-start",flexDirection:"row",alignItems:"center",gap:6,minHeight:32,marginVertical:-5}}
            hitSlop={6} onPress={() => setPicker("open")}>
            <Text style={styles.liveLabel}>{liveLabel}</Text>
            <ChevronDown size={16} color={colors.accent}/>
          </Pressable> : <Text style={styles.liveLabel}>{liveCount ? liveLabel : today}</Text>}
        </View>
      </>}
      {picker && <GroupActionSheet title={liveLabel} closing={picker === "closing" || liveCount < 2}
        onDismiss={() => setPicker(undefined)} onRequestClose={() => setPicker("closing")}
        contentEstimate={liveCount*80} testID="dashboard-live-sheet">
        {liveEvents.map(item => {
          const current = item.id === featured?.id;
          return <Pressable key={item.id} testID={"dashboard-live-"+item.id} accessibilityRole="button"
            accessibilityState={{selected:current}} disabled={picker !== "open"}
            style={{minHeight:64,flexDirection:"row",gap:12,alignItems:"center"}}
            onPress={() => { onSelectLive(item.id); setPicker("closing"); }}>
            <OperationThumbnail uri={item.bannerUrl} icon={CalendarDays}/>
            <View style={{flex:1,gap:3}}>
              <Text style={styles.rowTitle}>{item.title}</Text>
              <Text style={styles.heroMetadata}>{[formatDate(item.startTime,language,true),item.locationName].filter(Boolean).join(" · ")}</Text>
            </View>
            {current && <Check size={20} color={colors.accent}/>}
          </Pressable>;
        })}
      </GroupActionSheet>}
      {desktop && liveCount > 1 && featured && (
        <DashboardDropdown testID="dashboard-live-picker" hideLabel
          label={liveLabel}
          placeholder={copy("dashboard.liveEvent")}
          value={featured.id} onChange={onSelectLive}
          options={liveEvents.map(event => ({ value:event.id, label:[event.title, event.locationName, formatDate(event.startTime, language, true)].filter(Boolean).join(" · ") }))} />
      )}
      {loading && !events.length ? (
        <View accessibilityState={{ busy: true }} style={[styles.hero, { minHeight: desktop ? 286 : 282 }]} />
      ) : error ? (
        <Feedback title={copy("feedback.loadFailed")} retry={onRetry} />
      ) : featured ? (
        <Pressable testID="dashboard-featured-event" accessibilityRole="button"
          onPress={() => onEvent(featured.id)}
          style={[styles.hero, {
            minHeight: !poster ? undefined : desktop ? 286 : wide ? 280 : 282,
            paddingHorizontal: desktop ? 32 : wide ? 25 : 20,
            paddingVertical: desktop ? 28 : wide ? 25 : 20,
          }]}>
          {poster && <View pointerEvents="none" style={[StyleSheet.absoluteFill, Platform.OS === "web"
            ? ({ filter: "saturate(.6) brightness(.77)" } as object) : { opacity: 0.77 }]}>
            <EventImage uri={poster} onError={() => setFailedPoster(poster)} fallback="neutral" style={StyleSheet.absoluteFill} />
          </View>}
          {poster && <LinearGradient pointerEvents="none" colors={desktop ? ["#00000000", "#00000000", "#00000044", "#00000088"] : ["#00000000", "#07070b26", "#08080be8", "#040406"]}
            locations={[0, 0.3, 0.73, 1]} style={StyleSheet.absoluteFill} />}
          {poster && desktop && <LinearGradient pointerEvents="none" colors={["#0d0d0f", "#0d0d0ffa", "#0d0d0fc7", "#0d0d0f26", "#0d0d0f26"]}
            locations={[0, 0.2, 0.42, 0.74, 1]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill} />}
          <View style={[styles.heroContent, wide && { maxWidth: Math.min((width - (desktop ? 304 : 64)) * 0.7, 510) }]}>
            <View style={{ flexDirection:"row", alignSelf:"flex-start", alignItems:"center", gap:8, marginBottom: desktop && hasCounts ? 0 : "auto", marginTop: desktop ? 0 : -4, marginLeft: desktop ? 0 : -4, borderRadius:18, backgroundColor: desktop ? "transparent" : "#09090bf5", paddingVertical:desktop ? 0 : 7, paddingHorizontal: desktop ? 0 : 14 }}>
              {live && <View style={{width:desktop ? 5 : 10, aspectRatio:1, borderRadius:5, backgroundColor:colors.accent}}/>}
              <Text testID="dashboard-featured-status" style={[styles.heroStatus,desktop && {color:colors.accent}]}>
              {copy(live ? "dashboard.liveEvent" : "dashboard.nextEvent")}
              </Text>
            </View>
            <View style={{ gap: 4, marginRight: hasCounts || wide ? 0 : 54 }}>
              <Text style={{ color: colors.text, fontSize: desktop ? 40 : wide ? 34 : 32,
                lineHeight: desktop ? 44 : wide ? 38 : 36, fontWeight: "700" }}>
                {featured.title}
              </Text>
              <Text style={styles.heroMetadata}>
                {[featured.locationName, formatDate(featured.startTime, language, true, {timeSeparator:" · "})].filter(Boolean).join(" · ")}
              </Text>
            </View>
            {hasCounts && (
              <View style={[styles.heroCounts, { marginRight: wide ? 0 : 54, maxWidth: desktop ? 330 : 240 }]}>
                {(["sold", "scanned"] as const).map(key => (
                  counts[key] === undefined ? null : <View key={key} style={{flexGrow:1,flexBasis:fontScale > 1.4 ? "100%" : 0,minWidth:0}} testID={`dashboard-featured-${key}`}>
                    <Text style={{ color: colors.text, fontSize: desktop ? 23 : 24, lineHeight: 28, fontVariant: ["tabular-nums"] }}>
                      {counts[key].toLocaleString(language)}
                    </Text>
                    <Text style={styles.heroCountLabel}>
                      {key === "sold" ? language === "ro" ? "Bilete vândute" : "Tickets sold" : language === "ro" ? "Intrări scanate" : "Entries scanned"}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
          <View pointerEvents="none" style={[styles.heroArrow, desktop && { width: 36, height: 36, right: 28, bottom: 28 }]}>
            <ChevronRight size={20} color={colors.text} />
          </View>
        </Pressable>
      ) : null}
      {live && featured && <View style={{ flexDirection: width >= 365 && fontScale < 1.3 ? "row" : "column", gap: desktop ? 12 : 8, maxWidth: desktop ? undefined : 430 }}>
        {!featured.externalTicketUrl && <Action title={copy("dashboardNav.ticketValidation")} secondary icon={ScanLine}
          onPress={() => onOperation("scanner", featured.id)} style={[styles.secondary, { flexGrow: 1, paddingHorizontal: 8, minHeight: 48, maxWidth: desktop ? 196 : undefined }]} />}
        <Action title={copy("dashboardNav.wardrobe")} secondary icon={Shirt}
          onPress={() => onOperation("wardrobe", featured.id)} style={[styles.secondary, { flexGrow: 1, paddingHorizontal: 8, minHeight: 48, maxWidth: desktop ? 196 : undefined }]} />
        {desktop && <Text numberOfLines={1} style={{flex:1, alignSelf:"center", color:colors.muted, textAlign:"right", fontSize:14}}>
          {featured.title}   /   {formatDate(featured.startTime, language)}
        </Text>}
      </View>}
      {empty && <>
        <View style={[styles.panel, { paddingVertical: 28, gap: 16, minHeight: 300, alignItems: "center", justifyContent: "center" }]}>
          <CalendarDays size={20} color={colors.muted}/>
          <Text style={{ color: colors.text, textAlign: "center", fontSize: 20, fontWeight: "700" }}>{copy("dashboardNav.firstEvent")}</Text>
          <Text style={{ color: colors.muted, textAlign: "center", maxWidth: 270, fontSize: 16, lineHeight: 24 }}>{copy("dashboardNav.firstEventHint")}</Text>
        </View>
        <Action title={copy("dashboardNav.newEvent")} icon={Plus} onPress={onNew} style={{alignSelf:"flex-start"}}/>
        <View style={styles.panel}>
          {(["company","profile"] as const).map(item => (
            <Pressable key={item} accessibilityRole="button" onPress={item === "company" ? onCompany : onProfile}
              style={{flexDirection:"row", alignItems:"center", gap:12, paddingVertical:14, borderTopColor:colors.line, borderTopWidth:item === "company" ? 0 : StyleSheet.hairlineWidth}}>
              <View style={{flex:1,gap:4}}>
                <Text style={styles.rowTitle}>{copy(`dashboardNav.${item}`)}</Text>
                <Text style={styles.metadata}>{copy(`dashboardNav.${item}SetupHint`)}</Text>
              </View>
              <Text style={styles.rowTitle}>{copy("dashboardNav.openEvent")}</Text>
            </Pressable>
          ))}
        </View>
      </>}
      {!error && events.length > 0 && <>
      {eventGroup(
        "dashboard.nextEvents",
        upcoming,
        4,
        "upcoming",
      )}
      {eventGroup(
        "dashboard.recentEvents",
        recent,
        2,
        "completed",
      )}
      </>}
    </>
  );
}

function DashboardMiniEvent({
  event,
  onPress,
}: {
  event: DashboardEvent;
  onPress(): void;
}) {
  const { language } = usePreferences();
  return (
    <Pressable
      testID="dashboard-mini-event"
      accessibilityRole="button"
      onPress={onPress}
      style={{
        flexDirection: "row",
        gap: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: "#ffffff14",
        paddingVertical: 20,
        alignItems: "center",
      }}
    >
      <EventImage
        uri={event.bannerUrl}
        style={{
          width: 60,
          height: 60,
          borderRadius: 14,
          backgroundColor: "#ffffff0d",
        }}
      />
      <View style={{ flex: 1, gap: 4 }}>
        <Text
          numberOfLines={1}
          style={styles.rowTitle}
        >
          {event.title}
        </Text>
        <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
          <Text
            numberOfLines={1}
            style={[styles.metadata, { flex: 1 }]}
          >
            {formatDate(event.startTime, language, true, {timeSeparator:" · "})}
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
          <Text
            numberOfLines={1}
            style={[styles.metadata, { flex: 1, opacity: 0.82 }]}
          >
            {event.locationName}
          </Text>
        </View>
      </View>
      <ChevronRight size={18} color={colors.muted}/>
    </Pressable>
  );
}

function ArchiveEvent({
  event, now, onPress, onTemplate,
}: {
  event: DashboardEvent;
  now: number;
  onPress(): void;
  onTemplate(): void;
}) {
  const { copy, language } = usePreferences("copy");
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= 740 && fontScale < 1.4;
  const { sold, capacity } = studioEventMetrics(event);
  const { canUseTemplate } = dashboardEventCapabilities(event, now);
  const start = Date.parse(event.startTime);
  const date = (options: Intl.DateTimeFormatOptions) => Number.isFinite(start)
    ? new Intl.DateTimeFormat(language === "ro" ? "ro-RO" : "en-GB", { ...options, timeZone: "Europe/Bucharest" }).format(start)
    : "—";
  return (
    <View style={[styles.panel, {
      flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "stretch",
      paddingHorizontal: wide ? 20 : 16, paddingVertical: wide ? 20 : 16, gap: wide ? 24 : 12,
    }]}>
      <Pressable testID="dashboard-mini-event" accessibilityRole="button" onPress={onPress}
        style={{ flex: wide ? 1 : undefined, flexDirection: "row", alignItems: "center", gap: wide ? 16 : 12 }}>
        <View style={styles.preview}>
          {event.bannerUrl && <EventImage uri={event.bannerUrl} style={StyleSheet.absoluteFill} fallback="neutral" />}
          <LinearGradient colors={["#0000001f","#000000d6"]} style={StyleSheet.absoluteFill} />
          <Text maxFontSizeMultiplier={1.3} style={{color:colors.text,fontSize:20,lineHeight:26,fontWeight:"700"}}>{date({day:"numeric"})}</Text>
          <Text maxFontSizeMultiplier={1.3} style={{color:colors.text,fontSize:13,lineHeight:18,fontWeight:"700"}}>{date({month:"short"}).replace(/\.$/,"").toUpperCase()}</Text>
        </View>
        <View style={{flex:1,gap:4}}>
          <Text numberOfLines={2} style={styles.rowTitle}>{event.title}</Text>
          <Text style={styles.metadata}>{date({year:"numeric"})} · {date({hour:"2-digit",minute:"2-digit",hour12:false})}</Text>
          {!!event.locationName && <Text numberOfLines={1} style={[styles.metadata, {opacity:0.82}]}>{event.locationName}</Text>}
        </View>
      </Pressable>
      {(sold !== undefined || canUseTemplate) && (
        <View style={{ flexDirection:"row", flexWrap:"wrap", alignItems:"center", columnGap:wide ? 40 : 12, rowGap:8 }}>
          {sold !== undefined && <View>
            <Text style={styles.rowTitle}>{sold.toLocaleString(language)}{capacity !== undefined ? " / " + capacity.toLocaleString(language) : ""}</Text>
            <Text style={styles.metadata}>{copy("dashboard.ticketsSold")}</Text>
          </View>}
          {canUseTemplate && <Action title={copy("eventForm.useAsTemplate")} secondary onPress={onTemplate}
            style={[styles.secondary, {marginLeft:"auto",paddingHorizontal:wide ? 24 : 16, maxWidth:"100%"}]} />}
        </View>
      )}
    </View>
  );
}
