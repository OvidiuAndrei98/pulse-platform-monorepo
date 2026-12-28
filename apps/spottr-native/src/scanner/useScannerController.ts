"use client";
import { subscribeEntryTotals } from "@packages/app-core/tickets/entryStream";
import { fetch as expoFetch } from "expo/fetch";
import { API_URL } from "../config";
import { useAdmissions } from "./useAdmissions";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, useWindowDimensions } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { accountApi, useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { ApiError } from "../data/http";

import type { OrganizerProfile } from "../dashboard/data";

import { admitTicket } from "./admission";
import { getScannerConnection, watchScannerConnection } from './connection';
import { isConnectivityError, mergeValidationEvents, scannerTotalsKey, uuid, type ValidationEvent } from "./data";
import { scannerApi, offlineScanner } from "./runtime";
import type { OfflineState } from "./offline";

import { prepareScanner, PreparationError, type PrepareScanner } from './preparation';

// A local list cannot safely resume after an unjournalled online admission.
// Only a successfully refreshed and verified package clears this marker.
const requireFreshList = new Set<string>();

export function useScannerController({
  route,
  eventId,
  embedded = false,
  visible = true,
}: {
  route?: { params?: { eventId?: string } };
  eventId?: string;
  embedded?: boolean;
  visible?: boolean;
}) {

  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();
  const { user, controller } = useAuth('account'),
    { copy, language } = usePreferences(),
    navigation = useNavigation<any>(),
    insets = useSafeAreaInsets(),
    focused = useIsFocused() && visible;
  const [foreground, setForeground] = useState(
      AppState.currentState === "active",
    ),
    [selected, setSelected] = useState(eventId ?? route?.params?.eventId ?? ""),
    [tab, setTab] = useState<"scan" | "team" | "links">("scan");
  const rememberEvent = (id?: string) => {
    const state = navigation.getState();
    // The standalone Scanner route also renders inside the dashboard shell.
    // Keep its event in the URL so browser Back restores the scanner selection.
    if (!embedded || state.routes[state.index]?.name === 'Scanner') navigation.setParams({ eventId: id });
  };
  const [offlineState, setOfflineState] = useState<OfflineState>(),
    [offlineError, setOfflineError] = useState(""),
    [work, setWork] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const revision = useRef(0),
    workLock = useRef(false);
  const ro = language === "ro",
    token = controller.getToken(),
    userId = user?.id;
  const marker = "spottr-native:scanner:online-only:" + userId + ":" + selected;
  const [refreshRequired, setRefreshRequired] = useState(false);
  const onlineOnly = !!offlineError || refreshRequired;
  useEffect(() => {
    setSelected(eventId ?? route?.params?.eventId ?? "");
  }, [userId, eventId, route?.params?.eventId]);
  const organizer = user?.role === "organizer" || user?.role === "admin";
  const [agreementOpen, setAgreementOpen] = useState(false);
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => {
    if (focused && foreground) return watchScannerConnection(setConnected);
  }, [focused, foreground]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (value) =>
      setForeground(value === "active"),
    );
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    revision.current++;
    setError("");
    setNotice("");
    setOfflineState(undefined);
    setOfflineError("");
    setRefreshRequired(false);
    setWork(false);
    workLock.current = false;
    return () => {
      revision.current++;
    };
  }, [selected, userId, token]);
  const events = useQuery({
    queryKey: ["scanner-events", userId],
    enabled: !!userId && !!token && focused && foreground,
    staleTime: 0,
    refetchOnWindowFocus: false, // Re-enabling the focused screen already reads once.
    refetchInterval: focused && foreground && connected !== false ? 15000 : false,
    retry: false,
    networkMode: 'always', // The query itself reads the durable local fallback.
    queryFn: async ({ signal }) => {
      const localEvents = async () => {
        const prepared = await offlineScanner.events(userId!).catch(() => []);
        const cached = queryClient.getQueryData<{ events: ValidationEvent[] }>(['scanner-events', userId]);
        // Keep the selected camera alive even if its package was not prepared.
        // Cached event metadata never authorizes entry: store.scan requires a
        // valid, durable snapshot and otherwise returns "unprepared".
        return { events: mergeValidationEvents((cached?.events ?? []).map(event => ({ ...event, canManage: false })), prepared), pending: prepared.map(event=>event.id), offline: true };
      };
      if (await getScannerConnection() === false) {
        return localEvents();
      }
      try {
        const remote = await scannerApi.events(token!, signal);
        const prepared = await offlineScanner.events(userId!).catch(() => []);
        // Ended events disappear from the server's live list. Keep their durable
        // pending journals reachable so reconnection can still synchronize them.
        // The sync/validation endpoints remain authoritative for authorization.
        return {
          events: mergeValidationEvents(remote, prepared),
          pending: prepared.filter(item=>!remote.some(other=>other.id===item.id)).map(event=>event.id),
          offline: false,
        };
      } catch (error) {
        if (!isConnectivityError(error) || signal.aborted) throw error;
        return localEvents();
      }
    },
  });
  const previousConnection = useRef<boolean | null>(null);
  useEffect(() => {
    const previous = previousConnection.current;
    previousConnection.current = connected;
    // The enabled query performs the initial connection check itself.
    if (userId && token && focused && foreground && connected !== null &&
        previous !== connected && (previous !== null || connected === false || events.data?.offline)) {
      // A delayed local read must not overwrite a newer successful reconnect.
      void events.refetch({ cancelRefetch: true });
    }
  }, [connected, focused, foreground, userId, token]);
  useEffect(() => {
    if (!events.data || eventId) return;
    if (!events.data.events.some((event) => event.id === selected))
      setSelected("");
  }, [events.data, selected, eventId]);
  const event = events.data?.events.find((event) => event.id === selected),
    offline = connected === false || events.data?.offline === true;
  const canManage = event?.canManage === true && !events.isError;
  const reconnect = async () => {
    const version = revision.current;
    const connection = await getScannerConnection();
    if (revision.current !== version) return;
    setConnected(connection);
    await events.refetch({ cancelRefetch: false });
  };
  const visibleTab = canManage ? tab : "scan";
  useEffect(() => {
    if (!canManage) setTab("scan");
  }, [canManage]);
  const refreshLocal = useCallback(async () => {
    if (!userId || !selected || !uuid.test(selected)) return;
    const version = revision.current;
    try {
      if (Platform.OS === "web" && !globalThis.crypto?.subtle) throw new Error("OFFLINE_SECURE_STORAGE");
      const [state, stale] = await Promise.all([
        offlineScanner.state(userId, selected),
        AsyncStorage.getItem(marker),
      ]);
      if (version === revision.current) {
        setRefreshRequired(!!stale || requireFreshList.has(marker));
        setOfflineState(state);
        setOfflineError("");
      }
    } catch {
      if (version === revision.current)
        setOfflineError(
          ro
            ? "Stocarea sigură nu este disponibilă. Validarea necesită internet."
            : "Secure storage is unavailable. Checking tickets requires internet.",
        );
    }
  }, [userId, selected, ro, marker]);
  useEffect(() => {
    void refreshLocal();
  }, [refreshLocal]);
  const totals = useQuery({
    queryKey: scannerTotalsKey(userId, selected),
    staleTime: 5000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
    enabled: !!token && !!event && !offline && !events.isError && focused && foreground,
    retry: false,
    queryFn: async ({signal}) => {
      return scannerApi.totals(selected, token!, signal);
    },
  });
  const latestTotals = useRef(0);
  useEffect(() => {
    if (!token || !event || offline || events.isError || !focused || !foreground) return;
    const key = scannerTotalsKey(userId, selected);
    return subscribeEntryTotals({
      key: userId + ":" + selected,
      connect: signal => expoFetch(API_URL+"/dashboard/ticket-validation/events/"+selected+"/tickets/stream",{
        headers:{Authorization:"Bearer "+token,Accept:"text/event-stream"}, signal,
      }),
      onTotals(counts) {
        latestTotals.current++;
        void queryClient.cancelQueries({queryKey:key,exact:true});
        queryClient.setQueryData(key,counts);
      },
      fallback() { void queryClient.invalidateQueries({queryKey:key,exact:true}); },
    });
  }, [event?.id, userId, token, selected, focused, foreground, offline, events.isError, queryClient]);
  const synchronize = useCallback(async () => {
    if (!userId || !token || !selected) return [];
    return offlineScanner.sync(userId, selected, (body) =>
      scannerApi.sync(selected, body, token),
    );
  }, [userId, selected, token]);
  // An admission can finish before the first read. Refetching that pending
  // query alone would reuse the response from before the admission.
  const refreshAdmissions = useCallback(async () => {
    const filter = { queryKey: scannerTotalsKey(userId, selected), exact: true };
    await queryClient.cancelQueries(filter);
    await queryClient.invalidateQueries(filter);
  }, [queryClient, selected, userId]);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    if (event && !events.isError && !offline && !events.isFetching) setDenied(false);
  }, [event, events.dataUpdatedAt, offline]);
  const beforePost = useRef(0);
  const admissions = useAdmissions({
    scope: userId + ":" + selected,
    enabled: !!(event && userId && token && focused && foreground && !work && !events.isError &&
      !denied && (!onlineOnly || !offline) && !offlineState?.revoked),
    online: !offline,
    ro,
    current: () => controller.getToken() === token,
    async validate({value, id, source}, reconcile, sending) {
      if (!event || !userId || !token || workLock.current) throw new Error("STALE_CONTEXT");
      if (!reconcile && (Date.now() < Date.parse(event.accessStartsAt ?? event.startTime) ||
          Date.now() >= Date.parse(event.accessEndsAt ?? event.endTime))) {
        return { status:"invalid", reason:"OUTSIDE_ACCESS_WINDOW" };
      }
      setNotice("");
      if (onlineOnly) {
        if (!offlineError && offlineState?.scans.some(scan => scan.status === "pending")) await synchronize();
        requireFreshList.add(marker);
        await AsyncStorage.setItem(marker, "1").catch(() => {});
      }
      return admitTicket({
        userId, eventId: selected, hash: value, offline, reconcile, attemptId:id, onlineOnly,
        onStorageFailure: () => { requireFreshList.add(marker); setRefreshRequired(true); },
        isOffline: async () => await getScannerConnection() === false,
        store: offlineScanner,
        sync: synchronize,
        validate: (hash, operation) => {
          beforePost.current = latestTotals.current;
          sending();
          return scannerApi.validate(selected, hash, token, operation);
        },
        validateManual: source !== "manual" ? undefined : (code, operation) => {
          beforePost.current = latestTotals.current;
          sending();
          return scannerApi.validateManual(selected, code, token, operation);
        },
      });
    },
    settled(result) {
      if (result.status !== "valid" && result.status !== "already_validated") {
        void refreshLocal();
        return;
      }
      if (result.status === "valid" && !result.replayed && beforePost.current === latestTotals.current) {
        const key = scannerTotalsKey(userId, selected);
        void queryClient.cancelQueries({ queryKey:key, exact:true });
        queryClient.setQueryData<{totalScanned:number;totalTickets:number}>(key, previous => previous && ({
          ...previous, totalScanned: Math.min(previous.totalTickets, previous.totalScanned + 1),
        }));
      }
      // Mark background reports stale. A burst of scans must not refetch
      // full operations, history and registry pages after every admission.
      for (const key of [["studio-operations", userId, user?.role, selected], ["studio-last-scans", userId, selected],
         ["scanner-history", userId, selected]]) {
        void queryClient.invalidateQueries({queryKey:key, refetchType:"none"});
      }
    },
    denied() {
      setDenied(true);
      void events.refetch();
      void refreshLocal();
    },
  });
  const { busy } = admissions;
  const action = useCallback(
    async (task: () => Promise<void>) => {
      if (workLock.current || busy) return;
      workLock.current = true;
      setWork(true);
      setError("");
      setNotice("");
      const version = revision.current;
      try {
        await task();
      } catch (cause) {
        if (version === revision.current)
          setError(
            cause instanceof ApiError &&
              (cause.status === 401 || cause.status === 403)
              ? copy("scanner.sessionUnavailable")
              : copy("feedback.actionFailed"),
          );
      } finally {
        if (version === revision.current) {
          workLock.current = false;
          setWork(false);
          await refreshLocal();
        }
      }
    },
    [busy, copy, refreshLocal],
  );
  useEffect(() => {
    if (!focused || !foreground || !event || offline || events.isError || !token) return;
    const version = revision.current;
    void synchronize()
      .then((results) => {
        if (version !== revision.current) return;
        if (results.length) {
          const count = results.filter(
            (row) => row.status !== "accepted",
          ).length;
          setNotice(
            copy(
              count
                ? "validation.offlineSyncConflicts"
                : "validation.offlineSyncComplete",
              { count },
            ),
          );

          void refreshAdmissions();
        }
        return refreshLocal();
      })
      .catch((cause) => {
        if (version !== revision.current) return;
        setNotice(copy("validation.offlineSyncFailed"));
        if (
          cause instanceof ApiError &&
          (cause.status === 401 || cause.status === 403)
        )
          void offlineScanner
            .revoke(userId!, selected)
            .then(refreshLocal)
            .catch(() => {});
      });
  }, [events.dataUpdatedAt, event?.id, offline, token]);
  const prepare: PrepareScanner = async (camera, progress, partition) => {
    if (!event || !userId || !token) throw new PreparationError('access');
    if (workLock.current || busy) throw new PreparationError('busy');
    const version = revision.current;
    const isCurrent = () => version === revision.current && controller.getToken() === token;
    workLock.current = true; setWork(true); setError(''); setNotice('');
    try {
      const prepared = await prepareScanner({
        eventId: selected, camera, progress, isCurrent,
        online: async () => await getScannerConnection() !== false,
        events: () => scannerApi.events(token),
        sync: synchronize,
        snapshot: async () => scannerApi.snapshot(selected, token, await offlineScanner.deviceId(), partition),
        save: (snapshot, event) => offlineScanner.save(userId, snapshot, event),
        read: () => offlineScanner.state(userId, selected),
        revoke: () => offlineScanner.revoke(userId, selected),
      });
      await AsyncStorage.removeItem(marker);
      requireFreshList.delete(marker);
      return prepared;
    } finally {
      if (isCurrent()) { workLock.current = false; setWork(false); await refreshLocal(); }
    }
  };
  // Reuse the dashboard cache, but never let a failed profile refresh make a
  // prepared offline scanner inaccessible to staff or organizers.
  const profile = useQuery({
    queryKey: ["dashboard", userId, `/dashboard/organizer/profile/${userId}`],
    enabled: !!userId && !!token && organizer && !offline && focused && foreground,
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return (
          (await accountApi<OrganizerProfile | null>(
            `/dashboard/organizer/profile/${userId}`,
            { signal },
          )) ?? null
        );
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 404) return null;
        throw cause;
      }
    },
  });
