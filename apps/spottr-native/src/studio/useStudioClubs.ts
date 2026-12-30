import { useQuery } from "@tanstack/react-query";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { activeMemberships, ownedVenues, type Account } from "@packages/app-core/venues/domain";
import { accountApi } from "../auth/AuthProvider";

export function useStudioClubs(id: string | undefined, enabled: boolean, creating = false) {
  return useQuery({
    queryKey: ["dashboard", id, "studio-clubs", creating],
    enabled: !!id && enabled,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: !creating,
    queryFn: async ({ signal }) => {
      const account = await accountApi<Account>("/users/me/venues?summary=true", { signal });
      if (!id || account.userId !== id) throw new Error("WRONG_STUDIO_ACCOUNT");
      const key = "club-picker:" + id;
      const preferred = creating ? await AsyncStorage.getItem(key).catch(() => null) : null;
      if (preferred && !signal.aborted) await AsyncStorage.removeItem(key).catch(() => {});
      return {
        account,
        memberships: activeMemberships(account, id),
        venues: ownedVenues(account, id),
        preferred,
      };
    },
  });
}
