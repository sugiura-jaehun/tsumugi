import type { MediaItem } from '../types/media';

export type DownloadableMediaItem = MediaItem & { playbackUrl: string };

/** 保存時のファイル名を決定する（Live Photo は静止画 JPEG として保存する）。 */
export function buildDownloadFileName(item: MediaItem): string {
  const extension = item.kind === 'video' ? 'mp4' : 'jpg';
  return `tsumugi-${item.id}.${extension}`;
}

/** 閲覧用 URL が確定しているアイテムだけを抽出し、0 件ならエラーを投げる。 */
export function selectDownloadableItems(items: MediaItem[]): DownloadableMediaItem[] {
  const downloadable = items.filter((item): item is DownloadableMediaItem =>
    Boolean(item.playbackUrl),
  );
  if (downloadable.length === 0) {
    throw new Error('ダウンロードできる写真・動画が選択されていません。');
  }
  return downloadable;
}
