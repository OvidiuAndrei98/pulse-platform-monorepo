export type PresentationDisposition = 'seen' | 'deferred';
type Storage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };

/** Presentation metadata only, never payment truth or credentials. One item per
 * account/order avoids read-modify-write races. Hosted session aliases guard
 * duplicate returns before reconciliation reveals the order ID. */
export function createCheckoutPresentationStore(storage: Storage, namespace: string) {
  const cached = new Map<string, PresentationDisposition | null>();
  const reads = new Map<string, Promise<PresentationDisposition | null>>();
  const writes = new Map<string, Promise<void>>();
  const key = (accountId: string | null, identity: string) =>
    `spottr.checkout.presentation.v2.${encodeURIComponent(namespace)}.${accountId ?? 'guest'}.${encodeURIComponent(identity)}`;
  return {
    async read(accountId: string | null, identity: string) {
      const id = key(accountId, identity);
      if (cached.get(id)) return cached.get(id)!;
      let task = reads.get(id);
      if (!task) {
        task = storage.getItem(id).then(raw => {
          if (raw !== null && raw !== 'seen' && raw !== 'deferred') throw Error('INVALID_CHECKOUT_PRESENTATION');
          if (!cached.get(id)) cached.set(id, raw);
          return cached.get(id)!;
        }).finally(() => reads.delete(id));
        reads.set(id, task);
      }
      return task;
    },
    mark(accountId: string | null, identity: string, disposition: PresentationDisposition) {
      const id = key(accountId, identity);
      cached.set(id, disposition);
      const task = (writes.get(id) ?? Promise.resolve()).catch(() => undefined).then(() => storage.setItem(id, disposition));
      writes.set(id, task);
      void task.finally(() => { if (writes.get(id) === task) writes.delete(id); }).catch(() => undefined);
      return task;
    },
  };
}
