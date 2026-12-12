"use client";
import { useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  GalleryHorizontalEnd,
  PanelsTopLeft,
  Plus,
  RotateCcw,
  Search,
} from "lucide-react";
import { campaignInterval } from "@packages/app-core/dashboard/polling";
import {
  studioCopy,
  campaignPeriod,
  type CampaignFilter,
} from "@packages/app-core/dashboard/financialStudio";
import {
  studioCampaignDays,
  studioCampaigns,
  studioPromotionEligibility,
} from "@packages/app-core/studio/promotions";
import { promotionDates } from "@packages/app-core/promotions/promotionDates";
import { normalizeStudioSearch } from "@packages/app-core/studio/filters";
import { DISCOVERY_TIME_ZONE, shiftCalendarDay } from "@packages/app-core/events/discoveryFilters";
import type { Event, PromotionCampaign, PromotionPlan } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { manageLink, adminLink } from "./edition";
import { useStudio } from "./StudioWorkspace";
import { StudioSideNav } from "./StudioSideNav";
import s from "./promotion.module.css";

const url = "/studio/promotions";
const checkout = "/dashboard/promotions?from=studio-promotion";
const placements = ["home_banner", "feed"] as const;
const states: CampaignFilter[] = ["all", "active", "scheduled", "pending_payment", "completed", "cancelled"];
type Placement = PromotionPlan["placement"];
export function StudioPromotions() {
  const params = useSearchParams();
  const { user, events, now } = useStudio();
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: copy } = useTranslation();
  const lang = i18n.language.startsWith("ro") ? "ro-RO" : "en-GB";
  const labels = studioCopy(lang);
  const direct = params.has("eventId");
  const wanted = params.get("eventId") ?? "";
  const origin = params.get("origin");
  const root = origin === "studio" || origin === "studio-account" ? origin : "studio-events";
  const parent = params.get("from");
  const external = parent === "event" || parent === "manage";
  const id = params.get("choice") ?? wanted;
  const event = events.find((e) => e.id === id);
  const place = placements.find((p) => p === params.get("placement"));
  const insights = params.get("view") === "insights";
  const picker = params.get("view") === "picker";
  const preview = !picker && (direct || params.has("choice"));
  const browse = !picker && !preview;

  const account = user.properties.id + ":" + user.properties.role;
  const campaigns = useCachedClientQuery<PromotionCampaign[]>(
    browse ? "studio:campaigns:" + account : null,
    () => user.listPromotionCampaigns(),
    [],
  );
  const plans = useCachedClientQuery<PromotionPlan[]>(
    !browse ? "studio:plans:" + account : null,
    () => user.listPromotionPlans(),
    [],
  );
  const info = browse ? campaigns : plans;
  const { retryResult } = campaigns;
  const interval = campaignInterval(campaigns.data);
  useEffect(() => {
    if (browse && !campaigns.pending) return startVisiblePolling(retryResult, interval);
  }, [retryResult, interval, browse, campaigns.pending]);
  const from = external ? (parent === "manage" ? adminLink : manageLink)(wanted, root) : "/studio/account";
  const route = (patch: Record<string, string | null>) => {
    const search = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) search.delete(k);
      else search.set(k, v);
    }
    return url + (search.size ? "?" + search : "");
  };
  const prior = params.get("prior") === "insights" ? "insights" : null;
  const back = browse
    ? insights
      ? url
      : from
    : picker
      ? direct && params.get("change") === "1"
        ? route({ view: null, change: null })
        : route({ view: prior, choice: null, prior: null })
      : place
        ? route({ placement: null })
        : external && !params.has("choice")
          ? from
          : route({ view: "picker", choice: null });
  const query = insights || picker ? (params.get(picker ? "find" : "q") ?? "") : "";
  function replace(key: string, value: string) {
    const target = route({ [key]: value || null });
    window.history.replaceState(null, "", target);
  }
  const status = insights ? (states.find((v) => v === params.get("status")) ?? "all") : "all";
  const { active, next, counts, rows } = studioCampaigns(campaigns.data, {
    search: insights ? query : "",
    status,
    now,
  });
  const campaignName = (value: CampaignFilter) =>
    value === "all" ? t("advHistory") : copy("promotions.status." + value);
  const label = (p: Placement) => t(p === "home_banner" ? "advBanner" : "advStandard");
  const title = picker
    ? t("advPick")
    : preview
      ? place
        ? t("advPeriod")
        : labels.create
      : insights
        ? t("advInsights")
        : t("hub.promotions");
  const subtitle = picker
    ? labels.create
    : preview
      ? [event?.title, place ? label(place) : t("advPlace")].filter(Boolean).join(" · ")
      : insights
        ? (status === "all" ? t("advAll") : campaignName(status)) + " · " + t("advTotal")
        : t("advOverview", { active: active.length, scheduled: counts.scheduled });
  const issue = studioPromotionEligibility(event, plans.data, now);
  const eligible = events.filter(
    (e) =>
      !studioPromotionEligibility(e, plans.data, now) &&
      normalizeStudioSearch([e.title, e.city, e.locationName].join(" ")).includes(
        normalizeStudioSearch(query),
      ),
  );
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(lang, { day: "numeric", month: "short", timeZone: DISCOVERY_TIME_ZONE });
  const period = (first: string, last: string) =>
    date(first) === date(last) ? date(first) : date(first) + " – " + date(last);
  const figures = (items: PromotionCampaign[]) => {
    const { clicks, impressions, ctr } = studioCampaigns(items);
    return (
      <dl data-testid="studio-promotion-figures" className={s.results}>
        {[
          [t("advViews"), impressions],
          [t("advClicks"), clicks],
          [
            "CTR",
            ctr == null
              ? "—"
              : ctr.toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%",
          ],
        ].map(([key, val]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{val}</dd>
          </div>
        ))}
      </dl>
    );
  };
  function campaign(c: PromotionCampaign) {
    const source = events.find((e) => e.id === c.eventId);
    const days = studioCampaignDays(c, now),
      n = days.findIndex((d) => d.state === "current") + 1;
    const range = period(c.startsAt, new Date(Date.parse(c.endsAt) - 1).toISOString());
    const { ctr } = studioCampaigns([c]);
    return (
      <a
        key={c.id}
        data-testid="studio-campaign"
        className={insights ? s.compact : s.hero}
        href={checkout + "&receipt=" + encodeURIComponent(c.id)}
      >
        <div>
          <div className={s.cover}>
            {source?.bannerUrl && <img alt="" src={source.bannerUrl} />}
            <div>
              <span className={s.status} data-state={c.status}>
                {campaignName(c.status)}
              </span>
              <span>{insights ? range : label(c.placement)}</span>
            </div>
            <h2>{c.eventTitle}</h2>
            <div>
              <span>{insights ? label(c.placement) : range}</span>
              <span>
                {insights
                  ? c.clicksCount +
                    " " +
                    t("advClicks") +
                    " · " +
                    (ctr == null ? "—" : ctr.toLocaleString(lang, { maximumFractionDigits: 2 }) + "%")
                  : n > 0
                    ? t("advDay", { day: n, total: days.length })
                    : null}
              </span>
            </div>
          </div>
          {!insights && (
            <div className={s.segments}>
              {days.map((d) => (
                <span key={d.date} data-state={d.state} />
              ))}
            </div>
          )}
        </div>
        {!insights && figures([c])}
      </a>
    );
  }
  function cover(e: Event) {
    return (
      <div className={s.cover}>
        {e.bannerUrl && <img src={e.bannerUrl} alt="" />}
        <div>
          <span>
            {picker ? t(Date.parse(e.startTime) <= now ? "advLive" : "advFuture") : t("advPreview")}
          </span>
        </div>
        <h2>{e.title}</h2>
        <div>{[date(e.startTime), e.locationName, e.city].filter(Boolean).join("　·　")}</div>
      </div>
    );
  }
  function body() {
    if (info.pending) return <RequestProgress />;
    if (info.error || info.refreshError) return <RequestError busy={info.refreshing} onRetry={info.retry} />;
    if (browse) {
      const coming = events.find((e) => e.id === next?.eventId);
      if (insights)
        return (
          <>
            <div className={s.stats}>{figures(rows)}</div>
            {rows.length ? rows.map(campaign) : <p>{labels.noMatch}</p>}
          </>
        );
      return (
        <>
          {active.length ? active.map(campaign) : <p>{t(rows.length ? "advInactive" : "advEmpty")}</p>}
          {next && (
            <>
              <h2>{campaignName("scheduled")}</h2>
              <a
                className={s.next}
                href={checkout + "&receipt=" + encodeURIComponent(next.id)}
                data-testid="studio-adv-upcoming"
              >
                {coming?.bannerUrl && <img src={coming.bannerUrl} alt="" />}
                <div>
                  <strong>{next.eventTitle}</strong>
                  <p>
                    {campaignPeriod(next, lang)} · {label(next.placement)}
                  </p>
                </div>
                <ChevronRight size={17} />
              </a>
            </>
          )}
        </>
      );
    }
    if (picker)
      return (
        <>
          <h2>{t("advEligible")}</h2>
          {eligible.map((e) => (
            <Link
              key={e.id}
              data-testid="studio-promotion-event"
              href={route({ choice: e.id, view: null, placement: null, change: null })}
            >
              {cover(e)}
            </Link>
          ))}
          {!eligible.length && <p>{query ? labels.noMatch : copy("promotions.noEligibleEvents")}</p>}
          <p>{t("advHelp")}</p>
        </>
      );
    if (issue || !event)
      return (
        <p role="alert">
          {copy(
            issue === "tooShort"
              ? "promotions.eventTooSoon"
              : "promotions.ineligible." + (issue || "missing"),
          )}
        </p>
      );
    if (place) {
      const offers = plans.data.filter((p) => p.placement === place);
      const hold = offers[0]?.reservationSeconds;
      return (
        <>
          {cover(event)}
          <h2>{t("advChoose")}</h2>
          {offers.map((p) => {
            const first = promotionDates(p, event.endTime, new Date(now))[0];
            return (
              <a
                key={p.id}
                data-testid={"studio-plan-" + p.id}
                aria-disabled={!first}
                className={s.option}
                href={
                  first
                    ? checkout +
                      "&eventId=" +
                      encodeURIComponent(event.id) +
                      "&placement=" +
                      place +
                      "&plan=" +
                      p.id
                    : undefined
                }
              >
                <CalendarDays size={21} />
                <span>
                  <strong>{copy("promotions.plans." + p.id + ".name")}</strong>
                  <small>
                    {first
                      ? period(first, shiftCalendarDay(first, p.days - 1)) + " · " + t("advZone")
                      : copy("promotions.eventTooSoon")}
                  </small>
                </span>
                <b>{copy("promotions.amount", { amount: p.amountRon })}</b>
                {first && <ChevronRight size={15} />}
              </a>
            );
          })}
          {!offers.length && <p>{copy("promotions.ineligible.catalog")}</p>}
          {place === "home_banner" && !!hold && (
            <p>{copy("promotions.reservationTime", { minutes: hold / 60 })}</p>
          )}
        </>
      );
    }
    return (
      <>
        {cover(event)}
        <h2>{t("advWhere")}</h2>
        <div className={s.group}>
          {placements.map((p, i) => {
            const prices = plans.data
              .filter((a) => a.placement === p && promotionDates(a, event.endTime, new Date(now)).length)
              .map((a) => a.amountRon);
            const Icon = i ? GalleryHorizontalEnd : PanelsTopLeft;
            const content = (
              <>
                <Icon size={20} />
                <span>
                  <strong>{label(p)}</strong>
                  <small>{t(i ? "advListings" : "advCarousel")}</small>
                </span>
                <small>
                  {prices.length
                    ? t("advFrom", { price: Math.min(...prices) })
                    : copy("promotions.eventTooSoon")}
                </small>
              </>
            );
            return prices.length ? (
              <Link
                className={s.option}
                key={p}
                data-testid={"studio-placement-" + p}
                href={route({ placement: p })}
              >
                {content}
                <ChevronRight size={16} />
              </Link>
            ) : (
              <div key={p} className={s.option} aria-disabled>
                {content}
              </div>
            );
          })}
        </div>
        <p>{t("advExplain")}</p>
      </>
    );
  }
  const alt = place === "feed" ? "home_banner" : "feed";
  useStudioScroll(user.properties.id, "studio-promotion-" + params.toString(), !info.pending);
  return (
    <main className={s.page} data-testid="studio-promotion">
      <aside>
        <StudioSideNav current="promotions" />
      </aside>
      <section className={s.panel}>
        <header>
          <Link data-testid="studio-promotion-back" className={s.back} href={back} aria-label={t("goBack")}>
            <ChevronLeft size={22} />
          </Link>
          <div>
            <h1>{title}</h1>
            {!info.pending && !info.error && <p>{subtitle}</p>}
          </div>
          {browse && !insights && (
            <Link data-testid="studio-all-campaigns" className={s.all} href={url + "?view=insights"}>
              {t("advAll")}
            </Link>
          )}
        </header>
        {(insights || picker) && (
          <div className={s.filters}>
            <label>
              <Search size={18} />
              <input
                aria-label={labels.search}
                type="search"
                defaultValue={query}
                key={picker ? "event" : "campaign"}
                onChange={(e) => replace(picker ? "find" : "q", e.currentTarget.value)}
                placeholder={labels.search}
              />
            </label>
            {insights && (
              <select
                value={status}
                aria-label={t("advState")}
                onChange={(e) => replace("status", e.target.value === "all" ? "" : e.target.value)}
              >
                {states.map((item) => (
                  <option key={item} value={item}>
                    {campaignName(item)} ({counts[item]})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        <div className={s.body}>{body()}</div>
        <div className={s.foot}>
          {browse ? (
            <Link
              data-testid="studio-adv-action"
              className={s.primary}
              href={route({ view: "picker", prior: insights ? "insights" : null, find: null })}
            >
              <Plus size={19} />
              {labels.create}
            </Link>
          ) : picker ? (
            <Link href={back}>
              <ChevronLeft size={17} />
              {t(external ? "goBack" : "advReturn")}
            </Link>
          ) : place && plans.data.some((p) => p.placement === alt) ? (
            <Link replace data-testid="studio-adv-action" href={route({ placement: alt })}>
              <RotateCcw size={17} />
              {t("advSwitch", { type: label(alt) })}
            </Link>
          ) : (
            <Link href={route({ view: "picker", change: "1", placement: null })}>
              <CalendarDays size={16} />
              {t("advChange")}
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}
