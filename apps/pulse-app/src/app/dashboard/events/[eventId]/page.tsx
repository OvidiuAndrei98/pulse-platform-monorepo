import EventSummary from "./EventSummary";

export function generateStaticParams() {
  return [{ eventId: "mobile" }];
}

export default function DashboardEventPage() {
  return <EventSummary />;
}
