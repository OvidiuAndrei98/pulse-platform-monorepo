import {isPalePoster, readPosterTone} from '@packages/app-core/presentation/posterTone';

function sample(image: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 8;
  const context = canvas.getContext('2d');
  if (!context) return false;
  context.drawImage(image, 0, 0, 8, 8);
  const {data} = context.getImageData(0, 0, 8, 8);
  let red = 0, green = 0, blue = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]! / 255;
    red += data[i]! * alpha;
    green += data[i + 1]! * alpha;
    blue += data[i + 2]! * alpha;
  }
  return isPalePoster(red / 64, green / 64, blue / 64);
}

export function readBrowserPosterTone(image: HTMLImageElement, source?: string) {
  const uri = image.currentSrc || image.src;
  return readPosterTone(source ?? uri, async () => {
    try {
      return sample(image);
    } catch {
      // Remote images still display when their host does not permit pixel access.
      const probe = new Image();
      probe.crossOrigin = 'anonymous';
      probe.src = uri;
      await probe.decode();
      return sample(probe);
    }
  });
}
