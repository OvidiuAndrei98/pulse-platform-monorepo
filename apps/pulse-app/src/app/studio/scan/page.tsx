import { Suspense } from "react";
import { StudioEntry } from "@/features/studio/StudioEntry";

export default function Page() {
  return <Suspense fallback={null}><StudioEntry /></Suspense>;
}
