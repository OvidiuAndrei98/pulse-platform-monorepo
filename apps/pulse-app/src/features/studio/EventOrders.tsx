"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Download,
  BadgePercent,
  Mail,
  Pencil,
  ScanLine,
  Ticket,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { ApiClient } from "@packages/api-client/client";
import { refundCopy } from "@packages/app-core/studio/finance";
import {
  exportOrders,
  orderCopy,
  orderFields,
  orderFilters,
  orderRange,
  orderStock,
  type OrderEvent,
} from "@packages/app-core/studio/eventOrders";
import {
  PaymentFeed,
  STUDIO_PAYMENTS_PATH,
  type PaymentReader,
  type StudioPayment,
} from "@packages/app-core/studio/payments";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import { FinanceFilters } from "@/app/dashboard/finance/FinanceFilters";
import { OrderRefund } from "@/app/dashboard/finance/OrderRefund";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import b from "./brief.module.css";
import s from "./eventOrders.module.css";
import { useStudioDesktop } from "./useStudioDesktop";
import { PhoneAccountGroup, PhoneAccountRow } from "./AccountSections";
import settings from "@/components/profile/ProfileSettings.module.css";

import { teamInitials } from "@packages/app-core/studio/desktopEvent";
import { phoneCopy, type PhonePage } from "@packages/app-core/studio/phoneEvent";
import { ModalFrame } from "@/components/ui/ModalFrame";
type Props = {
  phone?(target:PhonePage):void;
  focusSearch?:boolean;
  types?:boolean;
  event: OrderEvent;
  stamp: string;
  data?: StudioOperations;
  refresh(): void;
  invites(): void;
  edit?: () => void;
  children: ReactNode;
};
type Copy = ReturnType<typeof orderCopy>;
const read: PaymentReader = (body, signal) => ApiClient.instance.post(STUDIO_PAYMENTS_PATH, { body, signal });

function OrderRow({
  item,
  language,
  c,
  open,
  toggle,
  changed,
  separate,
}: {
  separate?:boolean;
  item: StudioPayment;
  language: string;
  c: Copy;
  open: boolean;
  toggle(): void;
  changed(): void;
}) {
  const row = orderFields(item, language);
  const Scan = row.all ? CircleCheck : ScanLine;
  const detail = "order-" + item.orderId;
  const details=open && (
        <div className={s.detail} id={detail} data-testid="order-detail">
          <div className={s.receipt}>
            {!separate && <strong title={item.orderId}>
              {c.orderTitle} {row.id}
            </strong>}
            <small>
              {row.date}
              {item.stripeLivemode === false && " · " + c.test}
            </small>
            {row.lines.map((line, i) => (
              <div className={s.pair} key={i}>
                <span>{line.label}</span>
                <b>{line.price}</b>
              </div>
            ))}
            {row.discount && (
              <div className={s.pair}>
                <span>{c.discount}</span>
                <b>−{row.discount}</b>
              </div>
            )}
            <div className={s.pair}>
              <span>{c.value}</span>
              <b>{row.value}</b>
            </div>
            {row.refunded && (
              <div className={s.pair}>
                <span>{c.refundedAmount}</span>
                <b>{row.refunded}</b>
              </div>
            )}
          </div>
          <div className={s.tickets}>
            {row.tickets.map((ticket, i) => (
              <div className={s.ticket} key={i}>
                <Ticket aria-hidden />
                <span>
                  {c.ticket} {i + 1}
                  {row.lines.length > 1 && " · " + ticket.name}
                </span>
                <span className={ticket.checked && !row.cancelled ? s.green : undefined}>
                  {row.cancelled ? (
                    c.void
                  ) : ticket.checked ? (
                    <>
                      <CircleCheck aria-hidden />
                      {c.checked}
                    </>
                  ) : (
                    c.waiting
                  )}
                </span>
              </div>
            ))}
          </div>
          {row.action && (
            <div className={s.option}>
              <OrderRefund id={item.orderId} action={row.action} prepareLabel={c.start} onSubmitted={changed} />
            </div>
          )}
        </div>
  );
  return (
    <article className={s.item + (open ? " " + s.isOpen : "")}>
      <button
        className={s.row}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={open ? detail : undefined}
        data-testid="order-row"
      >
        <span className={s.person}>
          <span className={s.avatar} aria-hidden>
            {separate ? teamInitials(row.name) : row.initials}
          </span>
          <span>
            <b>{row.name}</b>
            <small>{row.id}</small>
          </span>
        </span>
        <span className={s.kind}>{row.kind}</span>
        <b className={s.price}>{row.value}</b>
        <span className={s.scan + (row.all ? " " + s.all : "")} aria-label={c.valid + " " + row.checked}>
          {row.checked !== "—" && <Scan aria-hidden />}
          {row.checked}
        </span>
        <span className={s.pay}>
          <span className={s.tag} data-ok={row.paid}>
            {row.status}
          </span>
        </span>
        <span className={s.more}>
          {separate?<ChevronRight size={17}/>:<ChevronDown size={17} aria-hidden />}
        </span>
      </button>
      {open && (separate ? <ModalFrame open onClose={toggle} label={c.orderTitle+" "+row.id} placement="side" className={s.orderPage}>
        <header className={b.row}><button type="button" onClick={toggle} aria-label={c.ro?"Înapoi":"Back"}><ChevronLeft/></button>
          <strong>{c.orderTitle} {row.id}</strong></header>
        <div className={settings.surface}><div className={s.pair}><strong>{row.name}</strong>{row.status} · {row.checked}</div>{details}</div>
      </ModalFrame> : details)}
    </article>
  );
}

