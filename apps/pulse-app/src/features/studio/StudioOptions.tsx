import type { ComponentProps } from "react";
import Link from "next/link";
import { ProfileSettingsContent, ProfileSettingsRow } from "@/components/profile/ProfileSettingsRow";
import settings from "@/components/profile/ProfileSettings.module.css";

export function StudioOptions({ className = "", ...props }: ComponentProps<"div">) {
  return <div {...props} className={settings.group + " " + className} />;
}

type Option = Omit<ComponentProps<typeof ProfileSettingsRow>, "tint" | "onClick"> & {
  "data-testid"?: string;
  target?: string | (() => void);
  tint?: string;
};

export function StudioOption({ target, tint = "var(--studio-pink)", icon, label, value, valueColor, hint, trailing, ...button }: Option) {
  const item = { icon, label, value, valueColor, hint, trailing, tint };
  if (typeof target === "function") return <ProfileSettingsRow {...item} {...button} onClick={target} />;
  if (!target) return <div className={settings.row}><ProfileSettingsContent {...item} trailing={false} /></div>;
  return <Link href={target} className={settings.row} data-studio-drilldown="" data-testid={button["data-testid"]}>
    <ProfileSettingsContent {...item} />
  </Link>;
}
