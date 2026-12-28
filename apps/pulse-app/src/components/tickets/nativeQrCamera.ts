import { BarcodeFormat, BarcodeScanner, LensFacing } from "@capacitor-mlkit/barcode-scanning";

// ML Kit has one process-wide preview. Await stopScan before starting another
// mount, including a late permission response following background/Back.
let operation = Promise.resolve();
export function startNativeQrCamera(signal: AbortSignal, read: (value: string) => void, multiple: (ambiguous: boolean) => void) {
  const start = operation.then(async () => {
    if (signal.aborted) return;
    if (!(await BarcodeScanner.isSupported()).supported) throw new Error("BARCODE_SCANNING_UNSUPPORTED");
    let permission = await BarcodeScanner.checkPermissions();
    if (signal.aborted) return;
    if (permission.camera === "prompt" || permission.camera === "prompt-with-rationale") {
      permission = await BarcodeScanner.requestPermissions();
    }
    if (signal.aborted) return;
    if (permission.camera !== "granted") throw new DOMException("Camera permission", "NotAllowedError");
    const handle = await BarcodeScanner.addListener("barcodesScanned", ({ barcodes }) => {
      if (signal.aborted || document.hidden) return;
      const codes = [...new Set(barcodes.map(b => b.rawValue || b.displayValue).filter(Boolean))];
      multiple(codes.length > 1);
      if (codes.length === 1) read(codes[0]);
    });
    if (signal.aborted) return handle.remove();
    document.documentElement.classList.add("native-barcode-scanner-active");
    document.body.classList.add("barcode-scanner-active");
    signal.addEventListener("abort", () => {
      document.documentElement.classList.remove("native-barcode-scanner-active");
      document.body.classList.remove("barcode-scanner-active");
      operation = operation.then(async () => {
        await handle.remove().catch(() => undefined);
        await BarcodeScanner.stopScan().catch(() => undefined);
      });
    }, { once: true });
    await BarcodeScanner.startScan({ formats: [BarcodeFormat.QrCode], lensFacing: LensFacing.Back });
  });
  operation = start.catch(() => undefined);
  return start;
}
