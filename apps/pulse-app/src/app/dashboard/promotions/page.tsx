"use client";

import { useSearchParams } from "next/navigation";
import { useDataProvider } from "@/core/DataProviderContext";
import { OrganizerPromotions } from "@/features/promotions/OrganizerPromotions";

// Keep existing receipt links and Stripe return URLs on the dashboard route.
export default function PromotionsPage() {
  const { user } = useDataProvider();
  const receipt = useSearchParams().get("receipt");
  return <OrganizerPromotions key={user?.properties.id + ":" + (receipt ?? "")} receiptOnly={!!receipt} />;
}
