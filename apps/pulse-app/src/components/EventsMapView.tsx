"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Map as LibreMap } from "maplibre-gl";
import { useTranslation } from "react-i18next";
import { carouselIndex, MAP_CARD_HEIGHT, MAP_PILL_HEIGHT } from "@packages/app-core/events/map/carouselGestures";
import { mapCatalogue, localMapEvents, sameMapMembers, selectMapGroup, type LocalMapSelection } from '@packages/app-core/maps/discoveryMarkers';
import type { Coordinates } from "@packages/app-core/events/types";
import { useDashboardClock } from '@/features/events/useDashboardClock';
import { zoomForDistance } from "@packages/app-core/maps/geometry";
import type { Event } from "@/core/DataProvider";
import { MapControls } from "@/features/events/map/MapControls";
import { MapEventsCarousel } from "@/features/events/map/MapEventsCarousel";
import { SelectedEventPopup } from "@/features/events/map/SelectedEventPopup";
import { VectorEventMap, type MapFocus } from "@/features/events/map/VectorEventMap";
import { useMapFocusReturn } from "@/features/events/map/useMapFocusReturn";
import { useEventDetails } from "@/components/EventDetailsSheet";
import { requestCurrentLocation } from "@/lib/native/location";
import { readNavigationState, writeNavigationState } from "@/lib/navigation/state";

