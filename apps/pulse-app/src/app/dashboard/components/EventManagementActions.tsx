"use client";

import type { Event } from "@/core/DataProvider";
import { EventCancellationManager } from "./EventCancellationManager";
import { InvitationManager } from "./InvitationManager";
import { OrganizerUpdatesManager } from "./OrganizerUpdatesManager";
import { PromoCodeManager } from "./PromoCodeManager";

export function EventManagementActions({ event, readOnly, onRequested }: {
  event: Event; readOnly: boolean; onRequested?: () => void;
}) {
  return <>
    {!event.externalTicketUrl && <>
      <InvitationManager event={event} readOnly={readOnly} />
      <PromoCodeManager event={event} readOnly={readOnly} />
    </>}
    {!readOnly && <OrganizerUpdatesManager eventId={event.id} status={event.status} endTime={event.endTime} />}
    <EventCancellationManager event={event} onRequested={onRequested} />
  </>;
}
