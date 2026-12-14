"use client";

import { useRef, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { CircleX, Plus, Search } from "lucide-react";
import s from "./events.module.css";

type Props = {
  field?: RefObject<HTMLInputElement | null>;
  searching: boolean;
  query: string;
  placeholder: string;
  createLabel: string;
  createId: string;
  onCreate(): void;
  onChange(patch: { searching?: boolean; query?: string }): void;
  children?: ReactNode;
};

// Keep the same input mounted during both directions of the expansion.
export function StudioSearchControls({ field, searching, query, placeholder, createLabel,
  createId, onCreate, onChange, children }: Props) {
  const { t } = useTranslation("studio");
  const fallback = useRef<HTMLInputElement>(null);
  const input = field ?? fallback;
  function expand() {
    flushSync(() => onChange({ searching: true }));
    input.current?.focus();
  }
  function cancel() {
    input.current?.blur();
    onChange({ searching: false, query: "" });
  }
  return <>
    <div className={s.search}><Search size={20} aria-hidden />
      <input data-testid="studio-search" ref={input} placeholder={placeholder} aria-label={placeholder} type="search" value={query} enterKeyHint="search"
        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") cancel(); }}
        onChange={e => onChange({ query: e.target.value })} />
      {query && <button type="button" data-testid="studio-clear-search" aria-label={t("clear")} onClick={() => {
        onChange({ query: "" }); input.current?.focus();
      }}><CircleX size={18} /></button>}
      <button type="button" className={s.find} data-testid="studio-open-search" aria-label={placeholder} onClick={expand} />
    </div>
    {children}
    <button type="button" className={s.toggle} aria-label={searching ? t("closeSearch") : createLabel}
      data-testid={searching ? "studio-close-search" : createId} onClick={searching ? cancel : onCreate}>
      <Plus size={21} />
    </button>
  </>;
}
