"use client";

import { Suspense, useEffect, useState } from "react";
import { StudioEntry } from "@/features/studio/StudioEntry";
import { isNativePlatform } from "@/lib/native/platform";
import { StudioRedirect } from "../components/StudioRedirect";

export default function TicketValidationPage() {
  const [redirect, route] = useState<boolean>();
  useEffect(() => {
    // Older exported and cached shells might not have a Studio route asset.
    route(!isNativePlatform() && navigator.onLine);
  }, []);
  if (redirect === undefined) return null;
  if (redirect) return <StudioRedirect to="/studio/scan" />;
  return <Suspense fallback={null}><StudioEntry /></Suspense>;
}
