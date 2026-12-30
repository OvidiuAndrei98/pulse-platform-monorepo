"use client";

import { useEffect, useState } from "react";
import { ApiClient } from "@packages/api-client/client";
import { activeMemberships, ownedVenues, type Account } from "@packages/app-core/venues/domain";

export function useStudioClubs(id: string, enabled: boolean, creating = false) {
  const [result, setResult] = useState<{ id: string; account?: Account; preferred?: string | null }>();
  useEffect(() => {
    if (!enabled) return;
    let request: AbortController | undefined;
    const load = async () => {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      try {
        const account = await ApiClient.instance.get("/users/me/venues", {
          params: { query: { summary: true } },
          cache: "no-store",
          signal,
        });
        if (signal.aborted) return;
        if (account.userId !== id) throw new Error("WRONG_STUDIO_ACCOUNT");
        const key = "club-picker:" + id;
        const preferred = creating ? sessionStorage.getItem(key) : null;
        if (preferred) sessionStorage.removeItem(key);
        setResult({ id, account, preferred });
      } catch {
        if (!signal.aborted) setResult({ id });
      }
    };
    void load();
    if (!creating) window.addEventListener("focus", load);
    return () => {
      request?.abort();
      window.removeEventListener("focus", load);
    };
  }, [id, enabled, creating]);
  const data = enabled && result?.id === id ? result : undefined;
  return {
    account: data?.account,
    loading: enabled && !data,
    memberships: activeMemberships(data?.account, id),
    venues: ownedVenues(data?.account, id),
    preferred: data?.preferred,
  };
}
