import type { components } from "@packages/api-client/schema";
import { DISCOVERY_TIME_ZONE } from "../events/discoveryFilters";
import { normalizedCUI } from "../promotions/promotionBilling";

type Campaign = components["schemas"]["PromotionCampaignResponse"];
export type CampaignFilter = "all" | Campaign["status"];
export type Metric = { label: string; value: string; hint?: string };

export type StripeAccess = "setup" | "dashboard" | "ready";

type StripeProfile = Pick<
  components["schemas"]["OrganizerProfile"],
  "verificationStatus" | "isVerified" | "stripeAccountId" | "stripeReconnectRequired" | "stripeChargesEnabled" | "stripePayoutsEnabled"
>;

// Access to existing Stripe history is independent of permission to sell.
export function stripeAccess(profile?: StripeProfile | null): StripeAccess {
  if (profile?.verificationStatus !== "approved" || !profile.isVerified || !profile.stripeAccountId) return "setup";
  return !profile.stripeReconnectRequired && profile.stripeChargesEnabled && profile.stripePayoutsEnabled
    ? "ready"
    : "dashboard";
}

export function studioCopy(language: string) {
  const ro = language.startsWith("ro");
  return {
    create: ro ? "Promovare nouă" : "New promotion",
    subtitle: ro
      ? "Urmărește vizibilitatea evenimentelor tale."
      : "Track how people discover your events.",
    campaigns: ro ? "Campaniile tale" : "Your campaigns",
    campaign: ro ? "Campanie" : "Campaign",
    eventAndPlacement: ro ? "Eveniment și plasare" : "Event and placement",
    period: ro ? "Perioadă" : "Period",
    search: ro ? "Caută după eveniment" : "Search by event",
    noMatch: ro
      ? "Nicio campanie pentru această căutare."
      : "No campaigns match these filters.",
    impressions: ro ? "Afișări" : "Impressions",
    clicks: ro ? "Accesări" : "Clicks",
    scope: ro ? "Toate campaniile" : "All campaigns",
    ratio: ro ? "Accesări din afișări" : "Clicks per impression",
    payment: ro ? "Plată" : "Payment",
    paid: ro ? "Confirmată" : "Confirmed",
    pending: ro ? "În așteptare" : "Pending",
    unknown: ro ? "Neconfirmată" : "Unconfirmed",
    refunded: ro ? "Rambursată" : "Refunded",
    partial: ro ? "Rambursată parțial" : "Partially refunded",
    noInvoice: ro ? "Neemisă" : "Not issued",
    verifiedOnly: ro
      ? "Ai nevoie de o firmă verificată pentru a plăti promovarea."
      : "You need a verified company to pay for a promotion.",
    filters: {
      all: ro ? "Toate" : "All",
      active: ro ? "Active" : "Active",
      scheduled: ro ? "Programate" : "Scheduled",
      pending_payment: ro ? "În așteptare" : "Pending",
      completed: ro ? "Încheiate" : "Completed",
      cancelled: ro ? "Anulate" : "Cancelled",
    },
    provider: ro ? "Furnizorul de facturare" : "Invoicing provider",
    selected: ro ? "Selectat" : "Selected",
    saved: ro ? "Integrare salvată" : "Saved integration",
    afterVerification: ro
      ? "Selecția se aplică după verificare și salvare."
      : "Changes apply after verification and saving.",
    invoiceOptionsMissing: ro
      ? "Furnizorul nu a returnat serii sau cote de TVA. Verifică setările firmei la furnizor și reîncarcă opțiunile."
      : "The provider returned no invoice series or VAT rates. Check your company settings there and reload the options.",
    invoiceOptionsChanged: ro
      ? "Seria sau cota de TVA salvată nu mai este disponibilă. Alege o opțiune validă înainte de salvare."
      : "The saved series or VAT rate is no longer available. Choose an available option before saving.",
    integration: ro ? "Integrare" : "Integration",
    history: ro ? "Facturi" : "Invoices",
    automation: ro ? "Automatizări" : "Automation",
    credentials: ro ? "Date de conectare" : "Connection details",
    issued: ro ? "Emise" : "Issued",
    processing: ro ? "În lucru" : "In progress",
    attention: ro ? "Necesită atenție" : "Needs attention",
    buyerInvoices: ro
      ? "Facturi pentru cumpărătorii de bilete"
      : "Invoices for ticket buyers",
    refunds: ro ? "Rambursări" : "Refunds",
    charges: ro ? "Plăți cu cardul" : "Card payments",
    transfers: ro ? "Transferuri către bancă" : "Bank payouts",
    enabled: ro ? "Active" : "Enabled",
    disabled: ro ? "Inactive" : "Disabled",
    beforeStripe: ro ? "Sold estimat organizator" : "Estimated organizer balance",
    fees: ro ? "Comisionul raportat" : "Reported fee",
    paidByCustomers: ro
      ? "Total încasat de la clienți"
      : "Total paid by customers",
    finance: ro
      ? "Vânzări, rambursări și încasări prin Stripe."
      : "Sales, refunds and Stripe payments.",
    stripe: ro ? "Deschide Stripe" : "Open Stripe",
    activity: ro ? "Activitate pe eveniment" : "Activity by event",
    refresh: ro ? "Actualizează" : "Refresh",
    back: ro ? "Înapoi" : "Back",
  };
}

