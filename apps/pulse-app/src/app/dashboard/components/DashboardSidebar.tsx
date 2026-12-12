"use client";

import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { BottomNavSurface } from "@/components/BottomNav";
import { Suspense, startTransition, useOptimistic, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft, ArrowUpRight, Calendar, LayoutDashboard, LogOut, Megaphone,
  ChevronRight, ScanLine, Plus, QrCode, ReceiptText, ShieldCheck, Shirt, Ticket, User, WalletCards,
} from "lucide-react";
import { routeForPlatform } from "@/lib/native/navigation";
import { ActionLink } from "@/components/ui/ActionButton";
import { useDataProvider } from "@/core/DataProviderContext";
import {
  organizerDestinations, organizerNavigation, studioGroups, studioTabs, studioTabFor, type OrganizerDestination,
} from "@packages/app-core/navigation/organizerWorkspace";

const icons = {
  overview: LayoutDashboard, events: Calendar, promotions: Megaphone,
  scanner: QrCode, wardrobe: Shirt, finance: WalletCards,
  invoicing: ReceiptText, profile: User, purchases: Ticket,
};

function WorkspaceNavigation({ utilitiesOnly = false }: { utilitiesOnly?: boolean }) {
  const pathname = usePathname();
  const { isOrganizer, isAdmin, logout } = useDataProvider();
  const { t } = useTranslation();
  const linkStyle = "flex min-h-11 items-center gap-3 rounded-full px-3 py-2 text-sm transition-colors hover:bg-white/5 hover:text-foreground";
  function item(id: OrganizerDestination, path: string = organizerDestinations[id].path) {
    const { label } = organizerDestinations[id];
    const active = pathname === path || (id !== "overview" && pathname.startsWith(path + "/"));
    const Icon = icons[id];
    return <Link key={id} href={path} aria-current={active ? "page" : undefined}
      data-testid={`dashboard-sidebar-nav-${id}`}
      className={`${linkStyle} ${active ? "bg-[#1c1418] font-semibold text-primary ring-1 ring-white/10" : "text-muted-foreground"}`}>
      <Icon aria-hidden size={18} className={active ? "shrink-0 text-primary" : "shrink-0"} />
      <span>{t(`dashboardNav.${label}`)}</span>
    </Link>;
  }

  return <nav aria-label={t("dashboardNav.organizer")} className="space-y-5 px-4 py-4">
    {utilitiesOnly ? null : isOrganizer ? <>
      <ActionLink href="/dashboard/events/new" className="w-full">
        <Plus aria-hidden size={18} /> {t("dashboardNav.newEvent")}
      </ActionLink>
      {organizerNavigation.map(group => <div key={group.label}>
        <p className="mb-1 px-3 text-xs font-medium text-muted-foreground">{t(`dashboardNav.${group.label}`)}</p>
        {group.items.map(id => item(id))}
      </div>)}
    </> : <div>{item("scanner")}{item("profile", "/users/me")}</div>}
    <div className="border-t border-white/10 pt-3 text-muted-foreground">
      <Link href="/" className={linkStyle}>
        <ArrowUpRight aria-hidden size={18} className="shrink-0" /> {t("dashboardNav.openSpottr")}
      </Link>
      {isAdmin && <Link href="/admin" className={linkStyle}>
        <ShieldCheck aria-hidden size={18} className="shrink-0" /> {t("dashboardNav.administration")}
      </Link>}
      <button type="button" className={`${linkStyle} w-full text-left`} onClick={() => { logout(); }}>
        <LogOut aria-hidden size={18} className="shrink-0" /> {t("dashboardNav.logout")}
      </button>
    </div>
  </nav>;
}

export function OrganizerSidebar() {
  const { t } = useTranslation();
  return <aside data-testid="dashboard-sidebar"
    className="fixed inset-y-0 left-0 z-30 hidden w-60 overflow-y-auto overscroll-contain border-r border-white/10 bg-[#101012] lg:block">
    <div className="px-7 pb-1 pt-7">
      <img src="/spottr-logo-desktop.svg" alt="SPOTTR" width="148" height="25" />
      <p className="mt-2 text-[13px] text-muted-foreground">{t("dashboardNav.studioAccount")}</p>
    </div>
    <WorkspaceNavigation />
  </aside>;
}

const dockIcons = { events: Calendar, scanner: ScanLine, wardrobe: Shirt };

