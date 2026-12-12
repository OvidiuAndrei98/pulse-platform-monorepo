import { Suspense } from "react";
import { StudioTeam } from "@/features/studio/StudioTeam";
import { RequestProgress } from "@/components/ui/RequestFeedback";

export default function Page() {
  return <Suspense fallback={<RequestProgress />}><StudioTeam /></Suspense>;
}
