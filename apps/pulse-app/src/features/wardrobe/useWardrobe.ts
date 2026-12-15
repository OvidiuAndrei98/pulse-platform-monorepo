"use client";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useDataProvider } from "@/core/DataProviderContext";
import { apiRoot } from "@/core/apiRoot";
import { apiFetch } from "@/lib/native/apiFetch";
import { WardrobeStore, type Request } from "@packages/app-core/wardrobe/model";
import { operatorAccount } from '@packages/app-core/wardrobe/flow';
import { wardrobeInterval } from "@packages/app-core/dashboard/polling";

export function useWardrobe(staff = false, interval = 5000, readingList = false) {
  const { user, getToken } = useDataProvider();
  const id = user?.properties.id;
  const {store, request} = useMemo(() => {
    const request: Request = async (path, options = {}) => {
      const token = getToken();
      if (!token) throw new Error("UNAUTHORIZED");
      const timeout = AbortSignal.timeout(15000);
      const response = await apiFetch(apiRoot.replace(/\/$/, "") + path, {
        method: options.method ?? "GET",
        body: options.body ? JSON.stringify(options.body) : undefined,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        signal: options.signal
          ? AbortSignal.any([options.signal, timeout])
          : timeout,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        // Keep HTTP auth status even for localized/non-JSON error responses.
        throw Object.assign(new Error(
          typeof result?.error === "string" ? result.error : "WARDROBE_UNAVAILABLE",
        ), { status: response.status });
      }
      return response.json();
    };
    return {request,store:new WardrobeStore(request,{personal:!staff && !operatorAccount(user?.properties.role),autoSelectFirst:false})};
  }, [id, getToken, user?.properties.role, staff]);
  const state = useSyncExternalStore(
    store.subscribe,
    store.snapshot,
    store.snapshot,
  );
  const listOwnsRefresh = readingList && !!state.overview && !state.selected && !state.handover;
  useEffect(() => {
    store.start();
    return store.dispose;
  }, [store]);
  useEffect(() => {
    if (!id || listOwnsRefresh) return;
    const refresh = () => {
      if (!document.hidden && navigator.onLine) void store.refresh(staff);
    };
    refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id, store, staff, listOwnsRefresh]);
  const delay = wardrobeInterval(staff, state.eventId, interval);
  useEffect(() => {
    if (!id || listOwnsRefresh) return;
    const timer = setInterval(() => {
      if (!document.hidden && navigator.onLine) void store.refresh(staff, { background: true });
    }, delay);
    return () => clearInterval(timer);
  }, [id, store, staff, delay, listOwnsRefresh]);
  // Session-specific instances cannot publish into the next account's state.
  return { store, state, user, request };
}
