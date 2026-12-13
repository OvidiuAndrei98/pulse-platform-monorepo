"use client";

import { OrderRefund } from "./OrderRefund";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, Clock3, CircleAlert, RefreshCw, ExternalLink, ReceiptText, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ApiClient } from "@packages/api-client/client";
import { desktopLedger, STUDIO_DOCUMENTS_PATH, type StudioDocument } from "@packages/app-core/studio/finance";
import {
  DocumentFeed, invoiceCollections, documentAmount, documentDate, documentFilters, documentNumber, documentStatus, type Collection,
} from "@packages/app-core/studio/documents";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { useDataProvider } from "@/core/DataProviderContext";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { FinanceFilters } from "./FinanceFilters";
import d from "@/features/studio/desktopLedger.module.css";
import s from "./documents.module.css";

type Props = { inline?: boolean; collection?: Collection; onRetryQueued?(): void; trigger?: (show: () => void) => React.ReactNode };

export function StudioDocuments(props: Props) {
  const { user } = useDataProvider();
  const { t } = useTranslation();
  const [owner, setOwner] = useState<string>();
  const [picked, pick] = useState<Collection>();
  const account = user?.properties;
  if (!account || (account.role !== "organizer" && account.role !== "admin")) return null;
  const identity = JSON.stringify([account.id, account.role, props.collection]);
  if (props.inline) return <DocumentList key={identity + picked} {...props} collection={picked} switchKind={pick} close={() => pick(undefined)} />;
  return <>
    {props.trigger ? props.trigger(() => setOwner(identity)) :
    <button className={s.launch} type="button" aria-haspopup="dialog" data-testid={"finance-documents-" + (props.collection ?? "all")}
      onClick={() => setOwner(identity)}><Search aria-hidden size={18} />
      {t("studioFlow.docs." + (props.collection ? "show" : "title"))}
    </button>}
    {owner === identity && <DocumentList key={identity} {...props} close={() => setOwner(undefined)} />}
  </>;
}

