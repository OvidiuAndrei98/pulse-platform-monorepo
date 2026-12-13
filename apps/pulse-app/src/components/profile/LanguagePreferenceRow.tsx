"use client";

import { Globe2 } from "lucide-react";
import { ProfileSettingsRow } from "./ProfileSettingsRow";
import { useTranslation } from "react-i18next";
import { useDataProvider } from "@/core/DataProviderContext";
import { useRef, useState } from "react";
import { toast } from "sonner";

export function LanguagePreferenceRow({ render }: { render?(value: string, busy: boolean, change: () => void): React.ReactNode } = {}) {
  const { i18n, t } = useTranslation();
  const { user, updateSessionUser } = useDataProvider();
  const isRomanian = i18n.resolvedLanguage === "ro";
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const currentUser = useRef(user);
  currentUser.current = user;
  const changeLanguage = async () => {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    const nextLanguage = isRomanian ? "en" : "ro";
    try {
      if (user) {
        const updatedUser = await user.updateProfile({
          preferredLanguage: nextLanguage,
        });
        if (currentUser.current?.properties.id !== user.properties.id) return;
        updateSessionUser(updatedUser);
      }
      await i18n.changeLanguage(nextLanguage);
    } catch {
      toast.error(t("feedback.actionFailed"));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };
  if (render) return render(isRomanian ? t("profile.romanian") : t("profile.english"), saving, () => void changeLanguage());
  return (
    <ProfileSettingsRow
      icon={Globe2}
      tint="#42adff"
      label={t("profile.language")}
      value={isRomanian ? t("profile.romanian") : t("profile.english")}
      disabled={saving}
      aria-busy={saving}
      onClick={() => void changeLanguage()}
    />
  );
}
