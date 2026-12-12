import React, { useState, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View, Keyboard, type ScrollViewInstance } from "react-native";
import {
  CalendarDays,
  ChevronRight,
  PanelsTopLeft,
  GalleryHorizontalEnd,
  Plus,
  ChevronLeft,
  RotateCcw,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { campaignInterval } from "@packages/app-core/dashboard/polling";
import {
  campaignPeriod,
  studioCopy,
  type CampaignFilter,
} from "@packages/app-core/dashboard/financialStudio";
import {
  studioCampaignDays,
  studioCampaigns,
  studioPromotionEligibility,
} from "@packages/app-core/studio/promotions";
import { normalizeStudioSearch, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { shiftCalendarDay, DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import { Text } from "../ui/Text";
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
import { StudioSearch, StudioFilters, StudioFilterChips } from "./StudioFilters";
import { FlowBack, PosterTitle, useFlowText } from "./FlowControls";
import { HubNavigation } from "./FlowHub";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Screen =
  | { page: "overview" | "insights" | "picker" }
  | { page: "placement"; id: string }
  | { page: "period"; id: string; placement: Plan["placement"] }
  | { page: "checkout"; id: string; plan: Plan }
  | { page: "receipt"; campaign: string };
type Props = {
  active: boolean;
  events: DashboardEvent[];
  eventId?: string;
  exit(): void;
  dock?: React.ReactNode;
  onOverview(): void;
  open(page: "promotions" | "profile" | "finance" | "invoicing" | "purchases"): void;
};
const placements = ["home_banner", "feed"] as const;
const statuses = ["active", "scheduled", "pending_payment", "completed", "cancelled"] as const;
function Cover({
  event,
  title,
  short,
  top,
  bottom,
  hero = false,
}: {
  hero?: boolean;
  event?: DashboardEvent;
  title: string;
  short?: boolean;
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
      ]}
    >
      <EventImage uri={event?.bannerUrl} fadeIn={false} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={["#05051098", "#09091120", "#070709ed"]} style={StyleSheet.absoluteFill} />
      <View style={s.line}>{top}</View>
      <View style={{ gap: 7 }}>
        <PosterTitle title={title} size={short ? 24 : wide ? 54 : width < 360 ? 34 : 43} />
        <View style={s.line}>{bottom}</View>
      </View>
    </View>
  );
}
function Results({ rows, plain }: { rows: Campaign[]; plain?: boolean }) {
  const { t, language } = useFlowText();
  const { impressions, clicks, ctr } = studioCampaigns(rows);
  const { wide } = useFlowLayout(),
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
            gap: 5,
            alignItems: vertical
              ? "flex-start"
              : !plain || i === 1
                ? "center"
                : i === 2
                  ? "flex-end"
                  : "flex-start",
            flexDirection: plain ? "column" : "column-reverse",
          }}
        >
          <Text style={s.note}>{label}</Text>
          <Text style={[s.name, { fontSize: wide ? 30 : 22, fontVariant: ["tabular-nums"] }]}>{value}</Text>
        </View>
      ))}
    </View>
  );
}
export function FlowPromotions({ active, events, eventId, exit, dock, onOverview, open }: Props) {
  const { user } = useAuth("account"),
    { t, language } = useFlowText(),
    { copy } = usePreferences("copy");
  const { desktop, width, wide, top, pad, bottom, inset, height } = useFlowLayout();
  const [stack, setStack] = useState<Screen[]>(() => [
    eventId ? { page: "placement", id: eventId } : { page: "overview" },
  ]);
  const screen = stack[stack.length - 1]!,
    page = screen.page;
  const [search, query] = useState(""),
    [eventSearch, find] = useState("");
  const [values, apply] = useState<StudioFilterValues>({});
  const list = useRef<ScrollViewInstance>(null);
  const [offsets] = useState(() => new Map<string, number>());
  const push = (next: Screen) => {
    Keyboard.dismiss();
    setStack((prev) => [...prev, next]);
  };
  const boundary = useStudioBack(active, () => {
    Keyboard.dismiss();
    if (stack.length === 1) return exit();
    setStack((prev) => prev.slice(0, -1));
  });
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
    const a = day(start),
      b = day(end);
    return a === b ? a : a + " – " + b;
  };
  const label = (p: Plan["placement"]) => t(p === "home_banner" ? "advBanner" : "advStandard");
  const summary = page === "overview" || page === "insights";
  const payment = page === "checkout" || page === "receipt";
  const campaigns = useDashboardQuery<Campaign[] | null>("/dashboard/promotions", active && summary);
  const catalog = useDashboardQuery<Plan[] | null>(
    "/dashboard/promotions/plans",
    active && !summary && !payment,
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
  const eligible = events.filter(
    (e) =>
      !studioPromotionEligibility(e, plans, now) &&
      normalizeStudioSearch(e.title + " " + e.locationName + " " + e.city).includes(
        normalizeStudioSearch(eventSearch),
      ),
  );
  const results = (filters: StudioFilterValues) =>
    studioCampaigns(campaigns.data ?? [], {
      now,
      search: page === "overview" ? "" : search,
      status: filters.status as CampaignFilter,
    });
  const { rows, active: live, next, counts } = results(page === "overview" ? {} : values);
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
  const subtitle =
    screen.page === "period"
      ? edition?.title + " · " + label(screen.placement)
      : screen.page === "placement"
        ? [edition?.title, t("advPlace")].filter(Boolean).join(" · ")
        : page === "overview"
          ? t("advOverview", { active: live.length, scheduled: counts.scheduled })
          : page === "insights"
            ? (values.status ? copy("promotions.status." + values.status) : t("advAll")) +
              " · " +
              t("advTotal")
            : page === "picker"
              ? labels.create
              : "";
  const see = (campaign: Campaign) => push({ page: "receipt", campaign: campaign.id });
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
  function eventPoster(event: DashboardEvent, preview = false) {
    return (
      <Cover
        event={event}
        title={event.title}
        top={
          <Text style={s.caption}>
            {preview ? t("advPreview") : t(Date.parse(event.startTime) <= now ? "advLive" : "advFuture")}
          </Text>
        }
        bottom={
          <Text style={s.caption}>
            {[day(event.startTime), event.locationName, event.city].filter(Boolean).join("   ·   ")}
          </Text>
        }
      />
    );
  }
  const otherPlacement =
    screen.page === "period" && screen.placement === "home_banner" ? "feed" : "home_banner";
  const switchPlacement = () => {
    if (screen.page === "period")
      setStack((prev) => [...prev.slice(0, -1), { ...screen, placement: otherPlacement }]);
  };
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
          t("advChange"),
          () => {
            if (stack.at(-2)?.page === "picker") return boundary.back();
            find("");
            push({ page: "picker" });
          },
        ] as const)
      : page === "picker"
        ? ([ChevronLeft, t(stack.length > 2 || eventId ? "goBack" : "advReturn"), boundary.back] as const)
        : screen.page === "period" && plans.some((p) => p.placement === otherPlacement)
          ? ([RotateCcw, t("advSwitch", { type: label(otherPlacement) }), switchPlacement] as const)
          : null;
  const FooterIcon = footer?.[0];

  function body() {
    if (payment)
      return (
        <Promotions
          events={events}
          initialEventId={screen.page === "checkout" ? screen.id : undefined}
          studioOffer={screen.page === "checkout" ? screen.plan : undefined}
          studioReceiptId={screen.page === "receipt" ? screen.campaign : undefined}
          onExitCreate={() => {
            if (stack.length === 1) exit();
            else setStack((prev) => prev.slice(0, -1));
          }}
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
    if (page === "picker")
      return (
        <>
          <Text style={s.name}>{t("advEligible")}</Text>
          {eligible.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              testID={"flow-adv-edition-" + item.id}
              onPress={() => {
                Keyboard.dismiss();
                setStack((prev) => [
                  ...prev.slice(0, prev.at(-2)?.page === "placement" ? -2 : prev.length),
                  { page: "placement", id: item.id },
                ]);
              }}
            >
              {eventPoster(item)}
            </Pressable>
          ))}
          {!eligible.length && (
            <Text style={s.note}>{eventSearch ? labels.noMatch : copy("promotions.noEligibleEvents")}</Text>
          )}
          <Text style={s.note}>{t("advHelp")}</Text>
        </>
      );
    if (!edition || issue)
      return (
        <Text accessibilityRole="alert" style={s.note}>
          {copy(
            issue === "tooShort"
              ? "promotions.eventTooSoon"
              : "promotions.ineligible." + (issue || "missing"),
          )}
        </Text>
      );
    if (screen.page === "placement")
      return (
        <>
          {eventPoster(edition, true)}
          <Text style={s.name}>{t("advWhere")}</Text>
          <View style={s.menu}>
            {placements.map((p, i) => {
              const prices = plans
                .filter(
                  (item) =>
                    item.placement === p && promotionDates(item, edition.endTime, new Date(now)).length,
                )
                .map((item) => item.amountRon);
              const Icon = i ? GalleryHorizontalEnd : PanelsTopLeft;
              return (
                <Pressable
                  key={p}
                  testID={"flow-adv-" + p}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !prices.length }}
                  disabled={!prices.length}
                  onPress={() => push({ page: "period", id: edition.id, placement: p })}
                  style={[s.line, s.option, { borderTopWidth: i, opacity: prices.length ? 1 : 0.6 }]}
                >
                  <Icon color={c.pink} size={20} />
                  <View style={{ flex: 1, gap: 5 }}>
                    <Text style={s.label}>{label(p)}</Text>
                    <Text style={s.note}>{t(i ? "advListings" : "advCarousel")}</Text>
                  </View>
                  <Text style={[s.note, { maxWidth: "38%" }]}>
                    {prices.length
                      ? t("advFrom", { price: Math.min(...prices) })
                      : copy("promotions.eventTooSoon")}
                  </Text>
                  {!!prices.length && <ChevronRight color={c.muted} size={16} />}
                </Pressable>
              );
            })}
          </View>
          <Text style={s.note}>{t("advExplain")}</Text>
        </>
      );
    if (screen.page === "period") {
      const offers = plans.filter((p) => p.placement === screen.placement);
      const hold = offers[0]?.reservationSeconds;
      return (
        <>
          {eventPoster(edition, true)}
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
                  style={[s.line, s.option, s.menu, { opacity: first ? 1 : 0.6 }]}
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
  const foot = wide ? bottom : inset;
  return (
    <StudioBackBoundary {...boundary} enabled={active}>
      <View style={{ flex: 1, backgroundColor: c.bg }} testID={"flow-adv-" + page}>
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            paddingHorizontal: pad,
            paddingTop: top,
            paddingBottom: foot,
            gap: desktop ? 37 : 26,
          }}
        >
          {wide && (
            <ScrollView
              showsVerticalScrollIndicator={false}
              style={{ width: Math.min(desktop ? 378 : 328, width * 0.31), flexGrow: 0 }}
              contentContainerStyle={{ minHeight: height - top - foot }}
            >
              <HubNavigation
                disabled={payment}
                current="promotions"
                account={user?.username || t("account")}
                open={(page) => {
                  if (payment) return;
                  if (page === "promotions") setStack([{ page: "overview" }]);
                  else open(page);
                }}
                overview={payment ? boundary.back : onOverview}
                close={boundary.back}
              />
            </ScrollView>
          )}
          <View style={{ flex: 1, minWidth: 0, gap: 12 }}>
            <View style={[s.line, { minHeight: wide ? 78 : 60 }]}>
              {!wide && <FlowBack onPress={boundary.back} />}
              <View style={{ flex: 1, gap: 4 }}>
                <Text
                  accessibilityRole="header"
                  style={[s.name, { fontSize: desktop ? 37 : wide ? 33 : width < 360 ? 20 : 23 }]}
                >
                  {titles[page]}
                </Text>
                {!!subtitle && <Text style={s.note}>{subtitle}</Text>}
              </View>
              {page === "overview" && (
                <Pressable
                  testID="flow-adv-all"
                  accessibilityRole="button"
                  onPress={() => push({ page: "insights" })}
                  style={{ justifyContent: "center", minHeight: 44, maxWidth: "33%" }}
                >
                  <Text style={{ color: "#FF476D", fontWeight: "600", fontSize: 14 }}>{t("advAll")}</Text>
                </Pressable>
              )}
            </View>
            {page === "picker" && (
              <View style={{ flexDirection: "row" }}>
                <StudioSearch
                  query={eventSearch}
                  placeholder={t("filter.search")}
                  onQueryChange={(term) => {
                    find(term);
                    reset();
                  }}
                />
              </View>
            )}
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
              contentOffset={{ x: 0, y: offsets.get(page) ?? 0 }}
              onScroll={(e) => offsets.set(page, e.nativeEvent.contentOffset.y)}
              scrollEventThrottle={100}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
              showsVerticalScrollIndicator={false}
              style={{ flex: 1 }}
              contentContainerStyle={{ gap: wide ? 19 : 16, paddingBottom: 16 }}
            >
              {body()}
            </ScrollView>
            {footer && FooterIcon && (
              <Pressable
                accessibilityRole="button"
                testID="flow-adv-action"
                onPress={footer[2]}
                style={[
                  s.line,
                  {
                    alignSelf: "stretch",
                    justifyContent: "center",
                    minHeight: wide ? 59 : 53,
                    borderRadius: 99,
                    padding: 10,
                    backgroundColor: summary ? c.pink : "#242428",
                  },
                ]}
              >
                <FooterIcon color={c.ink} size={19} />
                <Text style={s.label}>{footer[1]}</Text>
              </Pressable>
            )}
          </View>
        </View>
        {wide && !payment && dock}
      </View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  poster: {
    borderRadius: 22,
    borderCurve: "continuous",
    overflow: "hidden",
    justifyContent: "space-between",
    gap: 25,
    padding: 16,
  },
  line: { flexDirection: "row", alignItems: "center", gap: 9 },
  menu: { borderRadius: 18, borderCurve: "continuous", backgroundColor: c.panel, overflow: "hidden" },
  option: { paddingHorizontal: 16, paddingVertical: 18, minHeight: 88, borderColor: c.line },
  name: { fontWeight: "700", color: c.ink, fontSize: 18, letterSpacing: -0.6 },
  label: { color: c.ink, fontWeight: "600", fontSize: 15, flexShrink: 1 },
  note: { color: c.muted, fontSize: 13, lineHeight: 19, flexShrink: 1 },
  dot: { height: 7, width: 7, borderRadius: 7 },
  caption: { color: c.ink, fontSize: 13, fontWeight: "500", flexShrink: 1 },
});
