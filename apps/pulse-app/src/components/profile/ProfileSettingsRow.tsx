import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import styles from "./ProfileSettings.module.css";

type Props = Omit<ComponentPropsWithoutRef<"button">, "children"> & {
  icon: LucideIcon;
  tint: string;
  tileContent?: ReactNode;
  label: string;
  hint?: ReactNode;
  value?: string;
  valueColor?: string;
  trailing?: ReactNode;
  danger?: boolean;
};

export function ProfileSettingsContent({ icon: Icon, tint, tileContent, label, hint, value, valueColor, trailing, danger }: Props) {
  return (
    <>
      <span className={styles.tile} style={{ color: tint }} aria-hidden="true">{tileContent ?? <Icon size={20} />}</span>
      <span className={styles.copy}>
        <span className={danger ? styles.danger : undefined}>{label}</span>
        {hint && <span className={styles.hint}>{hint}</span>}
      </span>
      {value && <span className={styles.value} style={{ color: valueColor }}>{value}</span>}
      {trailing ?? <ChevronRight className={styles.chevron} size={16} aria-hidden="true" />}
    </>
  );
}

export function ProfileSettingsRow({ icon, tint, tileContent, label, hint, value, valueColor, trailing, danger, ...button }: Props) {
  return (
    <button type="button" className={styles.row} {...button}>
      <ProfileSettingsContent {...{ icon, tint, tileContent, label, hint, value, valueColor, trailing, danger }} />
    </button>
  );
}