export function StudioHub() {
  const { t } = useTranslation();
  const { user } = useDataProvider();
  const name = user?.properties.username || t("dashboardNav.organizer");
  return <main className="mx-auto max-w-xl space-y-5 px-5 pt-4">
    <h1 className="text-[28px] font-bold tracking-tight">Studio</h1>
    <div className="flex items-center gap-3.5">
      <div className="grid size-14 shrink-0 place-items-center rounded-full bg-[var(--ui-profile-panel)] text-lg font-bold">
        {name.slice(0, 2).toUpperCase()}
      </div>
      <div className="min-w-0"><p className="truncate text-lg font-bold">{name}</p>
        <p className="text-sm text-muted-foreground">{t("dashboardNav.studioAccount")}</p></div>
    </div>
    {studioGroups.map(group => <section key={group.label}>
      <h2 className="mb-2 text-lg font-bold">{t("dashboardNav." + group.label)}</h2>
      <div className="overflow-hidden rounded-[24px] bg-[var(--ui-profile-panel)]">
        {group.items.map(id => {
          const Icon = icons[id];
          return <Link key={id} href={organizerDestinations[id].path} data-testid={"dashboard-nav-" + id}
            className="flex items-center gap-4 px-4 hover:bg-white/5">
            <Icon size={20} className={id === "finance" || id === "purchases" ? "text-emerald-300" : id === "invoicing" ? "text-amber-300" : "text-primary"} />
            <div className="min-w-0 flex-1 py-4">
              <p className="font-semibold">{t("dashboardNav." + organizerDestinations[id].label)}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">{t("dashboardNav." + id + "Hint")}</p>
            </div>
            <ChevronRight className="text-muted-foreground" size={18} />
          </Link>;
        })}
      </div>
    </section>)}
    <WorkspaceNavigation utilitiesOnly />
  </main>;
}

function StudioNavigation() {
  const pathname = usePathname();
  const query = useSearchParams();
  const { t } = useTranslation();
  const { isOrganizer } = useDataProvider();
  const current = organizerNavigation.flatMap(group => [...group.items]).find(id => organizerDestinations[id].path === pathname);
  const eventChild = pathname.startsWith("/dashboard/events/");
  const active = studioTabFor(eventChild ? "event" : current ?? "studio");
  const router = useRouter();
  const [selected, select] = useOptimistic(studioTabs.indexOf(active));
  const operation = current === "wardrobe";
  const eventId = query.get("eventId");
  const backToEvent = eventId && query.get("from") === "event";
  const source = new URLSearchParams();
  if (query.get("origin") === "dashboard") source.set("from", "dashboard");
  for (const name of ["q", "filter"]) {
    const value = query.get(name);
    if (value) source.set(name, value);
  }
  const back = !isOrganizer ? "/users/me" : query.get("from") === "studio-account" ? "/studio/account" : backToEvent
    ? routeForPlatform("/dashboard/events/" + encodeURIComponent(eventId) + (source.size ? "?" + source : ""))
    : pathname === "/dashboard/company" ? "/dashboard/profile"
    : active === "studio" && pathname !== "/dashboard/studio" && !query.has("new") ? "/dashboard/studio" : "/dashboard";
  const guard = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (document.querySelector('[data-studio-busy="true"]')) event.preventDefault();
  };
  const showHeader = operation || (active === "studio" && pathname !== "/dashboard/studio");
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const focus = () => setKeyboard(document.activeElement?.matches("input,textarea,[contenteditable=true]") ?? false);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", focus);
    return () => {
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", focus);
    };
  }, []);
  return <>
    {showHeader && <header data-testid="dashboard-header"
      className="mx-auto flex min-h-16 max-w-[1120px] items-center gap-3 px-5 py-2 sm:px-8 lg:hidden">
      <Link onClick={guard} href={back} aria-label={t("common.back")} className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10">
        <ArrowLeft aria-hidden size={19} />
      </Link>
      <h1 className="text-xl font-semibold">{t("dashboardNav." + (current ? organizerDestinations[current].label : "company"))}</h1>
    </header>}
    {backToEvent && current !== "scanner" && <Link onClick={guard} href={back} className="studio-operation-back mx-auto hidden max-w-[1120px] items-center gap-2 px-8 pt-5 text-sm lg:flex">
      <ArrowLeft size={16}/> {t("common.back")}
    </Link>}
    {isOrganizer && !eventChild && !keyboard && <nav data-testid="studio-dock" aria-label="Studio" className="studio-dock lg:hidden">
      <BottomNavSurface activeIndex={selected} indicatorIndex={selected}
        items={studioTabs.map(id => {
          const Icon = id === "overview" || id === "studio" ? undefined : dockIcons[id];
          return {
            url: id === "studio" ? "/dashboard/studio" : organizerDestinations[id].path,
            testId: "dashboard-nav-" + id,
            label: id === "studio" ? "Studio" : t("dashboardNav." + organizerDestinations[id].label),
            icon: Icon && <Icon aria-hidden size={26} strokeWidth={2} />,
          };
        })}
        handleTabClick={(index, url) => {
          if (document.querySelector('[data-studio-busy="true"]')) return;
          if (url === pathname && selected === index) {
            window.scrollTo({top:0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
          } else startTransition(() => { select(index); router.push(url); });
        }} />
    </nav>}
  </>;
}

export function OrganizerHeader() {
  return <Suspense fallback={null}><StudioNavigation /></Suspense>;
}
