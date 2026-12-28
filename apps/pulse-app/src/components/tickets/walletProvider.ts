export type Provider = "apple" | "google";

export function walletProvider(available: readonly Provider[], platform: string, agent: string, appleBadge?: string) {
  const apple = platform === "ios" || platform === "web" && /iPhone|iPod|Macintosh/i.test(agent);
  if (apple && available.includes("apple") && appleBadge && /^\/(?!\/)[\w/.-]+\.svg$/.test(appleBadge)) {
    return "apple";
  }
  if (available.includes("google") && platform !== "ios" && !/iPhone|iPod|iPad/i.test(agent)) return "google";
}

// Feed only an approved provider endpoint to the browser. The URL is a
// short-lived credential: never persist it, put it in analytics or prefetch it.
export function walletDestination(provider: Provider, value: string, apiRoot: string) {
  const target = new URL(value);
  if (target.protocol !== "https:" || target.username || target.password || target.hash) throw new Error("INVALID_WALLET_URL");
  const valid = provider === "google" ?
    target.origin === "https://pay.google.com" && !target.search && /^\/gp\/v\/save\/[A-Za-z0-9._-]+$/.test(target.pathname) :
    target.origin === new URL(apiRoot).origin && target.pathname === "/api/v1/wallet/download" &&
      target.searchParams.size === 1 && target.searchParams.get("token");
  if (!valid) throw new Error("INVALID_WALLET_URL");
  return target.href;
}
