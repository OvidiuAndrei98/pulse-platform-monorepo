"use client";

import { useState } from "react";
import { ChevronRight, ReceiptText, Ticket } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { orderStatusKey, orderTotalBani } from "@packages/app-core/checkout/orderHistory";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import { documentAmount, filterPurchases, purchaseFilters } from "@packages/app-core/studio/documents";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useClientQuery } from "@/lib/useClientQuery";
import { FinanceFilters } from "../finance/FinanceFilters";
import finance from "../finance/documents.module.css";
import s from "./studioPurchases.module.css";

type UserTicket = ReadableSchema<"UserTicketResponse">;
type UserOrder = ReadableSchema<"UserOrderResponse">;
type Props = {
  tickets: UserTicket[]; orders: UserOrder[]; loading: boolean;
  ticketRetry?: () => void; orderRetry?: () => void;
  onTicket(id: string): void; onOrder(id: string): void;
};

function Cover({ ticket }: { ticket: UserTicket }) {
  const { i18n } = useTranslation();
  const { data } = useClientQuery("personal-poster:" + ticket.eventId, async () => {
    const event = await ApiClient.instance.get("/events/{id}", { params: { path: { id: ticket.eventId } } });
    return event.id === ticket.eventId ? event.bannerUrl : undefined;
  }, undefined);
  const starts = new Date(ticket.startTime);
  const locale = i18n.language.startsWith("ro") ? "ro-RO" : "en-GB";
  return <div className={s.cover}>
    {data && <img src={data} alt="" onError={e => { e.currentTarget.hidden = true; }} />}
    <h3>{ticket.eventTitle}</h3>
    <p>{[
      starts.toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: DISCOVERY_TIME_ZONE }),
      starts.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: DISCOVERY_TIME_ZONE }),
      ticket.locationName,
    ].join("   ·   ")}</p>
  </div>;
}

export function StudioPurchases({ tickets, orders, loading, ticketRetry, orderRetry, onTicket, onOrder }: Props) {
  const { t, i18n } = useTranslation();
  const [values, setValues] = useState<StudioFilterValues>({});
  const [query, search] = useState("");
  const groups = purchaseFilters(i18n.language, orders, values);
  const match = (draft: StudioFilterValues) => filterPurchases(tickets, orders, query, draft);
  const result = match(values);
  const featured = result.tickets[0];
  const single = result.featuredOrder;
  const hasCriteria = !!query.trim() || !!Object.keys(values).length;
  const displayMoney = (value: number) => documentAmount(value, i18n.language);
  return <main className={s.page} data-testid="studio-purchases">
    <header>
      <h1>{t("purchases.title")}</h1>
      <p>{t("purchases.eyebrow")}</p>
    </header>
    <FinanceFilters query={query} onSearch={search} groups={groups} values={values} placeholder={t("studioFlow.ledger.search")}
      count={draft => loading ? "loading" : match(draft).count} onApply={setValues} />
    {loading && <RequestProgress />}
    {ticketRetry && <RequestError onRetry={ticketRetry} />}
    {featured && <>
      <h2>{t("studioFlow.personal.tickets")}</h2>
      <Cover key={featured.eventId} ticket={featured} />
      {result.tickets.map(item => {
        const status = item.isValidated ? "used" : Date.parse(item.endTime) <= Date.now() ? "expired" : "active";
        return <button key={item.id} type="button" className={finance.row} data-testid={"purchase-ticket-" + item.id}
          onClick={() => onTicket(item.id)}>
          <span><Ticket size={20} aria-hidden /></span>
          <span>{item.ticketTypeName}<small>{item.eventTitle} · {t("purchases." + status)}</small></span>
          {Number.isFinite(item.paidTotalBani) && <strong>{displayMoney(item.paidTotalBani)}</strong>}
          <ChevronRight size={17} aria-hidden />
        </button>;
      })}
    </>}
    {orderRetry && <RequestError onRetry={orderRetry} />}
    {single ? <button className={s.viewOrder} type="button" aria-haspopup="dialog" data-testid={"order-" + single.id}
      onClick={() => onOrder(single.id)}><ReceiptText size={19} aria-hidden />{t("studioFlow.personal.order")}</button> :
      result.orders.length > 0 && <>
        <h2>{t("studioFlow.personal.orders")}</h2>
        {result.orders.map(order => <button key={order.id} type="button" className={finance.row}
          data-testid={"order-" + order.id} onClick={() => onOrder(order.id)}>
          <span><ReceiptText size={20} aria-hidden /></span>
          <span>{order.eventTitle}<small>{order.id} · {t(orderStatusKey(order.status))}</small></span>
          <strong>{displayMoney(orderTotalBani(order))}</strong>
          <ChevronRight size={17} aria-hidden />
        </button>)}
      </>}
    {!loading && !ticketRetry && !orderRetry && !result.count &&
      <p role="status">{t(hasCriteria ? "studioFlow.ledger.noMatches" : "purchases.noOrders")}</p>}
  </main>;
}
