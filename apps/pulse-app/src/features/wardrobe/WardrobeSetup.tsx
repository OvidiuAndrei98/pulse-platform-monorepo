"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "@/components/ui/ActionButton";
import { Field, Input } from "@/components/ui/Field";
import { CalendarDays } from "lucide-react";
import { StudioChoice } from "@/features/studio/StudioChoice";
import { ThemedSelect } from "@/features/events/form/ThemedSelect";
import { wardrobeText, type WardrobeEvent, type WardrobeStore } from "@packages/app-core/wardrobe/model";
import { StudioSetup } from "@/features/studio/StudioSetup";
import {
  newWardrobeZone, readWardrobeSetupDraft, saveWardrobeSetup, wardrobeSetupCanContinue, wardrobeSetupStoragePrefix,
  wardrobeZoneIssues, type WardrobeSetupDraft,
} from "@packages/app-core/wardrobe/setup";

export function WardrobeSetup({ account, eventId, title, metadata, store, onExit, onFinished, studio }: {
  studio?: { event: WardrobeEvent; events: readonly WardrobeEvent[]; switchLocked: boolean };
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
  };
  const next = async (quick = false) => {
    setShowErrors(true);
    if (!wardrobeSetupCanContinue(draft) || lock.current) return;
    if (!quick && draft.step < 2) {
      go(draft.step === 0 ? 1 : 2);
      return;
    }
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
  const titles = ["zonesTitle", "teamTitle", "reviewTitle"] as const;
  if (studio && !advanced) return <StudioSetup event={studio.event} events={studio.events} switchLocked={studio.switchLocked || draftError}
    draft={draft} setCapacity={capacity => changeZone(0, {capacity})}
    advanced={step => { setAdvanced(true); go(step); }} saving={saving} back={onExit}
    error={error || (draftError ? t("wardrobeSetup.draftError") : "")} save={() => void next(true)} />;

  return <main data-testid="wardrobe-setup-wizard" data-studio-operation="active" data-studio-busy={saving ? "true" : undefined} className="mx-auto w-full max-w-[752px] app-page-spacing space-y-(--ui-layout-section-gap)">
    <header className="space-y-4">
      <h1 className="text-[28px] leading-[34px] font-bold lg:text-[32px] lg:leading-[38px]">{t("wardrobeSetup.title")}</h1>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_150px] items-start gap-3">
          <CalendarDays aria-hidden className="mt-1 size-[18px] shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="wrap-break-word text-sm font-semibold">{title}</p>
            {metadata && <p className="mt-1 text-[13px] leading-5 text-muted-foreground">{metadata}</p>}
          </div>
        </div>
        <ActionButton tone="ghost" disabled={saving} onClick={onExit} className="shrink-0">{t("wardrobeSetup.changeEvent")}</ActionButton>
      </div>
    </header>
    <ol className="grid grid-cols-3 gap-3 text-sm text-muted-foreground">
      {(["zones", "team", "review"] as const).map((step, index) => <li key={step}
        aria-current={draft.step === index ? "step" : undefined} className={draft.step === index ? "font-semibold text-foreground" : undefined}>
        <span aria-hidden className={`mb-2 block h-0.5 rounded-full ${index <= draft.step ? "bg-[var(--ui-action)]" : "bg-white/15"}`} />
        {t(`wardrobeSetup.${step}`)}
      </li>)}
    </ol>
    <h2 className="text-xl leading-[26px] font-semibold">{t(`wardrobeSetup.${titles[draft.step]}`)}</h2>
    {draft.step === 0 && <>
      {draft.zones.map((zone, index) => {
        const issues = wardrobeZoneIssues(zone, draft.zones);
        const fieldError = (key: keyof typeof issues) => showErrors && issues[key]
          ? t(`wardrobeSetup.${key}Error`) : undefined;
        return <div key={index} className="grid gap-4 rounded-[20px] bg-[var(--ui-surface)] p-4 min-[380px]:grid-cols-2 sm:p-5">
          <Field label={c.zoneName} error={fieldError("name")} className="min-[380px]:col-span-2"><Input value={zone.name} placeholder={t("wardrobeSetup.zoneExample")}
            maxLength={60} onChange={event => changeZone(index, { name: event.target.value })} /></Field>
          <Field label={c.prefix} error={fieldError("prefix")}><Input value={zone.prefix} maxLength={8}
            onChange={event => changeZone(index, { prefix: event.target.value.toUpperCase() })} /></Field>
          <Field label={c.capacity} error={fieldError("capacity")}><Input value={zone.capacity} inputMode="numeric"
            onChange={event => changeZone(index, { capacity: event.target.value })} /></Field>
          <div className="min-[380px]:col-span-2"><p className="mb-2 text-sm font-semibold">{c.kind}</p><Select label={c.kind} placeholder={c.kind} name={`wardrobe-setup-kind-${index}`} value={zone.kind}
            onChange={value => changeZone(index, { kind: value as typeof zone.kind })}
            options={["any", "coat", "bag"].map(value => ({ value, label: c[value as typeof zone.kind] }))} /></div>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" checked={zone.enabled} onChange={event => changeZone(index, { enabled: event.target.checked })} />
            {t("wardrobeSetup.available")}
          </label>
          {!issues.prefix && !issues.capacity && <p className="self-center text-sm tabular-nums text-muted-foreground">
            {t("wardrobeSetup.zoneNumbers", { first: `${zone.prefix.trim()}001`, last: `${zone.prefix.trim()}${zone.capacity.padStart(3, "0")}` })}
          </p>}
          {index===0 && <p className="text-[13px] leading-5 text-muted-foreground min-[380px]:col-span-2">{t("wardrobeSetup.zoneHint")}</p>}
          {draft.zones.length > 1 && <ActionButton tone="ghost" onClick={() =>
            persist({ ...draft, zones: draft.zones.filter((_, n) => n !== index) })}>{c.remove}</ActionButton>}
        </div>;
      })}
      <ActionButton tone="secondary" disabled={draft.zones.length >= 20} onClick={() =>
        persist({ ...draft, zones: [...draft.zones, newWardrobeZone()] })}>{t("wardrobeSetup.addZone")}</ActionButton>
    </>}
    {draft.step === 1 && <>
      <p className="text-sm leading-6 text-muted-foreground">{t("wardrobeSetup.teamHint")}</p>
      {draft.staff.map((member, index) => <div key={index} className="grid gap-3 rounded-2xl bg-[var(--ui-surface)] p-4 sm:grid-cols-2">
        <Field label={c.email}><Input type="email" maxLength={254} value={member.email}
          onChange={event => changeMember(index, { email: event.target.value })} /></Field>
        <Select label={c.team} placeholder={c.team} name={`wardrobe-setup-role-${index}`} value={member.role}
          onChange={role => changeMember(index, { role: role as typeof member.role })} options={[
            { value: "operator", label: c.operator }, { value: "supervisor", label: c.supervisor },
          ]} />
        <ActionButton tone="ghost" onClick={() => persist({ ...draft, staff: draft.staff.filter((_, n) => n !== index) })}>{c.remove}</ActionButton>
      </div>)}
      {showErrors && !wardrobeSetupCanContinue(draft) && <p role="alert" className="text-sm text-red-300">{t("wardrobeSetup.emailError")}</p>}
      <ActionButton tone="secondary" onClick={() => persist({ ...draft, staff: [...draft.staff, { email: "", role: "operator" }] })}>
        {t("wardrobeSetup.addMember")}
      </ActionButton>
    </>}
    {draft.step === 2 && <div className="space-y-4">
      <div className="space-y-2 rounded-2xl bg-[var(--ui-surface)] p-4">
        <p className="font-semibold">{t("wardrobeSetup.zones")}</p>
        {draft.zones.map(zone => <p key={zone.prefix} className="text-sm">
          {zone.name} · {c[zone.kind]} · {zone.prefix}001 – {zone.prefix}{zone.capacity.padStart(3, "0")}
        </p>)}
        <ActionButton tone="ghost" disabled={saving} onClick={() => go(0)}>{t("common.back")} · {t("wardrobeSetup.zones")}</ActionButton>
      </div>
      <div className="space-y-2 rounded-2xl bg-[var(--ui-surface)] p-4">
        <p className="font-semibold">{t("wardrobeSetup.team")}</p>
        {draft.staff.length ? draft.staff.map(member => <p className="break-all text-sm" key={member.email}>{member.email} · {c[member.role]}</p>)
          : <p className="text-sm text-muted-foreground">{t("wardrobeSetup.noMembers")}</p>}
        <ActionButton tone="ghost" disabled={saving} onClick={() => go(1)}>{t("common.back")} · {t("wardrobeSetup.team")}</ActionButton>
      </div>
    </div>}
    {(error || draftError) && <p role="alert" className="text-sm text-red-300">{error || t("wardrobeSetup.draftError")}</p>}
    <footer className="sticky bottom-0 z-10 flex flex-wrap gap-3 border-t border-white/10 bg-black pt-3 pb-[max(16px,var(--native-safe-bottom))]">
      {studio && draft.step === 0 && draft.zones.length === 1 && !draft.staff.length && draft.zones[0].enabled &&
        <ActionButton tone="secondary" disabled={saving} onClick={() => setAdvanced(false)}>{t("common.back")}</ActionButton>}
      {draft.step > 0 && <ActionButton tone="secondary" disabled={saving} onClick={() => go(draft.step === 2 ? 1 : 0)}>{t("common.back")}</ActionButton>}
      <ActionButton size="large" className="flex-1 sm:flex-none" busy={saving} onClick={() => void next()}>
        {t(draft.step === 2 ? "wardrobeSetup.save" : "wardrobeSetup.continue")}
      </ActionButton>
    </footer>
  </main>;
}
