"use client";

import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { operationEventOptions, showOperationEventPicker, type OperationCatalog } from "@packages/app-core/studio/operationEvents";
import { deskLink, entryLink, reportLink } from "./edition";
import { StudioChoice } from "./StudioChoice";
import { useStudio } from "./StudioWorkspace";

type Props = {
  event: { id: string; title: string };
  disabled?: boolean;
};

export function OrganizerEventPicker({ area, ...props }: Props & { area: "team" | "scans" }) {
  const { events, user } = useStudio();
  return <StudioEventPicker {...props} catalog={{ area, events, ownerId: user.properties.id }} />;
}

export function StudioEventPicker({ event, catalog, disabled }: Props & { catalog: OperationCatalog }) {
  const router = useRouter();
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const options = operationEventOptions(catalog, event.id, i18n.language.startsWith("ro"));
  const { area } = catalog;
  if (!showOperationEventPicker(area, options.length)) {
    return area === "team" ? <strong>{event.title}</strong> : <span>{event.title}</span>;
  }
  function select(id: string) {
    if (disabled || id === event.id || !options.some(option => option.value === id)) return;
    const url = area === "team" ? entryLink(id, "team") : area === "scans" ? reportLink(id, "scans") : deskLink(id);
    router.replace(url, { scroll: false });
  }
  return <StudioChoice eventPicker value={event.id} placeholder={t("switchEvent")} options={options}
    disabled={disabled} testId={area + "-event-picker"} onChange={select} />;
}