function TicketStock({
  event,
  data,
  invites,
  edit,
  language,
  c,
  orders,
  attendees,
}: Pick<Props, "event" | "data" | "invites" | "edit"> & {
  language: string;
  c: Copy;
  orders(id: string): void;
  attendees(): void;
}) {
  const stock = orderStock(event, data, language);
  const phone = !useStudioDesktop();
  const panel = phone ? settings.surface : s.widePanel;
  return (
    <div className={s.stock} data-testid="order-stock">
      <div className={s.summary + " " + panel}>
        {stock.summary.map((m) => (
          <div key={m.label}>
            <small>{m.label}</small>
            <strong>
              {m.value} <span>{m.suffix}</span>
            </strong>
          </div>
        ))}
      </div>
      {!stock.types.length && <div className={s.empty + " " + panel}>{c.noTypes}</div>}
      <div className={s.options}>
        {stock.types.map((type) => (
          <article className={s.sale + " " + panel} key={type.id}>
            <div className={s.line}>
              <span className={phone ? settings.tile + " " + s.phoneTile : s.tile}>
                <Ticket size={phone ? 18 : 19} color={phone ? "var(--primary)" : undefined} />
              </span>
              <div>
                <h2>{type.name}</h2>
                <small>
                  {type.price} / {c.unit}
                </small>
              </div>
              <span className={s.tag} data-ok={!!type.left}>
                {type.stock}
              </span>
            </div>
            <div className={s.volume}>
              <div className={s.pair}>
                <span>
                  <strong>{type.sold ?? "—"}</strong> / {type.capacity} {c.sold}
                </span>
                <b>{type.percent}%</b>
              </div>
              <div className={b.meter}>
                <span style={{ width: type.percent + "%" }} />
              </div>
            </div>
            <div className={s.line + " " + s.links}>
              <small>{type.checked}</small>
              {type.sold !== 0 && (
                <button className={b.text} onClick={() => orders(type.id)} data-testid="orders-by-type">
                  {c.see}
                  <ArrowRight />
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {phone ? <PhoneAccountGroup>
        <PhoneAccountRow testId="orders-invites" icon={Mail} title={c.invites}
          detail={stock.invitations} onClick={invites} />
      </PhoneAccountGroup> : (
        <button className={s.invites + " " + s.line} onClick={invites} data-testid="orders-invites">
          <span className={s.tile}>
            <Mail size={18} />
          </span>
          <span>
            <b>{c.invites}</b>
            <small>{stock.invitations}</small>
          </span>
          <ChevronRight size={17} />
        </button>
      )}
      <div className={s.links + " " + s.tools}>
        <button className={b.text} onClick={attendees} data-testid="orders-people">
          <Users />
          {c.people}
        </button>
        {edit && (
          <button className={b.text} onClick={edit}>
            <Pencil />
            {c.edit}
          </button>
        )}
      </div>
    </div>
  );
}

export function EventOrders({ phone:visit, focusSearch, types, event, stamp, data, edit, invites, refresh, children }: Props) {
  const panel = useStudioDesktop() ? s.widePanel : settings.surface;
  const {
    i18n: { language },
  } = useTranslation();
  const c = orderCopy(language);
  const [feed] = useState(() => new PaymentFeed(read, event.id, true));
  const { page, index, total, orderTotal, values, query, busy, error } = useSyncExternalStore(
    feed.subscribe,
    feed.getSnapshot,
    feed.getSnapshot,
  );
  const [tab, select] = useState<"orders" | "types" | "people">(types?"types":"orders");
  const words=phoneCopy(c.ro);
  const [searching, setSearching] = useState(false);
  const canFocus = !!focusSearch && (orderTotal != null ? orderTotal > 0 : (data?.totalTicketsSold ?? 0) > 0);
  const showOrders = !!orderTotal || !!visit && orderTotal == null;
  const stock=orderStock(event,data,language);
  const [sold,,revenue]=stock.summary;
  const focus=useRef((node:HTMLDivElement|null)=>{node?.querySelector("input")?.focus();}).current;
  const [expanded, expand] = useState<string>();
  const visible = useRef(false);
  const exporting = useRef<AbortController | null>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const phone = window.matchMedia("(max-width: 759px)");
    const measure = () => setCompact(phone.matches);
    measure();
    phone.addEventListener("change", measure);
    return () => phone.removeEventListener("change", measure);
  }, []);
  const [pending, setPending] = useState(false);
  const filtered = !!query.trim() || !!Object.keys(values).length;
  useEffect(() => {
    visible.current = true;
    feed.refresh();
    return () => {
      visible.current = false;
      feed.stop();
      exporting.current?.abort();
    };
  }, [feed]);
  const download = async () => {
    if (exporting.current) return;
    const controller = new AbortController();
    exporting.current = controller;
    setPending(true);
    try {
      const csv = await exportOrders(read, feed.currentQuery(), language, controller.signal);
      if (controller.signal.aborted) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      link.download = "spottr-orders-" + event.id.slice(0, 8) + ".csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      if (!controller.signal.aborted) toast.error(c.exportFailed);
    } finally {
      exporting.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  };
  function onRefundSubmitted() {
    if (!visible.current) return;
    toast.success(refundCopy(c.ro).sent);
    change("orders");
    feed.apply(feed.getSnapshot().values);
    refresh();
  }
  function change(next: typeof tab) {
    select(next);
    expand(undefined);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  return (
    <div className={s.view + " " + b.stack} data-testid="event-orders">
      {visit && !types && !searching && <>
        <div className={settings.surface+" "+s.revenue}><span>{c.ro?"Venit din bilete":"Ticket revenue"}</span>
          <div><strong>{revenue?.value}</strong> {revenue?.suffix}</div>
          <small>{words.fees}</small>
          <div className={b.heading}><span>{sold?.value} {sold?.suffix} {c.sold}</span><span>{orderTotal??"—"} {c.orders.toLowerCase()}</span></div>
        </div>
        <div className={s.actions}>
          <button className={settings.surface} onClick={()=>visit("types")} data-testid="order-tab-types"><Ticket/>{c.types}</button>
          <button className={settings.surface} onClick={invites} data-testid="orders-invites"><Mail/>{words.guests}</button>
          <button className={settings.surface} onClick={()=>visit("codes")} data-testid="orders-codes"><BadgePercent/>{words.codes}</button>
        </div>
      </>}
      <div className={b.heading}>
        {visit ? tab==="orders" && <h2>{c.orders}</h2> : <div>
          <h1>{c.title}</h1>
          <span className={b.sub}>
            {event.title} · {stamp}
          </span>
        </div>}
        {tab === "orders" && showOrders && (
          <button
            className={b.pill + " " + s.export}
            aria-label={c.download}
            title={c.download}
            disabled={busy || pending || !page?.items.length}
            onClick={download}
            data-testid="order-export"
          >
            <Download />
            <span>{pending ? "…" : c.export}</span>
          </button>
        )}
      </div>
      {!visit && <div className={b.tabs + " " + s.tabs}>
        {(["orders", "types"] as const).map((key) => {
          const count = key === "orders" ? orderTotal : (event.ticketTypes?.length ?? 0);
          return (
            <button
              key={key}
              aria-pressed={tab === key || (tab === "people" && key === "types")}
              onClick={() => change(key)}
              data-testid={"order-tab-" + key}
            >
              {c[key]}
              {count != null && <span className={b.guestCount}>{count}</span>}
            </button>
          );
        })}
      </div>}
      {visit && types && tab==="orders" && <button className={b.text} onClick={()=>change("types")}><ChevronLeft/>{c.types}</button>}
      {tab === "people" ? (
        <>
          <button className={b.text} onClick={() => change("types")}>
            <ChevronLeft />
            {c.types}
          </button>
          {children}
        </>
      ) : tab === "types" ? (
        <TicketStock
          {...{ event, data, edit, invites, c, language }}
          attendees={() => change("people")}
          orders={(ticketTypeId) => {
            feed.filterOrders(ticketTypeId);
            change("orders");
          }}
        />
      ) : (
        <>
          {(showOrders || filtered) && (
            <div className={s.search} ref={canFocus ? focus : undefined}
              onFocus={e=>{if(visit && e.target.tagName==="INPUT") setSearching(true);}}
              onBlur={()=>setSearching(false)}>
              <FinanceFilters
                query={query}
                values={values}
                groups={orderFilters(language, event)}
                count={feed.count}
                onPreview={feed.previewCount}
                onCancelPreview={feed.cancelPreview}
                onSearch={feed.search}
                onApply={feed.apply}
                testPrefix="order"
                filterLabel={c.filters}
                resultLabel={c.showOrders}
                placeholder={compact && !visit ? c.compact : c.search}
              />
            </div>
          )}
          {error ? (
            <RequestError message={c.failed} onRetry={feed.refresh} />
          ) : !page ? (
            <RequestProgress />
          ) : !page.items.length ? (
            <div className={s.empty + " " + panel}>
              <Ticket />
              <h2>{filtered ? c.noMatch : c.empty}</h2>
              <button className={b.text} onClick={filtered ? feed.clear : () => change("types")}>
                {filtered ? c.clear : c.seeTypes}
                <ArrowRight />
              </button>
            </div>
          ) : (
            <div>
              <div className={s.table + " " + panel} aria-busy={busy}>
                <div className={s.row + " " + s.columns} aria-hidden>
                  {[c.buyer, c.tickets, c.value, c.valid, c.pay].map((label) => (
                    <span key={label}>{label}</span>
                  ))}
                </div>
                {page.items.map((item) => (
                  <OrderRow
                    key={item.orderId}
                    {...{ item, c, language }}
                    separate={!!visit}
                    open={expanded === item.orderId}
                    toggle={() => expand(expanded === item.orderId ? undefined : item.orderId)}
                    changed={onRefundSubmitted}
                  />
                ))}
              </div>
              <footer className={s.pager}>
                <span>{orderRange(index, feed.pageSize, total ?? page.items.length, language)}</span>
                {!!(index || page.nextCursor) && (
                  <div>
                    <button
                      aria-label={c.previous}
                      disabled={busy || !index}
                      onClick={() => {
                        change("orders");
                        feed.previous();
                      }}
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      aria-label={c.next}
                      data-testid="order-next"
                      disabled={busy || !page.nextCursor}
                      onClick={() => {
                        change("orders");
                        feed.next();
                      }}
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                )}
              </footer>
            </div>
          )}
        </>
      )}
    </div>
  );
}
