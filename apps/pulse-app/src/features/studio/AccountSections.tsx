"use client";

import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ProfileSettingsContent, ProfileSettingsRow } from "@/components/profile/ProfileSettingsRow";
import settings from "@/components/profile/ProfileSettings.module.css";
import b from "./brief.module.css";
import s from "./accountSections.module.css";

type GroupProps = { title?: string; children: ReactNode };

export function AccountGroup({ title, children }: GroupProps) {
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
  valueColor?: string;
  success?: boolean;
  tint?: string;
  danger?: boolean;
  hideChevron?: boolean;
} & ({ href: string; replace?: boolean } | { onClick(): void; disabled?: boolean; dialog?: boolean });

export function PhoneAccountGroup({ title, action, live, children }: GroupProps & { action?: ReactNode; live?: boolean }) {
  return <section className={s.phoneSection}>
    {title && <div className={s.phoneHeader}><h2 aria-live={live ? "polite" : undefined}>{title}</h2>{action}</div>}
    <div className={settings.group}>{children}</div>
  </section>;
}

export function PhoneAccountRow(props: RowProps) {
  const { testId, icon, image, title, detail, value, success, tint, danger, hideChevron } = props;
  if (icon) {
    const item = { icon, tileContent: image, label: title, hint: detail, value, valueColor: success ? "#63e6b4" : props.valueColor,
      tint: tint ?? "#ff0446", danger, trailing: hideChevron ? false : undefined };
    return "href" in props ?
      <Link data-testid={testId} className={settings.row} data-studio-drilldown="" href={props.href} replace={props.replace}>
        <ProfileSettingsContent {...item} />
      </Link> :
      <ProfileSettingsRow data-testid={testId} {...item} disabled={props.disabled} onClick={props.onClick}
        aria-haspopup={props.dialog ? "dialog" : undefined} />;
  }
  const common = { className: settings.row + " " + s.identity, "data-testid": testId };
  const identity = <>
    {image}
    <span>{title}{detail && <small>{detail}</small>}</span>
    <ChevronRight className={settings.chevron} size={16} aria-hidden />
  </>;
  return "href" in props
    ? <Link {...common} data-studio-drilldown="" href={props.href} replace={props.replace}>{identity}</Link>
    : <button {...common} type="button" aria-haspopup={props.dialog ? "dialog" : undefined}
        disabled={props.disabled} onClick={props.onClick}>{identity}</button>;
}

export function accountSections(expanded: boolean) {
  return expanded ? { AccountGroup, AccountRow } : { AccountGroup: PhoneAccountGroup, AccountRow: PhoneAccountRow };
}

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
