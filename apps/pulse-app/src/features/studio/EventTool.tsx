"use client";

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Home, Settings2, Share2, Ticket, UsersRound } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Event } from "@/core/DataProvider";
import { useStudio } from "./StudioWorkspace";
import { Poster } from "./StudioShift";
import { StudioTickets } from "./StudioReport";
import { adminLink, entryLink, manageLink, reportLink } from "./edition";
import s from "./tool.module.css";

export function OwnedEvent({ children }: { children(event: Event): ReactNode }) {
  const params = useSearchParams();
  const { events, user } = useStudio();
  const { t } = useTranslation("studio");
  const event = events.find(item => item.id === params.get("eventId") && item.organizerId === user.properties.id);
  if (!event) return <main className="space-y-4 p-6"><Link href="/studio/events">{t("back")}</Link><p role="alert">{t("unavailable")}</p></main>;
  return children(event);
}

type Props = {
  extra?: ReactNode;
  title: string; event: Event; id: "team" | "manage" | "editor"; busy: boolean;
  exit(): void; children: ReactNode; control?: ReactNode; footer?: ReactNode;
};
export function EventTool({title, event, id, busy, exit, control, children, footer, extra}: Props) {
  const { t } = useTranslation("studio");
  const { t: copy } = useTranslation(undefined, {keyPrefix: "studioFlow"});
  const [tickets, open] = useState(false);
  const external = !!event.externalTicketUrl;
  const back = <button type="button" className={s.circle} aria-label={t("back")} data-testid="studio-tool-back" disabled={busy} onClick={exit}><ChevronLeft /></button>;
  return <main className={s.page} data-testid={"studio-" + id} data-studio-busy={busy}>
    <aside inert={busy}>
      <Poster item={event} />
      {back}
      {extra || <nav>
        <Link href={manageLink(event.id)}><Home />{t("overview")}<ChevronRight /></Link>
        {!external && <button type="button" onClick={() => open(true)}><Ticket />{t("ticketsTitle")}<ChevronRight /></button>}
        <Link href={reportLink(event.id, "social", true)}><Share2 />{t("social")}<ChevronRight /></Link>
        <Link href={entryLink(event.id, "team", "event")} aria-current={id === "team" ? "page" : undefined}><UsersRound />{copy("edition.team")}<ChevronRight /></Link>
        <Link href={adminLink(event.id)}><Settings2 />{t("manageEvent")}<ChevronRight /></Link>
      </nav>}
    </aside>
    <section>
      <header>{back}<div><h1>{title}</h1><p>{event.title}</p></div>{control}</header>
      {children}
      {footer && <footer>{footer}</footer>}
    </section>
    {tickets && <StudioTickets event={event} close={() => open(false)} />}
  </main>;
}
