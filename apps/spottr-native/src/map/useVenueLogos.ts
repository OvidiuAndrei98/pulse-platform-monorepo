import { useEffect, useRef, useState } from 'react';
import { REMOTE_API_URL } from '../config.shared';
import { allowedVenueBanner } from './venueLogo';

async function thumbnail(url: string) {
  const image = await import('expo-image-manipulator');
  const files = await import('expo-file-system/legacy');
  const result = await image.manipulateAsync(url, [{ resize: { width: 256 } }], {
    format: image.SaveFormat.JPEG,
    compress: 0.78,
    base64: true,
  });
  try {
    if (result.width <= 256 && result.height <= 512 && result.base64 && result.base64.length <= 48000)
      return 'data:image/jpeg;base64,' + result.base64;
  } finally {
    if (files.cacheDirectory && result.uri.startsWith(files.cacheDirectory))
      await files.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
  }
}

// Keep the WebView's network policy unchanged. Reduce one banner at a time
// on the native side; stale completions cannot replace a different sign.
export function useVenueLogos(urls: readonly (string | undefined)[]) {
  const key = JSON.stringify(
    [...new Set(urls.filter((uri): uri is string => allowedVenueBanner(uri, REMOTE_API_URL)))]
      .slice(0, 8)
      .sort(),
  );
  const cache = useRef(new Map<string, string>());
  const [images, setImages] = useState(cache.current);
  useEffect(() => {
    const requested = JSON.parse(key) as string[];
    if (!requested.length && !cache.current.size) return;
    let active = true;
    async function prepare() {
      const next = new Map<string, string>();
      for (const url of requested) {
        const data = cache.current.get(url) ?? (await thumbnail(url).catch(() => undefined));
        if (!active) return;
        if (data) next.set(url, data);
      }
      cache.current = next;
      setImages(next);
    }
    void prepare();
    return () => {
      active = false;
    };
  }, [key]);
  return images;
}
