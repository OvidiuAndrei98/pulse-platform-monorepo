import { CameraAdmissionGate } from '@packages/app-core/tickets/scanner';
import { ApiError } from '../data/http';
import { manualEntryCode } from '@packages/app-core/tickets/wallet';
import { isConnectivityError, ticketCode, type ValidationResult } from './data';
import type { createOfflineScanner, OfflineResult } from './offline';

export type Admission = ValidationResult | OfflineResult | { status: "wrong_event" } | { status: "invalid"; reason?: string };
export function isWrongEdition(error: unknown) {
  return error instanceof ApiError && error.status === 404 && error.code === "TICKET_WRONG_EVENT";
}
export type ScanSource = 'camera' | 'manual';

export class AdmissionGate extends CameraAdmissionGate {
  async run(value: string, work: () => Promise<Admission>, source: ScanSource = 'manual', continuous = true) {
    if (!this.begin(value, source)) return;
    let autoResume = false;
    try {
      const result = await work();
      autoResume = continuous && source === 'camera' && result.status === 'valid' && !result.replayed;
      return result;
    } finally {
      this.finish(autoResume);
    }
  }
}

export async function admitTicket({ userId, eventId, hash, offline, store, validate, validateManual, sync, isOffline, reconcile, attemptId, onlineOnly, onStorageFailure }: {
  userId: string; eventId: string; hash: string; offline: boolean; attemptId?: string;
  store: ReturnType<typeof createOfflineScanner>;
  validate: (hash: string, operationId: string) => Promise<ValidationResult>;
  validateManual?: (code: string, operationId: string) => Promise<ValidationResult>;
  sync: () => Promise<unknown>;
  isOffline?: () => Promise<boolean>;
  reconcile?: boolean;
  onlineOnly?: boolean;
  onStorageFailure?():void;
}): Promise<Admission> {
  if (onlineOnly) {
    // Chosen before dispatch. Never change mode in response to a failed
    // journal write, a sync failure or a timeout on an existing attempt.
    if (!attemptId || offline || await isOffline?.()) throw new Error("SCANNER_ONLINE_ONLY");
    const short = validateManual && manualEntryCode(hash);
    if (short && validateManual) return validateManual(short, attemptId);
    return validate(ticketCode(hash), attemptId);
  }
  async function submit(value: string, check: typeof validate, manual = false) {
    const attempt = await store.beginOnline(userId, eventId, value, attemptId, manual).catch(error=>{
      if (!onStorageFailure) throw error;
      onStorageFailure();
      throw new Error("SCANNER_STORAGE_UNAVAILABLE");
    });
    try {
      const result = await check(value, attempt.id);
      await store.rememberOnline(userId, eventId, manual ? undefined : value, result, attempt.key);
      return result;
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 403) await store.revoke(userId, eventId);
        if ([400,404,409,422].includes(error.status) || error.status===429 && !reconcile)
          await store.finishRejected(userId, eventId, attempt);
      }
      // Never retry locally after dispatch. The POST may already be committed.
      throw error;
    }
  }
  const code = validateManual && manualEntryCode(hash);
  if (code && validateManual) {
    if (offline || await isOffline?.()) throw new Error('MANUAL_ONLINE_ONLY');
    if (!reconcile) await sync();
    return submit(code, validateManual, true);
  }
  const normalized = ticketCode(hash);
  if (reconcile) {
    if (offline || await isOffline?.()) throw new Error('RECONCILE_ONLINE_ONLY');
    return submit(normalized, validate);
  }
  if (offline || await isOffline?.()) return store.scan(userId, eventId, normalized);
  try { await sync(); } // Persist queued admissions before revalidating an offline ticket online.
  catch (error) {
    // No validation POST has started yet. Pending scan IDs remain idempotent
    // even when their sync response was lost; a new ticket can still be local.
    if (isConnectivityError(error)) return store.scan(userId, eventId, normalized);
    throw error;
  }
  if (await isOffline?.()) return store.scan(userId, eventId, normalized);
  return submit(normalized, validate);
}
