import { StudioRedirect } from "../../components/StudioRedirect";

export function generateStaticParams() {
  return [{ eventId: "mobile" }];
}

export default function OrganizerEvent() {
  return <StudioRedirect to="/studio/event" />;
}
