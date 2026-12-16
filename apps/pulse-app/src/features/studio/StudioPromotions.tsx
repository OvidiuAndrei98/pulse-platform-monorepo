"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { OrganizerPromotions } from "@/features/promotions/OrganizerPromotions";
import { useRouter, useSearchParams } from "next/navigation";
import { desktopLedger } from "@packages/app-core/studio/finance";
import { useStudioDesktop } from "./useStudioDesktop";
import { PhoneAccountGroup, PhoneAccountRow } from "./AccountSections";
import b from "./brief.module.css";
import d from "./desktopLedger.module.css";
import { StudioChoice } from "./StudioChoice";
import { useTranslation } from "react-i18next";
import {
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  History,
  Plus,
  Search,
} from "lucide-react";
import { campaignInterval } from "@packages/app-core/dashboard/polling";
import {
  studioCopy,
  campaignPeriod,
  type CampaignFilter,
} from "@packages/app-core/dashboard/financialStudio";
import {
  promotionEventChoices, promotionFormats, promotionLabels,
  studioCampaignDays,
  studioCampaigns,
  studioPromotionEligibility,
} from "@packages/app-core/studio/promotions";
import { promotionDates } from "@packages/app-core/promotions/promotionDates";
import { PromotionEventPicker, PromotionHeading } from "./PromotionSetup";
import setup from "./promotionSetup.module.css";
import { DISCOVERY_TIME_ZONE, shiftCalendarDay } from "@packages/app-core/events/discoveryFilters";
import type { Event, PromotionCampaign, PromotionPlan } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { manageLink, adminLink } from "./edition";
import { useStudio } from "./StudioWorkspace";
import s from "./promotion.module.css";

