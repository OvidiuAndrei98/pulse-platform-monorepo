"use client";

import { useEffect, useRef, useState } from "react";
import { CameraAdmissionGate } from "@packages/app-core/tickets/scanner";
import { manualEntryCode } from "@packages/app-core/tickets/wallet";
import { ApiError } from "@packages/api-client/client";
import type { TicketValidation } from "./useTicketValidation.contracts";

export type EntryResult = Partial<Pick<TicketValidation, "ticketType" | "invitationLabel" | "validatedAt">> & {
  status: TicketValidation["status"] | "wrong_event" | "offline_valid" | "offline_duplicate" |
    "offline_unknown" | "offline_expired" | "offline_unprepared" | "offline_error" |
    "online_only" | "limited" | "uncertain" | "recheck" | "unavailable" | "test" | "test_only" | "closed" | "other_gate";
  gateLabel?: string;
  replayed?: boolean;
  reason?: string;
};
export type Attempt = { attemptId: string; source: "camera" | "manual"; value: string; code?: string };
export type EntryAccess = {
  scope: string;
  startsAt?: string;
  endsAt: string;
  online: boolean;
  request(attempt: Attempt, signal: AbortSignal): Promise<EntryResult>;
  offline?(hash: string): Promise<EntryResult>;
  expired(): void;
};
const defaults = { continuous: true, sound: true, vibration: true };
type Options = typeof defaults;
const preferenceKey = "spottr.gate.preferences.v1";
function preferences() {
  const values = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) || "{}");
    for (const key of Object.keys(defaults) as (keyof Options)[]) {
      if (typeof saved?.[key] === "boolean") values[key] = saved[key];
    }
  } catch { /* The scanner also works without persistent preferences. */ }
  return values;
}

// The credential is required to replay the same operation. Retain it only
// in memory across a route change, scoped to this actor, role and edition.
const outstanding = new Map<string, Attempt>();
export function forgetAttempt(scope: string) { outstanding.delete(scope); }

function useEntryFeedback(enabled: boolean) {
  const context = useRef<AudioContext | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !window.AudioContext) return;
    function unlock() {
      try {
        context.current ??= new AudioContext();
        if (context.current.state === "suspended") void context.current.resume().catch(() => undefined);
      } catch { /* WebViews can restrict Web Audio. */ }
    }
    if (navigator.userActivation?.isActive) unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      void context.current?.close().catch(() => undefined);
      context.current = undefined;
    };
  }, [enabled]);
  return (status: EntryResult["status"], options: Options) => {
    const ok = status === "valid";
    const pending = status === "offline_valid";
    const used = status === "already_validated" || status === "offline_duplicate";
    try {
      if (options.vibration) navigator.vibrate?.(ok ? 45 : pending ? [25, 30, 25] : used ? [80, 60, 80] : 240);
      const audio = context.current;
      if (!options.sound || audio?.state !== "running") return;
      const tones = ok ? [960] : pending ? [700, 700] : used ? [480, 360] : [190];
      tones.forEach((hz, index) => {
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        const at = audio.currentTime + index * 0.13;
        const end = at + (hz === 190 ? 0.22 : 0.1);
        oscillator.frequency.value = hz;
        oscillator.connect(gain).connect(audio.destination);
        gain.gain.setValueAtTime(0.06, at);
        gain.gain.exponentialRampToValueAtTime(0.001, end);
        oscillator.start(at);
        oscillator.stop(end);
      });
    } catch { /* Feedback failures never change the admission decision. */ }
  };
}

function rejection(error: unknown): EntryResult {
  if (error instanceof ApiError) {
    if (error.status === 429) return { status: "limited" };
    if ([400, 404, 409, 422].includes(error.status)) {
      const data = error.data as { code?: string; reason?: string } | undefined;
      return { status: data?.code === "TICKET_WRONG_EVENT" ? "wrong_event" : "invalid", reason: data?.reason ?? data?.code };
    }
  }
  return { status: "uncertain" };
}

