"use client";

import { useEffect, useMemo, useState } from "react";
import { PublicEventsService, type PromotedEvent } from "@/core/DataProvider";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { nextPromotionExpiry, PROMOTION_REFRESH_MS, promotionIsCurrent } from "@packages/app-core/events/promotions";

const emptyPromotions: PromotedEvent[] = [];

export function useActivePromotions(viewerId: string | undefined, enabled: boolean) {
  const { data, retry } = useCachedClientQuery(
    enabled ? `promotions:${viewerId ?? "guest"}` : null,
    PublicEventsService.getPromotedEvents,
    emptyPromotions,
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const refreshWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      void retry();
    };
    const timer = window.setInterval(refreshWhenVisible, PROMOTION_REFRESH_MS);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [enabled, retry]);
  useEffect(() => {
    const expiry = nextPromotionExpiry(data, now);
    if (expiry === undefined) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(PROMOTION_REFRESH_MS, Math.max(1, expiry - Date.now() + 1)));
    return () => window.clearTimeout(timer);
  }, [data, now]);
  return useMemo(() => {
    const asOf = Math.max(now, Date.now());
    return data.filter((campaign) => promotionIsCurrent(campaign, asOf));
  }, [data, now]);
}
