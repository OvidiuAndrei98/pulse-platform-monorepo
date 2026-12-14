import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { getRandomBytes } from "expo-crypto";
import { ArrowLeft, Plus, CalendarDays, Megaphone } from "lucide-react-native";
import { Grid, SmallButton, CheckRow, p } from "./managementUi";
import { DesktopCampaign } from "../studio/DesktopCampaign";
import { fin, StudioMetrics, StudioTabs } from "./FinancialUi";
import {
  campaignMetrics,
  campaignPayment,
  campaignReceipt,
  campaignPeriod,
  filterCampaigns,
  studioCopy,
  type CampaignFilter,
} from "@packages/app-core/dashboard/financialStudio";
import type { components } from "@packages/api-client/schema";
import { usePreferences } from "../usePreferences";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { Text } from "../ui/Text";
import { Feedback, Loading, useOpenLink } from "../ui/common";
import { Action, Field, Select, useDashboardQuery } from "./common";
import {
  promotionDates,
  type DashboardEvent,
  type Plan,
  type Campaign,
  type OrganizerProfile,
} from "./data";
import { useOrganizerFlow } from "./useOrganizerFlow";
import { isEventId } from "../data/events";
import { ApiError } from "../data/http";
import {
  checkoutRequestKey,
  isDefinitiveCheckoutRejection,
} from "@packages/app-core/checkout/requestKey";
import {
  createPromotionCheckoutGuard,
  PromotionQuoteError,
} from "@packages/app-core/promotions/checkout";
import {
  getPromotionBillingFieldErrors,
  isPromotionBucharestAddress,
  validatePromotionBillingDetails,
} from "@packages/app-core/promotions/promotionBilling";
import { usePromotionBilling } from "./usePromotionBilling";
import { useStudioBackStep } from "./StudioBack";
import { campaignInterval } from "@packages/app-core/dashboard/polling";
import { useDashboardPolling } from "./useDashboardPolling";
import { useEventClock } from "../data/useEventClock";
import { samePromotionOffer, studioPromotionEligibility } from "@packages/app-core/studio/promotions";
import { dColors as colors } from "./common";
export function Promotions({
  events,
  initialEventId,
  initialCreate,
  studioOffer,
  studioReceiptId,
  desktopReceipt,
  studioPreview,
  onReceiptTitle,
  onExitCreate,
  onEditingChange,
  profile,
  profileLoading,
  profileError,
  onRetryProfile,
  returnCampaignId,
}: {
  events: DashboardEvent[];
  initialEventId?: string;
  initialCreate?: boolean;
  studioOffer?: Plan;
  studioReceiptId?: string;
  desktopReceipt?: boolean;
  studioPreview?(event: DashboardEvent, plan: Plan, date: string): React.ReactNode;
  onReceiptTitle?(title: string | undefined): void;
  onExitCreate?(): void;
  onEditingChange?(editing: boolean): void;
  profile?: OrganizerProfile;
  profileLoading: boolean;
  profileError: boolean;
  onRetryProfile: () => void;
  returnCampaignId?: string;
}) {
  const { copy, language } = usePreferences(),
    { controller, user } = useAuth("account"),
    plans = useDashboardQuery<Plan[] | null>("/dashboard/promotions/plans", !studioReceiptId),
    campaigns = useDashboardQuery<Campaign[] | null>(
      "/dashboard/promotions",
    ),
    action = useOrganizerFlow(),
    link = useOpenLink();
  const checkoutIntent = useRef<ReturnType<typeof checkoutRequestKey> | null>(
    null,
  );
  const [prepareCheckout] = useState(createPromotionCheckoutGuard);
  useDashboardPolling(campaigns.refetch, !!user, campaignInterval(campaigns.data));
  const [creating, setCreating] = useState(
    Boolean(initialCreate || initialEventId),
  );
  const [detailId, setDetailId] = useState(studioReceiptId);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<CampaignFilter>("all");
  const currentAction =
    action.expected?.flow === "promotion"
      ? action.expected.campaignId
      : undefined;
  const labels = studioCopy(language);
  useLayoutEffect(() => {
    onEditingChange?.(creating);
    return () => onEditingChange?.(false);
  }, [creating, onEditingChange]);
  useEffect(() => {
    if (isEventId(returnCampaignId)) {
      setCreating(false);
      setDetailId(returnCampaignId);
      void action.refresh({ flow: "promotion", campaignId: returnCampaignId });
    }
  }, [returnCampaignId]);
  useEffect(() => {
    if (!currentAction || action.busy) return;
    setCreating(false);
    setDetailId(currentAction);
    // A successful reconciliation already invalidates and awaits these queries.
    if (action.error) void campaigns.refetch({ cancelRefetch: false });
  }, [action.busy, action.error, currentAction, campaigns.refetch]);
  const [placement, setPlacement] = useState<"home_banner" | "feed">(
      studioOffer?.placement ?? "home_banner",
    ),
    [planId, setPlanId] = useState<string>(studioOffer?.id ?? "one_day"),
    [eventId, setEventId] = useState(initialEventId ?? ""),
    [date, setDate] = useState(""),
    [attempted, setAttempted] = useState(false),
    [checkoutMessage, setCheckoutMessage] = useState<string>();
  const billingState = usePromotionBilling(profile),
    billing = billingState.details;
  const billingErrors = attempted
    ? getPromotionBillingFieldErrors(billing)
    : {};
  const bucharest = isPromotionBucharestAddress(billing);
  const now = useEventClock();
  const eligible = useMemo(
      () => events.filter((edition) => !studioPromotionEligibility(edition, plans.data, now)),
      [events, plans.data, now],
    ),
    requested = events.find((e) => e.id === eventId),
    issue = eventId && studioPromotionEligibility(requested, plans.data, now),
    visible = (plans.data ?? []).filter((plan) => plan.placement === placement),
    plan = visible.find((p) => p.id === planId),
    event = eligible.find((e) => e.id === eventId),
    dates = useMemo(
      () => (plan && event ? promotionDates(plan, event.endTime, new Date(now)) : []),
      [plan, event, now],
    );
  useEffect(() => {
    setEventId(initialEventId ?? "");
    setCheckoutMessage(undefined);
  }, [initialEventId]);
  useEffect(() => {
    if (!studioOffer && !visible.some((p) => p.id === planId)) setPlanId(visible[0]?.id ?? "");
  }, [plans.data, placement, planId]);
  useEffect(() => {
    if (!dates.includes(date)) setDate(dates[0] ?? "");
  }, [dates, date]);
  const availability = useDashboardQuery<
    components["schemas"]["PromotionAvailabilityResponse"]
  >(
    `/dashboard/promotions/availability?plan=${encodeURIComponent(planId)}&startDate=${encodeURIComponent(date)}`,
    creating && placement === "home_banner" && !!event && !!plan && dates.includes(date),
  );
  const verified = !!profile?.isVerified && profile.verificationStatus === "approved" &&
    !!profile.cui?.trim() && !!profile.companyName?.trim();
  const checkout = () => {
    setAttempted(true);
    if (
      validatePromotionBillingDetails(billing) ||
      !plan ||
      !event ||
      !date ||
      !dates.includes(date) ||
      (placement === "home_banner" &&
        (availability.isPending ||
          availability.isError ||
          !availability.data?.availableSlots)) ||
      !verified ||
      plans.isError ||
      plans.isFetching ||
      profileError ||
      profileLoading ||
      billingState.loading
    )
      return;
    const token = controller.getToken();
    void action.start(async () => {
      setCheckoutMessage(undefined);
      const body = {
        eventId: event.id,
        plan: plan.id,
        placement,
        startDate: date,
        billingDetails: billing,
        client: action.client,
      };
      const signature = JSON.stringify({
        userId: user?.id,
        body,
        quotedPrice: plan.acceptsExpectedTotal ? plan.amountRon : undefined,
      });
      // Reusing an unresolved intent must still work when its own slot is held.
      // For new checkouts refresh both the offer and the live banner capacity.
      if (checkoutIntent.current?.payload !== signature) {
        const [catalog, slots] = await Promise.all([
          plans.refetch({ cancelRefetch: false }),
          placement === "home_banner" ? availability.refetch({ cancelRefetch: false }) : undefined,
        ]);
        if (token !== controller.getToken()) throw new Error("SESSION_CHANGED");
        if (catalog.isError || slots?.isError) {
          setCheckoutMessage("promotions.loadFailed");
          throw new Error("PROMOTION_OFFER_UNAVAILABLE");
        }
        if (!samePromotionOffer(plan, catalog.data)) {
          setCheckoutMessage("promotions.priceChanged");
          throw new Error("PROMOTION_PRICE_CHANGED");
        }
        if (slots && !slots.data?.availableSlots) {
          setCheckoutMessage("promotions.noSlots");
          throw new Error("PROMOTION_SOLD_OUT");
        }
        if (!promotionDates(plan, event.endTime).includes(date)) {
          setCheckoutMessage("promotions.eventTooSoon");
          throw new Error("PROMOTION_DATE_CHANGED");
        }
      }
      checkoutIntent.current = checkoutRequestKey(
        checkoutIntent.current,
        signature,
        () => getRandomBytes(16),
      );
      const { key } = checkoutIntent.current;
      await billingState.saveIfRequested();
      if (token !== controller.getToken()) throw new Error("SESSION_CHANGED");
      const result = await prepareCheckout({
        plan,
        eventId: event.id,
        startDate: date,
        key,
        create: (price) =>
          accountApi<components["schemas"]["PromotionCheckoutResponse"]>(
            "/dashboard/promotions/checkout",
            {
              method: "POST",
              body: { ...body, ...price },
              token,
              idempotencyKey: key,
            },
          ),
        campaigns: () =>
          accountApi<Campaign[] | null>("/dashboard/promotions", { token }),
      }).catch(async (error: unknown) => {
        if (token !== controller.getToken()) throw error;
        if (error instanceof PromotionQuoteError) {
          setCheckoutMessage(
            error.reason === "priceChanged"
              ? "promotions.priceChanged"
              : "promotions.verifyReservedPrice",
          );
          if (error.reason === "priceChanged") await plans.refetch();
        } else if (
          error instanceof ApiError &&
          isDefinitiveCheckoutRejection(error.status)
        ) {
          checkoutIntent.current = null;
          if (
            error.status === 409 &&
            error.code === "PROMOTION_PRICE_CHANGED"
          ) {
            setCheckoutMessage("promotions.priceChanged");
            await plans.refetch();
          } else if (error.status === 409) {
            setCheckoutMessage("promotions.availabilityChanged");
            if (placement === "home_banner") await availability.refetch();
          } else if (
            error.status === 400 &&
            error.code === "Request body invalid"
          ) {
            setCheckoutMessage("promotions.checkoutRequestRejected");
          }
        }
        throw error;
      });
      if (!isEventId(result.campaignId))
        throw new Error("INVALID_PROMOTION_CAMPAIGN");
      return {
        url: result.checkoutUrl,
        expected: { flow: "promotion", campaignId: result.campaignId },
      };
    });
  };
  const { width } = useWindowDimensions();
  const wide = width >= 640;
  const locale = language === "ro" ? "ro-RO" : "en-GB";
  const selected = campaigns.data?.find((item) => item.id === detailId);
  const reconciled =
    detailId &&
    currentAction === detailId &&
    action.status &&
    action.status !== "connected" &&
    action.status !== "incomplete"
      ? action.status
      : undefined;
  const campaign =
    selected?.status === "pending_payment" && reconciled
      ? { ...selected, status: reconciled }
      : selected;
  const filtered = filterCampaigns(campaigns.data ?? [], filter, search);
  // The return itself says nothing about payment. Use only a matching server
  // campaign or the validated result for that exact campaign.
  const payment = campaign ? campaignPayment(campaign) : reconciled && campaignPayment({ status: reconciled });
  const receiptTitle = action.busy && detailId === currentAction
    ? copy("promotions.checkingPayment")
    : payment === "pending"
      ? copy("promotions.status.pending_payment")
      : payment === "paid" && detailId === currentAction
        ? copy("promotions.paymentReceived")
        : payment && payment !== "paid"
          ? labels.payment + " · " + labels[payment]
          : copy("studioFlow.advReceipt");
  useLayoutEffect(() => {
    if (detailId) onReceiptTitle?.(desktopReceipt && !campaign ? undefined : receiptTitle);
  }, [detailId, desktopReceipt, campaign, onReceiptTitle, receiptTitle]);
  const closeCampaign = () => {
    if (action.busy) return;
    if (onExitCreate && (studioOffer || studioReceiptId || (creating && !currentAction))) return onExitCreate();
    setCreating(false);
    setDetailId(undefined);
    setCheckoutMessage(undefined);
  };
  // Studio already mounted a route for checkout/receipt. Intercept its removal
  // only during a pending operation, never to pop the same page a second time.
  const routed = !!onExitCreate && !!(studioOffer || studioReceiptId);
  useStudioBackStep(action.busy || (!routed && (creating || detailId)) ? closeCampaign : undefined);
  const localHeader = width >= 1024 && !onExitCreate;
  const back = localHeader && (
    <Pressable
      accessibilityRole="button"
      disabled={action.busy}
      onPress={closeCampaign}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 44,
        alignSelf: "flex-start",
      }}
    >
      <ArrowLeft size={17} color={colors.muted} />
      <Text style={fin.muted}>{labels.campaigns}</Text>
    </Pressable>
  );
  const loadError = (
    <Feedback
      title={copy("promotions.loadFailed")}
      retry={() => void campaigns.refetch()}
    />
  );
  const metrics = (rows: Campaign[], totals = true) =>
    campaignMetrics(rows, locale, totals).map((metric) =>
      metric.label === "CTR"
        ? { ...metric, label: copy("promotions.clickRate") }
        : metric,
    );
  const receipt = campaign && campaignReceipt(
    campaign, locale, key => copy(key),
    copy("promotions.amount", { amount: campaign.amountRon }),
  );
  const actions = campaign && (
    <>
      {campaign.status === "pending_payment" &&
        currentAction !== campaign.id && (
          <SmallButton
            title={copy("promotions.checkPayment")}
            disabled={action.busy}
            onPress={() =>
              void action.refresh({
                flow: "promotion",
                campaignId: campaign.id,
              })
            }
          />
        )}
      {campaign.invoiceDocumentUrl && (
        <Action
          secondary
          title={copy("promotions.openInvoice")}
          onPress={() => void link.open(campaign.invoiceDocumentUrl!)}
        />
      )}
      {campaign.attentionRequired && (
        <View style={[p.warning, { borderRadius: 12, gap: 4 }]}>
          <Text style={[p.tiny, { color: "#fef3c7", fontWeight: "600" }]}>
            {copy("promotions.invoiceAttentionTitle")}
          </Text>
          <Text style={[p.tiny, { color: "#fef3c7" }]}>
            {copy("promotions.invoiceAttention")}
          </Text>
          {(campaign.invoiceRefundedRon ?? 0) > 0 && (
            <Text style={[p.tiny, { color: "#fef3c7" }]}>
              {copy("promotions.refundedAmount", {
                amount: campaign.invoiceRefundedRon ?? 0,
              })}
            </Text>
          )}
        </View>
      )}
    </>
  );
  if (detailId)
    return (
      <View testID="dashboard-promotions" style={{ gap: 16 }}>
        {back}
        {action.busy && (!onReceiptTitle || (desktopReceipt && !returnCampaignId)) && (
          <Text accessibilityLiveRegion="polite" style={fin.muted}>
            {copy("promotions.checkingPayment")}
          </Text>
        )}
        {!campaign || !receipt ? (
          campaigns.isPending ? (
            <Loading />
          ) : (
            loadError
          )
        ) : desktopReceipt ? (
          <DesktopCampaign data={receipt} back={closeCampaign}
            image={events.find(event => event.id === campaign.eventId)?.bannerUrl}>
            {actions}
          </DesktopCampaign>
        ) : (
          <>
            <View style={{ gap: 4 }}>
              {(!onReceiptTitle || campaign.status !== "pending_payment") && <Text style={fin.muted}>
                {copy("promotions.status." + campaign.status)}
              </Text>}
              <Text style={p.title}>{campaign.eventTitle}</Text>
              <Text style={fin.muted}>{campaignPeriod(campaign, locale)}</Text>
            </View>
            {campaign.status === "pending_payment" ? (
              <Text style={[fin.panel, fin.muted]}>
                {copy("promotions.paymentAwaiting")}
              </Text>
            ) : (
              <StudioMetrics items={metrics([campaign], false)} />
            )}

            <View style={[fin.panel, { paddingVertical: 0 }]}>
              {receipt.compact.map(([label, value], index) => (
                <View
                  key={label}
                  style={[
                    fin.row,
                    index > 0 && fin.separated,
                    { flexWrap: "wrap", justifyContent: "space-between" },
                  ]}
                >
                  <Text style={fin.muted}>{label}</Text>
                  <Text style={fin.label}>{value}</Text>
                </View>
              ))}
            </View>
            {actions}
          </>
        )}
        {currentAction === detailId &&
          (action.error ||
            !campaign ||
            campaign.status === "pending_payment") &&
          action.feedback}
        {!!link.error && (
          <Text style={{ color: colors.danger }}>
            {copy("feedback.loadFailed")}
          </Text>
        )}
      </View>
    );
  if (!creating)
    return (
      <View testID="dashboard-promotions" style={{ gap: 16 }}>
        <View style={{ gap: 16 }}>
          {width >= 1024 && (
            <View style={{ gap: 4 }}>
              <Text style={p.title}>{copy("promotions.title")}</Text>
              <Text style={fin.muted}>{labels.subtitle}</Text>
            </View>
          )}
          <Action
            title={labels.create}
            icon={Plus}
            style={{ minHeight: 48 }}
            onPress={() => setCreating(true)}
          />
        </View>
        {campaigns.isError && loadError}
        {campaigns.isPending ? (
          <Loading />
        ) : campaigns.data?.length ? (
          <>
            <StudioMetrics items={metrics(filtered, filter === "all" && !search.trim())} />
            <View style={{ gap: 16 }}>
              <Text style={fin.heading}>{labels.campaigns}</Text>
              <StudioTabs
                labels={labels.filters}
                value={filter}
                onChange={setFilter}
              />
              <Field
                label={copy("promotions.searchLabel")}
                placeholder={labels.search}
                value={search}
                onChange={setSearch}
                inputStyle={{
                  minHeight: 48,
                  borderRadius: 12,
                  backgroundColor: "#121214",
                }}
              />
              <View style={[fin.panel, { paddingVertical: 0 }]}>
                {filtered.map((item, index) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => setDetailId(item.id)}
                    style={({ pressed }) => [
                      fin.row,
                      index > 0 && fin.separated,
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={fin.label}>{item.eventTitle}</Text>
                      <Text style={fin.muted}>
                        {copy("promotions.status." + item.status)} ·{" "}
                        {copy(
                          item.placement === "feed"
                            ? "promotions.feedName"
                            : "promotions.bannerName",
                        )}{" "}
                        · {campaignPeriod(item, locale)}
                      </Text>
                      {item.attentionRequired && (
                        <Text style={{ color: "#fcd34d" }}>
                          {copy("promotions.invoiceAttentionTitle")}
                        </Text>
                      )}
                    </View>
                    <Text style={fin.label}>
                      {copy("promotions.amount", { amount: item.amountRon })}
                    </Text>
                  </Pressable>
                ))}
                {!filtered.length && (
                  <Text style={[fin.muted, { paddingVertical: 16 }]}>
                    {labels.noMatch}
                  </Text>
                )}
              </View>
            </View>
          </>
        ) : (
          !campaigns.isError && (
            <Text style={[fin.panel, fin.muted]}>
              {copy("promotions.noCampaigns")}
            </Text>
          )
        )}
      </View>
    );
  return (
    <View testID="dashboard-promotions" style={{ gap: 16 }}>
      {back}
      {localHeader && <Text style={p.title}>{labels.create}</Text>}
      <View style={{ gap: 20 }}>
        {plans.isPending ? (
          <Loading />
        ) : plans.isError ? (
          <Feedback
            title={copy("promotions.loadFailed")}
            retry={() => void plans.refetch()}
          />
        ) : (
          <>
            {studioOffer ? (
              <View style={{ gap: 6 }}>
                {studioPreview && requested && plan ? studioPreview(requested, plan, dates.includes(date) ? date : "") : (
                  <Text style={p.title}>{requested?.title}</Text>
                )}
                {!!issue && <Text style={fin.muted}>{copy(issue === "tooShort" ? "promotions.eventTooSoon" : "promotions.ineligible." + issue)}</Text>}
                {!checkoutMessage && (!plan || !samePromotionOffer(studioOffer, plans.data)) &&
                  <Text accessibilityLiveRegion="polite" style={fin.muted}>{copy("promotions.priceChanged")}</Text>}
                {placement === "home_banner" && !!plan?.reservationSeconds && (
                  <Text style={p.tiny}>{copy("promotions.reservationTime", { minutes: plan.reservationSeconds / 60 })}</Text>
                )}
              </View>
            ) : <>
            <Text style={fin.heading}>01 · {labels.eventAndPlacement}</Text>
            <View style={{ gap: 8 }}>
              <Select
                label={copy("promotions.event")}
                value={event?.id ?? ""}
                icon={CalendarDays}
                placeholder={copy("promotions.chooseEvent")}
                options={eligible.map((event) => ({
                  value: event.id,
                  label: event.title + " · " + new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Bucharest",
                  }).format(new Date(event.startTime)),
                }))}
                onChange={(id) => {
                  setEventId(id);
                  setCheckoutMessage(undefined);
                }}
                disabled={action.busy}
              />
              {issue ? (
                <Text accessibilityLiveRegion="polite" style={[p.tiny, { color: "#fcd34d" }]}>
                  {requested ? requested.title + " · " : ""}
                  {copy(issue === "tooShort" ? "promotions.eventTooSoon" : "promotions.ineligible." + issue)}
                </Text>
              ) : !eligible.length && (
                <Text style={[p.tiny, { color: "#fcd34d" }]}>
                  {copy("promotions.noEligibleEvents")}
                </Text>
              )}
            </View>
            <View style={{ gap: 8 }}>
              <Grid sm={2}>
                {(["home_banner", "feed"] as const).map((value) => {
                  const active = value === placement;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      aria-checked={active}
                      accessibilityState={{
                        checked: active,
                        disabled: action.busy,
                      }}
                      disabled={action.busy}
                      onPress={() => {
                        setPlacement(value);
                        setCheckoutMessage(undefined);
                      }}
                      style={[
                        p.panel,
                        p.row,
                        {
                          flexGrow: 1,
                          alignItems: "center",
                          gap: 12,
                          borderColor: active ? colors.accent : "#ffffff1a",
                          backgroundColor: active ? "#1c1418" : "#121214",
                        },
                      ]}
                    >
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={p.label}>
                          {copy(
                            value === "home_banner"
                              ? "promotions.bannerName"
                              : "promotions.feedName",
                          )}
                        </Text>
                        <Text style={p.tiny}>
                          {copy(
                            value === "home_banner"
                              ? "localHome.bannerDescription"
                              : "localHome.feedDescription",
                          )}
                        </Text>
                      </View>
                      {active && (
                        <Text style={fin.label}>{labels.selected}</Text>
                      )}
                    </Pressable>
                  );
                })}
              </Grid>
              {placement === "home_banner" && !!plan?.reservationSeconds && (
                <Text style={p.tiny}>
                  {copy("promotions.reservationTime", { minutes: plan.reservationSeconds / 60 })}
                </Text>
              )}
            </View>
            <View style={{ gap: 8 }}>
              <Text style={fin.heading}>02 · {labels.period}</Text>
              <Grid lg={3} testID="promotion-plan-grid">
                {visible.map((item) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="radio"
                    aria-checked={item.id === planId}
                    accessibilityState={{
                      checked: item.id === planId,
                      disabled: action.busy,
                    }}
                    disabled={action.busy}
                    onPress={() => {
                      setPlanId(item.id);
                      setCheckoutMessage(undefined);
                    }}
                    style={[
                      fin.panel,
                      p.row,
                      {
                        flexGrow: 1,
                        borderColor:
                          item.id === planId ? colors.accent : "#ffffff1a",
                        backgroundColor:
                          item.id === planId ? "#1c1418" : "#121214",
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={fin.label}>
                        {copy("promotions.plans." + item.id + ".name")} ·{" "}
                        {copy("promotions.amount", { amount: item.amountRon })}
                      </Text>
                      <Text style={fin.muted}>
                        {copy("promotions.plans." + item.id + ".description")}
                      </Text>
                    </View>
                    {item.id === planId && (
                      <Text style={fin.label}>{labels.selected}</Text>
                    )}
                  </Pressable>
                ))}
              </Grid>
            </View>
            </>}
            <View style={{ gap: 8 }}>
              <Select
                label={copy("promotions.startDate")}
                value={date}
                placeholder={copy("promotions.chooseDate")}
                icon={CalendarDays}
                options={dates.map((value) => ({
                  value,
                  label: new Intl.DateTimeFormat(locale, {
                    weekday: "short",
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  }).format(new Date(`${value}T12:00:00`)),
                }))}
                onChange={(value) => {
                  setDate(value);
                  setCheckoutMessage(undefined);
                }}
                disabled={action.busy}
              />
              {event && !dates.length && (
                <Text style={[p.tiny, { color: "#fcd34d" }]}>
                  {copy("promotions.eventTooSoon")}
                </Text>
              )}
              {placement === "home_banner" &&
                !!date &&
                (availability.isError ? (
                  <Feedback
                    compact
                    title={copy("promotions.loadFailed")}
                    retry={() => void availability.refetch()}
                  />
                ) : (
                  <Text
                    style={[
                      p.tiny,
                      availability.data?.availableSlots === 0 && {
                        color: "#f87171",
                      },
                    ]}
                  >
                    {availability.isPending
                      ? copy("promotions.checkingAvailability")
                      : !availability.data
                        ? copy("promotions.loadFailed")
                        : availability.data.availableSlots === 0
                          ? copy("promotions.noSlots")
                          : copy("promotions.bannerSlotsAvailable", {
                              count: availability.data.availableSlots,
                              capacity: availability.data.capacity,
                            })}
                  </Text>
                ))}
              {placement === "home_banner" && !!date && !availability.isError &&
                availability.data?.availableSlots === 0 && (
                  <SmallButton
                    title={copy("feedback.retry")}
                    disabled={action.busy || availability.isFetching}
                    onPress={() => {
                      setCheckoutMessage(undefined);
                      void availability.refetch();
                    }}
                  />
                )}
            </View>
            <View style={[p.line, { paddingTop: 20, gap: 16 }]}>
              <View style={{ gap: 4 }}>
                <Text style={fin.heading}>
                  {!studioOffer && "03 · "}{copy("promotions.billing")}
                </Text>
                {!profileLoading &&
                  !profileError &&
                  !verified && (
                    <Text style={{ color: "#fcd34d" }}>
                      {labels.verifiedOnly}
                    </Text>
                  )}
                {!profileLoading &&
                  !profileError &&
                  verified && profile && (
                    <Text style={fin.label}>
                      {profile.companyName} · {profile.cui}
                    </Text>
                  )}
                <Text style={p.tiny}>{copy("promotions.billingHint")}</Text>
              </View>
              {profileError ? (
                <Feedback
                  compact
                  title={copy("feedback.loadFailed")}
                  retry={onRetryProfile}
                />
              ) : profileLoading || billingState.loading ? (
                <Loading />
              ) : (
                <>
                  {billingState.saved && (
                    <Grid sm={2} gap={8}>
                      {(["saved", "new"] as const).map((source) => (
                        <Pressable
                          key={source}
                          accessibilityRole="radio"
                          aria-checked={billingState.source === source}
                          accessibilityState={{
                            checked: billingState.source === source,
                            disabled: action.busy,
                          }}
                          disabled={action.busy}
                          onPress={() => {
                            billingState.choose(source);
                            setAttempted(false);
                          }}
                          style={[
                            p.panel,
                            {
                              padding: 14,
                              borderRadius: 12,
                              flexGrow: 1,
                              borderColor:
                                billingState.source === source
                                  ? "#ff0044b3"
                                  : "#ffffff1a",
                              backgroundColor:
                                billingState.source === source
                                  ? "#ff00441a"
                                  : "#ffffff05",
                              gap: 4,
                            },
                          ]}
                        >
                          <Text style={p.label}>
                            {copy(
                              source === "saved"
                                ? "checkout.useSavedBilling"
                                : "checkout.useOtherBilling",
                            )}
                          </Text>
                          {source === "saved" && (
                            <Text style={[p.tiny, { color: "#ffffff8c" }]}>
                              {billingState.saved!.address},{" "}
                              {billingState.saved!.city}
                            </Text>
                          )}
                        </Pressable>
                      ))}
                    </Grid>
                  )}
                  {(billingState.source === "new" || !billingState.saved) && (
                    <>
                      <View
                        style={[
                          p.panel,
                          {
                            padding: 14,
                            borderRadius: 12,
                            gap: 12,
                            backgroundColor: "#ffffff05",
                          },
                        ]}
                      >
                        {(["registrationNumber", "address"] as const).map(
                          (key) => (
                            <Field
                              key={key}
                              label={copy(
                                key === "registrationNumber"
                                  ? "checkout.registrationNumber"
                                  : "checkout.billingAddress",
                              )}
                              value={billing[key]}
                              onChange={(value) =>
                                billingState.change({
                                  ...billing,
                                  [key]: value,
                                })
                              }
                              error={
                                billingErrors[key]
                                  ? copy(billingErrors[key]!)
                                  : undefined
                              }
                              disabled={action.busy}
                              inputStyle={{
                                borderRadius: 12,
                                backgroundColor: "#ffffff09",
                              }}
                            />
                          ),
                        )}
                        <Grid sm={2} gap={12}>
                          <Field
                            label={copy("checkout.billingCity")}
                            value={billing.city}
                            onChange={(city) =>
                              billingState.change({ ...billing, city })
                            }
                            error={
                              billingErrors.city
                                ? copy(billingErrors.city)
                                : undefined
                            }
                            disabled={action.busy}
                            inputStyle={{
                              borderRadius: 12,
                              backgroundColor: "#ffffff09",
                            }}
                          />
                          {bucharest ? (
                            <Select
                              label={copy("checkout.billingSector")}
                              placeholder={copy("checkout.sectorPlaceholder")}
                              value={billing.sector}
                              options={Array.from(
                                { length: 6 },
                                (_, index) => ({
                                  value: `Sector ${index + 1}`,
                                  label: `Sector ${index + 1}`,
                                }),
                              )}
                              onChange={(sector) =>
                                billingState.change({
                                  ...billing,
                                  sector,
                                  county: "Bucuresti",
                                })
                              }
                              disabled={action.busy}
                              error={
                                billingErrors.sector
                                  ? copy(billingErrors.sector)
                                  : undefined
                              }
                            />
                          ) : (
                            <Field
                              label={copy("checkout.billingCounty")}
                              value={billing.county}
                              onChange={(county) =>
                                billingState.change({ ...billing, county })
                              }
                              error={
                                billingErrors.county
                                  ? copy(billingErrors.county)
                                  : undefined
                              }
                              disabled={action.busy}
                              inputStyle={{
                                borderRadius: 12,
                                backgroundColor: "#ffffff09",
                              }}
                            />
                          )}
                        </Grid>
                        {bucharest && (
                          <Text style={[p.tiny, { color: "#ffffff73" }]}>
                            {copy("checkout.bucharestAddressHint")}
                          </Text>
                        )}
                        <Field
                          label={copy("checkout.billingCountry")}
                          value={billing.country}
                          onChange={(country) =>
                            billingState.change({ ...billing, country })
                          }
                          error={
                            billingErrors.country
                              ? copy(billingErrors.country)
                              : undefined
                          }
                          disabled={action.busy}
                          inputStyle={{
                            borderRadius: 12,
                            backgroundColor: "#ffffff09",
                          }}
                        />
                      </View>
                      <CheckRow
                        plain
                        label={copy(
                          billingState.saved
                            ? "checkout.replaceSavedBilling"
                            : "checkout.rememberBilling",
                        )}
                        hint={copy("checkout.rememberBillingHint")}
                        checked={billingState.remember}
                        onChange={billingState.setRemember}
                        disabled={action.busy}
                      />
                    </>
                  )}
                </>
              )}
              {!!billingState.error && (
                <Feedback
                  compact
                  title={copy(billingState.error)}
                  retry={
                    billingState.error === "checkout.billingLoadFailed"
                      ? billingState.retry
                      : undefined
                  }
                />
              )}
            </View>
            {checkoutMessage ? (
              <Text accessibilityLiveRegion="polite" style={p.muted}>
                {copy(checkoutMessage)}
              </Text>
            ) : (
              !currentAction && action.feedback
            )}
            <View
              style={[
                p.line,
                {
                  paddingTop: 20,
                  flexDirection: wide ? "row" : "column",
                  alignItems: wide ? "center" : "stretch",
                  justifyContent: "space-between",
                  gap: 12,
                },
              ]}
            >
              <View>
                <Text style={p.tiny}>{copy("promotions.singlePayment")}</Text>
                <Text
                  style={{
                    marginTop: 4,
                    color: colors.text,
                    fontWeight: "700",
                    fontSize: 20,
                  }}
                >
                  {plan ? copy("promotions.amount", { amount: plan.amountRon }) : "—"}
                </Text>
              </View>
              <Action
                title={copy("promotions.payAndPromote")}
                icon={Megaphone}
                disabled={
                  action.busy ||
                  billingState.loading ||
                  profileLoading ||
                  profileError ||
                  !verified ||
                  plans.isFetching ||
                  !dates.includes(date) ||
                  !event ||
                  !plan ||
                  (placement === "home_banner" &&
                    (availability.isPending ||
                      availability.isError ||
                      !availability.data?.availableSlots))
                }
                onPress={checkout}
                style={{
                  minHeight: 48,
                  borderRadius: 999,
                  paddingHorizontal: 24,
                }}
              />
            </View>
          </>
        )}
      </View>
    </View>
  );
}
