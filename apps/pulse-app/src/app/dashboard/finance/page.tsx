"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import type { StripeAccess } from "@packages/app-core/dashboard/financialStudio";
import type { OrganizerFinanceEvent, RefundAttentionItem } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { StripeAccountPanel } from "../components/StripeAccountPanel";
import { RefundAttentionList } from "../components/RefundAttentionList";
import { StudioFinance } from "./StudioFinance";

export default function FinancePage() {
  const { user } = useDataProvider();
  return <Suspense fallback={null}><FinanceAccount key={JSON.stringify([user?.properties.id, user?.properties.role])} /></Suspense>;
}

function FinanceAccount() {
  const { user } = useDataProvider();
  const { t } = useTranslation();
  const [items, setItems] = useState<OrganizerFinanceEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stripeAccess, setStripeAccess] = useState<StripeAccess>("setup");
  const [stripeDashboardLoading, setStripeDashboardLoading] = useState(false);
  const [stripeDashboardError, setStripeDashboardError] = useState("");
  const [refunds, setRefunds] = useState<RefundAttentionItem[]>([]);
  const [refundsLoading, setRefundsLoading] = useState(true);
  const [refundsError, setRefundsError] = useState("");
  const [reconcilingOrderId, setReconcilingOrderId] = useState<string>();

  const loadFinance = useCallback(
    async (showLoading = true) => {
      if (!user) return;
      if (showLoading) setLoading(true);
      setError("");
      try {
        setItems(await user.getOrganizerFinance());
      } catch {
        setError(t("finance.loadFailed"));
      } finally {
        if (showLoading) setLoading(false);
      }
    },
    [t, user],
  );

  const loadRefunds = useCallback(
    async (showLoading = true) => {
      if (!user) return;
      if (showLoading) setRefundsLoading(true);
      setRefundsError("");
      try {
        setRefunds(await user.listOrganizerRefundsRequiringAttention());
      } catch {
        setRefundsError(t("refundAttention.loadFailed"));
      } finally {
        if (showLoading) setRefundsLoading(false);
      }
    },
    [t, user],
  );

  useEffect(() => {
    // Defer both initial reads until the mount survives a Strict Mode replay.
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      void loadFinance();
      void loadRefunds();
    });
    return () => { active = false; };
  }, [loadFinance, loadRefunds]);


  useEffect(() => {
    const onReturn = () => setStripeDashboardLoading(false);
    window.addEventListener("pageshow", onReturn);
    return () => window.removeEventListener("pageshow", onReturn);
  }, []);

  const openStripeDashboard = async () => {
    if (!user) return;

    setStripeDashboardLoading(true);
    setStripeDashboardError("");
    try {
      const { url } = await user.createStripeDashboardLoginLink();
      window.location.assign(url);
    } catch {
      setStripeDashboardError(t("dashboard.stripeDashboardFailed"));
      setStripeDashboardLoading(false);
    }
  };

  const reconcileRefund = async (orderId: string) => {
    if (!user || reconcilingOrderId) return;
    setReconcilingOrderId(orderId);
    try {
      const result = await user.reconcileOrganizerRefund(orderId);
      toast[result.requiresAttention ? "info" : "success"](
        t(
          result.requiresAttention
            ? "refundAttention.stillPartial"
            : "refundAttention.fullyRefunded",
        ),
      );
      await Promise.all([loadRefunds(false), loadFinance(false)]);
    } catch {
      toast.error(t("refundAttention.checkFailed"));
    } finally {
      setReconcilingOrderId(undefined);
    }
  };

  const hasSales = (item: OrganizerFinanceEvent) => !!(item.ticketsSold || item.platformFeeBani ||
    item.grossCollectedBani || item.refundedBani || item.refundsNeedingAttention);
  const revenueRows = items.filter(hasSales);
  return <StudioFinance sales={error ? [] : revenueRows} refunds={refundsError ? [] : refunds}
    salesLoading={loading} salesError={error} refundsLoading={refundsLoading} refundsError={refundsError}
    refreshSales={() => void loadFinance()} refreshRefunds={() => void loadRefunds()}
    stripeAccess={stripeAccess} stripeBusy={stripeDashboardLoading} stripeError={stripeDashboardError}
    openStripe={() => void openStripeDashboard()} stripe={<StripeAccountPanel onAccessChange={setStripeAccess}
      openDashboard={() => void openStripeDashboard()} dashboardBusy={stripeDashboardLoading} dashboardError={stripeDashboardError} />}
    refundList={(rows, summary) => <RefundAttentionList summary={summary} items={rows} loading={false} reconcilingOrderId={reconcilingOrderId}
      onReconcile={id => void reconcileRefund(id)} />} />;
}
