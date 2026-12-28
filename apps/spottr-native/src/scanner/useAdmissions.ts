import { useLayoutEffect, useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { scannerLabels, scannerVerdict } from "@packages/app-core/tickets/scanner";
import { ApiError } from "../data/http";
import { AdmissionGate, isWrongEdition, type Admission, type ScanSource } from "./admission";
import { isConnectivityError } from "./data";

type Attempt = { value: string; source: ScanSource; id: string };
type Options = {
  scope: string;
  enabled: boolean;
  online: boolean;
  ro: boolean;
  current(): boolean;
  validate(attempt: Attempt, reconcile: boolean, sending: () => void): Promise<Admission>;
  settled?(result: Admission): void;
  denied(): void;
};

// Memory only. Navigating away from an in-flight POST must not let a new
// camera turn the unconfirmed document into a local acceptance on return.
const pending = new Map<string, Attempt>();
export function forgetAttempts(scope: string) { pending.delete(scope); }

export function useAdmissions(options: Options) {
  const { scope, enabled, online, ro } = options;
  const gate = useRef(new AdmissionGate());
  const revision = useRef(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Admission>();
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [uncertain, setUncertain] = useState(() => pending.has(scope));
  const [reading, setReading] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const currentScope = useRef(scope);
  useLayoutEffect(() => {
    revision.current++;
    if (currentScope.current !== scope) {
      currentScope.current = scope;
      gate.current = new AdmissionGate();
      setResult(undefined);
      setError("");
      setBlocked(false);
    }
    setUncertain(pending.has(scope));
    setBusy(false);
    setReading(gate.current.ready);
    return () => {
      revision.current++;
      clearTimeout(timer.current);
    };
  }, [scope]);

  function submit(value: string, source: ScanSource = "manual", continuous = true, retry?: Attempt) {
    if (!enabled || !options.current() || !value.trim() || gate.current.busy) return;
    if (pending.has(scope) && !retry) return;
    const version = revision.current;
    const current = () => revision.current === version && options.current();
    const owner = gate.current;
    if (retry) {
      if (!online || pending.get(scope) !== retry) return;
      owner.resume(true);
    }
    void owner.run(value, async () => {
      clearTimeout(timer.current);
      setBusy(true);
      setReading(false);
      setResult(undefined);
      setError("");
      setBlocked(false);
      setUncertain(false);
      const attempt = retry ?? { value, source, id: randomUUID() };
      return options.validate(attempt, !!retry, () => {
        if (!current()) throw new Error("STALE_CONTEXT");
        pending.set(scope, attempt);
      });
    }, source, continuous && !retry).then(admission => {
      if (!admission || !current()) return;
      pending.delete(scope);
      setResult(admission);
      setBusy(false);
      options.settled?.(admission);
      const auto = continuous && !retry && source === "camera" && admission.status === "valid" && !admission.replayed;
      setBlocked(!auto);
      if (auto) {
        const resume = () => {
          if (!current()) return;
          if (!owner.ready) timer.current = setTimeout(resume, 16);
          else setReading(true);
        };
        timer.current = setTimeout(resume, 550);
      }
    }).catch(cause => {
      if (!current()) return;
      setBusy(false);
      setBlocked(true);
      const api = cause instanceof ApiError ? cause : undefined;
      if (api && [401, 403].includes(api.status)) {
        pending.delete(scope);
        options.denied();
        setError(ro ? "Accesul de scanare a expirat" : "Scanning access expired");
        return;
      }
      const invalid = cause instanceof Error && cause.message === "INVALID_TICKET_CODE";
      if (invalid || (api && [400, 404, 409, 422].includes(api.status))) {
        pending.delete(scope);
        setResult(isWrongEdition(cause) ? { status: "wrong_event" } : { status: "invalid", reason: api?.code });
        return;
      }
      if (!retry && api?.status === 429) pending.delete(scope);
      if (pending.has(scope)) {
        setUncertain(true);
        return;
      }
      const labels = scannerLabels(ro);
      setError(cause instanceof Error && cause.message === "SCANNER_STORAGE_UNAVAILABLE" ?
        ro ? "Stocarea sigură nu este disponibilă. Reîncearcă online." : "Secure storage is unavailable. Try again online."
        : cause instanceof Error && cause.message.endsWith("_ONLINE_ONLY") ? labels.onlineOnly
        : api?.status === 429 ? labels.tooMany
        : isConnectivityError(cause) ? labels.reconnect
        : scannerVerdict("unavailable", undefined, ro));
    });
  }

  return {
    result, busy, error, uncertain, blocked, reading: reading && !uncertain && !busy && !blocked,
    submit,
    reconcile() {
      const attempt = pending.get(scope);
      if (attempt) submit(attempt.value, attempt.source, false, attempt);
    },
    clearResult(allowSame = false) {
      if (pending.has(scope) || gate.current.busy) return;
      clearTimeout(timer.current);
      gate.current.resume(allowSame);
      setReading(true);
      setBlocked(false);
      setResult(undefined);
      setError("");
    },
  };
}

export type AdmissionControls = ReturnType<typeof useAdmissions>;
