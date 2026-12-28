import { secureJournal } from './secureJournal';
import { randomUUID, digestStringAsync, CryptoDigestAlgorithm } from 'expo-crypto';
import { Platform } from 'react-native';
import { accountApi } from '../auth/AuthProvider';
import { createScannerApi } from './data';
import { createOfflineScanner, serialLock, type Exclusive } from './offline';

const localLock = serialLock();
const exclusive: Exclusive = async (key, task) => {
  if (Platform.OS !== 'web') return localLock(key, task);
  // Serialize the read / admit / write cycle across browser tabs.
  const locks = globalThis.navigator?.locks;
  if (!locks) return Promise.reject(new Error('OFFLINE_LOCK_UNAVAILABLE'));
  return locks.request(key, task);
};
export const offlineScanner = createOfflineScanner(secureJournal, randomUUID, Date.now, exclusive, value=>digestStringAsync(CryptoDigestAlgorithm.SHA256,value));
export const scannerApi = createScannerApi(accountApi);
