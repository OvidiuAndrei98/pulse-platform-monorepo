// The preview uses centered object-fit: cover. videoWidth/videoHeight already
// reflect stream rotation; the rear-camera preview has no CSS mirroring.
export function cameraCrop(width: number, height: number, video: DOMRect, guide?: DOMRect) {
  const scale = Math.max(video.width / width, video.height / height);
  if (!guide || !scale || !guide.width) {
    const side = Math.min(width, height);
    return { x: (width - side) / 2, y: (height - side) / 2, side };
  }
  const side = Math.min(width, height, guide.width / scale, guide.height / scale);
  return {
    x: Math.max(0, Math.min(width - side, width / 2 + (guide.left - video.left - video.width / 2) / scale)),
    y: Math.max(0, Math.min(height - side, height / 2 + (guide.top - video.top - video.height / 2) / scale)),
    side,
  };
}

// Own the MediaStream lifecycle separately from QR decoding. In particular,
// getUserMedia can finish after a modal closes: stop that late stream before
// attaching it to a video element or invoking any scan callback.
export async function startWebQrCamera(
  video: HTMLVideoElement,
  signal: AbortSignal,
  onScan: (value: string) => void,
  options?: { enabled(): boolean; guide(): HTMLElement | null; multiple(ambiguous: boolean): void },
) {
  const { default: jsQR } = await import("jsqr");
  if (signal.aborted) return;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    stream.getTracks().forEach(track => track.stop());
    if (video.srcObject === stream) {
      video.pause();
      video.srcObject = null;
    }
    signal.removeEventListener("abort", stop);
  };
  if (signal.aborted) { stop(); return; }
  signal.addEventListener("abort", stop, { once: true });
  try {
    video.srcObject = stream;
    await video.play();
    if (signal.aborted) { stop(); return; }
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("CAMERA_CANVAS_UNAVAILABLE");
    let separatedCheck = 0;
    let separated = false;
    const scan = () => {
      if (signal.aborted) return;
      if ((!options || options.enabled()) && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        // Decode the same central square shown in the viewfinder, with a
        // bounded working resolution and rate to avoid blocking mobile UI.
        const { x, y, side } = cameraCrop(video.videoWidth, video.videoHeight, video.getBoundingClientRect(), options?.guide()?.getBoundingClientRect());
        const size = Math.min(Math.ceil(side), 640);
        if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
        context.drawImage(video, x, y, side, side, 0, 0, size, size);
        const pixels = context.getImageData(0, 0, size, size);
        const code = jsQR(pixels.data, size, size, { inversionAttempts: "dontInvert" });
        // jsQR returns one match. Mask its quadrilateral on the scratch canvas
        // to check for a distinct second QR before admitting anyone.
        let ambiguous = false;
        // Two similarly sized codes can cause jsQR's finder-pattern search
        // to mix corners and return no primary result. Probe disjoint halves
        // occasionally, solely for a warning, never for a positive admission.
        if (options && !code && performance.now() >= separatedCheck) {
          separatedCheck = performance.now() + 450;
          const half = Math.floor(size / 2);
          const read = (x:number,y:number,w:number,h:number) =>
            jsQR(context.getImageData(x,y,w,h).data,w,h,{inversionAttempts:"dontInvert"})?.data;
          const left = read(0,0,half,size);
          const right = left && read(half,0,half,size);
          const top = !right && read(0,0,size,half);
          const bottom = top && read(0,half,size,half);
          separated = !!(right && right!==left || bottom && bottom!==top);
        }
        if (!code && separated) ambiguous = true;
        if (options && code) {
          separated = false;
          const loc = code.location;
          context.beginPath();
          context.moveTo(loc.topLeftCorner.x, loc.topLeftCorner.y);
          for (const point of [loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner]) {
            context.lineTo(point.x, point.y);
          }
          context.fillStyle = "white";
          context.fill();
          const other = jsQR(context.getImageData(0, 0, size, size).data, size, size, { inversionAttempts: "dontInvert" });
          ambiguous = !!other && other.data !== code.data;
        }
        options?.multiple(ambiguous);
        if (code && !signal.aborted && !ambiguous) onScan(code.data);
      }
      if (!signal.aborted) timer = setTimeout(scan, 150);
    };
    timer = setTimeout(scan, 0);
  } catch (error) {
    stop();
    if (!signal.aborted) throw error;
  }
}
