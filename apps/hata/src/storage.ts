import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from './config.js';
import { AppError } from './errors.js';

const ORIGINAL_DIRECTORIES = new Set(['original', 'live']);
const DERIVED_DIRECTORIES = new Set(['processed', 'thumbnails']);
const ALLOWED_DIRECTORIES = new Set([...ORIGINAL_DIRECTORIES, ...DERIVED_DIRECTORIES]);
const DOWNLOAD_URL_TTL_MS = 15 * 60 * 1000;
const DOWNLOAD_SIGNING_CONTEXT = 'tsumugi:file-download:v1';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.heic': 'image/heic',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.mov': 'video/quicktime',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const originalRoot = resolve(config.ORIGINAL_STORAGE_ROOT);
const derivedRoot = resolve(config.DERIVED_STORAGE_ROOT);

export type StorageRoots = {
  originalRoot: string;
  derivedRoot: string;
};

const defaultRoots: StorageRoots = { originalRoot, derivedRoot };

/**
 * 論理ストレージキー (`{familyId}/{category}/{fileName}`) を物理パスへ解決する。
 *
 * - 原本系 (`original`, `live`) は `ORIGINAL_STORAGE_ROOT` へ
 * - 変換済み系 (`processed`, `thumbnails`) は `DERIVED_STORAGE_ROOT` へ振り分ける
 * - セグメント数・許可ディレクトリ・`resolve` 後のプレフィックス検証でパストラバーサルを防止する
 */
export function resolveStoragePath(key: string, roots: StorageRoots = defaultRoots): string {
  const parts = key.split('/');
  if (parts.length !== 3 || parts.some((part) => !part || part === '.' || part === '..')) {
    throw new AppError(400, '不正なストレージキーです。');
  }

  const category = parts[1];
  if (!ALLOWED_DIRECTORIES.has(category)) {
    throw new AppError(400, '不正なストレージキーです。');
  }

  const root = ORIGINAL_DIRECTORIES.has(category)
    ? resolve(roots.originalRoot)
    : resolve(roots.derivedRoot);
  const target = resolve(root, key);
  if (!target.startsWith(`${root}${sep}`)) {
    throw new AppError(400, '不正なストレージキーです。');
  }

  return target;
}

/**
 * 原本・変換済みの両ストレージルートがマウント済みディレクトリであることを確認する。
 * 変換済みディレクトリは hata から読み取り専用でマウントされる運用を前提とする。
 */
export async function ensureStorage(roots: StorageRoots = defaultRoots): Promise<void> {
  for (const root of [roots.originalRoot, roots.derivedRoot]) {
    if (!(await stat(root)).isDirectory()) {
      throw new Error(`Storage is not a directory: ${root}`);
    }
  }
}

let inFlightStorageProbe: Promise<void> | undefined;

/**
 * `/ready` 向けのストレージ疎通検査。
 *
 * hard マウントされた NFS がハングした場合にプローブが多重起動しないよう、
 * 実行中の Promise を再利用して単一フライトに保つ。
 */
export function checkStorage(roots: StorageRoots = defaultRoots): Promise<void> {
  inFlightStorageProbe ??= (async () => {
    await ensureStorage(roots);
    await readdir(resolve(roots.derivedRoot));

    const probePath = resolve(resolve(roots.originalRoot), `.hata-health-${randomUUID()}`);
    const file = await open(probePath, 'wx');
    try {
      await file.writeFile('ok');
      await file.sync();
    } finally {
      await file.close();
      await rm(probePath, { force: true });
    }
  })().finally(() => {
    inFlightStorageProbe = undefined;
  });

  return inFlightStorageProbe;
}

/**
 * リクエストストリームを一時ファイルへ書き出し、厳密なサイズ検証後に配置先へリネームする。
 * 予定サイズを超過した時点でストリームを中断し、途中ファイルは必ず削除する。
 */
export async function storeObject(
  key: string,
  body: Readable,
  expectedSize: number,
  roots: StorageRoots = defaultRoots,
): Promise<void> {
  const target = resolveStoragePath(key, roots);
  const temporaryPath = `${target}.uploading-${randomUUID()}`;
  await mkdir(dirname(target), { recursive: true });

  let received = 0;
  const sizeLimiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      if (received > expectedSize) {
        callback(new AppError(413, 'アップロードサイズが予定値を超えました。'));
        return;
      }
      callback(null, chunk);
    },
  });

  try {
    await pipeline(body, sizeLimiter, createWriteStream(temporaryPath, { flags: 'wx' }));
    if (received !== expectedSize) {
      throw new AppError(400, 'アップロードサイズが予定値と一致しません。');
    }
    await rename(temporaryPath, target);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** ストレージ上のファイル存在と実バイト数を検証する。 */
export async function verifyObject(
  key: string,
  roots: StorageRoots = defaultRoots,
): Promise<{ ContentLength: number }> {
  const info = await stat(resolveStoragePath(key, roots));
  return { ContentLength: info.size };
}

const READONLY_FS_ERROR_CODES = new Set(['EROFS', 'EACCES', 'EPERM']);

/**
 * ストレージ上のファイルを削除する。
 *
 * - 存在しないファイルは冪等に無視する。
 * - `DERIVED_STORAGE_ROOT` は hata から読み取り専用マウントされる運用を前提とするため、
 *   読み取り専用ファイルシステム起因のエラー (`EROFS` / `EACCES` / `EPERM`) は失敗扱いにしない。
 */
export async function deleteObjectIfWritable(
  key: string,
  roots: StorageRoots = defaultRoots,
): Promise<boolean> {
  const filePath = resolveStoragePath(key, roots);
  try {
    await rm(filePath, { force: true });
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code && READONLY_FS_ERROR_CODES.has(code)) {
      return false;
    }
    throw error;
  }
}

