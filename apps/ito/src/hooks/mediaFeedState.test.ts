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
    const appended = mergeMediaPage([itemA], [itemA, itemB], false);
    assert.deepEqual(
      appended.map((item) => item.id),
      ['a', 'b'],
    );

    const replaced = mergeMediaPage([itemA, itemB], [itemB], true);
    assert.deepEqual(
      replaced.map((item) => item.id),
      ['b'],
    );
  });

  it('ポーリング結果に変化がない場合は同じ配列参照を維持し、ready 遷移時のみ差し替える', () => {
    const initial = [itemA, itemB];
    const unchanged = applyPolledMediaUpdates(initial, [{ ...itemA }]);
    assert.equal(unchanged, initial);

    const readyA: MediaItem = {
      ...itemA,
      status: 'ready',
      playbackUrl: 'http://localhost:3000/v1/files?token=a',
      thumbnailUri: 'http://localhost:3000/v1/files?token=a-thumb',
    };
    const updated = applyPolledMediaUpdates(initial, [readyA]);
    assert.notEqual(updated, initial);
    assert.equal(updated[0].status, 'ready');
    assert.equal(updated[0].playbackUrl, readyA.playbackUrl);
    assert.equal(updated[1], itemB);
  });
});
