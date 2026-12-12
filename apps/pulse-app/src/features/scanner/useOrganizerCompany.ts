"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@packages/api-client/client";
import { useDataProvider } from "@/core/DataProviderContext";
import type { OrganizerProfile } from "@/core/DataProvider";
import { ORGANIZER_AGREEMENT_VERSION } from "./useTicketValidation.contracts";

export function useOrganizerCompany() {
  const { user, isOrganizer } = useDataProvider();
  const { t } = useTranslation();
  const [profile, setProfile] = useState<OrganizerProfile>();
  const [profileLoading, setProfileLoading] = useState(isOrganizer);
  const [profileReadError, setProfileReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [companyName, setCompanyName] = useState("");
  const [cui, setCui] = useState("");
  const [submittingProfile, setSubmittingProfile] = useState(false);
  const [agreementAccepted, setAgreementAccepted] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const saving = useRef(false);

  useEffect(() => {
    if (!user || !isOrganizer) return;
    let active = true;
    setProfileLoading(true);
    setProfileReadError(false);
    void user.getOrganizerProfile().then(
      value => {
        if (!active) return;
        setProfile(value);
        if (value) {
          setCompanyName(current => current || value.companyName);
          setCui(current => current || value.cui);
        }
      },
      cause => {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 404) setProfile(undefined);
        else setProfileReadError(true);
      },
    ).finally(() => { if (active) setProfileLoading(false); });
    return () => { active = false; };
  }, [user, isOrganizer, attempt]);

  const retryCompanyVerification = () => setAttempt(value => value + 1);
  const submitCompany = async (event: FormEvent) => {
    event.preventDefault();
    if (!user || !isOrganizer || profileReadError || profileLoading || saving.current ||
      !cui.trim() || !companyName.trim() || !agreementAccepted) return;
    saving.current = true;
    setSubmittingProfile(true);
    setError("");
    try {
      const updated = await user.updateOrganizerProfile(cui.trim(), companyName.trim(), ORGANIZER_AGREEMENT_VERSION);
      setProfile(updated);
      setNotice(t(updated.verificationStatus === "approved" ? "validation.companyApproved" : "validation.companySubmitted"));
    } catch {
      setError(t("validation.companyFailed"));
    } finally {
      saving.current = false;
      setSubmittingProfile(false);
    }
  };

  return {
    profile, profileLoading: isOrganizer && profileLoading, profileReadError, retryCompanyVerification,
    companyReady: profile?.verificationStatus === "approved", companyName, setCompanyName, cui, setCui,
    agreementAccepted, setAgreementAccepted, submittingProfile, submitCompany, error, notice, t,
  };
}
