"use client";

import { useStudioDesktop } from "./useStudioDesktop";
import Link from "next/link";
import { ChevronLeft, ChevronRight, ChevronDown, FileText, Landmark, ReceiptText, ShieldCheck, Ticket, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ActionLink } from "@/components/ui/ActionButton";
import s from "./stripeGuide.module.css";

const payments = [["ticket", Ticket], ["balance", Wallet], ["bank", Landmark]] as const;
const steps = ["company", "agreement", "stripe"] as const;
const topics = [["fees", ReceiptText], ["responsibility", ShieldCheck]] as const;

export function StripeConnectGuide({ studio = false }: { studio?: boolean }) {
  const { t } = useTranslation();
  const account = "/studio/finance?view=stripe";
  const desktop = useStudioDesktop();
  const agreement = desktop && studio ? "/studio/account?panel=agreement" : "/organizers/agreement" + (studio ? "?returnTo=" + encodeURIComponent(account) : "");
  return (
    <main className={s.page} data-public={!studio || undefined} data-testid="organizer-stripe-information">
      <header>
        <Link aria-label={studio ? t("studioFlow.ledger.stripe") : "SPOTTR"} data-testid="stripe-guide-back"
          href={studio ? account : "/"} replace>
          <ChevronLeft size={22} aria-hidden />
        </Link>
        <h1 aria-label={t("stripeConnect.title")}>Stripe Connect</h1>
      </header>
      <div className={s.hero}>
        <ol className={s.route}>
          {payments.map(([key, Icon], i) => <li key={key}>
            {i > 0 && <span className={s.arrow} aria-hidden><ChevronRight size={14} /></span>}
            <span className={s.badge}><Icon size={22} strokeWidth={1.9} aria-hidden /></span>
            {t("stripeConnect." + key)}
          </li>)}
        </ol>
        <p>{t("stripeConnect.intro")}</p>
      </div>
      <div className={s.sections} data-testid="stripe-information-steps">
        <section>
          <h2>{t("stripeConnect.setup")}</h2>
          <ol className={s.timeline}>
            {steps.map((key, index) => <li key={key}>
              <span aria-hidden>{index + 1}</span>
              <div>
                <h3>{t("stripeConnect." + key)}</h3>
                <p>{t("stripeConnect." + key + "Text")}</p>
              </div>
            </li>)}
          </ol>
        </section>
        <section>
          <h2>{t("stripeConnect.questions")}</h2>
          <div className={s.topics}>
            {topics.map(([key, Icon]) => <details key={key} name="stripe-guide">
              <summary data-testid={"stripe-guide-" + key}>
                <Icon size={19} aria-hidden /><span>{t("stripeConnect." + key)}</span><ChevronDown size={17} aria-hidden />
              </summary>
              <p data-testid={"stripe-guide-answer-" + key}>{t("stripeConnect." + key + "Text")}</p>
            </details>)}
          </div>
          <ActionLink href={agreement} className={s.action} data-testid="stripe-guide-agreement">
            <FileText size={19} aria-hidden />{t("stripeConnect.viewAgreement")}
          </ActionLink>
        </section>
      </div>
    </main>
  );
}
