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
    // Given: 写真・Live Photo・動画の 3 種類のメディア要素
    const [photo, livePhoto, video] = sampleItems;

    // When: 保存用ファイル名をそれぞれ生成する
    const photoName = buildDownloadFileName(photo);
    const liveName = buildDownloadFileName(livePhoto);
    const videoName = buildDownloadFileName(video);

    // Then: 動画のみ .mp4、写真と Live Photo は .jpg のファイル名になる
    assert.equal(photoName, 'tsumugi-img-1.jpg');
    assert.equal(liveName, 'tsumugi-live-1.jpg');
    assert.equal(videoName, 'tsumugi-vid-1.mp4');
  });

  it('playbackUrl を持つ ready メディアのみを抽出し、対象が 0 件ならエラーを投げる', () => {
    // Given: 閲覧用 URL を持つ ready 3 件と URL 未発行の processing 1 件を含む選択リスト
    const onlyPending = [sampleItems[3]];

    // When: 混在リストおよび未完了のみのリストからダウンロード可能項目を選別する
    const selected = selectDownloadableItems(sampleItems);
    const selectEmptyAction = () => selectDownloadableItems(onlyPending);

    // Then: ready の 3 件のみ抽出され、対象 0 件の場合はエラーメッセージが送出される
    assert.deepEqual(
      selected.map((item) => item.id),
      ['img-1', 'live-1', 'vid-1'],
    );
    assert.throws(selectEmptyAction, /ダウンロードできる写真・動画が選択されていません/);
  });
});
