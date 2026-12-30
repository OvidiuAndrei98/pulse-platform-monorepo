"use client";

import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { RequestError } from "@/components/ui/RequestFeedback";
import { SavedEventCard } from "@/components/profile/SavedEventCard";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useDataProvider } from "@/core/DataProviderContext";
import { Event } from "@/core/DataProvider";
import { ApiClient, ApiError } from "@packages/api-client/client";
import { TicketPreview } from "@/components/tickets/TicketPreview";
import { ProfileWalletRail } from "@/components/tickets/WalletSummary";
import walletStyle from "@/components/tickets/wallet.module.css";
import { useWallet } from "@/components/tickets/useWallet";
import { walletGroups } from "@packages/app-core/tickets/wallet";
import { ProfileConnectionQr } from "@/components/social/ProfileConnectionQr";
import { useWardrobe } from "@/features/wardrobe/useWardrobe";
import { profileShiftLinks } from "@packages/app-core/studio/operators";
import { clubEntry } from "@packages/app-core/venues/domain";
import { useStudioClubs } from "@/features/studio/useStudioClubs";
import { ProfileAvatarUpload } from "@/components/profile/ProfileAvatarUpload";
import { PasswordResetRequest } from "@/components/profile/PasswordResetRequest";
import { ProfileSettingsContent, ProfileSettingsRow } from "@/components/profile/ProfileSettingsRow";
import { ProfileDetailsEditor } from "@/components/profile/ProfileDetailsEditor";
import settings from "@/components/profile/ProfileSettings.module.css";
import {SPOTTR_SUPPORT_EMAIL} from '@packages/app-core/legal/publicLegalDocuments';
import { LanguagePreferenceRow } from "@/components/profile/LanguagePreferenceRow";
import { AttendancePrivacyRow } from "@/components/profile/AttendancePrivacyRow";
import { EventPreferencesRow, HiddenEventCategories } from "@/components/profile/HiddenEventCategories";
import { DeleteAccountDialog } from "@/components/profile/DeleteAccountDialog";
import Link from "next/link";
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import { ProfileLoadingState } from "@/components/ui/loading";
import {
  Shirt,
  Ticket,
  Receipt,
  User,
  Lock,
  Trash2,
  LogOut,
  Mail,
  Sparkles,
  Bookmark,
  BriefcaseBusiness,
  ShieldCheck,
  CircleHelp,
  FileText,
  type LucideIcon,
} from "lucide-react";

