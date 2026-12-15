"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useDataProvider } from "@/core/DataProviderContext";
import { RequestProgress } from "@/components/ui/RequestFeedback";
import { WardrobePage } from "@/features/wardrobe/Wardrobe";
import { StudioRedirect } from "../dashboard/components/StudioRedirect";

function WardrobeRoute() {
  const { loading, isOrganizer } = useDataProvider();
  const staff = useSearchParams().get("staff");
  if (loading) return <RequestProgress />;
  if (isOrganizer || staff === "true" || staff === "1") return <StudioRedirect to="/studio/desk" />;
  return <WardrobePage />;
}

export default function Page() {
  return <Suspense fallback={<RequestProgress />}><WardrobeRoute /></Suspense>;
}
