import React, { useLayoutEffect, useState, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View, Keyboard, type ScrollViewInstance } from "react-native";
import {
  CalendarClock,
  CalendarDays,
  ChevronRight,
  History,
  Plus,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { campaignInterval } from "@packages/app-core/dashboard/polling";
import {
  campaignPeriod,
  studioCopy,
  type CampaignFilter,
} from "@packages/app-core/dashboard/financialStudio";
import {
  promotionEventChoices, promotionLabels, promotionFormats,
  studioCampaignDays,
  studioCampaigns,
  studioPromotionEligibility,
} from "@packages/app-core/studio/promotions";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import { shiftCalendarDay, DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import { Text } from "../ui/Text";
import { GlassSegmentedControl } from "../ui/GlassSegmentedControl";
import { EventImage, Feedback, Loading } from "../ui/common";
import { useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { useEventClock } from "../data/useEventClock";
import { useDashboardQuery } from "../dashboard/common";
import { useDashboardPolling } from "../dashboard/useDashboardPolling";
import { Promotions } from "../dashboard/Promotions";
import {
  promotionDates,
  type OrganizerProfile,
  type Campaign,
  type DashboardEvent,
  type Plan,
} from "../dashboard/data";
import { useStudioBack, StudioBackBoundary } from "../dashboard/StudioBack";
import { desktopLedger } from "@packages/app-core/studio/finance";
import { useStudioDesktop } from "./useStudioDesktop";
import { PhoneAccountGroup, PhoneAccountRow } from "./AccountSections";
import { LedgerRow, d } from "./DesktopLedger";
import { StudioPicker } from "./StudioPicker";
import { StudioSearch, StudioFilters, StudioFilterChips } from "./StudioFilters";
import { brief as b } from "./EventBrief";
import { PromotionEventPicker, PromotionHeading } from "./PromotionSetup";
import { FlowBack, PosterTitle, useFlowText } from "./FlowControls";
import { useRailLock } from "./StudioRail";
import { pageLayout } from "../ui/pageLayout";
import { studioPageHeading, studioTitleRow, flowColors as c, useFlowLayout } from "./flowTheme";
import { StudioPages, type PageActions } from "./StudioPages";

type Screen =
  | { page: "overview" | "insights" | "picker" }
  | { page: "placement"; id: string }
  | { page: "period"; id: string; placement: Plan["placement"] }
  | { page: "checkout"; id: string; plan: Plan }
  | { page: "receipt"; campaign: string };
type Props = {
  returnCampaignId?: string;
  receiptId?: string;
  onReceipt?(id: string): void;
  active: boolean;
  events: DashboardEvent[];
  eventId?: string;
  exit(): void;
  dock?: React.ReactNode;
};
const placements = ["home_banner", "feed"] as const;
const statuses = ["active", "scheduled", "pending_payment", "completed", "cancelled"] as const;
function Cover({
  event,
  title,
  short,
  preview,
  top,
  bottom,
  hero = false,
}: {
  hero?: boolean;
  event?: DashboardEvent;
  title: string;
  short?: boolean;
  preview?: boolean;
  top: React.ReactNode;
  bottom: React.ReactNode;
}) {
  const { wide, width } = useFlowLayout();
  return (
    <View
      style={[
        s.poster,
        {
          minHeight: short
            ? wide
              ? 148
              : 132
            : hero
              ? wide
                ? Math.min(390, width * 0.27)
                : width < 360
                  ? 215
                  : 282
              : wide
                ? 224
                : width < 360
                  ? 175
                  : 206,
        },
        preview && { minHeight: wide && width >= 1080 ? 270 : 200, gap: 12 },
      ]}
    >
      <EventImage uri={event?.bannerUrl} fadeIn={false} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={["#05051098", "#09091120", "#070709ed"]} style={StyleSheet.absoluteFill} />
      <View style={s.line}>{top}</View>
      <View style={{ gap: 7 }}>
        <PosterTitle title={title} size={short ? 24 : preview ? wide ? 46 : 34 : wide ? 54 : width < 360 ? 34 : 43} />
        <View style={s.line}>{bottom}</View>
      </View>
    </View>
  );
}
function Results({ rows, plain, ledger }: { rows: Campaign[]; plain?: boolean; ledger?: boolean }) {
  const { t, language } = useFlowText();
  const { impressions, clicks, ctr } = studioCampaigns(rows);
  const { wide, width } = useFlowLayout(),
    vertical = wide && plain;
  const vals = [
    [t("advViews"), impressions],
    [t("advClicks"), clicks],
    [
      "CTR",
      ctr == null
        ? "—"
        : ctr.toLocaleString(language === "ro" ? "ro-RO" : "en-GB", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }) + "%",
    ],
  ];
  return (
    <View
      testID="flow-adv-results"
      style={{
        gap: 8,
        flexDirection: vertical ? "column" : "row",
        justifyContent: "space-between",
        paddingVertical: 12,
      }}
    >
      {vals.map(([label, value], i) => (
        <View
          key={label}
          style={{
            flexShrink: 1,
            flex: ledger ? 1 : undefined,
            gap: 5,
            alignItems: ledger ? "flex-start" : vertical
              ? "flex-start"
              : !plain || i === 1
                ? "center"
                : i === 2
                  ? "flex-end"
                  : "flex-start",
            flexDirection: ledger || plain ? "column" : "column-reverse",
          }}
        >
          <Text style={s.note}>{label}</Text>
          <Text style={[s.name, { fontSize: ledger ? width < 980 ? 18 : 24 : wide ? 30 : 22, fontVariant: ["tabular-nums"] }]}>{value}</Text>
        </View>
      ))}
    </View>
  );
}
export function FlowPromotions(props: Props) {
  const { eventId } = props;
  const receipt = props.returnCampaignId ?? props.receiptId;
  const initial: Screen = receipt ? { page: "receipt", campaign: receipt } :
    eventId ? { page: "placement", id: eventId } : { page: "overview" };
  return <StudioPages<Screen> initial={initial} exit={props.exit}>
    {pages => <PromotionPage {...props} pages={pages} active={props.active && pages.focused} />}
  </StudioPages>;
}

function PromotionPage({ active, events, eventId, returnCampaignId, onReceipt, pages, dock }: Props & { pages: PageActions<Screen> }) {
  const { user } = useAuth("account"),
    { t, language } = useFlowText(),
    { copy } = usePreferences("copy");
  const { desktop, width, wide, top, pad, bottom, inset } = useFlowLayout();
  const screen = pages.current, page = screen.page;
  const expandedLayout = useStudioDesktop();
  const [search, query] = useState(""),
    [eventSearch, find] = useState("");
  const [format, chooseFormat] = useState<Plan["placement"]>();
  const ui = promotionLabels(language);
  const [values, apply] = useState<StudioFilterValues>({});
  const list = useRef<ScrollViewInstance>(null);
  const [receiptTitle, setReceiptTitle] = useState<string>();
  const showingReceipt = receiptTitle !== undefined;
  // Checkout and its receipt share a route to preserve the operation and Back target.
  useLayoutEffect(() => {
    if (showingReceipt) list.current?.scrollTo({ y: 0, animated: false });
  }, [showingReceipt]);
  const push = (next: Screen) => {
    Keyboard.dismiss();
    pages.push(next);
  };
  const back = () => {
    Keyboard.dismiss();
    pages.back();
  };
  const boundary = useStudioBack(active, back);
  const now = useEventClock(),
    labels = studioCopy(language);
  const locale = language === "ro" ? "ro-RO" : "en-GB";
  const day = (value: string) =>
    new Date(value).toLocaleDateString(locale, {
      timeZone: DISCOVERY_TIME_ZONE,
      day: "numeric",
      month: "short",
    });
  const windowLabel = (start: string, end: string) => {
    if (start === end) return day(start);
    // The catalog uses Bucharest calendar days. Leave timestamp-based campaign
    // periods to the timezone-aware formatter, including month boundaries.
    if (start.length === 10 && end.length === 10 && start.slice(0,7) === end.slice(0,7))
      return Number(start.slice(-2)) + "–" + day(end);
    const first = day(start), last = day(end);
    return first === last ? first : first + " – " + last;
  };
  const label = (p: Plan["placement"]) => t(p === "home_banner" ? "advBanner" : "advStandard");
  const summary = page === "overview" || page === "insights";
  const payment = page === "checkout" || page === "receipt";
  useRailLock(active && payment && (!expandedLayout || page === "checkout" || !!returnCampaignId));
  const campaigns = useDashboardQuery<Campaign[] | null>("/dashboard/promotions", active && summary);
  const catalog = useDashboardQuery<Plan[] | null>(
    "/dashboard/promotions/plans",
    active && page !== "insights" && !payment,
  );
  const profile = useDashboardQuery<OrganizerProfile>(
    "/dashboard/organizer/profile/" + user?.id,
    active && page === "checkout",
  );
  useDashboardPolling(campaigns.refetch, active && summary, campaignInterval(campaigns.data));
  const source = summary ? campaigns : catalog;
  const plans = catalog.data ?? [];
  const edition = "id" in screen ? events.find((item) => item.id === screen.id) : undefined;
  const issue = studioPromotionEligibility(edition, plans, now);
  const noPeriod = !expandedLayout && page === "placement" && !source.isError && issue === "tooShort";
  const setup = page === "picker" || page === "placement" || page === "period";
  const configuring = setup || page === "checkout";
  const horizontal = expandedLayout && width >= 1080;
  const results = (filters: StudioFilterValues) =>
    studioCampaigns(campaigns.data ?? [], {
      now,
      search: page === "overview" && !expandedLayout ? "" : search,
      status: filters.status as CampaignFilter,
    });
  const { rows, active: live, next, counts } = results(page === "overview" && !expandedLayout ? {} : values);
  const reset = () => list.current?.scrollTo({ y: 0, animated: false });
  const selection = {
    values,
    groups: [
      {
        key: "status",
        label: t("advState"),
        options: statuses.map((value) => ({
          value,
          label: copy("promotions.status." + value) + "  ·  " + counts[value],
        })),
      },
    ],
    onApply: (next: StudioFilterValues) => {
      apply(next);
      reset();
    },
  };
  const titles = {
    overview: t("hub.promotions"),
    picker: t("advPick"),
    placement: labels.create,
    period: t("advPeriod"),
    insights: t("advInsights"),
    checkout: t("advCheckout"),
    receipt: t("advReceipt"),
  };
  const subtitle = page === "overview"
    ? t("advOverview", { active: live.length, scheduled: counts.scheduled })
    : page === "insights"
      ? (values.status ? copy("promotions.status." + values.status) : t("advAll")) + " · " + t("advTotal")
      : "";
  const see = (campaign: Campaign) => {
    if (expandedLayout && onReceipt) onReceipt(campaign.id);
    else push({ page: "receipt", campaign: campaign.id });
  };
  const campaignCard = (campaign: Campaign, compact = false) => {
    const days = studioCampaignDays(campaign, now),
      n = days.findIndex((d) => d.state === "current") + 1;
    const item = events.find((e) => e.id === campaign.eventId);
    const period = windowLabel(campaign.startsAt, new Date(Date.parse(campaign.endsAt) - 1).toISOString());
    const { ctr } = studioCampaigns([campaign]);
    return (
      <Pressable
        key={campaign.id}
        testID="flow-adv-campaign"
        accessibilityRole="button"
        onPress={() => see(campaign)}
        style={{ flexDirection: wide && !compact ? "row" : "column", gap: wide ? 28 : 12 }}
      >
        <View style={{ flex: wide && !compact ? 1 : undefined, minWidth: 0, gap: 6 }}>
          <Cover
            event={item}
            title={campaign.eventTitle}
            short={compact}
            hero={!compact}
            top={
              <>
                <View
                  style={[
                    s.dot,
                    {
                      backgroundColor:
                        campaign.status === "active"
                          ? c.pink
                          : campaign.status === "scheduled"
                            ? "#ffd380"
                            : c.muted,
                    },
                  ]}
                />
                <Text style={[s.caption, { flex: 1 }]}>{copy("promotions.status." + campaign.status)}</Text>
                <Text style={s.caption}>{compact ? period : label(campaign.placement)}</Text>
              </>
            }
            bottom={
              <>
                <Text style={[s.caption, { flex: 1 }]}>{compact ? label(campaign.placement) : period}</Text>
                {compact ? (
                  <Text style={s.caption}>
                    {campaign.clicksCount} {t("advClicks")} ·{" "}
                    {ctr === null ? "—" : ctr.toLocaleString(locale, { maximumFractionDigits: 2 }) + "%"}
                  </Text>
                ) : (
                  n > 0 && <Text style={s.caption}>{t("advDay", { day: n, total: days.length })}</Text>
                )}
              </>
            }
          />
          {!compact && (
            <View style={[s.line, { gap: 4, paddingHorizontal: 18 }]}>
              {days.map((d) => (
                <View
                  key={d.date}
                  style={{
                    height: 4,
                    flex: 1,
                    borderRadius: 4,
                    backgroundColor: d.state === "upcoming" ? "#4E4C55" : c.pink,
                  }}
                />
              ))}
            </View>
          )}
        </View>
        {!compact && <Results rows={[campaign]} plain />}
      </Pressable>
    );
  };
  function eventPoster(event: DashboardEvent) {
    const placement = screen.page === "period" ? label(screen.placement) : "";
    return (
      <Cover
        event={event}
        title={event.title}
        preview={!noPeriod}
        top={
          <View style={s.badge}>
            <Text style={s.caption}>
              {t(noPeriod ? "advHomePreview" : "advPreview")}
            </Text>
          </View>
        }
        bottom={
          <Text style={s.caption}>
            {(placement ? [event.city, placement] : [day(event.startTime), !noPeriod && event.locationName, event.city])
              .filter(Boolean).join("   ·   ")}
          </Text>
        }
      />
    );
  }
  const footer = summary
    ? ([
        Plus,
        labels.create,
        () => {
          find("");
          push({ page: "picker" });
        },
      ] as const)
    : page === "placement"
      ? ([
          CalendarDays,
          t(noPeriod ? "advChooseOther" : "advChange"),
          () => {
            if (pages.parent?.page === "picker") return boundary.back();
            find("");
            push({ page: "picker" });
          },
        ] as const)
      : null;
  const FooterIcon = footer?.[0];
  const inlineAction = setup && !noPeriod;
  const action = footer && FooterIcon && (
    <Pressable
      accessibilityRole="button"
      testID="flow-adv-action"
      onPress={footer[2]}
      style={[s.line, s.action, {
        alignSelf: horizontal && inlineAction ? "flex-start" : "stretch",
        minHeight: inlineAction || summary ? 44 : 53,
        backgroundColor: summary || noPeriod ? c.pink : "#242428",
      }]}
    >
      <FooterIcon color={c.ink} size={19} />
      <Text style={s.label}>{footer[1]}</Text>
    </Pressable>
  );

  function configure(event: DashboardEvent, choices: React.ReactNode) {
    return <View style={s.setup}>
      <Text style={b.sub}>{event.title} · {day(event.startTime)}</Text>
      {choices}
    </View>;
  }

  function body() {
    if (payment)
      return (
        <Promotions
          events={events}
          initialEventId={screen.page === "checkout" ? screen.id : undefined}
          studioOffer={screen.page === "checkout" ? screen.plan : undefined}
          studioReceiptId={screen.page === "receipt" ? screen.campaign : undefined}
          desktopReceipt={expandedLayout && page === "receipt"}
          onReceiptTitle={setReceiptTitle}
          studioPreview={(event, plan, date) => (
            <Cover event={event} title={event.title} short
              top={<Text style={s.caption}>{copy(plan.placement === "home_banner" ? "promotions.bannerName" : "promotions.feedName")} · {copy("promotions.plans." + plan.id + ".name")}</Text>}
              bottom={<>
                <Text style={[s.caption, { flex: 1 }]}>
                  {date && windowLabel(date, shiftCalendarDay(date, plan.days - 1)) + " · " + t("advZone")}
                </Text>
                <Text style={s.label}>{copy("promotions.amount", { amount: plan.amountRon })}</Text>
              </>} />
          )}
          returnCampaignId={returnCampaignId}
          onExitCreate={back}
          profile={profile.isError ? undefined : profile.data}
          profileLoading={profile.isPending}
          profileError={profile.isError}
          onRetryProfile={() => void profile.refetch()}
        />
      );
    if (source.isPending) return <Loading />;
    if (source.isError)
      return <Feedback title={copy("promotions.loadFailed")} retry={() => void source.refetch()} />;
    if (page === "overview") {
      const coming = events.find((e) => e.id === next?.eventId);
      return (
        <>
          {live.length ? (
            live.map((item) => campaignCard(item))
          ) : (
            <Text style={s.note}>{t(rows.length ? "advInactive" : "advEmpty")}</Text>
          )}
          {next && (
            <View style={{ gap: 14, borderTopWidth: 1, borderColor: c.line, paddingTop: 20 }}>
              <Text style={s.name}>{copy("promotions.status.scheduled")}</Text>
              <Pressable
                testID="flow-adv-upcoming"
                accessibilityRole="button"
                onPress={() => see(next)}
                style={[s.line, { gap: 14 }]}
              >
                <EventImage
                  uri={coming?.bannerUrl}
                  style={{ height: wide ? 80 : 99, width: wide ? 80 : 91, borderRadius: 18 }}
                />
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={s.name}>{next.eventTitle}</Text>
                  <Text style={s.note}>
                    {campaignPeriod(next, locale)} · {label(next.placement)}
                  </Text>
                </View>
                <ChevronRight color={c.muted} size={16} />
              </Pressable>
            </View>
          )}
        </>
      );
    }
    if (page === "insights")
      return (
        <>
          <LinearGradient
            style={{ borderRadius: 20, paddingHorizontal: wide ? 32 : 12, paddingVertical: 8 }}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.3 }}
            colors={["#241A25", "#3E1F2D", "#6B192E"]}
          >
            <Results rows={rows} />
          </LinearGradient>
          {rows.length ? (
            rows.map((item) => campaignCard(item, true))
          ) : (
            <Text style={s.note}>{labels.noMatch}</Text>
          )}
        </>
      );
    if (page === "picker") return <PromotionEventPicker
      choices={promotionEventChoices(events, plans, now, eventSearch, language)}
      query={eventSearch}
      compact={!expandedLayout || width < 900}
      search={term => { find(term); reset(); }}
      select={id => {
        Keyboard.dismiss();
        const next: Screen = { page: "placement", id };
        if (pages.parent?.page === "placement") pages.replace(next, "parent");
        else pages.push(next);
      }}
    />;
    if (noPeriod && edition) return (
      <>
        {eventPoster(edition)}
        <View accessibilityRole="alert" style={s.notice} testID="flow-adv-no-period">
          <CalendarClock color="#ffbf78" size={21} />
          <View style={{ flex: 1, gap: 8 }}>
            <Text style={s.label}>{t("advNoPeriod")}</Text>
            <Text style={[s.note, { color: "#d5cfd3", lineHeight: 17 }]}>{t("advNoPeriodHint")}</Text>
          </View>
        </View>
        <Text style={s.note}>{t("advPrevious")}</Text>
      </>
    );
    if (!edition || issue) return <>
      <Text accessibilityRole="alert" style={s.note}>
        {copy(issue === "tooShort" ? "promotions.eventTooSoon" : "promotions.ineligible." + (issue || "missing"))}
      </Text>
      {action}
    </>;
    if (screen.page === "placement") {
      const formats = promotionFormats(plans,edition.endTime,now);
      const selected = formats.find(item => item.placement === format && item.price != null) ?? formats.find(item => item.price != null);
      return configure(edition, <>
        {formats.map(({placement,price})=>{
          const checked=selected?.placement===placement;
          return <Pressable key={placement} testID={"flow-adv-"+placement} accessibilityRole="radio"
            accessibilityState={{checked,disabled:price==null}} disabled={price==null} onPress={()=>chooseFormat(placement)}
            style={[b.panel,b.row,{gap:14,opacity:price == null ? .55 : 1},checked&&{backgroundColor:"#32131e",borderColor:"#a8415b"}]}>
            <View style={{width:18,height:18,borderRadius:9,borderColor:checked?c.pink:"#65656c",borderWidth:checked?5:1,backgroundColor:checked?"white":"#242429"}}/>
            <View style={{flex:1,gap:5}}><Text style={b.text}>{label(placement)}</Text>
              <Text style={b.sub}>{t(placement==="feed"?"advListings":"advCarousel")} · {price==null?copy("promotions.eventTooSoon"):t("advFrom",{price})}</Text>
            </View>
          </Pressable>;
        })}
        <View style={[b.row,{justifyContent:"flex-end",paddingTop:10}]}>
          <Pressable accessibilityRole="button" onPress={back} style={[b.pill,!wide&&{flex:1}]}><Text style={b.text}>{ui.cancel}</Text></Pressable>
          <Pressable testID="flow-format-continue" accessibilityRole="button" disabled={!selected} style={[b.pill,{backgroundColor:c.pink},!wide&&{flex:1}]}
            onPress={()=>selected && push({page:"period",id:edition.id,placement:selected.placement})}><Text style={b.text}>{ui.continue}</Text></Pressable>
        </View>
      </>);
    }
    if (screen.page === "period") {
      const offers = plans.filter((p) => p.placement === screen.placement);
      const hold = offers[0]?.reservationSeconds;
      const canSwitch = plans.some(p => p.placement !== screen.placement &&
        promotionDates(p, edition.endTime, new Date(now)).length > 0);
      return configure(edition,
        <>
          {canSwitch && <GlassSegmentedControl
            value={screen.placement}
            onChange={placement => pages.replace({ ...screen, placement })}
            options={placements.map(value => ({
              value, label: label(value), testID: "flow-adv-switch-" + value,
            }))}
          />}
          <Text style={s.note}>{t(screen.placement === "feed" ? "advListings" : "advCarousel")}</Text>
          <Text style={s.name}>{t("advChoose")}</Text>
          <View style={{ gap: 10 }}>
            {offers.map((p) => {
              const first = promotionDates(p, edition.endTime, new Date(now))[0];
              return (
                <Pressable
                  key={p.id}
                  accessibilityRole="button"
                  testID={"flow-adv-plan-" + p.id}
                  disabled={!first}
                  accessibilityState={{ disabled: !first }}
                  onPress={() => push({ page: "checkout", id: edition.id, plan: p })}
                  style={[s.line, s.option, s.menu, wide && { minHeight: 76, paddingVertical: 12 }, { opacity: first ? 1 : 0.6 }]}
                >
                  <CalendarDays color={c.pink} size={20} />
                  <View style={{ flex: 1, gap: 5 }}>
                    <Text style={s.label}>{copy("promotions.plans." + p.id + ".name")}</Text>
                    <Text style={s.note}>
                      {first
                        ? windowLabel(first, shiftCalendarDay(first, p.days - 1)) + " · " + t("advZone")
                        : copy("promotions.eventTooSoon")}
                    </Text>
                  </View>
                  <Text style={s.label}>{copy("promotions.amount", { amount: p.amountRon })}</Text>
                  {!!first && <ChevronRight size={14} color={c.muted} />}
                </Pressable>
              );
            })}
          </View>
          {!offers.length && <Text style={s.note}>{copy("promotions.ineligible.catalog")}</Text>}
          {screen.placement === "home_banner" && !!hold && (
            <Text style={s.note}>{copy("promotions.reservationTime", { minutes: hold / 60 })}</Text>
          )}
        </>
      );
    }
    return null;
  }
  if (page === "overview") {
    const eligible = promotionEventChoices(events,plans,now,"",language);
    if (!expandedLayout) {
      return <StudioBackBoundary {...boundary} enabled={active}>
        <ScrollView testID="flow-adv-overview" contentContainerStyle={[b.stack, {
          paddingHorizontal: pad, paddingTop: top, paddingBottom: bottom + 32,
        }]}>
          <View style={[b.row, { gap: 12 }]}>
            <FlowBack onPress={boundary.back} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text accessibilityRole="header" style={[b.title, { fontSize: 24, lineHeight: 30 }]}>{titles.overview}</Text>
              <Text style={b.sub}>{ui.subtitle}</Text>
            </View>
          </View>
          {action}
          <PhoneAccountGroup title={ui.campaigns} action={
            <Pressable testID="flow-adv-all" accessibilityRole="button" style={s.all} onPress={() => push({ page: "insights" })}>
              <Text style={b.link}>{t("advAll")}</Text>
            </Pressable>}>
            {source.isPending || source.isError ? <View style={s.listNotice}>{body()}</View> :
              !rows.length ? <Text style={[b.sub, s.listNotice]}>{t("advEmpty")}</Text> :
              rows.slice(0, 5).map((item, index) => <PhoneAccountRow key={item.id} first={index === 0}
                testID="flow-adv-campaign" icon={CalendarDays} title={item.eventTitle}
                detail={label(item.placement) + "\n" + campaignPeriod(item, locale, "compact")}
                value={copy("promotions.status." + item.status)} success={item.status === "active"} onPress={() => see(item)} />)}
          </PhoneAccountGroup>
          <PhoneAccountGroup title={ui.eligible}>
            {catalog.isPending ? <View style={s.listNotice}><Loading /></View> : catalog.isError ?
              <Feedback title={t("loadError")} retry={() => void catalog.refetch()} /> :
              !eligible.length ? <Text style={[b.sub, s.listNotice]}>{labels.noMatch}</Text> :
              eligible.map((item, index) => <PhoneAccountRow key={item.id} first={index === 0}
                testID={"flow-adv-eligible-" + item.id} icon={CalendarDays}
                image={item.bannerUrl ? <EventImage style={s.thumbnail} uri={item.bannerUrl} fallback="neutral" /> : undefined}
                title={item.title} detail={item.venue + " · " + item.schedule} value={ui.promote}
                onPress={() => push({ page: "placement", id: item.id })} />)}
          </PhoneAccountGroup>
        </ScrollView>
      </StudioBackBoundary>;
    }
    return <StudioBackBoundary {...boundary} enabled={active}>
      <View style={{flex:1}}>
      <ScrollView testID="flow-adv-overview" contentContainerStyle={[b.stack,{paddingHorizontal:pad,paddingTop:top,paddingBottom:wide?bottom:110}]}>
        <View style={[b.split,{flexWrap:"wrap"}]}>
          <View style={{gap:4}}><Text accessibilityRole="header" style={[b.title,!wide&&{fontSize:24}]}>{titles.overview}</Text>
            <Text style={b.sub}>{ui.subtitle}</Text></View>
          {action}
        </View>
        <View style={b.panel}>
          <View style={b.split}><Text style={b.h2}>{ui.campaigns}</Text>
            <Pressable testID="flow-adv-all" accessibilityRole="button" onPress={()=>push({page:"insights"})}><Text style={b.link}>{t("advAll")} ›</Text></Pressable>
          </View>
          {source.isPending || source.isError ? body() : !rows.length ? <Text style={[b.sub,{textAlign:"center",paddingVertical:56}]}>{t("advEmpty")}</Text> :
            rows.slice(0,5).map((item,i)=><Pressable key={item.id} testID="flow-adv-campaign" accessibilityRole="button" onPress={()=>see(item)} style={[b.line,i>0&&b.border]}>
              <View style={b.icon}><CalendarDays size={18} color="#ff7394"/></View>
              <View style={{flex:1}}><Text style={b.text}>{item.eventTitle}</Text>
                <Text style={b.sub}>{label(item.placement)} · {campaignPeriod(item,locale)}</Text></View>
              <Text style={b.sub}>{copy("promotions.status."+item.status)}</Text><ChevronRight size={16} color={c.muted}/>
            </Pressable>)}
        </View>
        <View style={b.panel}>
          <Text style={b.h2}>{ui.eligible}</Text>
          {catalog.isPending ? <Loading/> : catalog.isError ? <Feedback title={t("loadError")} retry={()=>void catalog.refetch()}/> :
            !eligible.length ? <Text style={b.sub}>{labels.noMatch}</Text> :
            eligible.map((item,i)=><Pressable key={item.id} accessibilityRole="button" onPress={()=>push({page:"placement",id:item.id})} style={[b.line,i>0&&b.border]}>
              <EventImage style={{width:44,height:44,borderRadius:10}} uri={item.bannerUrl} fallback="neutral"/>
              <View style={{flex:1}}><Text style={b.text}>{item.title}</Text><Text style={b.sub}>{item.venue} · {item.schedule}</Text></View>
              <Text style={b.sub}>{ui.promote}</Text><ChevronRight size={16} color={c.muted}/>
            </Pressable>)}
        </View>
      </ScrollView>
      {!wide && dock}
      </View>
    </StudioBackBoundary>;
  }
  if (expandedLayout && summary) {
    const words = desktopLedger(language);
    const all = studioCampaigns(campaigns.data ?? [], { now });
    const featured = all.active[0] ?? all.next;
    const days = featured ? studioCampaignDays(featured, now) : [];
    const day = days.findIndex(entry => entry.state === "current") + 1;
    const banners = new Map(events.map(item => [item.id, item.bannerUrl]));
    const accent = (status: Campaign["status"]) => status === "active" ? "#50edcb" :
      status === "pending_payment" || status === "scheduled" ? "#FFD080" : c.muted;
    const compact = width < 1050;
    return <StudioBackBoundary {...boundary} enabled={active}>
      <View style={{ flex:1, backgroundColor:c.bg }} testID={"flow-adv-" + page}>
        <ScrollView ref={list} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: pad, paddingTop: top, paddingBottom:bottom+12 }}>
          <View style={d.head}>
            <Text style={d.title} accessibilityRole="header">{t("hub.promotions")}</Text>
            <Pressable testID="flow-adv-action" accessibilityRole="button"
              onPress={() => { find(""); push({page:"picker"}); }} style={[d.line,d.action]}>
              <Plus color={c.ink} size={17} /><Text style={d.strong}>{t("mNewPromo")}</Text>
            </Pressable>
          </View>
          {source.isPending || source.isError ? body() : <>
            {featured && <Pressable accessibilityRole="button" onPress={() => see(featured)} testID="flow-campaign-feature"
              style={{ flexDirection:"row", gap:compact ? 12 : 20 }}>
              <View style={[d.float,d.panel,{overflow:"hidden"}]}>
                <EventImage style={StyleSheet.absoluteFill} fadeIn={false} uri={banners.get(featured.eventId)} fallback="neutral" />
              </View>
              <View style={[d.float,d.panel,{padding:compact ? 14 : 23,gap:16,minHeight:Math.max(245,Math.min(360,width*.219))}]}>
                <View style={[d.line,{flexWrap:"wrap"}]}>
                  <View style={[s.dot,{backgroundColor:accent(featured.status)}]} />
                  <Text style={[d.caption,d.float,{color:accent(featured.status)}]}>{copy("promotions.status." + featured.status)}</Text>
                  <Text style={d.caption}>{label(featured.placement)}</Text>
                </View>
                <Text style={[d.title,{fontSize:compact ? 22 : 28}]}>{featured.eventTitle}</Text>
                <View style={[d.line,{justifyContent:"space-between",flexWrap:"wrap"}]}>
                  <Text style={d.caption}>{campaignPeriod(featured,locale)}</Text>
                  {day > 0 && <Text style={d.caption}>{t("advDay",{day,total:days.length})}</Text>}
                </View>
                <View style={[d.line,{gap:6}]}>
                  {days.map(entry => <View key={entry.date} style={{flex:1,height:5,borderRadius:4,backgroundColor:entry.state === "upcoming" ? "#3A3A43" : c.pink}} />)}
                </View>
                <View style={{flex:1}} />
                <Results rows={[featured]} ledger />
              </View>
            </Pressable>}
            <View style={d.toolbar}>
              <Text style={d.heading} accessibilityRole="header">{words.campaign}</Text>
              <View style={[d.line,{flexWrap:"wrap"}]}>
                <View style={{width:240,flexDirection:"row"}}>
                  <StudioSearch query={search} placeholder={words.searchCampaigns} onQueryChange={query} />
                </View>
                <View style={{width:182}}>
                  <StudioPicker testID="flow-campaign-status" label={t("advState")} hideLabel placeholder={t("advState")}
                    options={[{ value:"all", label:t("advHistory") + " (" + counts.all + ")" },...(selection.groups[0]?.options ?? [])]}
                    value={values.status || "all"} onChange={value => apply(value === "all" ? {} : {status:value})} />
                </View>
              </View>
            </View>
            {rows.length ? <>
              <View style={[d.panel, { paddingTop:4, overflow:"hidden" }]}>
                <LedgerRow kind="campaigns" cells={[words.event,words.placement,words.period,words.status]} />
                {rows.map(item => <LedgerRow key={item.id} kind="campaigns" testID="flow-adv-campaign"
                  onPress={() => see(item)} color={accent(item.status)} cells={[
                    <View key="event" style={d.line}>
                      <EventImage style={d.photo} uri={banners.get(item.eventId)} fallback="neutral" fadeIn={false} />
                      <Text style={[d.strong,d.float]}>{item.eventTitle}</Text>
                    </View>,label(item.placement),campaignPeriod(item,locale),copy("promotions.status." + item.status),
                  ]} />)}
              </View>
              <View style={d.toolbar}><Text style={d.heading}>{t("advInsights")}</Text></View>
              <View style={[d.panel,{paddingHorizontal:21}]}><Results rows={rows} ledger /></View>
            </> : <Text style={d.cell}>{search || values.status ? labels.noMatch : t("advEmpty")}</Text>}
          </>}
        </ScrollView>
      </View>
    </StudioBackBoundary>;
  }
  if (expandedLayout && page === "receipt") {
    return <StudioBackBoundary {...boundary} enabled={active}>
      <ScrollView ref={list} testID="flow-adv-receipt" style={{ flex: 1, backgroundColor: c.bg }}
        contentContainerStyle={{ paddingHorizontal: pad, paddingTop: top, paddingBottom: bottom + 12 }}>
        {(!showingReceipt || returnCampaignId) && <View style={studioPageHeading}>
          <FlowBack onPress={boundary.back} />
          <Text style={d.heading} accessibilityLiveRegion="polite">{receiptTitle ?? titles[page]}</Text>
        </View>}
        {body()}
      </ScrollView>
    </StudioBackBoundary>;
  }
  const foot = wide ? bottom : inset;
  return (
    <StudioBackBoundary {...boundary} enabled={active}>
      <View style={{ flex: 1, backgroundColor: c.bg }} testID={"flow-adv-" + page}>
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            ...(configuring ? { alignSelf: "center", maxWidth: 820, width: "100%" } : {}),
            paddingHorizontal: pad,
            paddingTop: top,
            paddingBottom: foot,
            gap: desktop ? 37 : 26,
          }}
        >
          <View style={{ flex: 1, minWidth: 0, gap: pageLayout.sectionGap }}>
            {configuring && !showingReceipt ? <PromotionHeading step={page === "period" ? 1 : page === "checkout" ? 2 : 0}
              horizontal={horizontal} back={boundary.back} /> :
            <View style={studioTitleRow}>
              <FlowBack onPress={boundary.back} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text
                  testID="flow-adv-title"
                  accessibilityRole="header"
                  accessibilityLiveRegion="polite"
                  style={[s.name, { fontSize: desktop ? 37 : wide ? 33 : width < 360 ? 20 : 23 }]}
                >
                  {receiptTitle ?? titles[page]}
                </Text>
                {!!subtitle && <Text style={s.note}>{subtitle}</Text>}
              </View>

            </View>}
            {page === "insights" && (
              <>
                <StudioFilters
                  {...selection}
                  title={t("advState")}
                  count={(v) => results(v).rows.length}
                  query={search}
                  placeholder={labels.search}
                  onQueryChange={(term) => {
                    query(term);
                    reset();
                  }}
                />
                {!!values.status && <StudioFilterChips {...selection} />}
              </>
            )}
            <ScrollView
              key={page}
              ref={list}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
              showsVerticalScrollIndicator={false}
              style={{ flex: 1 }}
              contentContainerStyle={{ gap: wide ? 19 : 16, paddingBottom: 16 }}
            >
              {body()}
            </ScrollView>
            {noPeriod && (
              <Pressable accessibilityRole="button" testID="flow-adv-history" style={[s.line, s.history]}
                onPress={() => push({ page: "insights" })}>
                <History color={c.ink} size={19} />
                <Text style={s.label}>{t("advCampaignHistory")}</Text>
              </Pressable>
            )}
            {!inlineAction && action}
          </View>
        </View>
        {wide && !payment && dock}
      </View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  setup: { gap: 14 },
  across: { flexDirection: "row", gap: 32 },
  preview: { flex: 1, gap: 18 },
  thumbnail: { width: 28, height: 28, borderRadius: 8, borderCurve: "continuous" },
  listNotice: { padding: 16 },
  all: { minHeight: 44, paddingBottom: 6, justifyContent: "center" },
  action: { justifyContent: "center", borderRadius: 99, paddingVertical: 10, paddingHorizontal: 18 },
  choices: { flex: 1.15 },
  notice: { flexDirection: "row", gap: 14, minHeight: 166, padding: 16, marginTop: 35, marginBottom: 16,
    borderRadius: 18, borderWidth: 1, borderColor: "#fbfbfc0f", backgroundColor: "#261f19" },
  history: { justifyContent: "center", minHeight: 54, borderRadius: 99, padding: 10, backgroundColor: "#242428" },
  poster: {
    borderRadius: 22,
    borderCurve: "continuous",
    overflow: "hidden",
    justifyContent: "space-between",
    gap: 25,
    padding: 16,
  },
  line: { flexDirection: "row", alignItems: "center", gap: 9 },
  badge: { borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: "#070709b8", borderWidth: 1, borderColor: "#ffffff22" },
  menu: { borderRadius: 18, borderCurve: "continuous", backgroundColor: c.panel, overflow: "hidden" },
  option: { paddingHorizontal: 16, paddingVertical: 18, minHeight: 88, borderColor: c.line },
  name: { fontWeight: "700", color: c.ink, fontSize: 18, letterSpacing: -0.6 },
  label: { color: c.ink, fontWeight: "600", fontSize: 15, flexShrink: 1 },
  note: { color: c.muted, fontSize: 13, lineHeight: 19, flexShrink: 1 },
  dot: { height: 7, width: 7, borderRadius: 7 },
  caption: { color: c.ink, fontSize: 13, fontWeight: "500", flexShrink: 1 },
});
