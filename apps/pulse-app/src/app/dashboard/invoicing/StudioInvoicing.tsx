"use client";

import { StudioOption, StudioOptions } from "@/features/studio/StudioOptions";
import { Files, ReceiptText } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { studioCopy } from "@packages/app-core/dashboard/financialStudio";
import type { InvoicingSettings, InvoicingSettingsPayload } from "@/core/DataProvider";
import { studioInvoicesLink } from "@/features/studio/studioAccountLink";
import s from "./studioInvoicing.module.css";

export function StudioInvoicing({ saved, choose }: {
  saved?: InvoicingSettings;
  choose(provider: InvoicingSettingsPayload["provider"]): void;
}) {
  const { t, i18n } = useTranslation();
  const labels = studioCopy(i18n.language);
  return <main className={s.page} data-testid="studio-invoicing">
    <header>
      <h1>{t("invoicing.title")}</h1>
      <p>{labels.buyerInvoices}</p>
    </header>
    <div className={s.line}>
      <h2>{labels.integration}</h2>
      <Link href={studioInvoicesLink("buyer")} data-testid="finance-documents-buyer">{labels.history}</Link>
    </div>
    <section className={s.banner}>
      <ReceiptText size={34} aria-hidden />
      <h2>{t("studioFlow.billing.issue")}</h2>
      <p>{t("studioFlow.billing.after")}</p>
    </section>
    <h2>{t("studioFlow.billing.choose")}</h2>
    <StudioOptions className={s.providers}>
      {(["oblio", "smartbill"] as const).map(provider => {
        const Icon = provider === "oblio" ? Files : ReceiptText;
        const connected = saved?.connected && saved.provider === provider;
        return <StudioOption key={provider} icon={Icon} data-testid={"billing-" + provider}
          label={provider === "oblio" ? "Oblio" : "SmartBill"} hint={t("studioFlow.billing." + provider)}
          value={connected ? t(saved.enabled ? "invoicing.connected" : "studioFlow.billing.paused") : undefined}
          valueColor="#79ebc8" target={() => choose(provider)} />;
      })}
    </StudioOptions>
    <p>{t("studioFlow.billing.hint")}</p>
  </main>;
}
