"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import {
  ArrowUpRight, CalendarDays, ChevronRight, CircleUserRound, LayoutGrid, Megaphone, Plus,
  ReceiptText, ShieldCheck, Wallet, WalletCards,
} from "lucide-react";
import { organizerDestinations, studioGroups } from "@packages/app-core/navigation/organizerWorkspace";
import { studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { useDataProvider } from "@/core/DataProviderContext";
import type { Event } from "@/core/DataProvider";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { formatEventTime } from "@/features/events/dateFormat";
import { eventLabel, useStudio } from "./StudioWorkspace";
import { manageLink, numberText } from "./edition";
import { Avatar } from "./StudioShift";
import { studioAccountLink } from "./StudioSideNav";
import { StudioSignOut } from "./StudioSignOut";
import s from "./account.module.css";

const icons = { promotions: Megaphone, finance: WalletCards, invoicing: ReceiptText, profile: CircleUserRound, purchases: Wallet };

export function StudioAccount() {
  const { t } = useTranslation("studio");
  const { t: labels } = useTranslation();
  const { isAdmin } = useDataProvider();
  const { user, featured, live, mode, past } = useStudio();
  const [actions, setActions] = useState(false);
  useStudioScroll(user.properties.id, "studio-account", true);
  const title = mode === "live" ? t("current") : mode === "upcoming" ? t("next") :
    mode === "draft" ? t("continueDraft") : past.length ? t("past") : t("first");
  const editions = mode === "live" ? [featured!, ...live.filter(item => item.id !== featured?.id)] :
    featured ? [featured] : past.slice(0, 2);
  const extras = <>
    <Link href="/"><ArrowUpRight size={19} />{labels("dashboardNav.openSpottr")}</Link>
    {isAdmin && <Link href="/admin"><ShieldCheck size={19} />{labels("dashboardNav.administration")}</Link>}
    <StudioSignOut />
  </>;
  return <main className={s.page} data-testid="studio-account">
    <section className={s.tools}>
      <h1>Studio</h1>
      <Link data-studio-drilldown="" href="/studio/profile" className={s.person}>
        <Avatar user={user} />
        <div><strong>{user.properties.username || t("organizer")}</strong><p>{t("organizer")}</p></div>
      </Link>
      {studioGroups.map(group => <section key={group.label}>
        <h2>{group.label === "organization" ? t("organize") : labels("dashboardNav.account")}</h2>
        <div className={s.group}>
          {group.label === "organization" && <a className={s.overview} href="#overview"><LayoutGrid size={21} />{labels("dashboardNav.summaryOverview")}</a>}
          {group.items.map(id => {
            const Icon = icons[id];
            const { label } = organizerDestinations[id];
            return <Link key={id} data-studio-drilldown="" href={studioAccountLink(id)} data-testid={"studio-account-" + id}>
              <Icon size={20} aria-hidden />
              <div>{labels("dashboardNav." + label)}<small>{labels("dashboardNav." + id + "Hint")}</small></div>
              <ChevronRight size={17} aria-hidden />
            </Link>;
          })}
        </div>
      </section>)}
      <div className={s.mobile}>{extras}</div>
      <button className={s.actions} type="button" onClick={() => setActions(true)} aria-haspopup="dialog">
        <CircleUserRound size={20} />{t("accountActions")}<ChevronRight size={17} />
      </button>
    </section>
    <section id="overview" className={s.preview}>
      <h2>{title}</h2>
      {mode === "live" && <p>{labels("dashboardNav.liveCount", { count: live.length })}</p>}
      <div className={s.cards}>
        {editions.map(event => <Edition key={event.id} event={event} />)}
        {!editions.length && <Link href="/studio/editor?from=studio-account" className={s.cover}>
          <img src="/party-event.webp" alt="" /><h3>{t("firstTitle")}</h3>
        </Link>}
      </div>
      <div className={s.links}>
        <Link href="/studio/events"><CalendarDays size={20} />{t("allEvents")}</Link>
        <Link href="/studio/editor?from=studio-account"><Plus size={20} />{labels("dashboardNav.newEvent")}</Link>
      </div>
    </section>
    {actions && <ModalFrame open onClose={() => setActions(false)} label={t("accountActions")} sheet>
      <ModalHeader title={t("accountActions")} onClose={() => setActions(false)} />
      <div className={s.utilities}>{extras}</div>
    </ModalFrame>}
  </main>;
}

function Edition({ event }: { event: Event }) {
  const { mode } = useStudio();
  const { t, i18n } = useTranslation("studio");
  const { sold, capacity, scanned } = studioEventMetrics(event);
  const live = mode === "live";
  return <Link data-studio-drilldown="" href={manageLink(event.id, "studio-account")}>
    <div className={s.cover}>
      {event.bannerUrl && <img src={event.bannerUrl} alt="" />}
      <span data-live={live}>{t(live ? "live" : mode === "upcoming" ? "upcoming" : mode === "draft" ? "draft" : "past")}</span>
      <h3>{event.title}</h3>
      <p>{live ? [event.locationName, formatEventTime(event.startTime)].filter(Boolean).join("　·　") : eventLabel(event)}</p>
    </div>
    {!event.externalTicketUrl && mode !== "draft" && <div className={s.figures}>
      <p>{t("sold")}<strong>{numberText(sold, i18n.language)}{capacity != null && " / " + numberText(capacity, i18n.language)}</strong></p>
      <p>{t("checked")}<strong>{numberText(scanned, i18n.language)}</strong></p>
      {sold != null && !!capacity && <progress aria-label={t("sold")} value={sold} max={capacity} />}
    </div>}
  </Link>;
}
