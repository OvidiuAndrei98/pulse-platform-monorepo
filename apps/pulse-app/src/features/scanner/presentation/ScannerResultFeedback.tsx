"use client";

import { Check, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { scannerLabels, scannerOutcome } from "@packages/app-core/tickets/scanner";
import type { ScannerResult } from "../useTicketValidation.contracts";

export function ScannerResultFeedback({result,totals}: {
  result: ScannerResult;
  totals?: {totalScanned:number;totalTickets:number};
}) {
  const { t,i18n } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  const labels = scannerLabels(ro);
  const outcome = scannerOutcome(result.status,ro);
  const Icon = outcome.icon === "check" ? Check : outcome.icon === "error" ? X : TriangleAlert;
  const title = outcome.title ?? t(result.status === "offline_valid" ? "validation.offlineValid"
    : result.status === "offline_duplicate" ? "validation.offlineDuplicate"
    : result.status === "offline_unknown" ? "validation.offlineUnknown"
    : result.status === "offline_expired" ? "validation.offlineExpired" : "validation.offlineUnprepared");
  return <div role="status" data-testid="scanner-result" style={{borderColor:outcome.color}}
    className="space-y-4 rounded-[22px] border bg-[#131315] p-6 text-center">
    <div className="mx-auto grid size-[88px] place-items-center rounded-full bg-[var(--ui-profile-panel)]">
      <Icon aria-hidden size={22} color={outcome.color}/>
    </div>
    <h2 className="text-[28px] leading-[34px] font-bold tracking-tight" style={{color:outcome.color}}>{title}</h2>
    {outcome.icon !== "error" && result.ticketType && <p className="wrap-anywhere font-semibold">
      {"holder" in result && result.holder ? result.holder + " · " : ""}{result.ticketType}
    </p>}
    {result.status === "invalid" && <p className="font-semibold">{labels.checkCode}</p>}
    {result.status === "already_validated" && Number.isFinite(Date.parse(result.validatedAt)) && <p className="text-sm text-muted-foreground">
      {new Date(result.validatedAt).toLocaleTimeString(i18n.language,{hour:"2-digit",minute:"2-digit"})}
    </p>}
    {outcome.hint && <p className="text-muted-foreground">{outcome.hint}</p>}
    {totals && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4 text-sm">
      <span className="text-muted-foreground">{labels.checked}</span>
      <strong className="tabular-nums">{totals.totalScanned} / {totals.totalTickets}</strong>
    </div>}
  </div>;
}