export default function MePage() {
  const { t,i18n } = useTranslation();
  const { user, loading, logout, isOrganizer, isAdmin, updateSessionUser, getToken } =
    useDataProvider();
  const router = useRouter();
  const clubs = useStudioClubs(user?.properties.id ?? "", user?.properties.role === "user");
  const clubAccess = clubEntry(clubs.account, user?.properties.id ?? "", i18n.language.startsWith("ro"), false);
  const savedQuery = useCachedClientQuery<Event[]>(user ? 'saved-events:' + user.properties.id : null, () => user!.getSavedEvents(), []);
  const { data: savedEvents, pending: savedEventsLoading } = savedQuery;
  const ticketsQuery=useWallet(user?.properties.id);
  const {tickets,pending:ticketsLoading,viewer}=ticketsQuery;
  const [scannerAccount, setScannerAccount] = useState<string>();
  const { state: { mine } } = useWardrobe(false, 20000);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [hiddenCategoryCount, setHiddenCategoryCount] = useState<number | null>(null);
  const preferencesTrigger = useRef<HTMLButtonElement | null>(null);
  const openPreferences = (trigger: HTMLButtonElement) => {
    preferencesTrigger.current = trigger;
    setPreferencesOpen(true);
  };
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);

  // Stare pentru a ști ce secțiune de setări este extinsă ("password" | "help" | null)
  const [activeRow, setActiveRow] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login?returnTo=%2Fusers%2Fme");
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user || isOrganizer) return;
    const controller = new AbortController();
    const { signal } = controller;
    void ApiClient.instance.get("/dashboard/ticket-validation/events", { signal, cache: "no-store" })
      .then(events => {
        if (!signal.aborted) setScannerAccount(events.length ? user.properties.id : undefined);
      })
      .catch(() => { if (!signal.aborted) setScannerAccount(undefined); });
    return () => controller.abort();
  }, [user, isOrganizer]);



  const handleLogout = () => {
    logout();
    router.replace("/login");
  };

  const openDeleteDialog = () => {
    setDeleteAccountError(null);
    setDeleteDialogOpen(true);
  };

  const closeDeleteDialog = () => {
    if (deletingAccount) return;
    setDeleteDialogOpen(false);
    setDeleteAccountError(null);
  };

  const handleDeleteAccount = async (confirmation: string, currentPassword: string) => {
    if (user?.properties.role !== "user" || deletingAccount) return;
    setDeletingAccount(true);
    setDeleteAccountError(null);
    try {
      await ApiClient.instance.delete("/users/me", {
        body: { confirmation, ...(currentPassword ? { currentPassword } : {}) },
      });
      setDeleteDialogOpen(false);
      logout();
      router.replace("/login?accountDeleted=1");
    } catch (error) {
      setDeleteAccountError(
        error instanceof ApiError && error.status === 401
          ? t(user?.properties.hasPassword !== false ? "userProfile.deletePasswordInvalid" : "userProfile.deleteGoogleReauthRequired")
          : t("userProfile.deleteFailed"),
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  if (loading) {
    return (
      <ProfileLoadingState />
    );
  }

  if (!user) return null;

  const { shiftHint, showBelongings, depositHint } = profileShiftLinks(scannerAccount === user.properties.id, mine);
  const activeTicketGroups=walletGroups(tickets,'active',ticketsQuery.now);

  const toggleRow = (rowId: string) => {
    setActiveRow(activeRow === rowId ? null : rowId);
  };

  return (
    <div className={`relative min-h-screen w-full bg-black pb-[110px] text-foreground overflow-y-auto ${walletStyle.profileViewport}`}>
      <div className="app-page-spacing mx-auto max-w-md md:max-w-7xl">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-12 items-start">
          <div className="md:col-span-4 md:sticky md:top-16 space-y-6">
            <header className="flex items-center gap-4">
              <ProfileAvatarUpload user={user} onUploaded={updateSessionUser} />
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-2xl font-semibold tracking-tight">
                  {user.properties.username}
                </h1>
                <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-muted-foreground">
                  <Mail className="h-3.5 w-3.5" /> {user.properties.email}
                </p>
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-muted-foreground">
                  <Sparkles className="h-3 w-3 text-primary" />
                  {t("userProfile.memberSince", { year: 2026 })}
                </div>
              </div>
              {!isOrganizer && <ProfileConnectionQr compact />}
            </header>

            {clubAccess && <div className={settings.group}>
              <Link href="/clubs" data-testid="profile-club-access" className={settings.row}>
                <ProfileSettingsContent icon={BriefcaseBusiness} tint="#ff477e" label={clubAccess} />
              </Link>
            </div>}
            {isOrganizer && (
              <div className={settings.group}>
                <Link href="/studio" data-testid="profile-studio" className={settings.row}>
                  <ProfileSettingsContent icon={BriefcaseBusiness} tint="#ff477e"
                    label="SPOTTR Studio" hint={t("auth.organizerAccount")} />
                </Link>
                {isAdmin && (
                  <Link href="/admin" data-testid="profile-admin" className={settings.row}>
                    <ProfileSettingsContent icon={ShieldCheck} tint="#42adff"
                      label="SPOTTR Admin" hint={t("admin.eyebrow")} />
                  </Link>
                )}
              </div>
            )}

            {!isOrganizer && (shiftHint || showBelongings) && (
              <div className={settings.group}>
                {shiftHint && (
                  <Link href="/studio" data-testid="profile-shift" className={settings.row}>
                    <ProfileSettingsContent icon={BriefcaseBusiness} tint="#ff477e"
                      label={t("studioFlow.shift")} hint={t(shiftHint)} />
                  </Link>
                )}
                {showBelongings && (
                  <Link href="/wardrobe" data-testid="wardrobe-card" className={settings.row}>
                    <ProfileSettingsContent icon={Shirt} tint="#42adff"
                      label={t("wardrobe.mine")} hint={depositHint ?? t("wardrobe.code")} />
                  </Link>
                )}
              </div>
            )}

            {/* Securitatea pe Desktop */}
            <section className="hidden md:block">
              <h2 className="mb-3 text-lg font-semibold">
                {t("userProfile.accountSecurity")}
              </h2>
              <div className={settings.group}>
                <Row
                  icon={User} tint="#ff477e"
                  testID="profile-details-desktop"
                  label={t("userProfile.personalDetails")}
                  hint={t("userProfile.personalDetailsHint")}
                  isOpen={activeRow === "details-desktop"}
                  onClick={() => toggleRow("details-desktop")}
                >
                  <ProfileDetailsEditor key={user.properties.id} user={user} getToken={getToken}
                    onSaved={updated=>{updateSessionUser(updated);setActiveRow(row=>row==="details-desktop"?null:row);}}/>
                </Row>
                <Row
                  icon={Lock} tint="#bf9aff"
                  label={t("userProfile.changePassword")}
                  isOpen={activeRow === "password-desktop"}
                  onClick={() => toggleRow("password-desktop")}
                >
                  <div className="pt-2">
                    <PasswordResetRequest email={user.properties.email} />
                  </div>
                </Row>
                <Row icon={Ticket} tint="#ffba52" label={t('outings.transfers')} onClick={()=>router.push('/ticket-transfers')}/>
                <LanguagePreferenceRow />
                {!isOrganizer && <EventPreferencesRow hiddenCount={hiddenCategoryCount} onOpen={openPreferences} />}
                <AttendancePrivacyRow />
                {user.properties.role === "user" && <Row
                  icon={Trash2} tint="#ff7378"
                  label={t("userProfile.deleteAccount")}
                  danger
                  onClick={openDeleteDialog}
                />}
              </div>
            </section>

            <button
              className={`${settings.logout} hidden md:flex`}
              onClick={handleLogout}
            >
              <LogOut className="h-4 w-4" /> {t("userProfile.logout")}
            </button>
          </div>

          <div className="md:col-span-8 space-y-8">
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3" data-testid="profile-tickets-heading">
                <h2 className="text-lg font-semibold">{t('tickets.title')}</h2>
                <Link href="/users/me/tickets" data-testid="profile-tickets-all" className={settings.seeAll+' '+settings.sectionSeeAll}>{t('common.seeAll')}</Link>
              </div>
              {Boolean(ticketsQuery.refreshError)&&<RequestError onRetry={ticketsQuery.retry}/>}
              {ticketsLoading?<TicketStackSkeleton/>:ticketsQuery.error?<RequestError onRetry={ticketsQuery.retry}/>:activeTicketGroups.length?<>
                <ProfileWalletRail key={user.properties.id} owner={user.properties.id} groups={activeTicketGroups} now={ticketsQuery.now} onOpen={ticketsQuery.open}/>
              </>:<EmptyTickets/>}
              <div className={settings.group}>
                <ProfileSettingsRow data-testid="profile-orders" icon={Receipt} tint="#ff477e" label={t('orders.title')} hint={t('userProfile.ordersPayments')} onClick={()=>router.push('/users/me/invoices',{scroll:false})}/>
              </div>
            </section>
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3" data-testid="profile-saved-heading">
                <h2 className="text-lg font-semibold">{t('userProfile.savedEvents')}</h2>
                {!savedEventsLoading&&!savedQuery.error&&savedEvents.length>4&&<Link href="/users/me/saved-events" data-testid="profile-saved-all" className={settings.seeAll+' '+settings.sectionSeeAll}>{t('common.seeAll')}</Link>}
              </div>
              {Boolean(savedQuery.refreshError)&&<RequestError onRetry={savedQuery.retry}/>}
              {savedEventsLoading?<div className="h-20 animate-pulse rounded-3xl bg-white/[0.04]" role="status" aria-label={t('common.loading')}/>:
                savedQuery.error?<RequestError onRetry={savedQuery.retry}/>:
                savedEvents.length?<div className={settings.group+' '+settings.savedGroup} data-testid="profile-saved-rows">
                  {savedEvents.slice(0,4).map(event=><SavedEventCard key={event.id} event={event}/>)}
                </div>:<p className={settings.group+' p-4 text-sm text-muted-foreground'} data-testid="profile-empty-saved">{t('userProfile.noSavedEvents')}</p>}
            </section>
            {/* Secțiunile de Setări de Mobil */}
            <div className="space-y-6 md:hidden">
              <section>
                <h2 className="mb-3 text-lg font-semibold" data-testid="profile-account-heading">
                  {t("userProfile.accountSecurity")}
                </h2>
                <div className={settings.group}>
                  <Row
                    icon={User} tint="#ff477e"
                    testID="profile-details-toggle"
                    label={t("userProfile.personalDetails")}
                    hint={t("userProfile.personalDetailsHint")}
                    isOpen={activeRow === "details-mobile"}
                    onClick={() => toggleRow("details-mobile")}
                  >
                    <ProfileDetailsEditor key={user.properties.id} user={user} getToken={getToken}
                      onSaved={updated=>{updateSessionUser(updated);setActiveRow(row=>row==="details-mobile"?null:row);}}/>
                  </Row>
                  <Row
                    icon={Lock} tint="#bf9aff"
                    label={t("userProfile.changePassword")}
                    isOpen={activeRow === "password-mobile"}
                    onClick={() => toggleRow("password-mobile")}
                  >
                    <div className="pt-2">
                      <PasswordResetRequest email={user.properties.email} />
                    </div>
                  </Row>
                  <Row testID="profile-transfers" icon={Ticket} tint="#ffba52" label={t('outings.transfers')} onClick={()=>router.push('/ticket-transfers')}/>
                <LanguagePreferenceRow />
                  {!isOrganizer && <EventPreferencesRow hiddenCount={hiddenCategoryCount} onOpen={openPreferences} />}
                  <AttendancePrivacyRow />
                  {user.properties.role === "user" && <Row
                    icon={Trash2} tint="#ff7378"
                    label={t("userProfile.deleteAccount")}
                    danger
                    onClick={openDeleteDialog}
                  />}
                </div>
              </section>
            </div>

            <section>
              <h2 className="mb-3 text-lg font-semibold md:text-sm md:font-medium md:text-muted-foreground" data-testid="profile-support-heading">
                {t("userProfile.supportLegal")}
              </h2>
              <div className={settings.group}>
                <Row
                  icon={CircleHelp} tint="#42adff"
                  testID="profile-help-toggle"
                  label={t("userProfile.helpSupport")}
                  hint={t("userProfile.helpHint")}
                  isOpen={activeRow === "help"}
                  onClick={() => toggleRow("help")}
                >
                  <p className="text-xs text-muted-foreground pt-2">
                    {t("userProfile.helpText")}
                  </p>
                  <a href={'mailto:'+SPOTTR_SUPPORT_EMAIL} className={settings.seeAll} data-testid="profile-support-contact">{t('profileWallet.contact')} · {SPOTTR_SUPPORT_EMAIL}</a>
                </Row>
                <Row icon={FileText} tint="#bac2d0" label={t("userProfile.terms")} onClick={() => router.push("/legal/terms")} />
                <Row icon={ShieldCheck} tint="#53d98a" label={t("userProfile.privacy")} onClick={() => router.push("/legal/privacy")} />
              </div>
            </section>

            <button
              className={`${settings.logout} flex md:hidden`}
              onClick={handleLogout}
            >
              <LogOut className="h-4 w-4" /> {t("userProfile.logout")}
            </button>

            <p className="text-center text-[10px] text-muted-foreground/60 md:text-left">
              SPOTTR · v1.0.0
            </p>
          </div>
        </div>
      </div>

      {viewer&&<TicketPreview stale={!!ticketsQuery.refreshError} key={viewer.owner+':'+viewer.event.eventId} owner={viewer.owner} initialId={viewer.id} initialMode={viewer.mode}
        event={viewer.event} tickets={tickets.filter(ticket=>ticket.eventId===viewer.event.eventId)} now={ticketsQuery.now} onClose={ticketsQuery.close}/>}
      {!isOrganizer && (
        <HiddenEventCategories
          open={preferencesOpen}
          onOpenChange={setPreferencesOpen}
          onHiddenCountChange={setHiddenCategoryCount}
          returnFocusRef={preferencesTrigger}
        />
      )}
      <DeleteAccountDialog
        open={deleteDialogOpen}
        accountRole={user.properties.role}
        email={user.properties.email}
        requiresPassword={user.properties.hasPassword !== false}
        busy={deletingAccount}
        error={deleteAccountError}
        onClose={closeDeleteDialog}
        onConfirm={(confirmation, currentPassword) => void handleDeleteAccount(confirmation, currentPassword)}
      />
    </div>
  );
}

// COMPONENTA ROW MODIFICATĂ PENTRU A SUPORTA DESCHIDEREA SMOOTH
function Row({
  icon,
  tint,
  label,
  hint,
  danger,
  testID,
  isOpen,
  onClick,
  children,
}: {
  testID?:string;
  icon: LucideIcon;
  tint: string;
  label: string;
  hint?: string;
  danger?: boolean;
  isOpen?: boolean;
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  const isExpandable = !!children;

  return (
    <div>
      <ProfileSettingsRow
        data-testid={testID}
        icon={icon}
        tint={tint}
        label={label}
        hint={isOpen ? undefined : hint}
        danger={danger}
        onClick={onClick}
        disabled={!onClick}
        aria-expanded={isExpandable ? !!isOpen : undefined}
      />
      <AnimatePresence initial={false}>
        {isOpen && children && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", duration: 0.3, bounce: 0 }}
            className="overflow-hidden bg-white/[0.02]"
          >
            <div className="px-4 pb-4 border-t border-white/[0.02]">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function TicketStackSkeleton() {
  return (
    <div className="overflow-hidden rounded-lg border border-white/10 bg-white/[0.03]">
      <div className="flex items-center justify-between gap-3 p-4">
        <div className="space-y-2">
          <div className="h-3 w-32 animate-pulse bg-white/10" />
          <div className="h-2.5 w-48 animate-pulse bg-white/5" />
        </div>
        <div className="h-5 w-10 animate-pulse bg-white/10" />
      </div>
      <div className="border-t border-white/10 px-4 py-3">
        <div className="h-8 animate-pulse bg-white/5" />
      </div>
    </div>
  );
}

function EmptyTickets() {
  const {t}=useTranslation();
  return <div className={settings.group+' '+settings.emptyTickets} data-testid="profile-empty-tickets">
    <Ticket size={22} aria-hidden/>
    <div><h3>{t('wallet.noUpcoming')}</h3>
      <Link href="/events" className={settings.seeAll}>{t('tickets.exploreEvents')}</Link>
    </div>
  </div>;
}
