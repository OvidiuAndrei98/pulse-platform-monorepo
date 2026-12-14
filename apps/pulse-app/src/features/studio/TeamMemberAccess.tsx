"use client";

import { useState } from "react";
import { CalendarDays, ScanLine, Shirt } from "lucide-react";
import { useTranslation } from "react-i18next";
import { desktopCopy, teamMemberAccess, type Assignment } from "@packages/app-core/studio/desktopEvent";
import { ActionButton } from "@/components/ui/ActionButton";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { RequestProgress } from "@/components/ui/RequestFeedback";
import choice from "./choice.module.css";
import s from "./teamMemberAccess.module.css";

type Props = {
  id: string;
  eventTitle: string;
  rows?: Assignment[];
  partial: boolean;
  busy: boolean;
  error: boolean;
  onClose(): void;
  onRevoke(item: Assignment): void;
};

export function TeamMemberAccess({ id, eventTitle, rows, partial, busy, error, onClose, onRevoke }: Props) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const [selected, select] = useState<Assignment>();
  const member = rows && teamMemberAccess(rows, id, selected);
  const pending = member?.pending;
  const title = pending
    ? t("memberConfirm", { role: t(pending.title) })
    : desktopCopy(i18n.language.startsWith("ro")).eventAccess;
  return (
    <ModalFrame open sheet label={title} className={choice.sheet} onClose={onClose} dismissible={!busy}>
      <ModalHeader title={title} onClose={onClose} disabled={busy} />
      <div className={s.body} data-testid="team-access" data-drawer-keyboard-scroll>
        {!rows ? <RequestProgress /> : !member || (selected && !pending) ? (
          <p role="status">{t("memberUnavailable")}</p>
        ) : (
          <>
            <div className={s.identity}>
              <span className={s.avatar} aria-hidden>{member.initials}</span>
              <div>
                <h3>{member.name}</h3>
                <p><CalendarDays size={15} aria-hidden />{eventTitle}</p>
              </div>
            </div>
            <ul className={s.roles}>
              {(pending ? [pending] : member.roles).map(({ item, title, subtitle }) => {
                const Icon = item.role === "entry" ? ScanLine : Shirt;
                return (
                  <li key={item.role} className={s.role}>
                    <span className={s.icon}><Icon aria-hidden size={20} /></span>
                    <div>
                      <strong>{t(title)}</strong>
                      <p>{t(subtitle)}</p>
                    </div>
                    {!pending && (
                      <ActionButton tone="ghost" className={s.revoke} disabled={busy}
                        aria-label={t("memberRevoke") + " · " + t(title)}
                        data-testid={"team-revoke-" + item.role} onClick={() => select(item)}>
                        {t("memberRevoke")}
                      </ActionButton>
                    )}
                  </li>
                );
              })}
            </ul>
            {partial && <p role="status">{t("memberPartial")}</p>}
            {pending && (
              <>
                <p aria-live="polite">
                  {member.roles.length > 1 ? t("memberOtherRoles") : t("teamRoleOnly")}
                </p>
                {error && <p role="alert">{t("teamFailure")}</p>}
                <div className={s.actions}>
                  <ActionButton tone="secondary" autoFocus disabled={busy} data-testid="team-access-cancel"
                    onClick={onClose}>{t("teamCancel")}</ActionButton>
                  <ActionButton busy={busy} data-testid="studio-memberRemove"
                    onClick={() => onRevoke(pending.item)}>{t("memberRemove")}</ActionButton>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </ModalFrame>
  );
}
