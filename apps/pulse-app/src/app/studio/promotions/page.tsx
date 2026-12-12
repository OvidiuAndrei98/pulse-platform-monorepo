import { Suspense } from "react";
import { StudioPromotions } from "@/features/studio/StudioPromotions";
import { RequestProgress } from "@/components/ui/RequestFeedback";

export default function Page() {
  return <Suspense fallback={<RequestProgress />}><StudioPromotions /></Suspense>;
}
