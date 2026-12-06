"use client";

import { MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { eventCities } from "@packages/app-core/events/constants";
import { ActionButton } from "@/components/ui/ActionButton";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { ThemedSelect } from "@/features/events/form/ThemedSelect";
import type { useHomeLocation } from "./useHomeLocation";

export function HomeCityDialog({ open, location, onChoose, onClose }: {
  open: boolean;
  location: ReturnType<typeof useHomeLocation>;
  onChoose: (city: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const locating = location.status === "locating";
  return <ModalFrame open={open} onClose={onClose} label={t("localHome.cityTitle")} testId="home-city-dialog" className="outline-none">
    <ModalHeader title={t("localHome.cityTitle")} onClose={onClose}
      description={location.city ? undefined : t("localHome." + location.status)} />
    <div className="space-y-4 p-5">
      <ThemedSelect value={location.city ?? ""} testId="home-city" icon={MapPin}
        placeholder={t("localHome.chooseCity")} options={eventCities.map(city => ({ value: city, label: city }))}
        onChange={onChoose} />
      {!location.city && <p className="text-sm leading-6 text-muted-foreground">{t("localHome.cityFallback")}</p>}
      <ActionButton tone="ghost" size="compact" busy={locating} onClick={location.retry} data-testid="home-city-retry">
        {t(locating ? "localHome.locating" : "common.retry")}
      </ActionButton>
    </div>
  </ModalFrame>;
}
