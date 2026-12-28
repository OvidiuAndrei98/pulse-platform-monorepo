"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronRight, CloudDownload, RefreshCw, Search, Ticket } from "lucide-react";
import { scannerGroups, scannerLabels, type GateEvent } from "@packages/app-core/tickets/scanner";
import { User } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { Input } from "@/components/ui/Field";
import { ActionButton, IconButton } from "@/components/ui/ActionButton";
import { entryLink } from "@/features/studio/edition";
import { getOfflineValidationState } from "@/features/tickets/offlineValidationStore";
import { ValidationHistoryDrawer } from "./ValidationHistoryDrawer";
import { gateClock } from "./ScannerResultFeedback";
import type { TicketValidationWorkspaceModel } from "../useTicketValidation";

export function ValidationEventPicker({ model }: { model: TicketValidationWorkspaceModel }) {
  const { events, setError, setReload, t, i18n, isOrganizer, isOnline, denied, error } = model;
  const { user } = useDataProvider();
  const { events: archive } = User.useOrganizerEvents(isOrganizer && isOnline && !denied ? user : undefined);
  const [query, setQuery] = useState("");
  const [history, setHistory] = useState<GateEvent>();
  const [now, clock] = useState(Date.now);
  const [pending, journal] = useState<string[]>([]);
  const ro = i18n.language.startsWith("ro");
  const labels = scannerLabels(ro);
  const { live, upcoming, previous } = scannerGroups(events, archive, query, i18n.language, now);
  const waiting = previous.filter(event => pending.includes(event.id));
  const recent = previous.filter(event => !pending.includes(event.id));
  const empty = !live.length && !upcoming.length && !previous.length;
  const reload = () => { setError(""); setReload(n => n + 1); };
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) clock(Date.now()); }, 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!user) return;
    let active = true;
    const past = events.filter(event => Date.parse(event.accessEndsAt ?? event.endTime) <= now);
    void Promise.all(past.map(async event => {
      const state = await getOfflineValidationState(user.properties.id, event.id);
      return state.pendingCount ? event.id : "";
    })).then(ids => { if (active) journal(ids.filter(Boolean)); }).catch(() => { if (active) setError(t("feedback.actionFailed")); });
    return () => { active = false; };
  }, [events, user, now]);
  function group(title: string, rows: GateEvent[], mode: "active" | "soon" | "pending" | "past") {
    if (!rows.length) return null;
    return <section className="space-y-3">
      <h2 className="text-lg font-bold">{title}</h2>
      <div className="grid gap-3 lg:grid-cols-2">{rows.map(event => {
        const opening = event.accessStartsAt || event.startTime;
        const content = <>
          {event.bannerUrl ? <img src={event.bannerUrl} alt="" className="size-14 shrink-0 rounded-xl object-cover"/> :
            <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-white/5"><Ticket size={20}/></span>}
          <span className="min-w-0 flex-1">
            <span className="block wrap-anywhere font-semibold">{event.title}</span>
            <span className="block truncate text-sm text-muted-foreground">{event.locationName}</span>
            <span className={"block text-sm " + (mode === "active" ? "text-[var(--ui-success)]" : "text-muted-foreground")}>
              {mode === "soon" && (ro ? "Acces de la " : "Entry from ")}{gateClock(opening, ro, true)}
            </span>
          </span>
        </>;
        const common = { "data-testid": "validation-event-" + event.id, className: "flex min-w-0 flex-1 items-center gap-3 p-3 text-left" };
        const offline = entryLink(event.id, "offline") + "&from=picker";
        return <div key={event.id} className="flex items-center rounded-2xl bg-[var(--ui-raised)]">
          {mode === "past" ? <button type="button" {...common} disabled={!isOnline} onClick={() => setHistory(event)}>
            {content}<ChevronRight size={20}/></button> :
          <Link {...common} href={mode === "pending" ? offline : entryLink(event.id, "scan") + "&from=picker"}>
            {content}<ChevronRight size={20}/></Link>}
          {(mode === "active" || mode === "soon") && <Link href={offline} aria-label={t("studioFlow.offline") + " · " + event.title}
            className="mr-2 grid size-11 shrink-0 place-items-center rounded-full bg-white/5"><CloudDownload size={19}/></Link>}
        </div>;
      })}</div>
    </section>;
  }
  return <>
    <div className="flex items-center gap-2">
      <label className="relative flex min-w-0 flex-1 items-center">
        <Search className="absolute left-4 z-10 size-5 text-muted-foreground"/>
        <Input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label={labels.searchEvent}
          placeholder={labels.searchEvent} className="min-h-[50px] w-full !rounded-full !pl-12"/>
      </label>
      <IconButton label={t("validation.refreshEvents")} onClick={reload}><RefreshCw size={17}/></IconButton>
    </div>
    {(error || denied) ? <div role="alert" className="space-y-3">
      <p>{denied ? t("scanner.sessionUnavailable") : error}</p>
      <ActionButton tone="secondary" onClick={reload}>{denied ? (ro ? "Reverifică accesul" : "Check permissions") : t("validation.refreshEvents")}</ActionButton>
    </div> : empty && <div className="flex min-h-[40dvh] flex-col items-center justify-center gap-4 text-center">
      <CalendarDays size={24} className="text-primary"/>
      <p className="max-w-72 text-muted-foreground">{t(query ? "wardrobeSetup.noMatches" :
        isOnline ? "validation.noAssignedEvents" : "validation.offlineUnprepared")}</p>
      <ActionButton tone="secondary" onClick={query ? () => setQuery("") : reload}>
        {t(query ? "common.reset" : "validation.refreshEvents")}
      </ActionButton>
    </div>}
    {group(ro ? "Acces deschis" : "Entry open", live, "active")}
    {group(ro ? "În curând" : "Coming up", upcoming, "soon")}
    {group(ro ? "De sincronizat" : "Pending sync", waiting, "pending")}
    {group(labels.history, recent, "past")}
    {history && <ValidationHistoryDrawer eventId={history.id} title={history.title} startTime={history.startTime} onClose={() => setHistory(undefined)}/>}
  </>;
}
