import { useQuery } from "@tanstack/react-query";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { eventPath } from "../dashboard/data";
import type { Cancellation } from "./FlowManage";

export function useStudioCancellation(id: string, draft: boolean, active: boolean) {
  const { user } = useAuth("account");
  const path = eventPath(id) + "/cancellation-request";
  const request = useQuery({
    queryKey: ["dashboard", user?.id, path],
    enabled: active && !draft,
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) => (await accountApi<Cancellation | null>(path, { signal })) ?? null,
  });
  const ongoing = !!request.data && ["pending", "refunding", "failed"].includes(request.data.status);
  // A background check can keep the last confirmed layout, but must still block changes.
  const readOnly = ongoing || (!draft && !request.isSuccess);
  const rechecking = !draft && !readOnly && request.fetchStatus !== "idle";
  return { request, blocked: readOnly || rechecking, rechecking };
}
