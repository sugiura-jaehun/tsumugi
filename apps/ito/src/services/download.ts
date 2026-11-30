import { Platform } from 'react-native';

import type { MediaItem } from '../types/media';

export async function downloadMedia(items: MediaItem[]) {
  if (Platform.OS === 'web') {
    return (await import('./download.web')).downloadMedia(items);
  }
  return (await import('./download.native')).downloadMedia(items);
}
