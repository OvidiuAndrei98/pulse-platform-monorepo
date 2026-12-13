"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CalendarDays, ChevronRight, ScanLine, Shirt } from "lucide-react";
import { ApiClient, ApiError } from "@packages/api-client/client";
import { type User } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { getOfflineValidationEvents } from "@/features/tickets/offlineValidationStore";
import { studioOperatorStations, type StudioOperatorStation } from "@packages/app-core/studio/operators";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import { deskLink, entryLink } from "./edition";
import s from "./shift.module.css";

type Station = Omit<StudioOperatorStation, "desk" | "scan">;

async function loadShifts(user: User, signal: AbortSignal, deskOnly: boolean) {
  const [entry, desk] = await Promise.allSettled([
    deskOnly ? Promise.resolve([]) : user.getValidationEvents().catch(async error => {
      if (error instanceof ApiError && error.status < 500) throw error;
      const cached = await getOfflineValidationEvents(user.properties.id);
      if (!cached.length) throw error;
      return cached.map(event => ({ ...event, canManage: false }));
    }),
    ApiClient.instance.get("/wardrobe/events", { signal, cache: "no-store" }),
  ]);
  return {
    items: studioOperatorStations(
      entry.status === "fulfilled" ? entry.value : [],
      desk.status === "fulfilled" ? desk.value : [],
      Date.now(),
    ),
    failed: entry.status === "rejected" || desk.status === "rejected",
  };
}

function stationLink(item: StudioOperatorStation) {
  if (item.scan && item.desk) return "/studio?choose=1&eventId=" + encodeURIComponent(item.id);
  return item.scan ? entryLink(item.id, "scan") : deskLink(item.id);
}

export function StudioShift({ user, deskOnly = false }: { user: User; deskOnly?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const { t } = useTranslation("studio");
  const [data, setData] = useState<Awaited<ReturnType<typeof loadShifts>>>();
  const [attempt, retry] = useState(0);
  const items = data?.items ?? [];
  const selected = params.get("eventId");
  const item = selected ? items.find(row => row.id === selected) :
    items.length === 1 && params.get("choose") !== "all" ? items[0] : undefined;
  const redirect = item && !params.has("choose") && !data?.failed && !(item.scan && item.desk) ? stationLink(item) : "";
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [router, redirect]);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => { if (!document.hidden) retry(n => n + 1); };
    setData(undefined);
    void loadShifts(user, controller.signal, deskOnly).then(result => {
      if (!controller.signal.aborted) setData(result);
    });
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [user, attempt, deskOnly]);
  if (!data || redirect) return <RequestProgress className="min-h-dvh justify-center" />;
  const heading = <header><div><h1>{t("shift")}</h1>
    <p>{item ? t(item.scan ? item.desk ? "dual" : "entry" : "cloakroom") : t("myEvents")}</p></div>
    <Link href="/users/me" aria-label={user.properties.username}><Avatar user={user} /></Link>
  </header>;
  const failure = data.failed && <RequestError onRetry={() => retry(n => n + 1)} />;
  if (!item) return <main className={s.list} data-testid="studio-assignments">
    {heading}{failure}
    {items.map(row => <Link key={row.id} href={stationLink(row)}>
      <div>{row.title}<p>{label(row)}</p></div><ChevronRight size={20} />
    </Link>)}
    {!data.failed && !items.length && <p>{t("noAssignments")}</p>}
    <Link href={deskOnly ? "/studio" : "/users/me"}>{t(deskOnly ? "back" : "account")}</Link>
  </main>;
  const links = <>
    {item.scan && <Link href={entryLink(item.id, "scan")} data-operation="scan">
      <span><ScanLine /></span><div>{t("entry")}<p>{t("scan")}</p></div><ChevronRight size={20} />
    </Link>}
    {item.desk && <Link href={deskLink(item.id)} data-operation="desk">
      <span><Shirt /></span><div>{t("cloakroom")}<p>{t("intakeReturn")}</p></div><ChevronRight size={20} />
    </Link>}
  </>;
  const myEvents = <Link className={s.events} href="/studio?choose=all"><CalendarDays size={20} />{t("myEvents")}</Link>;
  return <main className={s.shift} data-testid="studio-shift">
    {heading}
    <Poster item={item} />
    <aside><div className={s.name}><Avatar user={user} /><div>{user.properties.username}<p>{t(item.scan ? item.desk ? "dual" : "entry" : "cloakroom")}</p></div></div>
      {links}{myEvents}
    </aside>
    <div className={s.options}>
      {heading}
      <h2>{item.title}</h2>
      <h3>{t("station")}</h3>
      {failure}
      {links}{myEvents}
    </div>
  </main>;
}

function label(item: Station) {
  return [item.locationName, item.startTime && formatEventDateShort(item.startTime),
    item.startTime && formatEventTime(item.startTime)].filter(Boolean).join("　·　");
}

export function Avatar({ user }: { user: User }) {
  const { username, avatarUrl } = user.properties;
  return <span className={s.avatar}>{avatarUrl ? <img src={avatarUrl} alt="" /> : username?.slice(0, 2)}</span>;
}

export function Poster({ item }: { item: Station }) {
  const { t } = useTranslation("studio");
  const now = Date.now();
  const live = item.startTime && item.endTime && Date.parse(item.startTime) <= now && Date.parse(item.endTime) > now;
  return <section className={s.poster}>
    {item.bannerUrl && <img src={item.bannerUrl} alt="" />}
    {live && <span>{t("live")}</span>}
    <h2>{item.title}</h2><p>{label(item)}</p>
  </section>;
}
