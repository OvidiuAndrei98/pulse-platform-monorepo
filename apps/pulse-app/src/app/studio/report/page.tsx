import { Suspense } from "react";
import { StudioReport } from "@/features/studio/StudioReport";
import { RequestProgress } from "@/components/ui/RequestFeedback";

export default function Page() {
  return <Suspense fallback={<RequestProgress />}><StudioReport /></Suspense>;
}
