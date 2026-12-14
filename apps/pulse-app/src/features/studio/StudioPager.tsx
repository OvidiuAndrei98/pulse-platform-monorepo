"use client";

import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { guestPage, type GuestPage } from "@packages/app-core/studio/guestLists";
import l from "./guestList.module.css";

export function Pager({ page, onChange, name, id, summary }: {
  page: GuestPage; onChange(index: number): void; name: string; id: string; summary?: string;
}) {
  const { t } = useTranslation(undefined, {keyPrefix:"studioFlow"});
  if (page.pages < 2) return summary ? <span aria-live="polite">{summary}</span> : null;
  return <div className={l.pager} role="group" aria-label={name}>
    <span aria-live="polite" style={summary ? { marginRight: "auto" } : undefined}>{summary ?? `${page.start + 1}–${page.end} / ${page.total}`}</span>
    <button type="button" aria-label={t("mPreviousPage")} data-testid={id+"-prev"}
      disabled={!page.index} onClick={() => onChange(page.index - 1)}><ChevronLeft size={17}/></button>
    <button type="button" aria-label={t("mNextPage")} data-testid={id+"-next"}
      disabled={page.index + 1 >= page.pages} onClick={() => onChange(page.index + 1)}><ChevronRight size={17}/></button>
  </div>;
}

export function PagedRows<T>({ rows, id, name, children }: {
  rows: readonly T[]; id: string; name: string; children: (row: T) => ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const page = guestPage(rows, index);
  return <>
    {page.items.map(children)}
    <Pager page={page} name={name} id={id} onChange={setIndex} />
  </>;
}
