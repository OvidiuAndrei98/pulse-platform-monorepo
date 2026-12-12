"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canonicalHomeCity, homeSectionEvents } from "@packages/app-core/events/localHome";
import { filterOptionLabel } from "@packages/app-core/events/discoveryFilters";
import { sectionLabels } from "@/features/events/home/shortcuts";
import { useEventPages } from "@/features/events/useEventPages";
import { InfiniteScrollTrigger } from "@/components/ui/InfiniteScrollTrigger";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { useDataProvider } from "@/core/DataProviderContext";
import dynamic from "next/dynamic";
import { useDiscoveryState } from "@/features/events/useDiscoveryState";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useTranslation } from "react-i18next";
import { DiscoveryToolbar } from '@/features/events/filters/DiscoveryToolbar';
import { useDebouncedDiscoverySearch } from '@/features/events/useDebouncedDiscoverySearch';
import { useActivePromotions } from "@/features/promotions/useActivePromotions";
import { mapFilterKey, activeDiscoveryStart, discoveryLocationQuery, productToday, eventMatchesSearch, eventWithinDistance, resetDiscoveryFilters } from '@packages/app-core/events/discoveryFilters';
import { Event, PromotedEvent, PublicEventsService } from "@/core/DataProvider";
import {
  cityCenters,
} from "@packages/app-core/events/constants";
import { EventBrowseCard, eventBrowseGrid } from "@/features/events/components/EventBrowseCard";
import { getEventDateRange } from "@packages/app-core/events/dateFilters";
import { Coordinates } from "@packages/app-core/events/types";
import { EventCardSkeleton, PageLoadingState } from "@/components/ui/loading";
import {
  mixFeedPromotions,
  promotionCampaignsByEvent,
} from "@packages/app-core/events/promotions";

const EventsMapLayout = dynamic(
  () =>
    import("@/features/events/components/EventsMapLayout").then(
      (module) => module.EventsMapLayout,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-dvh bg-black lg:h-[calc(100dvh-200px)]">
        <PageLoadingState className="min-h-full" />
      </div>
    ),
  },
);

function trackFeedPromotion(
  campaign: PromotedEvent | undefined,
  metric: "impression" | "click",
) {
  if (!campaign) return;
  let viewerKey = sessionStorage.getItem("pulse:promotion-viewer");
  if (!viewerKey) {
    viewerKey = crypto.randomUUID();
    sessionStorage.setItem("pulse:promotion-viewer", viewerKey);
  }
  void PublicEventsService.trackPromotion(
    campaign.campaignId,
    metric,
    viewerKey,
  ).catch(() => undefined);
}

export default function EventsPage() {
  return (
    <Suspense
      fallback={
        <div className="h-dvh bg-background">
          <PageLoadingState className="min-h-full" />
        </div>
      }
    >
      <EventsPageContent />
    </Suspense>
  );
}

