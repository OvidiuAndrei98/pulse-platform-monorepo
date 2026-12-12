import {useQuery} from "@tanstack/react-query";
import {studioOperationsPath,studioScanChart,type StudioOperations} from "@packages/app-core/studio/operations";
import {useAuth,accountApi} from "../auth/AuthProvider";
import {ApiError} from "../data/http";
import {useDashboardPolling} from "../dashboard/useDashboardPolling";

export function accessLost(error: unknown) {
 return error instanceof ApiError && [401,403,404].includes(error.status);
}
export function useOperations(id:string|undefined,enabled:boolean,live:boolean){
 const {user}=useAuth("account");
 const query=useQuery({
   queryKey:["studio-operations",user?.id,user?.role,id],enabled:enabled&&!!id,
   staleTime:10000,retry:(attempt,error)=>!accessLost(error)&&attempt<1,
   queryFn:async({signal})=>{
     const result=await accountApi<StudioOperations>(studioOperationsPath(id!),{signal});
     if(result.eventId!==id)throw new Error("WRONG_STUDIO_EDITION");
     studioScanChart(result);
     return result;
   }
 });
 useDashboardPolling(query.refetch,enabled&&!!id&&live,15000);
 const denied=accessLost(query.error);
 return {data:denied?undefined:query.data,refetch:query.refetch,isError:query.isError,isPending:query.isPending, denied};
}
