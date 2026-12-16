"use client";

import { useTranslation } from "react-i18next";
import { studioCopy } from "@packages/app-core/dashboard/financialStudio";
import { FileText, ReceiptText } from "lucide-react";
import { accountSections, PhoneAccountGroup } from "@/features/studio/AccountSections";
import { useStudioDesktop } from "@/features/studio/useStudioDesktop";
import { financeOverviewCopy, invoiceProviders } from "@packages/app-core/studio/finance";
import type { InvoicingSettings, InvoicingSettingsPayload } from "@/core/DataProvider";
import { studioInvoicesLink } from "@/features/studio/studioAccountLink";
import b from "@/features/studio/brief.module.css";
import s from "./studioInvoicing.module.css";

type Provider = InvoicingSettingsPayload["provider"];

export function BillingSection({ title, disabled, children }: {
  title: string; disabled?: boolean; children: React.ReactNode;
}) {
  const desktop = useStudioDesktop();
  const Container = disabled === undefined ? "div" : "fieldset";
  const panel = <Container className={desktop ? b.panel : s.phoneFields} disabled={disabled} aria-label={disabled === undefined ? undefined : title}>
    {desktop && <h2>{title}</h2>}
    {children}
  </Container>;
  return desktop ? panel : <PhoneAccountGroup title={title}>{panel}</PhoneAccountGroup>;
}

export function StudioInvoicing({ saved, choose }: {
  saved?: InvoicingSettings;
  choose(provider: Provider): void;
}) {
  const { t, i18n } = useTranslation();
  const { AccountGroup, AccountRow } = accountSections(useStudioDesktop());
  const labels = studioCopy(i18n.language);
  const words = financeOverviewCopy(i18n.language);
  return <main className={[b.page, b.stack, s.page].join(" ")} data-testid="studio-invoicing">
    <header>
      <h1>{t("invoicing.title")}</h1>
      <small>{saved?.connected ? labels.buyerInvoices : words.setup}</small>
    </header>
    <div className={s.columns}>
      <AccountGroup title={words.providers}>
        {invoiceProviders(i18n.language, saved).map(({ provider, title, detail, value, active }) =>
          <AccountRow key={provider} testId={"billing-" + provider} icon={ReceiptText} title={title}
            detail={detail} value={value} success={active} onClick={() => choose(provider)} />)}
      </AccountGroup>
      <AccountGroup title={labels.history}>
        <AccountRow testId="finance-documents-buyer" icon={FileText} title={words.buyerHistory}
          href={studioInvoicesLink("buyer")} />
      </AccountGroup>
    </div>
  </main>;
}
