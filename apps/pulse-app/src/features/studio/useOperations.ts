"use client";

import { useEffect } from "react";
import { ApiClient } from "@packages/api-client/client";
import type { Event } from "@/core/DataProvider";
import { STUDIO_OPERATIONS_PATH, type StudioOperations } from "@packages/app-core/studio/operations";
import { operationsQuery, operationsSnapshot, type OperationsView } from "@packages/app-core/studio/scanReport";
import type { SummaryPhase } from "@packages/app-core/studio/liveSummary";
import { getOfflineValidationState } from "@/features/tickets/offlineValidationStore";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { useStudio } from "./StudioWorkspace";

export async function readOperations(id: string, report?: OperationsView) {
  const data: StudioOperations = await ApiClient.instance.get(STUDIO_OPERATIONS_PATH, {
    params: { path: { id }, query: operationsQuery(report) }, cache: "no-store",
  });
  if (data.eventId !== id) throw new Error("STUDIO_EVENT_MISMATCH");
  return operationsSnapshot(data, report);
}

export function useOperations(edition?: Event, report?: OperationsView, phase?: SummaryPhase) {
  const { featured: selected, mode: selectedMode, user, now } = useStudio();
  const featured = edition ?? selected;
  const mode = phase ?? (!edition ? selectedMode : edition.status === "draft" ? "draft" :
    Date.parse(edition.startTime) <= now && Date.parse(edition.endTime) > now ? "live" : "upcoming");
  const id = featured?.id;
  const owner = user.properties.id;
  const internal = !featured?.externalTicketUrl?.trim();
  const key = owner + ":" + user.properties.role + ":" + id;
  const live = mode === "live";
  const completed = mode === "completed";
  const operations = useCachedClientQuery(
    id && (live || completed || mode === "upcoming") ? "studio:operations:" + key + (completed ? ":completed" : "") + (report ? ":" + JSON.stringify(report) : "") : null,
    () => readOperations(id!, report), undefined,
  );
  const data = operations.error || operations.refreshError ? undefined : operations.data;
  const offline = useCachedClientQuery(
    id && internal && (mode === "upcoming" || completed || phase === "live") ? "studio:prepared:" + key : null,
    async () => {
      const { snapshot, pendingCount } = await getOfflineValidationState(owner, id!);
      return { expires: snapshot ? Date.parse(snapshot.expiresAt) : 0, pendingCount };
    }, undefined,
  );
  const { retryResult } = operations;
  const refreshOffline = offline.retry;
  // A finished edition has no live window. Reconcile late scans when returning to it.
  useEffect(() => {
    if (!id || !completed) return;
    const reconcile = () => {
      if (document.hidden) return;
      void refreshOffline();
      void retryResult();
    };
    document.addEventListener("visibilitychange", reconcile);
    window.addEventListener("online", reconcile);
    return () => {
      document.removeEventListener("visibilitychange", reconcile);
      window.removeEventListener("online", reconcile);
    };
  }, [completed, id, refreshOffline, retryResult]);
  useEffect(() => {
    if (id && (live || mode === "upcoming")) return startVisiblePolling(retryResult, live ? 15_000 : 60_000);
  }, [retryResult, id, mode, live]);
  return {
    data, internal, latest: data?.scans.latest,
    prepared: offline.data ? offline.data.expires > now : undefined,
    pending: offline.data?.pendingCount,
    failed: !!(operations.error || operations.refreshError || offline.error || offline.refreshError),
    refreshing: operations.refreshing || offline.refreshing,
    retry: () => { void operations.retry(); void offline.retry(); },
  };
}

export type Operations = ReturnType<typeof useOperations>;
