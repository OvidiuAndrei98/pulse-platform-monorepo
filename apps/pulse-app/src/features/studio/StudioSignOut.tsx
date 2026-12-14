"use client";

import { useEffect, useState } from "react";
import { LogOut, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useDataProvider } from "@/core/DataProviderContext";
import { ProfileSettingsRow } from "@/components/profile/ProfileSettingsRow";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { ActionButton } from "@/components/ui/ActionButton";
import { pendingAdmissionsForUser } from "@/features/tickets/offlineValidationStore";

export function StudioSignOut({ variant }: { variant: "desktop" | "profile" | "device" }) {
  const { t } = useTranslation();
  const { user, logout } = useDataProvider();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState<number | null>();
  const id = user?.properties.id;
  useEffect(() => {
    let active = true;
    if (confirm && id) void pendingAdmissionsForUser(id).then(count => {
      if (active) setPending(count);
    }, () => {
      if (active) setPending(null);
    });
    return () => { active = false; };
  }, [confirm, id]);
  const cancel = () => setConfirm(false);
  const request = () => { setPending(undefined); setConfirm(true); };
  const label = t("dashboardNav.logout");
  return <>
    {variant === "profile" ? (
      <ProfileSettingsRow icon={LogOut} label={label} tint="#f87171" danger trailing={false}
        data-testid="studio-signout" aria-haspopup="dialog" onClick={request} />
    ) : (
      <button type="button" aria-haspopup="dialog" onClick={request}
        data-testid={variant === "device" ? "studio-device-signout" : "studio-signout"}>
        <LogOut aria-hidden size={19} />{variant === "desktop" ? <><span>{label}</span><ChevronRight aria-hidden size={14} /></> : label}
      </button>
    )}
    {confirm && <ModalFrame open onClose={cancel} label={label} sheet>
      <ModalHeader title={label} onClose={cancel} />
      <div className="space-y-4 p-5 text-sm">
        <p>{t("studioFlow.profileSettings.browserDrafts")}</p>
        {pending === undefined ? <p role="status">{t("common.loading")}</p> : pending !== 0 &&
          <p role="alert" className="text-amber-300">{pending === null ? t("studioFlow.profileSettings.unknown") :
            t("studioFlow.profileSettings.unsynced", { count: pending })}</p>}
        <div className="flex flex-wrap gap-3">
          <ActionButton type="button" tone="secondary" onClick={cancel}>{t("common.back")}</ActionButton>
          <ActionButton type="button" data-testid="studio-signout-confirm" disabled={pending === undefined || !id}
            onClick={logout}>{label}</ActionButton>
        </div>
      </div>
    </ModalFrame>}
  </>;
}
