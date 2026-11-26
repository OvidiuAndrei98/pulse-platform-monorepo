// Keep the same key for retries of one payload. A changed purchase is a new intent.
export function checkoutRequestKey(
  previous: { payload: string; key: string } | null,
  payload: string,
  randomBytes: () => Uint8Array = () => crypto.getRandomValues(new Uint8Array(16)),
) {
  if (previous?.payload === payload) return previous;
  const bytes = randomBytes();
  if (bytes.length !== 16) throw new Error("INVALID_RANDOM_BYTES_LENGTH");
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return { payload, key: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` };
}

// A timeout, an in-progress request or throttling can leave the original
// purchase unresolved. Reuse its key so the server can replay that purchase.
export function isDefinitiveCheckoutRejection(status: number) {
  return status >= 400 && status < 500 && ![408, 425, 429].includes(status);
}
