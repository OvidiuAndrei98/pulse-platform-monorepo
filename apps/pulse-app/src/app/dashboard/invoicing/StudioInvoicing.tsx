"use client";

import { ChevronRight, Files, FileText, ReceiptText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { studioCopy } from "@packages/app-core/dashboard/financialStudio";
import type { InvoicingSettings, InvoicingSettingsPayload } from "@/core/DataProvider";
import { StudioDocuments } from "../finance/StudioDocuments";
import s from "./studioInvoicing.module.css";

export function StudioInvoicing({ saved, choose }: {
  saved?: InvoicingSettings;
  choose(provider: InvoicingSettingsPayload["provider"]): void;
}) {
  const { t, i18n } = useTranslation();
  const labels = studioCopy(i18n.language);
  return <StudioDocuments collection="buyer" trigger={show => <main className={s.page} data-testid="studio-invoicing">
    <header>
      <h1>{t("invoicing.title")}</h1>
      <p>{labels.buyerInvoices}</p>
    </header>
    <div className={s.line}>
      <h2>{labels.integration}</h2>
      <button type="button" aria-haspopup="dialog" onClick={show}>{labels.history}</button>
    </div>
    <section className={s.banner}>
      <ReceiptText size={34} aria-hidden />
      <h2>{t("studioFlow.billing.issue")}</h2>
      <p>{t("studioFlow.billing.after")}</p>
    </section>
    <h2>{t("studioFlow.billing.choose")}</h2>
    <div className={s.providers}>
      {(["oblio", "smartbill"] as const).map(provider => {
        const Icon = provider === "oblio" ? Files : ReceiptText;
        const connected = saved?.connected && saved.provider === provider;
        return <button type="button" key={provider} data-testid={"billing-" + provider} onClick={() => choose(provider)}>
          <Icon aria-hidden size={19} />
          <span>
            <strong>{provider === "oblio" ? "Oblio" : "SmartBill"}</strong>
            <small>{t("studioFlow.billing." + provider)}</small>
            {connected && <small>{t(saved.enabled ? "invoicing.connected" : "studioFlow.billing.paused")}</small>}
          </span>
          <ChevronRight size={16} aria-hidden />
        </button>;
      })}
    </div>
    <p>{t("studioFlow.billing.hint")}</p>
    <button type="button" aria-haspopup="dialog" onClick={show} className={s.documents} data-testid="finance-documents-buyer">
      <FileText size={19} aria-hidden />{t("studioFlow.billing.view")}
    </button>
  </main>} />;
}
