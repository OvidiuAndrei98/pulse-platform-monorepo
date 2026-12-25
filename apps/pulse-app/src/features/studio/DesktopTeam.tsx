"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ChevronRight, Link2, ScanLine, Search, Shirt, Plus } from "lucide-react";
import { desktopCopy, directoryFilters, directoryPresence, teamAvatar, teamDirectory, teamInitials, type Assignment } from "@packages/app-core/studio/desktopEvent";
import { gateState, gateTime, type GateEntry } from "@packages/app-core/studio/gateAccess";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import type { Event } from "@/core/DataProvider";
import { manageLink } from "./edition";
import { RequestProgress } from "@/components/ui/RequestFeedback";
import { OperationsFilters } from "./OperationsFilters";
import { Pager } from "./StudioPager";
import { MobileEventNav } from "./StudioWorkspace";
import d from "./desktopEvent.module.css";
import s from "./desktopTeam.module.css";

import { gateLabel, linkGroup, phoneCopy, phoneLinks, teamStatus } from "@packages/app-core/studio/phoneEvent";
import {useStudioDesktop} from "./useStudioDesktop";
import settings from "@/components/profile/ProfileSettings.module.css";
import { ChevronLeft } from "lucide-react";
type Props = {
  back():void;
  event: Event;
  members?: Assignment[];
  failed: { entry: boolean; desk: boolean; gate: boolean };
  history: boolean;
  showHistory(open: boolean): void;
  links?: readonly GateEntry[];
  onRevoke(item: GateEntry): void;
  editable: boolean;
  gate?: () => void;
  add?: () => void;
  busy: boolean;
  inspect(id: string): void;
  feedback: React.ReactNode;
  children?: React.ReactNode;
};

