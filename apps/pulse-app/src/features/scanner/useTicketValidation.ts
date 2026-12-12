"use client";
import { useEffect, useMemo, useRef, useState } from "react";

import { manualEntryCode } from "@packages/app-core/tickets/wallet";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { confirmedOfflineCount, rememberOnlineValidation } from "@/features/tickets/offlineValidationStore";
import { ApiClient, ApiError } from "@packages/api-client/client";
import { sortValidationEvents } from "@packages/api-client/validation-event-selection";
import { useDataProvider } from "@/core/DataProviderContext";

import { syncPendingScans } from "@/features/tickets/syncOfflineScans";
import { ValidationEvent } from "@/core/DataProvider";
import { useOrganizerCompany } from "./useOrganizerCompany";

import { useTranslation } from "react-i18next";
import { clearExpiredOfflineData, clearOfflineEventData, getOfflineConflictScans, getOfflineValidationEvents, getOfflineValidationState, recordOfflineTicketScan, saveOfflineSnapshot, type OfflineTicketScan } from "@/features/tickets/offlineValidationStore";

import { ScannerResult, ValidationStaff, ScannerAccess, CreatedScannerAccess, OfflineSnapshotResponse, apiHealthUrl, OfflineSyncResponse, isValidationEventActive, toDateTimeLocal } from "./useTicketValidation.contracts";

