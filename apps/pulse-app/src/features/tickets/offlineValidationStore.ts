import { DBSchema, openDB } from "idb";

export type OfflineTicketSnapshot = {
  kind?: "ticket" | "invitation";
  windows?: {startsAt:string; endsAt:string}[];
  ticketId: string;
  validationHash: string;
  ticketType: string;
};

export type OfflineValidationSnapshot = {
  invitationCount?:number; formatVersion?:number; deviceId?:string; gate?:number; gates?:number;
  snapshotId: string;
  eventId: string;
  eventTitle: string;
  generatedAt: string;
  expiresAt: string;
  ticketCount: number;
  tickets: OfflineTicketSnapshot[];
};

export type OfflineValidationEvent = {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  status: string;
  locationName: string;
  canManage: boolean;
};

export type OfflineScanStatus =
  | "pending"
  | "synced"
  | "conflict";

export type OfflineTicketScan = {
  clientScanId: string;
  cacheKey: string;
  eventId: string;
  snapshotId: string;
  deviceId: string;
  validationHash: string;
  ticketId: string;
  ticketType: string;
  scannedAt: string;
  syncStatus: OfflineScanStatus;
  serverStatus?: "accepted" | "already_validated" | "invalid" | "wrong_event";
  reason?: "revoked" | "attempt_mismatch";
};

type StoredSnapshot = OfflineValidationSnapshot & {
  cacheKey: string;
  userId: string;
  event?: OfflineValidationEvent;
};

type OfflineValidationDb = DBSchema & {
  entries: {
    key: [string, string];
    value: OfflineTicketSnapshot & { cacheKey:string };
    indexes: { scope: string; ticket: [string,string] };
  };
  snapshots: {
    key: string;
    value: StoredSnapshot;
  };
  scans: {
    key: string;
    value: OfflineTicketScan;
    indexes: {
      "by-cache-key": string;
      "by-cache-hash": [string, string];
      "by-cache-status": [string, OfflineScanStatus];
    };
  };
  meta: {
    key: string;
    value: string;
  };
};

const DB_NAME = "glow-offline-ticket-validation";
const DB_VERSION = 2;

function cacheKey(userId: string, eventId: string) {
  return `${userId}:${eventId}`;
}

let connection: ReturnType<typeof openDB<OfflineValidationDb>>|undefined;
function getDb() {
  if (connection) return connection;
  connection = openDB<OfflineValidationDb>(DB_NAME, DB_VERSION, {
    blocking(_, __, event) {
      (event.target as IDBDatabase).close();
      connection = undefined;
    },
    terminated() { connection = undefined; },
    upgrade(db, previous) {
      const entries = db.createObjectStore("entries", { keyPath: ["cacheKey", "validationHash"] });
      entries.createIndex("scope", "cacheKey");
      entries.createIndex("ticket", ["cacheKey", "ticketId"]);
      if (previous > 0) return;
      db.createObjectStore("snapshots", { keyPath: "cacheKey" });
      const scans = db.createObjectStore("scans", { keyPath: "clientScanId" });
      scans.createIndex("by-cache-key", "cacheKey");
      scans.createIndex("by-cache-hash", ["cacheKey", "validationHash"]);
      scans.createIndex("by-cache-status", ["cacheKey", "syncStatus"]);
      db.createObjectStore("meta");
    },
  }).catch(error=>{connection=undefined;throw error;});
  return connection;
}

function hasExpired(snapshot: OfflineValidationSnapshot) {
  const expiry = new Date(snapshot.expiresAt).getTime();
  return !Number.isFinite(expiry) || Date.now() >= expiry;
}

export async function getOfflineDeviceId() {
  const db = await getDb();
  const tx = db.transaction("meta","readwrite");
  const current = await tx.store.get("device-id");
  if (current) return current;
  const deviceId = crypto.randomUUID();
  await tx.store.put(deviceId, "device-id");
  await tx.done;
  return deviceId;
}

