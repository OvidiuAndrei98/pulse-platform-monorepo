import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import { accountApi, useAuth } from '../auth/AuthProvider';
import { queryClient } from './queries';

const guestKey = 'spottr.home.guest-genres.v1';
function parse(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every(id => typeof id === 'string')) throw new Error('INVALID_HOME_GENRES');
  return value;
}

export function useHomeGenres(enabled: boolean) {
  const { user, controller, ready } = useAuth('account');
  const key = ['local-home-genres', user?.id ?? 'guest'];
  const query = useQuery({
    queryKey: key,
    enabled: ready && enabled,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      if (user) return parse((await accountApi<{ genres: unknown }>('/users/me/home-genres', { signal })).genres);
      const raw = await AsyncStorage.getItem(guestKey);
      return raw ? parse(JSON.parse(raw)) : [];
    },
  });
  const save = async (genres: string[]) => {
    if (!ready || query.data === undefined || controller.getSnapshot().user?.id !== user?.id) throw new Error('HOME_ACCOUNT_CHANGED');
    let confirmed: string[];
    if (user) {
      const token = controller.getToken();
      if (!token) throw new Error('HOME_ACCOUNT_CHANGED');
      const result = await accountApi<{ genres: unknown }>('/users/me/home-genres', {
        method: 'PUT', token, body: { genres },
      });
      confirmed = parse(result.genres);
      if (confirmed.length !== genres.length || confirmed.some((value, index) => value !== genres[index]))
        throw new Error('UNCONFIRMED_HOME_GENRES');
    } else {
      await AsyncStorage.setItem(guestKey, JSON.stringify(genres));
      confirmed = genres;
    }
    if (controller.getSnapshot().user?.id !== user?.id) return;
    await queryClient.cancelQueries({ queryKey: key });
    if (controller.getSnapshot().user?.id === user?.id) queryClient.setQueryData(key, confirmed);
  };
  return { query, save };
}
