"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight, CircleUserRound, ScanFace, Settings2, Shirt, Tag } from "lucide-react";
import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import { useTranslation } from "react-i18next";
import { itemsText, type Overview, type WardrobeEvent, type Deposit } from "@packages/app-core/wardrobe/model";
import { occupiedPlaces, wardrobeAvailability, type WardrobeTask } from "@packages/app-core/wardrobe/flow";
import { formatEventTime } from "@/features/events/dateFormat";
import { useDataProvider } from "@/core/DataProviderContext";
import { RequestError } from "@/components/ui/RequestFeedback";
import { Poster, Avatar } from "./StudioShift";
import { SegmentRow, segmentPosition } from "./SegmentRow";
import shift from "./shift.module.css";
import { useStudioDesktop } from "./useStudioDesktop";
import { DesktopCloakroom } from "./DesktopCloakroom";
import { MobileEventNav } from "./StudioWorkspace";
import s from "./desk.module.css";

export type DeskProps = {
  overview: Overview;
  zoneId?: string;
  chooseZone?(id:string): void;
  edition: WardrobeEvent;
  switchLocked: boolean;
  failed: boolean;
  refresh: () => void;
  open: (task: WardrobeTask, item?: Deposit, section?: "team") => void;
};

export function StudioDesk({ overview, edition, switchLocked, back, open, failed, refresh, zoneId, chooseZone }: DeskProps & { back: string }) {
  const { t, i18n } = useTranslation("studio");
  const { user } = useDataProvider();
  const desktop = useStudioDesktop();
  if (desktop) return <DesktopCloakroom {...{overview,edition,switchLocked,back,open,failed,refresh,zoneId,chooseZone}}/>;
  const { zones, canManage } = overview;
  const { capacity, occupied } = occupiedPlaces(zones);
  const availability = wardrobeAvailability(zones, i18n.language.startsWith("ro"));
  const name = zones.length === 1 ? zones[0].name : t("zones", { count: zones.length });
  const slots = Math.min(24, capacity);
  const meter = <SegmentRow className={s.meter} count={slots}>
    {Array.from({ length: slots }, (_, i) => <i key={i} style={segmentPosition(i)} data-full={i < Math.round(occupied * slots / capacity)} />)}
  </SegmentRow>;
  const heading = <header className={s.header}>
    <BackLink href={back} canReturnTo={path => path === back} aria-label={t("back")} data-testid="studio-desk-back"><ChevronLeft /></BackLink>
    <div><h1>{t("cloakroom")}</h1><p>{edition.title}{!canManage && "　·　" + name}</p></div>
    {canManage && <>
      <span><img src="/spottr-logo.svg" alt="" width={20} height={20} />{edition.title}</span>
      <button type="button" aria-label={t("deskOptions")} onClick={() => open("setup")}><Settings2 size={20} /></button>
    </>}
  </header>;
  const actions = <section className={s.actions}>
    <button type="button" disabled={failed || !overview.accepting || availability.free === 0} onClick={() => open("receive")} data-testid="studio-drop">
      <span>{canManage ? <ScanFace /> : <Shirt />}</span>
      <div>{t("drop")}<small>{t(canManage ? "profile" : "guestProfile")}</small></div>
      {canManage ? <ArrowUpRight /> : <ChevronRight />}
    </button>
    <button type="button" disabled={failed} onClick={() => open("pickup")} data-testid="studio-pickup">
      <span><Tag /></span>
      <div>{t("pickup")}<small>{t("findItem")}</small></div>
      {canManage ? <ArrowUpRight /> : <ChevronRight />}
    </button>
  </section>;
  const error = failed && <RequestError onRetry={refresh} />;
  if (!canManage) return <main className={shift.shift + " " + s.staff} data-testid="studio-desk">
    <Poster item={{ ...edition, locationName: edition.location }} />
    <aside>
      {user && <div className={shift.name}><Avatar user={user} /><div>{user.properties.username}<p>{t("cloakroom")}</p></div></div>}
      <div className={s.assignment}><Shirt size={22} />{name}</div>
      <Link href="/studio?choose=all" className={shift.events}>{t("myEvents")}</Link>
    </aside>
    <div className={s.column}>
      {heading}{error}
      <section className={s.capacity}>
        <h2>{name}<span style={{ color: availability.color }}>{availability.label}</span></h2>
        <p><strong>{occupied}</strong> / {capacity} {t("occupied")}</p>{meter}
      </section>
      {actions}
      <button type="button" className={shift.events} data-testid="studio-stock" onClick={()=>open("stored")}>{t("stock")} · {t("journal")}</button>
      <Link className={shift.events} href={back}><CircleUserRound size={20} />{t("shift")}</Link>
    </div>
  </main>;

  return <main className={s.owner} data-testid="studio-desk">
    <MobileEventNav page="wardrobe" disabled={switchLocked} />
    {heading}
    {actions}
    <DeskInventory overview={overview} failed={failed} refresh={refresh} open={open} />
  </main>;
}

