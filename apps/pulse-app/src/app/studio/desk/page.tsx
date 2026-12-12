"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useDataProvider } from "@/core/DataProviderContext";
import { WardrobePage } from "@/features/wardrobe/Wardrobe";
import { StudioDesk } from "@/features/studio/StudioDesk";
import { manageLink } from "@/features/studio/edition";
import { RequestProgress } from "@/components/ui/RequestFeedback";

function Counter() {
  const { user, isOrganizer } = useDataProvider();
  const search = useSearchParams();
  const id = search.get("eventId") || "";
  const back = !isOrganizer ? "/studio?choose=1" : search.get("from") === "event" ? manageLink(id, "studio-events") : "/studio";
  return <WardrobePage key={user?.properties.id + ":" + id} initialStaff initialEventId={id}
    studio={{ back, render: props => <StudioDesk {...props} back={back} /> }} />;
}

export default function Page() {
  return <Suspense fallback={<RequestProgress />}><Counter /></Suspense>;
}
