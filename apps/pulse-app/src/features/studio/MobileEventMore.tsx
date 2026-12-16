"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { History, Pencil, ScanLine, Shirt, UsersRound, X } from "lucide-react";
import { ProfileSettingsContent } from "@/components/profile/ProfileSettingsRow";
import settings from "@/components/profile/ProfileSettings.module.css";
import { studioEdition } from "@packages/app-core/studio/flow";
import { mobileEventActions, type MobileEventAction, type WorkspacePage } from "@packages/app-core/studio/workspace";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import type { Event } from "@/core/DataProvider";
import { deskLink, editLink, entryLink, reportLink, type EditionOrigin } from "./edition";
import { useStudio } from "./StudioWorkspace";
import { useStudioCancellation } from "./useStudioCancellation";
import s from "./mobileEventMore.module.css";

const icons = { team: UsersRound, scans: ScanLine, history: History, wardrobe: Shirt, edit: Pencil };

export function MobileEventMore({ event, pages, page, origin, active, disabled, readOnly, totals }: {
  event: Event; pages: WorkspacePage[]; page: WorkspacePage | "more"; origin: EditionOrigin;
  active: boolean; disabled: boolean; readOnly?: boolean;
  totals?: StudioOperations["scans"];
}) {
  const { t } = useTranslation();
  const { user, now } = useStudio();
  const params = useSearchParams();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const { id } = event;
  const { editable, canScan } = studioEdition(event, now);
  // The edition already checks cancellation. Other tools only need it when the menu opens.
  const { blocked } = useStudioCancellation(user, event, open && editable && readOnly === undefined);
  const actions = mobileEventActions(pages, editable && !(readOnly ?? blocked));
  if (!actions.length) return null;

  function href(action: Exclude<MobileEventAction, "history">) {
    const suffix = "&origin=" + origin;
    if (action === "team") return entryLink(id, "team", "event") + suffix;
    if (action === "scans") return reportLink(id, "scans", true) + suffix;
    if (action === "wardrobe") return deskLink(id, true) + suffix;
    const section = params.get("section");
    return editLink(id) + suffix + (section ? "&returnTab=" + encodeURIComponent(section) : "");
  }

  const historyDrawer = historyOpen && <ValidationHistoryDrawer eventId={id} title={event.title} startTime={event.startTime}
    totals={totals} onClose={() => setHistoryOpen(false)}
    onScan={canScan ? () => { setHistoryOpen(false); router.push(entryLink(id, "scan", "event")); } : undefined}/>;

  const menu = <Drawer open={open && !disabled} onOpenChange={setOpen} historyBack autoFocus>
    <DrawerTrigger asChild>
      <button type="button" disabled={disabled} data-testid="studio-edition-manage"
        aria-current={active ? "page" : undefined}>{t("studioFlow.quickMore")}</button>
    </DrawerTrigger>
    <DrawerContent className={s.sheet} overlayProps={{ className: s.shade }} aria-describedby={undefined}>
      <header className={s.header}>
        <DrawerTitle>{t("studioFlow.mEvent")}</DrawerTitle>
        <button type="button" data-testid="studio-more-close" aria-label={t("common.close")} onClick={() => setOpen(false)}><X size={18}/></button>
      </header>
      <div className={s.actions}>
        <div className={settings.group}>
          {actions.map(({ value, label }) => {
            const content = <ProfileSettingsContent icon={icons[value]} label={t("studioFlow." + label)} tint="#ff0446" />;
            const props = { className: settings.row, "data-testid": "event-more-" + value };
            if (value === "history") return <button key={value} type="button" {...props} onClick={() => {
              setOpen(false);
              setHistoryOpen(true);
            }}>{content}</button>;
            // The drawer added a history entry. Reuse it so Back goes straight to the source.
            return value === page
              ? <button key={value} type="button" aria-current="page" {...props} onClick={() => setOpen(false)}>{content}</button>
              : <Link key={value} {...props} href={href(value)} replace onNavigate={() => setOpen(false)}>{content}</Link>;
          })}
        </div>
      </div>
    </DrawerContent>
  </Drawer>;
  return <>{menu}{historyDrawer}</>;
}
