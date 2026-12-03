type Store = "localStorage" | "sessionStorage";
const temporary = new Map<string, string>();

export function readHomeValue(key: string, store: Store = "sessionStorage") {
  try { return window[store].getItem(key) ?? temporary.get(key) ?? null; }
  catch { return temporary.get(key) ?? null; }
}

export function rememberHomeValue(key: string, value: string, store: Store = "sessionStorage") {
  try { window[store].setItem(key, value); }
  catch { temporary.set(key, value); }
}