export function DesktopTeam({ back,event, members, history, showHistory, links, gate, add, busy, inspect, feedback,
  failed, children, editable, onRevoke }: Props) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const ro = i18n.language.startsWith("ro");
  const wide=useStudioDesktop();
  const ui = desktopCopy(ro);
  const [query, search] = useState("");
  const [filters, setFilters] = useState<StudioFilterValues>({});
  const [index, setIndex] = useState(0);
  const [now, setNow] = useState(Date.now);
  const status=teamStatus(members??[],links,now);
  const showLinks = history && !!gate;
  useEffect(() => {
    if (!showLinks) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [showLinks]);
  const groups = directoryFilters(showLinks, ro, t("wardrobe"));
  const caption = groups[0].options.find(option => option.value && option.value === filters.access)?.label;
  const page = teamDirectory(members ?? [], wide ? links ?? [] : phoneLinks(links ?? [],now), showLinks, query, filters.access ?? "", index, now);
  const count = new Set(members?.map(person => person.id)).size;
  const name = showLinks && !wide ? phoneCopy(ro).links : t(showLinks ? "linksTab" : "membersTab");
  const placeholder = showLinks ? ui.linkSearch : ui.teamSearch;
  const date = new Date(event.startTime).toLocaleDateString(ro ? "ro-RO" : "en-GB", {
    timeZone: "Europe/Bucharest", day: "numeric", month: "short",
  });
  const action = showLinks ? editable && gate : add;
  const columns = showLinks ? [ui.entrance, ui.permission, ui.interval, ui.status] :
    [ui.teammate, ui.role, ui.teamEvent, ui.status];
  function switchTab(next: boolean) {
    if (showLinks === next) return;
    setNow(Date.now());
    setIndex(0);
    setFilters({});
    search("");
    showHistory(next);
  }
  function apply(next: StudioFilterValues) {
    setFilters(next);
    setIndex(0);
  }

  return (
    <main className={d.page + " " + s.page} data-testid="studio-team" data-studio-busy={busy}>
      <MobileEventNav page="team" disabled={busy}/>
      <nav className={s.trail} aria-label={ui.events}>
        <Link href="/studio/events">{ui.events}</Link><ChevronRight />
        <Link href={manageLink(event.id, "studio-events")}>{event.title}</Link><ChevronRight />
        <strong aria-current="page">{t("railAccess")}</strong>
      </nav>
      <header className={s.head}>
        {!wide && <button className={s.back} disabled={busy} onClick={back} aria-label={t("goBack")}><ChevronLeft size={21}/></button>}
        <div><h1>{t("railAccess")}</h1><p>{event.title} · {date}</p></div>
        {action && <button type="button" className={d.accent} disabled={busy} onClick={action}
          data-testid={showLinks ? "studio-gate" : "studio-addTeammate"}>
          <Plus size={18} />{wide ? (showLinks ? ui.newLink : ui.addMember) :
          <span className={s.actionName}><span aria-hidden>{ui.newLink}</span><span aria-hidden>{ui.addMember}</span><span>{showLinks ? ui.newLink : ui.addMember}</span></span>}
        </button>}
      </header>
      <div className={d.tabs + " " + s.tabs}>
        <button type="button" data-testid="team-members-tab" aria-current={!showLinks || undefined} onClick={() => switchTab(false)}>
          {t("membersTab")}{members && <span>{wide?count:status.members}</span>}
        </button>
        {gate && <button type="button" data-testid="team-links-tab" aria-current={showLinks || undefined} onClick={() => switchTab(true)}>
          {wide ? t("linksTab") : phoneCopy(ro).links}{links && <span>{wide?links.length:status.links}</span>}
        </button>}
      </div>
      {feedback}
      <div className={s.tools}>
        <label className={s.search}>
          <Search size={18} />
          <input autoComplete="off" type="search" aria-label={placeholder} placeholder={placeholder}
            value={query} onChange={e => { search(e.currentTarget.value); setIndex(0); }} />
        </label>
        {!event.externalTicketUrl && <OperationsFilters id="team-filter" title={name} className={d.button}
          caption={caption ?? i18n.t("common.filters")} groups={groups} values={filters} onApply={apply} />}
      </div>
      {showLinks && !links && !failed.gate && <RequestProgress />}
      {(showLinks ? links : members) && <section aria-label={name} data-testid={showLinks ? "gate-history" : "team-directory"}>
        <div className={wide?s.table:s.table+" "+settings.surface}>
          <div className={s.row}>{columns.map(column => <span key={column}>{column}</span>)}</div>
          {page.items.map((row,i) => {
            if ("assignments" in row) {
              const presence = directoryPresence(row.assignments);
              return <button type="button" className={s.row} key={row.id} disabled={busy} data-testid="team-member"
                aria-haspopup="dialog" onClick={() => inspect(row.id)}>
                <strong><b style={teamAvatar(row.id)}>{teamInitials(row.name)}</b>{row.name}</strong>
                <span className={s.roles}>{row.assignments.map(item => {
                  const Icon = item.role === "desk" ? Shirt : ScanLine;
                  return <span key={item.role}><Icon size={14} />{item.supervisor ? t("deskLead") :
                    item.role === "desk" ? t("wardrobe") : ui.scanAccess}</span>;
                })}</span>
                <span>{event.title}</span>
                <span className={s.status} data-state={presence.state} title={t(presence.label)}>
                  {presence.state === "unknown" ? "—" : t(presence.label)}
                </span>
                <ChevronRight size={16} />
              </button>;
            }
            const state = gateState(row, now);
            const group=linkGroup(row,now);
            const previous=page.items[i-1];
            const heading=!wide && (!previous || "assignments" in previous || linkGroup(previous,now)!==group);
            return <Fragment key={row.id}>
              {heading && <h3 className={s.group}>{phoneCopy(ro)[group]}</h3>}
              <div className={s.row + " " + s.gate}>
              <strong><Link2 size={16}/>{wide?row.label:gateLabel(row,links)}</strong>
              <span className={s.roles}><span><ScanLine size={14}/>{ui.scanAccess}</span></span>
              <span>{gateTime(i18n.language, row.startsAt, row.endsAt,!wide)}</span>
              <span className={s.status} data-state={state}>{t(state)}</span>
              {(state === "gateActive" || state === "gateScheduled") &&
                <button type="button" data-testid="studio-access" disabled={busy} aria-label={t("memberRevoke") + " · " + (wide?row.label:gateLabel(row,links))}
                  onClick={() => onRevoke(row)}>{t("memberRevoke")}</button>}
            </div></Fragment>;
          })}
          {!page.total && (showLinks || (!failed.entry && !failed.desk)) && <p>{ui.noResults}</p>}
        </div>
        {page.total > 0 && (wide || page.start>0 || page.end<page.total) && <div className={s.footer}>
          <Pager id={showLinks ? "team-links" : "team-members"} name={name} page={page} onChange={setIndex}
            summary={`${page.start + 1}–${page.end} ${ui.of} ${page.total}`} />
        </div>}
      </section>}
      {children}
    </main>
  );
}
