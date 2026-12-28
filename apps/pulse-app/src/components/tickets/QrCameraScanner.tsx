"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, ScanLine, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { isNativePlatform } from "@/lib/native/platform";
import { NativeCameraWindow } from "./NativeCameraWindow";
import { startNativeQrCamera } from "./nativeQrCamera";
import { startWebQrCamera } from "./webQrCamera";
import styles from "./qrCameraScanner.module.css";

// Embedded one-shot profile and wardrobe readers. Admission decisions and
// continuous scanning belong exclusively to Studio's entry controller.
export function QrCameraScanner({ enabled = true, hint, onScan, onStart }: {
  embedded: true;
  enabled?: boolean;
  hint?: string;
  onScan(value: string): void | Promise<void>;
  onStart?(): void;
}) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const current = useRef<AbortController | null>(null);
  const read = useRef(onScan);
  read.current = onScan;
  const [phase, setPhase] = useState<"idle" | "starting" | "running">("idle");
  const [error, fail] = useState("");
  const native = isNativePlatform();
  function stop() {
    current.current?.abort();
    current.current = null;
    setPhase("idle");
  }
  async function start() {
    if (!enabled || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    setPhase("starting");
    onStart?.();
    fail("");
    const capture = (value: string) => {
      if (signal.aborted) return;
      stop();
      void Promise.resolve().then(() => read.current(value)).catch(() => fail(t("qr.cameraFailed")));
    };
    try {
      if (native) await startNativeQrCamera(signal, capture, () => undefined);
      else await startWebQrCamera(video.current!, signal, capture);
      if (!signal.aborted) setPhase("running");
    } catch (reason) {
      if (signal.aborted) return;
      stop();
      const unsupported = native && reason instanceof Error && /BARCODE_SCANNING_UNSUPPORTED|not implemented|not supported|unavailable|plugin/i.test(reason.message);
      fail(t(unsupported ? "qr.nativeScannerUnavailable" : "qr.cameraFailed"));
    }
  }
  useEffect(() => {
    if (!enabled) stop();
    const update = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", update);
    return () => {
      current.current?.abort();
      document.removeEventListener("visibilitychange", update);
    };
  }, [enabled]);
  const running = phase === "running", starting = phase === "starting";
  return <div className={styles.embedded}>
    {native && running && <NativeCameraWindow viewport={preview} />}
    <div ref={preview} className={styles.viewport + (native && running ? " " + styles.native : "")}>
      {!native && <video ref={video} muted playsInline className={styles.video} />}
      {starting || running ? <div aria-hidden="true" className={styles.guide}><div className={styles.frame} /></div> : (
        <div className={styles.idle}><ScanLine aria-hidden="true" /><p className={styles.hint}>{hint ?? t("qr.cameraHint")}</p></div>
      )}
    </div>
    <button type="button" onClick={running ? stop : start} disabled={!enabled || starting} className={styles.action}>
      {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : running ? <X className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
      {starting ? t("qr.startingCamera") : running ? t("qr.stopCamera") : t("qr.scanQr")}
    </button>
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </div>;
}
