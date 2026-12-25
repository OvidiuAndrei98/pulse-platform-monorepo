"use client";

import { useState, type ReactNode } from "react";
import { phoneCopy, shortReference } from "@packages/app-core/studio/phoneEvent";
import { CloudDownload, CheckCircle, ChevronRight, FileText, Link2, Mail, Megaphone, Search, Ticket, UsersRound, Wallet } from "lucide-react";
import { ApiClient } from "@packages/api-client/client";
import { hangerPath, latestAdmissions, liveSummary, mobileSummary, type SummaryPhase, type LiveModel, type liveTeam, revenueCurves } from "@packages/app-core/studio/liveSummary";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import type { SummaryTarget } from "@packages/app-core/studio/summary";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { GlassSegmentedControl } from "@/components/ui/GlassSegmentedControl";
import { EntryBars, useEntryChart } from "./EntryBars";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import settings from "@/components/profile/ProfileSettings.module.css";
import { useStudio } from "./StudioWorkspace";
import s from "./mobileLiveSummary.module.css";

type Props = {
  model: LiveModel;
  phase: SummaryPhase;
  pending?: number;
  renderChecklist(items: ReturnType<typeof mobileSummary>["review"]): ReactNode;
  data: StudioOperations;
  event: { title: string; startTime: string };
  readOnly: boolean;
  go(to: SummaryTarget): void;
  invites(create: boolean): void;
  team(openTeam:(()=>void)|undefined, action?:string): ReactNode;
  history?(): void;
  prepared?: boolean;
};
const surface = settings.surface + " " + s.card;

function Header({ title, action, open, icon, id }: {
  title: string; action: string; open(): void; icon?: ReactNode; id: string;
}) {
  return <div className={s.split}>
    <h2 className={s.row}>{icon}{title}</h2>
    <button type="button" className={s.link} data-testid={id} onClick={open}>{action}</button>
  </div>;
}

function Latest({ model, data, history }: Pick<Props, "model" | "data"> & { history(): void }) {
  const { user } = useStudio();
  const { eventId: id, scans } = data;
  const { copy } = model;
  const key = ["studio:live-admissions", user.properties.id, user.properties.role, id, scans.totalScanned, scans.latest?.at].join(":");
  const recent = useCachedClientQuery(scans.totalScanned ? key : null, async () => {
    const api = ApiClient.instance;
    const result = await api.get("/dashboard/ticket-validation/events/{id}/scans", {
      params: { path: { id }, query: { scope: "all", limit: 5 } }, cache: "no-store",
    });
    return latestAdmissions(result.scans, body => api.post("/dashboard/ticket-validation/events/{id}/tickets/search", {
      params: { path: { id } }, body,
    }));
  }, undefined);
  return <section className={surface}>
    <Header title={copy.latest} action={phoneCopy(copy.ro).all} open={history} id="live-history"/>
    {recent.error || recent.refreshError ? <RequestError onRetry={recent.retry}/> :
      recent.pending ? <RequestProgress/> : !recent.data?.length ? <p className={s.muted}>{copy.empty}</p> :
      recent.data.map(({ id: ticketId, ticket, name, initials, time, colors }, index) =>
        <button type="button" key={ticketId} data-testid={"event-entry-" + index} onClick={history} className={s.entry}>
          <span className={s.person} style={colors} aria-hidden>{initials || <Ticket size={18}/>}</span>
          <span className={s.detail}>{name || ticket}<span className={s.muted}>{name && ticket + " · "}{shortReference(ticketId, recent.data?.map(row => row.id))}</span></span>
          <CheckCircle size={17} className={s.mint}/><span className={s.muted}>{time}</span>
        </button>)}
  </section>;
}

