import { useEffect } from "react";
import { useIsFocused } from "@react-navigation/native";
import { onlineManager } from "@tanstack/react-query";
import { AppState } from "react-native";
import { STUDIO_PRESENCE_PATH, watchStudioStation, type StudioStation } from "@packages/app-core/studio/operations";
import { accountApi, useAuth } from "../auth/AuthProvider";

export function useStudioPresence(eventId: string | null | undefined, station: StudioStation, enabled: boolean) {
  const { controller, user } = useAuth("account");
  const focused = useIsFocused();
  useEffect(() => {
    if (!enabled || !eventId || !user?.id || !focused) return;
    let stop: (() => void) | undefined;
    function update() {
      if (AppState.currentState !== "active" || !onlineManager.isOnline()) {
        stop?.();
        stop = undefined;
      } else if (eventId) {
        stop ??= watchStudioStation(signal => accountApi(STUDIO_PRESENCE_PATH.replace("{id}", encodeURIComponent(eventId)), {
          token: controller.getToken(), method: "POST", body: { station }, signal,
        }));
      }
    }
    update();
    const state = AppState.addEventListener("change", update);
    const unsubscribe = onlineManager.subscribe(update);
    return () => { state.remove(); unsubscribe(); stop?.(); };
  }, [eventId, station, enabled, focused, controller, user?.id]);
}

