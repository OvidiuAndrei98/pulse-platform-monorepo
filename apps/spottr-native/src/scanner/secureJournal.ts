import AsyncStorage from '@react-native-async-storage/async-storage';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { ScannerStorage } from './offline';

const keyName = 'spottr.scanner.journal.v3';
let opening: Promise<AESEncryptionKey> | undefined;
async function loadKey() {
  const prior = await SecureStore.getItemAsync(keyName);
  if (prior) return AESEncryptionKey.import(prior,'base64');
  const key = await AESEncryptionKey.generate();
  await SecureStore.setItemAsync(keyName, await key.encoded('base64'), {keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
  return key;
}
function journalKey() {
  return opening ??= loadKey().catch(error=>{opening=undefined;throw error;});
}

// Publish a single pointer after all immutable chunks are durable. Binding
// every chunk to its scope also rejects stale or swapped storage records.
const chunkSize = 400000;
export const secureJournal: ScannerStorage = {
  getAllKeys: () => AsyncStorage.getAllKeys(),
  async removeItem(key) {
    const previous = await AsyncStorage.getItem(key);
    await AsyncStorage.removeItem(key);
    if (!previous?.startsWith('sealed:')) return;
    const [,generation,count] = previous.split(':');
    if (Number(count) <= 1024) for (let i=0; i<Number(count); i++)
      await AsyncStorage.removeItem(key+':'+generation+':'+i);
  },
  async getItem(key) {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return raw;
    if (!raw.startsWith('sealed:')) {
      // Read legacy journals in place. The next write migrates them.
      return raw;
    }
    const [_, generation, count] = raw.split(':');
    if (!generation || !Number.isSafeInteger(Number(count)) || +count! < 1 || +count! > 1024) throw new Error('OFFLINE_STORAGE_CORRUPT');
    const master=await journalKey();
    let result='';
    for (let i=0;i<Number(count);i++) {
      const part=key+':'+generation+':'+i;
      const sealed=await AsyncStorage.getItem(part);
      if (!sealed) throw new Error('OFFLINE_STORAGE_CORRUPT');
      const plain=await aesDecryptAsync(AESSealedData.fromCombined(sealed),master);
      const [scope,value]=JSON.parse(new TextDecoder().decode(plain));
      if (scope!==part || typeof value!=='string') throw new Error('OFFLINE_STORAGE_CORRUPT');
      result+=value;
    }
    return result;
  },
  async setItem(key,value) {
    const master=await journalKey(), generation=randomUUID(), count=Math.ceil(value.length/chunkSize);
    const previous=await AsyncStorage.getItem(key);
    for(let i=0;i<count;i++){
      const part=key+':'+generation+':'+i;
      const bytes=new TextEncoder().encode(JSON.stringify([part,value.slice(i*chunkSize,(i+1)*chunkSize)]));
      const encrypted=await aesEncryptAsync(bytes,master);
      await AsyncStorage.setItem(part,await encrypted.combined('base64'));
    }
    await AsyncStorage.setItem(key,'sealed:'+generation+':'+count);
    if (previous?.startsWith('sealed:')) {
      const [,old,n]=previous.split(':');
      if (Number(n)<=1024) for(let i=0;i<Number(n);i++) await AsyncStorage.removeItem(key+':'+old+':'+i).catch(()=>{});
    }
  },
};
