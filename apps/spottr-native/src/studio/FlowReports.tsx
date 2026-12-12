import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle } from "react-native-svg";
import {
  ChevronRight,
  CircleCheck,
  CircleHelp,
  History,
  House,
  ScanLine,
  ShieldCheck,
  Share2,
  SlidersHorizontal,
  Ticket,
  UserCheck,
  UsersRound,
} from "lucide-react-native";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import { useDashboardPolling } from "../dashboard/useDashboardPolling";
import { useAuth } from "../auth/AuthProvider";
import { scannerApi } from "../scanner/runtime";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import type { DashboardEvent } from "../dashboard/data";
import { EventImage, Feedback, Loading } from "../ui/common";
import { Text } from "../ui/Text";
import { FlowBack, PosterTitle, RoundControl, useFlowText } from "./FlowControls";
import { FlowChart, formatAmount } from "./FlowMetrics";
import { Meter } from "./FlowHome";
import { useOperations } from "./useOperations";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Props = {
  event: DashboardEvent;
  page: "social" | "scans";
  exit: () => void;
  open: (page: "scanner" | "team" | "event" | "offline") => void;
  dock: React.ReactNode;
};
type Content = Props & { data: StudioOperations; details: boolean; setDetails: (v: boolean) => void };
const time = (at: string) =>
  new Date(at).toLocaleTimeString("en-GB", {
    timeZone: "Europe/Bucharest",
    hour: "2-digit",
    minute: "2-digit",
  });

