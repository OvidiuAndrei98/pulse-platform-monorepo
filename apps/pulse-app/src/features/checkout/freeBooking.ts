import { ApiClient } from "@packages/api-client/client";

export function bookFreeTicket(eventId: string, ticketTypeId: string, unlockToken?: string) {
  return ApiClient.instance.post("/events/{id}/tickets/book", {
    params: { path: { id: eventId } },
    body: { items: [{ ticketTypeId, quantity: 1, ...(unlockToken && {unlockToken}) }] },
  });
}
