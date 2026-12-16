"use client";

import { PhoneAccountGroup, PhoneAccountRow } from "@/features/studio/AccountSections";
import { studioInvoicesLink } from "@/features/studio/studioAccountLink";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Files, Megaphone, Ticket, ChevronRight, Clock3, CircleAlert, RefreshCw, ExternalLink, ReceiptText, Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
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
import b from "@/features/studio/brief.module.css";
import d from "@/features/studio/desktopLedger.module.css";
import p from "./payments.module.css";
import s from "./documents.module.css";

export function collectionIcon(kind: Collection) {
  return kind === "buyer" ? Ticket : kind === "commission" ? Files : Megaphone;
}

type Props = { preview?: boolean; collection?: Collection; switchKind?(kind?: Collection): void };

export function StudioDocuments(props: Props) {
  const { user } = useDataProvider();
  const account = user?.properties;
  if (!account || (account.role !== "organizer" && account.role !== "admin")) return null;
  return <DocumentList key={JSON.stringify([account.id, account.role, props.collection])} {...props} />;
}

function DocumentList({ collection, switchKind, preview }: Props) {
  const { t, i18n } = useTranslation();
  const [feed] = useState(() => new DocumentFeed(collection, (body, signal) =>
    ApiClient.instance.post(STUDIO_DOCUMENTS_PATH, { body, signal })));
  const { query, values, page, busy, error, providers, recent } = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot);
  const [id, select] = useState<string>();
  const params = useSearchParams();
  const documentId = !preview && !switchKind ? params.get("documentId") : null;
  const item = page?.items.find(doc => doc.id === (documentId ?? id));
  const criteria = !!query.trim() || Object.keys(values).length > 0;
  const reset = () => window.scrollTo({ top: 0, behavior: "instant" });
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
    if (busy || error || page?.nextCursor || (page?.items.length ?? 0) > 25 ||
      !page?.items.some(doc => documentStatus(doc.status) === "pending")) return;
    return startVisiblePolling(async () => { if (!feed.getSnapshot().busy) feed.refresh(); }, 10000);
  }, [busy, error, feed, page]);
  if (preview) return <>
    {page?.items.slice(0, 5).map(doc =>
      <PhoneAccountRow key={doc.id} testId={"studio-preview-" + doc.id} icon={ReceiptText}
        title={t("studioFlow.docs." + (doc.kind === "credit_note" ? "credit" : "invoice")) + " " + documentNumber(doc)}
        detail={doc.eventTitle || providerName(doc)} value={documentAmount(doc.amountBani, i18n.language)}
        dialog onClick={() => select(doc.id)} />)}
    {error && <button className={b.text + " " + s.notice} onClick={feed.refresh}>{t("studioFlow.docs.failed")} · {t("studioFlow.retry")}</button>}
    {busy && !page && <p className={s.notice} role="status">{t("common.loading")}</p>}
    {!error && page?.total === 0 && <p className={s.notice}>{t("studioFlow.docs.empty")}</p>}
    {item && <DocumentDetails key={item.id} item={item} close={() => select(undefined)} refresh={feed.refresh} />}
  </>;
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
      {item && <DocumentDetails key={item.id} item={item} close={() => select(undefined)}
        refresh={feed.refresh} />}
    </section>;
  }
  if (documentId) {
    if (!item) return <p role="status">{busy ? t("common.loading") : t("studioFlow.docs.failed")}</p>;
    return <DocumentDetails key={item.id} item={item} refresh={feed.refresh} />;
  }
  function openDocument(documentId: string) {
    feed.remember();
    const url = new URL(location.href);
    url.searchParams.set("documentId", documentId);
    window.history.pushState({ studioDocument: documentId }, "", url);
    reset();
  }
  return <section className={s.mobile} data-testid="finance-documents">
    <h1>{title}</h1>
    {!criteria && <p>{description}</p>}
    <div className={s.controls}>
      <FinanceFilters query={query} onSearch={search} placeholder={placeholder} groups={groups} values={values}
        onApply={next => { reset(); feed.apply(next); }} count={feed.count} onPreview={feed.previewCount}
        onCancelPreview={feed.cancelPreview} />
    </div>
    <div className={s.list}>
      {!criteria && recent.length > 0 && <PhoneAccountGroup title={t("studioFlow.docs.searches")} action={
        <button type="button" onClick={feed.clearRecent}>{t("studioFlow.filter.clear")}</button>}>
        {recent.map((value, i) => <PhoneAccountRow key={value} testId={"studio-search-recent-" + i}
          icon={Search} title={value} onClick={() => search(value)} />)}
      </PhoneAccountGroup>}
      {error && <p role="alert">{t("studioFlow.docs.failed")}</p>}
      <PhoneAccountGroup live title={criteria && page ? description : t("studioFlow.docs." + (criteria ? "documents" : "recent"))}
        action={<button type="button" onClick={feed.refresh} disabled={busy}>{t(error ? "common.retry" : "studioFlow.docs.refresh")}</button>}>
        {page?.items.map(doc => {
          const status = documentStatus(doc.status);
          const Icon = status === "issued" ? ReceiptText : status === "pending" ? Clock3 : CircleAlert;
          const number = documentNumber(doc);
          const order = doc.orderId && t("studioFlow.docs.order") + " " + doc.orderId.slice(0, 8);
          const detail = doc.kind === "credit_note" ? [t("studioFlow.docs.credit"), providerName(doc)] :
            [doc.eventTitle, number ? order : documentAmount(doc.amountBani, i18n.language), doc.periodStart || doc.campaignPlan];
          const date = documentDate(doc, i18n.language);
          const requested = status !== "issued" && date ? t("studioFlow.docs.requested") + " · " + date : "";
          return <PhoneAccountRow key={doc.id} testId={"finance-document-" + doc.id} icon={Icon}
            title={number || order || t("studioFlow.docs." + doc.collection)}
            detail={[...detail, requested].filter(Boolean).join(" · ")}
            value={t("studioFlow.docs." + status)} valueColor={status === "issued" ? "#42ecc4" : status === "review" ? "#ff4774" : "#ffbb70"}
            onClick={() => openDocument(doc.id)} />;
        })}
      </PhoneAccountGroup>
      {busy && <p role="status">{t("common.loading")}</p>}
      {!busy && !error && page?.total === 0 && <p role="status">
        {t("studioFlow.docs." + (page.unfilteredTotal ? "noMatches" : collection === "commission" ? "emptyMonth" : "empty"))}
      </p>}
      {page?.nextCursor && <button className={s.launch} type="button" disabled={busy} onClick={feed.more}>
        {t("studioFlow.docs.more")}
      </button>}
      {!collection && !criteria && <PhoneAccountGroup title={t("studioFlow.docs.other")}>
        {invoiceCollections.map(kind => <PhoneAccountRow key={kind} testId={"studio-documents-" + kind}
          icon={collectionIcon(kind)} title={t("studioFlow.docs." + kind)} href={studioInvoicesLink(kind)} />)}
      </PhoneAccountGroup>}
    </div>
  </section>;
}

