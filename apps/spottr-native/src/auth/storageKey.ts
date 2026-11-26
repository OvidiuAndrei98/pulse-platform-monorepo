// The simulator must not read/delete the regular app's saved login in Expo Go.
export const sessionStorageKey = process.env.EXPO_PUBLIC_SPOTTR_SIMULATOR === '1'
  ? 'spottr-native.simulator.session.v1'
  : 'spottr-native.session.v1';
