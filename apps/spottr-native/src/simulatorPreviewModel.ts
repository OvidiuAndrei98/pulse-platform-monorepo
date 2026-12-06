export type SimulatorPreview = {
  origin: string;
  baseURL: string;
  apiURL: string;
  upstreamOrigin: string;
};

/** Test media must use the same verified connection as the simulator API. */
export function rewriteSimulatorMedia(
  value: unknown,
  preview: SimulatorPreview | undefined,
  depth = 0,
): unknown {
  if (!preview || depth > 16) return value;
  if (typeof value === "string") {
    try {
      const url = new URL(value);
      if (
        url.origin === preview.upstreamOrigin &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        /^\/api\/v1\/media\/(?:events|organizer-updates)\/[a-f0-9-]{36}\/[a-f0-9]{32}\.(?:png|jpg|webp)$/.test(
          url.pathname,
        )
      )
        return preview.baseURL + url.pathname;
    } catch {
      /* Ordinary text is unchanged. */
    }
    return value;
  }
  if (Array.isArray(value))
    return value.map((item) => rewriteSimulatorMedia(item, preview, depth + 1));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        rewriteSimulatorMedia(item, preview, depth + 1),
      ]),
    );
  return value;
}

export function privateSimulatorOrigin(raw: string): string | undefined {
  try {
    const u = new URL(raw),
      host = u.hostname;
    const parts = host.split(".").map(Number);
    const ipv4 =
      parts.length === 4 &&
      parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) &&
      /^\d+\.\d+\.\d+\.\d+$/.test(host);
    const local =
      host === "localhost" ||
      (ipv4 &&
        (parts[0] === 127 ||
          parts[0] === 10 ||
          (parts[0] === 192 && parts[1] === 168) ||
          (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31)));
    if (u.protocol === "http:" && !u.username && !u.password && local)
      return u.origin;
  } catch {
    /* Invalid test configuration stays disabled. */
  }
  return undefined;
}

export function resolveSimulatorPreview(
  enabled: string | undefined,
  capability: string | undefined,
  upstream: string,
  hostUri: string | undefined,
): SimulatorPreview | undefined {
  if (
    enabled !== "1" ||
    !capability ||
    !/^[a-f0-9]{64}$/.test(capability) ||
    !hostUri
  )
    return;
  const upstreamOrigin = privateSimulatorOrigin(upstream);
  if (!upstreamOrigin) return;
  try {
    const u = new URL("http://" + hostUri);
    if (u.username || u.password || u.pathname !== "/" || u.search || u.hash)
      return;
    const local = privateSimulatorOrigin(u.origin);
    const tunnel =
      !u.port &&
      /\.(?:exp\.direct|ngrok\.io|ngrok-free\.app)$/.test(u.hostname);
    if (!local && !tunnel) return;
    const origin = local ?? "https://" + u.host;
    const baseURL = origin + "/__spottr_simulator/" + capability;
    return { origin, baseURL, apiURL: baseURL + "/api/v1", upstreamOrigin };
  } catch {
    return;
  }
}
