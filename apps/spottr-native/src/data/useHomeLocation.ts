import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { canonicalHomeCity, resolveHomePosition } from '@packages/app-core/events/localHome';
import { eventDistanceKm } from '@packages/app-core/events/discoveryFilters';

type Status = 'loading' | 'unknown' | 'denied' | 'unavailable' | 'imprecise' | 'unresolved' | 'confirmed';
type Place = { status: Status; city: string | null; coords: readonly [number, number] | null };
const cityKey = 'spottr.home.city.v1';
const maxAge = 5 * 60_000;

async function locate(allowPrompt: boolean): Promise<Place> {
  const failure = (status: Status): Place => ({ status, city: null, coords: null });
  let lat: number, lon: number, accuracy: number | null;
  if (Platform.OS === 'web') {
    if (!navigator.geolocation) return failure('unavailable');
    let permission: PermissionState | undefined;
    try { permission = (await navigator.permissions.query({ name: 'geolocation' })).state; } catch { /* Safari may omit Permissions. */ }
    if (permission === 'denied') return failure('denied');
    if (!allowPrompt && permission !== 'granted') return failure('unknown');
    try {
      const position = await new Promise<GeolocationPosition>((ok, fail) =>
        navigator.geolocation.getCurrentPosition(ok, fail, { maximumAge: maxAge, timeout: 12_000 }));
      ({ latitude: lat, longitude: lon, accuracy } = position.coords);
    } catch (error) { return failure((error as GeolocationPositionError).code === 1 ? 'denied' : 'unavailable'); }
  } else {
    let permission = await Location.getForegroundPermissionsAsync();
    if (permission.status === 'undetermined' && allowPrompt)
      permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') return failure(permission.status === 'denied' ? 'denied' : 'unknown');
    if (!await Location.hasServicesEnabledAsync()) return failure('unavailable');
    const position = await Location.getLastKnownPositionAsync({ maxAge, requiredAccuracy: 500 })
      ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    ({ latitude: lat, longitude: lon, accuracy } = position.coords);
  }
  const result = resolveHomePosition(lat, lon, accuracy);
  return result.status === 'confirmed'
    ? { status: result.status, city: result.city, coords: [lat, lon] }
    : failure(result.status);
}

export function useHomeLocation(active: boolean) {
  const [place, setPlace] = useState<Place>({ status: 'loading', city: null, coords: null });
  const generation = useRef(0), checked = useRef(0), prompted = useRef(false);
  const persisted = useRef<string | null>(null);
  const remember = useCallback((city: string) => {
    if (persisted.current === city) return;
    persisted.current = city;
    void AsyncStorage.setItem(cityKey, city).catch(() => {});
  }, []);
  const refresh = useCallback(async (explicit = false) => {
    const stamp = ++generation.current;
    checked.current = Date.now();
    setPlace(previous => ({ ...previous, status: 'loading' }));
    const allow = explicit || !prompted.current;
    prompted.current = true;
    const saved = canonicalHomeCity(await AsyncStorage.getItem(cityKey).catch(() => null) ?? '', 'RO');
    if (generation.current !== stamp) return;
    persisted.current ??= saved;
    if (saved) setPlace(previous => previous.city ? previous : { status: 'loading', city: saved, coords: null });
    const result = await locate(allow).catch((): Place => ({ status: 'unavailable', city: null, coords: null }));
    if (generation.current !== stamp) return;
    if (result.city) remember(result.city);
    setPlace(previous => {
      if (result.status === 'confirmed' && previous.status === 'confirmed' && result.city === previous.city &&
        previous.coords && result.coords && eventDistanceKm({ latitude: result.coords[0], longitude: result.coords[1] }, previous.coords) <= .1) return previous;
      return { ...result, city: result.city ?? persisted.current };
    });
  }, [remember]);
  useEffect(() => {
    if (active && Date.now() - checked.current >= maxAge) void refresh();
  }, [active, refresh]);
  useEffect(() => () => { generation.current++; checked.current = 0; }, []);
  const choose = (city: string) => {
    const canonical = canonicalHomeCity(city);
    if (!canonical) return;
    ++generation.current;
    checked.current = Date.now();
    remember(canonical);
    setPlace({ status: 'unknown', city: canonical, coords: null });
  };
  return { ...place, choose, refresh };
}
