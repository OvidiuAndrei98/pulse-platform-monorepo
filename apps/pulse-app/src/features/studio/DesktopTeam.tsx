"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Link2, ScanLine, Search, Shirt, UserPlus } from "lucide-react";
import { desktopCopy, teamInitials, teamPeople, type Assignment, type TeamFilter } from "@packages/app-core/studio/desktopEvent";
import type { Event } from "@/core/DataProvider";
import { OrganizerEventPicker } from "./StudioEventPicker";
import s from "./desktopEvent.module.css";

type Member = Assignment;
type Props = {
  event: Event;
  members?: Member[];
  failed: { entry: boolean; desk: boolean };
  gate?: () => void;
  add?: () => void;
  busy: boolean;
  inspect(id: string): void;
  feedback: React.ReactNode;
  children?: React.ReactNode;
};
export function DesktopTeam({ event, members, gate, add, busy, inspect, feedback, failed, children }: Props) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const ui = desktopCopy(i18n.language.startsWith("ro"));
  const [query, search] = useState("");
  const [filter, role] = useState<TeamFilter>("all");
  const people = teamPeople(members ?? [], filter, query);
  const labels = { all: ui.roles, entry: t("scans"), desk: t("wardrobe"), both: ui.both };
  const roles: TeamFilter[] = event.externalTicketUrl ? ["all", "desk"] : ["all", "entry", "desk", "both"];
  const station = (row: Member) =>
    t(row.role === "entry" ? "gateCamera" : row.supervisor ? "deskLead" : "deskRole");
  return (
    <main className={s.page} data-testid="studio-team" data-studio-busy={busy}>
      <header className={s.head}>
        <div className={s.actions} style={{ gap: 24 }}>
          <h1>{ui.team}</h1>
          <OrganizerEventPicker area="team" event={event} disabled={busy} />
        </div>
        {gate && (
          <button type="button" className={s.button} disabled={busy} onClick={gate} data-testid="studio-gate">
            <Link2 size={16} />
            {ui.gate}
          </button>
        )}
        {add && (
          <button type="button" className={s.accent} disabled={busy} onClick={add} data-testid="studio-addTeammate">
            <UserPlus size={16} />
            {t("addTeammate")}
          </button>
        )}
      </header>
      <div className={s.tabs} style={{ marginTop: 22 }}>
        {roles.map((key) => (
          <button
            type="button"
            key={key}
            aria-current={filter === key ? "true" : undefined}
            onClick={() => role(key)}
          >
            {labels[key]}
          </button>
        ))}
        <label className={s.search} style={{ marginLeft: "auto", marginBottom: 12 }}>
          <Search size={16} />
          <input
            autoComplete="off"
            type="search"
            aria-label={ui.teamSearch}
            placeholder={ui.teamSearch}
            value={query}
            onChange={(e) => search(e.currentTarget.value)}
          />
        </label>
      </div>
      {feedback}
      {members && (
        <>
          <div className={s.roles}>
            {(["entry", "desk"] as const).map((key) => {
              if (event.externalTicketUrl && key === "entry") return null;
              const assigned = members.filter((member) => member.role === key);
              return (
                <section className={s.panel} key={key}>
                  <h2>
                    {key === "entry" ? <ScanLine /> : <Shirt />}
                    {labels[key]}
                    {assigned.slice(0, 3).map((row) => (
                      <span className={s.avatar} key={row.id}>
                        {teamInitials(row.name)}
                      </span>
                    ))}
                  </h2>
                  <div className={s.head}>
                    {failed[key] ? (
                      ui.noDetails
                    ) : (
                      <>
                        <span>{[...new Set(assigned.map(station))].join(" · ") || t("unassigned")}</span>
                        <small>
                          {ui.assigned} · {assigned.length}
                        </small>
                      </>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
          <section className={s.panel}>
            <div className={s.person}>
              <span>{ui.teammate}</span>
              <span>{ui.role}</span>
              <span>{ui.station}</span>
              <span>{ui.status}</span>
            </div>
            {people.map((row) => (
              <button
                type="button"
                className={s.person}
                key={row.id}
                disabled={busy}
                data-testid="team-member"
                aria-haspopup="dialog"
                onClick={() => inspect(row.id)}
              >
                <strong>
                  <b className={s.avatar}>{teamInitials(row.name)}</b>
                  {row.name}
                </strong>
                <span>{row.assignments.map((item) => labels[item.role]).join(" + ")}</span>
                <span>{row.assignments.map(station).join(" + ")}</span>
                <span title={ui.noStatus}>
                  —　
                  <ChevronRight size={14} style={{ display: "inline" }} />
                </span>
              </button>
            ))}
            {!people.length && !failed.entry && !failed.desk && <p>{ui.noResults}</p>}
          </section>
        </>
      )}
      {children}
    </main>
  );
}
