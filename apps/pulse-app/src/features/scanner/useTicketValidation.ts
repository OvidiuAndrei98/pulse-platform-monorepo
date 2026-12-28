"use client";
import { useEffect, useMemo, useRef, useState } from "react";

import type { Attempt, EntryResult } from "./useEntryAdmission";
import { subscribeEntryTotals } from "@packages/app-core/tickets/entryStream";
import { apiRoot } from "@/core/apiRoot";
import {
  completeOnlineValidation, confirmedOfflineCount, getOfflineDeviceId,
  hasPendingOnlineValidation, reserveOnlineValidation,
} from "@/features/tickets/offlineValidationStore";
import { ApiClient, ApiError } from "@packages/api-client/client";
import { sortValidationEvents } from "@packages/api-client/validation-event-selection";
import { useDataProvider } from "@/core/DataProviderContext";

import { syncPendingScans } from "@/features/tickets/syncOfflineScans";
import { ValidationEvent } from "@/core/DataProvider";
import { useOrganizerCompany } from "./useOrganizerCompany";

import { useTranslation } from "react-i18next";
import { clearExpiredOfflineData, clearOfflineEventData, getOfflineConflictScans, getOfflineValidationEvents, getOfflineValidationState, recordOfflineTicketScan, saveOfflineSnapshot, type OfflineTicketScan } from "@/features/tickets/offlineValidationStore";

import { OfflineSnapshotResponse, apiHealthUrl, OfflineSyncResponse, isValidationEventActive } from "./useTicketValidation.contracts";