export function useEntryAdmission(access: EntryAccess) {
  const [options, save] = useState(preferences);
  const [result, show] = useState<EntryResult | undefined>(() => outstanding.has(access.scope) ? { status: "uncertain" } : undefined);
  const [validating, checking] = useState(false);
  const [gate] = useState(() => new CameraAdmissionGate());
  const [continuous, resume] = useState(false);
  const [ready, setReady] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const feedback = useEntryFeedback(options.sound);
  const toggle = (key: keyof Options) => {
    const next = { ...options, [key]: !options[key] };
    save(next);
    try { localStorage.setItem(preferenceKey, JSON.stringify(next)); } catch { /* Session-only settings. */ }
  };
  useEffect(() => () => {
    controller.current?.abort();
    controller.current = null;
  }, [access.scope]);
  // Only reflect the gate's clock in React. The gate itself decides whether
  // a fresh frame is permitted even if UI timers run late.
  useEffect(() => {
    if (!continuous) return;
    let timer: ReturnType<typeof setTimeout>;
    const reflect = () => {
      if (gate.ready) setReady(true);
      else timer = setTimeout(reflect, 25);
    };
    reflect();
    return () => clearTimeout(timer);
  }, [continuous, gate]);

  async function submit(raw: string, source: Attempt["source"], retry = false) {
    const { scope } = access;
    const pending = outstanding.get(scope);
    if (controller.current || document.hidden || pending && !retry) return;
    if (retry && (!pending || !access.online)) return;
    const value = (pending?.value ?? raw).trim();
    if (!value) return;
    if (retry) gate.resume(true);
    if (!gate.begin(value, source)) return;
    checking(true);
    resume(false);
    setReady(false);
    show(undefined);
    const operation = new AbortController();
    controller.current = operation;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let decision: EntryResult = { status: "unavailable" };
    try {
      const code = source === "manual" ? manualEntryCode(value) : undefined;
      if (!pending && Date.now() >= Date.parse(access.endsAt)) {
        decision = { status: "closed" };
      } else if (!pending && access.startsAt && Date.now() < Date.parse(access.startsAt)) {
        decision = { status: value === "SPOTTR:CAMERA:TEST" ? "test" : "test_only" };
      } else if (!code && !/^[0-9a-f]{64}$/i.test(value)) {
        decision = { status: "invalid" };
      } else if (!access.online) {
        decision = code || !access.offline ? { status: "online_only" } : await access.offline(value);
      } else {
        const attempt = pending ?? { attemptId: crypto.randomUUID(), value, code, source };
        outstanding.set(scope, attempt);
        timer = setTimeout(() => operation.abort(), 12_000);
        decision = await access.request(attempt, operation.signal);
        if (!decision?.status) decision = { status: "uncertain" };
      }
    } catch (error) {
      if (controller.current !== operation) return;
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        outstanding.delete(scope);
        controller.current = null;
        gate.finish(false);
        checking(false);
        show({status:"unavailable"});
        access.expired();
        return;
      }
      decision = !access.online ? { status: "offline_error" } : outstanding.has(scope) ? rejection(error) : { status: "unavailable" };
      if (retry && decision.status === "limited") decision = { status: "uncertain" };
    } finally {
      clearTimeout(timer);
    }
    if (controller.current !== operation) return;
    controller.current = null;
    if (decision.status !== "uncertain") outstanding.delete(scope);
    const auto = source === "camera" && options.continuous && decision.status === "valid" && !retry && !decision.replayed;
    gate.finish(auto);
    resume(auto);
    checking(false);
    show(decision);
    if (!retry && !decision.replayed && !document.hidden && document.hasFocus() &&
        !["test", "test_only", "uncertain", "recheck", "limited", "online_only", "unavailable"].includes(decision.status)) {
      feedback(decision.status, options);
    }
  }

  return {
    result, validating, options, toggle, continuous,
    enabled: !validating && (!result || continuous && ready),
    camera: (value: string) => void submit(value, "camera"),
    manual: (value: string) => void submit(value, "manual"),
    retry: () => {
      const attempt = outstanding.get(access.scope);
      if (attempt) void submit(attempt.value, attempt.source, true);
    },
    next: () => {
      if (controller.current || outstanding.has(access.scope)) return;
      gate.resume(true);
      resume(false);
      setReady(false);
      show(undefined);
    },
  };
}
