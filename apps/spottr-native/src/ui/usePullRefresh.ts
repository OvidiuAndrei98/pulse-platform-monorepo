import { useRef, useState } from "react";

/** Starting the iOS refresh control moves the scroll inset. Keep background
 * requests (polls, focus, retry, cache invalidation) out of this gesture. */
export function usePullRefresh(request: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const pending = useRef(false);
  async function onRefresh() {
    if (pending.current) return;
    pending.current = true;
    setRefreshing(true);
    try {
      await request();
    } finally {
      pending.current = false;
      setRefreshing(false);
    }
  }
  return { refreshing, onRefresh };
}
