"use client";
import Link from "next/link";
import { useStudioDesktop } from "@/features/studio/useStudioDesktop";
import { stripeGuidePath } from "@/features/studio/studioAccountLink";
import { useEffect, useRef, useState } from "react";
import { studioCopy, type StripeAccess } from "@packages/app-core/dashboard/financialStudio";
import { ArrowUpRight, Building2, ChevronRight, CircleHelp, CreditCard, FileText,
  Landmark, RefreshCw, Unplug, Wallet, type LucideIcon } from "lucide-react";
import { studioStripeAccount } from "@packages/app-core/studio/finance";
import { ApiError } from "@packages/api-client/client";
import { ORGANIZER_AGREEMENT_VERSION } from "@/features/scanner/useTicketValidation.contracts";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import s from "./stripeAccount.module.css";
import { type OrganizerProfile } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { useTranslation } from "react-i18next";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { toast } from "sonner";
import { ActionButton, ActionLink } from "@/components/ui/ActionButton";
import { StripeCompanyDialog, type CompanyPanel } from "./StripeCompanyDialog";

export function StripeAccountPanel({
  onAccessChange, openDashboard, dashboardBusy, dashboardError,
}: {
  openDashboard(): void;
  dashboardBusy: boolean;
  dashboardError: string;
  onAccessChange(access: StripeAccess): void;
}) {
  const { user } = useDataProvider();
  const desktop = useStudioDesktop();
  const { t, i18n } = useTranslation();
  const labels = studioCopy(i18n.language);
  const request = useRef(0);
  const [profile, setProfile] = useState<OrganizerProfile>();
  const [loading, setLoading] = useState(true);
  const [stripeLoading, setStripeLoading] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [companyPanel, setCompanyPanel] = useState<CompanyPanel>();
  const [disconnectLoading, setDisconnectLoading] = useState(false);
  const [error, setError] = useState("");

  const readStatus = async () => {
    if (!user) throw new Error("SESSION_CHANGED");
    const current = await user.refreshStripeAccountStatus();
    if (current.userId !== user.properties.id || (current.verificationStatus === "approved" && !current.isVerified))
      throw new Error("INVALID_ORGANIZER_PROFILE");
    return current;
  };

  const loadProfile = async () => {
    if (!user) return;
    const generation = ++request.current;
    setLoading(true);
    setError("");
    try {
      const current = await readStatus();
      if (generation === request.current) setProfile(current);
    } catch (reason) {
      if (generation === request.current) {
        setProfile(undefined);
        if (!(reason instanceof ApiError && reason.status === 404)) setError(t("dashboard.paymentsStatusFailed"));
      }
    } finally {
      if (generation === request.current) setLoading(false);
    }
  };

  const refreshStripeStatus = async () => {
    if (!user) return;
    setStripeLoading(true);
    setError("");
    try {
      setProfile(await readStatus());
    } catch {
      setError(t("dashboard.paymentsStatusFailed"));
    } finally {
      setStripeLoading(false);
    }
  };

  const startStripeOnboarding = async () => {
    if (!user) return;
    setStripeLoading(true);
    setError("");
    try {
      const { url } = await user.createStripeAccountLink();
      window.location.assign(url);
    } catch {
      setError(t("dashboard.stripeSetupFailed"));
      setStripeLoading(false);
    }
  };

  const disconnectStripe = async () => {
    if (!user) return;
    setDisconnectLoading(true);
    setError("");
    try {
      await user.disconnectStripeAccount();
      setDisconnectOpen(false);
      setProfile(undefined);
      await loadProfile();
      toast.success(t("dashboard.stripeDisconnected"));
    } catch {
      toast.error(t("dashboard.stripeDisconnectFailed"));
    } finally {
      setDisconnectLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    const url = new URL(window.location.href);
    const stripeAction = url.searchParams.get("stripe");
    if (stripeAction) {
      url.searchParams.delete("stripe");
      url.searchParams.set("view", "stripe");
      window.history.replaceState(window.history.state, "", url);
    }
    const generation = request.current;
    queueMicrotask(() => { if (generation === request.current) void loadProfile(); });
    if (stripeAction === "refresh") void startStripeOnboarding();
    const onReturn = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setStripeLoading(false);
        void loadProfile();
      }
    };
    window.addEventListener("pageshow", onReturn);
    return () => {
      request.current++;
      window.removeEventListener("pageshow", onReturn);
    };
  }, [user]);

  const state = studioStripeAccount(profile, ORGANIZER_AGREEMENT_VERSION);
  const busy = stripeLoading || disconnectLoading || dashboardBusy;
  useEffect(() => {
    onAccessChange(state.access);
  }, [state.access, onAccessChange]);

  const details = "/studio/account?panel=company";
  const agreement = "/organizers/agreement?returnTo=" + encodeURIComponent("/studio/finance?view=stripe");
  const setup = state.action === "company" || state.action === "agreement" ? state.action : undefined;
  const setupIcon = setup === "company" ? <Building2 aria-hidden size={19} /> : <FileText aria-hidden size={19} />;
  const companyLabel = <><Building2 aria-hidden size={19} /><span>{t("studioFlow.profileSettings.company")}</span><ChevronRight aria-hidden size={16} /></>;
  const actionText = t("studioFlow.stripeAccount.action." + state.action);
  const actionId = "stripe-" + state.action;
  const capability = (Icon: LucideIcon, label: string, enabled?: boolean) => (
    <div className={s.row}>
      <Icon aria-hidden size={19} /><span>{label}</span>
      <small className={enabled ? s.enabled : undefined}>{enabled ? labels.enabled : labels.disabled}</small>
    </div>
  );
  return (
    <section data-testid="stripe-account-panel" className={s.page} aria-busy={loading}>
      {loading ? <RequestProgress /> : !profile && error ? (
        <RequestError message={error} onRetry={() => void loadProfile()} />
      ) : <>
        <div className={s.summary}>
          <div className={s.identity}>
            <span className={s.mark}><Wallet aria-hidden size={24} /></span>
            <div>
              <h2>{state.name || t("dashboard.stripePayments")}</h2>
              <p role="status" className={state.status === "active" ? s.enabled : undefined}>
                {state.status === "reconnect" ? t("dashboard.reconnectExpress") : t("studioFlow.stripeAccount.status." + state.status)}
              </p>
              {state.reconnect && !state.accepted && <p>{t("dashboard.reconnectExpress")}</p>}
            </div>
          </div>
          {setup && desktop ?
            <ActionButton className={s.action} data-testid={actionId} aria-haspopup="dialog" disabled={busy}
              onClick={() => setCompanyPanel(setup)}>
              {setupIcon}{actionText}
            </ActionButton> : setup ?
            <ActionLink className={s.action} data-testid={actionId} href={setup === "company" ? details : agreement}>
              {setupIcon}{actionText}
            </ActionLink> :
            <ActionButton className={s.action} data-testid={actionId} disabled={busy}
              onClick={state.action === "open" ? openDashboard : startStripeOnboarding}>
              <ArrowUpRight aria-hidden size={19} />{actionText}
            </ActionButton>}
        </div>
        <div className={s.groups}>
          {state.linked && (
            <section>
              <div className={s.heading}>
                <h3>{t("studioFlow.ledger.payments")}</h3>
                <button type="button" className={s.refresh} data-testid="stripe-refresh" disabled={busy}
                  onClick={refreshStripeStatus} aria-label={t("studioFlow.stripeAccount.refresh")}>
                  <RefreshCw aria-hidden size={17} />
                </button>
              </div>
              {capability(CreditCard, labels.charges, profile?.stripeChargesEnabled)}
              {capability(Landmark, labels.transfers, profile?.stripePayoutsEnabled)}
            </section>
          )}
          <section>
            <div className={s.heading}><h3>{t("studioFlow.stripeAccount.manage")}</h3></div>
            {state.linked && state.action !== "open" && (
              <button type="button" className={s.row} disabled={busy} onClick={openDashboard} data-testid="stripe-history">
                <ArrowUpRight aria-hidden size={19} /><span>{t("studioFlow.ledger.external")}</span>
              </button>
            )}
            <Link href={stripeGuidePath} data-testid="stripe-info" className={s.row}>
              <CircleHelp aria-hidden size={19} /><span>{t("dashboard.stripeExplainer")}</span><ChevronRight aria-hidden size={16} />
            </Link>
            {state.linked ? (
              <button type="button" data-testid="stripe-disconnect" className={s.row} disabled={busy}
                aria-haspopup="dialog" onClick={() => setDisconnectOpen(true)}>
                <Unplug aria-hidden size={19} /><span>{t("studioFlow.stripeAccount.disconnect")}</span>
              </button>
            ) : state.verified && (desktop ?
              <button type="button" className={s.row + " " + s.details} data-testid="stripe-details" aria-haspopup="dialog"
                onClick={() => setCompanyPanel("company")}>{companyLabel}</button> :
              <Link href={details} data-testid="stripe-details" className={s.row}>{companyLabel}</Link>
            )}
          </section>
        </div>
        {(error || dashboardError) && <p role="alert">{error || dashboardError}</p>}
      </>}
      {companyPanel && <StripeCompanyDialog initial={companyPanel} previous={profile} onClose={refresh => {
        setCompanyPanel(undefined);
        if (refresh) void loadProfile();
      }} />}
      {disconnectOpen && (
        <ModalFrame open sheet onClose={() => setDisconnectOpen(false)}
          dismissible={!disconnectLoading} label={t("dashboard.disconnectStripeTitle")}>
          <ModalHeader title={t("dashboard.disconnectStripeTitle")}
            onClose={() => setDisconnectOpen(false)} disabled={disconnectLoading} />
          <div className={s.confirm}>
            <p>{t("dashboard.disconnectStripeHint")}</p>
            <ActionButton disabled={disconnectLoading} tone="danger" data-testid="stripe-confirm-disconnect" onClick={disconnectStripe}>
              <Unplug aria-hidden size={18} />{t("dashboard.confirmDisconnectStripe")}
            </ActionButton>
          </div>
        </ModalFrame>
      )}
    </section>
  );
}
