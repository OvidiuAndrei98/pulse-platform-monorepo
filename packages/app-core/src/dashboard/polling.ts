/** Gate scans and custody changes still refresh their own state immediately.
 * These intervals apply only to passive reads while a page is visible. */
export function overviewInterval(events: readonly { status: string; startTime: string; endTime: string }[], now: number) {
  return events.some(event => event.status === "published" &&
    Date.parse(event.startTime) <= now + 60 * 60_000 && Date.parse(event.endTime) > now)
    ? 15_000 : 60_000;
}

export function campaignInterval(rows: readonly {status: string}[] | null | undefined) {
  return rows?.some(row => row.status === "pending_payment") ? 15_000 : 60_000;
}

export function invoicesPending(rows: readonly {status: string; refundStatus?: string | null}[] | null | undefined) {
  return rows?.some(row => ["pending", "processing", "dispatching"].includes(row.status) ||
    row.refundStatus === "pending" || row.refundStatus === "processing") ?? false;
}

export function wardrobeInterval(staff: boolean, eventId: string, interval: number) {
  // The event chooser is not a custody desk. Once a desk is open, preserve
  // its 5 s cadence, including expired events with outstanding belongings.
  return staff && !eventId ? Math.max(interval, 15_000) : interval;
}
