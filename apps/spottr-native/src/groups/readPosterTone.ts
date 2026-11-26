import {Image} from 'expo-image';
import {isPaleBlurhash,readPosterTone} from '@packages/app-core/presentation/posterTone';
import type {View} from 'react-native';

export function readGroupPosterTone(uri: string, _cover: React.ComponentRef<typeof View> | null) {
  return readPosterTone(uri, async () => {
    const path = uri.startsWith('file:') ? uri : await Image.getCachePathAsync(uri);
    const thumbnail = path
      ? await Image.loadAsync(path.startsWith('file:') ? path : 'file://' + path, {maxWidth: 24, maxHeight: 24})
      : await Image.readFromCacheAsync(uri);
    if (!thumbnail) throw new Error('Poster is not cached');
    try {
      return isPaleBlurhash(await Image.generateBlurhashAsync(thumbnail, [1, 1]));
    } finally {
      thumbnail.release();
    }
  });
}
