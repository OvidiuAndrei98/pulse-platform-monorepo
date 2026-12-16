import type { CSSProperties, ReactNode } from "react";
import s from "./PillTabs.module.css";

/** Quick Connect's sliding selection. The track stays mounted across tab changes. */
export function PillTabs({ label, index, count, children, className = "", navigation = false }: {
  label: string; index: number; count: number; children: ReactNode; className?: string; navigation?: boolean;
}) {
  const Track = navigation ? "nav" : "div";
  return <Track role={navigation ? undefined : "group"} aria-label={label} className={s.tabs + " " + className}
    style={{ "--tab-count": count, "--tab-index": index } as CSSProperties}>
    <span aria-hidden="true" className={s.pill} />
    {children}
  </Track>;
}
