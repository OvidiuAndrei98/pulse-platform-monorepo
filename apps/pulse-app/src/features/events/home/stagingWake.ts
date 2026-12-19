import { isReady, wakeConfig, type WakeConfig } from "@packages/api-client/staging-wake";

// Match the dedicated wake gateway's allowed origins. An arbitrary preview,
// production site or static Capacitor export must never offer this action.
export function webWakeConfig(origin: string, api: string, apiId?: string, clientId?: string) {
  if (origin !== "https://dev.spottr.ro" && !/^http:\/\/localhost:808[123]$/.test(origin)) return null;
  const config = wakeConfig(api, api, apiId, clientId);
  return config && { ...config, health: origin + "/_spottr/staging-health" };
}

export function gatewayUnavailable(error: unknown) {
  if (!error || typeof error !== "object" || !("status" in error)) return false;
  return error.status === 502 || error.status === 503;
}

// A CORS failure and a disconnected browser can both produce TypeError.
// Require a readable gateway status from Next before showing the operator UI.
export async function confirmGatewayFailure(config: WakeConfig, signal: AbortSignal) {
  const request = new AbortController();
  const cancel = () => request.abort();
  if (signal.aborted) return false;
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 5000);
  try {
    const response = await fetch(config.health, {
      credentials: "omit", cache: "no-store", redirect: "error", signal: request.signal,
    });
    return !request.signal.aborted && gatewayUnavailable(response);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}

// A foreground check may be resumed or repeated. Never repeat the start POST.
export function watchHealth(config: WakeConfig, deadline: number, done: (healthy: boolean) => void) {
  const controller = new AbortController();
  let next: ReturnType<typeof setTimeout>;
  const timeout = setTimeout(() => finish(false), Math.max(0, deadline - Date.now()));
  function stop() {
    controller.abort();
    clearTimeout(timeout);
    clearTimeout(next);
  }
  function finish(healthy: boolean) {
    if (controller.signal.aborted) return;
    stop();
    done(healthy);
  }
  async function check() {
    if (Date.now() >= deadline) return finish(false);
    const healthy = await isReady(config, controller.signal);
    if (controller.signal.aborted) return;
    if (healthy) finish(true);
    else next = setTimeout(check, 5000);
  }
  void check();
  return stop;
}