export async function saveOfflineSnapshot(
  userId: string,
  snapshot: OfflineValidationSnapshot,
  event?: OfflineValidationEvent,
) {
  const db = await getDb();
  const tx = db.transaction(["snapshots", "scans", "entries"], "readwrite");
  const key = cacheKey(userId, snapshot.eventId);
  if (await tx.objectStore("scans").index("by-cache-status").count([key, "pending"])) {
    await tx.done;
    throw new Error("OFFLINE_SCANS_PENDING");
  }
  const old = await tx.objectStore("snapshots").get(key);
  if (old && Date.parse(old.generatedAt)>Date.parse(snapshot.generatedAt)) throw new Error("STALE_SNAPSHOT");
  if (snapshot.formatVersion != null && snapshot.formatVersion !== 3) throw new Error("INVALID_OFFLINE_VERSION");
  if (snapshot.formatVersion === 3 && (!snapshot.deviceId || snapshot.tickets.some(t => !t.windows?.length))) throw new Error("INVALID_OFFLINE_SCOPE");
  if (snapshot.tickets.length !== snapshot.ticketCount || hasExpired(snapshot) || Date.parse(snapshot.generatedAt)>Date.now()+5000) throw new Error("INVALID_OFFLINE_CLOCK");
  const entries = tx.objectStore("entries");
  await entries.delete(IDBKeyRange.bound([key, ""], [key, "\uffff"]));
  await Promise.all(snapshot.tickets.map(item => entries.add({...item, cacheKey:key})));
  await tx.objectStore("snapshots").put({
    ...snapshot, invitationCount: snapshot.tickets.filter(t=>t.kind==="invitation").length, tickets: [],
    cacheKey: cacheKey(userId, snapshot.eventId),
    userId,
    event,
  });
  await tx.done;
  if ((await db.get("snapshots",key))?.snapshotId !== snapshot.snapshotId || await db.countFromIndex("entries","scope",key) !== snapshot.ticketCount) throw new Error("OFFLINE_VERIFY_FAILED");
}

export async function getOfflineSnapshot(userId: string, eventId: string) {
  const db = await getDb();
  const key = cacheKey(userId, eventId);
  const snapshot = await db.get("snapshots", key);
  if (!snapshot) return undefined;
  // Expiration blocks new admissions, not synchronization of recorded scans.
  return snapshot;
}

export async function getOfflineValidationState(userId: string, eventId: string) {
  const snapshot = await getOfflineSnapshot(userId, eventId);
  if (!snapshot) return { snapshot: undefined, pendingCount: 0 };
  const db = await getDb();
  const pending = await db.getAllFromIndex(
    "scans",
    "by-cache-status",
    IDBKeyRange.only([snapshot.cacheKey, "pending"]),
  );
  return { snapshot, pendingCount: pending.length };
}

// Count even expired packages at sign-out without loading any ticket hashes.
export async function pendingAdmissionsForUser(userId: string) {
  const db = await getDb();
  const tx = db.transaction(["snapshots", "scans"], "readonly");
  const keys = await tx.objectStore("snapshots").getAllKeys();
  const pending = tx.objectStore("scans").index("by-cache-status");
  const counts = await Promise.all(keys.filter(key => key.startsWith(userId + ":"))
    .map(key => pending.count([key, "pending"])));
  await tx.done;
  return counts.reduce((total, count) => total + count, 0);
}

export async function clearOfflineEventData(userId: string, eventId: string) {
  const db = await getDb();
  const key = cacheKey(userId, eventId);
  const tx = db.transaction(["snapshots", "scans", "entries"], "readwrite");
  const scansStore = tx.objectStore("scans");
  const pending = await scansStore.index("by-cache-status").count([key, "pending"]);
  if (pending > 0 || await scansStore.index("by-cache-status").count([key, "conflict"])) { await tx.done; return false; }
  const scanKeys = await scansStore.index("by-cache-key").getAllKeys(key);
  for (const scanKey of scanKeys) await scansStore.delete(scanKey);
  await tx.objectStore("entries").delete(IDBKeyRange.bound([key,""],[key,"\uffff"]));
  await tx.objectStore("snapshots").delete(key);
  await tx.done;
  return true;
}

