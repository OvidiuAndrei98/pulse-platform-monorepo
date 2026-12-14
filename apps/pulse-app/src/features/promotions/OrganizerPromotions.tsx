"use client";

import {
  ArrowLeft,
  CalendarDays,
  Loader2,
  Megaphone,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { RequestProgress } from "@/components/ui/RequestFeedback";
import { campaignInterval } from "@packages/app-core/dashboard/polling";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { useTranslation } from "react-i18next";
import {
  type Event,
  type OrganizerProfile,
  type PromotionAvailability,
  type PromotionCampaign,
  type PromotionPlan,
  User,
} from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { PromotionHeading, PromotionSummary } from "@/features/studio/PromotionSetup";
import setup from "@/features/studio/promotionSetup.module.css";
import { DesktopCampaign } from "@/features/studio/DesktopCampaign";
import { useStudioDesktop } from "@/features/studio/useStudioDesktop";
import receiptStyles from "@/features/studio/campaign.module.css";
import { StudioChoice } from "@/features/studio/StudioChoice";
import {
  readSavedBillingDetails,
  saveBillingDetails,
} from "@/features/checkout/savedBillingDetails";
import {
  emptyPromotionBillingDetails,
  getPromotionBillingFieldErrors,
  PromotionBillingDetailsFields,
  type PromotionBillingDetails,
  validatePromotionBillingDetails,
} from "@/features/promotions/PromotionBillingDetailsFields";
import {
  normalizedCUI,
  promotionBillingFromSaved,
  savedCompanyBilling,
} from "@packages/app-core/promotions/promotionBilling";
import {
  checkoutRequestKey,
  isDefinitiveCheckoutRejection,
} from "@packages/app-core/checkout/requestKey";
import {
  createPromotionCheckoutGuard,
  PromotionQuoteError,
} from "@packages/app-core/promotions/checkout";
import { promotionDates } from "@packages/app-core/promotions/promotionDates";
import { samePromotionOffer, studioPromotionEligibility } from "@packages/app-core/studio/promotions";
import {
  campaignMetrics,
  campaignReceipt,
  campaignPeriod,
  studioCopy,
} from "@packages/app-core/dashboard/financialStudio";
import {
  financialPanel,
  financialRoot,
  financialTitle,
  StudioMetrics,
} from "@/app/dashboard/components/FinancialUi";
import { ApiError } from "@packages/api-client/client";
import { ActionButton as UIActionButton } from "@/components/ui/ActionButton";

type Selection = {
  event: Event;
  plan: PromotionPlan;
  back(): void;
};

export function OrganizerPromotions({ receiptOnly = false, selection }: {
  receiptOnly?: boolean;
  selection?: Selection;
}) {
  const router = useRouter();
  const desktop = useStudioDesktop();
  const { t, i18n } = useTranslation();
  const { user, getToken } = useDataProvider();
  const token = getToken();
  const { events: dashboardEvents } = User.useOrganizerEvents(selection ? undefined : user);
  const events = useMemo(() => selection ? [selection.event] : dashboardEvents,
    [selection?.event, dashboardEvents]);
  const labels = studioCopy(i18n.language);
  const [creating, setCreating] = useState(!!selection);
  const [detailId, setDetailId] = useState<string>();
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [checkFailed, setCheckFailed] = useState(false);
  const latest = useRef(0);
  const storageKey = "spottr:promotion:return:" + user?.properties.id;
  const remember = useCallback(
    (id?: string) => {
      try {
        if (id) window.sessionStorage.setItem(storageKey, id);
        else window.sessionStorage.removeItem(storageKey);
      } catch {
        /* Storage is optional. The pending list also supports manual reconciliation. */
      }
    },
    [storageKey],
  );

  const refreshCampaigns = useCallback(async () => {
    if (!user || !token) return;
    const generation = ++latest.current;
    try {
      const result = await user.listPromotionCampaigns();
      if (
        generation === latest.current &&
        mounted.current &&
        getToken() === token
      ) {
        setCampaigns(result);
        setLoadError(false);
      }
    } catch {
      if (
        generation === latest.current &&
        mounted.current &&
        getToken() === token
      )
        setLoadError(true);
      return false;
    }
  }, [user, token, getToken]);
  const [plans, setPlans] = useState<PromotionPlan[]>([]);
  const [campaigns, setCampaigns] = useState<PromotionCampaign[]>([]);
  const [placement, setPlacement] =
    useState<PromotionPlan["placement"]>(selection?.plan.placement ?? "home_banner");
  const [planId, setPlanId] = useState<PromotionPlan["id"]>(selection?.plan.id ?? "one_day");
  const [eventId, setEventId] = useState(selection?.event.id ?? "");
  const [studioOffer, setStudioOffer] = useState(!!selection);
  const [startDate, setStartDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [checkingOut, setCheckingOut] = useState(false);
  const submitting = useRef(false);
  const mounted = useRef(false);
  const intent = useRef<ReturnType<typeof checkoutRequestKey> | null>(null);
  const [prepareCheckout] = useState(createPromotionCheckoutGuard);
  const verifying = useRef(false);
  const [checkingCampaign, setCheckingCampaign] = useState<string | null>(null);
  const [resumable, setResumable] = useState<{
    id: string;
    url: string;
  } | null>(null);
  const [availability, setAvailability] =
    useState<PromotionAvailability | null>(null);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [organizerProfile, setOrganizerProfile] = useState<OrganizerProfile>();
  const [savedBilling, setSavedBilling] =
    useState<PromotionBillingDetails | null>(null);
  const [billingSource, setBillingSource] = useState<"saved" | "new">("new");
  const [billingDetails, setBillingDetails] = useState<PromotionBillingDetails>(
    () => emptyPromotionBillingDetails(),
  );
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingAttempted, setBillingAttempted] = useState(false);
  const [rememberBilling, setRememberBilling] = useState(false);
  const locale = i18n.language === "ro" ? "ro-RO" : "en-GB";
  const billingErrors = billingAttempted
    ? getPromotionBillingFieldErrors(billingDetails)
    : {};

  useEffect(() => {
    mounted.current = true;
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      submitting.current = false;
      setCheckingOut(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      mounted.current = false;
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  useEffect(() => {
    if (!user || receiptOnly) return;
    let active = true;
    setBillingLoading(true);
    Promise.allSettled([
      user.getOrganizerProfile(),
      readSavedBillingDetails(user.properties.id),
    ])
      .then(([profileResult, billingResult]) => {
        if (!active) return;
        const profile =
          profileResult.status === "fulfilled"
            ? profileResult.value
            : undefined;
        const details =
          billingResult.status === "fulfilled" ? billingResult.value : null;
        setOrganizerProfile(profile);
        const reusable =
          profile &&
          details?.type === "company" &&
          normalizedCUI(details.taxId) === normalizedCUI(profile.cui)
            ? promotionBillingFromSaved(details)
            : null;
        setSavedBilling(reusable);
        if (reusable) {
          setBillingDetails({ ...reusable });
          setBillingSource("saved");
        } else {
          setBillingDetails(
            emptyPromotionBillingDetails(profile?.fiscalAddress ?? ""),
          );
          setBillingSource("new");
        }
        if (
          profileResult.status === "rejected" ||
          billingResult.status === "rejected"
        ) {
          toast.error(t("checkout.billingLoadFailed"));
        }
      })
      .finally(() => active && setBillingLoading(false));
    return () => {
      active = false;
    };
  }, [t, user, receiptOnly]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.allSettled([receiptOnly ? Promise.resolve([]) : user.listPromotionPlans(), refreshCampaigns()]).then(
      ([plansResult]) => {
        if (!active || getToken() !== token) return;
        if (plansResult.status === "fulfilled") {
          setPlans(
            plansResult.value.map((plan) => ({
              ...plan,
              placement: plan.placement || "home_banner",
            })),
          );
        }
        if (plansResult.status === "rejected") {
          toast.error(t("promotions.loadFailed"));
        }
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [t, user, getToken, token, refreshCampaigns, retry, receiptOnly]);

  const interval = campaignInterval(campaigns);
  useEffect(() => {
    if (!user || loading) return;
    return startVisiblePolling(refreshCampaigns, interval);
  }, [user, loading, refreshCampaigns, interval]);

  const verifyPayment = useCallback(
    async (id: string) => {
      if (
        !user ||
        !token ||
        getToken() !== token ||
        verifying.current ||
        submitting.current
      )
        return;
      const current = () => mounted.current && getToken() === token;
      verifying.current = true;
      setCreating(false);
      setCheckFailed(false);
      setDetailId(id);
      setCheckingCampaign(id);
      remember(id);
      setResumable(null);
      try {
        const result = await user.reconcilePromotionCheckout(id);
        if (!current()) return;
        if (result.campaignId !== id)
          throw new Error("INVALID_CAMPAIGN_RESPONSE");
        if (result.status === "pending_payment") {
          if (result.checkoutUrl) setResumable({ id, url: result.checkoutUrl });
        } else if (result.status === "cancelled") {
          toast.info(t("promotions.paymentCancelled"));
        } else if (
          ["scheduled", "active", "completed"].includes(result.status)
        ) {
          toast.success(t("promotions.paymentReceived"));
        }
        remember();
        setCampaigns((previous) =>
          previous.map((item) =>
            item.id === id ? { ...item, status: result.status } : item,
          ),
        );
      } catch {
        if (current()) {
          setCheckFailed(true);
        }
      } finally {
        verifying.current = false;
        if (current()) {
          setCheckingCampaign(null);
          void refreshCampaigns();
        }
      }
    },
    [getToken, t, token, user, refreshCampaigns, remember],
  );

  useEffect(() => {
    if (!user || !token) return;
    const url = new URL(window.location.href);
    const payment = url.searchParams.get("payment");
    const explicit = payment === "success" || payment === "cancelled";
    const requested = explicit ? url.searchParams.get("campaignId") : null;
    const newCampaign =
      url.searchParams.has("eventId") || url.searchParams.get("new") === "1";
    if (explicit) {
      url.searchParams.delete("payment");
      url.searchParams.delete("campaignId");
      window.history.replaceState(window.history.state, "", url);
    }
    const restore = (callbackId?: string | null) => {
      let id = callbackId;
      try {
        id ??= window.sessionStorage.getItem(storageKey);
      } catch {
        /* private browsing */
      }
      if (!id || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return false;
      void verifyPayment(id);
      return true;
    };
    let returning = false;
    try {
      returning = Boolean(window.sessionStorage.getItem(storageKey));
    } catch {
      /* private browsing */
    }
    if (!selection && !explicit && !returning && !detailId && !creating &&
        (url.searchParams.get("from") !== "studio-promotion" || (!newCampaign && !url.searchParams.has("receipt")))) {
      if (url.searchParams.get("new") === "1" && !url.searchParams.has("eventId")) url.searchParams.set("view", "picker");
      router.replace("/studio/promotions" + url.search);
      return;
    }
    if (!selection && !explicit && !returning && url.searchParams.get("from") === "studio-promotion") {
      const receipt = url.searchParams.get("receipt");
      const offer = url.searchParams.get("plan");
      const space = url.searchParams.get("placement");
      if (receipt) setDetailId(receipt);
      if (newCampaign && (offer === "one_day" || offer === "thu_sat" || offer === "full_week") &&
        (space === "home_banner" || space === "feed")) {
        setStudioOffer(true);
        setPlanId(offer);
        setPlacement(space);
      }
    }
    if (!selection && !explicit && newCampaign && !returning) {
      setEventId(url.searchParams.get("eventId") ?? "");
      setCreating(true);
    } else if (!restore(requested) && (returning || explicit)) {
      if (!requested) remember();
      router.replace("/studio/promotions");
    }
    function onReturn(event: PageTransitionEvent) {
      if (event.persisted) restore();
    }
    window.addEventListener("pageshow", onReturn);
    return () => window.removeEventListener("pageshow", onReturn);
  }, [token, user, verifyPayment, storageKey]);

  useEffect(() => {
    if (!detailId || !checkFailed) return;
    const retryOnReconnect = () => void verifyPayment(detailId);
    window.addEventListener("online", retryOnReconnect);
    return () => window.removeEventListener("online", retryOnReconnect);
  }, [checkFailed, detailId, verifyPayment]);

  function backToCampaigns() {
    if (submitting.current || verifying.current) return;
    if (selection && !detailId) return selection.back();
    if (new URLSearchParams(location.search).get("from") === "studio-promotion") {
      if (document.referrer && new URL(document.referrer).origin === location.origin &&
        new URL(document.referrer).pathname === "/studio/promotions" && history.length > 1)
        history.back();
      else {
        const source = new URLSearchParams(location.search);
        const destination = new URL("/studio/promotions", location.origin);
        for (const key of ["q", "status"]) {
          const value = source.get(key);
          if (value) destination.searchParams.set(key, value);
        }
        router.replace(destination.pathname + destination.search);
      }
      return;
    }
    router.replace("/studio/promotions");
  }

  const eligibleEvents = useMemo(
    () =>
      events.filter(
        (event) => !studioPromotionEligibility(event, plans),
      ),
    [events, plans],
  );
  const issue = eventId && studioPromotionEligibility(events.find(item => item.id === eventId), plans);
  const visiblePlans = plans.filter((plan) => plan.placement === placement);
  const selectedPlan = visiblePlans.find((plan) => plan.id === planId);
  const selectedEvent = eligibleEvents.find((event) => event.id === eventId);
  const campaign = campaigns.find((item) => item.id === detailId);
  useEffect(() => {
    if (!studioOffer && !visiblePlans.some((plan) => plan.id === planId) && visiblePlans.length)
      setPlanId(visiblePlans[0].id);
  }, [plans, placement, planId, studioOffer]);

  const dateOptions = useMemo(() => {
    if (!selectedPlan || !selectedEvent) return [];
    const format = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    return promotionDates(selectedPlan, selectedEvent.endTime).map((value) => ({
      value,
      label: format.format(new Date(value)),
    }));
  }, [locale, selectedEvent, selectedPlan]);
  useEffect(() => {
    if (!dateOptions.some((option) => option.value === startDate))
      setStartDate(dateOptions[0]?.value ?? "");
  }, [dateOptions, startDate]);

  useEffect(() => {
    if (!creating || !user || placement !== "home_banner" || !startDate) {
      setAvailability(null);
      setCheckingAvailability(false);
      return;
    }
    let active = true;
    setAvailability(null);
    setCheckingAvailability(true);
    user
      .getPromotionAvailability(planId, startDate)
      .then((result) => active && setAvailability(result))
      .catch(() => active && setAvailability(null))
      .finally(() => active && setCheckingAvailability(false));
    return () => {
      active = false;
    };
  }, [creating, placement, planId, startDate, user, retry]);

  const checkout = async () => {
    if (
      !user ||
      !token ||
      getToken() !== token ||
      submitting.current ||
      verifying.current ||
      organizerProfile?.verificationStatus !== "approved" ||
      !organizerProfile.isVerified || !organizerProfile.cui?.trim() || !organizerProfile.companyName?.trim() ||
      billingLoading ||
      (placement === "home_banner" &&
        (!availability?.availableSlots || checkingAvailability)) ||
      !selectedEvent ||
      !selectedPlan ||
      !dateOptions.some(({ value }) => value === startDate)
    )
      return;
    setBillingAttempted(true);
    const billingError = validatePromotionBillingDetails(billingDetails);
    if (billingError) {
      toast.error(t(billingError));
      return;
    }
    submitting.current = true;
    setCheckingOut(true);
    const current = () => mounted.current && getToken() === token;
    let redirecting = false;
    try {
      const payload = {
        eventId,
        plan: planId,
        placement,
        startDate,
        billingDetails,
      };
      const signature = JSON.stringify({
        userId: user.properties.id,
        payload,
        quotedPrice: selectedPlan.acceptsExpectedTotal
          ? selectedPlan.amountRon
          : undefined,
      });
      // An existing unresolved intent may be holding the last available position.
      if (intent.current?.payload !== signature) {
        const [catalog, slots] = await Promise.all([
          user.listPromotionPlans(),
          placement === "home_banner" ? user.getPromotionAvailability(planId, startDate) : null,
        ]);
        if (!current()) return;
        if (!samePromotionOffer(selectedPlan, catalog)) {
          setPlans(catalog);
          toast.info(t("promotions.priceChanged"));
          return;
        }
        if (!promotionDates(selectedPlan, selectedEvent.endTime).includes(startDate)) {
          setPlans(catalog);
          toast.info(t("promotions.availabilityChanged"));
          return;
        }
        if (slots) {
          setAvailability(slots);
          if (!slots.availableSlots) {
            toast.info(t("promotions.availabilityChanged"));
            return;
          }
        }
      }
      intent.current = checkoutRequestKey(intent.current, signature);
      const { key } = intent.current;
      if (billingSource === "new" && rememberBilling) {
        try {
          const saved = promotionBillingFromSaved(
            await saveBillingDetails(
              savedCompanyBilling(billingDetails, organizerProfile),
              user.properties.id,
            ),
          );
          if (!current()) return;
          setSavedBilling(saved);
          setBillingSource("saved");
          setRememberBilling(false);
        } catch {
          if (current()) toast.error(t("checkout.billingSaveFailed"));
        }
      }
      if (!current()) return;
      const result = await prepareCheckout({
        plan: selectedPlan,
        eventId,
        startDate,
        key,
        create: (price) =>
          user.createPromotionCheckout({ ...payload, ...price }, key),
        campaigns: () => user.listPromotionCampaigns(),
      });
      if (!current()) return;
      remember(result.campaignId);
      openPromotionCheckout(result.checkoutUrl);
      redirecting = true;
    } catch (error) {
      if (!current()) return;
      if (
        error instanceof ApiError &&
        isDefinitiveCheckoutRejection(error.status)
      )
        intent.current = null;
      if (
        (error instanceof ApiError &&
          error.status === 409 &&
          error.title === "PROMOTION_PRICE_CHANGED") ||
        (error instanceof PromotionQuoteError &&
          error.reason === "priceChanged")
      ) {
        toast.info(t("promotions.priceChanged"));
        try {
          const refreshed = await user.listPromotionPlans();
          if (current()) setPlans(refreshed);
        } catch {
          if (current()) toast.error(t("promotions.loadFailed"));
        }
        return;
      }
      toast.error(
        error instanceof PromotionQuoteError
          ? t("promotions.verifyReservedPrice")
          : error instanceof ApiError
            ? error.detail || error.title
            : t("promotions.checkoutFailed"),
      );
      void refreshCampaigns();
    } finally {
      if (!redirecting) {
        submitting.current = false;
        setCheckingOut(false);
      }
    }
  };

  const back = (
    <button
      type="button"
      className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-white"
      onClick={backToCampaigns}
    >
      <ArrowLeft size={17} />
      {labels.campaigns}
    </button>
  );
  const unavailable = (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"
    >
      {t("promotions.loadFailed")}
      <button
        className="min-h-11 font-semibold text-primary"
        type="button"
        onClick={() => setRetry((n) => n + 1)}
      >
        {labels.refresh}
      </button>
    </div>
  );
  const receipt = campaign && campaignReceipt(
    campaign, locale, key => t(key),
    t("promotions.amount", { amount: campaign.amountRon }),
  );
  const actions = campaign && (
    <>
      {campaign.status === "pending_payment" && (
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={!!checkingCampaign || checkingOut}
            className="min-h-11 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold disabled:opacity-50"
            onClick={() => void verifyPayment(campaign.id)}
          >
            {checkingCampaign === campaign.id
              ? t("promotions.checkingPayment")
              : t("promotions.checkPayment")}
          </button>
          {resumable?.id === campaign.id && (
            <UIActionButton
              type="button"
              disabled={!!checkingCampaign || checkingOut}
              className="px-4 py-2 text-xs"
              onClick={() => {
                if (getToken() !== token) return;
                try {
                  remember(campaign.id);
                  openPromotionCheckout(resumable.url);
                } catch {
                  toast.error(t("promotions.checkoutFailed"));
                }
              }}
            >
              {t("promotions.resumePayment")}
            </UIActionButton>
          )}
        </div>
      )}
      {campaign.invoiceDocumentUrl && (
        <a
          className="mt-4 inline-flex min-h-11 items-center font-semibold text-primary"
          href={campaign.invoiceDocumentUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("promotions.openInvoice")}
        </a>
      )}
      {campaign.attentionRequired && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-amber-400/35 bg-amber-400/10 p-3 text-xs leading-5 text-amber-100"
        >
          <span className="font-semibold">
            {t("promotions.invoiceAttentionTitle")}
          </span>
          <span className="mt-1 block">
            {t("promotions.invoiceAttention")}
          </span>
          {(campaign.invoiceRefundedRon ?? 0) > 0 && (
            <span className="mt-1 block">
              {t("promotions.refundedAmount", {
                amount: campaign.invoiceRefundedRon,
              })}
            </span>
          )}
        </div>
      )}
    </>
  );
  if (detailId)
    return (
      <main className={desktop ? receiptStyles.page : financialRoot}>
        {(!desktop || !receipt) && back}
        <section className={desktop ? "space-y-4" : "mt-3 space-y-5"}>
          {checkingCampaign && (
            <p role="status">{t("promotions.checkingPayment")}</p>
          )}
          {checkFailed && (
            <p role="alert">{t("promotions.paymentCheckFailed")}</p>
          )}
          {!campaign || !receipt ? (
            loadError ? unavailable : loading || checkingCampaign ? (
              <div className="h-28 animate-pulse rounded-2xl bg-white/5" />
            ) : (
              <button
                type="button"
                className="min-h-11 text-primary"
                onClick={() => void verifyPayment(detailId)}
              >
                {t("promotions.checkPayment")}
              </button>
            )
          ) : desktop ? (
            <DesktopCampaign data={receipt} back={backToCampaigns}
              image={events.find(event => event.id === campaign.eventId)?.bannerUrl}>
              {actions}
            </DesktopCampaign>
          ) : (
            <>
              <header>
                <p className="text-sm text-muted-foreground">
                  {t("promotions.status." + campaign.status)}
                </p>
                <h1 className="mt-1 text-2xl font-bold">
                  {campaign.eventTitle}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {campaignPeriod(campaign, locale)}
                </p>
              </header>
              {campaign.status === "pending_payment" ? (
                <p
                  className={financialPanel + " text-sm text-muted-foreground"}
                >
                  {t("promotions.paymentAwaiting")}
                </p>
              ) : (
                <StudioMetrics
                  items={campaignMetrics([campaign], locale, false)}
                />
              )}
              <div className={financialPanel}>
                <dl className="divide-y divide-white/10">
                  {receipt.compact.map(([label, value]) => (
                    <div
                      key={label}
                      className="flex flex-wrap justify-between gap-2 py-3 text-sm first:pt-0 last:pb-0"
                    >
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="font-semibold">{value}</dd>
                    </div>
                  ))}
                </dl>
                {actions}
              </div>
            </>
          )}
        </section>
      </main>
    );

  if (!creating) return <RequestProgress />;

  return (
    <main data-studio-operation="active" data-testid="studio-promotion-checkout"
      className={[selection ? setup.inStudio : financialRoot, setup.page, setup.checkout].join(" ")}>
      <PromotionHeading title={labels.create} back={backToCampaigns} step={2} />
      {selection && <PromotionSummary event={selection.event} plan={selectedPlan ?? selection.plan}
        startDate={startDate} loading={loading} />}
      <section>
        {loading ? (
          <div className="mt-5 h-64 animate-pulse rounded-2xl bg-white/5" />
        ) : !plans.length ? (
          unavailable
        ) : (
          <div className="space-y-5">
            {issue && <p role="alert">{t(issue === "tooShort" ? "promotions.eventTooSoon" : "promotions.ineligible." + issue)}</p>}
            {studioOffer ? <div className="space-y-2">
              {!selection && <>
                <h2 className={financialTitle}>{selectedEvent?.title}</h2>
                <p>{t(placement === "home_banner" ? "promotions.bannerName" : "promotions.feedName")} · {t("promotions.plans." + planId + ".name")}</p>
              </>}
              {!selectedPlan && <p role="alert">{t("promotions.priceChanged")}</p>}
              {placement === "home_banner" && !!selectedPlan?.reservationSeconds && <p>{t("promotions.reservationTime", {minutes:selectedPlan.reservationSeconds / 60})}</p>}
            </div> : <>
            <h2 className={financialTitle}>01 · {labels.eventAndPlacement}</h2>
            <div>
              <p className="mb-2 text-xs font-semibold text-muted-foreground">
                {t("promotions.event")}
              </p>
              <StudioChoice
                value={eventId}
                onChange={setEventId}
                placeholder={t("promotions.chooseEvent")}
                icon={CalendarDays}
                options={eligibleEvents.map((event) => ({
                  value: event.id,
                  label: event.title + " · " + new Intl.DateTimeFormat(locale, {dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Bucharest"}).format(new Date(event.startTime)),
                }))}
              />
              {eligibleEvents.length === 0 && (
                <p className="mt-2 text-xs text-amber-300">
                  {t("promotions.noEligibleEvents")}
                </p>
              )}
            </div>
            <div>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["home_banner", "feed"] as const).map((option) => {
                  const active = option === placement;
                  const name =
                    option === "home_banner"
                      ? t("promotions.bannerName")
                      : t("promotions.feedName");
                  const description =
                    option === "home_banner"
                      ? t("localHome.bannerDescription")
                      : t("localHome.feedDescription");
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setPlacement(option)}
                      aria-pressed={active}
                      className={`flex items-center justify-between gap-3 rounded-2xl border p-4 text-left ${active ? "border-primary bg-[#1c1418]" : "border-white/10 bg-[#121214] hover:border-white/20"}`}
                    >
                      <span>
                        <span className="block text-sm font-semibold">
                          {name}
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                          {description}
                        </span>
                      </span>
                      {active && (
                        <span className="text-sm font-semibold">
                          {labels.selected}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {placement === "home_banner" && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("promotions.bannerReservationHint")}
                </p>
              )}
            </div>
            <div>
              <h2 className={financialTitle + " mb-3"}>02 · {labels.period}</h2>
              <div className="grid gap-3 lg:grid-cols-3">
                {visiblePlans.map((plan) => {
                  const active = plan.id === planId;
                  return (
                    <button
                      key={`${plan.placement}-${plan.id}`}
                      type="button"
                      onClick={() => setPlanId(plan.id)}
                      aria-pressed={active}
                      className={`flex items-center justify-between gap-3 rounded-2xl border p-4 text-left ${active ? "border-primary bg-[#1c1418]" : "border-white/10 bg-[#121214] hover:border-white/20"}`}
                    >
                      <span>
                        <span className="block text-sm font-semibold">
                          {t("promotions.plans." + plan.id + ".name")} ·{" "}
                          {t("promotions.amount", { amount: plan.amountRon })}
                        </span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {t("promotions.plans." + plan.id + ".description")}
                        </span>
                      </span>
                      {active && (
                        <span className="text-sm font-semibold">
                          {labels.selected}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            </>}
            <div>
              <p className="mb-2 text-xs font-semibold text-muted-foreground">
                {t("promotions.startDate")}
              </p>
              <StudioChoice
                value={startDate}
                onChange={setStartDate}
                placeholder={t("promotions.chooseDate")}
                icon={CalendarDays}
                options={dateOptions}
              />
              {selectedEvent && dateOptions.length === 0 && (
                <p className="mt-2 text-xs text-amber-300">
                  {t("promotions.eventTooSoon")}
                </p>
              )}
              {placement === "home_banner" && startDate && (
                <p
                  className={`mt-2 text-xs ${availability?.availableSlots === 0 ? "text-red-400" : "text-muted-foreground"}`}
                >
                  {checkingAvailability ? (
                    t("promotions.checkingAvailability")
                  ) : availability?.availableSlots === 0 ? (
                    t("promotions.bannerSoldOut")
                  ) : availability ? (
                    t("promotions.bannerSlotsAvailable", {
                      count: availability.availableSlots,
                      capacity: availability.capacity,
                    })
                  ) : (
                    <button
                      type="button"
                      className="min-h-11 text-primary"
                      onClick={() => setRetry((n) => n + 1)}
                    >
                      {t("promotions.loadFailed")} · {labels.refresh}
                    </button>
                  )}
                </p>
              )}
            </div>
            <div className={selection ? setup.billing : "border-t border-white/10 pt-5"}>
              <h2 className={financialTitle + " mb-3"}>
                {!studioOffer && "03 · "}{t("promotions.billing")}
              </h2>
              {!billingLoading &&
                organizerProfile?.verificationStatus !== "approved" && (
                  <p role="alert" className="mb-3 text-sm text-amber-300">
                    {labels.verifiedOnly}
                  </p>
                )}
              {!billingLoading &&
                organizerProfile?.verificationStatus === "approved" && (
                  <p className="mb-1 text-sm font-semibold">
                    {[organizerProfile.companyName, organizerProfile.cui].filter(Boolean).join(" · ")}
                  </p>
                )}
              <p className="text-xs leading-5 text-muted-foreground">
                {t("promotions.billingHint")}
              </p>
              {billingLoading ? (
                <div className="mt-4 grid min-h-20 place-items-center rounded-xl border border-white/10 bg-white/[0.02]">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                </div>
              ) : (
                <>
                  {savedBilling && (
                    <div
                      role="radiogroup"
                      aria-label={t("checkout.billingDetailsChoice")}
                      className="mt-4 grid gap-2 sm:grid-cols-2"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={billingSource === "saved"}
                        onClick={() => {
                          setBillingSource("saved");
                          setBillingDetails({ ...savedBilling });
                          setBillingAttempted(false);
                          setRememberBilling(false);
                        }}
                        className={`rounded-xl border p-3.5 text-left transition ${billingSource === "saved" ? "border-primary/70 bg-primary/10" : "border-white/10 bg-white/[0.02]"}`}
                      >
                        <span className="block text-sm font-semibold">
                          {t("checkout.useSavedBilling")}
                        </span>
                        <span className="mt-1 block break-words text-xs leading-5 text-white/55">
                          {savedBilling.address}, {savedBilling.city}
                        </span>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={billingSource === "new"}
                        onClick={() => {
                          setBillingSource("new");
                          setBillingDetails(
                            emptyPromotionBillingDetails(
                              organizerProfile?.fiscalAddress ?? "",
                            ),
                          );
                          setBillingAttempted(false);
                          setRememberBilling(true);
                        }}
                        className={`rounded-xl border p-3.5 text-left text-sm font-semibold transition ${billingSource === "new" ? "border-primary/70 bg-primary/10" : "border-white/10 bg-white/[0.02]"}`}
                      >
                        {t("checkout.useOtherBilling")}
                      </button>
                    </div>
                  )}
                  {billingSource === "new" || !savedBilling ? (
                    <>
                      <PromotionBillingDetailsFields
                        value={billingDetails}
                        onChange={setBillingDetails}
                        idPrefix="promotion"
                        errors={billingErrors}
                      />
                      <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm">
                        <input
                          type="checkbox"
                          checked={rememberBilling}
                          onChange={(event) =>
                            setRememberBilling(event.target.checked)
                          }
                          className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                        />
                        <span>
                          {t(
                            savedBilling
                              ? "checkout.replaceSavedBilling"
                              : "checkout.rememberBilling",
                          )}
                          <span className="mt-1 block text-xs leading-5 text-white/45">
                            {t("checkout.rememberBillingHint")}
                          </span>
                        </span>
                      </label>
                    </>
                  ) : null}
                </>
              )}
            </div>
            <div className={selection ? setup.pay : "flex flex-col gap-3 border-t border-white/10 pt-5 sm:flex-row sm:items-center sm:justify-between"}>
              <div>
                <p className="text-xs text-muted-foreground">
                  {t("promotions.singlePayment")}
                </p>
                <p className="mt-1 text-xl font-bold">
                  {t("promotions.amount", {
                    amount: selectedPlan?.amountRon ?? 0,
                  })}
                </p>
              </div>
              <UIActionButton
                type="button"
                onClick={() => void checkout()}
                disabled={
                  checkingOut ||
                  !!checkingCampaign ||
                  billingLoading ||
                  !selectedEvent ||
                  !startDate ||
                  !selectedPlan ||
                  organizerProfile?.verificationStatus !== "approved" ||
                  !organizerProfile.isVerified || !organizerProfile.cui?.trim() || !organizerProfile.companyName?.trim() ||
                  checkingAvailability ||
                  (placement === "home_banner" && !availability?.availableSlots)
                }
                className="inline-flex h-12 items-center justify-center gap-2 px-6 text-sm font-semibold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {checkingOut ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Megaphone className="h-4 w-4" />
                )}
                {checkingOut
                  ? t("promotions.redirecting")
                  : t("promotions.payAndPromote")}
              </UIActionButton>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

function openPromotionCheckout(value: string) {
  const url = new URL(value);
  const hosted = url.origin === "https://checkout.stripe.com";
  const hostname = window.location.hostname;
  const simulator =
    window.location.protocol === "http:" &&
    url.protocol === "http:" &&
    (url.hostname === hostname ||
      (hostname === "localhost" && url.hostname === "127.0.0.1")) &&
    url.port === "8091" &&
    url.pathname.startsWith("/__simulation/payment/");
  if ((!hosted && !simulator) || url.username || url.password)
    throw new Error("INVALID_STRIPE_LINK");
  window.location.assign(url.href);
}
