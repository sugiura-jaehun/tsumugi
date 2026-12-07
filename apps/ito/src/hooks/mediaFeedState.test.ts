import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MediaItem } from '../types/media.ts';
import { applyPolledMediaUpdates, mergeMediaPage } from './mediaFeedState.ts';

describe('メディアフィード状態遷移（ito/hooks/mediaFeedState）', () => {
  const itemA: MediaItem = {
    id: 'a',
    kind: 'image',
    createdAt: '2026-06-02T00:00:00.000Z',
    status: 'processing',
  };
  const itemB: MediaItem = {
    id: 'b',
    kind: 'video',
    createdAt: '2026-06-01T00:00:00.000Z',
    status: 'ready',
    playbackUrl: 'http://localhost:3000/v1/files?token=b',
  };

  it('次ページ追加時は既存の ID と重複する要素を除外し、replace 時は新規ページで置き換える', () => {
    // Given: 既存の 1 ページ目 ([a]) と、重複要素を含む次ページ ([a, b])
    const existing = [itemA];
    const nextPage = [itemA, itemB];

    // When: 追加読込 (replace: false) と全置換リフレッシュ (replace: true) をそれぞれ実行する
    const appended = mergeMediaPage(existing, nextPage, false);
    const replaced = mergeMediaPage([itemA, itemB], [itemB], true);

    // Then: 追加時は重複なしの [a, b] になり、置換時は新規ページの [b] のみになる
    assert.deepEqual(
      appended.map((item) => item.id),
      ['a', 'b'],
    );
    assert.deepEqual(
      replaced.map((item) => item.id),
      ['b'],
    );
  });

  it('ポーリング結果に変化がない場合は同じ配列参照を維持し、ready 遷移時のみ差し替える', () => {
    // Given: processing 状態の要素を含む初期リストと、変換完了後の更新データ
    const initial = [itemA, itemB];
    const readyA: MediaItem = {
      ...itemA,
      status: 'ready',
      playbackUrl: 'http://localhost:3000/v1/files?token=a',
      thumbnailUri: 'http://localhost:3000/v1/files?token=a-thumb',
    };

    // When: 状態変化なしのポーリング結果と、ready へ変化したポーリング結果をそれぞれ適用する
    const unchanged = applyPolledMediaUpdates(initial, [{ ...itemA }]);
    const updated = applyPolledMediaUpdates(initial, [readyA]);

    // Then: 変化なし時は再描画防止のため同一参照を返し、ready 遷移時は新しい要素へ更新される
    assert.equal(unchanged, initial);
    assert.notEqual(updated, initial);
    assert.equal(updated[0].status, 'ready');
    assert.equal(updated[0].playbackUrl, readyA.playbackUrl);
    assert.equal(updated[1], itemB);
  });
});