function Social({ event, data, details, setDetails, open }: Content) {
  const { t, language } = useFlowText();
  const { wide, desktop } = useFlowLayout();
  const { social, totalRevenueBani: revenue } = data;
  const { attributedRevenueBani: income, attributedTickets: count } = social;
  const percent = income != null && revenue ? Math.round((income / revenue) * 100) : undefined;
  const list = (
    <View>
      {(
        [
          ["shares", "shareHelp", Share2],
          ["groups", "groupHelp", UsersRound],
          ["confirmations", "goingHelp", UserCheck],
        ] as const
      ).map(([key, hint, Icon], i) => (
        <View
          key={key}
          style={[
            s.row,
            {
              gap: 14,
              minHeight: wide && !details ? (desktop ? 146 : 128) : details ? 70 : 60,
              paddingVertical: 8,
            },
            i !== 0 && s.line,
          ]}
        >
          <View
            style={[s.icon, !wide && !details && { width: 24, height: 28, backgroundColor: "transparent" }]}
          >
            <Icon size={20} color={c.pink} />
          </View>
          <View style={{ flex: 1, gap: 5 }}>
            <Text style={s.text}>{t(key)}</Text>
            {(wide || details) && <Text style={s.note}>{t(hint)}</Text>}
          </View>
          <Text style={[s.value, { fontSize: wide ? 26 : 16 }]}>{formatAmount(social[key], language)}</Text>
        </View>
      ))}
    </View>
  );
  const method = (
    <Pressable
      testID="flow-method"
      onPress={() => setDetails(true)}
      accessibilityRole="button"
      style={[s.action, !wide && { backgroundColor: "transparent" }]}
    >
      {wide && <CircleHelp size={20} color={c.ink} />}
      <Text style={[s.text, !wide && { color: c.pink }]}>{t("method")}</Text>
      {!wide && <ChevronRight size={16} color={c.pink} />}
    </Pressable>
  );
  if (details)
    return (
      <>
        {wide && (
          <View style={{ flex: 1.04, gap: 22 }}>
            <View
              style={{
                height: desktop ? 360 : 305,
                borderRadius: 28,
                overflow: "hidden",
                backgroundColor: c.panel,
              }}
            >
              <EventImage uri={event.bannerUrl} style={StyleSheet.absoluteFill} fadeIn={false} />
              <LinearGradient
                colors={["#0000", "#070709ed"]}
                style={[StyleSheet.absoluteFill, { justifyContent: "flex-end", padding: 24, gap: 6 }]}
              >
                <PosterTitle title={event.title} size={desktop ? 62 : 54} />
                <Text style={s.text}>{event.locationName}</Text>
              </LinearGradient>
            </View>
            <View style={s.panel}>
              {(
                [
                  ["event", "edition.overview", House],
                  ["social", "social", Share2],
                  ["team", "edition.team", UsersRound],
                ] as const
              ).map(([target, label, Icon], i) => (
                <Pressable
                  key={target}
                  accessibilityRole="button"
                  style={[s.row, { minHeight: 66 }, i !== 0 && s.line]}
                  onPress={() => (target === "social" ? setDetails(false) : open(target))}
                >
                  <Icon color={c.pink} size={20} />
                  <Text style={[s.text, { flex: 1 }]}>{t(label)}</Text>
                  <ChevronRight color={c.muted} size={16} />
                </Pressable>
              ))}
            </View>
          </View>
        )}
        <View testID="flow-how-counted" style={{ flex: wide ? 1 : undefined, gap: 20 }}>
          <LinearGradient
            style={[s.panel, { gap: 20 }]}
            colors={["#281D24", "#451C2E"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
          >
            <Text style={s.heading}>{t("attribution")}</Text>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[s.row, { justifyContent: "center", paddingVertical: 6 }]}
            >
              {[Share2, UsersRound, Ticket].map((Icon, i) => (
                <React.Fragment key={i}>
                  {i > 0 && <View style={{ height: 1, flex: 1, backgroundColor: "#85405B" }} />}
                  <View
                    style={[
                      s.icon,
                      {
                        width: 48,
                        height: 48,
                        borderRadius: 24,
                        backgroundColor: i === 1 ? c.pink : "#ffffff18",
                      },
                    ]}
                  >
                    <Icon color={c.ink} size={23} />
                  </View>
                </React.Fragment>
              ))}
            </View>
            <Text style={s.text}>{t("attributionHelp")}</Text>
          </LinearGradient>
          <Text style={s.heading}>{t("forEvent", { title: event.title })}</Text>
          {list}
          <View style={[s.panel, { gap: 9 }]}>
            <View style={s.row}>
              <ShieldCheck size={18} color={c.green} />
              <Text style={s.text}>{t("aggregate")}</Text>
            </View>
            <Text style={s.note}>{t("aggregatedHelp")}</Text>
          </View>
        </View>
      </>
    );
  const tickets = (
    <View style={[s.panel, { gap: 18 }, wide && { flex: 1, justifyContent: "space-between" }]}>
      <Text style={s.heading}>{t("impactSales")}</Text>
      {count === null ? (
        <Text style={s.note}>{t("edition.external")}</Text>
      ) : (
        <>
          <View style={s.row}>
            <Text style={[s.value, { fontSize: wide ? 46 : 32 }]}>{formatAmount(count, language)}</Text>
            <Text style={[s.note, { flex: 1 }]}>{t("socialAmount", { n: data.totalTicketsSold })}</Text>
          </View>
          <Meter value={count} max={data.totalTicketsSold} />
        </>
      )}
    </View>
  );
  const people = (
    <View style={[{ gap: 16 }, wide && [s.panel, { flex: 0.88, justifyContent: "space-between" }]]}>
      <Text style={s.heading}>{t("connections")}</Text>
      {wide ? list : <View style={[s.panel, { paddingVertical: 0 }]}>{list}</View>}
      {wide && method}
    </View>
  );
  return (
    <>
      <View style={{ flex: wide ? 1 : undefined, gap: wide ? 22 : 30 }}>
        <LinearGradient
          colors={["#21191E", "#3E1C2C", wide ? "#501F33" : "#84203F"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            s.panel,
            { minHeight: wide ? 300 : 195, gap: 16, overflow: "hidden" },
            wide && { flex: 1.7, padding: 28 },
          ]}
        >
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%">
              {Array.from({ length: 16 }, (_, i) => (
                <Circle
                  key={i}
                  cx="93%"
                  cy="-5%"
                  r={(wide ? 96 : 43) + i * (wide ? 15 : 10)}
                  stroke={"rgba(255,117,166," + (0.25 - i * 0.013) + ")"}
                  fill="none"
                />
              ))}
            </Svg>
          </View>
          <Text style={s.text}>{t("sales")}</Text>
          <View style={[s.row, { flexWrap: "wrap", alignItems: "baseline" }]}>
            <Text style={[s.value, { fontSize: wide ? (desktop ? 78 : 68) : 48, letterSpacing: -2 }]}>
              {formatAmount(income == null ? null : income / 100, language)}
            </Text>
            {income != null && <Text style={s.text}>RON</Text>}
          </View>
          <View style={{ flexGrow: 1 }} />
          <Text style={s.text}>
            {percent != null
              ? t("socialPercent", { percent })
              : income == null
                ? t("edition.external")
                : t("low")}
          </Text>
          <Meter value={income ?? undefined} max={revenue ?? undefined} />
        </LinearGradient>
        {!wide && people}
        {tickets}
        {!wide && method}
      </View>
      {wide && people}
    </>
  );
}

function Admissions({ event, data, open }: Content) {
  const { t, language } = useFlowText();
  const { wide, desktop } = useFlowLayout();
  const { controller, user } = useAuth("account"),
    token = controller.getToken();
  const focused = useIsFocused();
  const { scans } = data;
  const navigation = useNavigation<any>();
  const recent = useQuery({
    queryKey: ["studio-last-scans", user?.id, event.id],
    queryFn: ({ signal }) => scannerApi.historyPage(event.id, token!, "all", undefined, signal),
    enabled: focused && !!token,
    retry: false,
    staleTime: 15000,
  });
  useDashboardPolling(recent.refetch, focused && !!token && Date.parse(event.endTime) > Date.now(), 30000);
  const history = (initialSection: "history" | "tickets") =>
    navigation.navigate("ScannerHistory", {
      studio: true,
      eventId: event.id,
      eventTitle: event.title,
      startTime: event.startTime,
      locationName: event.locationName,
      bannerUrl: event.bannerUrl,
      initialSection,
    });
  const team = (
    <Pressable
      testID="flow-scan-team"
      accessibilityRole="button"
      onPress={() => open("team")}
      style={[s.row, { minHeight: 44 }]}
    >
      <UsersRound size={18} color={c.muted} />
      <Text style={s.note}>
        {scans.staff} {t("staff")}
      </Text>
    </Pressable>
  );
  const refusals = (
    <View style={[s.panel, { gap: 16 }, wide && { flex: 1, justifyContent: "space-between" }]}>
      <View style={[s.row, { alignItems: "flex-start" }]}>
        {(["duplicates", "refusals"] as const).map((field, i) => (
          <View
            key={field}
            style={[
              { gap: 9, flex: 1 },
              i !== 0 && { borderLeftWidth: 1, borderColor: c.line, paddingLeft: 14 },
            ]}
          >
            <Text style={s.note}>{t(i ? "declined" : "duplicates")}</Text>
            <Text style={[s.value, { fontSize: wide ? 39 : 28 }]}>{scans[field] ?? "—"}</Text>
          </View>
        ))}
      </View>
      <Text style={s.note}>
        {scans.recordedSince
          ? t("rejectedHint") +
            " " +
            t("scanSince", {
              date: new Date(scans.recordedSince).toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB", {
                timeZone: "Europe/Bucharest",
                day: "numeric",
                month: "short",
              }),
            })
          : t("missingRejections")}
      </Text>
    </View>
  );
  const all = (
    <View style={{ gap: 14 }}>
      <Text style={s.heading}>{t("gateTotals")}</Text>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Text style={s.text}>{t("admitted")}</Text>
        <Text style={s.value}>{scans.totalScanned}</Text>
      </View>
      <Meter value={scans.totalScanned} max={scans.totalTickets} />
      <Text style={s.note}>{t("gateInfo")}</Text>
    </View>
  );
  return (
    <>
      <View style={{ flex: wide ? 1.31 : undefined, gap: wide ? 22 : 24 }}>
        <View
          style={[
            s.panel,
            { gap: 10, paddingTop: 10 },
            wide && { flex: 1.9, justifyContent: "space-between", padding: 26 },
          ]}
        >
          <View style={[s.row, { justifyContent: "space-between" }]}>
            <Text style={s.text}>
              {scans.totalScanned} / {scans.totalTickets} {t("admitted").toLocaleLowerCase()}
            </Text>
            {team}
          </View>
          <FlowChart data={data} large expanded />
        </View>
        {!wide && all}
        {refusals}
      </View>
      <View
        style={[{ gap: 20 }, wide && [s.panel, { flex: 1, justifyContent: "space-between", padding: 26 }]]}
      >
        {wide && all}
        <View style={{ gap: 12 }}>
          <Text style={s.heading}>{t("recent")}</Text>
          {recent.isError ? (
            <Feedback title={t("opsError")} retry={() => void recent.refetch()} />
          ) : !recent.data ? (
            <Loading />
          ) : recent.data.scans.length ? (
            recent.data.scans.slice(0, desktop ? 4 : 3).map((scan) => (
              <View key={scan.ticketId} style={[s.row, s.line, { minHeight: 52 }]}>
                <CircleCheck size={18} color={c.green} />
                <Text style={[s.text, { flex: 1 }]}>{scan.ticketType}</Text>
                <Text style={s.note}>{time(scan.validatedAt)}</Text>
              </View>
            ))
          ) : (
            <Text style={s.note}>{t("noScans")}</Text>
          )}
        </View>
        <View style={[s.row, { flexWrap: "wrap" }]}>
          {(["tickets", "history"] as const).map((target, i) => {
            const Icon = i ? History : Ticket;
            return (
              <Pressable
                key={target}
                testID={"flow-report-" + target}
                accessibilityRole="button"
                onPress={() => history(target)}
                style={[
                  s.action,
                  { minWidth: 132, flexGrow: 1 },
                  i !== 0 && !wide && { backgroundColor: c.pink },
                ]}
              >
                <Icon size={18} color={c.ink} />
                <Text style={s.text}>{t(i ? "edition.history" : "edition.ticketList")}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </>
  );
}

export function FlowReports(props: Props) {
  const { page, event, exit, dock, open } = props;
  const { t } = useFlowText();
  const [details, setDetails] = useState(false);
  const { wide, top, pad, bottom, inset } = useFlowLayout();
  const active = useIsFocused();
  const live = event.status === "published" && Date.parse(event.endTime) > Date.now();
  const ops = useOperations(event.id, active, live && !details);
  const back = useStudioBack(true, () => (details ? setDetails(false) : exit()));
  const scan = page === "scans";
  const canScan = scan && live && !event.externalTicketUrl && !ops.denied;
  const Content = scan ? Admissions : Social;
  return (
    <StudioBackBoundary enabled {...back}>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: top }} testID={"flow-report-" + page}>
        <View style={[s.row, { paddingHorizontal: pad, paddingBottom: wide ? 24 : 12 }]}>
          <FlowBack onPress={back.back} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text accessibilityRole="header" style={[s.heading, { fontSize: wide ? 31 : 24 }]}>
              {t(details ? "method" : page)}
            </Text>
            {!wide && (
              <Text style={s.note} numberOfLines={1}>
                {event.title}
              </Text>
            )}
          </View>
          {wide && (
            <Text style={[s.note, { maxWidth: "32%" }]} numberOfLines={1}>
              {event.title}
            </Text>
          )}
          {scan && !event.externalTicketUrl && !ops.denied && (
            <RoundControl
              label={t("offline")}
              id="flow-report-offline"
              icon={SlidersHorizontal}
              onPress={() => open("offline")}
            />
          )}
          {!scan && !details && !wide && (
            <RoundControl
              label={t("method")}
              id="flow-method-top"
              icon={CircleHelp}
              onPress={() => setDetails(true)}
            />
          )}
          {canScan && wide && (
            <Pressable
              accessibilityRole="button"
              testID="flow-report-scan"
              onPress={() => open("scanner")}
              style={[s.action, { paddingHorizontal: 34, backgroundColor: c.pink }]}
            >
              <ScanLine size={21} color={c.ink} />
              <Text style={s.text}>{t("scan")}</Text>
            </Pressable>
          )}
        </View>
        {ops.isError && (
          <View style={{ paddingHorizontal: pad }}>
            <Feedback
              title={
                ops.denied
                  ? t("edition.denied")
                  : t("opsError") + (ops.data ? " · " + t("latestData", { time: time(ops.data.asOf) }) : "")
              }
              retry={() => void ops.refetch()}
            />
          </View>
        )}
        {ops.data ? (
          <ScrollView
            key={String(details)}
            contentContainerStyle={{
              flexGrow: 1,
              paddingTop: wide ? 4 : 14,
              paddingHorizontal: pad,
              paddingBottom: wide ? bottom + 12 : inset + 30,
              gap: wide ? 22 : 26,
              flexDirection: wide ? "row" : "column",
            }}
          >
            <Content {...props} data={ops.data} details={details} setDetails={setDetails} />
            {canScan && !wide && (
              <Pressable
                accessibilityRole="button"
                testID="flow-report-scan"
                onPress={() => open("scanner")}
                style={[s.action, { backgroundColor: c.pink }]}
              >
                <ScanLine size={20} color={c.ink} />
                <Text style={s.text}>{t("scan")}</Text>
              </Pressable>
            )}
          </ScrollView>
        ) : ops.isPending ? (
          <Loading />
        ) : null}
        {wide && dock}
      </View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  line: { borderTopWidth: 1, borderColor: c.line },
  heading: { fontSize: 20, fontWeight: "700", letterSpacing: -0.6, color: c.ink, flexShrink: 1 },
  value: { fontSize: 24, fontWeight: "600", color: c.ink, letterSpacing: -0.6, flexShrink: 1 },
  note: { fontSize: 13, lineHeight: 18, color: c.muted, flexShrink: 1 },
  text: { fontSize: 15, lineHeight: 21, fontWeight: "500", color: c.ink, flexShrink: 1 },
  panel: { backgroundColor: c.panel, borderRadius: 24, borderCurve: "continuous", padding: 18 },
  action: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 12,
    minHeight: 50,
    gap: 9,
    borderRadius: 50,
    backgroundColor: "#29292F",
  },
  icon: {
    height: 40,
    width: 40,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#FF044619",
  },
});
