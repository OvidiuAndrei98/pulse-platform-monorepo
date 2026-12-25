"use client";

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Home, Settings2, Share2, Ticket, UsersRound } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Event } from "@/core/DataProvider";
import { MobileEventNav, useStudio } from "./StudioWorkspace";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { desktopCopy } from "@packages/app-core/studio/desktopEvent";
import { Poster } from "./StudioShift";
import { StudioTickets } from "./StudioReport";
import { adminLink, entryLink, manageLink, reportLink } from "./edition";
import choice from "./choice.module.css";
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
  phoneStep?: string; subtitle?: string; workspaceTabs?: ReactNode; embedded?: boolean; dialog?: boolean; dirty?: boolean;
  workspace?: "team" | "tickets" | "guests" | "more";
  extra?: ReactNode; wideEditor?: boolean; sheet?: boolean;
  title: string; event: Event; id: "team" | "manage" | "editor"; busy: boolean;
  exit(): void; children: ReactNode; control?: ReactNode; footer?: ReactNode;
};
export function EventTool({workspaceTabs,phoneStep,subtitle,title, event, id, workspace, busy, exit, control, children, footer, extra, embedded, dialog, dirty, wideEditor, sheet}: Props) {
  const { t } = useTranslation("studio");
  const { t: copy } = useTranslation(undefined, {keyPrefix: "studioFlow"});
  const [tickets, open] = useState(false);
  const external = !!event.externalTicketUrl;
  const {i18n}=useTranslation();
  if(embedded){
    const close=()=>{if(!busy && (!dirty || window.confirm(desktopCopy(i18n.language.startsWith("ro")).discard)))exit();};
    if(dialog)return <ModalFrame open label={title} sheet={sheet} className={sheet ? choice.sheet : undefined} placement={sheet ? undefined : "side"} onClose={close} dismissible={!busy}>
      <ModalHeader title={title} onClose={close} disabled={busy}/>
      <div className={s.page+" "+s.embedded} data-drawer-keyboard-scroll><section>{children}{footer && <footer>{footer}</footer>}</section></div>
    </ModalFrame>;
    if (workspaceTabs) return <div className={s.page+" "+s.embedded}><section>
      <header><div><h1 style={{fontSize:"clamp(23px,3vw,32px)",letterSpacing:"-.05em"}}>{title}</h1><p>{subtitle ?? event.title}</p></div>{footer}</header>
      {workspaceTabs}{children}
    </section></div>;
    return <div className={s.page+" "+s.embedded}><section>
      <header><h2>{title}</h2>{control}{footer}</header>{children}
    </section></div>;
  }
  const back = <button type="button" className={s.circle} aria-label={t("back")} data-testid="studio-tool-back" disabled={busy} onClick={()=>{if(!dirty || !window.matchMedia("(max-width:759px)").matches || window.confirm(desktopCopy(i18n.language.startsWith("ro")).discard)) exit();}}><ChevronLeft /></button>;
  return <main className={s.page} data-testid={"studio-" + id} data-studio-busy={busy} data-wide-editor={wideEditor || undefined}>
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
      {workspace && <MobileEventNav page={workspace} disabled={busy} />}
      <header>{!wideEditor && back}<div><h1>{title}</h1>{!wideEditor && <p>{phoneStep ?? event.title}</p>}</div>{control}</header>
      {children}
      {footer && <footer>{footer}</footer>}
    </section>
    {tickets && <StudioTickets event={event} close={() => open(false)} />}
  </main>;
}
