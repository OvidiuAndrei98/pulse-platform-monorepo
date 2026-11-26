import type {View} from 'react-native';
import {readBrowserPosterTone} from '@packages/browser-core/posterTone';

export function readGroupPosterTone(uri: string, cover: React.ComponentRef<typeof View> | null) {
  const image = (cover as unknown as HTMLElement | null)?.querySelector('img');
  return image ? readBrowserPosterTone(image, uri) : Promise.resolve(false);
}