function EventsPageContent() {
  const { t } = useTranslation();
  const { user, loading: authLoading } = useDataProvider();
  const { filters, setFilters, view, setView, ready, shortcut, clearShortcut } = useDiscoveryState(user?.properties.id);
  const search=useDebouncedDiscoverySearch(filters.q);
  const listRef = useRef<HTMLDivElement>(null);
  const [promotionSeed] = useState(
    () => `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const [userLocation, setUserLocation] = useState<Coordinates | null>(null);
  const updateLocation = useCallback((next: Coordinates) => {
    setUserLocation(current => current?.[0] === next[0] && current[1] === next[1] ? current : next);
  }, []);
  const selectedCityCenter = filters.city
    ? (cityCenters[filters.city] ?? null)
    : null;
  const radiusCenter = filters.distance > 0 ? (shortcut?.kind === "nearby" ? shortcut.coords : filters.city ? selectedCityCenter : userLocation) : null;

  const eventQuery = useMemo(() => {
    const dateRange = getEventDateRange(filters.date,filters);

    return {
      category: filters.categories.join(",") || undefined,
      q: search || undefined,
      ...discoveryLocationQuery(filters.city, radiusCenter, filters.distance),
      vibe: filters.vibes.join(",") || undefined,
      ...dateRange,
      // Discovery should never surface events that have already ended.
      startsAfter: activeDiscoveryStart(dateRange.startsAfter),
    };
  }, [filters.categories, filters.city, filters.date, filters.dateFrom, filters.dateTo, filters.distance, filters.vibes, radiusCenter, search]);

  // Use the filter values, not the generated current-time ISO string, as the key.
  const discoveryKey = JSON.stringify(["discovery", user?.properties.id ?? "guest", filters.date,
    discoveryLocationQuery(filters.city, radiusCenter, filters.distance), filters.dateFrom, filters.dateTo, search,
    [...filters.categories].sort(), [...filters.vibes].sort(), productToday()]);
  const mapDiscovery = useCachedClientQuery(
    !shortcut && view === "map" && ready && !authLoading ? discoveryKey : null,
    () => PublicEventsService.getPublicEvents(eventQuery), [] as Event[],
    { staleTimeMs: 30_000 },
  );
  const listDiscovery = useEventPages<Event>(
    !shortcut && view === "list" && ready && !authLoading ? discoveryKey : null,
    page => PublicEventsService.getPublicEventsPage(eventQuery, page),
  );
  const scope = shortcut && !authLoading ? (user?.properties.id || "guest") + ":" + shortcut.city : null;
  const localCatalog = useCachedClientQuery(scope ? "events:home:" + scope : null, () => PublicEventsService.getHomeEvents(shortcut!.city), [] as Event[]);
  const localCampaigns = useCachedClientQuery(scope ? "home-promotions:" + scope : null, () => PublicEventsService.getPromotedEvents(shortcut!.city), [] as PromotedEvent[]);
  const globalPromotions = useActivePromotions(user?.properties.id, !authLoading && !shortcut);
  const promotions = shortcut ? localCampaigns.data : globalPromotions;
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (!shortcut) return;
    const refresh = () => { if (!document.hidden) setClock(Date.now()); };
    const dates = [...localCatalog.data.flatMap(event => [Date.parse(event.startTime), Date.parse(event.endTime)]),
      ...localCampaigns.data.map(campaign => Date.parse(campaign.endsAt || ""))];
    const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
    const next = dates.reduce((soonest, time) => time > Date.now() ? Math.min(time, soonest) : soonest, midnight.getTime());
    const timer = window.setTimeout(refresh, Math.max(1, next - Date.now() + 1));
    document.addEventListener("visibilitychange", refresh);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [shortcut, localCatalog.data, localCampaigns.data, clock]);
  const events = shortcut ? localCatalog.data : view === "list" ? listDiscovery.items : mapDiscovery.data;
  const eventsLoading = !ready || authLoading || (shortcut ? localCatalog.pending : view === "list" ? listDiscovery.pending : mapDiscovery.pending);
  const requestError = shortcut ? localCatalog.error || localCatalog.refreshError : view === "list" ? listDiscovery.error : mapDiscovery.error || mapDiscovery.refreshError;
  const eventsError = Boolean(requestError) && events.length === 0;
  const retry = shortcut ? localCatalog.retry : view === "list" ? listDiscovery.retry : mapDiscovery.retry;

  const feedPromotions = useMemo(
    () => promotions.filter(campaign => campaign.placement === "feed" &&
      (!shortcut || !campaign.endsAt || Date.parse(campaign.endsAt) > clock)),
    [promotions, shortcut, clock],
  );
  const feedCampaignsByEvent = useMemo(
    () => promotionCampaignsByEvent(feedPromotions),
    [feedPromotions],
  );
  const feedEventIds = useMemo(
    () => new Set(feedCampaignsByEvent.keys()),
    [feedCampaignsByEvent],
  );
  const displayedEvents = useMemo(
    () => {
      if (shortcut) {
        const now = Math.max(clock, Date.now());
        const candidates = events.filter(event => canonicalHomeCity(event.city) === shortcut.city && Date.parse(event.endTime) > now &&
          eventMatchesSearch(event, search) && (!filters.categories.length || filters.categories.includes(event.category)) &&
          (!filters.vibes.length || filters.vibes.includes(event.vibe)));
        const sorted = shortcut.kind === "genre" ? candidates.sort((a,b) => Date.parse(a.startTime) - Date.parse(b.startTime) || a.id.localeCompare(b.id)) :
          homeSectionEvents(candidates, shortcut.kind, shortcut.coords, now, !!user);
        const byId = new Map(sorted.map(event => [event.id, event]));
        const campaigns = feedPromotions.flatMap(campaign => {
          const event = byId.get(campaign.event.id);
          return event && (!campaign.endsAt || Date.parse(campaign.endsAt) > now) ? [{ ...campaign, event }] : [];
        });
        const mixed = mixFeedPromotions(sorted, campaigns, promotionSeed + ":events", () => true, 3);
        if (shortcut.kind === "homeTonight") {
          return [...mixed.filter(event => Date.parse(event.startTime) <= now), ...mixed.filter(event => Date.parse(event.startTime) > now)];
        }
        return shortcut.kind === "nearby" || shortcut.kind === "upcoming"
          ? homeSectionEvents(mixed, shortcut.kind, shortcut.coords, now, !!user) : mixed;
      }
      return (
      mixFeedPromotions(
        events,
        feedPromotions,
        `${promotionSeed}:events`,
        (event) => {
          const categories = eventQuery.category?.split(",") ?? [];
          const vibes = eventQuery.vibe?.split(",") ?? [];
          if (categories.length && !categories.includes(event.category)) return false;
          if (vibes.length && !vibes.includes(event.vibe)) return false;
          if (eventQuery.city && event.city !== eventQuery.city) return false;
          if (!eventMatchesSearch(event,search)) return false;
          if (eventQuery.startsAfter && new Date(event.endTime) <= new Date(eventQuery.startsAfter)) return false;
          if (eventQuery.startsBefore && new Date(event.startTime) >= new Date(eventQuery.startsBefore)) return false;
          return true;
        },
        3,
      ).filter(event=>eventWithinDistance(event,radiusCenter,filters.distance)));
    },
    [shortcut, clock, user, eventQuery, events, feedPromotions, promotionSeed, search, radiusCenter, filters],
  );

  return (
    <div className="relative h-dvh overflow-hidden overscroll-none text-foreground">
      <div className="relative flex h-full flex-col">
        {/* Keep the toolbar in the same page flow, including native safe-area spacing. */}
        <div className="app-page-gutter pointer-events-none relative z-30 mx-auto flex w-full max-w-7xl shrink-0 flex-wrap items-start justify-between gap-3 pt-[max(1.5rem,var(--native-safe-top))] sm:items-center md:pt-8">
          <div data-map-obstacle className="pointer-events-auto w-full min-w-0">
            <DiscoveryToolbar filters={filters} onChange={setFilters} view={view} onViewChange={setView} distanceReady={!!userLocation} center={radiusCenter}/>
            {shortcut && <button type="button" className="mt-2 rounded-full bg-[#242126] px-4 py-2 text-sm" onClick={clearShortcut}
              aria-label={t("events.resetFilters")}>{shortcut.city} · {shortcut.kind === "genre" ? filters.categories.map(genre => t(filterOptionLabel(genre))).join(", ") : t(sectionLabels[shortcut.kind])}
              {shortcut.kind === "nearby" && " · 25 km"} <span aria-hidden>×</span></button>}
          </div>
        </div>

        {view === "list" ? (
          <>
            <div ref={listRef} data-nav-scroll="events-list" className="mt-3.5 min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
              <div className="app-page-gutter mx-auto w-full max-w-7xl pb-28">
                {eventsError && <RequestError onRetry={retry} className="mb-5" />}
                <div className={eventBrowseGrid}>
                  {eventsLoading
                    ? Array.from({ length: 6 }, (_, index) => (
                        <EventCardSkeleton key={index} />
                      ))
                    : !eventsError && displayedEvents.map((event, index) => (
                        <EventBrowseCard
                          key={event.id}
                          event={event}
                          eagerImage={index < 3}
                          userLocation={userLocation}
                          promoted={feedEventIds.has(event.id)}
                          onOpen={() => trackFeedPromotion(feedCampaignsByEvent.get(event.id), "click")}
                          onVisible={() => trackFeedPromotion(feedCampaignsByEvent.get(event.id), "impression")}
                        />
                      ))}
                </div>
                {!eventsLoading && Boolean(requestError) && !eventsError && <RequestError onRetry={retry} className="mt-5" />}
                {!eventsLoading && listDiscovery.refreshing && <RequestProgress label={t("feedback.updatingEvents")} className="py-5" />}
                <InfiniteScrollTrigger root={listRef}
                  enabled={!shortcut && !eventsLoading && !requestError && !listDiscovery.refreshing && listDiscovery.hasMore}
                  onVisible={listDiscovery.loadMore} />
                {!eventsLoading && !eventsError && !displayedEvents.length && (shortcut || !listDiscovery.hasMore || Boolean(requestError)) && (
                  <div className="mx-auto mt-12 max-w-md border border-dashed border-white/15 px-5 py-10 text-center">
                    <p className="text-sm font-medium">{t(shortcut?.kind === "nearby" && !shortcut.coords ? "localHome.unavailable" : "events.noMatch")}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("events.tryAnother")}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setFilters(resetDiscoveryFilters(filters))
                      }
                      className="mt-3 text-sm font-medium text-primary"
                    >
                      {t("events.resetFilters")}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="pointer-events-auto fixed inset-0 z-0 w-screen max-w-none bg-transparent lg:static lg:mx-auto lg:mt-5 lg:w-full lg:max-w-7xl lg:px-8">
            {(eventsLoading || eventsError) && (
              <div className="fixed inset-x-5 bottom-28 z-[1100] mx-auto max-w-md">
                {eventsLoading ? <RequestProgress label={t("feedback.updatingEvents")} className="rounded-2xl border border-white/10 bg-[#141414] p-4 shadow-lg" /> : <RequestError onRetry={retry} />}
              </div>
            )}
            <EventsMapLayout filterKey={mapFilterKey(filters,search,shortcut)}
              events={eventsLoading ? [] : displayedEvents}
              loading={eventsLoading}
              distanceKm={filters.distance || 15}
              cityCenter={shortcut?.kind === "nearby" ? shortcut.coords : selectedCityCenter}
              userLocation={userLocation}
              onUserLocationChange={updateLocation}
            />
          </div>
        )}
      </div>
    </div>
  );
}
