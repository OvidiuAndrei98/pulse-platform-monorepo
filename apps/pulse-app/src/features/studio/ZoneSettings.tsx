"use client";

import { useState } from "react";
import { ArrowLeft, BriefcaseBusiness, Info, Pencil, Plus, RefreshCw, Shirt, UserPlus, Users } from "lucide-react";
import { wardrobeError, wardrobeText } from "@packages/app-core/wardrobe/model";
import { wardrobeDeskText, zoneAvailability } from "@packages/app-core/wardrobe/flow";
import {
  maxZones, placeRange, saveSettingsEdit, settingsCommand, settingsForm, startSettingsEdit,
  type SettingsEdit, type ZoneSettingsProps,
} from "@packages/app-core/wardrobe/settings";
import { useBackLayer } from "@/lib/navigation/useBackLayer";
import { ActionButton } from "@/components/ui/ActionButton";
import { Input } from "@/components/ui/Field";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import base from "./admissions.module.css";
import choice from "./choice.module.css";
import s from "./zoneSettings.module.css";

export function ZoneSettings(props: ZoneSettingsProps & { fromDesk: boolean; initialTeam: boolean }) {
  const { data, ro, busy, loading, store, error, syncError, fromDesk, onBack } = props;
  const [team, setTeam] = useState(props.initialTeam);
  const [edit, setEdit] = useState<SettingsEdit>();
  const c = wardrobeText(ro);
  const desk = wardrobeDeskText(ro);
  const limit = !team && data.zones.length >= maxZones;
  const disabled = busy || !!syncError || data.eventEnded;
  const message = error || syncError ? wardrobeError(error ?? syncError, ro) : "";
  useBackLayer(fromDesk, () => {
    if (busy) return false;
    onBack();
  });

  return <main className={base.page + " " + s.page} data-testid="zone-settings" data-studio-busy={busy}>
    <header className={s.header}>
      <button className={s.circle} aria-label={c.back} data-testid="wardrobe-back-operations" disabled={busy} onClick={onBack}>
        <ArrowLeft size={20} />
      </button>
      <div className={s.title}>
        <h1>{c.zoneSettings}</h1>
        <p>{data.title}</p>
      </div>
      <button className={s.circle} aria-label={c.refresh} disabled={loading || busy} onClick={() => void store.refresh(true)}>
        <RefreshCw size={17} />
      </button>
    </header>
    <div className={s.tabs}>
      <h2>{team?c.team:c.zonesAndItems}</h2>
      <ActionButton data-testid="settings-add" disabled={disabled || limit} className={s.add}
        onClick={() => setEdit(startSettingsEdit(data, team))}>
        {team ? <UserPlus size={18} /> : <Plus size={18} />}{team ? c.addStaff : desk.addZone}
      </ActionButton>
    </div>
    {!edit && message && <p className={s.error} role="alert">{message}</p>}
    {team ? <section className={s.list} aria-label={c.team}>
      {!data.staff.length && <div className={s.empty}><Users size={24}/>{c.noStaff}</div>}
      {data.staff.map(member => <div key={member.id} className={s.member}>
        <span className={s.icon} aria-hidden>{member.name.slice(0, 1).toUpperCase()}</span>
        <div className={s.info}><strong>{member.name}</strong><span>{c[member.role]}</span></div>
        <button className={s.revoke} disabled={disabled} aria-label={c.remove + " · " + member.name}
          onClick={() => setEdit({ mode: "remove", member })}>{c.remove}</button>
      </div>)}
    </section> : <section aria-label={c.zonesAndItems}>
      <div className={s.list}>
        <div className={s.labels} aria-hidden>
          <span>{c.zoneName}</span><span>{c.placesRange}</span><span>{desk.occupied}</span><span>{c.newDeposits}</span>
        </div>
        {data.zones.map(zone => {
          const Icon = zone.kind === "bag" ? BriefcaseBusiness : Shirt;
          const availability = zoneAvailability(zone, ro);
          return <div key={zone.id} className={s.zone} data-testid="settings-zone">
            <div className={s.identity}>
              <span className={s.icon}><Icon size={20} /></span>
              <div className={s.info}><strong>{zone.name}</strong><span>{c[zone.kind]}</span></div>
            </div>
            <div className={s.range}><span>{c.placesRange}</span>{placeRange(zone.prefix, zone.capacity)}</div>
            <div className={s.meter}>
              <div><b>{zone.occupied} / {zone.capacity}</b><span style={{color:availability.color}}>{availability.label}</span></div>
              <progress max={zone.capacity} value={zone.occupied} aria-label={desk.occupied + " · " + zone.name} />
            </div>
            <button type="button" className={s.toggle} role="switch" aria-checked={zone.enabled} disabled={disabled}
              aria-label={c.newDeposits + " · " + zone.name} title={zone.enabled ? c.disable : c.enable}
              onClick={() => void saveSettingsEdit(store, data.eventId, { mode: "toggle", zone }, ro)}>
              <span>{c.newDeposits}</span><i />
            </button>
            <button className={s.circle + " " + s.rename} disabled={disabled} title={desk.rename}
              aria-label={desk.rename + " · " + zone.name} onClick={() => setEdit({ mode: "rename", zone, name: zone.name })}>
              <Pencil size={16} />
            </button>
          </div>;
        })}
      </div>
      <p className={s.hint}><Info size={16}/>{limit ? c.zoneLimit : c.pauseHint}</p>
    </section>}
    <button className={s.team} type="button" data-testid={team?"settings-zones":"settings-team"} disabled={busy} onClick={()=>setTeam(!team)}>
      <span className={s.icon}>{team?<Shirt size={19}/>:<Users size={19}/>}</span>
      <div className={s.info}><strong>{team?c.zonesAndItems:c.team}</strong><span>{team?data.zones.length:data.staff.length} · {data.title}</span></div>
      <span aria-hidden>›</span>
    </button>
    {edit && <SettingsDialog {...props} edit={edit} update={setEdit} close={() => setEdit(undefined)} message={message} />}
  </main>;
}

