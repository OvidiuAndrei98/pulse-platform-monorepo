"use client";

import { useDataProvider } from "@/core/DataProviderContext";
import { useOrganizerCompany } from "@/features/scanner/useOrganizerCompany";
import { ValidationCompanySetup } from "@/features/scanner/presentation/ValidationCompanySetup";

export default function CompanyPage() {
  const { user, isOrganizer } = useDataProvider();
  if (!user || !isOrganizer) return null;
  return <CompanyContent key={user.properties.id} />;
}

function CompanyContent() {
  const company = useOrganizerCompany();
  return <main className="mx-auto max-w-2xl px-5 pb-[max(32px,var(--native-safe-bottom))] pt-8 sm:px-8">
    <ValidationCompanySetup model={company} />
  </main>;
}
