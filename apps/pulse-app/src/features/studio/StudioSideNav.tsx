"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { LayoutGrid, Megaphone, ReceiptText, Settings, Wallet, WalletCards } from "lucide-react";
import { organizerDestinations, studioGroups } from "@packages/app-core/navigation/organizerWorkspace";
import { Avatar } from "./StudioShift";
import { useStudio } from "./StudioWorkspace";
import s from "./sideNav.module.css";

const icons = { promotions: Megaphone, finance: Wallet, invoicing: ReceiptText, profile: Settings, purchases: WalletCards };
type Section = keyof typeof icons;

export function studioAccountLink(page: Section) {
  if (page === "profile" || page === "promotions") return "/studio/" + page;
  return organizerDestinations[page].path + "?from=studio-account";
}

export function StudioSideNav({ current, disabled = false }: { current: Section; disabled?: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { user } = useStudio();
  return <nav className={s.sidebar} aria-label={t("studio")} inert={disabled}>
    <Link href={studioAccountLink("profile")} className={s.identity}>
      <Avatar user={user} />
      <div><strong>{user.properties.username || t("account")}</strong><p>{t("organizer")}</p></div>
    </Link>
    {studioGroups.map(group => <section key={group.label}>
      <h2>{t(group.label === "organization" ? "hub.workspace" : "account")}</h2>
      {group.label === "organization" && <Link href="/studio/account">
        <LayoutGrid aria-hidden size={20} />{t("hub.overview")}
      </Link>}
      {group.items.map(page => {
        const Icon = icons[page];
        return <Link key={page} href={studioAccountLink(page)} data-testid={"studio-nav-" + page}
          aria-current={page === current ? "page" : undefined}>
          <Icon aria-hidden size={20} />{t("hub." + page)}
        </Link>;
      })}
    </section>)}
  </nav>;
}
