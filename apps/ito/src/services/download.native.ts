import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import type { MediaItem } from '../types/media';
import { buildDownloadFileName, selectDownloadableItems } from './download.shared';

/**
 * ネイティブ端末（iOS / Android）の写真ライブラリへ選択メディアを保存する。
 */
export async function downloadMedia(items: MediaItem[]): Promise<number> {
  const downloadable = selectDownloadableItems(items);

  // 保存のみであれば追加専用権限 (writeOnly = true) で足り、
  // 最新の Android + Expo Go でも写真ライブラリ全体の権限要求を避けられる。
  const permission = await MediaLibrary.requestPermissionsAsync(true);
  if (!permission.granted) {
    throw new Error('ダウンロードには写真ライブラリへのアクセスを許可してください。');
  }
  if (!FileSystem.cacheDirectory) {
    throw new Error('端末の一時保存領域を利用できません。');
  }

  for (const item of downloadable) {
    const fileUri = `${FileSystem.cacheDirectory}${buildDownloadFileName(item)}`;
    const result = await FileSystem.downloadAsync(item.playbackUrl, fileUri);
    try {
      // FileSystem.downloadAsync は 404/500 でも例外を投げないため、
      // 期限切れ URL のエラー応答をカメラロールへ保存しないよう HTTP ステータスを検証する。
      if (result.status < 200 || result.status >= 300) {
        throw new Error('ファイルを取得できませんでした。画面を更新してからもう一度お試しください。');
      }
      await MediaLibrary.createAssetAsync(result.uri);
    } finally {
      await FileSystem.deleteAsync(result.uri, { idempotent: true });
    }
  }

  return downloadable.length;
}
