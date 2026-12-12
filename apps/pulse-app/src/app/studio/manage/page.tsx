import { Suspense } from "react";
import { StudioManage } from "@/features/studio/StudioManage";
import { RequestProgress } from "@/components/ui/RequestFeedback";

export default function Page() {
  return <Suspense fallback={<RequestProgress />}><StudioManage /></Suspense>;
}
