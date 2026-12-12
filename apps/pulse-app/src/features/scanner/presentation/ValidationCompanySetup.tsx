"use client";

import { Loader2, ShieldCheck } from "lucide-react";

import { ActionButton as UIActionButton } from '@/components/ui/ActionButton';
import { Input as UIInput } from '@/components/ui/Field';

import type { useOrganizerCompany } from "../useOrganizerCompany";
import { RequestError } from "@/components/ui/RequestFeedback";
import { ORGANIZER_AGREEMENT_VERSION } from "../useTicketValidation.contracts";

export function ValidationCompanySetup({ model }: { model: ReturnType<typeof useOrganizerCompany> }) {
 const { agreementAccepted, companyName, cui, error, notice, profile, retryCompanyVerification, setAgreementAccepted, setCompanyName, setCui, submitCompany, submittingProfile, t }=model;

 if (model.profileLoading) return <div aria-busy="true" className="min-h-48 rounded-2xl bg-[var(--ui-surface)]" />;
 if (model.profileReadError) return <RequestError onRetry={retryCompanyVerification} />;
 if (profile?.verificationStatus === "approved") return <section className="space-y-4 rounded-2xl bg-[var(--ui-surface)] p-5">
   <h1 className="text-xl font-semibold">{t("validation.companyVerification")}</h1>
   <div><p className="font-semibold">{profile.companyName}</p>
   <p className="text-sm text-muted-foreground">{t("validation.verifiedCompany", { cui: profile.cui })}</p></div>
   {profile.organizerAgreementVersion !== ORGANIZER_AGREEMENT_VERSION &&
     <a className="inline-flex min-h-11 items-center text-sm underline" href="/organizers/agreement">{t("validation.agreementLink")}</a>}
 </section>;

 return (<section className="rounded-2xl bg-[var(--ui-surface)] p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 text-amber-300" />
              <div>
                <h1 className="text-xl font-semibold sm:text-2xl">
                  {t("validation.companyVerification")}
                </h1>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {t("validation.companyHint")}
                </p>
              </div>
            </div>
            {profile?.verificationStatus === "pending" ? (
              <div className="mt-5 flex flex-col gap-3 rounded-lg border border-amber-300/20 bg-amber-300/[0.06] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-amber-200">
                  {profile.companyName} · {t("validation.companyPending")}
                </p>
                <button
                  type="button"
                  onClick={retryCompanyVerification}
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-amber-300/30 px-3 text-xs font-semibold text-amber-100 transition hover:bg-amber-300/10"
                >
                  {t("validation.verifyAgain")}
                </button>
              </div>
            ) : (
              <form onSubmit={submitCompany} className="mt-6 space-y-3">
                {profile?.verificationStatus === "rejected" && <p className="text-sm text-amber-200">{t("organizerProfile.companyRejected")}</p>}
                <div className="grid gap-3 sm:grid-cols-2">
                  <UIInput
                    value={cui}
                    onChange={(event) => setCui(event.target.value)}
                    aria-label={t("validation.cui")}
                    placeholder={t("validation.cui")}
                    required
                    className="h-11"
                  />
                  <UIInput
                    value={companyName}
                    onChange={(event) => setCompanyName(event.target.value)}
                    aria-label={t("validation.companyName")}
                    placeholder={t("validation.companyName")}
                    required
                    className="h-11"
                  />
                  <UIActionButton
                    type="submit"
                    disabled={submittingProfile || !agreementAccepted}
                    className="inline-flex h-11 items-center justify-center gap-2 px-4 text-sm font-semibold disabled:opacity-50 sm:col-span-2"
                  >
                    {submittingProfile && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    {t("validation.verify")}
                  </UIActionButton>
                </div>
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-white/10 bg-black/10 p-3 text-xs leading-5 text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={agreementAccepted}
                    onChange={(event) =>
                      setAgreementAccepted(event.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
                  />
                  <span>
                    {t("validation.agreementPrefix")}{" "}
                    <a
                      href="/organizers/agreement"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-primary hover:underline"
                    >
                      {t("validation.agreementLink")}
                    </a>
                    {t("validation.agreementSuffix")}
                  </span>
                </label>
              </form>
            )}
            {error && (
              <p role="alert" className="mt-4 text-sm text-red-400">
                {error}
              </p>
            )}
            {notice && <p className="mt-4 text-sm text-primary">{notice}</p>}
          </section>);
}