export async function clearExpiredOfflineData() {
  const db = await getDb();
  const snapshots = await db.getAll("snapshots");
  await Promise.all(
    snapshots
      .filter(hasExpired)
      .map((snapshot) => clearOfflineEventData(snapshot.userId, snapshot.eventId)),
  );
}

export async function hasPreparedOfflineValidationForUser(userId: string) {
  return (await getOfflineValidationEvents(userId)).length > 0;
}

export async function getOfflineValidationEvents(userId: string): Promise<OfflineValidationEvent[]> {
  const db = await getDb();
  const snapshots = (await db.getAll("snapshots"))
    .filter((snapshot) => snapshot.userId === userId);
  const events = new Map<string, OfflineValidationEvent>();
  for (const snapshot of snapshots) {
    if (hasExpired(snapshot) && !(await getPendingOfflineScans(userId, snapshot.eventId)).length) continue;
    events.set(snapshot.eventId, snapshot.event ?? {
      id: snapshot.eventId,
      title: snapshot.eventTitle,
      startTime: snapshot.generatedAt,
      endTime: snapshot.expiresAt,
      status: "published",
      locationName: "",
      canManage: false,
    });
  }
  return Array.from(events.values()).sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export async function clearAllOfflineValidationData() {
  const db = await getDb();
  const tx = db.transaction(["snapshots", "scans", "entries"], "readwrite");
  if ((await tx.objectStore("scans").getAll()).some(scan => scan.syncStatus !== "synced")) return;
  await tx.objectStore("entries").clear();
  await tx.objectStore("snapshots").clear();
  await tx.objectStore("scans").clear();
  await tx.done;
}

export type LocalScanResult =
  | { status:"other_gate"; gate:number }
  | { status: "accepted"; scan: OfflineTicketScan }
  | { status: "duplicate"; scan: OfflineTicketScan }
  | { status: "unknown" | "expired" | "unprepared" | "recheck" };

// Store only an operation ID and a fingerprint before POST. A full reload can
// recover the same operation when the operator presents the credential again.
const unresolved = (key:string) => key + ":pending-online";
export async function hasPendingOnlineValidation(userId:string,eventId:string) {
  const db = await getDb();
  return Boolean(await db.get("meta",unresolved(cacheKey(userId,eventId))));
}

export async function reserveOnlineValidation(
  userId:string, eventId:string, credential:string, attemptId:string,
) {
  const db = await getDb();
  const key = cacheKey(userId,eventId);
  const input = new TextEncoder().encode(key + ":" + credential);
  const bytes = await crypto.subtle.digest("SHA-256",input);
  const fingerprint = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2,"0")).join("");
  const tx = db.transaction("meta","readwrite");
  const existing = await tx.store.get(unresolved(key));
  if (existing) {
    const [previous,hash] = existing.split(":");
    await tx.done;
    return previous && hash===fingerprint ? {attemptId:previous,retry:true} : undefined;
  }
  await tx.store.put(attemptId + ":" + fingerprint, unresolved(key));
  await tx.done;
  return {attemptId,retry:false};
}

// Commit consumption and release the barrier together. A delayed response must
// never clear an unrelated attempt, even if it belongs to another open tab.
export async function completeOnlineValidation(
  userId:string, eventId:string, attemptId:string, ticketId?:string,
) {
  const db = await getDb();
  const key = cacheKey(userId,eventId);
  const tx = db.transaction("meta","readwrite");
  const existing = await tx.store.get(unresolved(key));
  if (ticketId) await tx.store.put("1", key + ":used:" + ticketId);
  if (existing?.startsWith(attemptId+":")) await tx.store.delete(unresolved(key));
  await tx.done;
}