const removeOfflinePackage = () => { void action(async () => { if(await offlineScanner.remove(userId!,selected))setNotice(copy("validation.offlineRemoved")); }); };
const syncOfflinePackage = () => { void action(async () => {const results=await synchronize(),count=results.filter(row=>row.status!=="accepted").length;setNotice(copy(count?"validation.offlineSyncConflicts":"validation.offlineSyncComplete",{count}));void refreshAdmissions();});};
  return {
    ...admissions,
    denied,
    removeOfflinePackage,
    reconnect,
    syncOfflinePackage,
    agreementOpen,
    busy,
    canManage,
    copy,
    embedded,
    error: admissions.error || error,
    event,
    events,
    focused,
    foreground,
    insets,
    language,
    navigation,
    notice,
    offline,
    onlineOnly,
    offlineError,
    offlineState,
    organizer,
    prepare,
    profile,
    rememberEvent,
    ro,
    selected,
    setAgreementOpen,
    setNotice,
    setSelected,
    setTab,
    tab,
    authenticated: !!user && !!token,
    scannerKey: selected + ':' + userId,
    totals,
    clearResult: (same?: boolean) => { admissions.clearResult(same); setError(""); },
    visibleTab,
    width,
    work,
  };
}
export type ScannerScreenModel = ReturnType<typeof useScannerController>;
