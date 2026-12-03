import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import { confirmHomeGenreSave, readHomeGenres, type HomeGenreUpdate } from '@packages/app-core/events/homeGenrePreferences';
import { accountApi, useAuth } from '../auth/AuthProvider';
import { queryClient } from './queries';

const guestKey = 'spottr.home.guest-genres.v1';
const path = '/users/me/home-genres';

export function useHomeGenres(enabled: boolean) {
  const { user, controller, ready } = useAuth('account');
  const key = ['local-home-genres', user?.id ?? 'guest'];
  const query = useQuery({
    queryKey: key,
    enabled: ready && enabled,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      if (user) return readHomeGenres(await accountApi(path, { signal }));
      const raw = await AsyncStorage.getItem(guestKey);
      return readHomeGenres(JSON.parse(raw ?? '[]'));
    },
  });
  const save = async (preferences: HomeGenreUpdate) => {
    const token = controller.getToken();
    const assertSession = () => {
      if (controller.getSnapshot().user?.id !== user?.id || controller.getToken() !== token) throw new Error('HOME_ACCOUNT_CHANGED');
    };
    if (!ready || !query.data || (user && !token)) throw new Error('HOME_ACCOUNT_CHANGED');
    assertSession();
    let confirmed;
    if (user) {
      confirmed = await confirmHomeGenreSave(preferences,
        async () => readHomeGenres(await accountApi(path, { method: 'PUT', token, body: preferences })),
        async () => { assertSession(); return readHomeGenres(await accountApi(path, { token })); });
    } else {
      await AsyncStorage.setItem(guestKey, JSON.stringify(preferences));
      confirmed = preferences;
    }
    assertSession();
    await queryClient.cancelQueries({ queryKey: key });
    assertSession();
    queryClient.setQueryData(key, confirmed);
    return confirmed;
  };
  return { query, save };
}