type InvoiceOptions = components["schemas"]["InvoicingProviderOptionsResponse"];
type InvoicePayload = components["schemas"]["InvoicingSettingsPayload"];
type SavedSettings = components["schemas"]["InvoicingSettingsResponse"];
type Company = Pick<components["schemas"]["OrganizerProfile"], "isVerified" | "verificationStatus" | "cui">;

/** Only explicitly published fields can populate a form. Reconnecting always starts with a blank secret. */
export function invoiceDraft(provider: InvoicePayload["provider"], saved?: SavedSettings, company?: Company): InvoicePayload {
  const same = saved?.connected && saved.provider === provider;
  return {
    provider, apiToken: "", accountEmail: saved?.accountEmail ?? "",
    companyVatCode: saved?.companyVatCode || company?.cui || "",
    seriesName: same ? saved.seriesName ?? "" : "", vatName: same ? saved.vatName ?? "" : "",
    vatPercentage: same ? saved.vatPercentage : 0, enabled: same ? saved.enabled : true,
    sendEmail: same ? saved.sendEmail : true, sendToSpv: provider === "oblio" && (!same || saved.sendToSpv),
  };
}

export function invoiceConnection(draft: InvoicePayload, saved?: SavedSettings, company?: Company) {
  const accountEmail = draft.accountEmail.trim();
  const companyVatCode = draft.companyVatCode.toUpperCase().replace(/\s+/g, "");
  const cui = normalizedCUI(companyVatCode);
  const apiToken = draft.apiToken?.trim() || undefined;
  const reuse = !!saved?.connected && saved.credentialsConfigured && saved.provider === draft.provider &&
    saved.accountEmail === accountEmail && normalizedCUI(saved.companyVatCode ?? "") === cui;
  const verified = !!company?.isVerified && company.verificationStatus === "approved";
  const validCui = /^\d{2,10}$/.test(cui) && (!company || normalizedCUI(company.cui) === cui);
  const validEmail = /^[^@\s]+@[^@\s]+$/.test(accountEmail);
  const options = { provider: draft.provider, accountEmail, companyVatCode, apiToken };
  return {
    validEmail, validCui, reuse, verified, options,
    ready: verified && validCui && validEmail && (!!apiToken || reuse),
    payload: { ...draft, ...options, sendToSpv: draft.provider === "oblio" && draft.sendToSpv },
  };
}
type InvoiceSelection = Pick<
  components["schemas"]["InvoicingSettingsPayload"],
  "seriesName" | "vatName" | "vatPercentage"
>;

/** Suggest defaults on first setup only. Never silently replace a saved fiscal choice. */
export function invoiceSelection(
  options: InvoiceOptions,
  current: InvoiceSelection,
): InvoiceSelection {
  if (current.seriesName || current.vatName || current.vatPercentage)
    return {
      seriesName: current.seriesName,
      vatName: current.vatName,
      vatPercentage: current.vatPercentage,
    };
  const series = options.series.find((s) => s.default) ?? options.series[0];
  const rate = options.vatRates.find((v) => v.default) ?? options.vatRates[0];
  return {
    seriesName: series?.name ?? "",
    vatName: rate?.name ?? "",
    vatPercentage: rate?.percentage ?? 0,
  };
}

export function invoiceSelectionIssue(
  options: InvoiceOptions,
  selection: InvoiceSelection,
): "invoiceOptionsMissing" | "invoiceOptionsChanged" | null {
  if (!options.series.length || !options.vatRates.length)
    return "invoiceOptionsMissing";
  if (
    !options.series.some((s) => s.name === selection.seriesName) ||
    !options.vatRates.some(
      (v) =>
        v.name === selection.vatName &&
        v.percentage === selection.vatPercentage,
    )
  )
    return "invoiceOptionsChanged";
  return null;
}

