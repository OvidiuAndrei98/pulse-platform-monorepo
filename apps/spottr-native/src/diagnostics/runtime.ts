import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { requireOptionalNativeModule } from 'expo';
import * as Application from 'expo-application';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { AppState, Platform } from "react-native";
import { API_URL } from "../config";
import { REMOTE_API_URL } from "../config.shared";
import { safeVersion, type ErrorReport } from "@packages/app-core/diagnostics/report";
import { createErrorReporter } from "./reporter";
import { bindHandledReporting } from './handled';
import { diagnosticVersions } from './metadata';
import { installBrowserErrorReporting } from './browserErrors';
import { createNativeCrashReporting, type NativeCrashBridge } from './nativeCrashReporting';

const enabled =
  process.env.EXPO_PUBLIC_DIAGNOSTICS_ENABLED === "true" ||
  (!__DEV__ && process.env.EXPO_PUBLIC_DIAGNOSTICS_ENABLED !== "false");
export const diagnosticsEnabled = enabled;
const key = "spottr-native:diagnostics:v1:" + REMOTE_API_URL;
async function sendReport(report: ErrorReport, cancellation?: AbortSignal) {
  const abort = new AbortController();
  const cancel = () => abort.abort();
  if (cancellation?.aborted) cancel();
  else cancellation?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 5000);
  try {
    // No bearer token, user ID, cookies, request body, raw message or URL.
    const response = await fetch(API_URL + '/diagnostics/errors', {
      method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report), signal: abort.signal,
    });
    const retryAfter = Number(response.headers.get('Retry-After') ?? 0);
    return { status: response.status, retryAfter: Number.isFinite(retryAfter) ? retryAfter : 0 };
  } finally {
    clearTimeout(timer);
    cancellation?.removeEventListener('abort', cancel);
  }
}

const crashBridge = Platform.OS === 'ios' && process.env.EXPO_PUBLIC_DIAGNOSTICS_ENABLED !== 'false'
  ? requireOptionalNativeModule<Omit<NativeCrashBridge, 'getEnabled'> & { getEnabled(scope: string): Promise<boolean> }>('SpottrNativeCrashes') : null;
// An explicit per-device opt-in is required even in Release. Test builds may
// opt in too, independently of the automatic JS error reporter.
export const nativeCrashReporting = crashBridge ? createNativeCrashReporting({
  getEnabled: async () => crashBridge.getEnabled(await digestStringAsync(CryptoDigestAlgorithm.SHA256, REMOTE_API_URL)),
  setEnabled: value => crashBridge.setEnabled(value),
  readPending: () => crashBridge.readPending(),
  acknowledge: id => crashBridge.acknowledge(id),
}, sendReport) : undefined;
const reporter = enabled
  ? createErrorReporter({
      storage: {
        read: () => AsyncStorage.getItem(key),
        write: (value) => AsyncStorage.setItem(key, value),
      },
      id: randomUUID,
      metadata: {
        platform:
          Platform.OS === "ios"
            ? "ios"
            : Platform.OS === "android"
              ? "android"
              : "web",
        ...diagnosticVersions(Application, Constants.expoConfig, Platform.OS, Constants.expoGoConfig != null),
        osVersion: safeVersion(String(Platform.Version ?? "unknown")),
      },
      send: sendReport,
    })
  : undefined;
bindHandledReporting(reporter ? (error, detail) => { void reporter.capture(error, false, false, detail); } : undefined);
export const captureAppError = (
  error: unknown,
  fatal = false,
  render = false,
) => {
  void reporter?.capture(error, fatal, render);
};
export const diagnosticScreen = (screen: unknown) =>
  reporter?.setScreen(screen);

type ErrorUtils = {
  getGlobalHandler(): (error: Error, fatal?: boolean) => void;
  setGlobalHandler(handler: (error: Error, fatal?: boolean) => void): void;
};
let installed = false;
export function installErrorReporting() {
  if (installed || (!reporter && !nativeCrashReporting)) return;
  installed = true;
  if (reporter && Platform.OS === "web") {
    installBrowserErrorReporting(window, captureAppError);
  } else if (reporter) {
    const utils = (globalThis as unknown as { ErrorUtils?: ErrorUtils })
      .ErrorUtils;
    if (utils) {
      const previous = utils.getGlobalHandler();
      utils.setGlobalHandler((error, fatal) => {
        captureAppError(error, !!fatal);
        previous(error, fatal);
      });
    }
  }
  void reporter?.flush();
  void nativeCrashReporting?.initialize();
  const refresh = () => { void reporter?.flush(); void nativeCrashReporting?.flush(); };
  AppState.addEventListener("change", (state) => {
    if (state === 'active') {
      void nativeCrashReporting?.initialize();
      refresh();
    }
  });
  setInterval(() => {
    if (AppState.currentState === 'active') refresh();
  }, 30000);
}
installErrorReporting();