export function useTicketValidation({ selectedEventId, setSelectedEventId, studio = false }: {
  studio?: boolean;
  selectedEventId: string;
  setSelectedEventId: React.Dispatch<React.SetStateAction<string>>;
}) {

  const { user } = useDataProvider();
  const { t, i18n } = useTranslation();
  const isOrganizer =
    user?.properties.role === "organizer" || user?.properties.role === "admin";
  const company = useOrganizerCompany();
  const { profile, profileLoading, profileReadError, companyReady } = company;
  const [events, setEvents] = useState<ValidationEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const eventHeading = useRef<HTMLHeadingElement>(null);
  const [activeTab, setActiveTab] = useState<"scan" | "team" | "links">("scan");
  const [validationHash, setValidationHash] = useState("");
  const [validating, setValidating] = useState(false);
  const [result, setResult] = useState<ScannerResult>();
  const [staff, setStaff] = useState<ValidationStaff[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffEmail, setStaffEmail] = useState("");
  const [savingStaff, setSavingStaff] = useState(false);
  const [scannerAccesses, setScannerAccesses] = useState<ScannerAccess[]>([]);
  const [scannerAccessLoading, setScannerAccessLoading] = useState(false);
  const [scannerLabel, setScannerLabel] = useState("Gate 1 Scanner");
  const [scannerStartsAt, setScannerStartsAt] = useState("");
  const [scannerEndsAt, setScannerEndsAt] = useState("");
  const [creatingScannerAccess, setCreatingScannerAccess] = useState(false);
  const [latestScannerAccess, setLatestScannerAccess] =
    useState<CreatedScannerAccess>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isOnline, setIsOnline] = useState(
    () => typeof navigator === "undefined" || navigator.onLine,
  );
  const [offlineSnapshot, setOfflineSnapshot] =
    useState<OfflineSnapshotResponse>();
  const [offlinePendingCount, setOfflinePendingCount] = useState(0);
  const [offlineConfirmed, setOfflineConfirmed] = useState(0);
  const [offlineConflicts, setOfflineConflicts] = useState<OfflineTicketScan[]>(
    [],
  );
  const [preparingOffline, setPreparingOffline] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [totals, setTotals] = useState<{ eventId: string; userId: string; totalScanned: number; totalTickets: number }>();
  const totalsRequest = useRef(0);
  const totalsInFlight = useRef<{ event: string; again: boolean } | null>(null);
  const admissionBusy = useRef(false);
  const [scanHistoryOpen, setScanHistoryOpen] = useState(false);
  const selectedEventIdRef = useRef(selectedEventId);

  const selectedEvent = useMemo(
    () => events.find((event) => event.id === selectedEventId),
    [events, selectedEventId],
  );
  const validationTab = selectedEvent?.canManage ? activeTab : "scan";
  const admissionsClosed = !!selectedEvent && Date.parse(selectedEvent.endTime) <= Date.now();
  useEffect(() => {
    eventHeading.current?.focus({ preventScroll: true });
  }, [selectedEvent?.id, eventsLoading, profileLoading]);
  useEffect(() => {
    if (!selectedEvent?.canManage) setActiveTab("scan");
  }, [selectedEvent?.canManage]);

  const refreshTotals = async (eventId = selectedEventId, afterWrite = false) => {
    if (!eventId || !user || eventId !== selectedEventIdRef.current || !navigator.onLine || document.hidden) return;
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
        setTotals({ eventId, userId: user.properties.id, totalScanned, totalTickets });
      }
    } catch (reason) {
      if (revision === totalsRequest.current) {
        setTotals(undefined);
        if (studio && reason instanceof ApiError && [401, 403].includes(reason.status)) {
          setEvents([]);
          setSelectedEventId("");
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
      setOfflineConfirmed(0);
      setOfflineConflicts([]);
      return;
    }
    const [state, conflicts, confirmed] = await Promise.all([
      getOfflineValidationState(user.properties.id, eventId),
      getOfflineConflictScans(user.properties.id, eventId),
      studio ? confirmedOfflineCount(user.properties.id, eventId) : 0,
    ]);
    if (selectedEventIdRef.current !== eventId) return;
    setOfflineSnapshot(state.snapshot);
    setOfflinePendingCount(state.pendingCount);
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

  const prepareOffline = async () => {
    if (!user || !selectedEvent || !selectedEventId || !isOnline || preparingOffline || syncingOffline) return;
    setPreparingOffline(true);
    setError("");
    setNotice("");
    try {
      const snapshot = (await ApiClient.instance.post(
        "/dashboard/ticket-validation/events/{id}/offline-snapshot",
        { params: { path: { id: selectedEventId } } },
      )) as OfflineSnapshotResponse;
      if (snapshot.eventId !== selectedEventId || !snapshot.snapshotId || snapshot.ticketCount !== snapshot.tickets.length ||
        !Number.isFinite(Date.parse(snapshot.generatedAt)) || !(Date.parse(snapshot.expiresAt) > Date.now()) ||
        snapshot.tickets.some(item => !item.ticketId || !/^[a-f0-9]{64}$/i.test(item.validationHash)) ||
        new Set(snapshot.tickets.map(item => item.validationHash)).size !== snapshot.ticketCount ||
        selectedEventIdRef.current !== selectedEventId) throw new Error("INVALID_OFFLINE_SNAPSHOT");
      await saveOfflineSnapshot(user.properties.id, snapshot, selectedEvent);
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
      await refreshOfflineState();
      setNotice(
        t("validation.offlinePrepared", { count: snapshot.ticketCount }),
      );
    } catch {
      setError(t("validation.offlinePrepareFailed"));
    } finally {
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

  const loadStaff = async (eventId: string) => {
    setStaffLoading(true);
    try {
      const response = await ApiClient.instance.get(
        "/dashboard/ticket-validation/events/{id}/staff",
        { params: { path: { id: eventId } } },
      );
      if (selectedEventIdRef.current === eventId) setStaff(response);
    } catch {
      if (selectedEventIdRef.current === eventId)
        setError(t("validation.staffLoadFailed"));
    } finally {
      if (selectedEventIdRef.current === eventId) setStaffLoading(false);
    }
  };

  const loadScannerAccesses = async (eventId: string) => {
    setScannerAccessLoading(true);
    try {
      const response = await ApiClient.instance.get(
        "/dashboard/ticket-validation/events/{id}/quick-access",
        { params: { path: { id: eventId } } },
      );
      if (selectedEventIdRef.current === eventId) setScannerAccesses(response);
    } catch {
      if (selectedEventIdRef.current === eventId)
        setError(t("validation.linksLoadFailed"));
    } finally {
      if (selectedEventIdRef.current === eventId) setScannerAccessLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    const currentUser = user;
    let cancelled = false;

    async function load() {
      setEventsLoading(true);
      try {
        const response = await currentUser.getValidationEvents();
        if (cancelled) return;
        // A successful role check supersedes previously cached offline permissions.
        const offlineEvents = studio ? [] : await getOfflineValidationEvents(currentUser.properties.id).catch(() => []);
        if (cancelled) return;
        const activeEvents = sortValidationEvents([...new Map([
          ...offlineEvents.map(event => ({ ...event, canManage: false })),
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
          setEvents([]);
          setSelectedEventId("");
          setError(t("validation.eventsLoadFailed"));
          return;
        }
        const offlineEvents = await getOfflineValidationEvents(
          currentUser.properties.id,
        ).catch(() => []);
        if (cancelled) return;
        const activeOfflineEvents = sortValidationEvents(offlineEvents.map(event => ({ ...event, canManage: false })));
        if (activeOfflineEvents.length) {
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
    setStaff([]);
    setStaffEmail("");
    setScannerAccesses([]);
    setLatestScannerAccess(undefined);
    if (!selectedEvent?.canManage) return;
    setScannerStartsAt(toDateTimeLocal(selectedEvent.startTime));
    setScannerEndsAt(toDateTimeLocal(selectedEvent.endTime));
    void loadStaff(selectedEvent.id);
    void loadScannerAccesses(selectedEvent.id);
  }, [selectedEvent?.canManage, selectedEvent?.id]);

  useEffect(() => {
    void clearExpiredOfflineData().catch(() => setError(t("feedback.actionFailed")));
    void refreshOfflineState().catch(() => setError(t("feedback.actionFailed")));
  }, [selectedEventId, user?.properties.id]);

  useEffect(() => {
    if (!selectedEvent?.id || !isOnline) return;
    const refresh = () => { void refreshTotals(); };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      totalsRequest.current++;
      totalsInFlight.current = null;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [selectedEvent?.id, user?.properties.id, isOnline]);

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



  const validateOfflineTicket = async (hash: string) => {
    if (!user || !selectedEventId) return;
    const offlineResult = await recordOfflineTicketScan(
      user.properties.id,
      selectedEventId,
      hash,
    );
    switch (offlineResult.status) {
      case "accepted":
        setResult({
          status: "offline_valid",
          ticketType: offlineResult.scan.ticketType,
          eventTitle: selectedEvent?.title,
        });
        break;
      case "duplicate":
        setResult({
          status: "offline_duplicate",
          ticketType: offlineResult.scan.ticketType,
          eventTitle: selectedEvent?.title,
        });
        break;
      case "unknown":
        setResult({ status: "offline_unknown" });
        break;
      case "expired":
        setResult({ status: "offline_expired" });
        break;
      default:
        setResult({ status: "offline_unprepared" });
    }
    setValidationHash("");
    await refreshOfflineState();
  };

  const submitValidationHash = async (hash: string, manual = false) => {
    if (admissionBusy.current || !selectedEvent || Date.parse(selectedEvent.endTime) <= Date.now() || !hash.trim()) return;
    const labels = scannerLabels(i18n.language.startsWith("ro"));
    const code = manual && manualEntryCode(hash);
    admissionBusy.current = true;
    setValidating(true);
    setError("");
    setNotice("");
    setResult(undefined);
    try {
      if (!isOnline) {
        if (code) setError(labels.onlineOnly);
        else await validateOfflineTicket(hash);
        return;
      }
      if (!code && !/^[0-9a-f]{64}$/i.test(hash.trim())) {
        setResult({ status: "invalid" });
        return;
      }
      const params = { path: { id: selectedEventId } };
      const response = code
        ? await ApiClient.instance.post("/dashboard/ticket-validation/events/{id}/tickets/validate-code", { params, body: { code } })
        : await ApiClient.instance.post("/dashboard/ticket-validation/events/{id}/tickets/validate", {
          params, body: { validationHash: hash.trim() },
        });
      if (selectedEventIdRef.current !== selectedEventId) return;
      setResult(response);
      setValidationHash("");
      void refreshTotals(selectedEventId, true);
      if (user && offlineSnapshot && response.ticketId)
        await rememberOnlineValidation(user.properties.id, selectedEventId, response.ticketId);
    } catch (scanError) {
      // A failed response can follow a committed scan. Never admit offline
      // automatically after a POST that could already have consumed the QR.
      if (scanError instanceof ApiError && scanError.status === 429) setError(labels.tooMany);
      else if (scanError instanceof ApiError && [401, 403].includes(scanError.status)) {
        setError(t("scanner.sessionUnavailable"));
        setTotals(undefined);
        if (studio) {
          setEvents([]);
          setSelectedEventId("");
        }
        setReload(value => value + 1);
      } else if (scanError instanceof ApiError && [400, 404].includes(scanError.status)) {
        const wrongEvent = scanError.status === 404 && typeof scanError.data === "object" && scanError.data &&
          "code" in scanError.data && scanError.data.code === "TICKET_WRONG_EVENT";
        setResult({ status: wrongEvent ? "wrong_event" : "invalid" });
      } else setError(labels.uncertain);
    } finally {
      admissionBusy.current = false;
      setValidating(false);
    }
  };

  const validateTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    await submitValidationHash(validationHash, true);
  };

  const addStaff = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedEvent || !staffEmail.trim()) return;
    setSavingStaff(true);
    setError("");
    setNotice("");
    try {
      await ApiClient.instance.post(
        "/dashboard/ticket-validation/events/{id}/staff",
        {
          params: { path: { id: selectedEvent.id } },
          body: { email: staffEmail.trim() },
        },
      );
      setStaffEmail("");
      setNotice(t("validation.staffAdded"));
      await loadStaff(selectedEvent.id);
    } catch {
      setError(t("validation.staffAddFailed"));
    } finally {
      setSavingStaff(false);
    }
  };

  const removeStaff = async (member: ValidationStaff) => {
    if (!selectedEvent) return;
    setError("");
    setNotice("");
    try {
      await ApiClient.instance.delete(
        "/dashboard/ticket-validation/events/{id}/staff/{userId}",
        {
          params: { path: { id: selectedEvent.id, userId: member.id } },
        },
      );
      setStaff((current) => current.filter((item) => item.id !== member.id));
      setNotice(t("validation.staffRemoved"));
    } catch {
      setError(t("validation.staffRemoveFailed"));
    }
  };

  const createScannerAccess = async (event: React.FormEvent) => {
    event.preventDefault();
    if (
      !selectedEvent ||
      !scannerLabel.trim() ||
      !scannerStartsAt ||
      !scannerEndsAt
    )
      return;
    setCreatingScannerAccess(true);
    setError("");
    setNotice("");
    try {
      const response = await ApiClient.instance.post(
        "/dashboard/ticket-validation/events/{id}/quick-access",
        {
          params: { path: { id: selectedEvent.id } },
          body: {
            label: scannerLabel.trim(),
            startsAt: new Date(scannerStartsAt).toISOString(),
            endsAt: new Date(scannerEndsAt).toISOString(),
          },
        },
      );
      setLatestScannerAccess(response);
      setNotice(t("validation.linkCreated"));
      await loadScannerAccesses(selectedEvent.id);
    } catch {
      setError(t("validation.linkCreateFailed"));
    } finally {
      setCreatingScannerAccess(false);
    }
  };

  const copyScannerAccess = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setNotice(t("validation.linkCopied"));
    } catch {
      setError(t("validation.linkCopyFailed"));
    }
  };

  const revokeScannerAccess = async (access: ScannerAccess) => {
    if (!selectedEvent) return;
    setError("");
    setNotice("");
    try {
      await ApiClient.instance.delete(
        "/dashboard/ticket-validation/events/{id}/quick-access/{accessId}",
        { params: { path: { id: selectedEvent.id, accessId: access.id } } },
      );
      setScannerAccesses((current) =>
        current.map((item) =>
          item.id === access.id
            ? { ...item, revokedAt: new Date().toISOString() }
            : item,
        ),
      );
      setNotice(t("validation.linkRevoked"));
    } catch {
      setError(t("validation.linkRevokeFailed"));
    }
  };

  return {
    addStaff,
    admissionsClosed,
    company,
    checkingConnection,
    reconnect,
    companyReady,
    copyScannerAccess,
    createScannerAccess,
    creatingScannerAccess,
    error,
    eventHeading,
    events,
    eventsLoading,
    setEventsLoading,
    i18n,
    isOnline,
    isOrganizer,
    latestScannerAccess,
    notice,
    offlineConflicts,
    offlineConfirmed,
    offlinePendingCount,
    offlineSnapshot,
    prepareOffline,
    preparingOffline,
    profile,
    profileLoading,
    profileReadError,
    removeOfflineData,
    removeStaff,
    result,
    revokeScannerAccess,
    savingStaff,
    scanHistoryOpen,
    totals: totals && totals.eventId === selectedEventId && totals.userId === user?.properties.id ? totals : undefined,
    clearResult: () => { setResult(undefined); setError(""); setValidationHash(""); },
    scannerAccessLoading,
    scannerAccesses,
    scannerEndsAt,
    scannerLabel,
    scannerStartsAt,
    selectedEvent,
    selectedEventId,
    setActiveTab,
    setError,
    setReload,
    setScanHistoryOpen,
    setScannerEndsAt,
    setScannerLabel,
    setScannerStartsAt,
    setSelectedEventId,
    setStaffEmail,
    setValidationHash,
    staff,
    staffEmail,
    staffLoading,
    submitValidationHash,
    syncOfflineScans,
    syncingOffline,
    t,
    validateTicket,
    validating,
    validationHash,
    validationTab,
  };
}
export type TicketValidationWorkspaceModel = ReturnType<typeof useTicketValidation>;
