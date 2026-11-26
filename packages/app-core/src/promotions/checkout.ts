import { productToday } from "../events/discoveryFilters";

type Checkout = { campaignId: string; checkoutUrl: string };
type Plan = { id: string; placement: string; amountRon: number; acceptsExpectedTotal?: boolean };
type Campaign = { id: string; eventId: string; plan: string; placement: string; startsAt: string; status: string; amountRon: number };

export class PromotionQuoteError extends Error {
  constructor(readonly reason: "priceChanged" | "unverified") {
    super(reason);
  }
}

export function createPromotionCheckoutGuard() {
  // A legacy API can create a reservation even when the subsequent read fails.
  // Retry that read for the same intent, without posting another checkout.
  let pending: { key: string; checkout: Checkout } | undefined;
  return async function prepare(options: {
    plan: Plan;
    eventId: string;
    startDate: string;
    key: string;
    create(price: { expectedTotalBani?: number }): Promise<Checkout>;
    campaigns(): Promise<readonly Campaign[] | null>;
  }): Promise<Checkout> {
    const { plan, key } = options;
    const total = plan.amountRon * 100;
    if (!Number.isSafeInteger(total) || total <= 0) throw new PromotionQuoteError("unverified");
    if (pending?.key !== key) pending = undefined;
    if (!pending && plan.acceptsExpectedTotal === true) {
      return options.create({ expectedTotalBani: total });
    }
    const checkout = pending?.checkout ?? await options.create({});
    if (!checkout?.campaignId || !checkout.checkoutUrl) throw new PromotionQuoteError("unverified");
    pending = { key, checkout };
    let campaigns;
    try {
      campaigns = await options.campaigns();
    } catch {
      throw new PromotionQuoteError("unverified");
    }
    const row = campaigns?.find(campaign => campaign.id === checkout.campaignId);
    if (!row || row.eventId !== options.eventId || row.plan !== plan.id ||
        row.placement !== plan.placement || row.status !== "pending_payment" ||
        !Number.isFinite(Date.parse(row.startsAt)) || productToday(new Date(row.startsAt)) !== options.startDate) {
      throw new PromotionQuoteError("unverified");
    }
    if (row.amountRon !== plan.amountRon) throw new PromotionQuoteError("priceChanged");
    pending = undefined;
    return checkout;
  };
}