export function useTicketValidation({ selectedEventId, setSelectedEventId, studio = false }: {
  studio?: boolean;
  selectedEventId: string;
  setSelectedEventId: React.Dispatch<React.SetStateAction<string>>;
}) {

  const { user, getToken } = useDataProvider();
  const { t, i18n } = useTranslation();
  const isOrganizer =
    user?.properties.role === "organizer" || user?.properties.role === "admin";
  const company = useOrganizerCompany();
  const { profile, profileLoading, profileReadError, companyReady } = company;
  const [events, setEvents] = useState<ValidationEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isOnline, setIsOnline] = useState(
    () => typeof navigator === "undefined" || navigator.onLine,
  );
  const [offlineSnapshot, setOfflineSnapshot] =
    useState<OfflineSnapshotResponse & { invitationCount?: number }>();
  const [offlinePendingCount, setOfflinePendingCount] = useState(0);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [offlineConfirmed, setOfflineConfirmed] = useState(0);
  const [offlineConflicts, setOfflineConflicts] = useState<OfflineTicketScan[]>(
    [],
  );
  const [preparingOffline, setPreparingOffline] = useState(false);
  const [preparation, advance] = useState<"authorize" | "download" | "save" | "verify" | "assets">("authorize");
  const preparing = useRef(false);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [totals, setTotals] = useState<{ eventId: string; userId: string; totalScanned: number; totalTickets: number }>();
  const totalsRequest = useRef(0);
  const totalsRevision = useRef(0);
  const totalsInFlight = useRef<{ event: string; again: boolean } | null>(null);
  const offlineBlocked = useRef(false);
  const selectedEventIdRef = useRef(selectedEventId);

  const selectedEvent = useMemo(
    () => events.find((event) => event.id === selectedEventId),
    [events, selectedEventId],
  );
  const admissionsClosed = !!selectedEvent && Date.parse(selectedEvent.accessEndsAt ?? selectedEvent.endTime) <= Date.now();
  const expired = () => {
    setEvents([]);
    setTotals(undefined);
    setDenied(true);
    setSelectedEventId("");
  };
  const refreshTotals = async (eventId = selectedEventId, afterWrite = false) => {
    if (!eventId || !user || eventId !== selectedEventIdRef.current || !navigator.onLine || document.hidden || !document.hasFocus()) return;
    const current = totalsInFlight.current;
    if (current?.event === eventId) {
      // A scan committed during a read needs one fresh snapshot after it.
      current.again ||= afterWrite;
      return;
    }
    const revision = ++totalsRequest.current;
    const request = { event: eventId, again: false };
    totalsInFlight.current = request;
    try {
      const { totalScanned, totalTickets } = await ApiClient.instance.post("/dashboard/ticket-validation/events/{id}/tickets/search", {
        params: { path: { id: eventId }, query: { totalsOnly: true } }, body: { limit: 1 },
      });
      if (revision === totalsRequest.current && eventId === selectedEventIdRef.current) {
        totalsRevision.current++;
        setTotals({ eventId, userId: user.properties.id, totalScanned, totalTickets });
      }
    } catch (reason) {
      if (revision === totalsRequest.current) {
        setTotals(undefined);
        if (studio && reason instanceof ApiError && [401, 403].includes(reason.status)) {
          expired();
          request.again = false;
        }
      }
    } finally {
      if (totalsInFlight.current === request) {
        totalsInFlight.current = null;
        if (request.again && eventId === selectedEventIdRef.current) void refreshTotals(eventId);
      }
    }
  };

  const refreshConnectionStatus = async () => {
    if (!navigator.onLine) {
      setIsOnline(false);
      return false;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3_000);
    try {
      const response = await fetch(apiHealthUrl, {
        cache: "no-store",
        signal: controller.signal,
      });
      setIsOnline(response.ok);
      return response.ok;
    } catch {
      setIsOnline(false);
      return false;
    } finally {
      window.clearTimeout(timeout);
    }
  };

  const refreshOfflineState = async (eventId = selectedEventId) => {
    if (!user || !eventId) {
      setOfflineSnapshot(undefined);
      setOfflinePendingCount(0);
      setUnconfirmed(false);
      setOfflineConfirmed(0);
      setOfflineConflicts([]);
      return;
    }
    const [state, conflicts, confirmed, pending] = await Promise.all([
      getOfflineValidationState(user.properties.id, eventId),
      getOfflineConflictScans(user.properties.id, eventId),
      studio ? confirmedOfflineCount(user.properties.id, eventId) : 0,
      hasPendingOnlineValidation(user.properties.id,eventId),
    ]);
    if (selectedEventIdRef.current !== eventId) return;
    setOfflineSnapshot(state.snapshot);
    setOfflinePendingCount(state.pendingCount);
    setUnconfirmed(pending);
    setOfflineConfirmed(confirmed);
    setOfflineConflicts(conflicts);
  };

  useEffect(() => {
    selectedEventIdRef.current = selectedEventId;
  }, [selectedEventId]);

  const syncOfflineScans = async (eventId = selectedEventId) => {
    if (!user || !eventId) return;
    setSyncingOffline(true);
    try {
      const state = await getOfflineValidationState(user.properties.id, eventId);
      if (!state.snapshot || state.pendingCount === 0) return;
      const results = await syncPendingScans(user.properties.id, eventId, async (body) => (await ApiClient.instance.post(
        "/dashboard/ticket-validation/events/{id}/offline-sync",
        {
          params: { path: { id: eventId } },
          body,
        },
      )) as OfflineSyncResponse);
      if (selectedEventIdRef.current !== eventId) return;
      await refreshOfflineState(eventId);
      await refreshTotals(eventId, true);
      const conflicts = results.filter(
        (item) => item.status !== "accepted",
      ).length;
      setNotice(
        conflicts
          ? t("validation.offlineSyncConflicts", { count: conflicts })
          : t("validation.offlineSyncComplete"),
      );
    } catch {
      setError(t("validation.offlineSyncFailed"));
    } finally {
      setSyncingOffline(false);
    }
  };

  const reconnect = async () => {
    if (checkingConnection) return;
    setCheckingConnection(true);
    try {
      if (await refreshConnectionStatus()) await syncOfflineScans();
    } finally {
      setCheckingConnection(false);
    }
  };

  const prepareOffline = async (partition?: { gate: number; gates: number }) => {
    if (!user || !selectedEvent || !selectedEventId || !isOnline || preparing.current || syncingOffline || admissionsClosed) return;
    if (partition && (process.env.NEXT_PUBLIC_EXCLUSIVE_ENTRY !== "1" || !selectedEvent.canManage ||
        !Number.isInteger(partition.gates) || !Number.isInteger(partition.gate) || partition.gate < 1 ||
        partition.gates < 2 || partition.gates > 16 || partition.gate > partition.gates)) return;
    if (offlineSnapshot?.gate && Date.parse(offlineSnapshot.expiresAt) > Date.now() &&
        (partition?.gate !== offlineSnapshot.gate || partition?.gates !== offlineSnapshot.gates)) return;
    preparing.current = true;
    setPreparingOffline(true);
    advance("authorize");
    setError("");
    setNotice("");
    try {
      const deviceId = await getOfflineDeviceId();
      const state = await getOfflineValidationState(user.properties.id, selectedEventId);
      if (state.pendingCount) {
        await syncOfflineScans();
        if ((await getOfflineValidationState(user.properties.id, selectedEventId)).pendingCount) return;
      }
      if (document.hidden || selectedEventIdRef.current !== selectedEventId) return;
      advance("download");
      const snapshot = (await ApiClient.instance.post(
        "/dashboard/ticket-validation/events/{id}/offline-snapshot",
        { params: { path: { id: selectedEventId }, query: { version: 3, deviceId, ...partition } } },
      )) as OfflineSnapshotResponse;
      advance("save");
      if (snapshot.eventId !== selectedEventId || !snapshot.snapshotId || snapshot.ticketCount !== snapshot.tickets.length ||
        snapshot.formatVersion != null && snapshot.formatVersion !== 3 ||
        snapshot.formatVersion === 3 && (snapshot.deviceId !== deviceId || snapshot.tickets.some(item =>
          !item.windows?.length || item.windows.some(window => !(Date.parse(window.startsAt) < Date.parse(window.endsAt))))) ||
        partition && (snapshot.formatVersion !== 3 || snapshot.gate !== partition.gate || snapshot.gates !== partition.gates) ||
        !Number.isFinite(Date.parse(snapshot.generatedAt)) || !(Date.parse(snapshot.expiresAt) > Date.now()) ||
        snapshot.tickets.some(item => !item.ticketId || !/^[a-f0-9]{64}$/i.test(item.validationHash)) ||
        new Set(snapshot.tickets.map(item => item.validationHash)).size !== snapshot.ticketCount ||
        selectedEventIdRef.current !== selectedEventId) throw new Error("INVALID_OFFLINE_SNAPSHOT");
      await saveOfflineSnapshot(user.properties.id, snapshot, selectedEvent);
      advance("verify");
      const saved = await getOfflineValidationState(user.properties.id, selectedEventId);
      if (saved.snapshot?.snapshotId !== snapshot.snapshotId || saved.snapshot.ticketCount !== snapshot.ticketCount) throw new Error("OFFLINE_VERIFY");
      offlineBlocked.current = false;
      await refreshOfflineState();
      advance("assets");
      // The worker is disabled in development and may be unavailable in a
      // browser. Waiting for `ready` would leave a saved package loading forever.
      const registration = "serviceWorker" in navigator
        ? await navigator.serviceWorker.getRegistration()
        : undefined;
      if (registration?.active) {
        const assets = performance
          .getEntriesByType("resource")
          .map((entry) => entry.name)
          .filter((url) => url.startsWith(window.location.origin + "/_next/"));
        const cache = await caches.open("glow-offline-scanner-v3");
        const route = studio ? "/studio/scan" : "/dashboard/ticket-validation";
        const pageResponse = await fetch(route, {
          cache: "reload",
        });
        if (pageResponse.ok)
          await cache.put(route, pageResponse.clone());
        await Promise.allSettled(
          assets.map(async (url) => {
            const response = await fetch(url, { cache: "reload" });
            if (response.ok) await cache.put(url, response);
          }),
        );
        registration.active?.postMessage({
          type: "PREPARE_OFFLINE_SCANNER",
          assets,
        });
      }
      setNotice(
        t("validation.offlinePrepared", { count: snapshot.ticketCount }),
      );
    } catch (reason) {
      const cause = reason instanceof ApiError ? reason.data as { code?: string; error?: string } : undefined;
      const incompatible = [cause?.code, cause?.error].includes("SESSION_REQUIRES_ONLINE_VALIDATION");
      setError(incompatible ? (i18n.language.startsWith("ro") ?
        "Biletele cu sesiuni necesită validare online." : "Session tickets require online validation.") :
        t("validation.offlinePrepareFailed"));
    } finally {
      preparing.current = false;
      setPreparingOffline(false);
    }
  };

  const removeOfflineData = async () => {
    if (!user || !selectedEventId) return;
    try {
      const removed = await clearOfflineEventData(user.properties.id, selectedEventId);
      await refreshOfflineState();
      if (removed) setNotice(t("validation.offlineRemoved"));
    } catch {
      setError(t("feedback.actionFailed"));
    }
  };

  useEffect(() => {
    if (!user) return;
    const currentUser = user;
    let cancelled = false;

    async function load() {
      setEventsLoading(true);
      setDenied(false);
      setError("");
      try {
        const response = await currentUser.getValidationEvents();
        if (cancelled) return;
        // A successful role check supersedes previously cached offline permissions.
        const offlineEvents = await getOfflineValidationEvents(currentUser.properties.id).catch(() => []);
        if (cancelled) return;
        const activeEvents = sortValidationEvents([...new Map([
          ...offlineEvents.filter(event => Date.parse(event.endTime) <= Date.now()).map(event => ({ ...event, canManage: false })),
          ...response.filter(isValidationEventActive),
        ].map(event => [event.id, event])).values()]);
        setEvents(activeEvents);
        setSelectedEventId((current) =>
          activeEvents.some((event) => event.id === current)
            ? current
            : "",
        );
      } catch (loadError) {
        if (cancelled) return;
        if (loadError instanceof ApiError && (loadError.status === 401 || loadError.status === 403)) {
          expired();
          return;
        }
        const offlineEvents = await getOfflineValidationEvents(
          currentUser.properties.id,
        ).catch(() => []);
        if (cancelled) return;
        const activeOfflineEvents = sortValidationEvents(offlineEvents.map(event => ({ ...event, canManage: false })));
        if (activeOfflineEvents.length) {
          setIsOnline(false);
          setEvents(activeOfflineEvents);
          setSelectedEventId((current) =>
            activeOfflineEvents.some((event) => event.id === current)
              ? current
              : "",
          );
        } else {
          if (studio) {
            setEvents([]);
            setSelectedEventId("");
          }
          setError(t("validation.eventsLoadFailed"));
        }
      } finally {
        if (!cancelled) setEventsLoading(false);
      }
    }

    // Let an immediately superseded mount release its effects before dispatch.
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => {
      cancelled = true;
    };
  }, [user, reload, studio]);

  useEffect(() => {
    void clearExpiredOfflineData().catch(() => setError(t("feedback.actionFailed")));
    void refreshOfflineState().catch(() => setError(t("feedback.actionFailed")));
  }, [selectedEventId, user?.properties.id]);

  useEffect(() => {
    if (!selectedEvent?.id || !user || !isOnline) return;
    const eventId = selectedEvent.id;
    const userId = user.properties.id;
    let stop: (() => void) | undefined;
    const pause = () => {
      stop?.();
      stop = undefined;
      totalsRequest.current++;
      totalsInFlight.current = null;
    };
    const resume = () => {
      if (document.hidden || !navigator.onLine || !document.hasFocus()) return pause();
      stop ??= subscribeEntryTotals({
        key: [userId, user.properties.role, eventId].join(":"),
        connect: signal => {
          const token = getToken();
          if (!token) throw new Error("SESSION_MISSING");
          return fetch(apiRoot + "/dashboard/ticket-validation/events/" + encodeURIComponent(eventId) + "/tickets/stream", {
            signal, cache: "no-store", headers: { Authorization: "Bearer " + token, Accept: "text/event-stream" },
          });
        },
        onTotals: counts => {
          totalsRequest.current++;
          totalsRevision.current++;
          setTotals({ ...counts, userId, eventId });
        },
        fallback: () => void refreshTotals(eventId),
      });
    };
    resume();
    window.addEventListener("blur", pause);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      pause();
      window.removeEventListener("blur", pause);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [selectedEvent?.id, user?.properties.id, isOnline, getToken]);

  useEffect(() => {
    let active = true;
    const goOnline = () => {
      if (!active) return;
      void refreshConnectionStatus().then((connected) => {
        if (active && connected) void syncOfflineScans();
      });
    };
    queueMicrotask(goOnline);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      active = false;
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [selectedEventId, user?.properties.id]);



  const validateOfflineTicket = async (value: string): Promise<EntryResult> => {
    if (!user || !selectedEventId || offlineBlocked.current) return { status: "offline_unprepared" };
    const local = await recordOfflineTicketScan(user.properties.id, selectedEventId, value);
    void refreshOfflineState().catch(() => setError(t("feedback.actionFailed")));
    switch (local.status) {
      case "accepted": return { status: "offline_valid", ticketType: local.scan.ticketType };
      case "duplicate": return { status: "offline_duplicate", ticketType: local.scan.ticketType, validatedAt: local.scan.scannedAt };
      case "other_gate": return { status: "other_gate", gateLabel: (i18n.language.startsWith("ro") ? "Poarta " : "Gate ") + local.gate };
      case "unknown": return { status: "offline_unknown" };
      case "recheck": return { status: "recheck" };
      case "expired": return { status: "offline_expired" };
      default: return { status: "offline_unprepared" };
    }
  };

  const request = async ({ code, value, attemptId: requested }: Attempt, signal: AbortSignal): Promise<EntryResult> => {
    if (!user || !selectedEventId) return {status:"unavailable"};
    const owner=user.properties.id;
    let attemptId=requested;
    let retry=false;
    try {
      const reserved=await reserveOnlineValidation(owner,selectedEventId,code?"code:"+code:"qr:"+value.toLowerCase(),requested);
      if (!reserved) {
        setUnconfirmed(true);
        return {status:"recheck"};
      }
      attemptId=reserved.attemptId;
      retry=reserved.retry;
    } catch {
      // Private browsing may disable storage entirely. Keep online-only scanning
      // usable, but never mix a prepared snapshot with an unjournalled request.
      if (offlineSnapshot || unconfirmed) return {status:"unavailable"};
      offlineBlocked.current=true;
    }
    const complete=async (ticketId?:string)=>{
      try {
        await completeOnlineValidation(owner,selectedEventId,attemptId,ticketId);
        if (selectedEventIdRef.current===selectedEventId) setUnconfirmed(false);
      } catch {
        offlineBlocked.current=true;
        if (offlineSnapshot) setError(t("feedback.actionFailed"));
      }
    };
    const before = totalsRevision.current;
    const params = { path: { id: selectedEventId } };
    const send = () => code
      ? ApiClient.instance.post("/dashboard/ticket-validation/events/{id}/tickets/validate-code", { signal, params, body: { code, attemptId } })
      : ApiClient.instance.post("/dashboard/ticket-validation/events/{id}/tickets/validate", {
        signal, params, body: { validationHash: value, attemptId },
      });
    const response=await send().catch(async error=>{
      if (error instanceof ApiError && ([400,404,422].includes(error.status) ||
          !retry && [401,403,409,429].includes(error.status))) await complete();
      throw error;
    });
    const accepted=response.status==="valid";
    if (response.status) await complete(accepted || response.status==="already_validated" ? response.ticketId : undefined);
    if (signal.aborted || selectedEventIdRef.current !== selectedEventId) return response;
    if (accepted && !response.replayed && before === totalsRevision.current) {
      totalsRequest.current++;
      setTotals(previous => previous?.eventId === selectedEventId
        ? { ...previous, totalScanned: Math.min(previous.totalTickets, previous.totalScanned + 1) } : previous);
    }
    return retry ? {...response,replayed:true} : response;
  };

  return {
    admissionsClosed, company, checkingConnection, reconnect, companyReady,
    error, denied, events, eventsLoading, setEventsLoading, i18n, isOnline, isOrganizer, unconfirmed,
    notice, offlineConflicts, offlineConfirmed, offlinePendingCount, offlineSnapshot,
    prepareOffline, preparingOffline, preparation, profile, profileLoading, profileReadError, removeOfflineData,
    totals: totals && totals.eventId === selectedEventId && totals.userId === user?.properties.id ? totals : undefined,
    selectedEvent, selectedEventId, setError, setReload, setSelectedEventId,
    syncOfflineScans, syncingOffline, t, request, expired, validateOfflineTicket,
  };
}
export type TicketValidationWorkspaceModel = ReturnType<typeof useTicketValidation>;