function providerName(item: StudioDocument) {
  return item.provider === "oblio" ? "Oblio" : "SmartBill";
}

function DocumentDetails({ item, close, refresh }: { item: StudioDocument; close?(): void; refresh(): void }) {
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
    } catch { setRetry("failed"); }
    refresh();
  };
  const credit = item.kind === "credit_note";
  const title = [t("studioFlow.docs." + (credit ? "credit" : "invoice")), documentNumber(item)].join(" ");
  const date = documentDate(item, i18n.language);
  const state = documentStatus(item.status);
  const original = [item.originalSeries, item.originalNumber].filter(Boolean).join(" ");
  const body = <div className={p.detail} data-drawer-keyboard-scroll={close ? "" : undefined}>
      <div className={p.hero}>
        <span className={p.state} data-state={state}>{t("studioFlow.docs." + state)}</span>
        <h3>{documentAmount(item.amountBani, i18n.language)}</h3>
        {item.eventTitle && <p>{item.eventTitle}</p>}
      </div>
      <dl className={p.facts}>
        <div><dt>{t("studioFlow.docs.provider")}</dt><dd>{providerName(item)}</dd></div>
        {date && <div><dt>{t(state === "issued" ? "studioFlow.docs.date" : "studioFlow.docs.requested")}</dt><dd>{date}</dd></div>}
        {item.orderId && <div className={p.identifier}><dt>{t("studioFlow.docs.reference")}</dt><dd>{item.orderId}</dd></div>}
        {credit && original && !item.originalDocumentUrl && <div><dt>{t("studioFlow.docs.original")}</dt><dd>{original}</dd></div>}
      </dl>
      {item.documentUrl && <a className={s.recent} href={item.documentUrl} target="_blank" rel="noreferrer">
        <ExternalLink size={19} aria-hidden />{t("studioFlow.docs.open")}
      </a>}
      {credit && item.originalDocumentUrl && <a className={s.recent} href={item.originalDocumentUrl} target="_blank" rel="noreferrer">
        <ExternalLink size={19} aria-hidden />{t("studioFlow.docs.original")} {original}
      </a>}
      {retry === "sent" && <p role="status">{t("invoicing.retryQueued")}</p>}
      {retry === "failed" && <p role="alert">{t("studioFlow.docs.retryFailed")}</p>}
      {item.collection === "buyer" && item.canRetry && item.invoiceId && (retry === "idle" || retry === "busy") &&
        <button className={s.launch} type="button" disabled={retry === "busy"} onClick={() => void resend()}>{t("invoicing.retry")}</button>}
    </div>;
  if (!close) return <section className={s.mobile + " " + s.drawer} data-testid="finance-document-detail">
    <h1>{title}</h1>
    {body}
  </section>;
  return <ModalFrame open onClose={close} dismissible={retry !== "busy"} label={title} placement="side"
    className={s.drawer} testId="finance-document-detail">
    <ModalHeader title={title} onClose={close} disabled={retry === "busy"} />
    {body}
  </ModalFrame>;
}
