import type { ReactNode } from "react";
import { Suspense } from "react";
import { RequestProgress } from "@/components/ui/RequestFeedback";

export default function EventAliasLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RequestProgress />}>{children}</Suspense>;
}
