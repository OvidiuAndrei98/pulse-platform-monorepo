"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Building2, Pencil, Laptop, KeyRound, Languages, ArrowLeft, ChevronRight, Megaphone, Settings, ShoppingBag, UsersRound, Wallet, FileText, MonitorSmartphone, ReceiptText,
  Settings2, Shield, ShieldCheck, type LucideIcon,
} from "lucide-react";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { useDataProvider } from "@/core/DataProviderContext";
import { ProfileSettingsContent, ProfileSettingsRow } from "@/components/profile/ProfileSettingsRow";
import settings from "@/components/profile/ProfileSettings.module.css";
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
import { entryLink } from "./edition";
import { studioAccountLink } from "./studioAccountLink";
import { StudioSignOut } from "./StudioSignOut";
import { useStudio } from "./StudioWorkspace";
import { desktopLedger } from "@packages/app-core/studio/finance";
import { AgreementAcceptance } from "@/components/organizer/AgreementAcceptance";
import { TranslatedLegalDocument } from "@/features/legal/TranslatedLegalDocument";
import { useStudioDesktop } from "./useStudioDesktop";
import d from "./desktopLedger.module.css";
import s from "./profile.module.css";

type Panel = "agreement" | "settings" | "edit" | "company" | "devices" | "actions";
type RowProps = {
  id: string; icon: LucideIcon; tint: string; label: string; value?: string; loading?: boolean;
} & ({ href: string } | { onClick(): void });

function Row(props: RowProps) {
  const { id, icon, tint, label, value, loading } = props;
  const item = { icon, tint, label, value: loading ? undefined : value,
    trailing: loading ? <span className={s.loading} aria-busy="true" /> : undefined };
  const testId = (["invoicing", "purchases", "finance", "promotions"].includes(id) ? "studio-account-" : "studio-profile-") + id;
  return "href" in props ? (
    <Link data-testid={testId} className={settings.row} data-studio-drilldown="" href={props.href}>
      <ProfileSettingsContent {...item} />
    </Link>
  ) : (
    <ProfileSettingsRow data-testid={testId} aria-haspopup="dialog" {...item} onClick={props.onClick} />
  );
}

