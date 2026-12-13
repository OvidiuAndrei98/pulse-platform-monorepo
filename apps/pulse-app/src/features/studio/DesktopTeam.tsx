"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ChevronRight, Link2, ScanLine, Search, Shirt, UserPlus } from "lucide-react";
import { desktopCopy, teamPeople, type Assignment, type TeamFilter } from "@packages/app-core/studio/desktopEvent";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import type { Event } from "@/core/DataProvider";
import { eventLabel, useStudio } from "./StudioWorkspace";
import { entryLink } from "./edition";
import { StudioChoice } from "./StudioChoice";
import s from "./desktopEvent.module.css";

type Member = Assignment;
type Props = {
  event: Event;
  members?: Member[];
  failed: { entry: boolean; desk: boolean };
  gate?: () => void;
  add?: () => void;
  busy: boolean;
  revoke: (member: Member) => void;
  feedback: React.ReactNode;
  children?: React.ReactNode;
};
export function DesktopTeam({ event, members, gate, add, busy, revoke, feedback, failed, children }: Props) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { events, user } = useStudio();
  const router = useRouter();
  const ui = desktopCopy(i18n.language.startsWith("ro"));
  const [query, search] = useState("");
  const [filter, role] = useState<TeamFilter>("all");
  const [person, inspect] = useState<string>();
  const people = teamPeople(members ?? [], filter, query);
  const current = people.find((row) => row.id === person);
  const options = events
    .filter(
      (row) =>
        row.organizerId === user.properties.id &&
        (row.id === event.id ||
          (["published", "scheduled"].includes(row.status) && Date.parse(row.endTime) > Date.now())),
    )
    .map((row) => ({
      value: row.id,
      label: row.title,
      subtitle: eventLabel(row),
      image: row.bannerUrl || undefined,
    }));
  const labels = { all: ui.roles, entry: t("scans"), desk: t("wardrobe"), both: ui.both };
  const roles: TeamFilter[] = event.externalTicketUrl ? ["all", "desk"] : ["all", "entry", "desk", "both"];
  const station = (row: Member) =>
    t(row.role === "entry" ? "gateCamera" : row.supervisor ? "deskLead" : "deskRole");
  const close = () => inspect(undefined);
  return (
    <main className={s.page} data-testid="studio-team" data-studio-busy={busy}>
      <header className={s.head}>
        <div className={s.actions} style={{ gap: 24 }}>
          <h1>{ui.team}</h1>
          {options.length > 1 ? (
            <StudioChoice
              eventPicker
              value={event.id}
              placeholder={t("choose")}
              options={options}
              disabled={busy}
              testId="team-event-picker"
              onChange={(id) => {
                if (id !== event.id) router.replace(entryLink(id, "team"), { scroll: false });
              }}
            />
          ) : (
            <strong>{event.title}</strong>
          )}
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
                        {row.name.slice(0, 2).toUpperCase()}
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
                onClick={() => inspect(row.id)}
              >
                <strong>
                  <b className={s.avatar}>{row.name.slice(0, 2).toUpperCase()}</b>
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
      {current && (
        <ModalFrame open placement="side" onClose={close} label={current.name}>
          <ModalHeader title={current.name} onClose={close} />
          <div className={s.detail}>
            {current.assignments.map((item) => (
              <div key={item.role} className={s.head}>
                <div>
                  <h2>{labels[item.role]}</h2>
                  <p>{station(item)}</p>
                </div>
                <button
                  type="button"
                  className={s.button}
                  onClick={() => {
                    close();
                    revoke(item);
                  }}
                >
                  {t("memberRemove")}
                </button>
              </div>
            ))}
          </div>
        </ModalFrame>
      )}
      {children}
    </main>
  );
}
