export type Provider = "apple" | "google";

export function walletProvider(platform:string, available:readonly Provider[] | undefined, appleAvailable:boolean):Provider | undefined {
  if (platform === "ios" && appleAvailable && available?.includes("apple")) return "apple";
  if ((platform === "android" || platform === "web") && available?.includes("google")) return "google";
}

// The response contains a short-lived credential. Never persist, log, or open a
// generic URL supplied by the API in a privileged browser context.
export function walletLink(reply:unknown, provider:Provider, apiBase:string) {
  if (!reply || typeof reply !== "object" || !("url" in reply) || typeof reply.url !== "string") return;
  try {
    const url = new URL(reply.url);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) return;
    if (provider === "apple") {
      const expected = new URL(apiBase.replace(/\/$/,"") + "/wallet/download");
      if (url.origin !== expected.origin || url.pathname !== expected.pathname ||
          !/^\?token=[A-Za-z0-9._-]+$/.test(url.search)) return;
    } else if (url.origin !== "https://pay.google.com" || url.search ||
        !/^\/gp\/v\/save\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(url.pathname)) return;
    return url.href;
  } catch { return; }
}

// react-native-qrcode-svg expands the viewBox by quietZone on every side.
// Even the smallest QR has a 21-module matrix.
export const qrMargin = (size:number) => Math.ceil(4 * size / 21);
