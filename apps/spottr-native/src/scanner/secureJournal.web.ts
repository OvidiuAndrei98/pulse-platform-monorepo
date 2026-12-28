import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ScannerStorage } from './offline';

let dbPromise: Promise<IDBDatabase> | undefined;
function database() {
  return dbPromise ??= new Promise<IDBDatabase>((resolve,reject)=>{
    const request = indexedDB.open('spottr-entry-journal',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('records');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}
async function request<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>) {
  const db=await database();
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction('records',mode);
    const op=run(tx.objectStore('records'));
    tx.oncomplete=()=>resolve(op.result);
    tx.onabort=()=>reject(tx.error);
  });
}
async function keyForJournal() {
  const key:CryptoKey|undefined=await request('readonly',s=>s.get('key'));
  if(key) return key;
  const fresh=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  try { await request('readwrite',s=>s.add(fresh,'key')); return fresh; }
  catch { return request<CryptoKey>('readonly',s=>s.get('key')); }
}
export const secureJournal: ScannerStorage = {
  async removeItem(key) {
    await request('readwrite',s=>s.delete(key));
    await AsyncStorage.removeItem(key);
  },
  async getAllKeys() {
    const keys=await request('readonly',s=>s.getAllKeys());
    return [...new Set([...(await AsyncStorage.getAllKeys()),...keys.map(String)])];
  },
  async getItem(key){
    const row=await request('readonly',s=>s.get(key));
    if(!row) return AsyncStorage.getItem(key);
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:new TextEncoder().encode(key)},await keyForJournal(),row.data);
    return new TextDecoder().decode(bytes);
  },
  async setItem(key,value){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(key)},await keyForJournal(),new TextEncoder().encode(value));
    await request('readwrite',s=>s.put({iv,data},key));
    await AsyncStorage.removeItem(key).catch(()=>{});
  },
};
