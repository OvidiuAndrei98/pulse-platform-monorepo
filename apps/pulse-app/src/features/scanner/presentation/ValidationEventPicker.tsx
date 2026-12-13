"use client";

import { useEffect, useState } from "react";
import { CalendarDays, ChevronRight, RefreshCw, ScanBarcode, Search, Ticket } from "lucide-react";
import { ApiClient } from "@packages/api-client/client";
import { scannerGroups, scannerLabels, type GateEvent } from "@packages/app-core/tickets/scanner";
import { User } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { Input } from "@/components/ui/Field";
import { ValidationHistoryDrawer } from "./ValidationHistoryDrawer";
import type { TicketValidationWorkspaceModel } from "../useTicketValidation";

export function ValidationEventPicker({ model, admittingOnly }: { model: TicketValidationWorkspaceModel; admittingOnly?: boolean }) {
  const { events, setSelectedEventId, setError, setReload, t, i18n, isOrganizer, isOnline, error } = model;
  const { user } = useDataProvider();
  const { events: archive } = User.useOrganizerEvents(!admittingOnly && isOrganizer && isOnline ? user : undefined);
  const [query, setQuery] = useState("");
  const [history, setHistory] = useState<GateEvent>();
  const [totals, setTotals] = useState<{id:string; totalScanned:number; totalTickets:number}>();
  const labels = scannerLabels(i18n.language.startsWith("ro"));
  const grouped = scannerGroups(events, archive, query, i18n.language, Date.now());
  const {live, upcoming} = grouped;
  const previous = admittingOnly ? [] : grouped.previous;
  const [featured, ...others] = live;
  const id = featured?.id;
  useEffect(() => {
    if (!id || !isOnline) return;
    let ignore = false;
    queueMicrotask(() => {
      if (ignore) return;
      void ApiClient.instance.post("/dashboard/ticket-validation/events/{id}/tickets/search", {
        params: { path: { id }, query: { totalsOnly: true } }, body: { limit: 1 },
      }).then(({ totalScanned, totalTickets }) => {
        if (!ignore) setTotals({ id, totalScanned, totalTickets });
      }).catch(() => { if (!ignore) setTotals(undefined); });
    });
    return () => { ignore = true; };
  }, [id, isOnline]);

  const format = (event: GateEvent, time = true) => new Date(event.startTime).toLocaleDateString(i18n.language, {
    day:"numeric", month:"short", ...(time ? {hour:"2-digit", minute:"2-digit"} : {}),
  });
  const group = (title: string, rows: GateEvent[], past = false) => rows.length > 0 && <section className="space-y-4">
    <h2 className="text-lg font-bold">{title}</h2>
    <div className="grid gap-3 lg:grid-cols-2">{rows.map(event => {
      const journal = past && events.some(item => item.id === event.id);
      return <button type="button" key={event.id} data-testid={"validation-event-"+event.id}
        onClick={() => past && !journal ? setHistory(event) : setSelectedEventId(event.id)}
        className="flex min-h-[82px] items-center gap-3 rounded-[18px] border border-white/10 bg-white/[0.07] p-3 text-left hover:bg-white/10">
        {event.bannerUrl ? <img src={event.bannerUrl} alt="" className="size-14 shrink-0 rounded-xl object-cover"/> :
          <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-white/5"><Ticket size={20}/></span>}
        <span className="min-w-0 flex-1">
          <span className="block wrap-anywhere font-semibold">{event.title}</span>
          <span className="mt-1 block text-sm text-muted-foreground">{[format(event,!past),
            past ? journal ? t("validation.offlineJournal") : labels.history : event.locationName].filter(Boolean).join(" · ")}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground"/>
      </button>;
    })}</div>
  </section>;
  return <>
    {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    {featured && <button type="button" data-testid={"validation-event-"+featured.id} onClick={() => setSelectedEventId(featured.id)}
      className="relative isolate flex min-h-[246px] w-full flex-col items-start justify-between gap-3.5 overflow-hidden rounded-[22px] border border-white/10 bg-white/5 p-5 text-left lg:p-8">
      {featured.bannerUrl && <img src={featured.bannerUrl} alt="" className="absolute inset-0 -z-20 size-full object-cover"/>}
      <span className="absolute inset-0 -z-10 bg-linear-to-r from-black/85 to-black/5"/>
      <span className="absolute inset-0 -z-10 bg-linear-to-t from-black/95 to-black/15"/>
      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold"><span className="rounded-full bg-[#101012] px-3 py-1.5 text-[13px] font-normal text-primary">{labels.live}</span>{format(featured)}</span>
      <span className="block text-[28px] leading-8 font-bold lg:text-[36px]">{featured.title}
        <span className="mt-1 block text-sm font-normal text-white/90">{featured.locationName}</span>
      </span>
      {isOnline && totals && totals.id === id && <span className="flex items-center gap-2 text-sm font-semibold"><Ticket size={18}/>{totals.totalScanned} / {totals.totalTickets} {labels.count}</span>}
      <span className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--ui-action)] px-5 text-sm font-semibold lg:w-auto"><ScanBarcode size={20}/>{labels.open}</span>
    </button>}
    {!events.length && !previous.length && !query && !error && <div className="flex min-h-[40dvh] flex-col items-center justify-center gap-4 text-center">
      <CalendarDays size={20} className="text-primary"/><h2 className="text-xl font-bold">{labels.noLive}</h2>
      <p className="max-w-72 text-muted-foreground">{t(isOnline ? "validation.noAssignedEvents" : "validation.offlineUnprepared")}</p>
    </div>}
    <div className="flex items-center gap-2">
      {(archive.length > 0 || events.length > 0 || query) && <label className="relative flex min-w-0 flex-1 items-center">
        <Search className="absolute left-4 z-10 size-5 text-muted-foreground"/>
        <Input type="search" value={query} onChange={e=>setQuery(e.target.value)} aria-label={labels.searchEvent}
          placeholder={labels.searchEvent} className="min-h-[50px] w-full !rounded-full !border-white/10 !bg-white/[0.07] !pl-12"/>
      </label>}
      <button type="button" aria-label={t("validation.refreshEvents")} onClick={()=>{setError("");setReload(n=>n+1);}}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-white/[0.07]"><RefreshCw size={17}/></button>
    </div>
    {query && !featured && !upcoming.length && !previous.length && <p className="text-muted-foreground">{t("wardrobeSetup.noMatches")}</p>}
    {group(labels.live, others)}
    {group(labels.upcoming, upcoming)}
    {group(labels.previous, previous, true)}
    {history && <ValidationHistoryDrawer eventId={history.id} title={history.title} startTime={history.startTime} onClose={()=>setHistory(undefined)}/>}
  </>;
}
