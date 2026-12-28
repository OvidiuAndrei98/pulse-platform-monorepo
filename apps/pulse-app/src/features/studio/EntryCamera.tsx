"use client";

import { useEffect, useRef, useState } from "react";
import { CameraOff, Flashlight, FlashlightOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { isNativePlatform } from "@/lib/native/platform";
import { startWebQrCamera } from "@/components/tickets/webQrCamera";
import s from "./entry.module.css";

type Torch = { torch?: boolean };

export function EntryCamera({ onRead, enabled, success, hideHint, active = true }: {
  onRead(value: string): void;
  enabled?: boolean;
  active?: boolean;
  success?: boolean;
  hideHint?: boolean;
}) {
  const { t, i18n } = useTranslation("studio");
  const video = useRef<HTMLVideoElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const read = useRef(onRead);
  const reading = useRef(enabled ?? true);
  read.current = onRead;
  reading.current = enabled ?? true;
  // The wardrobe keeps its embedded, one-shot QR preview.
  const embedded = enabled === undefined;
  const [attempt, retry] = useState(0);
  const [error, setError] = useState<string>();
  const [torch, setTorch] = useState<boolean>();
  const [multiple, warn] = useState(false);
  const [ready, setReady] = useState(false);
  const native = !embedded && isNativePlatform();
  const ro = i18n.language.startsWith("ro");
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    setError(undefined);
    setReady(false);
    setTorch(undefined);
    const target = video.current!;
    const canRead = () => reading.current && !signal.aborted && !document.hidden;
    const onCode = (value: string) => {
      if (!canRead()) return;
      if (embedded) controller.abort();
      read.current(value);
    };
    const ambiguous = (value: boolean) => { if (canRead()) warn(value); };
    async function start() {
      if (signal.aborted) return;
      if (native) {
        const { startNativeQrCamera } = await import("@/components/tickets/nativeQrCamera");
        await startNativeQrCamera(signal, onCode, ambiguous);
      } else {
        await startWebQrCamera(target, signal, onCode, {
          enabled: canRead, guide: () => guide.current, multiple: ambiguous,
        });
      }
      if (signal.aborted) return;
      const track = (target?.srcObject as MediaStream | null)?.getVideoTracks()[0];
      if ((track?.getCapabilities?.() as Torch | undefined)?.torch) setTorch(false);
      track?.addEventListener("ended", () => { controller.abort(); setError("cameraAbsent"); }, { signal });
      setReady(true);
    }
    queueMicrotask(() => void start().catch(cause => {
      if (signal.aborted) return;
      controller.abort();
      setError(cause?.name === "NotAllowedError" ? "cameraDenied" : "cameraAbsent");
    }));
    const pause = () => controller.abort();
    window.addEventListener("pagehide", pause, { signal });
    return pause;
  }, [attempt, active, native, embedded]);

  async function toggleTorch() {
    const track = (video.current?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet & Torch] });
      if ((video.current?.srcObject as MediaStream | null)?.getVideoTracks()[0] === track) setTorch(!torch);
    } catch { setTorch(undefined); }
  }
  return <div className={s.camera} data-testid="studio-camera" data-embedded={embedded} data-native={native && ready && !error}>
    {!native && <video muted playsInline ref={video} aria-hidden />}
    {error ? <div role="alert" className={s.fault}>
      <CameraOff size={28} aria-hidden />
      <p>{t(error)}</p>
      <button type="button" onClick={() => retry(n => n + 1)}>{t("retry")}</button>
    </div> : <div className={s.target}>
      <div className={s.frame} aria-hidden ref={guide} data-paused={enabled === false} data-success={success}>
        <i /><i /><i /><i />{ready && <span data-testid="studio-scan-line" />}
      </div>
      {!embedded && (!hideHint || multiple && enabled) && <p className={s.hint} role={multiple?"status":undefined}>{multiple ? (ro ? "Prezintă un singur bilet" : "Show one ticket at a time") :
        ro ? "Încadrează codul QR" : "Center the QR code"}</p>}
    </div>}
    {torch !== undefined && !error && <button className={s.torch} type="button" aria-label={t("torch")}
      aria-pressed={torch} onClick={toggleTorch}>{torch ? <FlashlightOff size={20} /> : <Flashlight size={20} />}</button>}
  </div>;
}
