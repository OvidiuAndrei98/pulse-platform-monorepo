import { createContext, useContext, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

export const MapPinVisibility = createContext(true);

export function useIosMapPinVisibility() {
  const ios = Platform.OS === 'ios';
  const mapVisible = useContext(MapPinVisibility);
  const [foreground, setForeground] = useState(() => !ios || !AppState.currentState || AppState.currentState === 'active');
  useEffect(() => {
    if (!ios) return;
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => subscription.remove();
  }, [ios]);
  return ios && foreground && mapVisible;
}
