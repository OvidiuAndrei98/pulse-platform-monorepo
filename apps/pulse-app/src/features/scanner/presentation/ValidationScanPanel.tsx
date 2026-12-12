"use client";
import { type RefObject, useState } from "react";
import { ChevronRight, Clock, Download, Loader2, Pencil, RefreshCw, ScanBarcode, User, Users, QrCode } from "lucide-react";
import { offlineEntrySummary, scannerLabels } from "@packages/app-core/tickets/scanner";
import { QrCameraScanner } from "@/components/tickets/QrCameraScanner";
import { ActionButton } from "@/components/ui/ActionButton";
import { ScannerManualDialog } from "./ScannerManualDialog";
import { ScannerResultFeedback } from "./ScannerResultFeedback";
import type { TicketValidationWorkspaceModel } from "../useTicketValidation";

export function ValidationScanPanel({model, launch}: {model: TicketValidationWorkspaceModel; launch: RefObject<HTMLButtonElement | null>}) {
  const { admissionsClosed, isOnline, offlineConflicts, offlinePendingCount, offlineSnapshot, prepareOffline,
    preparingOffline, removeOfflineData, result, selectedEvent, selectedEventId, setScanHistoryOpen,
    submitValidationHash, syncOfflineScans, syncingOffline, t, validating, totals } = model;
  const [manual, setManual] = useState(false);
  const labels = scannerLabels(model.i18n.language.startsWith("ro"));
  if (!selectedEvent) return null;
  const prepared = !!offlineSnapshot && Date.parse(offlineSnapshot.expiresAt)>Date.now();
  const progress = isOnline && totals && totals.totalTickets ? 100*totals.totalScanned/totals.totalTickets : 0;
  const row = "flex w-full min-h-14 items-center gap-3.5 text-left text-base font-semibold";
  const chevron = <ChevronRight className="size-4 text-muted-foreground"/>;
  const openHistory = () => setScanHistoryOpen(true);
  return <section className={result ? "mx-auto max-w-2xl" : "grid items-start gap-4 lg:grid-cols-[1.15fr_1fr] lg:gap-10"}>
    <div className="min-w-0 space-y-4">
    {result ? <div className="flex min-h-[calc(100dvh-195px-var(--native-safe-top,0px)-var(--native-safe-bottom,0px))] flex-col gap-6 lg:min-h-0">
      <ScannerResultFeedback result={result} totals={isOnline ? totals : undefined}/>
      <div className="mt-auto flex flex-wrap gap-2 border-t border-white/10 pt-4">
        <ActionButton data-testid="scanner-open-history" tone="secondary" onClick={openHistory}>{labels.viewHistory}</ActionButton>
        <ActionButton data-testid="scanner-next" disabled={admissionsClosed || validating} onClick={() => {
          model.clearResult(); setManual(false); launch.current?.click();
        }}>{labels.next}</ActionButton>
      </div>
    </div> : isOnline ? <div className="space-y-2 py-2 text-center">
        <p className="text-2xl font-medium text-muted-foreground tabular-nums"><strong className="text-[40px] font-bold text-foreground">{totals?.totalScanned ?? "–"}</strong> / {totals?.totalTickets ?? "–"}</p>
        <p className="text-sm text-muted-foreground">{labels.count}</p>
        <div className="h-[5px] overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-primary" style={{width:progress+"%"}}/></div>
    </div> : <div className="space-y-3">
      <p className="text-sm text-muted-foreground" role="status">{offlinePendingCount ? labels.provisional : prepared ? labels.onlineOnly : t("validation.offlineUnprepared")}</p>
      <dl className="divide-y divide-white/10 rounded-[18px] bg-[#131315] px-3.5 text-sm">
        {offlineEntrySummary(labels,totals,offlinePendingCount,prepared).map(([key,value]) =>
          <div className="flex min-h-11 items-center justify-between gap-3 py-3" key={key}>
            <dt className="text-muted-foreground">{key}</dt><dd className="font-semibold tabular-nums">{value}</dd>
          </div>)}
      </dl>
      <ActionButton tone="secondary" className="w-full" disabled={model.checkingConnection} onClick={model.reconnect}>{labels.reconnect}</ActionButton>
    </div>}
    <div hidden={!!result}>
      <QrCameraScanner buttonRef={launch} launchIcon={<ScanBarcode size={34} />} launchLabel={labels.scan}
        disabled={!selectedEventId || validating || admissionsClosed}
        totals={isOnline ? totals : undefined} onManual={() => setManual(true)}
        onHistory={openHistory} onValidateCode={value => submitValidationHash(value, true)}
        onScan={submitValidationHash} fullScreen eventTitle={selectedEvent.title} isOnline={isOnline}
        className="!h-32 lg:!h-[174px] w-full flex-col !rounded-[22px] !border-0 !bg-[var(--ui-action)] !text-lg text-white"/>
    </div>
    {!result && <>
      <ActionButton data-testid="scanner-manual-toggle" tone="secondary" className="w-full" aria-expanded={manual} onClick={() => setManual(!manual)}>
        <Pencil size={16}/> {t("validation.enterCodeManually")}
      </ActionButton>
      <ScannerManualDialog model={model} open={manual} onClose={() => setManual(false)} />
    </>}
    {admissionsClosed && <p className="text-sm text-muted-foreground">{model.i18n.language.startsWith("ro") ? "Intrările s-au încheiat." : "Admissions have closed."}</p>}
    </div>
    {!result && <div className="divide-y divide-white/10 rounded-[22px] bg-[#1c1c1e] px-4">
      <button type="button" data-testid="scanner-open-history" onClick={openHistory} className={row} aria-label={t("validation.openScanHistory")}>
        <Users size={19} className="text-primary"/><span className="flex-1">{labels.entries}</span>
        <span className="text-sm font-normal text-muted-foreground">{isOnline && totals?.totalScanned}</span>{chevron}
      </button>
      {selectedEvent.canManage && <>
        <button type="button" className={row} onClick={() => model.setActiveTab("team")}><User size={19}/><span className="flex-1">{labels.team}</span>{chevron}</button>
        <button type="button" className={row} onClick={() => model.setActiveTab("links")}><QrCode size={19}/><span className="flex-1">{labels.quick}</span>{chevron}</button>
      </>}
      <details className="group" open={offlinePendingCount>0 || offlineConflicts.length>0 || undefined}>
        <summary className={row + " cursor-pointer list-none"}>
          <Clock size={19}/><span className="flex-1">{labels.offline}</span>
          {prepared && <span className="text-sm font-normal text-[#78d8ba]">{labels.ready}</span>}
          <ChevronRight className="size-4 text-muted-foreground group-open:rotate-90"/>
        </summary>
        <div className="pb-4">
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
              <div className="min-w-0 text-xs text-muted-foreground">
                {offlineSnapshot && (
                  <span>
                    {t("validation.offlineReady", {
                      count: offlineSnapshot.ticketCount,
                    })}
                  </span>
                )}
                {offlinePendingCount > 0 && (
                  <span className="ml-2 font-semibold text-amber-200">
                    {t("validation.offlinePending", {
                      count: offlinePendingCount,
                    })}
                  </span>
                )}
                {!offlineSnapshot && <span>{t("validation.offlineHint")}</span>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {offlineSnapshot && (
                  <button
                    type="button"
                    onClick={() => void removeOfflineData()}
                    disabled={offlinePendingCount > 0 || syncingOffline || preparingOffline}
                    className="h-9 rounded-lg border border-white/10 px-3 text-xs font-semibold text-muted-foreground transition hover:bg-white/5 disabled:opacity-50"
                  >
                    {t("validation.offlineRemove")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void (offlinePendingCount
                      ? syncOfflineScans()
                      : prepareOffline())
                  }
                  disabled={
                    !selectedEventId ||
                    !isOnline ||
                    preparingOffline ||
                    syncingOffline
                  }
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-primary/35 bg-primary/10 px-3 text-xs font-semibold text-primary transition hover:bg-primary/20 disabled:opacity-50"
                >
                  {preparingOffline || syncingOffline ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : offlinePendingCount ? (
                    <RefreshCw className="h-3.5 w-3.5" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {offlinePendingCount
                    ? t("validation.syncNow")
                    : t("validation.prepareOffline")}
                </button>
              </div>
            </div>

            {offlineConflicts.length > 0 && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2.5 text-sm">
                <span className="font-semibold text-amber-100">
                  {t("validation.offlineConflictsTitle", {
                    count: offlineConflicts.length,
                  })}
                </span>
                <span className="text-xs text-amber-200">
                  {t("validation.offlineConflictHint")}
                </span>
              </div>
            )}


        </div>
      </details>
    </div>}
  </section>;
}