/** 配信対象ファイルのメタデータと範囲読み込み対応ストリーム生成関数を返す。 */
export async function openObject(key: string, roots: StorageRoots = defaultRoots) {
  const filePath = resolveStoragePath(key, roots);
  const info = await stat(filePath);
  const contentType = CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';

  return {
    contentType,
    size: info.size,
    stream: (start?: number, end?: number) => createReadStream(filePath, { start, end }),
  };
}

function deriveDownloadSigningKey(secret: string): Buffer {
  // JWT 署名鍵と同じ環境変数を使いつつ、HMAC サブキー導出により用途間のトークン混同を防ぐ。
  return createHmac('sha256', secret).update(DOWNLOAD_SIGNING_CONTEXT).digest();
}

function signPayload(payload: string, secret: string): string {
  return createHmac('sha256', deriveDownloadSigningKey(secret)).update(payload).digest('base64url');
}

function isDerivedStorageKey(key: string): boolean {
  const parts = key.split('/');
  return parts.length === 3 && DERIVED_DIRECTORIES.has(parts[1]);
}

/**
 * 15 分間有効な HMAC-SHA256 署名付きダウンロードトークンを発行する。
 * EXIF 除去済みの変換済みカテゴリ（`processed` / `thumbnails`）のみ署名を許可する。
 */
export function createDownloadToken(
  key: string,
  options: { now?: number; ttlMs?: number; secret?: string; roots?: StorageRoots } = {},
): string {
  resolveStoragePath(key, options.roots);
  if (!isDerivedStorageKey(key)) {
    throw new AppError(400, '原本ファイルへの署名URLは発行できません。');
  }

  const now = options.now ?? Date.now();
  const ttlMs = options.ttlMs ?? DOWNLOAD_URL_TTL_MS;
  const secret = options.secret ?? config.JWT_SECRET;
  const payload = Buffer.from(JSON.stringify({ exp: now + ttlMs, key })).toString('base64url');
  return `${payload}.${signPayload(payload, secret)}`;
}

/** 変換済みメディア閲覧用の署名付き URL を生成する。 */
export function createDownloadUrl(key: string): string {
  const token = createDownloadToken(key);
  return `${config.API_PUBLIC_ENDPOINT}/v1/files?token=${token}`;
}

/**
 * 署名付きダウンロードトークンの署名・有効期限・キー形式を検証し、対象ストレージキーを返す。
 */
export function readDownloadToken(
  token: string,
  options: { now?: number; secret?: string; roots?: StorageRoots } = {},
): string {
  const separator = token.lastIndexOf('.');
  if (separator < 1) {
    throw new AppError(404, '無効なダウンロードURLです。');
  }

  const secret = options.secret ?? config.JWT_SECRET;
  const now = options.now ?? Date.now();
  const payload = token.slice(0, separator);
  const supplied = Buffer.from(token.slice(separator + 1), 'base64url');
  const expected = Buffer.from(signPayload(payload, secret), 'base64url');

  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw new AppError(404, '無効なダウンロードURLです。');
  }

  const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as { key?: unknown }).key !== 'string' ||
    typeof (parsed as { exp?: unknown }).exp !== 'number'
  ) {
    throw new AppError(404, '無効なダウンロードURLです。');
  }

  const { key, exp } = parsed as { key: string; exp: number };
  if (!key || !Number.isSafeInteger(exp) || exp < now) {
    throw new AppError(404, 'ダウンロードURLの有効期限が切れています。');
  }

  resolveStoragePath(key, options.roots);
  if (!isDerivedStorageKey(key)) {
    throw new AppError(404, '無効なダウンロードURLです。');
  }
  return key;
}

/** クライアントがバイナリを PUT 送信するためのアップロード URL を組み立てる。 */
export function createUploadUrl(mediaId: string, paired = false): string {
  const segment = paired ? 'paired-content' : 'content';
  return `${config.API_PUBLIC_ENDPOINT}/v1/uploads/${mediaId}/${segment}`;
}
