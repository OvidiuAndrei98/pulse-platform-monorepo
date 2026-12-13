"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Ticket } from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import type {registryFilters} from "@packages/app-core/studio/registry";
import { ActionButton } from "@/components/ui/ActionButton";

import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";

type Page = ReadableSchema<"TicketRegistryResponse">;

export function TicketRegistry({ eventId, query, filters, onResult, renderRow }: {
  renderRow?: (row: Page["tickets"][number]) => React.ReactNode;
  eventId: string; query: string;
  filters?: ReturnType<typeof registryFilters>;
  onResult?: (page:Page|undefined)=>void;
}) {
  const { t, i18n } = useTranslation();
  const labels = scannerLabels(i18n.language.startsWith("ro"));

  const [page, setPage] = useState<Page>();
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const [cursor, setCursor] = useState<string>();
  const generation = useRef(0);
  const previousQuery = useRef(query);

  useEffect(() => {
    if (previousQuery.current !== query) {
      previousQuery.current = query;
      setPage(undefined);
      if (cursor) {
        setCursor(undefined);
        return;
      }
    }
    const id = ++generation.current;
    setLoading(true);
    setFailed(false);
    const timer = window.setTimeout(
      async () => {
        try {
          const response = await ApiClient.instance.post(
            "/dashboard/ticket-validation/events/{id}/tickets/search",
            {
              params: { path: { id: eventId } },
              body: { ...filters, query: query.trim(), cursor, limit: 30 },
            },
          );
          if (generation.current === id) {
            onResult?.(response);
            setPage((previous) =>
              cursor && previous
                ? { ...response, tickets: [...previous.tickets, ...response.tickets] }
                : response,
            );
          }
        } catch {
          if (generation.current === id) {
            onResult?.(undefined);
            setFailed(true);
            setPage(undefined);
          }
        } finally {
          if (generation.current === id) setLoading(false);
        }
      },
      query && !cursor ? 300 : 0,
    );
    return () => {
      ++generation.current;
      window.clearTimeout(timer);
    };
  }, [eventId, cursor, query, retry, filters, onResult]);

  return (
    <section className="space-y-4">
      {failed && (
        <RequestError
          onRetry={() => {
            setCursor(undefined);
            setRetry((n) => n + 1);
          }}
        />
      )}
      {!page && loading && <RequestProgress />}
      {page && (
        <>
          {filters ? page.matchedTickets != null && page.matchedTickets !== page.totalTickets &&
            <p className="text-sm text-muted-foreground">{t("studioFlow.regTotal",{count:page.matchedTickets})}</p> :
          <header className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg font-bold">{labels.all}</h3>
            <span className="text-sm text-muted-foreground">
              {page.totalTickets - page.totalScanned} {labels.pending}
            </span>
          </header>}
          {!page.tickets.length && <p className="text-sm text-muted-foreground">{labels.empty}</p>}
          <ul className="space-y-0">
            {page.tickets.map((ticket) => renderRow ? renderRow(ticket) : (
              <li key={ticket.ticketId} className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#101012]">
                  {ticket.validatedAt ? (
                    <Check className="size-5 text-[#78d8ba]" />
                  ) : (
                    <Ticket className="size-5 text-muted-foreground" />
                  )}
                </span>
                <div className="flex min-h-[67px] min-w-0 flex-1 items-center gap-3 border-b border-white/10 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-semibold">{ticket.holder || labels.unnamed}</p>
                    <p className="break-words text-sm text-muted-foreground">{ticket.ticketType}</p>
                  </div>
                  <span
                    className={
                      "shrink-0 text-sm tabular-nums " +
                      (ticket.validatedAt ? "text-white" : "text-muted-foreground")
                    }
                  >
                    {ticket.validatedAt
                      ? new Date(ticket.validatedAt).toLocaleTimeString(i18n.language, {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : labels.new}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {page.nextCursor && (
            <ActionButton tone="secondary" busy={loading} onClick={() => setCursor(page.nextCursor)}>
              {t("validation.historyMore")}
            </ActionButton>
          )}
        </>
      )}
    </section>
  );
}