export function campaignMetrics(
  campaigns: readonly Pick<Campaign, "impressionsCount" | "clicksCount">[],
  language: string,
  totals = true,
): Metric[] {
  const labels = studioCopy(language);
  const impressions = campaigns.reduce(
    (sum, item) => sum + item.impressionsCount,
    0,
  );
  const clicks = campaigns.reduce((sum, item) => sum + item.clicksCount, 0);
  const locale = language.startsWith("ro") ? "ro-RO" : "en-GB";
  const hint = totals ? labels.scope : undefined;
  return [
    {
      label: labels.impressions,
      value: impressions.toLocaleString(locale),
      hint,
    },
    { label: labels.clicks, value: clicks.toLocaleString(locale), hint },
    {
      label: "CTR",
      value: impressions
        ? (clicks / impressions).toLocaleString(locale, {
            style: "percent",
            maximumFractionDigits: 2,
          })
        : "—",
      hint: labels.ratio,
    },
  ];
}

export function filterCampaigns<
  T extends Pick<Campaign, "status" | "eventTitle">,
>(campaigns: readonly T[], status: CampaignFilter, search: string) {
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const term = normalize(search.trim());
  return campaigns
    .filter(
      (c) =>
        (status === "all" || c.status === status) &&
        normalize(c.eventTitle).includes(term),
    )
    .sort(
      (a, b) => Number(b.status === "active") - Number(a.status === "active"),
    );
}

export function campaignPeriod(
  campaign: Pick<Campaign, "startsAt" | "endsAt">,
  language: string,
  display: "full" | "compact" = "full",
) {
  const format = new Intl.DateTimeFormat(
    language.startsWith("ro") ? "ro-RO" : "en-GB",
    { dateStyle: "medium", timeZone: DISCOVERY_TIME_ZONE },
  );
  const from = new Date(campaign.startsAt);
  // Campaign windows are half-open in Europe/Bucharest.
  const through = new Date(Date.parse(campaign.endsAt) - 1);
  if (display === "compact" && through >= from && typeof format.formatRange === "function") {
    return format.formatRange(from, through);
  }
  const start = format.format(from);
  const end = format.format(through);
  return start === end ? start : start + " – " + end;
}

// A cancelled campaign can also be the result of a paid event being cancelled.
// The URL used to return from Checkout is never payment evidence.
export function campaignPayment(
  c: Pick<Campaign, "status" | "invoiceRefundStatus" | "invoiceStatus">,
) {
  if (c.invoiceRefundStatus === "full") return "refunded";
  if (c.invoiceRefundStatus === "partial") return "partial";
  if (c.status === "pending_payment") return "pending";
  if (c.status === "cancelled" && !c.invoiceStatus) return "unknown";
  return "paid";
}

// Keep the same receipt and payment evidence on web, tablet and phone.
export function campaignReceipt(
  campaign: Campaign,
  language: string,
  translate: (key: string) => string,
  amount: string,
) {
  const labels = studioCopy(language);
  const payment = campaignPayment(campaign);
  const period = campaignPeriod(campaign, language);
  const placement = translate(campaign.placement === "feed" ? "promotions.feedName" : "promotions.bannerName");
  const plan = translate("promotions.plans." + campaign.plan + ".name");
  const invoice = campaign.invoiceStatus
    ? translate("promotions.invoiceStatus." + campaign.invoiceStatus)
    : labels.noInvoice;
  const offer = [
    [translate("promotions.placement"), placement],
    [translate("promotions.plan"), plan],
  ];
  const billing = [
    [translate("promotions.singlePayment"), amount],
    [labels.payment, labels[payment]],
    [translate("promotions.invoiceStatusLabel"), invoice],
  ];
  return {
    title: campaign.eventTitle,
    status: campaign.status,
    statusLabel: translate("promotions.status." + campaign.status),
    parent: translate("studioFlow.hub.promotions"),
    results: language.startsWith("ro") ? "Rezultatele campaniei" : "Campaign results",
    caption: labels.campaign,
    billingTitle: language.startsWith("ro") ? "Plată și factură" : "Payment and invoice",
    offer: [...offer, [labels.period, period]],
    billing,
    compact: [...offer, ...billing],
    pending: campaign.status === "pending_payment" ? translate("promotions.paymentAwaiting") : undefined,
    metrics: campaign.status === "pending_payment" ? [] : campaignMetrics([campaign], language, false),
  };
}
export type CampaignReceipt = ReturnType<typeof campaignReceipt>;
