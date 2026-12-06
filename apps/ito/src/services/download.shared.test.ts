import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MediaItem } from '../types/media.ts';
import { buildDownloadFileName, selectDownloadableItems } from './download.shared.ts';

describe('ダウンロード対象選別・ファイル名生成（ito/services/download.shared）', () => {
  const sampleItems: MediaItem[] = [
    {
      id: 'img-1',
      kind: 'image',
      createdAt: '2026-06-01T00:00:00.000Z',
      status: 'ready',
      playbackUrl: 'http://localhost:3000/v1/files?token=img',
    },
    {
      id: 'live-1',
      kind: 'livePhoto',
      createdAt: '2026-06-01T00:00:00.000Z',
      status: 'ready',
      playbackUrl: 'http://localhost:3000/v1/files?token=live',
    },
    {
      id: 'vid-1',
      kind: 'video',
      createdAt: '2026-06-01T00:00:00.000Z',
      status: 'ready',
      playbackUrl: 'http://localhost:3000/v1/files?token=vid',
    },
    {
      id: 'pending-1',
      kind: 'video',
      createdAt: '2026-06-01T00:00:00.000Z',
      status: 'processing',
    },
  ];

  it('動画は .mp4、写真および Live Photo は静止画 .jpg の保存ファイル名を生成する', () => {
    assert.equal(buildDownloadFileName(sampleItems[0]), 'tsumugi-img-1.jpg');
    assert.equal(buildDownloadFileName(sampleItems[1]), 'tsumugi-live-1.jpg');
    assert.equal(buildDownloadFileName(sampleItems[2]), 'tsumugi-vid-1.mp4');
  });

  it('playbackUrl を持つ ready メディアのみを抽出し、対象が 0 件ならエラーを投げる', () => {
    const selected = selectDownloadableItems(sampleItems);
    assert.deepEqual(
      selected.map((item) => item.id),
      ['img-1', 'live-1', 'vid-1'],
    );

    assert.throws(
      () => selectDownloadableItems([sampleItems[3]]),
      /ダウンロードできる写真・動画が選択されていません/,
    );
  });
});
