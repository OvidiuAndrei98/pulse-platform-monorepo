import { useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { focusManager } from '@tanstack/react-query';

/** Poll only the visible workspace without subscribing its UI to focus state. */
export function useDashboardPolling(refetch: (options: { cancelRefetch: boolean }) => Promise<unknown>, enabled: boolean, interval?: number) {
  useFocusEffect(useCallback(() => {
    if (!enabled || interval === undefined || !Number.isFinite(interval) || interval <= 0) return;
    let busy = false, retryAfter = 0, failures = 0;
    const timer = setInterval(async () => {
      const started = Date.now();
      if (busy || started < retryAfter || !focusManager.isFocused() ||
          (typeof document !== "undefined" && document.hidden) ||
          (typeof navigator !== "undefined" && navigator.onLine === false)) return;
      busy = true;
      try {
        const result = await refetch({ cancelRefetch: false });
        failures = result && typeof result === "object" && "isError" in result && result.isError ? failures + 1 : 0;
      } catch {
        failures++;
      } finally {
        busy = false;
        retryAfter = failures ? started + Math.min(120_000, interval * 2 ** failures) : 0;
      }
    }, interval);
    return () => clearInterval(timer);
  }, [enabled, interval, refetch]));
}