const url = "/studio/promotions";
const checkout = "/dashboard/promotions?from=studio-promotion";
const placements = ["home_banner", "feed"] as const;
const states: CampaignFilter[] = ["all", "active", "scheduled", "pending_payment", "completed", "cancelled"];
type Placement = PromotionPlan["placement"];
export function StudioPromotions() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, events, now } = useStudio();
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: copy } = useTranslation();
  const lang = i18n.language.startsWith("ro") ? "ro-RO" : "en-GB";
  const labels = studioCopy(lang);
  const desktop = useStudioDesktop();
  const words = desktopLedger(lang);
  const direct = params.has("eventId");
  const wanted = params.get("eventId") ?? "";
  const origin = params.get("origin");
  const root = origin === "studio" || origin === "studio-account" ? origin : "studio-events";
  const parent = params.get("from");
  const external = parent === "event" || parent === "manage";
  const id = params.get("choice") ?? wanted;
  const event = events.find((e) => e.id === id);
  const [picked, pick] = useState<Placement>();
  const ui = promotionLabels(lang);
  const place = placements.find((p) => p === params.get("placement"));
  const insights = params.get("view") === "insights";
  const picker = params.get("view") === "picker";
  const preview = !picker && !insights && (direct || params.has("choice"));
  const browse = !picker && !preview;

  const account = user.properties.id + ":" + user.properties.role;
  const campaigns = useCachedClientQuery<PromotionCampaign[]>(
    browse ? "studio:campaigns:" + account : null,
    () => user.listPromotionCampaigns(),
    [],
  );
  const plans = useCachedClientQuery<PromotionPlan[]>(
    !insights ? "studio:plans:" + account : null,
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
      ? direct || params.has("choice") ? route({ view: null, status: null, q: null }) : url
      : from
    : picker
      ? direct && params.get("change") === "1"
        ? route({ view: null, change: null })
        : route({ view: prior, choice: null, prior: null })
      : place
        ? route({ placement: null, plan: null })
        : external && !params.has("choice")
          ? from
          : route({ view: "picker", choice: null });
  const historyView = insights;
  const query = historyView || picker ? (params.get(picker ? "find" : "q") ?? "") : "";
  function replace(key: string, value: string) {
    const target = route({ [key]: value || null });
    window.history.replaceState(null, "", target);
  }
  const status = historyView ? (states.find((v) => v === params.get("status")) ?? "all") : "all";
  const { active, next, counts, rows } = studioCampaigns(campaigns.data, {
    search: historyView ? query : "",
    status,
    now,
  });
  const campaignName = (value: CampaignFilter) =>
    value === "all" ? t("advHistory") : copy("promotions.status." + value);
  const label = (p: Placement) => t(p === "home_banner" ? "advBanner" : "advStandard");
  const title = !browse ? labels.create : insights ? t("advInsights") : t("hub.promotions");
  const subtitle = insights
    ? (status === "all" ? t("advAll") : campaignName(status)) + " · " + t("advTotal")
    : t("advOverview", { active: active.length, scheduled: counts.scheduled });
  const issue = studioPromotionEligibility(event, plans.data, now);
  const noPeriod = !desktop && preview && !place && !info.error && !info.refreshError && issue === "tooShort";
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
            {place ? label(place) : t(noPeriod ? "advHomePreview" : "advPreview")}
          </span>
        </div>
        <h2>{e.title}</h2>
        <div>{[date(e.startTime), !noPeriod && e.locationName, e.city].filter(Boolean).join("　·　")}</div>
      </div>
    );
  }
  function configure(selected: Event, choices: ReactNode) {
    return <div className={setup.simple}>
      <p>{selected.title} · {date(selected.startTime)}</p>
      <div className={setup.choices}>{choices}</div>
    </div>;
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
    if (picker) return <PromotionEventPicker
      choices={promotionEventChoices(events, plans.data, now, query, lang)}
      query={query}
      search={value => replace("find", value)}
      href={choice => route({ choice, view: null, placement: null, change: null })}
    />;
    if (noPeriod && event) return <>
      {cover(event)}
      <div className={s.notice} role="alert" data-testid="studio-adv-no-period">
        <CalendarClock size={21} />
        <div><strong>{t("advNoPeriod")}</strong><p>{t("advNoPeriodHint")}</p></div>
      </div>
      <p>{t("advPrevious")}</p>
    </>;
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
      return configure(event,
        <>
          <nav className={setup.placement} aria-label={t("advWhere")}>
            {placements.map(p => {
              const enabled = plans.data.some(plan => plan.placement === p && promotionDates(plan, event.endTime, new Date(now)).length);
              return <button key={p} type="button" aria-pressed={p === place} disabled={!enabled}
                data-testid={"studio-switch-" + p} onClick={() => replace("placement", p)}>{label(p)}</button>;
            })}
          </nav>
          <h2>{t("advChoose")}</h2>
          {offers.map((p) => {
            const first = promotionDates(p, event.endTime, new Date(now))[0];
            return (
              <button type="button"
                key={p.id}
                data-testid={"studio-plan-" + p.id}
                aria-disabled={!first}
                className={s.option}
                disabled={!first}
                onClick={() => router.push(route({ plan: p.id }))}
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
              </button>
            );
          })}
          {!offers.length && <p>{copy("promotions.ineligible.catalog")}</p>}
          {place === "home_banner" && !!hold && (
            <p>{copy("promotions.reservationTime", { minutes: hold / 60 })}</p>
          )}
        </>
      );
    }
    const formats = promotionFormats(plans.data, event.endTime, now);
    const selected = formats.find(item => item.placement === picked && item.price != null) ?? formats.find(item => item.price != null);
    return configure(event, <>
      <fieldset className={setup.formats}>
        <legend className="sr-only">{t("advWhere")}</legend>
        {formats.map(({placement,price}) =>
          <label key={placement} data-selected={selected?.placement === placement} aria-disabled={price == null}>
            <input type="radio" name="placement" value={placement} data-testid={"studio-placement-"+placement}
              disabled={price == null} checked={selected?.placement === placement} onChange={()=>pick(placement)} />
            <span><strong>{label(placement)}</strong><small>{t(placement==="feed"?"advListings":"advCarousel")} · {price == null ? copy("promotions.eventTooSoon") : t("advFrom",{price})}</small></span>
          </label>)}
      </fieldset>
      <div className={setup.advance}>
        <Link href={external?from:url}>{ui.cancel}</Link>
        <button type="button" data-testid="studio-format-continue" disabled={!selected} onClick={()=>{
          if (selected) router.push(route({placement:selected.placement,plan:null}));
        }}>{ui.continue}</button>
      </div>
    </>);
  }
  useStudioScroll(user.properties.id, "studio-promotion-" + (desktop && browse ? "all" : params.toString()), !info.pending);
  const plan = preview && place && plans.data.find(item => item.placement === place && item.id === params.get("plan"));
  if (plan && event && !issue && !info.error && !info.refreshError) {
    return <OrganizerPromotions key={[id, place, plan.id].join(":")}
      selection={{ event, plan, back: () => router.replace(route({ plan: null })) }} />;
  }
  if (browse && !insights) {
    const eligible = promotionEventChoices(events,plans.data,now,"",lang);
    if (!desktop) return <main className={[b.page, b.stack, s.phoneOverview].join(" ")} data-testid="studio-promotion">
      <header className={s.phoneHeader}>
        <Link data-testid="studio-promotion-back" className={s.back} href={back} aria-label={t("goBack")}>
          <ChevronLeft size={22} />
        </Link>
        <div><h1>{title}</h1><small>{ui.subtitle}</small></div>
      </header>
      <Link data-testid="studio-adv-action" className={b.pill + " " + b.primary} href={route({ view: "picker", find: null })}>
        <Plus />{labels.create}
      </Link>
      <PhoneAccountGroup title={ui.campaigns} action={
        <Link data-testid="studio-all-campaigns" href={url + "?view=insights"}>{t("advAll")}</Link>}>
        {info.pending || info.error || info.refreshError ? <div className={s.listNotice}>{body()}</div> :
          !rows.length ? <p className={s.listNotice}>{t("advEmpty")}</p> :
          rows.slice(0, 5).map(item => <PhoneAccountRow key={item.id} testId="studio-campaign" icon={CalendarDays}
            title={item.eventTitle} detail={label(item.placement) + "\n" + campaignPeriod(item, lang, "compact")}
            value={campaignName(item.status)} success={item.status === "active"}
            href={checkout + "&receipt=" + encodeURIComponent(item.id)} />)}
      </PhoneAccountGroup>
      <PhoneAccountGroup title={ui.eligible}>
        {plans.pending ? <RequestProgress /> : plans.error || plans.refreshError ? <RequestError onRetry={plans.retry} /> :
          !eligible.length ? <p className={s.listNotice}>{labels.noMatch}</p> :
          eligible.map(item => <PhoneAccountRow key={item.id} testId={"studio-eligible-" + item.id} icon={CalendarDays}
            image={item.bannerUrl ? <img className={s.thumbnail} src={item.bannerUrl} alt="" /> : undefined}
            title={item.title} detail={item.venue + " · " + item.schedule} value={ui.promote}
            href={route({ choice: item.id, view: null, placement: null, plan: null })} />)}
      </PhoneAccountGroup>
    </main>;
    return <main className={b.page+" "+b.dashboard} data-testid="studio-promotion">
      <header className={b.heading} style={{flexWrap:"wrap"}}>
        <div><h1>{t("hub.promotions")}</h1><small>{ui.subtitle}</small></div>
        <Link data-testid="studio-adv-action" className={b.pill+" "+b.primary} href={route({view:"picker",find:null})}><Plus/>{labels.create}</Link>
      </header>
      <section className={b.panel}>
        <div className={b.heading}><h2>{ui.campaigns}</h2><Link className={b.text} data-testid="studio-all-campaigns" href={url+"?view=insights"}>{t("advAll")}<ChevronRight/></Link></div>
        {info.pending || info.error || info.refreshError ? body() : !rows.length ? <p className={setup.empty}>{t("advEmpty")}</p> :
          rows.slice(0,5).map(item=><Link className={b.line} key={item.id} data-testid="studio-campaign" href={checkout+"&receipt="+encodeURIComponent(item.id)}>
            <i><CalendarDays/></i><strong>{item.eventTitle}<small>{label(item.placement)} · {campaignPeriod(item,lang)}</small></strong>
            <small>{campaignName(item.status)}</small><ChevronRight/>
          </Link>)}
      </section>
      <section className={b.panel}>
        <h2>{ui.eligible}</h2>
        {plans.pending ? <RequestProgress/> : plans.error || plans.refreshError ? <RequestError onRetry={plans.retry}/> :
          !eligible.length ? <p className={setup.empty}>{labels.noMatch}</p> :
          eligible.map(item=><Link key={item.id} className={b.line} href={route({choice:item.id,view:null,placement:null,plan:null})}>
            {item.bannerUrl ? <img className={setup.thumb} src={item.bannerUrl} alt=""/> : <i><CalendarDays/></i>}
            <strong>{item.title}<small>{item.venue} · {item.schedule}</small></strong><small>{ui.promote}</small><ChevronRight/>
          </Link>)}
      </section>
    </main>;
  }
  if (desktop && browse) {
    const allCampaigns = studioCampaigns(campaigns.data, { now });
    const featured = allCampaigns.active[0] ?? allCampaigns.next;
    const days = featured ? studioCampaignDays(featured, now) : [];
    const day = days.findIndex(entry => entry.state === "current") + 1;
    const banners = new Map(events.map(item => [item.id, item.bannerUrl]));
    const dates = (campaign: PromotionCampaign) => campaignPeriod(campaign, lang);
    const receipt = (campaign: PromotionCampaign) => {
      const search = new URLSearchParams({ receipt: campaign.id });
      if (query) search.set("q", query);
      if (status !== "all") search.set("status", status);
      return checkout + "&" + search.toString();
    };
    return <main className={d.page} data-testid="studio-promotion">
      <header className={d.head}>
        <h1>{t("hub.promotions")}</h1>
        <Link data-testid="studio-adv-action" className={d.topAction} href={route({ view: "picker", find: null })}>
          <Plus size={18} aria-hidden />{t("mNewPromo")}
        </Link>
      </header>
      {info.pending || info.error || info.refreshError ? body() : <>
        {featured && <Link className={d.highlight} href={receipt(featured)} data-testid="studio-campaign-feature">
          <div className={d.art}>{banners.get(featured.eventId) ? <img src={banners.get(featured.eventId)} alt="" /> :
            <CalendarDays size={40} aria-hidden />}</div>
          <div className={d.summary}>
            <div><span className={d.status} data-state={featured.status}>{campaignName(featured.status)}</span>
              <span>{label(featured.placement)}</span></div>
            <h2>{featured.eventTitle}</h2>
            <div><span>{dates(featured)}</span>{day > 0 && <span>{t("advDay", { day, total: days.length })}</span>}</div>
            <div className={d.progress}>{days.map(entry => <span key={entry.date} data-state={entry.state} />)}</div>
            {figures([featured])}
          </div>
        </Link>}
        <div className={d.toolbar}>
          <h2>{words.campaign}</h2>
          <div className={d.filtersLine}>
            <label className={d.search}>
              <Search size={16} aria-hidden /><input type="search" aria-label={words.searchCampaigns} placeholder={words.searchCampaigns}
                value={query} onChange={event => replace("q", event.target.value)} />
            </label>
            <StudioChoice testId="studio-campaign-status" value={status} placeholder={t("advState")}
              onChange={value => replace("status", value === "all" ? "" : value)}
              options={states.map(value => ({ value, label: campaignName(value) + " (" + counts[value] + ")" }))} />
          </div>
        </div>
        {rows.length ? <>
          <div className={d.table} data-type="campaign">
            <div className={d.columns}>
              {[words.event, words.placement, words.period, words.status].map(key => <span key={key}>{key}</span>)}
            </div>
            {rows.map(item => <Link className={d.row} href={receipt(item)} key={item.id} data-testid="studio-campaign">
              <span className={d.event}>
                {banners.get(item.eventId) ? <img src={banners.get(item.eventId)} alt="" loading="lazy" /> : <CalendarDays size={18} />}
                <strong>{item.eventTitle}</strong>
              </span>
              <span>{label(item.placement)}</span><span>{dates(item)}</span>
              <span data-state={item.status}>{campaignName(item.status)}</span><ChevronRight size={14} aria-hidden />
            </Link>)}
          </div>
          <div className={d.toolbar}><h2>{t("advInsights")}</h2></div>
          <div className={d.summary} style={{ minHeight: 0 }}>{figures(rows)}</div>
        </> : <p role="status">{query || status !== "all" ? labels.noMatch : t("advEmpty")}</p>}
      </>}
    </main>;
  }
  return (
    <main className={browse ? s.page : s.page + " " + setup.page} data-testid="studio-promotion" data-no-period={noPeriod || undefined} data-setup={preview || undefined}>
      <section className={s.panel}>
        {!browse ? (
          <PromotionHeading title={title} back={back} step={place ? 1 : 0} />
        ) : (
          <header>
            <Link data-testid="studio-promotion-back" data-root={!insights && !external} className={s.back} href={back} aria-label={t("goBack")}>
              <ChevronLeft size={22} />
            </Link>
            <div>
              <h1>{title}</h1>
              {!info.pending && !info.error && <p>{subtitle}</p>}
            </div>
            {!insights && (
              <Link data-testid="studio-all-campaigns" className={s.all} href={url + "?view=insights"}>
                {t("advAll")}
              </Link>
            )}
          </header>
        )}
        {insights && (
          <div className={s.filters}>
            <label>
              <Search size={18} />
              <input
                aria-label={labels.search}
                type="search"
                defaultValue={query}
                onChange={(e) => replace("q", e.currentTarget.value)}
                placeholder={labels.search}
              />
            </label>
            <StudioChoice value={status} placeholder={t("advState")} onChange={value => replace("status", value === "all" ? "" : value)}
              options={states.map(item => ({value:item,label:campaignName(item) + " (" + counts[item] + ")"}))} />
          </div>
        )}
        <div className={browse || noPeriod ? s.body : setup.content}>{body()}</div>
        {!picker && (browse || noPeriod || !!place) && <div className={browse || noPeriod ? s.foot : setup.secondary}>
          {browse ? (
            <Link
              data-testid="studio-adv-action"
              className={s.primary}
              href={route({ view: "picker", prior: insights ? "insights" : null, find: null })}
            >
              <Plus size={19} />
              {labels.create}
            </Link>
          ) : noPeriod ? (
            <>
              <Link data-testid="studio-adv-history" href={route({ view: "insights", q: null, status: null })}>
                <History size={19} />{t("advCampaignHistory")}
              </Link>
              <Link data-testid="studio-adv-action" className={s.primary} href={route({ view: "picker", change: "1" })}>
                <CalendarDays size={19} />{t("advChooseOther")}
              </Link>
            </>
          ) : (
            <Link href={route({ view: "picker", change: "1", placement: null })}>
              <CalendarDays size={16} />
              {t("advChange")}
            </Link>
          )}
        </div>}
      </section>
    </main>
  );
}