function DocumentList({ collection, close, onRetryQueued, switchKind }: Props & { close(): void; switchKind?(kind?: Collection): void }) {
  const { t, i18n } = useTranslation();
  const [feed] = useState(() => new DocumentFeed(collection, (body, signal) =>
    ApiClient.instance.post(STUDIO_DOCUMENTS_PATH, { body, signal })));
  const { query, values, page, busy, error, providers, recent } = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot);
  const [id, select] = useState<string>();
  const [nested, setNested] = useState<Collection>();
  const item = page?.items.find(doc => doc.id === id);
  const list = useRef<HTMLDivElement>(null);
  const criteria = !!query.trim() || Object.keys(values).length > 0;
  const reset = () => list.current?.scrollTo({ top: 0, behavior: "instant" });
  const search = (value: string) => { reset(); feed.search(value); };
  const groups = documentFilters(i18n.language, collection, providers, values);
  const title = t("studioFlow.docs." + (collection ?? "title"));
  const placeholder = t("studioFlow.docs." + (collection === "promotion" || collection === "commission" ? collection + "Search" : "search"));
  const description = criteria && page ? t("studioFlow.docs.matched", { count: page.total }) :
    t("studioFlow.docs." + (collection ? collection + "Hint" : "hint"));
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) feed.refresh(); });
    return () => { active = false; feed.stop(); };
  }, [feed]);
  useEffect(() => {
    if (busy || error || nested || page?.nextCursor || (page?.items.length ?? 0) > 25 ||
      !page?.items.some(doc => documentStatus(doc.status) === "pending")) return;
    return startVisiblePolling(async () => { if (!feed.getSnapshot().busy) feed.refresh(); }, 10000);
  }, [busy, error, feed, page, nested]);
  if (switchKind) {
    const labels = desktopLedger(i18n.language);
    const kind = (value?: Collection) => value ? labels[value] : labels.all;
    return <section data-testid="finance-documents">
      <div className={d.filterRow}>
        <div className={d.chips}>
          {[undefined, ...invoiceCollections].map(value =>
            <button key={value || "all"} type="button" aria-pressed={collection === value}
              data-testid={"studio-finance-" + (value || "all")} onClick={() => switchKind(value)}>
              {kind(value)}
            </button>)}
          <button type="button" className={d.refresh} aria-label={t("studioFlow.docs.refresh")} onClick={feed.refresh} disabled={busy}><RefreshCw size={15} /></button>
        </div>
        <div className={d.filters}>
          <FinanceFilters query={query} onSearch={search} placeholder={labels.search} groups={groups} values={values}
            onApply={next => { reset(); feed.apply(next); }} count={feed.count} onPreview={feed.previewCount}
            onCancelPreview={feed.cancelPreview} />
        </div>
      </div>
      {!criteria && recent.length > 0 && <div className={d.chips}>
        {recent.map(value => <button key={value} type="button" onClick={() => search(value)}>{value}</button>)}
        <button type="button" onClick={feed.clearRecent}>{t("studioFlow.filter.clear")}</button>
      </div>}
      {error && <button className={d.info} type="button" onClick={feed.refresh}>{t("studioFlow.docs.failed")} · {t("common.retry")}</button>}
      {page && page.items.length > 0 && <div className={d.table} data-type="docs">
        <div className={d.columns}>
          {[t("studioFlow.docs.invoice"), labels.type, labels.event, t("studioFlow.docs.order"), labels.date, labels.status].map(key => <span key={key}>{key}</span>)}
        </div>
        {page.items.map(doc => {
          const status = documentStatus(doc.status);
          const order = doc.orderId;
          return <button key={doc.id} type="button" data-testid={"finance-document-" + doc.id} className={d.row}
            aria-haspopup="dialog" onClick={() => { feed.remember(); select(doc.id); }}>
            <span className={d.event}><ReceiptText size={16} aria-hidden />
              <strong>{documentNumber(doc) || documentAmount(doc.amountBani, i18n.language)}</strong></span>
            <span>{kind(doc.collection)}{doc.kind === "credit_note" && <small>{t("studioFlow.docs.credit")}</small>}</span>
            <span>{doc.eventTitle || doc.periodStart || doc.campaignPlan || "—"}</span>
            <span title={order}>{order?.slice(0,8) || "—"}</span>
            <span>{documentDate(doc, i18n.language) || "—"}</span>
            <span data-state={status}>{t("studioFlow.docs." + status)}</span><ChevronRight size={14} aria-hidden />
          </button>;
        })}
      </div>}
      {busy && <p className={d.info} role="status">{t("common.loading")}</p>}
      {!busy && !error && page?.total === 0 && <p className={d.info} role="status">
        {t("studioFlow.docs." + (page.unfilteredTotal ? "noMatches" : collection === "commission" ? "emptyMonth" : "empty"))}
      </p>}
      {page?.nextCursor && <button className={s.launch} type="button" disabled={busy} onClick={feed.more}>{t("studioFlow.docs.more")}</button>}
      {item && <DocumentDetails inline key={item.id} item={item} close={() => select(undefined)}
        refresh={feed.refresh} onRetryQueued={onRetryQueued} />}
    </section>;
  }
  return <ModalFrame open onClose={close} label={title} placement="side" className={s.drawer} testId="finance-documents">
    <ModalHeader title={title} onClose={close} description={description} />
    <div className={s.controls}>
      <FinanceFilters query={query} onSearch={search} placeholder={placeholder} groups={groups} values={values}
        onApply={next => { reset(); feed.apply(next); }} count={feed.count} onPreview={feed.previewCount}
        onCancelPreview={feed.cancelPreview} />
    </div>
    <div ref={list} data-drawer-keyboard-scroll className={s.list}>
      {!criteria && recent.length > 0 && <>
        <div className={s.heading}><h3>{t("studioFlow.docs.searches")}</h3>
          <button type="button" onClick={feed.clearRecent}>{t("studioFlow.filter.clear")}</button>
        </div>
        {recent.map(value => <button type="button" className={s.recent} key={value} onClick={() => search(value)}>
          <Search size={18} aria-hidden />{value}
        </button>)}
      </>}
      <div className={s.heading}>
        <h3 aria-live="polite">{criteria && page ? description : t("studioFlow.docs." + (criteria ? "documents" : "recent"))}</h3>
        <button type="button" onClick={feed.refresh} disabled={busy}>{t(error ? "common.retry" : "studioFlow.docs.refresh")}</button>
      </div>
      {error && <p role="alert">{t("studioFlow.docs.failed")}</p>}
      {page?.items.map(doc => {
        const status = documentStatus(doc.status);
        const Icon = status === "issued" ? ReceiptText : status === "pending" ? Clock3 : CircleAlert;
        const number = documentNumber(doc);
        const order = doc.orderId && t("studioFlow.docs.order") + " " + doc.orderId;
        const detail = doc.kind === "credit_note" ? [t("studioFlow.docs.credit"), providerName(doc)] :
          [doc.eventTitle, number ? order : documentAmount(doc.amountBani, i18n.language), doc.periodStart || doc.campaignPlan];
        const date = documentDate(doc, i18n.language);
        return <button key={doc.id} data-testid={"finance-document-" + doc.id} type="button" className={s.row}
          onClick={() => { feed.remember(); select(doc.id); }}>
          <span><Icon size={20} aria-hidden /></span>
          <span>{number || order || t("studioFlow.docs." + doc.collection)}
            <small>{detail.filter(Boolean).join("  ·  ")}</small>
            {status !== "issued" && date && <small>{t("studioFlow.docs.requested")} · {date}</small>}
          </span>
          <small data-state={status}>{t("studioFlow.docs." + status)}</small>
          <ChevronRight size={17} aria-hidden />
        </button>;
      })}
      {busy && <p role="status">{t("common.loading")}</p>}
      {!busy && page?.total === 0 && <p role="status">
        {t("studioFlow.docs." + (page.unfilteredTotal ? "noMatches" : collection === "commission" ? "emptyMonth" : "empty"))}
      </p>}
      {page?.nextCursor && <button className={s.launch} type="button" disabled={busy} onClick={feed.more}>
        {t("studioFlow.docs.more")}
      </button>}
      {!collection && !criteria && <>
        <div className={s.heading}><h3>{t("studioFlow.docs.other")}</h3></div>
        {invoiceCollections.map(kind => <button className={s.recent} key={kind} type="button"
          onClick={() => setNested(kind)}>{t("studioFlow.docs." + kind)} <ChevronRight size={18} aria-hidden /></button>)}
      </>}
    </div>
    {item && <DocumentDetails key={item.id} item={item} close={() => select(undefined)}
      refresh={feed.refresh} onRetryQueued={onRetryQueued} />}
    {nested && <DocumentList collection={nested} close={() => setNested(undefined)} />}
  </ModalFrame>;
}

