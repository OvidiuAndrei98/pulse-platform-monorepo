"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Building2,
  KeyRound,
  User as UserIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useDataProvider } from "@/core/DataProviderContext";
import { OrganizerProfile } from "@/core/DataProvider";
import { ProfileAvatarUpload } from "@/components/profile/ProfileAvatarUpload";
import { PersonalDetailsForm } from "@/components/profile/PersonalDetailsForm";
import { PasswordResetRequest } from "@/components/profile/PasswordResetRequest";
import { LanguagePreferenceRow } from "@/components/profile/LanguagePreferenceRow";
import { OrganizerAccountClosure } from "@/components/profile/OrganizerAccountClosure";
import { useTranslation } from "react-i18next";
import { ApiError } from "@packages/api-client/client";
import { RequestError } from "@/components/ui/RequestFeedback";

export default function ProfilePage() {
  const { t } = useTranslation();
  const { user, updateSessionUser } = useDataProvider();
  const [organizerProfile, setOrganizerProfile] = useState<OrganizerProfile>();
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user) {
      setProfileLoading(false);
      return;
    }

    let cancelled = false;
    setProfileLoading(true);
    setProfileError(false);
    void user
      .getOrganizerProfile()
      .then((profile) => {
        if (!cancelled) setOrganizerProfile(profile);
      })
      .catch(cause => {
        if (cancelled) return;
        if (cause instanceof ApiError && cause.status === 404) setOrganizerProfile(undefined);
        else setProfileError(true);
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, attempt]);

  return (
    <div className="w-full text-foreground pb-[max(32px,var(--native-safe-bottom))]">
      <div className="mx-auto max-w-[1120px] space-y-4 px-5 pt-1 sm:px-8 lg:pt-8">
        <div className="space-y-1">
          <h1 className="hidden font-bold tracking-tight lg:block lg:text-3xl">
            {t("organizerProfile.title")}
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {t("organizerProfile.subtitle")}
          </p>
        </div>

        <div className="space-y-6">
          <div className="flex items-center gap-4 py-2">
            {user ? (
              <ProfileAvatarUpload
                user={user}
                size="medium"
                onUploaded={updateSessionUser}
              />
            ) : (
              <div className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
                <span className="text-xl font-bold">US</span>
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="truncate text-xl font-semibold">
                {user?.properties.username ||
                  t("organizerProfile.userFallback")}
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {user?.properties.email || t("common.email")}
              </p>
            </div>
          </div>

          {profileError ? <RequestError onRetry={() => setAttempt(value => value + 1)} /> :
          <div className="flex flex-col gap-4 rounded-2xl bg-[var(--ui-surface)] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg ${organizerProfile?.verificationStatus === "approved" ? "bg-primary/15 text-primary" : "bg-amber-400/10 text-amber-300"}`}
              >
                <Building2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                {profileLoading ? (
                  <>
                    <span className="mb-2 block h-4 w-32 animate-pulse bg-white/10" />
                    <span className="block h-3 w-48 animate-pulse bg-white/[0.06]" />
                  </>
                ) : (
                  <>
                    <p className="truncate text-sm font-semibold">
                      {organizerProfile?.companyName ||
                        t("dashboard.companyMissing")}
                    </p>
                    <p
                      className={`mt-1 text-xs ${organizerProfile?.verificationStatus === "approved" ? "text-primary" : "text-muted-foreground"}`}
                    >
                      {organizerProfile?.verificationStatus === "approved"
                        ? t("dashboard.companyVerified", {
                            cui: organizerProfile.cui,
                          })
                        : organizerProfile?.verificationStatus === "pending"
                          ? t("organizerProfile.companyPending")
                          : organizerProfile?.verificationStatus === "rejected"
                            ? t("organizerProfile.companyRejected")
                            : t("dashboard.companyRequired")}
                    </p>
                  </>
                )}
              </div>
            </div>
            {!profileLoading && (
                <Link
                  href="/dashboard/company"
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-white/10 px-4 text-sm font-semibold transition hover:bg-white/15"
                >
                  {t("organizerProfile.configureCompany")}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              )}
          </div>}

          <div className="grid gap-6 md:grid-cols-2">
            <Section
              title={t("organizerProfile.publicDetails")}
              icon={UserIcon}
            >
              {user && (
                <PersonalDetailsForm user={user} onSaved={updateSessionUser} />
              )}
            </Section>
            <Section
              title={t("organizerProfile.passwordSecurity")}
              icon={KeyRound}
            >
              <PasswordResetRequest email={user?.properties.email} />
            </Section>
            <Section title={t("profile.language")} icon={UserIcon}>
              <div className="-mx-2 -my-2 overflow-hidden rounded-lg border border-white/10">
                <LanguagePreferenceRow />
              </div>
            </Section>
          </div>
          {user && user.properties.role !== "user" && <OrganizerAccountClosure email={user.properties.email} />}
        </div>
      </div>
    </div>
  );
}

function Section({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof UserIcon;
  children: React.ReactNode;
}) {
  return (
    <div className="h-full space-y-5 rounded-[20px] bg-[var(--ui-surface)] p-5">
      <div className="flex items-center gap-2.5 border-b border-white/5 pb-2">
        <Icon className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-semibold tracking-wide">{title}</h2>
      </div>
      {children}
    </div>
  );
}
