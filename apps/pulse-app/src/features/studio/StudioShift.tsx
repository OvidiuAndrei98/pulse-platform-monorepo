"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CalendarDays, ChevronLeft, MapPin, ScanLine, Shirt } from "lucide-react";
import { ApiClient, ApiError } from "@packages/api-client/client";
import { type User } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { getOfflineValidationEvents } from "@/features/tickets/offlineValidationStore";
import { stationSchedule, studioOperatorStations, type StudioOperatorStation } from "@packages/app-core/studio/operators";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import { deskLink, entryLink } from "./edition";
import { StudioEventImage } from "./StudioEventImage";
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
      entry.status === "fulfilled" ? entry.value ?? [] : [],
      desk.status === "fulfilled" ? desk.value ?? [] : [],
      Date.now(),
    ),
    failed: entry.status === "rejected" || desk.status === "rejected",
  };
}

function StationCard({ item }: { item: StudioOperatorStation }) {
  const { t, i18n } = useTranslation("studio");
  const { live, date } = stationSchedule(item, i18n.language, Date.now());
  return <article className={s.station} data-testid="shift-station">
    <div className={s.summary}>
      <StudioEventImage src={item.bannerUrl} />
      <div>
        <div className={s.title}>
          <h2>{item.title}</h2>
          {live && <span>{t("liveShort")}</span>}
        </div>
        {date && <p><CalendarDays size={14} />{date}</p>}
        {item.locationName && <p><MapPin size={14} />{item.locationName}</p>}
      </div>
    </div>
    <div className={s.actions}>
      {item.scan && <Link href={entryLink(item.id, "scan")} data-operation="scan"
        aria-label={t("scan") + " · " + item.title}>
        <ScanLine size={18} />{t("scan")}
      </Link>}
      {item.desk && <Link href={deskLink(item.id)} data-operation="desk"
        aria-label={t("cloakroom") + " · " + item.title}>
        <Shirt size={18} />{t("cloakroom")}
      </Link>}
    </div>
  </article>;
}

export function StudioShift({ user, deskOnly = false }: { user: User; deskOnly?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const { t } = useTranslation("studio");
  const [data, setData] = useState<Awaited<ReturnType<typeof loadShifts>>>();
  const [attempt, retry] = useState(0);
  const items = data?.items ?? [];
  const selected = params.get("eventId");
  const item = selected ? items.find(row => row.id === selected) : items.length === 1 ? items[0] : undefined;
  const redirect = item && !params.has("choose") && !data?.failed && item.scan !== item.desk
    ? item.scan ? entryLink(item.id, "scan") : deskLink(item.id)
    : "";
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
  const visible = selected && item ? [item] : items;
  const back = selected ? "/studio?choose=all" : deskOnly ? "/studio" : "/users/me";
  return <main className={s.list} data-testid="studio-assignments">
    <header>
      <Link href={back} aria-label={t("back")} className={s.back}><ChevronLeft size={22} /></Link>
      <div>
        <h1>{t("shift")}</h1>
        <p>{t(visible.length === 1 && item?.scan && item.desk ? "station" : "myEvents")}</p>
      </div>
      <Link href="/users/me" aria-label={t("account")}><Avatar user={user} /></Link>
    </header>
    {data.failed && <RequestError message={visible.length ? t("studioFlow.shiftPartial", { ns: "translation" }) : undefined}
      onRetry={() => retry(n => n + 1)} />}
    {!data.failed && !visible.length && <p className={s.empty}>{t("noAssignments")}</p>}
    <div className={s.grid} data-testid="studio-shift">
      {visible.map(row => <StationCard key={row.id} item={row} />)}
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
