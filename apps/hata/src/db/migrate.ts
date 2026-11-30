import { sql } from './client.js';

/**
 * 冪等に再実行可能なスキーママイグレーション定義。
 * 本番コンテナ起動時に自動実行され、既存テーブルへの列・インデックス追加も安全に行う。
 */
const MIGRATION_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS families (
    id         UUID PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS users (
    id            UUID PRIMARY KEY,
    family_id     UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    email         TEXT NOT NULL UNIQUE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('owner', 'member')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS invites (
    id         UUID PRIMARY KEY,
    family_id  UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    code_hash  TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS media (
    id                     UUID PRIMARY KEY,
    family_id              UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    author_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind                   TEXT NOT NULL CHECK (kind IN ('image', 'video')),
    status                 TEXT NOT NULL CHECK (status IN ('uploading', 'processing', 'ready', 'failed')),
    caption                TEXT,
    original_key           TEXT NOT NULL,
    processed_key          TEXT,
    thumbnail_key          TEXT,
    mime_type              TEXT NOT NULL,
    byte_size              BIGINT NOT NULL,
    paired_video_key       TEXT,
    paired_video_mime_type TEXT,
    paired_video_byte_size BIGINT,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,

  // Live Photo・永続ジョブキュー対応のための追加カラム（既存環境向け）
  'ALTER TABLE media ADD COLUMN IF NOT EXISTS paired_video_key TEXT',
  'ALTER TABLE media ADD COLUMN IF NOT EXISTS paired_video_mime_type TEXT',
  'ALTER TABLE media ADD COLUMN IF NOT EXISTS paired_video_byte_size BIGINT',
  'ALTER TABLE media ADD COLUMN IF NOT EXISTS processed_paired_video_key TEXT',
  'ALTER TABLE media ADD COLUMN IF NOT EXISTS conversion_attempts INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE media ADD COLUMN IF NOT EXISTS conversion_next_at TIMESTAMPTZ NOT NULL DEFAULT now()',

  // weaver のジョブ取得（processing かつ実行可能時刻順）とタイムライン一覧用の複合インデックス
  `CREATE INDEX IF NOT EXISTS media_pending_idx
    ON media (conversion_next_at)
    WHERE status = 'processing'`,
  `CREATE INDEX IF NOT EXISTS media_family_created_idx
    ON media (family_id, created_at DESC, id DESC)`,

  // weaver ワーカーの生存監視テーブル
  `CREATE TABLE IF NOT EXISTS worker_health (
    id      TEXT PRIMARY KEY,
    seen_at TIMESTAMPTZ NOT NULL
  )`,
];

try {
  for (const statement of MIGRATION_STATEMENTS) {
    await sql.unsafe(statement);
  }
  console.log('Database migration complete');
} finally {
  await sql.end();
}
