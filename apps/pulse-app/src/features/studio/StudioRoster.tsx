"use client";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Poster } from "./StudioShift";
import type { StudioOperatorStation } from "@packages/app-core/studio/operators";
import { ChevronLeft, History, Ticket, ScanLine, Search, SlidersHorizontal, X } from "lucide-react";
import type { ReadableSchema } from "@packages/api-client/client";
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
import { ModalFrame } from "@/components/ui/ModalFrame";
import s from "./roster.module.css";

export function StudioRoster({
  event,
  close,
  scan,
  history,
}: {
  event: Omit<StudioOperatorStation, "desk" | "scan">;
  close(): void;
  scan?(): void;
  history?(): void;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: copy } = useTranslation();
  const [query, search] = useState("");
  const [status, tab] = useState<RegistryStatus>("all");
  const [applied, apply] = useState(initialRegistrySelections);
  const [gates, setGates] = useState<RegistryType[]>();
  const [draft, choose] = useState<StudioFilterValues>();
  const [types, setTypes] = useState<RegistryType[]>([]);
  const [total, show] = useState<{ totalTickets: number; totalScanned: number }>();
  const { values, filters } = applied[status];
  const report = useCallback((page: ReadableSchema<"TicketRegistryResponse"> | undefined) => {
    setGates(page?.gates);
    if (!page) {
      show(undefined);
      setTypes([]);
      return;
    }
    show({ totalTickets: page.totalTickets, totalScanned: page.totalScanned });
    setTypes((old) => {
      const entries = new Map(old.map((item) => [item.id, item]));
      for (const type of registryOptions(page)) entries.set(type.id, type);
      return [...entries.values()];
    });
  }, []);
  const groups = registryGroups(types, t, status, i18n.language, gates);
  const count = Object.keys(values).length;
  return (
    <ModalFrame
      open
      onClose={close}
      label={t("regTickets")}
      placement="side"
      className={s.root}
      testId="studio-roster"
    >
      <aside className={s.context}>
        <Poster item={event} />
        <div aria-current="page">
          <Ticket size={20} />
          {t("regTickets")}
        </div>
        {history && (
          <button type="button" onClick={history}>
            <History size={20} />
            {t("regLog")}
          </button>
        )}
      </aside>
      <section className={s.body}>
        <header className={s.header}>
          <button type="button" aria-label={copy("common.back")} onClick={close}>
            <ChevronLeft size={22} />
          </button>
          <div>
            <h2>{t("regTickets")}</h2>
            <p>{event.title}</p>
          </div>
          {history && (
            <button type="button" aria-label={t("regLog")} onClick={history}>
              <History size={20} />
            </button>
          )}
        </header>
        {total && (
          <div className={s.metrics}>
            <p>
              <strong>{total.totalScanned}</strong> / {total.totalTickets} {t("admitted").toLocaleLowerCase()}
              <b>
                {total.totalTickets ? Math.round((total.totalScanned / total.totalTickets) * 100) + "%" : "—"}
              </b>
            </p>
            <progress value={total.totalScanned} max={total.totalTickets || 1} aria-label={t("admitted")} />
          </div>
        )}
        <div className={s.bar}>
          <label>
            <Search size={18} />
            <input
              aria-label={t("regSearch")}
              placeholder={t("regSearch")}
              type="search"
              autoComplete="off"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <button
            type="button"
            aria-label={copy("common.filters")}
            data-testid="studio-reg-filter"
            onClick={() => choose(values)}
          >
            <SlidersHorizontal size={18} />
            {count > 0 && <b>{count}</b>}
          </button>
        </div>
        <div className={s.tabs}>
          {registryStatuses.map(([id, label]) => (
            <button
              type="button"
              key={id}
              data-testid={"studio-reg-" + id}
              aria-pressed={status === id}
              onClick={() => tab(id)}
            >
              {t(label)}
            </button>
          ))}
        </div>
        <div className={s.rows} key={JSON.stringify([event.id, filters])}>
          <TicketRegistry eventId={event.id} query={query} filters={filters} onResult={report} />
        </div>
        {scan && (
          <button type="button" className={s.action} onClick={scan} data-testid="studio-reg-scan">
            <ScanLine size={20} />
            {t("scan")}
          </button>
        )}
      </section>
      {draft && (
        <ModalFrame open onClose={() => choose(undefined)} sheet label={copy("common.filters")} className={s.sheet}>
          <header>
            <button type="button" aria-label={copy("common.close")} onClick={() => choose(undefined)}><X size={20}/></button>
            <h2>{copy("common.filters")}<small>{t(status === "checked_in" ? "regIn" : "regTickets")}</small></h2>
            <button type="button" onClick={() => choose({})}>{copy("common.reset")}</button>
          </header>
          <div className={s.choices} data-drawer-keyboard-scroll>
            {groups.map((g) => (
              <fieldset key={g.key}>
                <legend>{g.label}</legend>
                {g.options.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={"studio-reg-" + g.key + "-" + opt.value}
                    aria-pressed={(draft[g.key] ?? "") === opt.value}
                    onClick={() => choose(changeStudioFilter(draft, g.key, opt.value))}
                  >
                    {opt.label}
                  </button>
                ))}
              </fieldset>
            ))}
          </div>
          <footer>
            <button
              type="button"
              data-testid="studio-reg-apply"
              className={s.action}
              onClick={() => {
                apply(applyRegistryFilters(applied, status, draft, gates));
                choose(undefined);
              }}
            >
              {t("regApply")}
            </button>
          </footer>
        </ModalFrame>
      )}
    </ModalFrame>
  );
}
