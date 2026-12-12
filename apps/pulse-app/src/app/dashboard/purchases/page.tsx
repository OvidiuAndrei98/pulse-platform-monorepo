"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { ActionButton } from "@/components/ui/ActionButton";
import { Receipt, Ticket } from "lucide-react";
import {
  ApiClient,
  type ReadableSchema,
} from "@packages/api-client/client";
import { useDataProvider } from "@/core/DataProviderContext";
import { TicketPreview } from "@/components/tickets/TicketPreview";
import { formatEventDate } from "@/features/events/dateFormat";
import { formatRon } from "@packages/app-core/events/serviceFee";
import { personalOrderSummary, isVisibleTransaction, orderTotalBani, orderStatusKey } from "@packages/app-core/checkout/orderHistory";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/loading";
import { RequestError } from "@/components/ui/RequestFeedback";
import { useClientQuery } from "@/lib/useClientQuery";
import { StudioPurchases } from "./StudioPurchases";

type UserTicket = ReadableSchema<"UserTicketResponse">;
type UserOrder = ReadableSchema<"UserOrderResponse">;
type PurchaseTab = "tickets" | "orders";

export default function DashboardPurchasesPage() {
  const { user } = useDataProvider();
  return <Suspense fallback={<Skeleton className="h-24" />}>
    <PurchaseAccount key={JSON.stringify([user?.properties.id, user?.properties.role])} />
  </Suspense>;
}

function PurchaseAccount() {
  const { t } = useTranslation();
  const { user } = useDataProvider();
  const studio = useSearchParams().get("from") === "studio-account";
  const [tab, setTab] = useState<PurchaseTab>("tickets");
  const [ticketId, setTicketId] = useState<string>();
  const [orderId, setOrderId] = useState<string>();
  const ticketsQuery = useClientQuery<UserTicket[]>(
    user && (studio || tab === "tickets") ? `purchases:tickets:${user.properties.id}` : null,
    async () => (await ApiClient.instance.get("/users/me/tickets")) ?? [],
    [], 10_000,
  );
  const ordersQuery = useClientQuery<UserOrder[]>(
    user && (studio || tab === "orders") ? `purchases:orders:${user.properties.id}` : null,
    async () => ((await ApiClient.instance.get("/users/me/orders")) ?? []).filter(isVisibleTransaction),
    [], 10_000,
  );
  const { pending: loading, error, retry } = tab === "tickets" ? ticketsQuery : ordersQuery;
  const tickets = ticketsQuery.data;
  const orders = ordersQuery.data;
  const openTicket = tickets.find(item => item.id === ticketId);
  if (studio) {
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
  return (
    <main className="text-foreground pb-[max(32px,var(--native-safe-bottom))]">
      <div className="mx-auto max-w-[1120px] px-5 pt-2 sm:px-8 lg:pt-8">
        <header>
          <h1 className="hidden text-3xl font-bold lg:block">
            {t("purchases.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("dashboardNav.personalOrders")}
          </p>
        </header>

        <div className="mt-4 flex flex-wrap gap-1">
          {(["tickets","orders"] as const).map(id => <ActionButton key={id} aria-pressed={tab === id}
            tone={tab === id ? "secondary" : "ghost"} onClick={() => setTab(id)}>{t("purchases." + id)}</ActionButton>)}
        </div>

        {loading ? (
          <div className="mt-6 space-y-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div
                key={index}
                className="space-y-3 rounded-lg border border-white/10 bg-white/[0.03] p-4"
              >
                <Skeleton className="h-4 w-2/5 rounded-full" />
                <Skeleton className="h-3 w-4/5 rounded-full" />
                <Skeleton className="h-3 w-1/3 rounded-full" />
              </div>
            ))}
          </div>
        ) : error ? <RequestError onRetry={retry} className="mt-6" /> : tab === "tickets" ? (
          <TicketsList tickets={tickets} onOpen={ticket=>setTicketId(ticket.id)} />
        ) : (
          <OrdersList orders={orders} />
        )}
      </div>
        {openTicket && (
          <TicketPreview
            ticket={openTicket}
            onClose={() => setTicketId(undefined)}
          />
        )}
    </main>
  );
}

const panel = "mt-4 divide-y divide-white/10 rounded-[20px] border border-white/10 bg-[var(--ui-surface)] px-4";
const row = "flex min-h-[70px] w-full items-center gap-3 py-3 text-left text-sm hover:opacity-80";

function TicketsList({
  tickets,
  onOpen,
}: {
  tickets: UserTicket[];
  onOpen: (ticket: UserTicket) => void;
}) {
  const { t } = useTranslation();
  if (tickets.length === 0) {
    return (
      <EmptyState
        icon={Ticket}
        title={t("purchases.noTickets")}
        description={t("purchases.noTicketsHint")}
      />
    );
  }
  return (
    <div className={panel}>
      {tickets.map((ticket) => {
        const expired = new Date(ticket.endTime).getTime() < Date.now();
        const status = ticket.isValidated
          ? t("purchases.used")
          : expired
            ? t("purchases.expired")
            : t("purchases.active");
        return (
          <button
            key={ticket.id}
            type="button"
            onClick={() => onOpen(ticket)}
            data-testid={"purchase-ticket-" + ticket.id} className={row}>
            <span className="min-w-0 flex-1">
              <strong className="block wrap-anywhere">{ticket.eventTitle}</strong>
              <span className="mt-1 block text-[13px] text-muted-foreground">{[formatEventDate(ticket.startTime), ticket.locationName, ticket.ticketTypeName].filter(Boolean).join(" · ")}</span>
            </span>
            <strong>{status}</strong>
          </button>
        );
      })}
    </div>
  );
}

function OrdersList({orders}: {orders:UserOrder[]}) {
  const {t} = useTranslation();
  const [selectedId, select] = useState<string>();
  const selected = orders.find(item=>item.id === selectedId);
  if (!orders.length) return <EmptyState icon={Receipt} title={t("purchases.noOrders")} description={t("purchases.noOrdersHint")} />;
  return <div className={panel}>
    {orders.map(order => <button key={order.id} type="button" className={row} data-testid={"order-" + order.id} onClick={()=>select(order.id)}>
      <span className="min-w-0 flex-1">
        <strong className="block wrap-anywhere">{order.eventTitle} · {order.id}</strong>
        <span className="mt-1 block text-[13px] text-muted-foreground">{formatEventDate(order.createdAt)} · {t(orderStatusKey(order.status))}</span>
      </span>
      <strong className="tabular-nums">{formatRon(orderTotalBani(order)/100)}</strong>
    </button>)}
    {selected && <OrderDetails order={selected} onClose={()=>select(undefined)} />}
  </div>;
}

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

function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Ticket;
  title: string;
  description: string;
}) {
  return (
    <div className="mt-6 border border-dashed border-white/15 px-5 py-12 text-center">
      <Icon className="mx-auto h-6 w-6 text-primary" />
      <p className="mt-3 text-sm font-semibold">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
    </div>
  );
}