export async function recordOfflineTicketScan(
  userId: string,
  eventId: string,
  validationHash: string,
): Promise<LocalScanResult> {
  const db = await getDb();
  const deviceId = await getOfflineDeviceId();
  const qr = validationHash.trim().toLowerCase();
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(qr));
  const digest = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2,"0")).join("");
  // Serialize lookup + insert with snapshot replacement/removal and other scans.
  const tx = db.transaction(["snapshots", "scans", "entries","meta"], "readwrite");
  if (await tx.objectStore("meta").get(unresolved(cacheKey(userId,eventId)))) return {status:"recheck"};
  const snapshot = await tx.objectStore("snapshots").get(cacheKey(userId, eventId));
  if (!snapshot) return { status: "unprepared" };
  if (hasExpired(snapshot)) return { status: "expired" };

  const scoped = snapshot.formatVersion === 3;
  const now=Date.now();
  if (scoped && (snapshot.deviceId !== deviceId || now < Date.parse(snapshot.generatedAt))) return {status:"expired"};
  if (scoped && snapshot.gates) {
    const gate = 1 + new Uint8Array(bytes)[0] % snapshot.gates;
    if (gate !== snapshot.gate) return { status:"other_gate", gate };
  }
  const normalizedHash = scoped ? digest : qr;
  const ticket = await tx.objectStore("entries").get([snapshot.cacheKey,normalizedHash])
    ?? (!scoped ? snapshot.tickets.find(t => t.validationHash === normalizedHash) : undefined);
  if (!ticket || await tx.objectStore("meta").get(snapshot.cacheKey + ":used:" + ticket.ticketId)) return {status:"unknown"};
  if (scoped && !ticket.windows?.some(w=>now>=Date.parse(w.startsAt) && now<Date.parse(w.endsAt))) return {status:"expired"};

  const existing = await tx.objectStore("scans").index("by-cache-hash").get([snapshot.cacheKey, normalizedHash]);
  if (existing) return { status: "duplicate", scan: existing };

  const scan: OfflineTicketScan = {
    clientScanId: crypto.randomUUID(),
    cacheKey: snapshot.cacheKey,
    eventId,
    snapshotId: snapshot.snapshotId,
    deviceId,
    validationHash: normalizedHash,
    ticketId: ticket.ticketId,
    ticketType: ticket.ticketType,
    scannedAt: new Date().toISOString(),
    syncStatus: "pending",
  };
  await tx.objectStore("scans").add(scan);
  await tx.done;
  return { status: "accepted", scan };
}

export async function getPendingOfflineScans(userId: string, eventId: string) {
  const snapshot = await getOfflineSnapshot(userId, eventId);
  if (!snapshot) return [];
  const db = await getDb();
  return db.getAllFromIndex(
    "scans",
    "by-cache-status",
    IDBKeyRange.only([snapshot.cacheKey, "pending"]),
  );
}

export async function getOfflineConflictScans(userId: string, eventId: string) {
  const snapshot = await getOfflineSnapshot(userId, eventId);
  if (!snapshot) return [];
  const db = await getDb();
  const scans = await db.getAllFromIndex(
    "scans",
    "by-cache-status",
    IDBKeyRange.only([snapshot.cacheKey, "conflict"]),
  );
  return scans.sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));
}

export async function confirmedOfflineCount(userId: string, eventId: string) {
  const db = await getDb();
  return db.countFromIndex("scans", "by-cache-status", [cacheKey(userId, eventId), "synced"]);
}

export type OfflineSyncResult = {
  clientScanId: string;
  reason?: "revoked" | "attempt_mismatch";
  status: "accepted" | "already_validated" | "invalid" | "wrong_event";
  ticketId?: string;
  ticketType?: string;
  eventTitle?: string;
  validatedAt?: string;
};

export async function applyOfflineSyncResults(
  userId: string,
  eventId: string,
  results: OfflineSyncResult[],
) {
  const snapshot = await getOfflineSnapshot(userId, eventId);
  if (!snapshot) return;
  const db = await getDb();
  const tx = db.transaction("scans", "readwrite");
  for (const result of results) {
    const scan = await tx.store.get(result.clientScanId);
    if (!scan || scan.cacheKey !== snapshot.cacheKey) continue;
    scan.syncStatus = result.status === "accepted" ? "synced" : "conflict";
    scan.serverStatus = result.status;
    scan.reason = result.reason;
    await tx.store.put(scan);
  }
  await tx.done;
}
