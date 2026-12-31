"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useRouter } from "next/navigation";
import { ApiClient } from "@packages/api-client/client";
import { EventAssociation } from "@packages/app-core/venues/association";
import { LocationControls } from "@/app/clubs/Controls";
import type { Event } from "@/core/DataProvider";
import { useStudio } from "./StudioWorkspace";
import { editLink } from "./edition";

type Props = {event: Event; readOnly: boolean};

export function VenueStatus(props: Props) {
  const { event } = props;
  return <Status {...props} key={[event.id, event.association?.id, event.association?.revision].join("-")} />;
}
function Status({ event, readOnly }: Props) {
  const [, render] = useState(0);
  const [review] = useState(() => new EventAssociation(() => render(n => n + 1)));
  const { i18n } = useTranslation();
  const router = useRouter();
  const { user, savedEvent } = useStudio();
  const items = review.controls(event, user.properties.id, i18n.language.startsWith("ro"),
    readOnly ? undefined : () => router.push(editLink(event.id) + "&section=date&returnTab=details"),
    () => crypto.randomUUID(), body => ApiClient.instance.post("/users/me/venues", { body }),
    async () => {
      const item = await user.handleGetOrganizerEvent(event.id);
      if (item.id === event.id && item.organizerId === user.properties.id) savedEvent(item);
    });
  return items.length ? <LocationControls items={items}/> : null;
}
