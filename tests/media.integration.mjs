import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';

/**
 * Docker Compose 統合テスト（compose.test.yml 専用）。
 *
 * JPEG / PNG / HEIC / 動画 / Live Photo（正常・破損）を一通りアップロードし、
 * 原本保持・変換先分離・署名 URL・HTTP Range 配信・改ざん拒否・一時ファイル残存なしを検証する。
 */
const API_BASE = 'http://hata:3000';
const POLL_MAX_ATTEMPTS = 100;
const POLL_INTERVAL_MS = 300;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestJson(path, options = {}, token) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  assert.ok(
    response.ok,
    `${path}: ${response.status} ${response.ok ? '' : await response.text()}`,
  );
  return response.status === 204 ? undefined : response.json();
}

async function waitForConversion(mediaId, token) {
  for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt += 1) {
    const item = await requestJson(`/v1/media/${mediaId}`, {}, token);
    if (item.status === 'ready' || item.status === 'failed') {
      return item;
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`media ${mediaId} did not finish conversion in time`);
}

async function verifySignedAssetDelivery(url) {
  assert.ok(url);
  const signedToken = new URL(url).searchParams.get('token');
  const [payload, signature] = signedToken.split('.');
  const { key } = JSON.parse(Buffer.from(payload, 'base64url'));

  assert.ok(key.includes('/processed/') || key.includes('/thumbnails/'));

  const expected = await readFile(`/derived/${key}`);
  const served = await fetch(url);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), key.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg');
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), expected);

  // HTTP Byte Range (206 Partial Content) の 3 パターンを検証
  const rangeCases = [
    ['bytes=0-9', 0, 9],
    ['bytes=-10', expected.length - 10, expected.length - 1],
    ['bytes=10-', 10, expected.length - 1],
  ];
  for (const [range, start, end] of rangeCases) {
    const partial = await fetch(url, { headers: { range } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get('content-range'), `bytes ${start}-${end}/${expected.length}`);
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), expected.subarray(start, end + 1));
  }

  // 範囲外レンジに対する 416 Range Not Satisfiable を検証
  const invalidRange = await fetch(url, { headers: { range: `bytes=${expected.length}-` } });
  assert.equal(invalidRange.status, 416);
  assert.equal(invalidRange.headers.get('content-range'), `bytes */${expected.length}`);

  // 変換済みファイルが原本 SSD 側に存在しないことを検証
  await assert.rejects(stat(`/storage/${key}`), 'derived output must not be on original SSD');

  // 署名改ざんトークンが拒否されることを検証
  const tampered = new URL(url);
  tampered.searchParams.set(
    'token',
    `${payload}.${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`,
  );
  const badSignature = await fetch(tampered);
  assert.equal(badSignature.status, 404);
}

const auth = await requestJson('/v1/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    email: 'test@example.invalid',
    password: 'integration-only-password',
    displayName: 'Test',
  }),
});
const { accessToken: token, user } = auth;
const sampleVideo = await readFile('/fixtures/video.mov');

// weaver の初回ハートビート反映までわずかな時間差があるため、/ready が 200 になるまで待機する。
let readyStatus = 0;
for (let attempt = 0; attempt < 30; attempt += 1) {
  readyStatus = (await fetch(`${API_BASE}/ready`)).status;
  if (readyStatus === 200) break;
  await sleep(500);
}
assert.equal(readyStatus, 200);

const testCases = [
  { name: 'photo.png', contentType: 'image/png', live: false, broken: false },
  { name: 'photo.jpeg', contentType: 'image/jpeg', live: false, broken: false },
  { name: 'photo.heic', contentType: 'image/heic', live: false, broken: false },
  { name: 'video.mov', contentType: 'video/quicktime', live: false, broken: false },
  { name: 'photo.heic', contentType: 'image/heic', live: true, broken: false },
  { name: 'photo.png', contentType: 'image/png', live: true, broken: true },
];

for (const { name, contentType, live, broken } of testCases) {
  const bytes = await readFile(`/fixtures/${name}`);
  const pairBytes = broken ? Buffer.from('invalid video') : sampleVideo;

  const started = await requestJson(
    '/v1/uploads',
    {
      method: 'POST',
      body: JSON.stringify({
        fileName: name,
        contentType,
        byteSize: bytes.length,
        ...(live
          ? {
              pairedVideo: {
                fileName: 'pair.mov',
                contentType: 'video/quicktime',
                byteSize: pairBytes.length,
              },
            }
          : {}),
      }),
    },
    token,
  );

  const uploaded = await fetch(started.uploadUrl, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': contentType },
    body: bytes,
  });
  assert.equal(uploaded.status, 204);

  if (live) {
    const pairedUpload = await fetch(started.pairedVideoUploadUrl, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'video/quicktime' },
      body: pairBytes,
    });
    assert.equal(pairedUpload.status, 204);
  }

  await requestJson(`/v1/uploads/${started.mediaId}/complete`, { method: 'POST' }, token);
  const item = await waitForConversion(started.mediaId, token);

  const sourceKey = `${user.familyId}/original/${started.mediaId}.${name.split('.').at(-1)}`;
  assert.deepEqual(await readFile(`/storage/${sourceKey}`), bytes, 'original bytes must not change');
  if (live) {
    assert.deepEqual(await readFile(`/storage/${user.familyId}/live/${started.mediaId}.mov`), pairBytes);
  }

  if (broken) {
    assert.equal(item.status, 'failed');
    assert.equal(item.playbackUrl, undefined);
    assert.equal(item.pairedVideoUrl, undefined);
    assert.equal(item.thumbnailUri, undefined);
    await assert.rejects(stat(`/derived/${user.familyId}/processed/${started.mediaId}.jpg`));
    console.log('PASS invalid Live Photo: failed, original retained, no output published');
    continue;
  }

  assert.equal(item.status, 'ready');
  assert.equal(
    item.kind,
    live ? 'livePhoto' : contentType.startsWith('video') ? 'video' : 'image',
  );

  const deliveryUrls = [item.playbackUrl, item.thumbnailUri, ...(live ? [item.pairedVideoUrl] : [])];
  for (const url of deliveryUrls) {
    await verifySignedAssetDelivery(url);
  }

  console.log(`PASS ${live ? 'Live Photo' : name}: upload → conversion → hata delivery, separate disks`);
}

const leftoverTempFiles = (await readdir('/derived', { recursive: true })).filter((name) =>
  name.endsWith('.writing'),
);
assert.equal(leftoverTempFiles.length, 0);

const listing = await requestJson('/v1/media', {}, token);
assert.equal(listing.items.length, testCases.length);
console.log('PASS list, per-item status, MIME types, signed URLs and temporary-file cleanup');
