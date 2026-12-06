"use client";

import { useRef, useState } from "react";
import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getAccessTokenSync } from "@/lib/native/sessionStorage";
import type { PrintableTicket } from "./ticketDesign";
import { createTicketPdf, downloadPdf } from "@packages/browser-core/tickets/ticketPdf";

type TicketPdfButtonProps = {
  ticket: PrintableTicket;
  className?: string;
  isCurrent?: () => boolean;
};

export function TicketPdfButton({ ticket, className, isCurrent }: TicketPdfButtonProps) {
  const { t, i18n } = useTranslation();
  const [isPreparing, setIsPreparing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const pending=useRef(false);

  const handleDownload = async () => {
    const token = getAccessTokenSync();
    if (!token || pending.current || isCurrent?.()===false) return;
    pending.current=true;
    setIsPreparing(true);
    setHasError(false);
    try {
      const pdf = await createTicketPdf([ticket], t, i18n.language);
      if (getAccessTokenSync() === token && isCurrent?.()!==false) downloadPdf(pdf.blob, pdf.fileName);
    } catch {
      setHasError(true);
    } finally {
      pending.current=false;
      setIsPreparing(false);
    }
  };

  return (
    <button
      type="button"
      data-testid="ticket-download"
      onClick={() => void handleDownload()}
      disabled={isPreparing}
      title={hasError ? t("ticketPdf.generationFailed") : undefined}
      className={className ?? "flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-xs font-medium text-white transition hover:bg-white/10 disabled:cursor-wait disabled:opacity-60"}
    >
      <Download className="h-4 w-4" />
      {isPreparing ? t("ticketPdf.preparing") : hasError ? t("ticketPdf.tryAgain") : t("ticketPdf.downloadPdf")}
    </button>
  );
}
