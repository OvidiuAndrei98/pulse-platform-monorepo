import { Suspense } from "react";
import { StudioEditor } from "@/features/studio/StudioEditor";
import { RequestProgress } from "@/components/ui/RequestFeedback";

export default function Page() {
  return <Suspense fallback={<RequestProgress />}><StudioEditor /></Suspense>;
}
