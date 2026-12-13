"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { scanReportTicks } from "@packages/app-core/studio/scanReport";
import type { Operations } from "./useOperations";
import { SegmentRow, segmentPosition } from "./SegmentRow";
import s from "./cards.module.css";

type Ready = NonNullable<Operations["data"]>;

function time(at: string | number) {
  return new Date(at).toLocaleTimeString("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" });
}

export function ScanChart({ chart, full, overview, large, label }: {
  large?: boolean; chart: Ready["chart"]; full?: boolean; overview?: boolean; label?: string;
}) {
  const { t } = useTranslation("studio");
  const { bars, peak } = chart;
  const step = bars[1].at - bars[0].at;
  const [timeSelected, setActive] = useState<number>();
  const active = bars.find(item => item.at === timeSelected);
  const firstPeak = bars.findIndex(bar => bar.count === peak);
  return <div className={s.chart} data-large={large} data-full={full} data-overview={overview} role="group"
    style={full ? { marginLeft: 15 + String(peak).length * 7 } : undefined} aria-label={label ?? t("perMinute")}>
    <SegmentRow className={s.bars} count={bars.length} interactive>
      {full && scanReportTicks(peak).map(tick => <div key={tick} className={s.tick}
        aria-hidden style={{ bottom: 100 * tick / Math.max(1, peak) + "%" }}><span>{tick}</span></div>)}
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
      <span key={i}>{time(bars[0].at + i * step)}</span>)}</div>
  </div>;
}

export function Occupancy({ desk, overview = false }: { desk: Ready["cloakroom"]; overview?: boolean }) {
  const { t } = useTranslation("studio");
  if (!desk.capacity) return <p className={s.description}>{t("configure")}</p>;
  const free = Math.max(0, desk.capacity - desk.occupied - desk.reserved);
  const slots = Math.min(desk.capacity, 22);
  return <>
    {!overview && <p className={s.wide}>{desk.zones === 1 ? t("singleZone") : t("zones", { count: desk.zones })}</p>}
    <p className={s.value} data-overview={overview || undefined}><strong>{desk.occupied}</strong> / {desk.capacity} {t("occupied")}</p>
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
