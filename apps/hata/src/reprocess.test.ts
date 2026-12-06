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
    const verifiedKeys: string[] = [];
    let claimCalls = 0;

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

    assert.deepEqual(result, { eligible: 2, enqueued: 0 });
    assert.equal(claimCalls, 0);
    assert.deepEqual(verifiedKeys, [
      'family-1/original/media-1.heic',
      'family-1/live/media-1.mov',
      'family-1/original/media-2.mov',
    ]);
  });

  it('--apply 指定時は status 一致レコードのみ processing へ再登録する', async () => {
    const claimedIds: string[] = [];

    const result = await runReprocess(
      { apply: true },
      {
        listEligible: async () => sampleRows,
        verifyObject: async () => {},
        claimForProcessing: async (id) => {
          claimedIds.push(id);
          // 2 件目は並行更新済みで 0 件更新だったケースを模擬
          return id === 'media-1';
        },
        log: () => {},
      },
    );

    assert.deepEqual(result, { eligible: 2, enqueued: 1 });
    assert.deepEqual(claimedIds, ['media-1', 'media-2']);
  });

  it('原本ファイルが欠損している場合は対象メディア ID を含むエラーで中断する', async () => {
    await assert.rejects(
      () =>
        runReprocess(
          { apply: true },
          {
            listEligible: async () => sampleRows,
            verifyObject: async (key) => {
              if (key.endsWith('.mov')) throw new Error('ENOENT');
            },
            claimForProcessing: async () => true,
            log: () => {},
          },
        ),
      /media-1/,
    );
  });
});
