"use client";

import { usePathname } from "next/navigation";
import { StudioWorkspace } from "./StudioWorkspace";
import { studioFinancialSection } from "./studioAccountLink";

// Existing deep links and payment provider callbacks use /dashboard.
export function StudioAccountPage({ children }: { children: React.ReactNode }) {
  const section = studioFinancialSection(usePathname());
  return section ? <StudioWorkspace>{children}</StudioWorkspace> : children;
}