function providerName(item: StudioDocument) {
  return item.provider === "oblio" ? "Oblio" : "SmartBill";
}

function DocumentDetails({ item, close, refresh, onRetryQueued, inline }: Props & { item: StudioDocument; close(): void; refresh(): void }) {
  const { user } = useDataProvider();
  const { t, i18n } = useTranslation();
  const [retry, setRetry] = useState<"idle" | "busy" | "sent" | "failed">("idle");
  const locked = useRef(false);
  const resend = async () => {
    if (!user || locked.current || !item.invoiceId || !item.canRetry || item.collection !== "buyer") return;
    locked.current = true;
    setRetry("busy");
    try {
      await user.retryBillingInvoice(item.invoiceId);
      setRetry("sent");
      onRetryQueued?.();
    } catch { setRetry("failed"); }
    refresh();
  };
  const credit = item.kind === "credit_note";
  const title = [t("studioFlow.docs." + (credit ? "credit" : "invoice")), documentNumber(item)].join(" ");
  const description = [item.orderId && t("studioFlow.docs.order") + " " + item.orderId, item.eventTitle].filter(Boolean).join(" · ");
  const date = documentDate(item, i18n.language);
  return <ModalFrame open onClose={close} dismissible={!inline || retry !== "busy"} label={title} placement="side" className={s.drawer} testId="finance-document-detail">
    <ModalHeader title={title} onClose={close} disabled={inline && retry === "busy"} onBack={inline ? undefined : close} description={description} />
    <div className={s.list} data-drawer-keyboard-scroll>
      {item.collection==="buyer" && item.orderId && <OrderRefund key={item.orderId} id={item.orderId}/>}
      <div className={s.heading}><h3>{t("studioFlow.docs.documents")}</h3></div>
      {credit && item.originalDocumentUrl && <a className={s.recent} href={item.originalDocumentUrl} target="_blank" rel="noreferrer">
        <ExternalLink size={19} aria-hidden />{t("studioFlow.docs.original")} {item.originalSeries} {item.originalNumber}
      </a>}
      <p>{providerName(item)} · {t("studioFlow.docs." + documentStatus(item.status))} · {documentAmount(item.amountBani, i18n.language)}</p>
      {date && <p>{t(item.status === "issued" ? "studioFlow.docs.date" : "studioFlow.docs.requested")} · {date}</p>}
      {item.documentUrl ? <a className={s.recent} href={item.documentUrl} target="_blank" rel="noreferrer">
        <ExternalLink size={19} aria-hidden />{t("studioFlow.docs.open")}
      </a> : <p>{t("studioFlow.docs.unavailable")}</p>}
      {retry === "sent" && <p role="status">{t("invoicing.retryQueued")}</p>}
      {retry === "failed" && <p role="alert">{t("studioFlow.docs.retryFailed")}</p>}
      {item.collection === "buyer" && item.canRetry && item.invoiceId && (retry === "idle" || retry === "busy") &&
        <button className={s.launch} type="button" disabled={retry === "busy"} onClick={() => void resend()}>{t("invoicing.retry")}</button>}
    </div>
  </ModalFrame>;
}
