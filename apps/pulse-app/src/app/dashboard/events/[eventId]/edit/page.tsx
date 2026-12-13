import { StudioRedirect } from "../../../components/StudioRedirect";

export function generateStaticParams() {
  return [{ eventId: "mobile" }];
}

export default function EditEvent() {
  return <StudioRedirect to="/studio/editor" />;
}
