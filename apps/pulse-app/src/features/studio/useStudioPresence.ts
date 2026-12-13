"use client";

import { useEffect } from "react";
import { ApiClient } from "@packages/api-client/client";
import { STUDIO_PRESENCE_PATH, watchStudioStation, type StudioStation } from "@packages/app-core/studio/operations";

export function useStudioPresence(id: string | null | undefined, station: StudioStation, enabled: boolean) {
  useEffect(() => {
    if (!enabled || !id) return;
    let stop: (() => void) | undefined;
    function update() {
      if (document.hidden || !navigator.onLine) {
        stop?.();
        stop = undefined;
      } else if (id) {
        stop ??= watchStudioStation(signal => ApiClient.instance.post(STUDIO_PRESENCE_PATH, {
          params: { path: { id } }, body: { station }, signal,
        }));
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      stop?.();
    };
  }, [id, station, enabled]);
}

