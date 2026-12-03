import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import styles from "./ProfileSettings.module.css";

type Props = Omit<ComponentPropsWithoutRef<"button">, "children"> & {
  icon: LucideIcon;
  tint: string;
  label: string;
  hint?: ReactNode;
  value?: string;
  trailing?: ReactNode;
  danger?: boolean;
};

export function ProfileSettingsRow({ icon: Icon, tint, label, hint, value, trailing, danger, ...button }: Props) {
  return (
    <button type="button" className={styles.row} {...button}>
      <span className={styles.tile} style={{ color: tint }} aria-hidden="true"><Icon size={20} /></span>
      <span className={styles.copy}>
        <span className={danger ? styles.danger : undefined}>{label}</span>
        {hint && <span className={styles.hint}>{hint}</span>}
      </span>
      {value && <span className={styles.value}>{value}</span>}
      {trailing ?? <ChevronRight className={styles.chevron} size={16} aria-hidden="true" />}
    </button>
  );
}
