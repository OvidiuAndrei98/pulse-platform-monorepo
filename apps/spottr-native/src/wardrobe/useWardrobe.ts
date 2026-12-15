import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { operatorAccount } from '@packages/app-core/wardrobe/flow';
import { wardrobeInterval } from "@packages/app-core/dashboard/polling";
import {
  WardrobeStore,
  type Request,
} from "@packages/app-core/wardrobe/model";
export function useWardrobe(staff = false, interval = 5000, visible = true) {
  const auth = useAuth('account'),
    focused = useIsFocused() && visible;
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (value) =>
      setForeground(value === "active"),
    );
    return () => sub.remove();
  }, []);
  const id = auth.user?.id,
    token = auth.controller.getToken();
  const store = useMemo(
    () =>
      new WardrobeStore(((path, options) =>
        accountApi(path, { ...options, token })) as Request, { personal: !staff && !operatorAccount(auth.user?.role), autoSelectFirst:false }),
    [id, token, auth.user?.role, staff],
  );
  const state = useSyncExternalStore(
    store.subscribe,
    store.snapshot,
    store.snapshot,
  );
  useEffect(() => {
    store.start();
    return store.dispose;
  }, [store]);
  useEffect(() => {
    if (!id || !focused || !foreground) return;
    void store.refresh(staff);
  }, [id, focused, foreground, staff, store]);
  const delay = wardrobeInterval(staff, state.eventId, interval);
  useEffect(() => {
    if (!id || !focused || !foreground) return;
    const timer = setInterval(() => {
      if (Platform.OS === "web" && (document.hidden || !navigator.onLine)) return;
      void store.refresh(staff, { background: true });
    }, delay);
    return () => clearInterval(timer);
  }, [id, focused, foreground, staff, store, delay]);
  useEffect(() => {
    if (Platform.OS !== 'web' || !id || !focused || !foreground) return;
    const refresh = () => {
      if (!document.hidden && navigator.onLine) void store.refresh(staff);
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [id, focused, foreground, staff, store]);
  return { store, state, user: auth.user, active: focused && foreground };
}
