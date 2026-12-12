"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUpRight, Check, ChevronLeft, ChevronRight, FileText, MonitorSmartphone, ReceiptText,
  Settings2, Shield, ShieldCheck, type LucideIcon,
} from "lucide-react";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { useDataProvider } from "@/core/DataProviderContext";
import { LanguagePreferenceRow } from "@/components/profile/LanguagePreferenceRow";
import { OrganizerAccountClosure } from "@/components/profile/OrganizerAccountClosure";
import { PasswordResetRequest } from "@/components/profile/PasswordResetRequest";
import { PersonalDetailsForm } from "@/components/profile/PersonalDetailsForm";
import { ProfileAvatarUpload } from "@/components/profile/ProfileAvatarUpload";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { RequestError } from "@/components/ui/RequestFeedback";
import { ValidationCompanySetup } from "@/features/scanner/presentation/ValidationCompanySetup";
import { useOrganizerCompany } from "@/features/scanner/useOrganizerCompany";
import { ORGANIZER_AGREEMENT_VERSION } from "@/features/scanner/useTicketValidation.contracts";
import { Avatar } from "./StudioShift";
import { StudioSideNav, studioAccountLink } from "./StudioSideNav";
import { StudioSignOut } from "./StudioSignOut";
import { useStudio } from "./StudioWorkspace";
import s from "./profile.module.css";

type Panel = "edit" | "company" | "devices" | "actions";
type RowProps = {
  id: string; icon: LucideIcon; label: string; value?: string; verified?: boolean; loading?: boolean;
} & ({ href: string } | { onClick(): void });

function Row(props: RowProps) {
  const { id, icon: Icon, label, value, verified, loading } = props;
  const attrs = { "data-testid": "studio-profile-" + id, className: s.row };
  const item = <>
    <Icon aria-hidden strokeWidth={1.8} size={21} />
    <span>
      <strong>{label}</strong>
      {loading ? <i aria-busy="true" /> : value && <small data-verified={verified}>{value}</small>}
      <ChevronRight aria-hidden size={16} />
    </span>
  </>;
  return "href" in props ? <Link {...attrs} data-studio-drilldown="" href={props.href}>{item}</Link> :
    <button {...attrs} type="button" aria-haspopup="dialog" onClick={props.onClick}>{item}</button>;
}

export function StudioProfile() {
  const { t } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: copy } = useTranslation();
  const { user } = useStudio();
  const { username, email, id } = user.properties;
  const { isAdmin, updateSessionUser } = useDataProvider();
  const [panel, show] = useState<Panel>();
  const company = useOrganizerCompany();
  const { profile, profileLoading, profileReadError, submittingProfile, retryCompanyVerification } = company;
  const mismatch = !!profile && (profile.userId !== id || (profile.verificationStatus === "approved" && !profile.isVerified));
  const error = profileReadError || mismatch;
  const record = profileLoading || error ? undefined : profile;
  const verified = !!record?.isVerified && record.verificationStatus === "approved";
  const accepted = record?.organizerAgreementVersion === ORGANIZER_AGREEMENT_VERSION;
  const check = verified ? "verified" : record?.verificationStatus;
  const label = (name: string) => t("profileSettings." + name);
  const dismiss = () => show(undefined);
  const title = panel === "actions" ? t("hub.actions") : panel ? label(panel) : "";
  useStudioScroll(id, "studio-profile", true);
  return <main className={s.page} data-testid="studio-profile">
    <StudioSideNav current="profile" />
    <div className={s.content}>
      <header>
        <Link href="/studio/account" aria-label={t("goBack")}><ChevronLeft aria-hidden size={22} /></Link>
        <div><h1>{t("hub.profile")}</h1><p>{t("organizer")}</p></div>
      </header>
      <button className={s.edit} type="button" data-testid="studio-profile-edit" aria-haspopup="dialog" onClick={() => show("edit")}>
        <Avatar user={user} />
        <span><strong>{username || t("account")}</strong><small>{label("edit")}</small></span>
        <ChevronRight aria-hidden size={16} />
      </button>
      <h2>{label("organization")}</h2>
      <div className={s.group}>
        <Row id="company" icon={FileText} label={label("company")} loading={profileLoading} verified={verified}
          value={check ? label(check) : undefined} onClick={() => show("company")} />
        <Row id="agreement" icon={ShieldCheck} label={label("agreement")} loading={profileLoading}
          value={accepted ? label("accepted") : undefined} href="/organizers/agreement?returnTo=%2Fstudio%2Fprofile" />
        <Row id="invoicing" icon={ReceiptText} label={t("hub.invoicing")} href={studioAccountLink("invoicing")} />
      </div>
      {error && <RequestError onRetry={retryCompanyVerification} />}
      <h2>{label("account")}</h2>
      <div className={s.group}>
        <Row id="devices" icon={MonitorSmartphone} label={label("devices")} value={label("device")} onClick={() => show("devices")} />
        <Row id="actions" icon={Settings2} label={t("hub.actions")} onClick={() => show("actions")} />
      </div>
      <Link href="/studio/account" data-testid="studio-profile-done" className={s.done}>
        <Check aria-hidden size={19} />{label("done")}
      </Link>
    </div>
    {panel && <ModalFrame open label={title} onClose={dismiss} dismissible={!submittingProfile} sheet testId="studio-profile-panel">
      <ModalHeader title={title} onClose={dismiss} disabled={submittingProfile} />
      <div className={s.panel}>
        {panel === "edit" && <>
          <ProfileAvatarUpload user={user} size="medium" onUploaded={updateSessionUser} />
          <PersonalDetailsForm user={user} onSaved={updateSessionUser} />
        </>}
        {panel === "company" && (error ? <RequestError onRetry={retryCompanyVerification} /> : <>
          <ValidationCompanySetup model={company} />
          {record?.fiscalAddress && <p>{record.fiscalAddress}</p>}
        </>)}
        {panel === "devices" && <>
          <strong>{email}</strong>
          <p>{label("local")}</p>
          <StudioSignOut />
        </>}
        {panel === "actions" && <>
          <LanguagePreferenceRow />
          <PasswordResetRequest email={email} />
          {isAdmin && <Link href="/admin"><Shield aria-hidden size={19} />{t("hub.admin")}</Link>}
          <Link href="/"><ArrowUpRight aria-hidden size={19} />{t("hub.spottr")}</Link>
          <StudioSignOut />
          <OrganizerAccountClosure email={email} />
        </>}
      </div>
    </ModalFrame>}
  </main>;
}
