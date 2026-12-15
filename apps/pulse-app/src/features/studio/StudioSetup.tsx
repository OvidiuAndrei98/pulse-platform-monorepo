"use client";

import { useTranslation } from "react-i18next";
import { ArrowLeft, Check, ChevronRight, Settings2, Shirt, Tags, UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "@/components/ui/ActionButton";
import { Field, Input } from "@/components/ui/Field";
import { wardrobeText } from "@packages/app-core/wardrobe/model";
import { wardrobeLabelSample, wardrobeZoneIssues, type WardrobeSetupDraft } from "@packages/app-core/wardrobe/setup";
import { placeRange } from "@packages/app-core/wardrobe/settings";
import s from "./setup.module.css";

type SetupProps = {
  draft: WardrobeSetupDraft;
  title: string;
  metadata: string;
  quick: boolean;
  saving: boolean;
  switchLocked: boolean;
  back(): void;
  children: ReactNode;
  actions: ReactNode;
};

export function StudioSetup({ draft, title, metadata, quick, saving, switchLocked, back, children, actions }: SetupProps) {
  const { t } = useTranslation();
  return <main className={s.setup} data-testid={quick ? "studio-setup" : "wardrobe-setup-wizard"}
    data-studio-operation="active" data-studio-busy={saving || switchLocked}>
    <header className={s.heading}>
      <IconButton label={t("common.back")} disabled={saving} onClick={back}><ArrowLeft size={20} /></IconButton>
      <div>
        <h1>{t("wardrobeSetup.title")}</h1>
        <p><strong>{title}</strong>{metadata && <span>{metadata}</span>}</p>
      </div>
    </header>
    {!quick && <ol className={s.steps}>
      {(["zones", "team", "review"] as const).map((step, index) => (
        <li key={step} aria-current={index === draft.step ? "step" : undefined} data-done={index < draft.step}>
          <span aria-hidden>{index < draft.step ? <Check size={16}/> : index + 1}</span>
          {t(`wardrobeSetup.${step}`)}
        </li>
      ))}
    </ol>}
    <div className={s.layout} data-step={draft.step}>
      <section className={s.editor} inert={saving}>{children}</section>
      <LabelPreview zones={draft.zones} />
      <footer className={s.actions}>{actions}</footer>
    </div>
  </main>;
}

export function QuickZone({ draft, setCapacity, advanced }: {
  draft: WardrobeSetupDraft;
  setCapacity(value: string): void;
  advanced(step: 0 | 1): void;
}) {
  const { t, i18n } = useTranslation();
  const c = wardrobeText(i18n.language.startsWith("ro"));
  const { t: studio } = useTranslation("studio");
  const zone = draft.zones[0];
  const issues = wardrobeZoneIssues(zone, draft.zones);
  return <>
    <div className={s.panel}>
      <h2>{t("studioFlow.firstCapacity")}</h2>
      <p className={s.note}>{t("studioFlow.capacityHint")}</p>
      <Field id="studio-capacity" label={c.capacity} hint={studio("oneGuest")} error={zone.capacity && issues.capacity
        ? t("studioFlow.maxCapacity") : issues.name || issues.prefix ? t("studioFlow.zoneInvalid") : undefined}>
        <Input inputMode="numeric" enterKeyHint="done" placeholder="0" value={zone.capacity}
          onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onChange={e => setCapacity(e.target.value)} />
      </Field>
    </div>
    <div className={s.options}>
      <button type="button" onClick={() => advanced(0)}>
        <Settings2 /><span>{t("studioFlow.zoneDetails")}<small>{[zone.name, zone.prefix, c[zone.kind]].join(" · ")}</small></span>
        <ChevronRight />
      </button>
      <button type="button" onClick={() => advanced(1)}>
        <UsersRound /><span>{t("wardrobeSetup.addMember")}</span><ChevronRight />
      </button>
    </div>
  </>;
}

function LabelPreview({ zones }: Pick<WardrobeSetupDraft, "zones">) {
  const { t, i18n } = useTranslation();
  const c = wardrobeText(i18n.language.startsWith("ro"));
  return <aside className={s.preview}>
    <h2><Tags size={18} aria-hidden />{t("studioFlow.labelPreview")}</h2>
    {zones.map((zone, index) => {
      const labels = wardrobeLabelSample(zone, zones);
      const count = Number(zone.capacity);
      return <div key={index} className={s.sample}>
        <div className={s.caption}>
          <strong>{zone.name.trim() || t("studioFlow.zoneName")}</strong>
          <span>{c[zone.kind]}</span>
        </div>
        {zones.length === 1 && <div aria-hidden className={s.tags} data-long={zone.prefix.length > 4}>
          {(labels.length ? labels : ["—", "—", "—"]).map((label, i) => <div key={i}>
            {count > 3 && i === 2 && labels.length > 0 && <span>···</span>}
            <b><Shirt size={18} />{label}</b>
          </div>)}
        </div>}
        <p aria-live="polite">{labels.length ? placeRange(zone.prefix.trim().toUpperCase(), count) : t("studioFlow.rangeHint")}</p>
      </div>;
    })}
    <p className={s.note}>{t("wardrobeSetup.zoneHint")}</p>
  </aside>;
}
