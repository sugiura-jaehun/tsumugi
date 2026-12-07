import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runReprocess, type ReprocessTargetRow } from './reprocess.js';

describe('メディア再変換メンテナンス CLI（reprocess）', () => {
  const sampleRows: ReprocessTargetRow[] = [
    {
      id: 'media-1',
      kind: 'image',
      original_key: 'family-1/original/media-1.heic',
      paired_video_key: 'family-1/live/media-1.mov',
      status: 'ready',
    },
    {
      id: 'media-2',
      kind: 'video',
      original_key: 'family-1/original/media-2.mov',
      paired_video_key: null,
      status: 'failed',
    },
  ];

  it('ドライラン（apply: false）では原本・ペア動画の存在確認のみ行い DB を更新しない', async () => {
    // Given: ready / failed の対象メディア 2 件（うち 1 件は Live Photo）
    const verifiedKeys: string[] = [];
    let claimCalls = 0;

    // When: apply: false（ドライラン）で再変換処理を実行する
    const result = await runReprocess(
      { apply: false },
      {
        listEligible: async () => sampleRows,
        verifyObject: async (key) => {
          verifiedKeys.push(key);
        },
        claimForProcessing: async () => {
          claimCalls += 1;
          return true;
        },
        log: () => {},
      },
    );

    // Then: 全原本・ペア動画の存在確認だけが行われ、DB の状態更新は 0 件になる
    assert.deepEqual(result, { eligible: 2, enqueued: 0 });
    assert.equal(claimCalls, 0);
    assert.deepEqual(verifiedKeys, [
      'family-1/original/media-1.heic',
      'family-1/live/media-1.mov',
      'family-1/original/media-2.mov',
    ]);
  });

  it('--apply 指定時は status 一致レコードのみ processing へ再登録する', async () => {
    // Given: 2 件中 1 件のみ状態一致で更新成功（もう 1 件は並行更新済み）となる DB モック
    const claimedIds: string[] = [];

    // When: apply: true で再変換処理を実行する
    const result = await runReprocess(
      { apply: true },
      {
        listEligible: async () => sampleRows,
        verifyObject: async () => {},
        claimForProcessing: async (id) => {
          claimedIds.push(id);
          return id === 'media-1';
        },
        log: () => {},
      },
    );

    // Then: 2 件すべて試行したうえで、実際に更新できた 1 件が enqueued として返る
    assert.deepEqual(result, { eligible: 2, enqueued: 1 });
    assert.deepEqual(claimedIds, ['media-1', 'media-2']);
  });

  it('原本ファイルが欠損している場合は対象メディア ID を含むエラーで中断する', async () => {
    // Given: ペア動画 (.mov) がストレージ上から欠損している状態
    const depsWithMissingFile = {
      listEligible: async () => sampleRows,
      verifyObject: async (key: string) => {
        if (key.endsWith('.mov')) throw new Error('ENOENT');
      },
      claimForProcessing: async () => true,
      log: () => {},
    };

    // When: 再変換処理を実行する
    const action = () => runReprocess({ apply: true }, depsWithMissingFile);

    // Then: 欠損したメディア ID (media-1) を明示したエラーで中断される
    await assert.rejects(action, /media-1/);
  });
});
