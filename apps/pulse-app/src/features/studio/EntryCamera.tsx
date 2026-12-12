"use client";

import { useEffect, useRef, useState } from "react";
import { Flashlight, FlashlightOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { startWebQrCamera } from "@/components/tickets/webQrCamera";
import s from "./entry.module.css";

type Torch = { torch?: boolean };

export function EntryCamera({ onRead }: { onRead: (value: string) => void }) {
  const { t } = useTranslation("studio");
  const video = useRef<HTMLVideoElement>(null);
  const read = useRef(onRead);
  read.current = onRead;
  const [attempt, retry] = useState(0);
  const [error, setError] = useState<string>();
  const [torch, setTorch] = useState<boolean>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError(undefined);
    setReady(false);
    setTorch(undefined);
    const target = video.current!;
    void startWebQrCamera(target, signal, value => {
      if (signal.aborted || document.hidden) return;
      controller.abort();
      read.current(value);
    }).then(() => {
      if (signal.aborted) return;
      const track = (target.srcObject as MediaStream | null)?.getVideoTracks()[0];
      if ((track?.getCapabilities?.() as Torch | undefined)?.torch) setTorch(false);
      track?.addEventListener("ended", () => { controller.abort(); setError("cameraAbsent"); }, { signal });
      setReady(true);
    }).catch(cause => {
      if (signal.aborted) return;
      controller.abort();
      setError(cause?.name === "NotAllowedError" ? "cameraDenied" : "cameraAbsent");
    });
    const pause = () => controller.abort();
    window.addEventListener("pagehide", pause, { signal });
    return pause;
  }, [attempt]);

  async function toggleTorch() {
    const track = (video.current?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet & Torch] });
      setTorch(!torch);
    } catch { setTorch(undefined); }
  }
  return <div className={s.camera} data-testid="studio-camera">
    <video muted playsInline ref={video} aria-hidden />
    {error ? <div role="alert" className={s.fault}>
      <p>{t(error)}</p>
      <button type="button" onClick={() => retry(n => n + 1)}>{t("retry")}</button>
    </div> : <div className={s.frame} aria-hidden>
      <i /><i /><i /><i />{ready && <span data-testid="studio-scan-line" />}
    </div>}
    {torch !== undefined && !error && <button className={s.torch} type="button" aria-label={t("torch")}
      aria-pressed={torch} onClick={toggleTorch}>{torch ? <FlashlightOff size={20} /> : <Flashlight size={20} />}</button>}
  </div>;
}
