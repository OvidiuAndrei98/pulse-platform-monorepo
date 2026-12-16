"use client";

import { GlassSegmentedControl } from "@/components/ui/GlassSegmentedControl";
import { List, Map as MapIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

export function EventViewToggle({
  view,
  onChange,
}: {
  view: "list" | "map";
  onChange: (view: "list" | "map") => void;
}) {
  const { t } = useTranslation();
  const list = t("eventMap.list");
  const map = t("eventMap.map");
  return <GlassSegmentedControl value={view} onChange={onChange} options={[
    { value: "list", label: list, testId: "events-list-toggle", content: <>
      <List className="h-4 w-4 transition-colors" />
      <span className="hidden sm:inline">{list}</span>
    </> },
    { value: "map", label: map, testId: "events-map-toggle", content: <>
      <MapIcon className="h-4 w-4 transition-colors" />
      <span className="hidden sm:inline">{map}</span>
    </> },
  ]} />;
}
