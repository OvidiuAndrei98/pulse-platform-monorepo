"use client";

import Image from "next/image";
import { useState,useEffect } from "react";
import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  Check,
  CircleCheck,
  LockKeyhole,
  Mail,
  UserRound,
  X,
} from "lucide-react";
import { useDataProvider } from "@/core/DataProviderContext";
import { useTranslation } from "react-i18next";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import {ActionButton as UIActionButton} from '@/components/ui/ActionButton';
import {Input as UIInput} from '@/components/ui/Field';
import {ActionLink as UIActionLink} from '@/components/ui/ActionButton';

type RegistrationState = "idle" | "loading" | "success" | "error";

export default function RegisterPage() {
  const { t,i18n } = useTranslation();
  const [club,chooseClub]=useState(false);
  useEffect(()=>{if(new URLSearchParams(location.search).get("club")==="1")chooseClub(true)},[]);
  const { register, loading } = useDataProvider();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [isOrganizer, setIsOrganizer] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [cui, setCui] = useState("");
  const [state, setState] = useState<RegistrationState>("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage("");

    if (password !== passwordConfirmation) {
      setState("error");
      setErrorMessage(t("auth.passwordsMismatch"));
      return;
    }
    if (isOrganizer && (!companyName.trim() || !cui.trim())) {
      setState("error");
      setErrorMessage(t("auth.organizerDetailsRequired"));
      return;
    }

    setState("loading");

    try {
      await register(
        username,
        email,
        password,
        isOrganizer,
        isOrganizer ? { companyName: companyName.trim(), cui: cui.trim() } : undefined,
      );
      if(club&&!isOrganizer){
        try{localStorage.setItem("spottr:activate-club",String(Date.now()))}catch{}
      }
      setState("success");
    } catch (error) {
      setState("error");
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t("auth.registrationFailed"),
      );
    }
  };

  if (state === "success") {
    return (
      <AuthScene backLabel={t("common.back")}>
        <span className="grid h-14 w-14 place-items-center rounded-full bg-white text-primary shadow-[0_20px_50px_rgba(0,0,0,0.3)]">
          <CircleCheck className="h-7 w-7" />
        </span>
        <h1 className="mt-6 text-3xl font-semibold tracking-tight text-white">{t("auth.activationTitle")}</h1>
        <p className="mt-3 text-sm leading-6 text-white/75">
          {t("auth.activationText", { email })}
        </p>
        {isOrganizer && (
          <p className="mt-3 rounded-xl border border-amber-300/20 bg-amber-300/10 px-4 py-3 text-sm leading-6 text-amber-100">
            {t("auth.organizerPendingAfterActivation")}
          </p>
        )}
        <UIActionLink
          href={club&&!isOrganizer?"/login?returnTo=%2Fclubs":"/login"}
          className="mt-7 inline-flex h-14 w-full items-center justify-center gap-2  bg-[var(--ui-action)] px-4 text-sm font-semibold  shadow-lg shadow-primary/25 transition hover:bg-primary/90"
        >
          {t("auth.goToLogin")} <ArrowRight className="h-4 w-4" />
        </UIActionLink>
      </AuthScene>
    );
  }

  return (
    <AuthScene backLabel={t("common.back")}>
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-black shadow-[0_12px_32px_rgba(0,0,0,0.22)]">
          <UserRound className="h-5 w-5" />
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
            {t("auth.newAccount")}
          </p>
          <h1 className="mt-0.5 text-3xl font-semibold tracking-tight text-white">{t("auth.createProfile")}</h1>
        </div>
      </div>

      <p className="mt-5 text-sm leading-6 text-white/75">
        {t("auth.registerHint")}
      </p>

      <div className="mt-7">
        <label className={`flex cursor-pointer items-start gap-3 rounded-2xl p-4 backdrop-blur-md transition ${isOrganizer ? "bg-primary/20 ring-1 ring-primary/60" : "bg-black/35 ring-1 ring-white/15 hover:bg-black/50"}`}>
          <input
            type="checkbox"
            checked={isOrganizer}
            onChange={(inputEvent) => setIsOrganizer(inputEvent.target.checked)}
            className="peer sr-only"
          />
          <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md transition ${isOrganizer ? "bg-primary text-primary-foreground" : "bg-white/15 text-transparent"}`}>
            <Check className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-sm font-semibold text-white">
              <Building2 className="h-4 w-4 text-primary" /> {t("auth.organizerAccount")}
            </span>
            <span className="mt-1 block text-xs leading-5 text-white/65">
              {t("auth.organizerHint")}
            </span>
          </span>
        </label>

        {isOrganizer && (
          <div className="mt-4 space-y-4 rounded-2xl bg-black/25 p-4 ring-1 ring-white/10">
            <Field label={t("auth.companyName")} icon={Building2}>
              <UIInput
                id="company-name"
                type="text"
                autoComplete="organization"
                required
                maxLength={255}
                value={companyName}
                onChange={(inputEvent) => setCompanyName(inputEvent.target.value)}
                className="h-full min-w-0 flex-1 bg-transparent text-base font-medium text-white  placeholder:text-white/45"
                placeholder={t("auth.companyNamePlaceholder")} bare
              />
            </Field>
            <Field label={t("auth.cui")} icon={BadgeCheck}>
              <UIInput
                id="company-cui"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                required
                maxLength={12}
                value={cui}
                onChange={(inputEvent) => setCui(inputEvent.target.value)}
                className="h-full min-w-0 flex-1 bg-transparent text-base font-medium text-white  placeholder:text-white/45"
                placeholder={t("auth.cuiPlaceholder")} bare
              />
            </Field>
            <p className="text-xs leading-5 text-white/55">
              {t("auth.manualVerificationHint")}
            </p>
          </div>
        )}

        <button type="button" className="min-h-11 text-primary font-semibold" onClick={()=>{chooseClub(true);setIsOrganizer(false)}}>
          {i18n?.language?.startsWith("ro")?"Înregistrează un club":"Register a club"}{club&&!isOrganizer?" ✓":""}
        </button>
        <GoogleSignInButton
          accountType={isOrganizer ? "organizer" : "user"}
          returnTo={isOrganizer ? "/studio" : club?"/clubs":"/users/me"}
          companyName={isOrganizer ? companyName : undefined}
          cui={isOrganizer ? cui : undefined}
          disabled={isOrganizer && (!companyName.trim() || !cui.trim())}
          variant="light"
          className="mt-4"
        />

        <div className="mt-6 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
          <span className="h-px flex-1 bg-white/15" />
          <span>{t("auth.or")}</span>
          <span className="h-px flex-1 bg-white/15" />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-6">
        <div className="space-y-5">
          <Field label={t("auth.username")} icon={UserRound}>
            <UIInput
              id="username"
              type="text"
              autoComplete="username"
              required
              minLength={3}
              maxLength={50}
              value={username}
              onChange={(inputEvent) => setUsername(inputEvent.target.value)}
              className="h-full min-w-0 flex-1 bg-transparent text-base font-medium text-white  placeholder:text-white/45"
              placeholder={t("auth.usernamePlaceholder")} bare
            />
          </Field>

          <Field label={t("auth.email")} icon={Mail}>
            <UIInput
              id="email"
              type="email"
              autoComplete="email"
              required
              maxLength={100}
              value={email}
              onChange={(inputEvent) => setEmail(inputEvent.target.value)}
              className="h-full min-w-0 flex-1 bg-transparent text-base font-medium text-white  placeholder:text-white/45"
              placeholder={t("auth.emailPlaceholder")} bare
            />
          </Field>

          <Field label={t("auth.password")} icon={LockKeyhole}>
            <UIInput
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={72}
              value={password}
              onChange={(inputEvent) => setPassword(inputEvent.target.value)}
              className="h-full min-w-0 flex-1 bg-transparent text-base font-medium text-white  placeholder:text-white/45"
              placeholder={t("auth.minCharacters")} bare
            />
          </Field>

          <Field label={t("auth.confirmPassword")} icon={LockKeyhole}>
            <UIInput
              id="password-confirmation"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={72}
              value={passwordConfirmation}
              onChange={(inputEvent) => setPasswordConfirmation(inputEvent.target.value)}
              className="h-full min-w-0 flex-1 bg-transparent text-base font-medium text-white  placeholder:text-white/45"
              placeholder={t("auth.confirmPassword")} bare
            />
          </Field>

        </div>

        {state === "error" && (
          <p className="mt-5 rounded-2xl bg-red-500/20 px-4 py-3 text-sm text-red-100 backdrop-blur-md">
            {errorMessage}
          </p>
        )}

        <UIActionButton
          type="submit"
          disabled={state === "loading" || loading}
          className="mt-6 flex h-14 w-full items-center justify-center gap-2 px-4 text-sm font-semibold shadow-lg shadow-primary/25 transition disabled:cursor-not-allowed disabled:opacity-50"
        >
          {state === "loading" ? t("auth.creatingAccount") : t("auth.createAccount")}
          {state !== "loading" && <ArrowRight className="h-4 w-4" />}
        </UIActionButton>
        <p className="mt-4 text-center text-[11px] leading-5 text-white/60">{t("auth.termsPrefix")} <Link href="/legal/terms" className="text-primary hover:underline">{t("auth.terms")}</Link> {t("auth.and")} <Link href="/legal/privacy" className="text-primary hover:underline">{t("auth.privacy")}</Link>.</p>
      </form>

      <p className="mt-7 text-center text-sm text-white/70">
        {t("auth.haveAccount")}{" "}
        <Link href={club&&!isOrganizer?"/login?returnTo=%2Fclubs":"/login"} className="font-semibold text-primary transition hover:text-primary/80">
          {t("auth.signIn")}
        </Link>
      </p>
    </AuthScene>
  );
}

function Field({
  label,
  icon: Icon,
  children,
}: {
  label: string;
  icon: typeof UserRound;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-bold uppercase tracking-[0.16em] text-white/65">{label}</span>
      <span className="ui-input-shell ui-input-shell--brand flex h-16 items-center gap-3 rounded-2xl bg-black/40 px-5 text-white/70 ring-1 ring-white/20 backdrop-blur-md transition focus-within:bg-primary/10 focus-within:text-primary focus-within:shadow-lg focus-within:shadow-primary/25">
        <Icon className="h-4 w-4 shrink-0" />
        {children}
      </span>
    </label>
  );
}

function AuthScene({
  children,
  backLabel,
}: {
  children: React.ReactNode;
  backLabel: string;
}) {
  return (
    <main className="relative min-h-dvh overflow-y-auto bg-black text-white">
      <div className="absolute inset-y-0 right-0 hidden w-1/2 overflow-hidden md:block">
        <Image
          src="/party-event.webp"
          alt=""
          fill
          priority
          sizes="50vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-black/55 via-black/10 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/20" />
      </div>
      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-md flex-col app-page-spacing pb-[max(2rem,calc(var(--native-safe-bottom)+1.5rem))] md:mx-0 md:w-1/2 md:max-w-none md:pb-10">
        <BackLink
          href="/"
          aria-label={backLabel}
          className="grid h-12 w-12 place-items-center rounded-full bg-black/35 text-white backdrop-blur-md transition hover:bg-black/55"
        >
          <X className="h-6 w-6" />
        </BackLink>
        <div className="my-auto w-full py-8">{children}</div>
      </div>
    </main>
  );
}