export function DeskInventory({ overview, failed, refresh, open, current, blocked, compact }: Pick<DeskProps, "overview" | "failed" | "refresh" | "open"> & {
  current?: string; blocked?: boolean; compact?: boolean;
}) {
  const { t, i18n } = useTranslation("studio");
  const { zones } = overview;
  const { capacity, occupied } = occupiedPlaces(zones);
  const availability = wardrobeAvailability(zones, i18n.language.startsWith("ro"));
  const name = zones.length === 1 ? zones[0].name : t("zones", { count: zones.length });
  const slots = Math.min(24, capacity);
  const stored = overview.deposits.filter(row => row.status === "stored");
  const active = overview.deposits.filter(row => row.status === "stored" || row.status === "reserved");
  const storedByNumber = new Map(active.map(item => [item.number, item]));
  const showGrid = zones.length === 1 && capacity > 0 && capacity <= 100 && !overview.nextCursor &&
    occupied === active.length && active.every(row => row.zoneId === zones[0].id);
  const meter = <SegmentRow className={s.meter} count={slots}>
    {Array.from({ length: slots }, (_, i) => <i key={i} style={segmentPosition(i)} data-full={i < Math.round(occupied * slots / capacity)} />)}
  </SegmentRow>;
  return (
    <article data-highlight={current}>
      {failed && <RequestError onRetry={refresh} />}
      <h2>{name}
        {!compact ? <button type="button" onClick={() => open("setup", undefined, "team")}>{t("assignedStaff", { count: overview.staff.length })}</button> : <small style={{ color: availability.color }}>{availability.label}</small>}
      </h2>
      <div className={s.stats}>
        {meter}
        <div><p><strong>{occupied}</strong> / {capacity} {t("occupied")}</p>
          {!compact && <span style={{ color: availability.color }}>{availability.label}</span>}
          {overview.storedItems != null && <p>{t("items", { count: overview.storedItems })}</p>}
        </div>
        {showGrid && <div className={s.rack}>
          {Array.from({ length: capacity }, (_, i) => {
            const number = zones[0].prefix + String(i + 1).padStart(3, "0");
            const deposit = storedByNumber.get(number);
            return deposit ? <button disabled={blocked || deposit.status !== "stored"} data-active={current === number} type="button" onClick={() => open("stored", deposit)} key={number}>{number}</button> :
              <span key={number}>{number}</span>;
          })}
        </div>}
      </div>
      <h3>{t("stored")}<button disabled={blocked} type="button" data-testid="studio-stock" onClick={() => open("stored")}>{t("viewAll")}</button></h3>
      {stored.slice(0, 3).map(item => <button disabled={blocked} key={item.id} className={s.row} type="button" onClick={() => open("stored", item)}>
        <span>{item.number}</span>
        <div>{item.customerName}<small>{itemsText(item.remaining, i18n.language.startsWith("ro"))}</small></div>
        <time>{formatEventTime(item.storedAt || item.createdAt)}</time><ChevronRight size={16} />
      </button>)}
      {!stored.length && !overview.nextCursor && <p>{t("noStored")}</p>}
    </article>
  );
}
