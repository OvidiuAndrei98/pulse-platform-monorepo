"use client";

import { useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { changeStudioFilter, type StudioFilterGroup, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { ModalFrame } from "@/components/ui/ModalFrame";
import s from "./events.module.css";

type Props = {
  id: string;
  title: string;
  className: string;
  caption?: string;
  groups: StudioFilterGroup[];
  values: StudioFilterValues;
  onApply(values: StudioFilterValues): void;
};

export function OperationsFilters({ id, title, className, caption, groups, values, onApply }: Props) {
  const { t } = useTranslation();
  const [draft, choose] = useState<StudioFilterValues>();
  const close = () => choose(undefined);
  const count = Object.keys(values).length;
  const label = t("common.filters");
  if (!groups.length && !count) return null;
  return <>
    <button className={className + " " + s.filters} type="button" onClick={() => choose(values)}
      data-testid={id} aria-label={count ? label + ", " + count : label} aria-haspopup="dialog" aria-expanded={!!draft}>
      <SlidersHorizontal size={caption ? 17 : 20} aria-hidden />{caption ?? (count > 0 && <span>{count}</span>)}
    </button>
    {draft && <ModalFrame open onClose={close} sheet label={label} className={s.sheet} testId="studio-filter-sheet">
      <div className={s.handle} />
      <header>
        <button type="button" data-testid="studio-filters-close" aria-label={t("common.close")} onClick={close}>
          <X size={20} aria-hidden />
        </button>
        <h2>{label}<small>{title}</small></h2>
        <button type="button" data-testid="studio-filters-reset" onClick={() => choose({})}>{t("common.reset")}</button>
      </header>
      <div className={s.groups}>
        {groups.map(group => <fieldset key={group.key} style={{ minWidth: 0 }}>
          <legend>{group.label}</legend>
          <div>{group.options.map(option => <button type="button" key={option.value}
            style={{ minWidth: 80, overflowWrap: "anywhere" }}
            data-testid={"studio-choice-" + group.key + "-" + (option.value || "all")}
            aria-pressed={(draft[group.key] ?? "") === option.value}
            onClick={() => choose(changeStudioFilter(draft, group.key, option.value))}>{option.label}</button>)}</div>
        </fieldset>)}
      </div>
      <footer>
        <button type="button" data-testid="studio-apply-filters" onClick={() => { onApply(draft); close(); }}>
          {t("studioFlow.regApply")}
        </button>
      </footer>
    </ModalFrame>}
  </>;
}
