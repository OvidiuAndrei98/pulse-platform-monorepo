"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Clock3, MapPin, MicVocal, Ticket, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ApiError } from "@packages/api-client/client";
import { studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import type { Event } from "@/core/DataProvider";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { ActionButton } from "@/components/ui/ActionButton";
import { useStudio } from "./StudioWorkspace";
import { VenueStatus } from "./VenueStatus";
import { StudioEventImage } from "./StudioEventImage";
import { numberText } from "./edition";
import choice from "./choice.module.css";
import s from "./editionDetails.module.css";

function eventDates(language: string) {
  const date = new Intl.DateTimeFormat(language.startsWith("ro") ? "ro-RO" : "en-GB", {
    timeZone: DISCOVERY_TIME_ZONE, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  return (start?: string, end?: string) => {
    const from = Date.parse(start ?? "");
    const to = Date.parse(end ?? "");
    if (!Number.isFinite(from)) return Number.isFinite(to) ? date.format(to) : "";
    return Number.isFinite(to) && to > from ? date.formatRange(from, to) : date.format(from);
  };
}

function Audience({ event }: { event: Event }) {
  const { t, i18n } = useTranslation();
  const { attendance, interested, estimate } = studioEventMetrics(event);
  if (attendance == null && interested == null) return null;
  const count = (value: number) => numberText(value, i18n.language);
  return <dl className={s.audience}>
    {attendance != null && <div><dt>{t("studioFlow.summary.going")}</dt><dd>{count(attendance)}</dd></div>}
    {interested != null && <div><dt>{t("studioFlow.summary.interested")}</dt><dd>{count(interested)}</dd></div>}
    {estimate && <div>
      <dt>{t("organizerEvents.estimatedAttendance")}</dt>
      <dd>{count(estimate.min)}{estimate.max !== estimate.min && "–" + count(estimate.max)}</dd>
    </div>}
  </dl>;
}

function TicketList({ event, dates }: { event: Event; dates: ReturnType<typeof eventDates> }) {
  const { t, i18n } = useTranslation();
  if (event.externalTicketUrl) return <p>{t("dashboardNav.externalTickets")}</p>;
  if (!event.ticketTypes?.length) return <p>{t("dashboardNav.noTicketTypes")}</p>;
  const money = new Intl.NumberFormat(i18n.language, { style: "currency", currency: "RON" });
  return <ul className={s.tickets}>
    {event.ticketTypes.map((tier, index) => {
      const period = dates(tier.startSales, tier.endSales);
      // Inventory also includes places held by active checkouts.
      const taken = tier.ticketsSold;
      return <li key={tier.id ?? index}>
        <div className={s.pair}><strong>{tier.name}</strong><strong>{money.format(tier.priceRon)}</strong></div>
        {taken != null && <>
          <div className={s.pair}>
            <span>{t("studioFlow.summary.reservedOf", { reserved: taken, capacity: tier.capacity })}</span>
            <span>{t("dashboardNav.remaining", { count: Math.max(0, tier.capacity - taken) })}</span>
          </div>
          {tier.capacity > 0 && <progress aria-hidden value={taken} max={tier.capacity} />}
        </>}
        {period && <p className={s.sales}><Clock3 size={14} aria-hidden/><span>{t("studioFlow.summary.sales")} · {period}</span></p>}
      </li>;
    })}
  </ul>;
}

function EventInfo({ event }: { event: Event }) {
  const { t, i18n } = useTranslation();
  const dates = eventDates(i18n.language);
  const location = [event.locationName, event.city].filter(Boolean).join(" · ");
  return <>
    <div className={s.facts}>
      <p><CalendarDays size={18} aria-hidden/>{dates(event.startTime, event.endTime) || t("date.unknown")}</p>
      {location && <p><MapPin size={18} aria-hidden/>{location}</p>}
      {event.status === "scheduled" && event.publishAt &&
        <p><Clock3 size={18} aria-hidden/>{t("organizerEvents.publishesAt", {date: dates(event.publishAt)})}</p>}
    </div>
    {event.description && <p className={s.about}>{event.description}</p>}
    <Audience event={event}/>
    <section>
      <h3><Ticket size={19} aria-hidden/>{t("dashboardNav.ticketStock")}</h3>
      <TicketList event={event} dates={dates}/>
    </section>
    <section>
      <h3><MicVocal size={19} aria-hidden/>{t("studioFlow.mLineup")}</h3>
      {event.lineup?.length ? <ul className={s.lineup}>
        {event.lineup.map((artist, index) => <li key={artist.id ?? index}>
          <span className={s.avatar} aria-hidden>
            {artist.name.trim().charAt(0)}
            {artist.imageUrl && <img src={artist.imageUrl} alt="" loading="lazy" onError={e => { e.currentTarget.hidden = true; }}/>}
          </span>
          <div><strong>{artist.name}</strong>{artist.stage && <p>{artist.stage}</p>}</div>
          {artist.performanceTime && <time>{artist.performanceTime}</time>}
        </li>)}
      </ul> : <p>{t("dashboardNav.noLineup")}</p>}
    </section>
  </>;
}

export function EditionDetails({ event, readOnly, close }: { event: Event; readOnly: boolean; close(): void }) {
  const { t } = useTranslation();
  const { user, removedEvent } = useStudio();
  const router = useRouter();
  const [confirm, ask] = useState(false);
  const [saving, busy] = useState(false);
  const [error, fail] = useState("");
  const latch = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  useEffect(() => {
    if (confirm) cancel.current?.focus();
    else if (wasConfirming.current) trigger.current?.focus();
    wasConfirming.current = confirm;
  }, [confirm]);
  const title = confirm ? t("eventForm.deleteDialogTitle") : event.title;
  async function remove() {
    if (latch.current || !confirm || readOnly || event.organizerId !== user.properties.id) return;
    latch.current = true;
    busy(true);
    fail("");
    try {
      await user.handleDeleteEvent(event.id);
      toast.success(t("eventForm.eventDeleted"));
      close();
      removedEvent(event.id);
      router.replace("/studio/events");
    } catch (reason) {
      fail(t(reason instanceof ApiError && reason.status === 409 ? "eventForm.deleteBlocked" : "eventForm.eventDeleteFailed"));
      latch.current = false;
      busy(false);
    }
  }
  function dismiss() {
    if (latch.current) return;
    if (confirm) { ask(false); fail(""); }
    else close();
  }
  return <ModalFrame open sheet dismissible={!saving} onClose={dismiss} label={title} testId="studio-edition-sheet"
    className={choice.sheet + " " + s.dialog}>
    {confirm ? <>
      <ModalHeader title={title} onClose={dismiss} disabled={saving} />
      <div className={s.confirm}>
        <strong>{event.title}</strong>
        <p>{t("eventForm.deleteDialogHint")}</p>
        {error && <p role="alert">{error}</p>}
        <div className={s.actions}>
          <ActionButton ref={cancel} tone="secondary" disabled={saving} onClick={dismiss}>{t("common.cancel")}</ActionButton>
          <ActionButton tone="danger" busy={saving} disabled={saving || readOnly} onClick={remove}>
            <Trash2 size={16} aria-hidden/>{t("eventForm.confirmDelete")}
          </ActionButton>
        </div>
      </div>
    </> : <>
      <div className={s.cover}>
        <StudioEventImage src={event.bannerUrl} />
        <ModalHeader title={title} description={[event.category, event.vibe].filter(Boolean).join(" · ")} onClose={dismiss}/>
      </div>
      <div className={s.body} data-drawer-keyboard-scroll>
        <VenueStatus event={event} readOnly={readOnly}/>
        <EventInfo event={event}/>
        <footer>
          {!readOnly && <ActionButton ref={trigger} tone="ghost" data-testid="studio-delete-event" onClick={() => ask(true)}>
            <Trash2 size={16} aria-hidden/>{t("eventForm.deleteEvent")}
          </ActionButton>}
          <ActionButton tone="secondary" onClick={dismiss}>{t("common.close")}</ActionButton>
        </footer>
      </div>
    </>}
  </ModalFrame>;
}
