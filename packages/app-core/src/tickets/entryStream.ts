type Totals = { totalTickets: number; totalScanned: number };
type Subscription = {
  key: string;
  connect: (signal: AbortSignal) => Promise<Response>;
  onTotals: (counts: Totals) => void;
  fallback: () => void;
};

const streams = new Map<string, { listeners: Set<Subscription>; controller: AbortController }>();

// Each event is a complete snapshot. A skipped cursor needs no extra fetch.
// The initial event after reconnect always supersedes the last connection.
export function subscribeEntryTotals(input: Subscription) {
  let stream = streams.get(input.key);
  if (!stream) {
    stream = { listeners: new Set([input]), controller: new AbortController() };
    streams.set(input.key, stream);
    void receive(stream.listeners, stream.controller.signal);
  } else stream.listeners.add(input);
  return () => {
    stream.listeners.delete(input);
    if (!stream.listeners.size) {
      stream.controller.abort();
      streams.delete(input.key);
    }
  };
}

async function receive(listeners: Set<Subscription>, stop: AbortSignal) {
  let failures = 0;
  while (!stop.aborted) {
    const owner = listeners.values().next().value;
    if (!owner) return;
    const connection = new AbortController();
    const abort = () => connection.abort();
    stop.addEventListener("abort", abort);
    let timer = setTimeout(abort, 8000);
    try {
      const response = await owner.connect(connection.signal);
      if (response.status === 401 || response.status === 403) {
        owner.fallback();
        return;
      }
      if (!response.ok || !response.body) throw new Error("ENTRY_STREAM_UNAVAILABLE");
      const reader = response.body.getReader();
      const decode = new TextDecoder();
      let pending = "", cursor = 0;
      while (!stop.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(timer);
        timer = setTimeout(abort, 22000);
        pending += decode.decode(value, { stream: true });
        const frames = pending.split(/\r?\n\r?\n/);
        pending = frames.pop()!;
        if (pending.length > 4096) throw new Error("INVALID_ENTRY_STREAM");
        for (const frame of frames) {
          if (!frame.startsWith("data:")) continue;
          const { version, totalTickets, totalScanned } = JSON.parse(frame.slice(5));
          if (![version, totalTickets, totalScanned].every(Number.isSafeInteger) ||
            totalScanned < 0 || totalTickets < totalScanned || version <= 0) throw new Error("INVALID_TOTALS");
          if (version <= cursor) continue;
          cursor = version;
          failures = 0;
          listeners.forEach(item => item.onTotals({ totalTickets, totalScanned }));
        }
      }
      if (!cursor) throw new Error("EMPTY_ENTRY_STREAM");
    } catch {
      if (stop.aborted) return;
      failures++;
      listeners.values().next().value?.fallback();
    } finally {
      clearTimeout(timer);
      stop.removeEventListener("abort", abort);
      abort();
    }
    if (stop.aborted) return;
    const delay = failures ? Math.min(30000, 3000 * 2 ** Math.min(failures, 4)) : 300;
    await new Promise<void>(resolve => {
      const done = () => { clearTimeout(retry); stop.removeEventListener("abort", done); resolve(); };
      const retry = setTimeout(done, delay + Math.random() * 600);
      stop.addEventListener("abort", done);
    });
  }
}
