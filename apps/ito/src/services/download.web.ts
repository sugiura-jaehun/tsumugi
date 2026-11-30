import type { MediaItem } from '../types/media';
import { buildDownloadFileName, selectDownloadableItems } from './download.shared';

/**
 * Web ブラウザ上で選択メディアを一括ダウンロードする。
 */
export async function downloadMedia(items: MediaItem[]): Promise<number> {
  const downloadable = selectDownloadableItems(items);

  await Promise.all(
    downloadable.map(async (item) => {
      const response = await fetch(item.playbackUrl);
      if (!response.ok) {
        throw new Error('ファイルを取得できませんでした。');
      }

      const objectUrl = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = buildDownloadFileName(item);
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    }),
  );

  return downloadable.length;
}