export function EventsMapView({
  events, filterKey, selectedId: selectedIdProp, onSelect, fullScreenOnMobile = false, desktopFillViewport = false, loading = false,
  isFullView = false, onToggleFullView, userLocation: userLocationProp, onUserLocationChange,
  onBoundsEventsChange, focusRequest, distanceKm = 15, cityCenter,
}: {
  events: Event[]; filterKey:string;
  selectedId?: string | null;
  loading?: boolean;
  onSelect?: (id: string | null) => void;
  fullScreenOnMobile?: boolean;
  desktopFillViewport?: boolean;
  isFullView?: boolean;
  onToggleFullView?: () => void;
  userLocation?: Coordinates | null;
  onUserLocationChange?: (location: Coordinates) => void;
  onBoundsEventsChange?: (ids: string[]) => void;
  focusRequest?: { eventId: string; requestId: number } | null;
  distanceKm?: number;
  cityCenter?: Coordinates | null;
}) {
  const { t } = useTranslation();
  const { open } = useEventDetails();
  const [collapsed, setCollapsed] = useState(false);
  const [pinRevision, setPinRevision] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [clearance, setClearance] = useState<number>();
  const [closedClearance, setClosedClearance] = useState<number>();
  const [internalId, setInternalId] = useState<string | null>(null);
  const previousIndex = useRef(0);
  const [location, setLocation] = useState<Coordinates | null>(userLocationProp ?? null);
  const viewportLocation = useRef(location);
  viewportLocation.current = location;
  const [map, setMap] = useState<LibreMap | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const navKey = `map:${cityCenter?.join(",") ?? "nearby"}:${distanceKm}`;
  const { remember: rememberOverview, restore: restoreOverview } = useMapFocusReturn(map, !mobile, navKey);
  const handledFocusRequest = useRef<typeof focusRequest>(null);
  const vectorLocation = useMemo(() => location ? { latitude: location[0], longitude: location[1] } : null, [location?.[0], location?.[1]]);
  const mapEvents=useMemo(()=>mapCatalogue(events),[events]);
  const [local,setLocal]=useState<LocalMapSelection|null>(null);
  const [closed,setClosed]=useState(false),[desktopDeck,setDesktopDeck]=useState(false);
  const carousel=mobile||desktopDeck;
  const deck=useMemo(()=>localMapEvents(mapEvents,local,filterKey),[mapEvents,local,filterKey]);
  useLayoutEffect(()=>{if(local && deck===mapEvents)setLocal(null);},[deck,mapEvents,local]);
  const now=useDashboardClock(mapEvents);
  const selectedId = selectedIdProp !== undefined ? selectedIdProp : internalId;
  const setSelectedId = useCallback((id: string | null) => {
    if (id === null) { setFocus(null); restoreOverview(); }
    if (onSelect) onSelect(id);
    else setInternalId(id);
  }, [onSelect, restoreOverview]);
  const selectedEvent = mapEvents.find(event => event.id === selectedId);
  const activeIndex = carouselIndex(deck, selectedId, previousIndex.current);
  const activeId = deck[activeIndex]?.id ?? null;
  const initial = useMemo(() => {
    const saved = readNavigationState<{ center: Coordinates; zoom: number } | null>(navKey, null);
    // Only navigation scope changes should command the viewport. GPS marker
    // updates must not replay a saved focus camera during the return animation.
    const center = saved?.center ?? cityCenter ?? viewportLocation.current ?? [44.4268, 26.1025];
    return { center: { latitude: center[0], longitude: center[1] }, zoom: saved?.zoom ?? zoomForDistance(distanceKm) };
  }, [navKey, cityCenter?.[0], cityCenter?.[1], distanceKm]);
  const [locateRevision, setLocateRevision] = useState(0);
  const handleLocation = useCallback((value: Coordinates) => {
    setLocation(value);
    onUserLocationChange?.(value);
  }, [onUserLocationChange]);

  useLayoutEffect(() => {
    const query = window.matchMedia("(max-width:1023px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => { if (userLocationProp) setLocation(userLocationProp); }, [userLocationProp]);
  useEffect(() => {
    let cancelled = false;
    requestCurrentLocation({ enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }).then(value => {
      if (!cancelled) handleLocation(value);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!focusRequest || handledFocusRequest.current === focusRequest) return;
    if (focusRequest.eventId !== selectedId || !mapEvents.some(event => event.id === focusRequest.eventId)) {
      handledFocusRequest.current = focusRequest;
      return;
    }
    if (!map) return;
    handledFocusRequest.current = focusRequest;
    setDesktopDeck(false);setLocal(null);setClosed(false);
    rememberOverview();
    setFocus({ id: focusRequest.eventId, revision: focusRequest.requestId });
  }, [focusRequest, selectedId, mapEvents, map, rememberOverview]);
  useLayoutEffect(() => {
    if (focusRequest && handledFocusRequest.current!==focusRequest && focusRequest.eventId===selectedId)return;
    if (carousel && activeId && !closed) {
      previousIndex.current = activeIndex;
      if (activeId !== selectedId) setSelectedId(activeId);
    } else if (!loading && !carousel && selectedId && !selectedEvent) setSelectedId(null);
  }, [loading, carousel, closed, focusRequest, activeId, activeIndex, selectedId, selectedEvent, setSelectedId]);
  useEffect(() => {
    if (locateRevision && map && location) map.flyTo({ center: [location[1], location[0]], zoom: Math.max(14, map.getZoom()), duration: 400 });
  }, [locateRevision, map, location]);

  const desktopHeight = desktopFillViewport ? "lg:h-[calc(100dvh-200px)] lg:min-h-0" : "lg:h-[78vh] lg:min-h-[640px]";
  const mapSize = fullScreenOnMobile
    ? `h-dvh rounded-none ${desktopHeight} lg:rounded-[24px] lg:border lg:border-white/10`
    : `h-[72vh] min-h-[520px] rounded-[24px] border border-white/10 ${desktopHeight}`;
  const deckInset = mobile ? 102 : 24; // Desktop tray gap plus the attribution's 8 px clearance.
  const attributionBottom = carousel ? (mapEvents.length ? clearance ?? MAP_CARD_HEIGHT + deckInset : deckInset) : 0;

  return <div className={`relative w-full overflow-hidden bg-black ${mapSize}`}>
    <VectorEventMap events={mapEvents} scope={filterKey} slotContext={cityCenter?.join(",") ?? "nearby"} now={now} center={initial.center} zoom={initial.zoom}
      selected={closed ? null : carousel ? activeId : selectedId} location={vectorLocation} focus={focus} attributionBottom={attributionBottom}
      layoutBottom={carousel && collapsed ? closedClearance ?? MAP_PILL_HEIGHT + deckInset : attributionBottom}
      onReady={setMap}
      onGroup={(ids, frontId) => {
        const group=selectMapGroup(mapEvents,ids,filterKey,Date.now());
        if (!group || (frontId !== undefined && !group.ids.includes(frontId))) return;
        const same = local?.filter === filterKey && sameMapMembers(deck, group.ids);
        const id = frontId ?? (same ? activeId : group.ids[0]!);
        if (same && !collapsed && id === activeId) return;
        if(!mobile && !desktopDeck){setCollapsed(false);setDesktopDeck(true);}
        setFocus(null);setClosed(false);setLocal(same?local:group);setSelectedId(id);
        setPinRevision(value=>value+1);
      }}
      onSelect={id => {
        if (carousel && !id) return;
        if (id && !mapEvents.some(event => event.id === id)) return;
        if (id && !carousel) {setCollapsed(false);setDesktopDeck(true);}
        const venue = id && mapEvents.find(event => event.id === id)?.venueId;
        setLocal(id && venue ? selectMapGroup(mapEvents,[id],filterKey,Date.now()) : null);
        setFocus(null);setClosed(false);setSelectedId(id);
        if (id) setPinRevision(revision => revision + 1);
      }}
      onSelectedPoint={carousel ? () => {} : setPoint}
      onBounds={onBoundsEventsChange}
      onViewport={(center, zoom) => writeNavigationState(navKey, { center: [center.latitude, center.longitude], zoom })}
      eventLabel={(title,live)=>title+(live?", "+t("common.liveNow"):"")} clusterLabel={(count, liveCount=0, venue) =>
        t(liveCount ? 'eventMap.clusterLive' : venue ? 'eventMap.resultCount' : 'eventMap.cluster', { count, liveCount }) +
        '. ' + t(venue ? 'eventMap.openVenue' : 'eventMap.exploreGroup')} label={t("eventMap.map")}
      errorLabel={t("feedback.loadFailed")} retryLabel={t("common.retry")} />
    <MapControls onLocate={value => { handleLocation(value); setLocateRevision(value => value + 1); }}
      onZoomIn={() => map?.zoomIn()} onZoomOut={() => map?.zoomOut()} isFullView={isFullView} onToggleFullView={onToggleFullView} />
    {!carousel && selectedEvent && point && <SelectedEventPopup event={selectedEvent} position={point} onClose={() => setSelectedId(null)} onOpen={() => open(selectedEvent)} />}
    {carousel && mapEvents.length > 0 && <MapEventsCarousel filterKey={filterKey} events={deck} generalCount={mapEvents.length} now={now} activeIndex={activeIndex} initiallyCollapsed={collapsed} pinRevision={pinRevision}
      onCollapsed={value=>{setCollapsed(value);if(!value)setClosed(false);}}
      onClosed={revision=>{
        if(revision!==pinRevision)return;
        if(local)previousIndex.current=0;
        setClosed(true);setLocal(null);
        if(onSelect)onSelect(null);else setInternalId(null);
        setFocus(null);
      }} onOpen={event=>{const current=deck.find(row=>row.id===event.id);if(current)open(current);}} onClearance={setClearance} onClosedClearance={setClosedClearance}
      onSelect={id => {
        if (id === activeId || !deck.some(event=>event.id===id)) return;
        setSelectedId(id);
        setFocus(current => ({ id, visibleOnly:deck!==mapEvents, revision: (current?.revision ?? 0) + 1 }));
      }} />}
    {!mapEvents.length && !loading && <div className="pointer-events-none absolute inset-0 z-[1] grid place-items-center">
      <p className="rounded-xl border border-white/10 bg-black/80 p-4 text-sm text-muted-foreground">{t("common.noEvents")}</p>
    </div>}
  </div>;
}
