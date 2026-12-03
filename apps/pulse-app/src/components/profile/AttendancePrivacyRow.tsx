"use client";

import { Eye, EyeOff } from "lucide-react";
import { ProfileSettingsRow } from "./ProfileSettingsRow";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDataProvider } from "@/core/DataProviderContext";

export function AttendancePrivacyRow() {
  const { t } = useTranslation();
  const { user } = useDataProvider();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [isVisible, setIsVisible] = useState(
    user?.properties.showAttendancePublicly ?? true,
  );

  useEffect(() => {
    if (user) setIsVisible(user.properties.showAttendancePublicly);
  }, [user]);

  if (!user) return null;

  const toggleVisibility = async () => {
    if (saving) return;

    const nextVisibility = !isVisible;
    setIsVisible(nextVisibility);
    setSaving(true);
    setFailed(false);
    try {
      await user.updateProfile({ showAttendancePublicly: nextVisibility });
    } catch {
      setIsVisible(!nextVisibility);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProfileSettingsRow
      icon={isVisible ? Eye : EyeOff}
      tint="#53d98a"
      label={t("profile.attendancePrivacy")}
      hint={failed
        ? <span className="text-red-400">{t("profile.privacyUpdateFailed")}</span>
        : t(isVisible ? "profile.attendanceVisible" : "profile.attendanceHidden")}
      onClick={() => void toggleVisibility()}
      aria-pressed={isVisible}
      disabled={saving}
      trailing={
        <span
          aria-hidden="true"
          className={`relative h-6 w-11 shrink-0 rounded-full border transition ${isVisible ? "border-primary/45 bg-primary" : "border-white/15 bg-white/5"}`}
        >
          <span className={`absolute top-0.5 h-4.5 w-4.5 rounded-full bg-white shadow-sm transition-transform ${isVisible ? "translate-x-5" : "translate-x-0.5"}`} />
        </span>
      }
    />
  );
}
