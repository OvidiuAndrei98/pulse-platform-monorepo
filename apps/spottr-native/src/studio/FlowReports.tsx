import React, { useRef, useState } from "react";
import { summaryModel } from "@packages/app-core/studio/summary";
import { brief as b, Counters, RecentEntries, Trail } from "./EventBrief";
import { DesktopScans } from "./DesktopScans";
import { useStudioDesktop } from "./useStudioDesktop";
import { StudioPages } from "./StudioPages";
import { Pressable, ScrollView, StyleSheet, View, type ViewInstance } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle } from "react-native-svg";
import {
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CloudOff, CloudDownload, Link2,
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
import type { StudioFilterGroup, StudioFilterValues } from "@packages/app-core/studio/filters";
import { scanGateName, scanReportGroups, scanReportQuery, scanReportScope, type ScanReportQuery } from "@packages/app-core/studio/scanReport";
import { useDashboardPolling } from "../dashboard/useDashboardPolling";
import { useAuth } from "../auth/AuthProvider";
import { scannerApi } from "../scanner/runtime";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import type { DashboardEvent } from "../dashboard/data";
import { EventImage, Feedback, Loading } from "../ui/common";
import { Text } from "../ui/Text";
import { studioEdition } from "@packages/app-core/studio/flow";
import { phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { PhoneAccountGroup as Group, PhoneAccountRow as Row, phonePanel } from "./AccountSections";
import { MobileEventNav } from "./MobileEventNav";
import { FlowBack, FlowButton, PosterTitle, RoundControl, useFlowText } from "./FlowControls";
import { FlowChart, formatAmount } from "./FlowMetrics";
import { Meter } from "./FlowHome";
import { useOperations } from "./useOperations";
import { StudioFilterButton } from "./StudioFilters";
import { StudioFilterPanel } from "./StudioFilterPanel";
import { studioPageHeading, flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";

type Props = {
  event: DashboardEvent;
  list(): void;
  links(): void;
  page: "social" | "scans";
  initialMethod?: boolean;
  exit: () => void;
  open: (page: "scanner" | "team" | "event" | "offline") => void;
  history(section: "history" | "tickets"): void;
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
            style={[s.panel,!wide && phonePanel, { gap: 20 }]}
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
          <Text style={s.text}>{t("attributionExample")}</Text>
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
    <View style={[s.panel,!wide && phonePanel, { gap: 18 }, wide && { flex: 1, justifyContent: "space-between" }]}>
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
      {wide ? list : <View style={[s.panel, phonePanel, { paddingVertical: 0 }]}>{list}</View>}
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

function Admissions({ event, data, open, history, query }: Content & { query: ScanReportQuery }) {
  const { t, language } = useFlowText();
  const { wide, desktop } = useFlowLayout();
  const { controller, user } = useAuth("account"),
    token = controller.getToken();
  const focused = useIsFocused();
  const { scans } = data;
  const { report } = scans;
  const { gates, rejections } = scanReportScope(scans, query.gateId);
  const showRecent = focused && !!token && !report;
  const recent = useQuery({
    queryKey: ["studio-last-scans", user?.id, event.id],
    queryFn: ({ signal }) => scannerApi.historyPage(event.id, token!, "all", undefined, signal),
    enabled: showRecent,
    retry: false,
    staleTime: 15000,
  });
  useDashboardPolling(recent.refetch, showRecent && Date.parse(event.endTime) > Date.now(), 30000);
  const noEntries = !report && scans.totalScanned === 0 && scans.minutes.every(count => count === 0)
    && !recent.data?.totalScans;
  const showHistory = !report && (!noEntries || recent.isError || !recent.data);
  const team = (
    <Pressable
      testID="flow-scan-team"
      accessibilityRole="button"
      onPress={() => open("team")}
      style={[s.row, { minHeight: 44, gap: 6 }]}
    >
      <UsersRound size={18} color={scans.online ? c.green : c.muted} />
      <Text style={s.note}>
        {scans.online == null ? scans.staff + " " + t("staff") : t("teamConnected", { count: scans.online })}
      </Text>
    </Pressable>
  );
  const refusals = (
    <View style={[s.panel,!wide && phonePanel, { gap: 16 }, !wide && { gap: 12, paddingVertical: 14 }, wide && !noEntries && { flex: 1, justifyContent: "space-between" }]}>
      <View style={[s.row, { alignItems: "flex-start" }]}>
        {(["duplicates", "refusals"] as const).map((field, i) => (
          <View
            key={field}
            style={[
              { gap: 9, flex: 1 },
              i !== 0 && { borderLeftWidth: 1, borderColor: c.line, paddingLeft: 14 },
            ]}
          >
            <Text style={s.note}>{t(i ? "reportOther" : "reportUsed")}</Text>
            <Text style={[s.value, { fontSize: wide ? 39 : 28 }]}>{rejections[field] ?? "—"}</Text>
          </View>
        ))}
      </View>
      <Text style={s.note}>
        {rejections.recordedSince
          ? t("rejectedHint") +
            " " +
            t("scanSince", {
              date: new Date(rejections.recordedSince).toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB", {
                timeZone: "Europe/Bucharest",
                day: "numeric",
                month: "short",
              }),
            })
          : t("missingRejections")}
      </Text>
    </View>
  );
  const all = report ? (
    <View style={[{ gap: 20 }, !wide && phonePanel, !wide && {padding:16, gap:14}]}>
      <View style={[s.row, { justifyContent: "space-between", marginVertical: -10 }]}>
        <Text style={s.heading}>{t("gateBreakdown")}</Text>
        <Pressable accessibilityRole="button" onPress={() => open("team")}
          style={{ minHeight: 44, justifyContent: "center" }}>
          <Text style={[s.text, { color: c.pink }]}>{t("railTeam")}</Text>
        </Pressable>
      </View>
      {gates?.length ? gates.map((gate, index) => (
        <View key={gate.id} testID="flow-report-gate" style={[{ gap: 10 },
          !wide && index > 0 && {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, paddingTop:14}]}>
          <View style={s.row}>
            <Text style={[s.text, { flex: 1, fontSize: 16 }]}>{scanGateName(gate, t)}</Text>
            <Text style={s.note}>{t("reportRecent", { n: gate.recent, minutes: query.entryMinutes })}</Text>
            <Text style={[s.value, { minWidth: 42, fontSize: 18, textAlign: "right" }]}>{gate.total}</Text>
          </View>
          <Meter value={gate.total} max={scans.totalScanned || 1} />
        </View>
      )) : <Text style={s.note}>{t("noScans")}</Text>}
    </View>
  ) : (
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
      <View style={{ flex: wide ? 1.31 : undefined, gap: 22,
        alignSelf: wide && noEntries ? "flex-start" : "stretch" }}>
        <View
          testID="flow-report-chart"
          style={[
            s.panel, !wide && phonePanel,
            { gap: wide ? 10 : 4, paddingTop: 10, paddingBottom: 16 },
            wide && { flex: noEntries ? undefined : 1.9, justifyContent: "space-between", padding: 26 },
          ]}
        >
          <View style={[s.row, { justifyContent: "space-between" }]}>
            <Text style={s.text}>
              {t("regCount", { used: scans.totalScanned, total: scans.totalTickets })}
            </Text>
            {team}
          </View>
          {query.gateId && gates?.[0] && <Text style={[s.note, { color: c.pink }]}>{scanGateName(gates[0], t)}</Text>}
          {noEntries ? <Text style={s.note}>{t("noScans")}</Text> : <FlowChart data={data} report={query} large expanded />}
        </View>
        {!wide && !noEntries && all}
        {(!noEntries || scans.duplicates !== 0 || scans.refusals !== 0) && refusals}
      </View>
      <View
        style={[{ gap: 20 }, wide && [s.panel, { flex: 1, justifyContent: "space-between", padding: 26 }],
          wide && noEntries && { alignSelf: "flex-start" }]}
      >
        {wide && !noEntries && all}
        {showHistory && <View style={{ gap: 12 }}>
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
        </View>}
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
        {report && !event.externalTicketUrl && (
          <Pressable testID="flow-report-offline" accessibilityRole="button" onPress={() => open("offline")}
            style={[s.row, { minHeight: 44, justifyContent: "center", gap: 8 }]}>
            <CloudOff size={17} color={c.muted} /><Text style={s.note}>{t("offline")}</Text>
          </Pressable>
        )}
      </View>
    </>
  );
}

export function FlowReports(props: Props) {
  const desktop = useStudioDesktop();
  if (props.page === "scans" && desktop) return <ReportPage {...props} details={false} setDetails={() => {}} />;
  return <StudioPages initial={{ details: false }} child={props.initialMethod ? { details: true } : undefined} exit={props.exit}>
    {pages => <ReportPage {...props} exit={pages.back} details={pages.current.details}
      setDetails={details => { if (details) pages.push({ details }); else pages.back(); }} />}
  </StudioPages>;
}

function ReportPage(props: Omit<Content, "data">) {
  const { page, event, exit, dock, open } = props;
  const { t } = useFlowText();
  const { details } = props;
  const { wide, top, pad, bottom, inset } = useFlowLayout();
  const active = useIsFocused();
  const desktop = useStudioDesktop();
  const anchor = useRef<ViewInstance>(null);
  const [values, apply] = useState<StudioFilterValues>({});
  const [panel, show] = useState<StudioFilterGroup[]>();
  const query = scanReportQuery(values);
  const scan = page === "scans";
  const [lookup, setLookup] = useState<"history" | "tickets">();
  const [desktopStats, setDesktopStats] = useState(false);
  const setup = !desktop && scan && !details && studioEdition(event, Date.now()).canPrepare;
  const statistics = scan && (desktop ? desktopStats : !setup);
  const { language } = useFlowText();
  const live = event.status === "published" && Date.parse(event.endTime) > Date.now();
  const ops = useOperations(event.id, active, live && (scan || !details), statistics && !desktop ? query : undefined);
  const report = ops.data?.scans.report;
  const back = useStudioBack(active, () => panel ? show(undefined) : lookup ? setLookup(undefined) : desktopStats ? setDesktopStats(false) : exit(), !!panel || !!lookup || desktopStats);
  const canScan = scan && live && Date.now()<Date.parse(event.accessEndsAt ?? event.endTime) && !event.externalTicketUrl && !ops.denied && !ops.missing;
  if (desktop && scan && lookup) return <StudioBackBoundary enabled={active} {...back}>
    <DesktopScans event={event} lookup pane={lookup} change={setLookup} close={back.back}/>
  </StudioBackBoundary>;
  if (setup) {
    const words = summaryModel(event, Date.now(), language, ops.data).copy;
    const phone = phoneCopy(words.ro);
    return <StudioBackBoundary enabled={active} {...back}>
      <ScrollView {...studioScrollProps} testID="studio-prepare" contentContainerStyle={{paddingTop:top,paddingHorizontal:pad,paddingBottom:inset+16,gap:20}}>
        <View style={b.row}><FlowBack onPress={back.back}/><View style={{flex:1}}>
          <Text style={s.heading}>{words.prepare}</Text><Text style={b.sub}>{event.title}</Text>
        </View></View>
        {ops.isError && <Feedback title={t("opsError")} retry={()=>void ops.refetch()}/>}
        <Group>
          <Row testID="prepare-team" first icon={UsersRound} title={phone.team} onPress={()=>open("team")}/>
          <Row testID="prepare-links" icon={Link2} title={phone.links} detail={words.scanOnly} onPress={props.links}/>
          {canScan && <Row testID="prepare-offline" icon={CloudDownload} title={phone.offline} onPress={()=>open("offline")}/>}
        </Group>
        <Group>
          <Row testID="prepare-ticket" first icon={Ticket} title={words.search} onPress={()=>props.history("tickets")}/>
          <Row testID="prepare-history" icon={History} title={words.history} onPress={()=>props.history("history")}/>
          <Row testID="prepare-statistics" icon={ShieldCheck} title={phone.statistics} onPress={()=>props.setDetails(true)}/>
        </Group>
        {canScan && <FlowButton squircle stacked id="flow-report-scan" icon={ScanLine} label={t("scan")} onPress={()=>open("scanner")}/>}
      </ScrollView>
    </StudioBackBoundary>;
  }
  if (scan && !statistics) {
    const model = summaryModel(event, Date.now(), language, ops.data);
    const words = model.copy;
    const title = desktop ? words.admissions : t("scanTools");
    const item = (Icon: typeof UsersRound, name:string, press:()=>void, detail?:string, id?:string) =>
      <Pressable testID={id} accessibilityRole="button" style={b.line} onPress={press}>
        <View style={b.icon}><Icon size={18} color="#ff7394"/></View>
        <View style={{flex:1}}><Text style={b.text}>{name}</Text>{detail && <Text style={b.sub}>{detail}</Text>}</View>
        <ChevronRight size={16} color={c.muted}/>
      </Pressable>;
    return <StudioBackBoundary enabled={active} {...back}>
      <ScrollView {...studioScrollProps} testID="flow-report-scans" contentContainerStyle={[b.stack,{paddingTop:top,paddingHorizontal:pad,paddingBottom:wide?bottom:110}]}>
        <MobileEventNav page="scans" onBack={back.back}/>
        <Trail model={model} event={event.title} title={title} list={props.list}/>
        <View style={b.split}>
          <View style={{flex:1}}><Text style={[b.title,!wide && {fontSize:21,lineHeight:26}]}>{title}</Text><Text style={b.sub}>{event.title}</Text></View>
          {canScan && <FlowButton squircle id="flow-report-scan" label={t("scan")} icon={ScanLine}
            compactStyle={{minHeight:44,paddingHorizontal:wide?20:12}} onPress={()=>open("scanner")}/>}
        </View>
        {ops.isError ? <Feedback title={ops.denied ? t("edition.denied") : t("opsError")} retry={()=>void ops.refetch()}/> : !ops.data ? <Loading/> : <>
          <Counters model={model}/>
          <View style={desktop ? b.columns : b.stack}>
            {desktop ? <View style={{flex:1.8}}><RecentEntries id={event.id} data={ops.data} model={model}
              history={()=>setLookup("history")} search={()=>setLookup("tickets")}/></View> :
              <View style={b.panel}>
                {item(History, words.history, ()=>props.history("history"), undefined, "flow-report-history")}
                {item(Ticket, words.search, ()=>props.history("tickets"), undefined, "flow-report-tickets")}
              </View>}
            <View style={[b.panel, desktop && {flex:1}]}>
              <Text style={b.h2}>{words.prepare}</Text>
              {item(Link2, words.links, props.links, words.scanOnly)}
              {item(UsersRound, words.staff, ()=>open("team"), model.members == null ? "—" : words.members(model.members))}
              {canScan && item(CloudDownload, words.offline, ()=>open("offline"),undefined,"flow-report-offline")}
              <Pressable accessibilityRole="button" testID="flow-report-statistics" onPress={()=>desktop ? setDesktopStats(true) : props.setDetails(true)} style={b.row}>
                <Text style={b.link}>{words.statistics}</Text><ChevronRight size={15} color={c.pink}/>
              </Pressable>
            </View>
          </View>
        </>}
      </ScrollView>
    </StudioBackBoundary>;
  }
  if (desktop && scan) return <StudioBackBoundary enabled={active} {...back}>
    <View style={{flex:1, backgroundColor:c.bg}}>
      {ops.isError && <Feedback title={ops.denied ? t("edition.denied") : t("opsError")} retry={()=>void ops.refetch()}/>}
      {ops.data ? <DesktopScans eventPicker={<FlowBack onPress={back.back}/>} event={event} data={ops.data} canScan={canScan} offline={!event.externalTicketUrl && !ops.denied && !ops.missing} open={open}/> : ops.isPending ? <Loading/> : null}
    </View>
  </StudioBackBoundary>;
  return (
    <StudioBackBoundary enabled={active} {...back}>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: top }} testID={"flow-report-" + page}>
        {scan && <MobileEventNav page="scans" horizontal={pad} />}
        <View style={[studioPageHeading, { paddingHorizontal: pad }]}>
          <FlowBack onPress={back.back} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text accessibilityRole="header" style={[s.heading, { fontSize: wide ? 31 : 24 }]}>
              {scan && !desktop ? summaryModel(event, Date.now(), language, ops.data).copy.statistics : t(details && !scan ? "method" : page)}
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
          {scan && report && <StudioFilterButton ref={anchor} id="flow-report-filter"
            label={t("reportFilters")} icon={SlidersHorizontal} badge={Object.keys(values).length}
            onPress={() => show(scanReportGroups(report, t))} />}
          {scan && ops.data && !report && !event.externalTicketUrl && !ops.denied && !ops.missing && (
            <RoundControl
              label={t("offline")}
              id="flow-report-offline"
              icon={CloudOff}
              onPress={() => open("offline")}
            />
          )}
          {canScan && wide && (
            <FlowButton squircle id="flow-report-scan" label={t("scan")} icon={ScanLine}
              compactStyle={{ minHeight: 50, paddingHorizontal: 34 }} onPress={() => open("scanner")} />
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
            {Object.keys(values).length > 0 && <Pressable accessibilityRole="button" style={s.action} onPress={() => apply({})}>
              <Text style={s.text}>{t("mReset")}</Text>
            </Pressable>}
          </View>
        )}
        {ops.data ? (
          <ScrollView
            {...studioScrollProps}
            testID="flow-report-body"
            key={String(details)}
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: pad,
              paddingBottom: wide ? bottom + 12 : canScan ? 16 : inset + 30,
              gap: wide ? 22 : report ? 14 : 26,
              flexDirection: wide ? "row" : "column",
            }}
          >
            {scan && report && !desktop && <View style={[phonePanel,{padding:4,flexDirection:"row"}]}>
              {[15,30,60].map(period=><Pressable key={period} accessibilityRole="tab" testID={"report-period-"+period}
                accessibilityState={{selected:query.entryMinutes===period}} onPress={()=>apply({...values,entryMinutes:String(period)})}
                style={{flex:1,minHeight:40,borderRadius:22,alignItems:"center",justifyContent:"center",backgroundColor:query.entryMinutes===period?"#39393f":"transparent"}}>
                <Text style={s.text}>{period} min</Text></Pressable>)}
            </View>}
            {scan ? <Admissions {...props} query={query} data={ops.data} /> : <Social {...props} data={ops.data} />}
          </ScrollView>
        ) : ops.isPending ? (
          <Loading />
        ) : null}
        {canScan && ops.data && !wide && (
          <View style={{ paddingHorizontal: pad, paddingTop: 10, paddingBottom: inset }}>
            <FlowButton squircle id="flow-report-scan" label={t("scan")} icon={ScanLine}
              compactStyle={{ minHeight: 50 }} onPress={() => open("scanner")} />
          </View>
        )}
        {wide && dock}
        {panel && <StudioFilterPanel title={t("scans")} groups={panel} anchor={anchor} values={values}
          count={() => null} onApply={apply} onClose={() => show(undefined)} />}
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
