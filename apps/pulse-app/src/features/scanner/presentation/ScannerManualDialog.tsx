"use client";

import { ArrowLeft, Pencil, ScanLine, Users, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { ActionButton } from "@/components/ui/ActionButton";
import type { TicketValidationWorkspaceModel } from "../useTicketValidation";

const roundButton =
  "grid size-11 shrink-0 place-items-center rounded-full border border-white/10 bg-[#101012]/80 text-white backdrop-blur-md";
type Counts = { totalScanned: number; totalTickets: number };

export function ScannerPermission({
  eventTitle,
  onClose,
  onAllow,
  onManual,
  error,
}: {
  eventTitle?: string;
  onClose(): void;
  onAllow(): void;
  onManual(): void;
  error?: string;
}) {
  const { t, i18n } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  return (
    <ModalFrame open onClose={onClose} label={t("validation.title")} placement="side">
      <div
        data-drawer-keyboard-scroll
        className="flex min-h-full flex-col gap-6 overflow-auto bg-black p-5 text-left text-white"
      >
        <header className="flex items-center justify-between gap-3 pt-[var(--ui-safe-top)]">
          <div>
            <p className="text-sm font-bold text-primary">{t("validation.title")}</p>
            <p className="text-xl font-bold">{eventTitle}</p>
          </div>
          <button type="button" className={roundButton} onClick={onClose} aria-label={t("common.close")}>
            <X size={20} />
          </button>
        </header>
        <div className="my-auto space-y-5 pt-4 text-center">
          <h2 className="text-2xl">{ro ? "Permite accesul la cameră" : "Allow camera access"}</h2>
          <div className="flex h-[min(39dvh,334px)] min-h-32 flex-col items-center justify-center gap-6 rounded-[22px] border border-white/10 bg-[radial-gradient(ellipse_at_center,#43111e,#131113)]">
            <div className="relative grid w-[88px] place-items-center">
              <ScanLine size={60} />
              <span className="absolute h-0.5 w-full bg-primary" />
            </div>
            <p className="text-sm font-bold">{ro ? "Camera este oprită" : "Camera is off"}</p>
          </div>
          <p className="text-base text-muted-foreground">
            {ro
              ? "Folosești camera pentru a citi biletele și invitațiile. Poți introduce și codul manual."
              : "Use the camera to scan tickets and invitations. You can also enter the code manually."}
          </p>
          {error && (
            <p role="alert" className="text-sm text-red-300">
              {error}
            </p>
          )}
        </div>
        <div className="grid gap-3">
          <ActionButton onClick={onAllow} className="min-h-12">
            <ScanLine size={18} />
            {ro ? "Permite accesul" : "Allow camera"}
          </ActionButton>
          <ActionButton tone="secondary" onClick={onManual} className="min-h-12">
            <Pencil size={18} />
            {t("validation.enterCodeManually")}
          </ActionButton>
        </div>
      </div>
    </ModalFrame>
  );
}

export function ScannerGateSurface({
  eventTitle,
  totals,
  isOnline,
  disabled,
  onSubmit,
  onClose,
  onHistory,
  children,
  manual,
  onTyping,
}: {
  eventTitle?: string;
  totals?: Counts | null;
  isOnline?: boolean;
  disabled?: boolean;
  onSubmit(code: string): void;
  onClose(): void;
  onHistory?: () => void;
  children?: ReactNode;
  manual?: boolean;
  onTyping?(typing: boolean): void;
}) {
  const { t, i18n } = useTranslation();
  const ro = i18n.language.startsWith("ro"),
    labels = scannerLabels(ro);
  const [code, setCode] = useState("");
  const canSubmit = !disabled && !!code.trim();
  return (
    <div className="relative mx-auto flex h-full max-w-[520px] flex-col gap-4 overflow-y-auto px-5 pt-[max(24px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))] text-center text-white">
      <header className="relative z-10 flex items-center justify-between gap-3">
        <button className={roundButton} type="button" onClick={onClose} aria-label={t("common.back")}>
          <ArrowLeft size={20} />
        </button>
        <div className="flex min-h-11 min-w-0 items-center gap-2 rounded-full border border-white/10 bg-[#101012]/80 px-6 text-sm font-bold backdrop-blur-md">
          <img src="/spottr-logo.svg" width={18} height={18} alt="" />
          <span className="truncate">{eventTitle}</span>
        </div>
        {onHistory ? (
          <button className={roundButton} type="button" onClick={onHistory} aria-label={labels.entries}>
            <Users size={18} />
          </button>
        ) : (
          <span className="size-11" />
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 pb-[clamp(0px,calc(26dvh-114px),106px)]">
        {manual ? (
          <ScanLine size={60} className="text-primary" />
        ) : (
          <div
            aria-hidden
            data-testid="scanner-camera-frame"
            className="relative aspect-square w-[min(68vw,clamp(86px,calc(100dvh-320px),41dvh),340px)] shrink-0 rounded-[28px] shadow-[0_0_0_160vmax_rgba(0,0,0,.32)]"
          >
            {[
              "top-0 left-0 rounded-tl-[28px] border-t-4 border-l-4",
              "top-0 right-0 rounded-tr-[28px] border-t-4 border-r-4",
              "bottom-0 left-0 rounded-bl-[28px] border-b-4 border-l-4",
              "right-0 bottom-0 rounded-br-[28px] border-r-4 border-b-4",
            ].map((edge) => (
              <span key={edge} className={"absolute size-10 border-primary " + edge} />
            ))}
            <span className="absolute inset-x-5 top-8 h-0.5 bg-primary shadow-[0_0_8px_2px_var(--primary)]" />
          </div>
        )}
        <p className="relative text-base font-bold">
          {manual
            ? t("validation.enterCodeManually")
            : ro
              ? "Scanează biletul sau invitația"
              : "Scan the ticket or invitation"}
        </p>
      </div>
      <div className="relative space-y-3">
        {children}
        <form
          className="flex min-h-16 items-center gap-2 rounded-full border border-white/10 bg-[#101012]/90 py-1.5 pr-2 pl-5 text-left backdrop-blur-md has-[:focus-visible]:border-white/40"
          onSubmit={(event) => {
            event.preventDefault();
            event.currentTarget.querySelector("input")?.blur();
          }}
        >
          <input
            data-testid="scanner-code-input"
            enterKeyHint="done"
            onKeyDown={event => {
              if (!event.nativeEvent.isComposing && (event.key === "Escape" || event.key === "Enter")) {
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.blur();
              }
            }}
            aria-label={labels.manual}
            placeholder={labels.manual}
            data-dialog-initial-focus={manual ? true : undefined}
            type="text"
            value={code}
            spellCheck={false}
            autoCorrect="off"
            autoComplete="off"
            maxLength={256}
            onChange={(event) => {
              setCode(event.target.value);
              onTyping?.(!!event.target.value);
            }}
            disabled={disabled}
            className="min-h-11 min-w-0 flex-1 bg-transparent text-base text-white placeholder:text-muted-foreground focus:outline-none"
          />
          <button
            type="button"
            onClick={() => { if (canSubmit) onSubmit(code.trim()); }}
            data-testid="scanner-validate"
            className="h-12 w-[34%] rounded-full border border-white/10 bg-[var(--ui-action)] text-sm font-bold disabled:bg-[#1d1519]"
            disabled={!canSubmit}
          >
            {ro ? "Verifică" : "Verify"}
          </button>
        </form>
        {isOnline === false && <p className="text-xs text-amber-200">{labels.onlineOnly}</p>}
        <div className="flex items-center justify-center gap-2 text-sm">
          <span className={"size-2 rounded-full " + (isOnline === false ? "bg-amber-200" : "bg-[#78d8ba]")} />
          {totals && isOnline && (
            <>
              <strong>
                {totals.totalScanned} / {totals.totalTickets} {labels.entries.toLowerCase()}
              </strong>
              <span>·</span>
            </>
          )}
          <span className="text-muted-foreground">{isOnline === false ? "Offline" : "Online"}</span>
        </div>
      </div>
    </div>
  );
}

export function ScannerManualDialog({
  model,
  open,
  onClose,
}: {
  model: TicketValidationWorkspaceModel;
  open: boolean;
  onClose(): void;
}) {
  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      label={model.t("validation.enterCodeManually")}
      placement="side"
    >
      <div data-drawer-keyboard-scroll className="h-full bg-black">
        <ScannerGateSurface
          eventTitle={model.selectedEvent?.title}
          disabled={model.admissionsClosed || model.validating}
          totals={model.totals}
          isOnline={model.isOnline}
          onClose={onClose}
          manual
          onHistory={() => {
            onClose();
            model.setScanHistoryOpen(true);
          }}
          onSubmit={(value) => {
            onClose();
            void model.submitValidationHash(value, true);
          }}
        />
      </div>
    </ModalFrame>
  );
}
