"use client";

import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Home, ScanLine, Shirt, Settings2, UsersRound } from "lucide-react";
import Link from "next/link";
import { type WardrobeEvent } from "@packages/app-core/wardrobe/model";
import { type WardrobeSetupDraft, wardrobeSetupCanContinue, wardrobeZoneIssues } from "@packages/app-core/wardrobe/setup";
import { Poster } from "./StudioShift";
import { StudioDock } from "./StudioWorkspace";
import { StudioEventPicker } from "./StudioEventPicker";
import { useStudioDesktop } from "./useStudioDesktop";
import { entryLink, manageLink } from "./edition";
import s from "./setup.module.css";

type SetupProps = {
  event: WardrobeEvent;
  events: readonly WardrobeEvent[];
  switchLocked: boolean;
  draft: WardrobeSetupDraft;
  setCapacity(value: string): void;
  advanced(step: 0 | 1): void;
  saving: boolean;
  error: string;
  save(): void;
  back(): void;
};

export function StudioSetup({event, events, switchLocked, draft, setCapacity, advanced, saving, error, save, back}: SetupProps) {
  const desktop = useStudioDesktop();
  const { t } = useTranslation(undefined, {keyPrefix: "studioFlow"});
  const { t: local } = useTranslation("studio");
  const { t: form } = useTranslation(undefined, {keyPrefix: "wardrobeSetup"});
  const zone = draft.zones[0];
  const issues = wardrobeZoneIssues(zone, draft.zones);
  const canSave = wardrobeSetupCanContinue({...draft, step: 2});
  const prefix = zone.prefix.trim().toUpperCase();
  const backButton = <button type="button" className={s.back} disabled={saving} onClick={back} aria-label={local("back")}><ChevronLeft /></button>;
  return <main className={s.setup} data-testid="studio-setup" data-studio-busy={saving}>
    <aside inert={saving}>
      <Poster item={{ ...event, locationName: event.location }} />
      {backButton}
      <nav>
        <Link href={manageLink(event.id)}><Home />{local("overview")}<ChevronRight /></Link>
        <Link href={entryLink(event.id, "scan", "event")}><ScanLine />{local("scan")}<ChevronRight /></Link>
        <span><Shirt />{local("cloakroom")}</span>
      </nav>
      <StudioDock />
    </aside>
    <section>
      <header>{backButton}<div className={s.title}>
        <h1>{t("addZone")}</h1>
        {desktop ? <StudioEventPicker event={event} catalog={{ area: "wardrobe", events }}
          disabled={saving || switchLocked} /> : <p>{event.title}</p>}
      </div></header>
      <label htmlFor="studio-capacity">{t("firstCapacity")}</label>
      <p>{t("capacityHint")}</p>
      <div className={s.field}>
        <input id="studio-capacity" type="text" inputMode="numeric" enterKeyHint="done" placeholder="0" maxLength={4}
          disabled={saving} value={zone.capacity} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onChange={e => setCapacity(e.target.value.replace(/\D/g,""))} />
        {t("places")}
      </div>
      <p role="status">{!zone.capacity ? t("rangeHint") : issues.capacity ? t("maxCapacity") :
        issues.prefix || issues.name ? t("zoneInvalid") : form("zoneNumbers", { first: prefix + "001", last: prefix + String(+zone.capacity).padStart(3,"0") })}</p>
      <div className={s.actions}>
        <button type="button" disabled={saving} onClick={() => advanced(0)}>
          <Settings2 /><div>{t("zoneDetails")}<p>{zone.name}　·　{prefix}　·　{t(zone.kind === "any" ? "zoneType" : zone.kind === "bag" ? "zoneBag" : "zoneCoat")}</p></div>
          <ChevronRight />
        </button>
        <button type="button" disabled={saving} onClick={() => advanced(1)}>
          <UsersRound /><div>{form("addMember")}</div><ChevronRight />
        </button>
      </div>
      <p>{local("oneGuest")}</p>
      {error && <p role="alert">{error}</p>}
      <button type="button" data-testid="studio-save-zone" className={s.save} disabled={!canSave || saving} onClick={save}><Shirt />{t("saveZone")}</button>
    </section>
  </main>;
}
