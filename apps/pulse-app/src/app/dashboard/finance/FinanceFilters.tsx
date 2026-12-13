"use client";

import { useEffect, useRef, useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { studioPeriod, type DocumentCount } from "@packages/app-core/studio/documents";
import {
  changeStudioFilter, normalizeStudioSearch, studioFilterSelection, type StudioFilterValues, type StudioFilterGroup,
} from "@packages/app-core/studio/filters";
import sheet from "@/features/studio/events.module.css";
import s from "./documents.module.css";

type Props = {
  subtitle?: string;
  testPrefix?: string;
  searchRef?: React.RefObject<HTMLInputElement | null>;
  query: string;
  placeholder: string;
  groups: StudioFilterGroup[];
  values: StudioFilterValues;
  onSearch: (q: string) => void;
  onApply: (next: StudioFilterValues) => void;
  count: (draft: StudioFilterValues) => DocumentCount;
  onPreview?: (draft: StudioFilterValues) => void;
  onCancelPreview?: () => void;
};

export function FinanceFilters({ query, placeholder, onSearch, groups, values, onApply, count, onPreview, onCancelPreview, subtitle, testPrefix="finance", searchRef }: Props) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<StudioFilterValues>();
  const [optionQuery, findOption] = useState("");
  const selected = studioFilterSelection(groups, values);
  const field = useRef<HTMLInputElement>(null);
  const input = searchRef ?? field;
  const opener = useRef<HTMLButtonElement>(null);
  const drag = useRef<number | null>(null);
  const close = () => { setDraft(undefined); findOption(""); };
  const placePanel = () => {
    const panel = document.querySelector<HTMLElement>('[data-testid="' + CSS.escape(testPrefix) + '-filters-panel"]');
    const anchor = opener.current?.getBoundingClientRect();
    if (!panel || !anchor) return;
    panel.style.setProperty("--anchor", Math.max(8, Math.min(innerHeight - 320, anchor.bottom + 10)) + "px");
    panel.style.setProperty("--end", Math.max(12, Math.min(innerWidth - 428, innerWidth - anchor.right)) + "px");
  };
  useEffect(() => {
    if (!draft) return;
    onPreview?.(draft);
    window.addEventListener("resize", placePanel);
    return () => { window.removeEventListener("resize", placePanel); onCancelPreview?.(); };
  }, [draft, onPreview, onCancelPreview]);
  const incomplete = !!draft && !studioPeriod(draft);
  const total = draft ? count(draft) : 0;
  return <>
    <div className={s.searchBar}>
      <div className={sheet.search}>
        <Search aria-hidden size={19} />
        <input ref={input} data-testid={testPrefix+"-search"} placeholder={placeholder} aria-label={placeholder} type="search" autoComplete="off"
          value={query} onChange={event => onSearch(event.target.value)} enterKeyHint="search"
          onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        {query && <button type="button" aria-label={t("studioFlow.filter.cancelSearch")} data-testid={testPrefix+"-clear"}
          onClick={() => { onSearch(""); input.current?.focus(); }}><X aria-hidden size={17} /></button>}
      </div>
      <button ref={opener} type="button" data-testid={testPrefix+"-filters"} aria-haspopup="dialog" aria-expanded={!!draft}
        aria-label={t("common.filters") + " · " + selected.length} className={sheet.filters}
        onClick={() => { input.current?.blur(); setDraft(values); }}>
        <SlidersHorizontal aria-hidden size={19} />{!!selected.length && <span>{selected.length}</span>}
      </button>
    </div>
    {!!selected.length && <div className={sheet.chips}>
      {selected.map(({ label, key }) => <button key={key} type="button"
        aria-label={t("studioFlow.filter.remove", { label })} data-testid={testPrefix+"-remove-" + key}
        onClick={() => onApply(changeStudioFilter(values, key, ""))}>{label}<X size={15} aria-hidden /></button>)}
      <button type="button" onClick={() => onApply({})}>{t("studioFlow.filter.clear")}</button>
    </div>}
    {!!draft && <ModalFrame open onClose={close} label={t("common.filters")} sheet testId={testPrefix+"-filters-panel"}
      className={sheet.sheet + " " + s.panel} onPresented={placePanel}>
      <div className={sheet.handle} onPointerDown={e => { drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerUp={e => { if (drag.current !== null && e.clientY - drag.current > 50) close(); drag.current = null; }} />
      <header>
        <button type="button" aria-label={t("common.close")} onClick={close}><X size={20} aria-hidden /></button>
        <h2>{t("common.filters")}{subtitle && <small>{subtitle}</small>}</h2>
        <button type="button" onClick={() => { setDraft({}); findOption(""); }}>{t("common.reset")}</button>
      </header>
      <div className={sheet.groups}>
        {groups.map(group => {
          const searchable = (group.key === "eventId" || group.key === "zoneId") && group.options.length > 6;
          const term = normalizeStudioSearch(optionQuery);
          const options = searchable && term ? group.options.filter(option =>
            !option.value || normalizeStudioSearch(option.label).includes(term)) : group.options;
          return <fieldset key={group.key}>
          <legend>{group.label}</legend>
          {searchable && <input className={s.optionSearch} type="search" autoComplete="off" value={optionQuery}
            aria-label={t("studioFlow.filter.search")} placeholder={t("studioFlow.filter.search")}
            onChange={event => findOption(event.target.value)} />}
          {searchable && options.length === 1 && <p role="status">{t("studioFlow.filter.noResults")}</p>}
          <div className={searchable ? s.optionList : undefined}>{options.map(option => <button key={option.value} type="button"
            data-testid={testPrefix+"-choice-" + group.key + "-" + option.value} aria-pressed={(draft[group.key] || "") === option.value}
            onClick={() => { setDraft(changeStudioFilter(draft, group.key, option.value)); if (searchable) findOption(""); }}>{option.label}</button>)}</div>
          {group.key === "period" && draft.period === "custom" && <div className={s.dates}>
            {(["from", "to"] as const).map(key => <label key={key}>{t("studioFlow.docs." + key)}
              <input type="date" value={draft[key] || ""} aria-invalid={incomplete}
                min={key === "to" ? draft.from : undefined} max={key === "from" ? draft.to : undefined}
                onChange={event => setDraft({ ...draft, [key]: event.target.value })} /></label>)}
          </div>}
        </fieldset>})}
      </div>
      <footer>
        <button type="button" disabled={incomplete || total === 0 || total === "loading"} aria-live="polite" data-testid={testPrefix+"-apply"}
          onClick={() => { if (total === "error") return onPreview?.(draft); onApply(draft); close(); }}>
          {incomplete ? t("studioFlow.docs.check") : total === "loading" ? t("common.loading") : total === "error" ? t("common.retry")
            : total === 0 ? t("studioFlow.filter.noResults") : t("studioFlow.filter.show", { count: total })}
        </button>
      </footer>
    </ModalFrame>}
  </>;
}
