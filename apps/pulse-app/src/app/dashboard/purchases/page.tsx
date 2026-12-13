"use client";

import { Suspense, useState } from "react";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { Receipt } from "lucide-react";
import {
  ApiClient,
  type ReadableSchema,
} from "@packages/api-client/client";
import { useDataProvider } from "@/core/DataProviderContext";
import { TicketPreview } from "@/components/tickets/TicketPreview";
import { formatEventDate } from "@/features/events/dateFormat";
import { formatRon } from "@packages/app-core/events/serviceFee";
import { personalOrderSummary, isVisibleTransaction, orderStatusKey } from "@packages/app-core/checkout/orderHistory";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/loading";
import { useClientQuery } from "@/lib/useClientQuery";
import { StudioPurchases } from "./StudioPurchases";

type UserTicket = ReadableSchema<"UserTicketResponse">;
type UserOrder = ReadableSchema<"UserOrderResponse">;

export default function DashboardPurchasesPage() {
  const { user } = useDataProvider();
  return <Suspense fallback={<Skeleton className="h-24" />}>
    <PurchaseAccount key={JSON.stringify([user?.properties.id, user?.properties.role])} />
  </Suspense>;
}

function PurchaseAccount() {
  const { user } = useDataProvider();
  const [ticketId, setTicketId] = useState<string>();
  const [orderId, setOrderId] = useState<string>();
  const ticketsQuery = useClientQuery<UserTicket[]>(
    user ? `purchases:tickets:${user.properties.id}` : null,
    async () => (await ApiClient.instance.get("/users/me/tickets")) ?? [],
    [], 10_000,
  );
  const ordersQuery = useClientQuery<UserOrder[]>(
    user ? `purchases:orders:${user.properties.id}` : null,
    async () => ((await ApiClient.instance.get("/users/me/orders")) ?? []).filter(isVisibleTransaction),
    [], 10_000,
  );
  const tickets = ticketsQuery.data;
  const orders = ordersQuery.data;
  const openTicket = tickets.find(item => item.id === ticketId);
  const order = orders.find(item => item.id === orderId);
  return <>
    <StudioPurchases tickets={ticketsQuery.error ? [] : tickets} orders={ordersQuery.error ? [] : orders}
      loading={ticketsQuery.pending || ordersQuery.pending}
      ticketRetry={ticketsQuery.error ? ticketsQuery.retry : undefined} orderRetry={ordersQuery.error ? ordersQuery.retry : undefined}
      onTicket={setTicketId} onOrder={setOrderId} />
    {openTicket && !ticketsQuery.error && <TicketPreview ticket={openTicket} onClose={() => setTicketId(undefined)} />}
    {order && !ordersQuery.error && <OrderDetails order={order} onClose={() => setOrderId(undefined)} />}
  </>;
}

const panel = "mt-4 divide-y divide-white/10 rounded-[20px] border border-white/10 bg-[var(--ui-surface)] px-4";

function OrderDetails({order,onClose}:{order:UserOrder;onClose:()=>void}) {
  const {t}=useTranslation();
  const detail = personalOrderSummary(order);
  const title = t("profileWallet.orderId")+" · "+order.id;
  const rows = [
    [t("dashboardNav.orderedOn"),formatEventDate(order.createdAt)],
    [t("dashboardNav.ticketValue"),detail.base === undefined ? undefined : formatRon(detail.base / 100)],
    [t("dashboardNav.feePaid"),detail.fee === undefined ? undefined : formatRon(detail.fee / 100)],
    [t(detail.totalLabel),formatRon(detail.total / 100)],
    [t(orderStatusKey(order.status)),order.refundedAmountBani > 0 ? order.status === "refunded" ? formatRon(order.refundedAmountBani / 100) : t("orders.refundedAmount", {amount:formatRon(order.refundedAmountBani / 100)}) : ""],
  ];
  return <ModalFrame open onClose={onClose} label={title} sheet testId="studio-order">
    <ModalHeader title={order.eventTitle} description={order.locationName} onClose={onClose}/>
    <div className="space-y-4 px-5 pb-6 text-sm">
      <p className="select-text wrap-anywhere text-muted-foreground">{title}</p>
      <dl className={panel}>{rows.map(([label,value]) => value === undefined ? null : <div key={label} className="flex flex-wrap justify-between gap-2 py-3">
        <dt>{label}</dt><dd className="font-semibold tabular-nums">{value}</dd>
      </div>)}</dl>
      {detail.documents.map(doc=>doc.href
        ? <a key={doc.label} href={doc.href} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2 font-semibold"><Receipt size={16}/>{t(doc.label)}</a>
        : <p key={doc.label} className="text-muted-foreground">{t(doc.label)} · {t(doc.status)}</p>)}
    </div>
  </ModalFrame>;
}
