import type { MediaDto, MediaKind, MediaStatus } from '@tsumugi/contracts';

export type { MediaKind, MediaStatus };

/**
 * UI 表示用のメディアモデル。
 * サーバー契約（MediaDto）をベースに、ローカル選択直後の仮表示に必要な任意フィールドを補う。
 */
export type MediaItem = Omit<MediaDto, 'caption' | 'author' | 'status'> & {
  uri?: string;
  caption?: string | null;
  authorName?: string;
  author?: MediaDto['author'];
  status?: MediaStatus;
  uploadState?: 'local' | 'uploaded' | 'processing';
};
