// A history route can return to a dashboard or a standalone scanner. Keep
// callbacks out of navigation state and drop the request on screen disposal.
const receivers = new Map<string, () => void>();

export function registerCameraReturn(eventId: string, open: () => void) {
  receivers.set(eventId, open);
  return () => {
    if (receivers.get(eventId) === open) receivers.delete(eventId);
  };
}

export function requestCameraReturn(eventId: string) {
  receivers.get(eventId)?.();
}

export function hasCameraReturn(eventId: string) {
  return receivers.has(eventId);
}
