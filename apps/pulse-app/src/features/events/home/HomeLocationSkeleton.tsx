"use client";

import { useTranslation } from "react-i18next";
import { HomeCarouselSkeleton, Skeleton } from "@/components/ui/loading";

export function HomeLocationSkeleton() {
  const { t } = useTranslation();
  return <div data-testid="home-location-loading" role="status" aria-busy="true" aria-label={t("common.loading")}>
    <div className="app-page-gutter mx-auto mt-6 max-w-7xl">
      <Skeleton className="h-60 rounded-[26px] sm:h-80" />
    </div>
    <HomeCarouselSkeleton />
  </div>;
}
