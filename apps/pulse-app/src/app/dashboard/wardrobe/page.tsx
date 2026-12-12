"use client";

import { useEffect, useState } from "react";
import { WardrobePage } from "@/features/wardrobe/Wardrobe";
export default function Page() {
  const [eventId, setEventId] = useState<string>();
  useEffect(() => {
    setEventId(new URLSearchParams(location.search).get("eventId") ?? undefined);
  }, []);
  return <WardrobePage initialStaff initialEventId={eventId} />;
}