export function LiveTeamRows({ model, people, links, avatars, openLinks, openTeam, teamAction }: ReturnType<typeof liveTeam> & {
  model: LiveModel; openLinks(): void; openTeam?():void; teamAction?:string;
}) {
  return <>
    <button className={s.staff} type="button" disabled={!openTeam} onClick={openTeam} data-testid="live-team">
      <div className={s.people} aria-hidden>
        {!avatars.length && <UsersRound size={22}/>}
        {avatars.map(({ color, backgroundColor, initials, online }, i) =>
          <span key={i} className={s.person} style={{ backgroundColor, color, opacity: online === false ? .45 : 1 }}>
            {initials}{online && <i/>}
          </span>)}
      </div>
      <span className={s.detail}>{phoneCopy(model.copy.ro).team}<span className={s.muted}>{teamAction || people}</span></span><ChevronRight size={16}/>
    </button>
    {model.state.internal && <button type="button" data-testid="event-team-links" className={s.links} onClick={openLinks}>
      <span className={s.icon}><Link2 size={20}/></span>
      <span className={s.detail}>{phoneCopy(model.copy.ro).links}<span className={s.muted}>{model.copy.scanOnly}</span></span>
      <span className={s.muted}>{links}</span><ChevronRight size={16}/>
    </button>}
  </>;
}

function LiveEntries({ model, data, go }: Pick<Props, "model" | "data" | "go">) {
  const [hour, setHour] = useState(false);
  const { copy } = model;
  const { frame, plot, select } = useEntryChart(data, hour, copy.ro);
  const live = liveSummary(model, data, frame);
  const [entries] = model.metrics;
  return (
    <section className={surface + " " + s.chart}>
      <div className={s.split + " " + s.chartHeader}>
        <h2 className={s.row}><i className={s.dot}/>{entries.label}
          {frame.available && <span className={s.scale} data-testid="entry-scale">{plot.scale}</span>}
        </h2>
        {frame.available && <GlassSegmentedControl<"quarter" | "hour"> compact label={copy.chart}
          value={hour ? "hour" : "quarter"} onChange={value => { select(undefined); setHour(value === "hour"); }}
          options={[
            { value: "quarter", label: "15 min", testId: "admission-quarter" },
            { value: "hour", label: copy.hour, testId: "admission-hour" },
          ]}/>}
      </div>
      <div className={s.split}>
        <strong className={s.total}>{entries.value} <span>{entries.unit}</span></strong>
        {frame.available && <span data-testid="entry-detail" className={frame.count || plot.detail ? s.activity : s.muted}>
          {plot.detail ?? live.interval}
        </span>}
      </div>
      <div className={s.plot}>
        <EntryBars frame={frame} plot={plot} select={select}/>
        <div className={s.ticks}>{frame.times.map((time, i) => <span key={i}>{time}</span>)}</div>
        {!frame.count && !plot.detail && <span className={s.quiet}>{live.waiting ?? live.quiet}</span>}
      </div>
      <div className={s.split + " " + s.foot}>
        <span className={s.muted}>{live.admission}</span>
        <button type="button" className={s.link} data-testid="live-statistics" onClick={() => go("scans")}>{phoneCopy(copy.ro).statistics}</button>
      </div>
    </section>
  );
}

const hanger = <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden><path d={hangerPath} stroke="white" fill="none" strokeWidth="1.6"/></svg>;

