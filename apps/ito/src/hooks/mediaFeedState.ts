import type { MediaItem } from '../types/media';

/**
 * ページネーション結果を既存リストへマージする。
 *
 * - `replace = true`（初回読込・プルリフレッシュ）では取得ページで置き換える。
 * - 追加読込時は既存の `id` と重複する要素を除外し、`FlashList` のキー衝突を防ぐ。
 */
export function mergeMediaPage(
  current: readonly MediaItem[],
  incoming: readonly MediaItem[],
  replace: boolean,
): MediaItem[] {
  if (replace) {
    const seen = new Set<string>();
    return incoming.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }

  const existingIds = new Set(current.map((item) => item.id));
  const uniqueAdditions = incoming.filter((item) => {
    if (existingIds.has(item.id)) return false;
    existingIds.add(item.id);
    return true;
  });

  if (uniqueAdditions.length === 0) {
    return [...current];
  }
  return [...current, ...uniqueAdditions];
}

/**
 * ポーリングで再取得した個別メディア状態を既存リストへ反映する。
 * 状態や URL に変化がない場合は元の配列参照を返し、不要な再描画を避ける。
 */
export function applyPolledMediaUpdates(
  current: MediaItem[],
  updatedItems: readonly MediaItem[],
): MediaItem[] {
  if (updatedItems.length === 0) return current;

  const byId = new Map(updatedItems.map((item) => [item.id, item]));
  let changed = false;

  const next = current.map((item) => {
    const updated = byId.get(item.id);
    if (!updated) return item;
    if (
      item.status === updated.status &&
      item.playbackUrl === updated.playbackUrl &&
      item.pairedVideoUrl === updated.pairedVideoUrl &&
      item.thumbnailUri === updated.thumbnailUri
    ) {
      return item;
    }
    changed = true;
    return updated;
  });

  return changed ? next : current;
}
