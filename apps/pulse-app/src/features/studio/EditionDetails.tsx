"use client";

import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ApiError } from "@packages/api-client/client";
import { studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import type { Event } from "@/core/DataProvider";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { ActionButton } from "@/components/ui/ActionButton";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import { useStudio } from "./StudioWorkspace";

const stamp = (value: string) => formatEventDateShort(value) + " · " + formatEventTime(value);

export function EditionDetails({ event, readOnly, close }: { event: Event; readOnly: boolean; close(): void }) {
  const { t, i18n } = useTranslation();
  const { user, removedEvent } = useStudio();
  const router = useRouter();
  const [confirm, ask] = useState(false);
  const [saving, busy] = useState(false);
  const [error, fail] = useState("");
  const latch = useRef(false);
  const counts = studioEventMetrics(event);
  const money = new Intl.NumberFormat(i18n.language, { style: "currency", currency: "RON" });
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
  return <ModalFrame open sheet dismissible={!saving} onClose={dismiss} label={title} testId="studio-edition-sheet">
    <ModalHeader title={title} onClose={dismiss} disabled={saving} />
    <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 pb-8 text-sm">
      {confirm ? <>
        <strong>{event.title}</strong>
        <p>{t("eventForm.deleteDialogHint")}</p>
        {error && <p role="alert">{error}</p>}
        <ActionButton tone="secondary" disabled={saving} onClick={dismiss}>{t("common.cancel")}</ActionButton>
        <ActionButton busy={saving} disabled={saving || readOnly} onClick={remove}>{t("eventForm.confirmDelete")}</ActionButton>
      </> : <>
        <p>{stamp(event.startTime)} – {stamp(event.endTime)}</p>
        <p>{[event.locationName, event.city, event.category, event.vibe].filter(Boolean).join(" · ")}</p>
        {event.status === "scheduled" && event.publishAt && <p>{t("organizerEvents.publishesAt", {date:stamp(event.publishAt)})}</p>}
        <p className="whitespace-pre-wrap">{event.description}</p>
        <p>{[counts.attendance != null && t("organizerEvents.going", {count:counts.attendance}),
          counts.interested != null && t("organizerEvents.interested", {count:counts.interested}),
          counts.estimate && t("organizerEvents.estimate",counts.estimate)].filter(Boolean).join(" · ")}</p>
        <h2 className="font-bold">{t("dashboardNav.ticketStock")}</h2>
        {event.externalTicketUrl ? <p>{t("dashboardNav.externalTickets")}</p> : event.ticketTypes.length ?
          event.ticketTypes.map((tier,index) => <section key={tier.id ?? index}>
            <strong>{tier.name} · {money.format(tier.priceRon)}</strong>
            {tier.ticketsSold != null && <p>{tier.ticketsSold} / {tier.capacity} · {t("dashboardNav.remaining", {count: Math.max(0,tier.capacity-tier.ticketsSold)})}</p>}
            <p>{[tier.startSales,tier.endSales].map(at => at && stamp(at)).filter(Boolean).join(" – ")}</p>
          </section>) : <p>{t("dashboardNav.noTicketTypes")}</p>}
        <h2 className="font-bold">{t("studioFlow.mLineup")}</h2>
        {event.lineup?.length ? event.lineup.map((artist,index) => <p key={artist.id ?? index}>{[artist.name,artist.stage,artist.performanceTime].filter(Boolean).join(" · ")}</p>) :
          <p>{t("dashboardNav.noLineup")}</p>}
        {!readOnly && <ActionButton tone="secondary" data-testid="studio-delete-event" onClick={() => ask(true)}>{t("eventForm.deleteEvent")}</ActionButton>}
      </>}
    </div>
  </ModalFrame>;
}