export function MobileEventSummary({ phase, pending, renderChecklist, model, event, data, readOnly, go, invites, team, history: openEntries, prepared }: Props) {
  const { copy, state } = model;
  const [expanded, setExpanded] = useState(false);
  const cards = mobileSummary(model, data, phase, readOnly, pending);
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = openEntries ?? (() => setHistoryOpen(true));
  const ready = cards.review.filter(item=>item.done).length;
  const [, sales, revenue] = model.metrics;
  const stacked = sales.value.length + sales.unit.length > 12 || revenue.value.length > 7;
  return <div className={s.stack} data-testid={phase + "-overview"}>
    {historyOpen && <ValidationHistoryDrawer eventId={data.eventId} title={event.title} startTime={event.startTime}
      totals={data.scans} onClose={() => setHistoryOpen(false)}
      onScan={model.state.canScan ? () => { setHistoryOpen(false); go("scanner"); } : undefined}/>}
    {phase === "live" && <LiveEntries model={model} data={data} go={go}/>}
    {cards.showAttendance && <section className={surface} data-testid="event-attendance">
      <Header title={cards.attendance} action={copy.past} open={history} id="event-history"/>
      <strong className={s.total}>{cards.attendanceValue} <span>{cards.entries}</span></strong>
      {cards.notice && <p className={s.muted}>{cards.notice}</p>}
    </section>}
    {state.internal && <>
      <div className={s.pair} data-stack={stacked}>
        <section className={surface + " " + s.metric}>
          <h2 className={s.row}><Ticket size={16}/>{sales.label}</h2>
          <strong className={s.value}>{sales.value} {cards.progress != null && <span>{sales.unit}</span>}</strong>
          {cards.progress != null && <div className={s.row}>
            <div className={s.track}><i style={{ width: 100 * cards.progress + "%" }}/></div>{cards.percent}
          </div>}
        </section>
        <section className={surface + " " + s.metric + " " + s.revenue}>
          <svg width="100" height="112" viewBox="0 0 100 110" aria-hidden>
            {revenueCurves.map(d => <path key={d} d={d} stroke="#ff2059" strokeOpacity=".36" strokeWidth=".65" fill="none"/>)}
          </svg>
          <h2 className={s.row}><Wallet size={16}/>{revenue.label}</h2>
          <strong className={s.value}>{revenue.value} <span>{revenue.unit}</span></strong>
          <div>{cards.fees}</div>
        </section>
      </div>
      <div className={settings.surface + " " + s.invites}>
        <button type="button" className={s.split} data-testid="event-action-guests" onClick={() => invites(false)}>
          <span className={s.row}><Mail size={17}/>{copy.invites}</span>
          <span className={s.row + " " + s.muted}>{cards.invites}{!cards.canInvite && <ChevronRight size={16}/>}</span>
        </button>
        {cards.canInvite && <button type="button" data-testid="live-invite-new" aria-label={copy.invite}
          onClick={() => invites(true)} className={s.link}>{cards.create}</button>}
      </div>
    </>}
    {phase === "live" && <Latest model={model} data={data} history={history}/>}
    {cards.review.length > 0 && <section className={settings.surface}>
      <button type="button" className={s.review} data-testid="event-review" aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>
        <span className={s.split}>
          <strong>{model.checklist}</strong>
          <span className={s.link}>{expanded ? cards.collapse : cards.reviewAction}</span>
        </span>
        <span className={s.muted}>{cards.ready}</span>
        <span className={s.places} aria-hidden>
          {cards.review.map(({ to }, index) => <i key={to} data-filled={index < ready}/>)}
        </span>
      </button>
      {expanded && renderChecklist(cards.review)}
    </section>}
    {!cards.completed && <>
      {cards.upcoming && <section className={surface + " " + s.cloakroom}>
        <Header title={copy.wardrobe} action={cards.configured ? cards.places : cards.setup} id="event-action-wardrobe" open={() => go("wardrobe")} icon={hanger}/>
      </section>}
      <section className={surface}>
        {team(()=>go(cards.teamTarget),cards.teamTarget==="addMember" ? cards.teamAction : undefined)}
      </section>
    </>}
    {state.internal && (phase === "live" || cards.upcoming || !!pending) &&
      <button type="button" className={settings.surface + " " + s.order} onClick={() => go("offline")} data-testid="live-offline">
        <CloudDownload size={22}/><span className={s.detail}>{phoneCopy(copy.ro).offline}
          <span className={s.muted}>{pending ? phoneCopy(copy.ro).pending + " · " + pending : prepared == null ? "—" : prepared ? phoneCopy(copy.ro).ready : phoneCopy(copy.ro).prepare}</span></span><ChevronRight size={17}/>
      </button>}
    {cards.rows.map(({ to, label, note }) => {
      const Icon = to === "promotions" ? Megaphone : to === "details" ? FileText : cards.completed ? Ticket : Search;
      return <button key={to} type="button" data-testid={"event-action-" + to} onClick={() => go(to)}
        className={settings.surface + " " + s.order}>
        {to === "wardrobe" ? hanger : <Icon size={22}/>}{label}
        {note != null && <span className={data.cloakroom.storedItems > 0 ? s.highlight : s.muted}>{note}</span>}
        <ChevronRight size={17}/>
      </button>;
    })}
  </div>;
}
