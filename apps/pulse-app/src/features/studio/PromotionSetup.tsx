"use client";

import Link from "next/link";
import { ArrowRight, CalendarDays, Check, ChevronLeft, MapPin, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { desktopLedger } from "@packages/app-core/studio/finance";
import type { promotionEventChoices } from "@packages/app-core/studio/promotions";
import { shiftCalendarDay } from "@packages/app-core/events/discoveryFilters";
import type { Event, PromotionPlan } from "@/core/DataProvider";
import { StudioEventImage } from "./StudioEventImage";
import d from "./desktopLedger.module.css";
import styles from "./promotion.module.css";
import s from "./promotionSetup.module.css";

type HeadingProps = { title: string; step: 0 | 1 | 2; back: string | (() => void) };

export function PromotionHeading({ title, step, back }: HeadingProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const control = { className: styles.back, "data-testid": "studio-promotion-back", "aria-label": t("goBack") };
  return <header className={s.header}>
    {typeof back === "string" ? (
      <Link {...control} href={back}><ChevronLeft size={22} /></Link>
    ) : (
      <button {...control} type="button" onClick={back}><ChevronLeft size={22} /></button>
    )}
    <h1>{title}</h1>
    <PromotionSteps step={step} />
  </header>;
}

function PromotionSteps({ step }: Pick<HeadingProps, "step">) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const words = desktopLedger(i18n.language);
  return <ol className={s.steps} aria-label={t("mNewPromo")}>
    {[words.event, t("advOptions"), t("advReview")].map((label, index) => (
      <li key={label} aria-current={index === step ? "step" : undefined} data-done={index < step || undefined}>
        <span>{index < step ? <Check size={14} aria-hidden /> : index + 1}</span>{label}
      </li>
    ))}
  </ol>;
}

export function PromotionSummary({ event, plan, startDate, loading }: {
  event: Event;
  plan: PromotionPlan;
  startDate: string;
  loading: boolean;
}) {
  const { t, i18n } = useTranslation();
  const format = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", timeZone: "UTC" });
  const end = startDate && shiftCalendarDay(startDate, plan.days - 1);
  return <aside className={s.summary} data-testid="studio-promotion-summary">
    <div className={s.summaryEvent}>
      <StudioEventImage src={event.bannerUrl} />
      <div>
        <h2>{event.title}</h2>
        <p>{[event.locationName, event.city].filter(Boolean).join(" · ")}</p>
      </div>
    </div>
    <div className={s.summaryPlan}>
      <strong>{t(plan.placement === "home_banner" ? "studioFlow.advBanner" : "studioFlow.advStandard")}</strong>
      <p>{t("promotions.plans." + plan.id + ".name")}</p>
      {startDate && <p>{format.formatRange(new Date(startDate), new Date(end))} · {t("studioFlow.advZone")}</p>}
      {!loading && <b>{t("promotions.amount", { amount: plan.amountRon })}</b>}
    </div>
  </aside>;
}

type Props = {
  choices: ReturnType<typeof promotionEventChoices>;
  query: string;
  search(value: string): void;
  href(id: string): string;
};

export function PromotionEventPicker({ choices, query, search, href }: Props) {
  const { t } = useTranslation();
  const placeholder = t("studioFlow.advSearch");
  return <section className={s.picker} aria-labelledby="promotion-picker-title">
    <div className={s.toolbar}>
      <h2 id="promotion-picker-title">{t("studioFlow.advPick")}
        <span aria-live="polite">{choices.length}</span>
      </h2>
      <label className={d.search}>
        <Search size={17} aria-hidden />
        <input data-testid="studio-search" aria-label={placeholder} placeholder={placeholder} type="search" defaultValue={query}
          onChange={event => search(event.currentTarget.value)} />
      </label>
    </div>
    {choices.length > 0 ? <ul className={s.events}>
      {choices.map(item => (
        <li key={item.id}>
          <Link className={s.event} data-testid="studio-promotion-event" data-studio-drilldown href={href(item.id)}>
            <span className={s.art}>
              <CalendarDays size={20} aria-hidden />
              {item.bannerUrl && <img key={item.bannerUrl} alt="" src={item.bannerUrl} loading="lazy"
                onError={event => { event.currentTarget.hidden = true; }} />}
            </span>
            <span className={s.info}>
              <strong>{item.title || t("studioFlow.filter.noTitle")}</strong>
              <span className={s.venue}><MapPin size={14} aria-hidden />{item.venue || t("studioFlow.filter.noVenue")}</span>
              <span className={s.date}>
                {item.live && <span className={s.live}>{t("studioFlow.advLive")}</span>}
                <CalendarDays size={15} aria-hidden />{item.schedule}
              </span>
            </span>
            <span className={s.arrow}><ArrowRight size={18} aria-hidden /></span>
          </Link>
        </li>
      ))}
    </ul> : <div className={s.empty} role="status">
      {query.trim() ? <Search size={24} aria-hidden /> : <CalendarDays size={24} aria-hidden />}
      <strong>{t(query.trim() ? "studioFlow.filter.noMatches" : "promotions.noEligibleEvents")}</strong>
      {!query.trim() && <p>{t("studioFlow.advHelp")}</p>}
    </div>}
  </section>;
}
