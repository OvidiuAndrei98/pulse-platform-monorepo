"use client";

import settings from "@/components/profile/ProfileSettings.module.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiClient, ApiError, type ReadableSchema } from "@packages/api-client/client";
import { ActionButton } from "@/components/ui/ActionButton";
import { ArrowLeft, Check, RefreshCw, ScanLine, Search, SlidersHorizontal, X } from "lucide-react";
import { Input } from "@/components/ui/Field";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { formatEventDateTime } from "@/features/events/dateFormat";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import {
  changeHistoryScope, changeStudioFilter, studioFilterSelection, studioHistoryCriteria, studioCheckInGroups,
  type StudioFilterValues, type StudioHistoryCriteria,
} from "@packages/app-core/studio/filters";
import { TicketRegistry } from "./TicketRegistry";
import { DesktopLog } from "@/features/studio/DesktopEntries";
import styles from "./historyFilters.module.css";

type Page = ReadableSchema<"ValidationScanHistoryResponse">;

export function ValidationHistoryDrawer({
  journal,
  eventId,
  title,
  onClose,
  totals,
  startTime,
  onScan,
  desktop,
}: {
  desktop?: boolean;
  eventId: string;
  title: string;
  journal?:boolean;
  onClose(): void;
  totals?: { totalScanned: number; totalTickets: number } | null;
  startTime?: string;
  onScan?(): void;
}) {
  const { t, i18n } = useTranslation();
  const labels = scannerLabels(i18n.language.startsWith("ro"));
  const [registry, setRegistry] = useState(false);
  const [query, setQuery] = useState("");
  const ro = i18n.language.startsWith("ro");
  const [criteria, setCriteria] = useState(() => studioHistoryCriteria({}));
  const { scope, values, range } = criteria;
  const [draft, setDraft] = useState<StudioFilterValues>();
  const [page, setPage] = useState<Page>();
  const groups = studioCheckInGroups(i18n.language, page);
  const filterTitle = page?.archived ? (ro ? "Istoric intrări" : "Past entry log") : (ro ? "Intrări" : "Check-ins");
  const selection = studioFilterSelection(groups, values);
  const filterSummary = selection.filter(option => option.key !== "scope").map(option => option.label).join(" · ");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const retryCursor = useRef<string | undefined>(undefined);

  function apply(next: StudioHistoryCriteria) {
    request.current++;
    setPage(undefined);
    setFailed(false);
    setCriteria(next);
    setDraft(undefined);
  }

  const read = useCallback(
    async (cursor?: string) => {
      const id = ++request.current;
      setLoading(true);
      setFailed(false);
      try {
        const result: Page = await ApiClient.instance.get("/dashboard/ticket-validation/events/{id}/scans", {
          params: { path: { id: eventId }, query: { scope, limit: 30, cursor, ...range } },
          cache: "no-store",
        });
        if (request.current !== id) return;
        setPage((previous) => {
          if (!cursor || !previous) return result;
          const seen = new Set(previous.scans.map((scan) => scan.ticketId));
          return {
            ...result,
            gates: previous.gates,
            scans: [...previous.scans, ...result.scans.filter((scan) => !seen.has(scan.ticketId))],
          };
        });
      } catch (error) {
        if (request.current !== id) return;
        const denied = error instanceof ApiError && [401, 403, 404].includes(error.status);
        if (denied) {
          setPage(undefined);
          setDraft(undefined);
        }
        retryCursor.current = denied ? undefined : cursor;
        setFailed(true);
      } finally {
        if (request.current === id) setLoading(false);
      }
    },
    [eventId, scope, range],
  );

  useEffect(() => {
    void read();
    return () => {
      request.current++;
    };
  }, [read]);

  if (desktop) return <DesktopLog criteria={criteria} groups={groups} rows={page?.scans ?? []}
    more={page?.nextCursor ? () => void read(page.nextCursor) : undefined}
    loading={loading} failed={failed} retry={() => void read(retryCursor.current)}
    apply={apply} refresh={() => range.until ? apply(studioHistoryCriteria(values)) : void read()}/>;

  const count = scope === "all" && !filterSummary ? (page?.totalScans ?? totals?.totalScanned) : totals?.totalScanned;
  const eventDate =
    startTime && Number.isFinite(Date.parse(startTime))
      ? new Date(startTime).toLocaleDateString(journal ? ro ? "ro-RO":"en-GB" : i18n.language, { ...(journal&&{timeZone:"Europe/Bucharest"}),day:"numeric",month:"short"})
      : "";
  const round = "grid size-11 shrink-0 place-items-center rounded-full border border-white/10 bg-[#101012]";
  return (
    <ModalFrame open onClose={onClose} label={t("validation.scanHistory")} placement="side">
      <div
        data-drawer-keyboard-scroll
        className="min-h-0 flex-1 overflow-y-auto bg-black pt-[max(24px,var(--ui-safe-top))] text-white"
      >
        <header className="flex items-center gap-3">
          <button type="button" aria-label={t("common.back")} onClick={onClose} className={round}>
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="text-[26px] leading-8 font-bold tracking-tight">{journal ? (i18n.language.startsWith("ro") ? "Istoric intrări" : "Entry history") : labels.entries}</h2>
            <p className="truncate text-[13px] text-muted-foreground">
              {title}
              {eventDate && "  ·  " + eventDate}
            </p>
          </div>
          {onScan && (
            <button type="button" onClick={onScan} aria-label={labels.scan} className={round}>
              <ScanLine size={20} />
            </button>
          )}
        </header>
        {!journal && <><div className="mt-5 grid grid-cols-2 rounded-full border border-white/10 bg-[#101012] p-[3px]">
          {[labels.scanned, labels.all].map((label, index) => {
            const current = registry === (index === 1),
              value = index ? totals?.totalTickets : count;
            return (
              <button
                key={label}
                type="button"
                className="min-h-11 rounded-full border border-transparent text-sm font-bold text-muted-foreground aria-pressed:border-white/10 aria-pressed:bg-[#1c1c1e] aria-pressed:text-white"
                aria-pressed={current}
                onClick={() => {
                  setRegistry(index === 1);
                  setQuery("");
                }}
              >
                {label}{" "}
                {value != null && (
                  <span className={current ? "font-normal text-primary" : "font-normal"}>{value}</span>
                )}
              </button>
            );
          })}
        </div>
        <label className="relative mt-3 mb-5 block">
          <Search className="pointer-events-none absolute top-1/2 left-4 z-10 size-[18px] -translate-y-1/2 text-primary" />
          <Input
            aria-label={labels.search}
            placeholder={labels.search}
            value={query}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={64}
            className="w-full"
            style={{
              paddingInlineStart: 44,
              borderRadius: 12,
              borderWidth: 0,
              background: "#121214",
              minHeight: 48,
            }}
            onChange={(event) => {
              setQuery(event.target.value);
              setRegistry(true);
            }}
          />
        </label></>}
        {registry ? (
          <TicketRegistry eventId={eventId} query={query} />
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-bold">{ro ? "Ultimele intrări" : "Latest entries"}</h3>
              <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{filterSummary || groups.at(-1)?.label}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2">
              {(["all", "mine"] as const).map((value) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={scope === value}
                  className={"min-h-11 text-sm text-muted-foreground aria-pressed:font-semibold aria-pressed:text-white"+(journal?" grow rounded-full bg-white/5 px-2 aria-pressed:bg-white/15":"")}
                  onClick={() => { if (value !== scope) apply(changeHistoryScope(criteria, value)); }}
                >
                  {t(value === "all" ? "validation.historyAll" : "validation.historyMine")}
                  {value === scope && page ? " · " + page.totalScans : ""}
                </button>
              ))}
              <button type="button" className={round + " relative ml-auto"} data-testid="scanner-history-filters"
                aria-haspopup="dialog" aria-expanded={!!draft} aria-label={t("common.filters")} onClick={() => setDraft(values)}>
                <SlidersHorizontal size={20} />
                {selection.length > 0 && <span className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-primary text-xs font-semibold">{selection.length}</span>}
              </button>
              <button
                type="button"
                className="grid size-11 place-items-center text-muted-foreground"
                data-testid="scanner-history-refresh"
                aria-label={t("validation.historyRefresh")}
                disabled={loading}
                onClick={() => range.until ? apply(studioHistoryCriteria(values)) : void read()}
              >
                <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
              </button>
            </div>
            {draft && <ModalFrame open sheet className={styles.filters} testId="studio-history-filters"
              onClose={() => setDraft(undefined)} label={t("common.filters")}>
              <header>
                <button type="button" data-dialog-initial-focus data-testid="studio-filters-close"
                  aria-label={t("common.close")} onClick={() => setDraft(undefined)}><X size={20} /></button>
                <div><h3>{t("common.filters")}</h3><p>{filterTitle}</p></div>
                <button type="button" data-testid="studio-filters-reset" onClick={() => setDraft({})}>{t("common.reset")}</button>
              </header>
              {groups.map(group => <fieldset key={group.key}>
                <legend>{group.label}</legend>
                <div>{group.options.map(option => <button type="button" key={option.value}
                  data-testid={"studio-choice-" + group.key + "-" + (option.value || "all")}
                  aria-pressed={(draft[group.key] ?? "") === option.value}
                  onClick={() => setDraft(changeStudioFilter(draft, group.key, option.value))}>{option.label}</button>)}</div>
              </fieldset>)}
              <footer>
                <button type="button" data-testid="studio-apply-filters" onClick={() => apply(studioHistoryCriteria(draft))}>
                  {t("studioFlow.regApply")}
                </button>
              </footer>
            </ModalFrame>}
            {failed && <RequestError onRetry={() => void read(retryCursor.current)} />}
            {loading && !page && <RequestProgress />}
            {!!page?.scans.length && (
              <ul className={journal ? settings.surface+" px-4" : undefined}>
                {page.scans.map((scan) => (
                  <li key={scan.ticketId}>
                    <details>
                      <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#101012]">
                          <Check size={18} color="#78d8ba" />
                        </span>
                        <span className="flex min-h-[67px] min-w-0 flex-1 items-center gap-3 border-b border-white/10 py-2">
                          <span className="min-w-0 flex-1">
                            <span className="block break-words font-semibold">{scan.ticketType}{journal && " · "+scan.ticketId.slice(-6).toUpperCase()}</span>
                            <span className="block break-words text-sm text-muted-foreground">
                              {t("validation.historyScannedBy", {
                                name: scan.scannedBy.name.trim() || t("validation.historyUnknownScanner"),
                              })}
                            </span>
                          </span>
                          <span className="text-sm tabular-nums">
                            {new Date(scan.validatedAt).toLocaleTimeString(i18n.language, {
                              ...(journal && {timeZone:"Europe/Bucharest",hour12:false}),
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </span>
                      </summary>
                      <div className="my-2 ml-[52px] space-y-1 text-sm text-muted-foreground">
                        <p>
                          {formatEventDateTime(scan.validatedAt)}
                          {scan.scannedBy.kind === "access" && " · " + t("validation.historyTemporaryAccess")}
                        </p>
                        <p className="break-all font-mono text-xs">
                          {t("validation.ticketId", { id: scan.ticketId })}
                        </p>
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
            {!loading && !failed && page?.scans.length === 0 && (
              <p className="mt-4 text-sm text-muted-foreground">
                {t(filterSummary ? "studioFlow.filter.noResults" : scope === "all" ? "validation.historyEmptyAll" : "validation.historyEmptyMine")}
              </p>
            )}
            {page?.nextCursor && !failed && (
              <ActionButton tone="secondary" busy={loading} onClick={() => void read(page.nextCursor)}>
                {t("validation.historyMore")}
              </ActionButton>
            )}
          </>
        )}
      </div>
    </ModalFrame>
  );
}
