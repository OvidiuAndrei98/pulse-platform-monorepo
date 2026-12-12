import DashboardEventPageClient from "../DashboardEventPageClient";

export function generateStaticParams() {
  return [{ eventId: "mobile" }];
}

export default function EditEventPage() {
  return <DashboardEventPageClient />;
}
