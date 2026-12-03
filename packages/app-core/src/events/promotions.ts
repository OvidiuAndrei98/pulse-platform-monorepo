type Promotion<E extends { id: string }> = { placement: string; event: E; campaignId: string };

export const PROMOTION_REFRESH_MS = 60_000;

export function promotionIsCurrent(promotion: { endsAt?: string; event: { endTime: string } }, now: number) {
  return Date.parse(promotion.event.endTime) > now &&
    (promotion.endsAt === undefined || Date.parse(promotion.endsAt) > now);
}

export function nextPromotionExpiry(promotions: readonly { endsAt?: string; event: { endTime: string } }[], now: number) {
  let next: number | undefined;
  for (const promotion of promotions) {
    const expiry = Math.min(Date.parse(promotion.event.endTime), promotion.endsAt === undefined ? Infinity : Date.parse(promotion.endsAt));
    if (expiry > now && (next === undefined || expiry < next)) next = expiry;
  }
  return next;
}

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

export function promotionOrder(seed: string, eventId: string) {
  return hash(`${seed}:${eventId}`);
}

export function mixFeedPromotions<E extends { id: string }>(
  events: readonly E[],
  promotions: readonly Promotion<E>[],
  seed: string,
  matches: (event: E) => boolean = () => true,
  maxPromoted = 2,
) {
  return mixFeedPromotionItems(events, promotions, seed, matches, maxPromoted).map(item => item.event);
}

/** A standard badge can appear at the event's natural rank without consuming an insertion. */
export function mixFeedPromotionItems<E extends { id: string }>(
  events: readonly E[],
  promotions: readonly Promotion<E>[],
  seed: string,
  matches: (event: E) => boolean,
  maxPromoted: number,
  previewSize = Infinity,
): { event: E; campaignId?: string; paidInsertion?: true }[] {
  const eligible = promotions
    .filter((campaign) => campaign.placement === "feed" && matches(campaign.event))
    .filter(
      (campaign, index, items) =>
        items.findIndex((item) => item.event.id === campaign.event.id) === index,
    );
  const campaignsByEvent = promotionCampaignsByEvent(eligible);
  const promoted = eligible
    .sort(
      (first, second) => promotionOrder(seed, first.event.id) - promotionOrder(seed, second.event.id),
    )
    .slice(0, Math.min(maxPromoted, previewSize));
  const promotedIds = new Set(promoted.map((campaign) => campaign.event.id));
  const mixed: { event: E; campaignId?: string; paidInsertion?: true }[] = events
    .filter((event) => !promotedIds.has(event.id))
    .map(event => ({ event, campaignId: campaignsByEvent.get(event.id)?.campaignId }));

  for (const campaign of promoted) {
    const availableEarlyPositions = Math.min(5, mixed.length, previewSize - promoted.length);
    const position = availableEarlyPositions
      ? 1 + (hash(`${seed}:position:${campaign.event.id}`) % availableEarlyPositions)
      : 0;
    mixed.splice(position, 0, { event: campaign.event, campaignId: campaign.campaignId, paidInsertion: true });
  }

  return mixed;
}

export function promotionCampaignsByEvent<E extends { id: string }, P extends Promotion<E>>(
  promotions: readonly P[],
) {
  return new Map(promotions.map((campaign) => [campaign.event.id, campaign]));
}
