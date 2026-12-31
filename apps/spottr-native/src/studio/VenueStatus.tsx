import React, { useState } from "react";
import { randomUUID } from "expo-crypto";
import { useQueryClient } from "@tanstack/react-query";
import { EventAssociation } from "@packages/app-core/venues/association";
import { accountApi, useAuth } from "../auth/AuthProvider";
import type { DashboardEvent } from "../dashboard/data";
import { LocationControls } from "../venues/ClubsScreen";
import { usePreferences } from "../usePreferences";

type Props = {event: DashboardEvent; edit?: () => void};

export function VenueStatus(props: Props) {
  const { event } = props;
  return <Status {...props} key={[event.id, event.association?.id, event.association?.revision].join("-")} />;
}
function Status({ event, edit }: Props) {
  const [, render] = useState(0);
  const [review] = useState(() => new EventAssociation(() => render(n => n + 1)));
  const { language } = usePreferences("copy");
  const { user } = useAuth("account");
  const client = useQueryClient();
  const items = review.controls(event, user?.id ?? "", language === "ro", edit, randomUUID,
    body => accountApi("/users/me/venues", { method: "POST", body }),
    () => client.invalidateQueries({queryKey:["dashboard",user?.id]}));
  return items.length ? <LocationControls items={items} /> : null;
}
