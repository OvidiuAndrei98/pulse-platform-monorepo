"use client";

import { useEffect } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { RequestProgress } from "@/components/ui/RequestFeedback";

// Resolve the alias in the browser so exported mobile routes and callback queries work too.
export function StudioRedirect({ to }: { to: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const { eventId } = useParams<{ eventId?: string }>();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    let path = to;
    if (eventId && eventId !== "mobile") params.set("eventId", eventId);
    if (params.get("from") === "dashboard") params.set("from", "studio");
    if (pathname === "/dashboard/company") params.set("panel", "company");
    if (to === "/studio/desk" && !params.get("eventId")) {
      path = "/studio";
      params.set("station", "desk");
    }
    if (pathname === "/dashboard/events/new") {
      params.delete("eventId");
      if (params.get("template") === "1") {
        params.delete("template");
        params.set("section", "templates");
      }
    }
    if (to === "/studio/editor" && !params.has("from")) params.set("from", "studio-events");
    if (to === "/studio/event" && params.has("section")) path = "/studio/manage";
    if (pathname === "/dashboard" && params.get("stripe")) path = "/dashboard/finance";
    router.replace(path + (params.size ? "?" + params : "") + location.hash);
  }, [router, to, pathname, eventId]);
  return <RequestProgress className="min-h-dvh justify-center" />;
}
