import { useMemo } from 'react';
import { PROMOTION_REFRESH_MS } from "@packages/app-core/events/promotions";
import {
  infiniteQueryOptions,
  queryOptions,
  QueryClient,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { eventsApi, nextPage, ApiError } from "./api";
import {
  ensurePageProgress,
  mergePages,
  type EventFilters,
  type EventPage,
} from "./events";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 30 * 60_000,
      retry: (count, error) =>
        count < 1 &&
        !(
          error instanceof ApiError &&
          error.status >= 400 &&
          error.status < 500
        ),
    },
  },
});

export function eventQueryOptions(filters: EventFilters = {}, api = eventsApi) {
  return infiniteQueryOptions({
    queryKey: ["events", filters] as const,
    initialPageParam: { page: 1, previousIds: [] as string[] },
    queryFn: async ({ pageParam, signal }) => {
      const page = await api.page(filters, pageParam.page, signal);
      // These IDs belong to this pagination/refetch run, never the stale cache.
      ensurePageProgress(page, pageParam.previousIds);
      return page;
    },
    getNextPageParam: (lastPage, pages) => {
      const page = nextPage(lastPage);
      return page
        ? { page, previousIds: mergePages(pages).map((event) => event.id) }
        : undefined;
    },
  });
}
export function useEvents(filters: EventFilters = {}, enabled = true) {
  const query = useInfiniteQuery({ ...eventQueryOptions(filters), enabled });
  const items = useMemo(() => mergePages(query.data?.pages), [query.data?.pages]);
  return {
    // Preserve TanStack's property tracking. Spreading this result subscribes
    // every consumer to isFetching/isStale even when it only displays rows.
    query,
    items,
    loadMore: () => {
      if (query.hasNextPage && !query.isFetching && !query.isFetchNextPageError)
        void query.fetchNextPage({ cancelRefetch: false });
    },
  };
}

export function seedEvent(event: EventPage["items"][number]) {
  // List responses can have less detail; keep them visible while detail refreshes.
  if (!queryClient.getQueryData(["event", event.id])) {
    const { stats: _viewerStats, ...publicEvent } = event;
    queryClient.setQueryData(["event", event.id], publicEvent, { updatedAt: 0 });
  }
}

export function useEvent(id: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["event", id],
    queryFn: ({ signal }) => eventsApi.event(id, signal),
    staleTime: 0,
  });
}

// Cached discovery content changes on an explicit refresh or a relevant mutation,
// not just because a tab, browser window or network connection becomes active.
export const manualRefreshOptions = {
  staleTime: Infinity,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

export function usePromotions(enabled: boolean) {
  return useQuery({
    ...manualRefreshOptions,
    enabled,
    staleTime: PROMOTION_REFRESH_MS,
    refetchInterval: enabled ? PROMOTION_REFRESH_MS : false,
    queryKey: ["promotions"],
    queryFn: ({ signal }) => eventsApi.promotions(signal),
  });
}

export function homeEventsQueryOptions(api = eventsApi) {
  return queryOptions({
    ...manualRefreshOptions,
    queryKey: ["home-events"],
    queryFn: async ({ signal }) => {
      return completeHomeCatalog(api, {}, signal);
    },
  });
}

async function completeHomeCatalog(api: typeof eventsApi, filters: EventFilters, signal: AbortSignal, local = false) {
  const pages: EventPage[] = [];
  for (let n = 1; ; n++) {
    const page = await api.page(filters, n, signal, local);
    ensurePageProgress(page, mergePages(pages).map(e => e.id));
    pages.push(page);
    if (!nextPage(page)) return mergePages(pages);
  }
}

export function useLocalCatalog(city: string | null, account: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['local-home-events', city, account],
    enabled: !!city && enabled,
    queryFn: ({ signal }) => completeHomeCatalog(eventsApi, { homeCity: city!, startsAfter: new Date().toISOString() }, signal, true),
  });
}

export function useLocalPromotions(city: string | null, account: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['local-home-promotions', city, account],
    enabled: !!city && enabled,
    staleTime: PROMOTION_REFRESH_MS,
    refetchInterval: enabled ? PROMOTION_REFRESH_MS : false,
    queryFn: ({ signal }) => eventsApi.promotions(signal, city!),
  });
}

export function useHomeEvents(enabled = true) {
  return useQuery({ ...homeEventsQueryOptions(), enabled });
}
