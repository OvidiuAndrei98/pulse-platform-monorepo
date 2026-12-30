"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft, Box, CalendarDays, MapPin, Building2, FileText, KeyRound, Languages, Laptop, Megaphone, ReceiptText,
  Shield, ShieldCheck, ShoppingBag, UsersRound, Wallet,
} from "lucide-react";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { useDataProvider } from "@/core/DataProviderContext";
import { accountSections } from "./AccountSections";
import { clubEntry, clubTools } from "@packages/app-core/venues/domain";
import { useStudioClubs } from "./useStudioClubs";
import layout from "./accountSections.module.css";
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
import { studioAccountLink, studioInvoicesLink } from "./studioAccountLink";
import { StudioSignOut } from "./StudioSignOut";
import { useStudio } from "./StudioWorkspace";
import b from "./brief.module.css";
import { financeOverviewCopy, desktopLedger } from "@packages/app-core/studio/finance";
import { AgreementAcceptance } from "@/components/organizer/AgreementAcceptance";
import { TranslatedLegalDocument } from "@/features/legal/TranslatedLegalDocument";
import { useStudioDesktop } from "./useStudioDesktop";
import d from "./desktopLedger.module.css";
import s from "./profile.module.css";

type Panel = "agreement" | "edit" | "company" | "devices" | "actions";

function SettingsTitle({ title }: { title: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const large = heading.current!;
    const compact = bar.current!;
    const update = () => {
      const { top, height } = large.getBoundingClientRect();
      const progress = (compact.clientHeight - 44 - top) / Math.max(1, height);
      large.style.opacity = String(1 - Math.min(1, Math.max(0, (progress - .4) / .42)));
      compact.style.opacity = String(Math.min(1, Math.max(0, (progress - .7) / .45)));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return <>
    <h1 ref={heading} data-testid="studio-settings-heading" className={layout.phoneHeading}>{title}</h1>
    <div ref={bar} aria-hidden="true" data-testid="studio-settings-compact" className={layout.compactHeading}>{title}</div>
  </>;
}

export function StudioProfile() {
  const { t } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: copy, i18n } = useTranslation();
  const desktop = useStudioDesktop();
  const { AccountGroup, AccountRow } = accountSections(desktop);
  const words = desktopLedger(i18n.language);
  const finance = financeOverviewCopy(i18n.language);
  const [accepting, setAccepting] = useState(false);
  const { user, featured, mode } = useStudio();
  const team = (mode === "live" || mode === "upcoming") && !featured?.externalTicketUrl ? featured?.id : undefined;
  const { username, email, id } = user.properties;
  const clubs = useStudioClubs(id, true);
  const clubLabel = clubEntry(clubs.account, id, i18n.language.startsWith("ro"), true);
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
  const title = panel === "actions" ? t("hub.actions") : panel ? label(panel) : "";
  useStudioScroll(id, "studio-account", true);
  return <main className={b.page + " " + b.stack} data-testid="studio-account">
    {desktop ? <h1>{t("railSettings")}</h1> : <SettingsTitle title={t("railSettings")} />}
    <AccountGroup title={desktop ? copy("nav.profile") : undefined}>
      <AccountRow testId="studio-profile-edit" image={<Avatar user={user} />} title={username || t("account")}
        detail={email} value={desktop ? label("edit") : undefined} dialog onClick={() => show("edit")} />
    </AccountGroup>
    <div className={layout.columns}>
      <div className={b.stack}>
        {!desktop && <AccountGroup title={t("hub.workspace")}>
          {team && <AccountRow testId="studio-profile-team" icon={UsersRound} title={t("railTeam")} href={entryLink(team, "team")} />}
          <AccountRow testId="studio-account-promotions" icon={Megaphone} title={t("hub.promotions")} href={studioAccountLink("promotions")} />
          <AccountRow testId="studio-account-finance" icon={Wallet} title={t("hub.finance")} href={studioAccountLink("finance")} />
        </AccountGroup>}
        {clubs.memberships.map(({ venue, role }) =>
          <AccountGroup key={venue.id} title={venue.name}>
            {clubTools(role, i18n.language.startsWith("ro")).map(({ key, title }) =>
              <AccountRow key={key} testId={"club-" + key} title={title}
                icon={{ requests: CalendarDays, design: Box, team: UsersRound, profile: Building2 }[key]}
                href={"/clubs?" + new URLSearchParams({ workspace: venue.id, tool: key })} />)}
          </AccountGroup>)}
        <AccountGroup title={finance.billing}>
          <AccountRow testId={desktop ? "studio-hub-invoicing" : "studio-account-invoicing"} icon={ReceiptText}
            title={t("hub.invoicing")} href={studioAccountLink("invoicing")} />
          <AccountRow testId={desktop ? "studio-hub-documents" : "studio-profile-documents"} icon={FileText}
            title={finance.all} href={studioInvoicesLink()} />
          <AccountRow testId="studio-account-purchases" icon={ShoppingBag} title={t("hub.purchases")} href={studioAccountLink("purchases")} />
        </AccountGroup>
        <AccountGroup title={label("organization")}>
          {clubLabel && <AccountRow testId="studio-clubs" icon={MapPin} href="/clubs?from=studio" title={clubLabel} />}
          <AccountRow testId="studio-profile-company" icon={Building2} tint="#42adff" title={label("company")} dialog
            value={check ? label(check) : undefined} success={verified} onClick={() => show("company")} />
          <AccountRow testId="studio-profile-agreement" icon={ShieldCheck} tint="#53d98a" title={label("agreement")} dialog
            value={accepted ? label("accepted") : undefined} success={accepted} onClick={() => show("agreement")} />
          {error && <RequestError onRetry={retryCompanyVerification} />}
        </AccountGroup>
      </div>
      <div className={b.stack}>
        <AccountGroup title={label("account")}>
          <LanguagePreferenceRow render={(value, busy, change) => <AccountRow testId="studio-profile-language" icon={Languages} tint="#42adff"
            title={copy("profile.language")} value={value} onClick={change} disabled={busy} />} />
          <AccountRow testId="studio-profile-devices" icon={Laptop} tint="#bf9aff" title={label("devices")} value={label("device")}
            dialog onClick={() => show("devices")} />
          <AccountRow testId="studio-profile-actions" icon={KeyRound} tint="#bac2d0" title={words.password} dialog onClick={() => show("actions")} />
        </AccountGroup>
        <AccountGroup>
          <AccountRow testId="studio-profile-close" icon={ArrowLeft} hideChevron title={t("hub.spottr")} href="/" replace />
          <StudioSignOut variant={desktop ? "studio" : "phone"} />
        </AccountGroup>
      </div>
    </div>
    {panel && <ModalFrame open label={title} onClose={dismiss} dismissible={!submittingProfile && !accepting} sheet={!desktop} placement={desktop ? "side" : undefined} testId="studio-profile-panel">
      <ModalHeader title={title} onClose={dismiss} disabled={submittingProfile || accepting} />
      <div className={s.panel}>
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
          <PasswordResetRequest email={email} />
          {isAdmin && <Link href="/admin"><Shield aria-hidden size={19} />{t("hub.admin")}</Link>}
          <OrganizerAccountClosure email={email} />
        </>}
      </div>
    </ModalFrame>}
  </main>;
}
