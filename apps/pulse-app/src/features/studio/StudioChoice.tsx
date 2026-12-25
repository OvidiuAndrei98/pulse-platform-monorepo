"use client";

import { useStudioDesktop } from "./useStudioDesktop";
import { StudioEventImage } from "./StudioEventImage";
import { openStudioChoice, type StudioOption } from "@packages/browser-core/studio/choice";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Search, type LucideIcon } from "lucide-react";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { normalizeStudioSearch } from "@packages/app-core/studio/filters";
import s from "./choice.module.css";


export function StudioChoice({label, eventPicker, value, options, placeholder, onChange, disabled, invalid, testId, icon:Icon, id, name, describedBy}: {
  label?: string; value:string; options:readonly StudioOption[]; eventPicker?: boolean; placeholder:string; disabled?:boolean; invalid?:boolean;
  id?:string; name?:string; describedBy?:string;
  testId?:string; icon?:LucideIcon; onChange(value:string):void;
}) {
  const {t, i18n} = useTranslation("studio");
  const wide = useStudioDesktop();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, show] = useState(false);
  const [query, search] = useState("");
  const heading = label || placeholder;
  const selected = options.find(item => item.value === value);
  const rows = options.filter(item => normalizeStudioSearch(item.label).includes(normalizeStudioSearch(query)));
  function close() { show(false); search(""); }
  const latest = useRef(onChange);
  useLayoutEffect(() => { latest.current = onChange; });
  const keys = wide && open ? JSON.stringify(options) : "";
  useLayoutEffect(() => {
    if (!wide || !open || !anchor.current) return;
    if (disabled) { show(false); return; }
    return openStudioChoice(anchor.current, {
      label: heading, value, options: JSON.parse(keys), eventPicker, change: next => latest.current(next),
      empty: t("noResults"), search: eventPicker ? (i18n.language.startsWith("ro") ? "Caută evenimente sau locații" : "Search events or venues") : heading,
      dismiss: () => show(false),
    });
  }, [wide, open, disabled, heading, value, keys, eventPicker, i18n.language, t]);
  return <>
    {name && <input type="hidden" name={name} value={value} disabled={disabled || !options.length}/>}
    <button id={id} type="button" ref={anchor} className={s.trigger} data-desktop={wide || undefined}
      data-picker={wide && eventPicker || undefined} aria-haspopup={wide ? "listbox" : "dialog"}
      onKeyDown={e => { if (wide && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); show(true); } }} aria-expanded={open} aria-invalid={invalid}
      aria-describedby={describedBy} data-value={value}
      aria-label={heading + (selected ? ", " + selected.label : "")} data-testid={testId}
      disabled={disabled || !options.length} onClick={() => show(!open)}>
      {eventPicker && selected && <StudioEventImage src={selected.image} />}
      {Icon && <Icon aria-hidden size={19}/>}<span>{selected?.label || placeholder}</span><ChevronDown size={18} />
    </button>
    {open && !wide && <ModalFrame open onClose={close} label={heading} sheet testId="studio-choice" className={s.sheet}>
      <ModalHeader title={heading} onClose={close}/>
      <div className={s.body} data-drawer-keyboard-scroll>
        {(eventPicker || options.length > 7) && <div className={s.search}><Search size={19}/>
          <input type="search" value={query} onChange={event => search(event.currentTarget.value)}
            aria-label={heading} placeholder={eventPicker ? (i18n.language.startsWith("ro")?"Caută evenimente":"Search events") : heading} autoComplete="off" enterKeyHint="done"
            onKeyDown={event=>{ if(event.key==="Enter"){event.preventDefault();event.currentTarget.blur();} }}/>
        </div>}
        {rows.length ? rows.map(item => <button type="button" key={item.value} aria-pressed={value === item.value} data-value={item.value}
          disabled={disabled}
          onClick={() => { onChange(item.value); close(); }}>
          {eventPicker ? <>
            <StudioEventImage src={item.image} width={48} height={40} />
            <span>{item.label}<small>{item.subtitle}</small></span>
          </> : item.label}{value === item.value && <Check size={18}/>}</button>) :
          <p role="status">{t("noResults")}</p>}
      </div>
    </ModalFrame>}
  </>;
}
