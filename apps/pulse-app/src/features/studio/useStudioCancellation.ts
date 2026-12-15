import { ApiError } from "@packages/api-client/client";
import type { Event, EventCancellationRequest, User } from "@/core/DataProvider";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";

export function useStudioCancellation(user: User, event: Event, active = true) {
  const { id } = event;
  const check = active && event.status !== "draft";
  const request = useCachedClientQuery<EventCancellationRequest | null>(
    check ? "studio:cancel:" + user.properties.id + ":" + id : null,
    async () => {
      try { return (await user.getEventCancellationRequest(id)) ?? null; }
      catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error; }
    }, null, { staleTimeMs: 0 },
  );
  const ongoing = request.data && ["pending", "refunding", "failed"].includes(request.data.status);
  const blocked = !!ongoing || !!request.error || !!request.refreshError || request.pending || request.refreshing;
  return { request, blocked };
}
