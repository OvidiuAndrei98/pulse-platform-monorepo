import { Suspense } from "react";
import { StudioEdition } from "@/features/studio/StudioEdition";
import { RequestProgress } from "@/components/ui/RequestFeedback";

export default function Page() {
  return <Suspense fallback={<RequestProgress />}><StudioEdition /></Suspense>;
}
