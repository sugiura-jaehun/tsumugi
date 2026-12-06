import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { fetchMedia, fetchMediaItem } from '../services/api';
import type { MediaItem } from '../types/media';
import { applyPolledMediaUpdates, mergeMediaPage } from './mediaFeedState';

const PROCESSING_POLL_INTERVAL_MS = 3_000;

/**
 * メディア一覧のカーソルページネーションと、変換中 (`processing`) アイテムの
 * 自動ポーリング更新をまとめて管理するカスタムフック。
 */
export function useMediaFeed(token: string | null) {
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // ログアウトや別アカウントへの切替時に進行中の古い非同期応答を破棄するための世代カウンタ。
  // 未ログイン (null) からログイン直後の初回トークン設定ではインクリメントせず、
  // handleAuthenticated 内で同時開始した初回 loadMedia の応答が破棄されないようにする。
  const sessionVersionRef = useRef(0);
  const lastActiveTokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (!token) {
      if (lastActiveTokenRef.current !== null) {
        sessionVersionRef.current += 1;
      }
      lastActiveTokenRef.current = null;
      return;
    }

    if (lastActiveTokenRef.current !== null && lastActiveTokenRef.current !== token) {
      sessionVersionRef.current += 1;
    }
    lastActiveTokenRef.current = token;
  }, [token]);

  const loadMedia = useCallback(async (accessToken: string, cursor?: string, replace = false) => {
    const requestVersion = sessionVersionRef.current;
    setLoading(true);
    try {
      const page = await fetchMedia(accessToken, cursor);
      if (sessionVersionRef.current !== requestVersion) return;

      setMedia((current) => mergeMediaPage(current, page.items, replace));
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (sessionVersionRef.current !== requestVersion) return;
      Alert.alert(
        '読み込みに失敗しました',
        error instanceof Error ? error.message : '通信を確認してください。',
      );
    } finally {
      if (sessionVersionRef.current === requestVersion) {
        setLoading(false);
      }
    }
  }, []);

  const resetMedia = useCallback(() => {
    sessionVersionRef.current += 1;
    lastActiveTokenRef.current = null;
    setMedia([]);
    setNextCursor(null);
    setLoading(false);
  }, []);

  const removeMediaItems = useCallback((ids: string[]) => {
    const idSet = new Set(ids);
    setMedia((current) => current.filter((item) => !idSet.has(item.id)));
  }, []);

  // 変換待ちのアイテムが 1 件以上ある間だけ、3 秒間隔で個別ステータスを再取得する。
  const pendingIdsKey = media
    .filter((item) => item.status === 'processing')
    .map((item) => item.id)
    .join(',');

  useEffect(() => {
    if (!token || !pendingIdsKey) return;

    const pendingIds = pendingIdsKey.split(',');
    const pollVersion = sessionVersionRef.current;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const scheduleNextPoll = () => {
      timer = setTimeout(() => {
        void Promise.all(pendingIds.map((id) => fetchMediaItem(token, id)))
          .then((updatedItems) => {
            if (!active || sessionVersionRef.current !== pollVersion) return;
            setMedia((current) => applyPolledMediaUpdates(current, updatedItems));
            // いずれかがまだ processing のままであれば同一 pendingIdsKey のまま次回確認を予約する。
            if (updatedItems.some((item) => item.status === 'processing')) {
              scheduleNextPoll();
            }
          })
          .catch(() => {
            // 一時的な通信失敗時は配列クローンによる全件再描画を起こさず次回タイマーのみ予約する。
            if (active && sessionVersionRef.current === pollVersion) {
              scheduleNextPoll();
            }
          });
      }, PROCESSING_POLL_INTERVAL_MS);
    };

    scheduleNextPoll();

    return () => {
      active = false;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [pendingIdsKey, token]);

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