export function StudioProfile() {
  const { t } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: copy, i18n } = useTranslation();
  const desktop = useStudioDesktop();
  const words = desktopLedger(i18n.language);
  const [accepting, setAccepting] = useState(false);
  const { user, featured, mode } = useStudio();
  const team = (mode === "live" || mode === "upcoming") && !featured?.externalTicketUrl ? featured?.id : undefined;
  const { username, email, id } = user.properties;
  const { isAdmin, updateSessionUser } = useDataProvider();
  const [panel, show] = useState<Panel>();
  useEffect(() => {
    const requested = new URLSearchParams(location.search).get("panel");
    if (requested === "company" || requested === "agreement") show(requested);
  }, []);
  const company = useOrganizerCompany();
  const { profile, profileLoading, profileReadError, submittingProfile, retryCompanyVerification } = company;
  const mismatch = !!profile && (profile.userId !== id || (profile.verificationStatus === "approved" && !profile.isVerified));
  const error = profileReadError || mismatch;
  const record = profileLoading || error ? undefined : profile;
  const verified = !!record?.isVerified && record.verificationStatus === "approved";
  const accepted = record?.organizerAgreementVersion === ORGANIZER_AGREEMENT_VERSION;
  const check = verified ? "verified" : record?.verificationStatus;
  const label = (name: string) => t("profileSettings." + name);
  const dismiss = () => {
    const url = new URL(location.href);
    if (url.searchParams.has("panel")) {
      url.searchParams.delete("panel");
      window.history.replaceState(null, "", url);
    }
    show(undefined);
  };
  const title = panel === "settings" ? t("railSettings") : panel === "actions" ? t("hub.actions") : panel ? label(panel) : "";
  useStudioScroll(id, "studio-account", true);
  const options = <>
    <section>
      <h2>{label("organization")}</h2>
      <div className={settings.group}>
        <Row id="company" icon={FileText} tint="#42adff" label={label("company")} loading={profileLoading}
          value={check ? label(check) : undefined} onClick={() => show("company")} />
        <Row id="agreement" icon={ShieldCheck} tint="#53d98a" label={label("agreement")} loading={profileLoading}
          value={accepted ? label("accepted") : undefined} href="/organizers/agreement?returnTo=%2Fstudio%2Faccount" />
      </div>
      {error && <RequestError onRetry={retryCompanyVerification} />}
    </section>
    <section>
      <h2>{label("account")}</h2>
      <div className={settings.group}>
        <Row id="devices" icon={MonitorSmartphone} tint="#bf9aff" label={label("devices")} value={label("device")} onClick={() => show("devices")} />
        <Row id="actions" icon={Settings2} tint="#bac2d0" label={t("hub.actions")} onClick={() => show("actions")} />
      </div>
    </section>
  </>;
  const accountRow = (name: string, Icon: LucideIcon, label: string, press: () => void, value?: string, success?: boolean, busy = false) =>
    <button type="button" data-testid={"studio-profile-" + name} disabled={busy} onClick={press}>
      <Icon aria-hidden size={19} /><span>{label}</span>
      {value && <small data-verified={success}>{value}</small>}<ChevronRight size={14} aria-hidden />
    </button>;
  return <main className={desktop ? d.page : s.page} data-testid="studio-account">
    {desktop ? <>
      <header className={d.head}><h1>{t("railSettings")}</h1></header>
      <button className={d.profile} type="button" data-testid="studio-profile-edit" aria-haspopup="dialog" onClick={() => show("edit")}>
        <Avatar user={user} />
        <span><strong>{username || t("account")}</strong><small>{t("organizer")}</small></span>
        <b><Pencil size={15} aria-hidden />{label("edit")}</b>
      </button>
      <div className={d.settings}>
        <section>
          <h2>{label("organization")}</h2>
          <div>
            {accountRow("company", Building2, label("company"), () => show("company"), check ? label(check) : undefined, verified)}
            {accountRow("agreement", FileText, label("agreement"), () => show("agreement"), accepted ? label("accepted") : undefined, accepted)}
          </div>
          {error && <RequestError onRetry={retryCompanyVerification} />}
        </section>
        <section>
          <h2>{label("account")}</h2>
          <div>
            <LanguagePreferenceRow render={(value, busy, change) => accountRow("language", Languages, copy("profile.language"), change, value, false, busy)} />
            {accountRow("devices", Laptop, label("device"), () => show("devices"), words.signedIn)}
            {accountRow("actions", KeyRound, words.password, () => show("actions"))}
            <Link href="/" replace data-testid="studio-profile-close">
              <ArrowLeft aria-hidden size={19} /><span>{t("hub.spottr")}</span><ChevronRight aria-hidden size={14} />
            </Link>
            <StudioSignOut variant="desktop" />
          </div>
        </section>
      </div>
    </> : <div className={s.content}>
      <header>
        <h1><span className={s.mobile}>{t("studio")}</span><span className={s.wide}>{t("railSettings")}</span></h1>
        <button type="button" aria-label={t("railSettings")} data-testid="studio-profile-settings" aria-haspopup="dialog" onClick={() => show("settings")}><Settings size={19} /></button>
      </header>
      <button className={s.edit} type="button" data-testid="studio-profile-edit" aria-haspopup="dialog" onClick={() => show("edit")}>
        <Avatar user={user} />
        <span><strong>{username || t("account")}</strong><small>{t("organizer")}</small></span>
        <b className={s.wide}>{label("edit")}</b>
        <ChevronRight aria-hidden size={16} />
      </button>
      <div className={s.grid}>
        <section>
          <h2>{t("hub.workspace")}</h2>
          <div className={settings.group}>
            {team && <Row id="team" icon={UsersRound} tint="#ff3266" label={t("railTeam")} href={entryLink(team,"team")} />}
            <Row id="promotions" icon={Megaphone} tint="#ff3266" label={t("hub.promotions")} href={studioAccountLink("promotions")} />
            <Row id="finance" icon={Wallet} tint="#ff3266" label={t("hub.finance")} href={studioAccountLink("finance")} />
          </div>
        </section>
        <section>
          <h2><span className={s.mobile}>{t("account")}</span><span className={s.wide}>{t("hub.organize")}</span></h2>
          <div className={settings.group}>
            <Row id="invoicing" icon={ReceiptText} tint="#ff3266" label={t("hub.invoicing")} href={studioAccountLink("invoicing")} />
            <Row id="purchases" icon={ShoppingBag} tint="#ff3266" label={t("hub.purchases")} href={studioAccountLink("purchases")} />
          </div>
        </section>
        {panel !== "settings" && <div className={s.inlineSettings}>{options}</div>}
      </div>
      <div className={`${settings.group} ${s.sessionActions}`}>
        <Link href="/" replace className={settings.row} data-testid="studio-profile-close">
          <ProfileSettingsContent icon={ArrowLeft} tint="#ff3266" label={t("hub.spottr")} trailing={false} />
        </Link>
        <StudioSignOut variant="profile" />
      </div>
    </div>}
    {panel && <ModalFrame open label={title} onClose={dismiss} dismissible={!submittingProfile && !accepting} sheet={!desktop} placement={desktop ? "side" : undefined} testId="studio-profile-panel">
      <ModalHeader title={title} onClose={dismiss} disabled={submittingProfile || accepting} />
      <div className={s.panel}>
        {panel === "settings" && options}
        {panel === "agreement" && <div className={d.agreement} data-testid="organizer-agreement">
          <TranslatedLegalDocument documentKey="agreement">
            {error ? <RequestError onRetry={retryCompanyVerification} /> : profileLoading ? null : accepted ?
              <p>{label("accepted")}</p> : <AgreementAcceptance studio={{
                hasProfile: !!record, onCompany: () => show("company"), onBusy: setAccepting,
                onAccepted: () => { retryCompanyVerification(); dismiss(); },
              }} />}
          </TranslatedLegalDocument>
        </div>}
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
          <StudioSignOut variant="device" />
        </>}
        {panel === "actions" && <>
          {!desktop && <LanguagePreferenceRow />}
          <PasswordResetRequest email={email} />
          {isAdmin && <Link href="/admin"><Shield aria-hidden size={19} />{t("hub.admin")}</Link>}
          <OrganizerAccountClosure email={email} />
        </>}
      </div>
    </ModalFrame>}
  </main>;
}
