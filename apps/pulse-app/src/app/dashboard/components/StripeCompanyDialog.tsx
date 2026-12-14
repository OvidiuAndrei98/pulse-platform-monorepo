"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { AgreementAcceptance } from "@/components/organizer/AgreementAcceptance";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import type { OrganizerProfile } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { TranslatedLegalDocument } from "@/features/legal/TranslatedLegalDocument";
import { ValidationCompanySetup } from "@/features/scanner/presentation/ValidationCompanySetup";
import { useOrganizerCompany } from "@/features/scanner/useOrganizerCompany";
import { ORGANIZER_AGREEMENT_VERSION } from "@/features/scanner/useTicketValidation.contracts";
import s from "./stripeAccount.module.css";

export type CompanyPanel = "company" | "agreement";

export function StripeCompanyDialog({ initial, previous, onClose }: {
  initial: CompanyPanel;
  previous?: OrganizerProfile;
  onClose(refresh: boolean): void;
}) {
  const { user } = useDataProvider();
  const company = useOrganizerCompany();
  const { t, profile, profileLoading, profileReadError, retryCompanyVerification } = company;
  const [panel, show] = useState(initial);
  const [accepting, setAccepting] = useState(false);
  const busy = company.submittingProfile || accepting;
  const invalid = profileReadError || (!!profile && (profile.userId !== user?.properties.id ||
    (profile.verificationStatus === "approved" && !profile.isVerified)));
  const changed = !!company.notice || (!invalid && !profileLoading && (
    profile?.verificationStatus !== previous?.verificationStatus ||
    profile?.organizerAgreementVersion !== previous?.organizerAgreementVersion));
  const accepted = profile?.organizerAgreementVersion === ORGANIZER_AGREEMENT_VERSION;
  const close = () => onClose(changed);
  const title = t("studioFlow.profileSettings." + panel);

  return <ModalFrame open label={title} onClose={close} dismissible={!busy} testId="stripe-company-dialog">
    <ModalHeader title={title} disabled={busy} onClose={close}
      onBack={panel !== initial ? () => show(initial) : undefined} />
    {profileLoading ? <RequestProgress /> : invalid ? <RequestError onRetry={retryCompanyVerification} /> :
      panel === "agreement" ? <TranslatedLegalDocument documentKey="agreement">
        {accepted ? <p>{t("studioFlow.profileSettings.accepted")}</p> : <AgreementAcceptance studio={{
          hasProfile: !!profile, onBusy: setAccepting, onCompany: () => show("company"), onAccepted: () => onClose(true),
        }} />}
      </TranslatedLegalDocument> :
      <div className={s.company}>
        {profile?.verificationStatus === "approved" ? <div className={s.verified}>
          <CheckCircle2 size={24} aria-hidden />
          <div>
            <strong>{profile.companyName}</strong>
            <p>{t("validation.verifiedCompany", { cui: profile.cui })}</p>
            {profile.fiscalAddress && <p>{profile.fiscalAddress}</p>}
            {!accepted && <button type="button" onClick={() => show("agreement")}>{t("validation.agreementLink")}</button>}
          </div>
        </div> : <ValidationCompanySetup model={company} />}
      </div>}
  </ModalFrame>;
}
