"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { studioPeriod, type DocumentCount } from "@packages/app-core/studio/documents";
import {
  changeStudioFilter, normalizeStudioSearch, studioFilterSelection, type StudioFilterValues, type StudioFilterGroup,
} from "@packages/app-core/studio/filters";
import sheet from "@/features/studio/events.module.css";
import s from "./documents.module.css";

type Props = {
  filterLabel?: string;
  resultLabel?: (total: number) => string;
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

export function FinanceFilters({ query, placeholder, onSearch, groups, values, onApply, count, onPreview, onCancelPreview, subtitle, filterLabel, resultLabel, testPrefix="finance", searchRef }: Props) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<StudioFilterValues>();
  const [optionQuery, findOption] = useState("");
  const [listKey, openList] = useState<string>();
  const list = groups.find(group => group.key === listKey);
  const selected = studioFilterSelection(groups, values);
  const field = useRef<HTMLInputElement>(null);
  const input = searchRef ?? field;
  const opener = useRef<HTMLButtonElement>(null);
  const drag = useRef<number | null>(null);
  const back = () => { openList(undefined); findOption(""); };
  const close = () => { setDraft(undefined); back(); };
  const placePanel = () => {
    const panel = document.querySelector<HTMLElement>('[data-testid="' + CSS.escape(testPrefix) + '-filters-panel"]');
    const anchor = opener.current?.getBoundingClientRect();
    if (!panel || !anchor) return;
    panel.style.setProperty("--anchor", Math.max(12, Math.min(innerHeight - 470, anchor.bottom + 10)) + "px");
    panel.style.setProperty("--end", Math.max(12, Math.min(innerWidth - panel.offsetWidth - 12, innerWidth - anchor.right)) + "px");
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
        <SlidersHorizontal aria-hidden size={19} />{filterLabel && <strong>{filterLabel}</strong>}{!!selected.length && <span>{selected.length}</span>}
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
        <button type="button" aria-label={t(list ? "common.back" : "common.close")} onClick={list ? back : close}>
          {list ? <ChevronLeft size={20} aria-hidden /> : <X size={20} aria-hidden />}
        </button>
        <h2>{list?.label ?? t("common.filters")}{!list && subtitle && <small>{subtitle}</small>}</h2>
        <button type="button" onClick={() => { setDraft({}); back(); }}>{t("common.reset")}</button>
      </header>
      {list && <label className={s.optionSearch}>
        <Search size={18} aria-hidden />
        <input type="search" autoFocus autoComplete="off" value={optionQuery}
          aria-label={list.label} placeholder={list.label} onChange={event => findOption(event.target.value)} />
      </label>}
      <div className={sheet.groups} key={listKey ?? "filters"}>
        {(list ? [list] : groups).map(group => {
          const searchable = (group.key === "eventId" || group.key === "zoneId") && group.options.length > 6;
          const term = normalizeStudioSearch(optionQuery);
          const options = searchable && term ? group.options.filter(option =>
            !option.value || normalizeStudioSearch(option.label).includes(term)) : group.options;
          if (searchable && !list) return <fieldset key={group.key}>
            <legend>{group.label}</legend>
            <button type="button" className={s.selectList} data-testid={testPrefix+"-select-"+group.key}
              onClick={() => openList(group.key)}>
              {options.find(option => option.value === (draft[group.key] || ""))?.label ?? group.label}
              <ChevronRight size={17} aria-hidden />
            </button>
          </fieldset>;
          return <fieldset key={group.key} aria-label={group.label}>
          {!list && <legend>{group.label}</legend>}
          {searchable && options.length === 1 && <p role="status">{t("studioFlow.filter.noResults")}</p>}
          <div className={searchable ? s.optionList : undefined}>{options.map(option => <button key={option.value} type="button"
            data-testid={testPrefix+"-choice-" + group.key + "-" + option.value} aria-pressed={(draft[group.key] || "") === option.value}
            onClick={() => { setDraft(changeStudioFilter(draft, group.key, option.value)); if (list) back(); }}>
            {option.label}{list && (draft[group.key] || "") === option.value && <Check size={17} aria-hidden />}
          </button>)}</div>
          {group.key === "period" && draft.period === "custom" && <div className={s.dates}>
            {(["from", "to"] as const).map(key => <label key={key}>{t("studioFlow.docs." + key)}
              <input type="date" value={draft[key] || ""} aria-invalid={incomplete}
                min={key === "to" ? draft.from : undefined} max={key === "from" ? draft.to : undefined}
                onChange={event => setDraft({ ...draft, [key]: event.target.value })} /></label>)}
          </div>}
        </fieldset>})}
      </div>
      {!list && <footer>
        <button type="button" disabled={incomplete || total === 0 || total === "loading"} aria-live="polite" data-testid={testPrefix+"-apply"}
          onClick={() => { if (total === "error") return onPreview?.(draft); onApply(draft); close(); }}>
          {incomplete ? t("studioFlow.docs.check") : total === "loading" ? t("common.loading") : total === "error" ? t("common.retry")
            : total === 0 ? t("studioFlow.filter.noResults") : resultLabel?.(total) ?? t("studioFlow.filter.show", { count: total })}
        </button>
      </footer>}
    </ModalFrame>}
  </>;
}
