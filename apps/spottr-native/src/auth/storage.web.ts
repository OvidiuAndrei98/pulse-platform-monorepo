import type { SessionStorage } from "./session";
import { sessionStorageKey as key } from './storageKey';
export const sessionStorage: SessionStorage = {
  read: async () => localStorage.getItem(key),
  write: async (value) => {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  },
};
