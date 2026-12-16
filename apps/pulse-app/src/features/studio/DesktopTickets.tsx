"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search, SlidersHorizontal } from "lucide-react";
import type { ReadableSchema } from "@packages/api-client/client";
import { compactTicketId, desktopCopy } from "@packages/app-core/studio/desktopEvent";
import { changeStudioFilter, type StudioFilterValues } from "@packages/app-core/studio/filters";
import {
  initialRegistrySelections,
  applyRegistryFilters,
  registryGroups,
  registryOptions,
  registryStatuses,
  type RegistryStatus,
  type RegistryType,
} from "@packages/app-core/studio/registry";
import { TicketRegistry } from "@/features/scanner/presentation/TicketRegistry";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import s from "./desktopEvent.module.css";
import { useStudioDesktop } from "./useStudioDesktop";
import settings from "@/components/profile/ProfileSettings.module.css";

type Ticket = ReadableSchema<"TicketRegistryItem">;

export function DesktopTickets({ event, editTypes }: { event: { id: string }; editTypes?: () => void }) {
  const desktop = useStudioDesktop();
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const labels = desktopCopy(i18n.language.startsWith("ro"));
  const [query, search] = useState("");
  const [status, tab] = useState<RegistryStatus>("all");
  const [applied, apply] = useState(initialRegistrySelections);
  const [gates, setGates] = useState<RegistryType[]>();
  const [draft, choose] = useState<StudioFilterValues>();
  const [types, setTypes] = useState<RegistryType[]>([]);
  const [total, show] = useState<{ totalTickets: number; totalScanned: number }>();
  const [ticket, inspect] = useState<Ticket>();
  const { values, filters } = applied[status];
  const report = useCallback((page: ReadableSchema<"TicketRegistryResponse"> | undefined) => {
    setGates(page?.gates);
    show(page && { totalTickets: page.totalTickets, totalScanned: page.totalScanned });
    setTypes((prev) =>
      page ? [...new Map([...prev, ...registryOptions(page)].map((row) => [row.id, row])).values()] : [],
    );
  }, []);
  const groups = registryGroups(types, t, status, i18n.language, gates);
  const closeFilters = useCallback(() => choose(undefined), []);
  const filterAnchor = useRef<HTMLButtonElement>(null);
  const positionFilters = useCallback(() => {
    const panel = document.querySelector<HTMLDialogElement>("dialog[data-testid=studio-ticket-filters]");
    const bounds = filterAnchor.current?.getBoundingClientRect();
    if (!panel || !bounds) return;
    if (bounds.bottom <= 0 || bounds.top >= innerHeight) return closeFilters();
    const below = innerHeight - bounds.bottom - 20;
    const above = bounds.top - 20;
    const up = below < panel.scrollHeight + 2 && above > below;
    panel.style.right = Math.max(12, Math.min(innerWidth - bounds.right, innerWidth - panel.offsetWidth - 12)) + "px";
    panel.style.maxHeight = (up ? above : below) + "px";
    panel.style.top = up ? "auto" : bounds.bottom + 8 + "px";
    panel.style.bottom = up ? innerHeight - bounds.top + 8 + "px" : "auto";
  }, [closeFilters]);
  useEffect(() => {
    if (!draft) return;
    window.addEventListener("resize", positionFilters);
    window.addEventListener("scroll", positionFilters);
    return () => {
      window.removeEventListener("resize", positionFilters);
      window.removeEventListener("scroll", positionFilters);
    };
  }, [draft, positionFilters]);
  const closeTicket = () => inspect(undefined);
  const stamp = (value: string) =>
    new Date(value).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  return (
    <section className={s.ticketList} data-testid="desktop-ticket-list">
      <div className={s.head}>
        <div>
          <h2>{labels.list}</h2>
          <p>
            {total && (
              <>
                {total.totalTickets} {labels.tickets.toLowerCase()}　·　{total.totalScanned}{" "}
                {labels.checked.toLowerCase()}
              </>
            )}
          </p>
        </div>
        <label className={s.search}>
          <Search size={16} />
          <input
            type="search"
            value={query}
            autoComplete="off"
            aria-label={labels.search}
            placeholder={labels.search}
            onChange={(e) => search(e.currentTarget.value)}
          />
        </label>
        <button
          type="button"
          className={s.circle}
          aria-label={i18n.language.startsWith("ro") ? "Filtre" : "Filters"}
          ref={filterAnchor}
          data-testid="studio-filters"
          aria-haspopup="dialog"
          aria-expanded={!!draft}
          aria-pressed={!!Object.keys(values).length}
          onClick={() => choose(values)}
        >
          <SlidersHorizontal size={17} />
        </button>
      </div>
      <div className={s.filters}>
        {registryStatuses.map(([key, label]) => (
          <button type="button" key={key} onClick={() => tab(key)} aria-pressed={key === status}>
            {t(label)}
          </button>
        ))}
        {editTypes && (
          <button type="button" className={s.inline} onClick={editTypes}>
            {labels.ticketTypes}
          </button>
        )}
      </div>
      <div className={desktop ? s.panel : s.phoneRegistry + " " + settings.surface}>
        <div className={s.ticketRow}>
          <span>{labels.guest}</span>
          <span>{labels.type}</span>
          <span>{labels.ticket}</span>
          <span>{labels.status}</span>
        </div>
        <TicketRegistry
          key={event.id + JSON.stringify(filters)}
          eventId={event.id}
          query={query}
          filters={filters}
          onResult={report}
          renderRow={(row) => (
            <li key={row.ticketId}>
              <button type="button" className={s.ticketRow} onClick={() => inspect(row)}>
                <strong>
                  <b>{(row.holder || "—").slice(0, 2).toUpperCase()}</b>
                  {row.holder || "—"}
                </strong>
                <span>{row.ticketType}</span>
                <span title={row.ticketId}>{compactTicketId(row.ticketId)}</span>
                <span className={row.validatedAt ? s.green : s.white}>
                  {row.validatedAt ? labels.checked : labels.unused}
                </span>
              </button>
            </li>
          )}
        />
      </div>
      {draft && (
        <ModalFrame
          open
          testId="studio-ticket-filters"
          className={s.ticketFilters}
          onPresented={positionFilters}
          onClose={closeFilters}
          label={i18n.language.startsWith("ro") ? "Filtre" : "Filters"}
        >
          <ModalHeader title={i18n.language.startsWith("ro") ? "Filtre" : "Filters"} onClose={closeFilters} />
          <div className={s.detail}>
            {groups.map((group) => (
              <fieldset key={group.key}>
                <legend>{group.label}</legend>
                <div className={s.filters}>
                  {group.options.map((option) => (
                    <button
                      type="button"
                      key={option.value}
                      aria-pressed={(draft[group.key] ?? "") === option.value}
                      onClick={() => choose(changeStudioFilter(draft, group.key, option.value))}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </fieldset>
            ))}
            <div className={s.head}>
              <button type="button" onClick={() => choose({})}>
                {labels.reset}
              </button>
              <button
                type="button"
                className={s.accent}
                data-testid="studio-filter-apply"
                onClick={() => {
                  apply(applyRegistryFilters(applied, status, draft, gates));
                  closeFilters();
                }}
              >
                {labels.apply}
              </button>
            </div>
          </div>
        </ModalFrame>
      )}
      {ticket && (
        <ModalFrame open placement="side" onClose={closeTicket} label={labels.ticket}>
          <ModalHeader title={ticket.holder || labels.guest} onClose={closeTicket} />
          <dl className={s.detail}>
            <div>
              <dt>{labels.ticket}</dt>
              <dd>{ticket.ticketId}</dd>
            </div>
            <div>
              <dt>{labels.type}</dt>
              <dd>{ticket.ticketType}</dd>
            </div>
            <div>
              <dt>{labels.status}</dt>
              <dd>{ticket.validatedAt ? labels.checked + " · " + stamp(ticket.validatedAt) : labels.unused}</dd>
            </div>
            {ticket.kind && (
              <div>
                <dt>{t("regKind")}</dt>
                <dd>{t(ticket.kind === "ticket" ? "regPaid" : "regInvite")}</dd>
              </div>
            )}
            {ticket.source && (
              <div>
                <dt>{t("regMethod")}</dt>
                <dd>{ticket.source}</dd>
              </div>
            )}
          </dl>
        </ModalFrame>
      )}
    </section>
  );
}
