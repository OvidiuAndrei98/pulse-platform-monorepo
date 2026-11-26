// Explicit isolated-test adapter. Its upstream must remain private and prove
// its identity, including when Expo transports it through a test tunnel.
// An ordinary Spottr session/build continues to use Stripe.
import { REMOTE_API_URL } from '../config.shared';
import { ApiError } from '../data/http';
import { isEventId } from '../data/events';
import type { CheckoutSession } from './data';
import { simulatorPreview } from '../simulatorPreview';
import { privateSimulatorOrigin } from '../simulatorPreviewModel';

const upstreamOrigin = process.env.EXPO_PUBLIC_SPOTTR_SIMULATOR === '1' ? privateSimulatorOrigin(REMOTE_API_URL) : undefined;
export const simulatorPaymentOrigin = upstreamOrigin ? simulatorPreview?.origin ?? upstreamOrigin : undefined;
export async function verifySimulatorPaymentEnvironment() {
  if (!simulatorPaymentOrigin) throw new ApiError(0, 'INVALID_RESPONSE');
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 5000);
  try {
    const response = await fetch((simulatorPreview?.baseURL ?? simulatorPaymentOrigin) + '/__simulation/identity', { signal: abort.signal });
    const identity = await response.json();
    if (!response.ok || identity.environment !== 'spottr-isolated-night-simulator-v1' || identity.paymentMode !== 'isolated-simulator') throw new ApiError(0, 'INVALID_RESPONSE');
  } finally { clearTimeout(timer); }
}
export function parseSimulatorCheckout(raw: unknown): CheckoutSession {
  const row = raw as Partial<CheckoutSession> | null;
  if (!simulatorPaymentOrigin || !row || !isEventId(row.orderId) || typeof row.sessionId !== 'string' || !/^cs_test_sim_[a-f0-9]{32}$/.test(row.sessionId) || typeof row.checkoutUrl !== 'string') throw new ApiError(0, 'INVALID_RESPONSE');
  const url = new URL(row.checkoutUrl);
  if (url.origin !== upstreamOrigin || url.username || url.password || url.pathname !== '/__simulation/payment/' + row.sessionId || !/^[a-f0-9]{64}$/.test(url.searchParams.get('cap') ?? '')) throw new ApiError(0, 'INVALID_RESPONSE');
  const checkoutUrl = simulatorPreview ? simulatorPreview.baseURL + url.pathname + url.search + '&native=1' : row.checkoutUrl;
  return { orderId: row.orderId, sessionId: row.sessionId, checkoutUrl };
}
