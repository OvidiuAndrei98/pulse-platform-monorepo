"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton, IconButton } from "@/components/ui/ActionButton";
import { Field, Input } from "@/components/ui/Field";
import { ArrowRight, Check, Pencil, Plus, Shirt, Trash2, UsersRound } from "lucide-react";
import { StudioChoice } from "@/features/studio/StudioChoice";
import { ThemedSelect } from "@/features/events/form/ThemedSelect";
import { wardrobeText, type WardrobeEvent, type WardrobeStore } from "@packages/app-core/wardrobe/model";
import { QuickZone, StudioSetup } from "@/features/studio/StudioSetup";
import s from "@/features/studio/setup.module.css";
import { maxZones, placeRange } from "@packages/app-core/wardrobe/settings";
import {
  newWardrobeZone, readWardrobeSetupDraft, saveWardrobeSetup, wardrobeSetupCanContinue, wardrobeSetupStoragePrefix,
  wardrobeMemberValid, wardrobeZoneIssues, type WardrobeSetupDraft,
} from "@packages/app-core/wardrobe/setup";

export function WardrobeSetup({ account, eventId, title, metadata, store, onExit, onFinished, studio }: {
  studio?: { event: WardrobeEvent; switchLocked: boolean };
  account: string; eventId: string; title: string; metadata: string; store: WardrobeStore;
  onExit(): void;
  onFinished(kind: "saved" | "existing" | "incomplete"): void;
}) {
  const { t, i18n } = useTranslation();
  const c = wardrobeText(i18n.language.startsWith("ro"));
  const [draft, setDraft] = useState<WardrobeSetupDraft>();
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [draftError, setDraftError] = useState(false);
  const Select = studio ? StudioChoice : ThemedSelect;
  const [advanced, setAdvanced] = useState(false);
  const lock = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const key = wardrobeSetupStoragePrefix(account) + eventId;
  useEffect(() => {
    let raw = null;
    try { raw = localStorage.getItem(key); } catch { setDraftError(true); }
    const saved = readWardrobeSetupDraft(raw);
    if (studio && !raw) saved.zones[0].name = t("studioFlow.coatRoom");
    setDraft(saved);
    setAdvanced(saved.zones.length > 1 || saved.staff.length > 0 || !saved.zones[0].enabled || saved.step > 0);
  }, [key]);
  useEffect(() => {
    if (!draftError && !saving) return;
    const preventLeave = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", preventLeave);
    return () => window.removeEventListener("beforeunload", preventLeave);
  }, [draftError, saving]);

  if (!draft) return <p role="status">{t("common.loading")}</p>;
  const persist = (next: WardrobeSetupDraft) => {
    setDraft(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setDraftError(false);
    } catch {
      setDraftError(true);
    }
  };
  const changeZone = (index: number, patch: Partial<WardrobeSetupDraft["zones"][number]>) =>
    persist({ ...draft, zones: draft.zones.map((zone, i) => i === index ? { ...zone, ...patch } : zone) });
  const changeMember = (index: number, patch: Partial<WardrobeSetupDraft["staff"][number]>) =>
    persist({ ...draft, staff: draft.staff.map((member, i) => i === index ? { ...member, ...patch } : member) });
  const go = (step: WardrobeSetupDraft["step"]) => {
    setShowErrors(false);
    setError("");
    persist({ ...draft, step });
    requestAnimationFrame(() => heading.current?.focus());
  };
  const next = async (quick = false) => {
    if (lock.current) return;
    // The quick screen also links directly to the team step, before capacity is required.
    if (draft.step > 0 && !wardrobeSetupCanContinue({ ...draft, step: 0 })) go(0);
    else if (!wardrobeSetupCanContinue(draft)) {
      if (draft.step === 2) go(1);
    } else if (!quick && draft.step < 2) {
      go(draft.step === 0 ? 1 : 2);
      return;
    } else {
      await save();
      return;
    }
    setShowErrors(true);
    requestAnimationFrame(() => heading.current?.parentElement?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };
  const save = async () => {
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await saveWardrobeSetup(store, eventId, draft);
      if (result.kind === "saved" || result.kind === "existing" ||
          (result.kind === "incomplete" && store.snapshot().overview?.zones.length)) {
        if (result.kind === "saved") {
          try { localStorage.removeItem(key); } catch { /* Server has the confirmed configuration. */ }
        }
        onFinished(result.kind);
      } else setError(t(`wardrobeSetup.${result.kind}`));
    } catch {
      setError(t("wardrobeSetup.uncertain"));
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };
  const quick = Boolean(studio && !advanced);
  const canReturnToQuick = studio && draft.zones.length === 1 && !draft.staff.length && draft.zones[0].enabled;
  const titles = ["zonesTitle", "teamTitle", "reviewTitle"] as const;
  const previous = () => {
    if (draft.step > 0) go(draft.step === 2 ? 1 : 0);
    else if (canReturnToQuick && advanced) setAdvanced(false);
    else onExit();
  };
  const updateZones = (zones: WardrobeSetupDraft["zones"]) => persist({ ...draft, zones });
  const updateStaff = (staff: WardrobeSetupDraft["staff"]) => persist({ ...draft, staff });
  return <StudioSetup title={title} metadata={metadata} draft={draft} quick={quick}
    switchLocked={draftError || !!studio?.switchLocked} saving={saving} back={previous}
    actions={<>
      {(error || draftError) && <p role="alert" className={s.error}>{error || t("wardrobeSetup.draftError")}</p>}
      {!quick && <ActionButton tone="secondary" disabled={saving} onClick={previous}>{t("common.back")}</ActionButton>}
      <ActionButton busy={saving} data-testid={quick ? "studio-save-zone" : "wardrobe-setup-next"}
        disabled={quick && !wardrobeSetupCanContinue({ ...draft, step: 2 })} onClick={() => void next(quick)}>
        {quick || draft.step === 2 ? <><Check size={18}/>{t("wardrobeSetup.save")}</>
          : <>{t("wardrobeSetup.continue")}<ArrowRight size={17}/></>}
      </ActionButton>
    </>}>
    {quick ? <QuickZone draft={draft} setCapacity={capacity => changeZone(0, { capacity })}
      advanced={step => { setAdvanced(true); go(step); }} /> : <>
      <h2 ref={heading} tabIndex={-1}>{t(`wardrobeSetup.${titles[draft.step]}`)}</h2>
      {draft.step === 0 && <>
        {draft.zones.map((zone, index) => {
          const issues = wardrobeZoneIssues(zone, draft.zones);
          const fieldError = (key: keyof typeof issues) => showErrors && issues[key]
            ? t(`wardrobeSetup.${key}Error`) : undefined;
          const kindId = `wardrobe-setup-kind-${index}`;
          return <div key={index} className={s.panel}>
            <div className={s.row}>
              <Shirt size={18} /><h3>{t("studioFlow.zoneDetails")}{draft.zones.length > 1 && ` · ${index + 1}`}</h3>
              {draft.zones.length > 1 && <IconButton label={`${c.remove} · ${zone.name || index + 1}`} tone="ghost"
                onClick={() => updateZones(draft.zones.filter((_, n) => n !== index))}><Trash2 size={17}/></IconButton>}
            </div>
            <Field label={c.zoneName} error={fieldError("name")}>
              <Input value={zone.name} placeholder={t("wardrobeSetup.zoneExample")}
                maxLength={60} onChange={event => changeZone(index, { name: event.target.value })} />
            </Field>
            <div className={s.pair}>
              <Field label={t("studioFlow.prefix")} error={fieldError("prefix")}>
                <Input value={zone.prefix} maxLength={8} autoCapitalize="characters"
                  onChange={event => changeZone(index, { prefix: event.target.value.toUpperCase() })} />
              </Field>
              <Field label={c.capacity} error={fieldError("capacity")}>
                <Input value={zone.capacity} inputMode="numeric" placeholder="0"
                  onChange={event => changeZone(index, { capacity: event.target.value })} />
              </Field>
            </div>
            <Field label={c.kind} id={kindId}>
              <Select label={c.kind} placeholder={c.kind} name={kindId} id={kindId} value={zone.kind}
                onChange={value => changeZone(index, { kind: value as typeof zone.kind })}
                options={["any", "coat", "bag"].map(value => ({ value, label: c[value as typeof zone.kind] }))} />
            </Field>
            <label className={s.toggle}>{t("wardrobeSetup.available")}
              <input type="checkbox" role="switch" checked={zone.enabled}
                onChange={event => changeZone(index, { enabled: event.target.checked })} />
            </label>
          </div>;
        })}
        <ActionButton tone="secondary" disabled={draft.zones.length >= maxZones}
          onClick={() => updateZones([...draft.zones, newWardrobeZone()])}>
          <Plus size={17}/>{t("wardrobeSetup.addZone")}
        </ActionButton>
      </>}
      {draft.step === 1 && <>
        <p className={s.note}>{t("wardrobeSetup.teamHint")}</p>
        {draft.staff.map((member, index) => {
          const roleId = `wardrobe-setup-role-${index}`;
          return <div key={index} className={s.panel}>
            <div className={s.row}>
              <UsersRound size={18}/><h3>{t("wardrobeSetup.team")} · {index + 1}</h3>
              <IconButton label={`${c.remove} · ${member.email || index + 1}`} tone="ghost"
                onClick={() => updateStaff(draft.staff.filter((_, n) => n !== index))}><Trash2 size={17}/></IconButton>
            </div>
            <Field label={c.email} error={showErrors && !wardrobeMemberValid(member, index, draft.staff)
              ? t("wardrobeSetup.emailError") : undefined}>
              <Input type="email" maxLength={254} value={member.email}
                onChange={event => changeMember(index, { email: event.target.value })} />
            </Field>
            <Field label={t("studioFlow.roleLabel")} id={roleId}>
              <Select label={t("studioFlow.roleLabel")} placeholder={c.team} name={roleId} id={roleId} value={member.role}
                onChange={role => changeMember(index, { role: role as typeof member.role })} options={[
                  { value: "operator", label: c.operator }, { value: "supervisor", label: c.supervisor },
                ]} />
            </Field>
          </div>;
        })}
        <ActionButton tone="secondary" onClick={() => updateStaff([...draft.staff, { email: "", role: "operator" }])}>
          <Plus size={17}/>{t("wardrobeSetup.addMember")}
        </ActionButton>
      </>}
      {draft.step === 2 && <>
        <div className={s.panel}>
          <div className={s.row}>
            <Shirt size={18}/><h3>{t("wardrobeSetup.zones")}</h3>
            <ActionButton tone="ghost" onClick={() => go(0)}><Pencil size={15}/>{t("studioFlow.changeSetup")}</ActionButton>
          </div>
          {draft.zones.map((zone, i) => <div key={i} className={s.summary}>
            <strong>{zone.name}</strong>
            <span>{c[zone.kind]} · {placeRange(zone.prefix.trim().toUpperCase(), Number(zone.capacity))} · {zone.enabled ? t("wardrobeSetup.available") : t("wardrobeSetup.closed")}</span>
          </div>)}
        </div>
        <div className={s.panel}>
          <div className={s.row}>
            <UsersRound size={18}/><h3>{t("wardrobeSetup.team")}</h3>
            <ActionButton tone="ghost" onClick={() => go(1)}><Pencil size={15}/>{t("studioFlow.changeSetup")}</ActionButton>
          </div>
          {draft.staff.length ? draft.staff.map((member, i) => <div key={i} className={s.summary}>
            <strong>{member.email}</strong><span>{c[member.role]}</span>
          </div>) : <p className={s.note}>{t("wardrobeSetup.noMembers")}</p>}
        </div>
      </>}
    </>}
  </StudioSetup>;
}
