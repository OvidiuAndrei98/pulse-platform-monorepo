"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Share2, UsersRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Event } from "@/core/DataProvider";
import { deskLink, entryLink, numberText } from "./edition";
import type { Operations } from "./useOperations";
import { SegmentRow, segmentPosition } from "./SegmentRow";
import s from "./cards.module.css";

type Ready = NonNullable<Operations["data"]>;

function time(at: string | number) {
  return new Date(at).toLocaleTimeString("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" });
}

export function ScanChart({ chart, full }: { chart: Ready["chart"]; full?: boolean }) {
  const { t } = useTranslation("studio");
  const { bars, peak } = chart;
  const [timeSelected, setActive] = useState<number>();
  const active = bars.find(item => item.at === timeSelected);
  const firstPeak = bars.findIndex(bar => bar.count === peak);
  return <div className={s.chart} data-full={full} role="group" aria-label={t("perMinute")}>
    <SegmentRow className={s.bars} count={bars.length} interactive>
      {bars.map(({ count, at }, index) => {
        const last = index === bars.length - 1;
        const showLabel = last || (index === firstPeak && peak > 0);
        const label = time(at) + " · " + count;
        return <button type="button" key={at} style={segmentPosition(index)} aria-label={label} data-testid={"studio-minute-" + index}
          onClick={() => setActive(at)} onFocus={() => setActive(at)} onBlur={() => setActive(undefined)}
          onPointerEnter={() => setActive(at)} onPointerLeave={() => setActive(undefined)}
          onKeyDown={e => { if (e.key === "Escape") setActive(undefined); }}>
          <span style={{ height: Math.max(2, 100 * count / Math.max(peak, 1)) + "%" }}>
            {showLabel && active === undefined && <b>{count}</b>}
          </span>
        </button>;
      })}
      {active && <output className={s.tooltip}>{time(active.at)} · {active.count}</output>}
    </SegmentRow>
    <div className={s.times} aria-hidden>{[0, 5, 10, 15].map(i =>
      <span key={i}>{time(bars[0].at + i * 60_000)}</span>)}</div>
  </div>;
}

function Occupancy({ desk }: { desk: Ready["cloakroom"] }) {
  const { t } = useTranslation("studio");
  if (!desk.capacity) return <p className={s.description}>{t("configure")}</p>;
  const free = Math.max(0, desk.capacity - desk.occupied - desk.reserved);
  const slots = Math.min(desk.capacity, 22);
  return <>
    <p className={s.wide}>{desk.zones === 1 ? t("singleZone") : t("zones", { count: desk.zones })}</p>
    <p className={s.value}><strong>{desk.occupied}</strong> / {desk.capacity} {t("occupied")}</p>
    <SegmentRow className={s.occupancy} count={slots}>
      {Array.from({ length: slots }, (_, i) =>
        <i key={i} style={segmentPosition(i)} data-slot={i < Math.round(slots * desk.occupied / desk.capacity) ? "busy" :
          i < Math.round(slots * (desk.occupied + desk.reserved) / desk.capacity) ? "held" : "free"} />)}
    </SegmentRow>
    <div className={s.items}>
      <span className={s.mobile}>{t("free", { count: free })}</span>
      <span className={s.wide}>{t("freePlaces", { count: free })}</span>
      <span>{t("items", { count: desk.storedItems })}</span>
    </div>
  </>;
}

function Staff({ count, href, label }: { count: number; href: string; label: string }) {
  const { t } = useTranslation("studio");
  return <Link href={href} className={s.staff} aria-label={label + " · " + t("assignedStaff", { count })}>
    <UsersRound size={17} aria-hidden /><span>{t("assignedStaff", { count })}</span>
  </Link>;
}

export function LiveCards({ event, operations: { internal, data, latest, failed }, show }: {
  event: Event; operations: Operations; show: (panel: "social" | "scans") => void;
}) {
  const { t, i18n } = useTranslation("studio");
  const unavailable = failed ? t("unavailable") : "…";
  const social = data?.social;
  return <section className={s.cards} data-external={!internal}>
    {internal && <article className={s.card}>
      <div className={s.heading}>
        <h2><button type="button" onClick={() => show("scans")}>{t("scans")}</button></h2>
        {!!data?.scans.staff && <Staff count={data.scans.staff} href={entryLink(event.id, "team")} label={t("entry")} />}
      </div>
      {data ? <>
        <p className={s.wide}>{t("perMinute")}</p>
        <p className={s.value}>
          <strong>{data.chart.total}</strong><span className={s.mobile}>{t("recent")}</span>
          <span className={s.wide}>{t("lastQuarter")}</span>
        </p>
        <ScanChart chart={data.chart} />
        <div className={s.latest}>
          {latest ? <><div>{t("latest")}<small>{latest.ticketType}</small></div>
            <time dateTime={latest.at}>{time(latest.at)}</time></> :
            data.scans.totalScanned === 0 ? t("noScans") : t("unavailable")}
        </div>
      </> : <p className={s.description}>{unavailable}</p>}
    </article>}
    <article className={s.card}>
      <div className={s.heading}>
        <h2><Link href={deskLink(event.id)}>{t("cloakroom")}</Link></h2>
        {!!data?.cloakroom.staff && <Staff count={data.cloakroom.staff} href={deskLink(event.id)} label={t("cloakroom")} />}
      </div>
      {data ? <Occupancy desk={data.cloakroom} /> : <p className={s.description}>{unavailable}</p>}
    </article>
    <article className={s.social}>
      <h2><button type="button" onClick={() => show("social")}>
        <Share2 size={19} aria-hidden />{t("social")}<ChevronRight size={16} aria-hidden />
      </button></h2>
      {social ? <div className={s.results}>
        <p><strong>{numberText(social.attributedTickets, i18n.language)}</strong> {t("tickets")}</p>
        <p>{social.attributedRevenueBani == null ? "—" : numberText(social.attributedRevenueBani / 100, i18n.language) + " RON"}</p>
      </div> : <p>{unavailable}</p>}
    </article>
  </section>;
}