function SettingsDialog({ edit, update, close, data, store, busy, ro, message, syncError }: ZoneSettingsProps & {
  edit: SettingsEdit; update: (next: SettingsEdit) => void; close: () => void; message: string;
}) {
  const c = wardrobeText(ro);
  const form = settingsForm(edit, ro);
  const check = settingsCommand(data, edit, ro);
  const disabled = !check.command || busy || !!syncError;
  return <ModalFrame open sheet className={choice.sheet} label={form.title} dismissible={!busy} onClose={close}>
    <ModalHeader title={form.title} description={data.title} onClose={close} disabled={busy} />
    <form className={s.form} onSubmit={async event => {
      event.preventDefault();
      if (!disabled && await saveSettingsEdit(store, data.eventId, edit, ro)) close();
    }}>
      {(edit.mode === "add" || edit.mode === "rename") && <label>{c.zoneName}
        <Input data-testid="settings-name" maxLength={60} disabled={busy}
          value={edit.mode === "add" ? edit.zone.name : edit.name}
          onChange={e => update(edit.mode === "add" ? { ...edit, zone: { ...edit.zone, name: e.target.value } } : { ...edit, name: e.target.value })} />
      </label>}
      {edit.mode === "add" && <>
        <div className={s.pair}>
          <label>{c.prefix}<Input disabled={busy} autoCapitalize="characters" maxLength={8} value={edit.zone.prefix}
            onChange={e => update({ ...edit, zone: { ...edit.zone, prefix: e.target.value.toUpperCase() } })} /></label>
          <label>{c.capacity}<Input disabled={busy} inputMode="numeric" data-testid="settings-capacity"
            value={edit.zone.capacity} onChange={e => update({ ...edit, zone: { ...edit.zone, capacity: e.target.value } })} /></label>
        </div>
        <fieldset><legend>{c.kind}</legend>
          {(["any", "coat", "bag"] as const).map(kind => <button key={kind} type="button" disabled={busy}
            aria-pressed={edit.zone.kind === kind} onClick={() => update({ ...edit, zone: { ...edit.zone, kind } })}>{c[kind]}</button>)}
        </fieldset>
        {check.command && <strong>{placeRange(edit.zone.prefix.trim(), Number(edit.zone.capacity))}</strong>}
      </>}
      {edit.mode === "invite" && <>
        <label>{c.email}<Input disabled={busy} maxLength={254} type="email" autoCapitalize="none" data-testid="settings-email"
          value={edit.email} onChange={e => update({ ...edit, email: e.target.value })} /></label>
        <fieldset><legend>{c.staffRole}</legend>
          {(["operator", "supervisor"] as const).map(role => <button key={role} type="button" disabled={busy}
            aria-pressed={edit.role === role} onClick={() => update({ ...edit, role })}>{c[role]}</button>)}
        </fieldset>
      </>}
      <p>{form.hint}</p>
      {(check.error || message) && <p role="alert" className={s.error}>{check.error || message}</p>}
      <ActionButton type="submit" data-testid="settings-save" busy={busy} disabled={disabled}>{form.submit}</ActionButton>
    </form>
  </ModalFrame>;
}
