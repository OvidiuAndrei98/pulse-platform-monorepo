import { Suspense } from "react";
import { StudioEvents } from "@/features/studio/StudioEvents";
import { RequestProgress } from "@/components/ui/RequestFeedback";

export default function Page() {
  return <Suspense fallback={<RequestProgress />}><StudioEvents /></Suspense>;
}
