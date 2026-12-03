import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { fetchMedia, fetchMediaItem } from '../services/api';
import type { MediaItem } from '../types/media';

const PROCESSING_POLL_INTERVAL_MS = 3_000;

/**
 * メディア一覧のカーソルページネーションと、変換中 (`processing`) アイテムの
 * 自動ポーリング更新をまとめて管理するカスタムフック。
 */
export function useMediaFeed(token: string | null) {
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadMedia = useCallback(async (accessToken: string, cursor?: string, replace = false) => {
    setLoading(true);
    try {
      const page = await fetchMedia(accessToken, cursor);
      setMedia((current) => (replace ? page.items : [...current, ...page.items]));
      setNextCursor(page.nextCursor);
    } catch (error) {
      Alert.alert(
        '読み込みに失敗しました',
        error instanceof Error ? error.message : '通信を確認してください。',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const resetMedia = useCallback(() => {
    setMedia([]);
    setNextCursor(null);
  }, []);

  const removeMediaItems = useCallback((ids: string[]) => {
    const idSet = new Set(ids);
    setMedia((current) => current.filter((item) => !idSet.has(item.id)));
  }, []);

  // 変換待ちのアイテムが 1 件以上ある間だけ、3 秒間隔で個別ステータスを再取得する。
  useEffect(() => {
    const pendingItems = media.filter((item) => item.status === 'processing');
    if (!token || pendingItems.length === 0) return;

    let active = true;
    const timer = setTimeout(() => {
      void Promise.all(pendingItems.map((item) => fetchMediaItem(token, item.id)))
        .then((updatedItems) => {
          if (!active) return;
          const byId = new Map(updatedItems.map((item) => [item.id, item]));
          setMedia((current) => current.map((item) => byId.get(item.id) ?? item));
        })
        .catch(() => {
          // 一時的なネットワークエラー時は次回サイクルで再試行できるよう再スケジュールする。
          if (active) {
            setMedia((current) => [...current]);
          }
        });
    }, PROCESSING_POLL_INTERVAL_MS);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [media, token]);

  return {
    media,
    nextCursor,
    loading,
    setLoading,
    loadMedia,
    resetMedia,
    removeMediaItems,
  };
}
