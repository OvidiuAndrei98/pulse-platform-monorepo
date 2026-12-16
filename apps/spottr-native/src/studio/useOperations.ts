import {useQuery} from "@tanstack/react-query";
import {Platform} from "react-native";
import type {SummaryPhase} from "@packages/app-core/studio/liveSummary";
import {studioOperationsPath,type StudioOperations} from "@packages/app-core/studio/operations";
import {operationsQuery,operationsSnapshot,type OperationsView} from "@packages/app-core/studio/scanReport";
import {useAuth,accountApi} from "../auth/AuthProvider";
import {ApiError} from "../data/http";
import {useDashboardPolling} from "../dashboard/useDashboardPolling";

export function accessLost(error: unknown) {
 return error instanceof ApiError && [401,403,404].includes(error.status);
}
export function useOperations(id:string|undefined,enabled:boolean,live:boolean,view?:OperationsView,phase?:SummaryPhase){
 const {user}=useAuth("account");
 const queryKey = ["studio-operations",user?.id,user?.role,id];
 // A completed summary must not reuse the pre-opening totals for the same edition.
 const scope = phase === "completed" ? phase : view;
 const query=useQuery({
   queryKey:scope ? [...queryKey,scope] : queryKey,enabled:enabled&&!!id,
   refetchOnWindowFocus:live&&view==="summary"?"always":true,
   staleTime:phase === "upcoming" || phase === "completed" ? 0 : 10000,retry:(attempt,error)=>!accessLost(error)&&attempt<1,
   queryFn:async({signal})=>{
     const report = operationsQuery(view);
     const params = report ? "?" + new URLSearchParams({ ...report, entryMinutes: String(report.entryMinutes) }) : "";
     const result=await accountApi<StudioOperations>(studioOperationsPath(id!)+params,{signal});
     if(result.eventId!==id)throw new Error("WRONG_STUDIO_EDITION");
     return operationsSnapshot(result, view);
   }
 });
 // Metro can still be running with the previous route allowlist. Only this
 // specific proxy response means the request never reached the organizer API.
 const missing = query.error instanceof ApiError && (
   query.error.status === 404 ||
   (Platform.OS === "web" && query.error.status === 403 &&
     query.error.code === "This endpoint is not available in the preview proxy.")
 );
 const denied = accessLost(query.error) && !missing;
 useDashboardPolling(query.refetch,enabled&&!!id&&live&&!missing&&!denied,15000);
 return {data:accessLost(query.error)?undefined:query.data, missing,refetch:query.refetch,isError:query.isError,isPending:query.isPending, denied};
}
