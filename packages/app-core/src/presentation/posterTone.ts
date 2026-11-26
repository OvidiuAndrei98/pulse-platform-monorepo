export const paperPoster = {
  surface: '#f4f3f2', text: '#19181b', secondary: '#4b4850', control: '#e4e2e3', danger: '#a41639',
};

export function isPalePoster(red: number, green: number, blue: number) {
  return Math.min(red, green, blue) > 170 && .2126 * red + .7152 * green + .0722 * blue >= 210;
}

// A one-component BlurHash holds the image's average sRGB colour as four base83 digits.
export function isPaleBlurhash(hash: string | null) {
  if (!hash || hash.length !== 6 || hash[0] !== '0') return false;
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
  let rgb = 0;
  for (const digit of hash.slice(2)) {
    const value = alphabet.indexOf(digit);
    if (value < 0) return false;
    rgb = rgb * 83 + value;
  }
  return rgb <= 0xffffff && isPalePoster(rgb >> 16, (rgb >> 8) & 255, rgb & 255);
}

// Only classify loaded posters. The same artwork is often reused in chat and its outing.
const tones = new Map<string, boolean | Promise<boolean>>();
export function cachedPosterTone(uri?: string) {
  const tone = uri ? tones.get(uri) : undefined;
  return typeof tone === 'boolean' ? tone : undefined;
}

export function readPosterTone(uri: string, sample: () => Promise<boolean>) {
  const cached = tones.get(uri);
  if (cached !== undefined) return Promise.resolve(cached);
  if (tones.size >= 128) tones.delete(tones.keys().next().value!);
  const result: Promise<boolean> = Promise.resolve().then(sample).then(pale => {
    if (tones.get(uri) === result) tones.set(uri, pale);
    return pale;
  }, () => {
    if (tones.get(uri) === result) tones.delete(uri);
    return false;
  });
  tones.set(uri, result);
  return result;
}
