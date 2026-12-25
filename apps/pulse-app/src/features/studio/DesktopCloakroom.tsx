"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronRight, ScanFace, Search, Settings2, Tag } from "lucide-react";
import { useTranslation } from "react-i18next";
import { itemsText, type Overview, type Zone, type Deposit } from "@packages/app-core/wardrobe/model";
import { cloakroomMap, matchStored, scanTime } from "@packages/app-core/studio/operations";
import { wardrobeAvailability, zoneAvailability } from "@packages/app-core/wardrobe/flow";
import { RequestError } from "@/components/ui/RequestFeedback";
import { Trail } from "./EventBrief";
import { BackLink } from "@/components/BackLink";
import { useStudioDesktop } from "./useStudioDesktop";
import { ChevronLeft } from "lucide-react";
import settingsStyle from "@/components/profile/ProfileSettings.module.css";
import { MobileEventNav } from "./StudioWorkspace";
import b from "./brief.module.css";
import type { DeskProps } from "./StudioDesk";
import base from "./admissions.module.css";
import s from "./cloakroom.module.css";

export function DesktopRack({overview, zone, choose, open, current}:{
  overview:Overview; zone:Zone; choose?:(id:string)=>void; open?:(item:Deposit)=>void; current?:string;
}) {
  const { t,i18n } = useTranslation("studio");
  const ro = i18n.language.startsWith("ro");
  const {capacity, occupied, enabled}=zone;
  const availability = zoneAvailability(zone, ro);
  const [expanded, expand] = useState(false);
  const places=cloakroomMap(overview,zone);
  const items=overview.zones.length===1 ? overview.storedItems : undefined;
  return <section className={s.rack} data-testid="studio-rack">
    {choose && overview.zones.length > 1 && <div className={s.zones} aria-label={ro?"Zonă":"Zone"} role="group">
      {overview.zones.map(row=><button type="button" key={row.id} aria-pressed={zone.id===row.id}
        onClick={()=>choose(row.id)}>{row.prefix} · {row.name}</button>)}
    </div>}
    <div className={s.row}>
      <h2>{zone.name}</h2>
      <span className={s.free} style={{ color: availability.color }}>{availability.label}</span>
    </div>
    <div className={s.row}><span><strong>{occupied}</strong> / {capacity} {t("occupied")}</span>
      {items!=null && <span>{t("items",{count:items})}</span>}
    </div>
    {places ? <>
      <button type="button" className={s.expand} aria-expanded={expanded} onClick={()=>expand(!expanded)}>
        {ro?"Harta locurilor":"Place map"}<ChevronRight size={16}/>
      </button>
      <div className={s.slots} data-expanded={expanded}>
        {places.map(({number,deposit})=><button type="button" key={number} data-taken={!!deposit}
          data-selected={current===number} disabled={!open || deposit?.status!=="stored"}
          aria-label={number+" · "+(deposit?t("occupied"):!enabled?ro?"Închisă":"Closed":ro?"Liber":"Available")}
          onClick={()=>deposit && open?.(deposit)}>{number}</button>)}
      </div>
      <footer><span>{t("occupied")}</span>{enabled && <span>{ro?"Disponibil":"Available"}</span>}</footer>
    </> : <progress value={occupied} max={capacity||1} aria-label={t("occupied")}/>}
  </section>;
}

export function DesktopCloakroom({overview,edition,failed,refresh,open,back,zoneId,chooseZone,switchLocked}:DeskProps & {back:string}) {
  const { t,i18n }=useTranslation("studio");
  const { t: copy } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const ro=i18n.language.startsWith("ro");
  const wide=useStudioDesktop();
  const [query,search]=useState("");
  const [localZone, pick] = useState("");
  const zone=overview.zones.find(row=>row.id===(chooseZone?zoneId:localZone))??overview.zones[0];
  const stored=zone ? matchStored(overview,zone,query) : [];
  const hint=overview.nextCursor ? (ro?"Caută în locurile încărcate":"Search loaded places") : (ro?"Caută numele sau locul":"Search name or place number");
  const drop=overview.accepting && overview.zones.some(row=>row.enabled && row.capacity>row.occupied);
  const settings=ro?"Setări zone":"Zone settings";
  const openItem=(item:Deposit)=>open("stored",item);
  return <main className={base.page+" "+s.page} data-testid="studio-desk" data-studio-busy={switchLocked}>
    {overview.canManage && <>
      <MobileEventNav page="wardrobe" disabled={switchLocked}/>
      <Trail event={edition} title={t("cloakroom")}/>
    </>}
    <header className={base.head}>
      {!wide && overview.canManage && <BackLink className={base.pill} href={back} aria-label={copy("goBack")} canReturnTo={path=>path.split("?")[0]===back.split("?")[0]}><ChevronLeft size={19}/></BackLink>}
      <div className={s.heading}>
        <h1>{t("cloakroom")}</h1>
        <p title={edition.title}>{edition.title}</p>
      </div>
      {overview.canManage ? <button className={base.pill} type="button" onClick={()=>open("setup")}><Settings2 size={17}/>{settings}</button> :
        <Link className={base.pill} href={back}>{t("myEvents")}</Link>}
    </header>
    {failed && <RequestError onRetry={refresh}/>}
    {!wide && <div className={settingsStyle.surface} style={{padding:16,display:"flex",justifyContent:"space-between"}}>
      {ro?"Toate zonele":"All zones"}<strong>{wardrobeAvailability(overview.zones,ro).label}</strong>
    </div>}
    <div className={s.actions}>
      <button type="button" disabled={failed || !drop} data-testid="studio-drop" onClick={() => open("receive")}>
        <ScanFace /><span>{t("drop")}<small>{copy("dropHint")}</small></span><ArrowUpRight />
      </button>
      <button type="button" disabled={failed} data-testid="studio-pickup" onClick={() => open("pickup")}>
        <Tag /><span>{t("pickup")}<small>{copy("pickupHint")}</small></span><ArrowUpRight />
      </button>
    </div>
    <div className={s.grid}>
      {zone && <DesktopRack overview={overview} zone={zone} open={failed?undefined:openItem} choose={id=>{(chooseZone ?? pick)(id);search("");}}/>}
      <section className={s.stock}>
        <div className={s.row}><h2>{t("stored")}</h2>
          <button type="button" className={s.more} data-testid="studio-stock" onClick={()=>open("stored")}>{t("viewAll")}</button>
        </div>
        <label className={base.search}><Search size={16}/><input aria-label={hint} placeholder={hint} type="search" value={query} onChange={event=>search(event.target.value)} /></label>
        <div>
          {stored.slice(0,6).map(item=><button key={item.id} type="button" className={s.item} disabled={failed} onClick={()=>openItem(item)}>
            <strong>{item.number}</strong>
            <span>{item.customerName}<small>{itemsText(item.remaining,ro)}</small></span>
            <time>{scanTime(item.storedAt||item.createdAt)}</time><ChevronRight size={14}/>
          </button>)}
          {!stored.length && (!overview.nextCursor || !!query) && <p>{query?t("noResults"):t("noStored")}</p>}
        </div>
      </section>
    </div>
  </main>;
}
