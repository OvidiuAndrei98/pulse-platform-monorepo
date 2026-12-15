"use client";

import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import b from "./brief.module.css";
import s from "./accountSections.module.css";

export function AccountGroup({ title, children }: { title?: string; children: ReactNode }) {
  return <section className={b.panel + " " + s.group}>
    {title && <h2>{title}</h2>}
    {children}
  </section>;
}

type RowProps = {
  testId: string;
  icon?: LucideIcon;
  image?: ReactNode;
  title: string;
  detail?: string;
  value?: string;
  success?: boolean;
} & ({ href: string; replace?: boolean } | { onClick(): void; disabled?: boolean; dialog?: boolean });

export function AccountRow(props: RowProps) {
  const { testId, icon: Icon, image, title, detail, value, success } = props;
  const content = <>
    {image ?? (Icon && <i><Icon aria-hidden /></i>)}
    <strong>{title}{detail && <small>{detail}</small>}</strong>
    {value && <span className={success ? b.status + " " + b.good : s.value}>{value}</span>}
    <ChevronRight size={16} aria-hidden />
  </>;
  const common = { className: b.line, "data-testid": testId };
  return "href" in props
    ? <Link {...common} data-studio-drilldown="" href={props.href} replace={props.replace}>{content}</Link>
    : <button {...common} type="button" disabled={props.disabled} onClick={props.onClick}
        aria-haspopup={props.dialog ? "dialog" : undefined}>{content}</button>;
}
