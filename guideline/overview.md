# 全体ガイドライン（tsumugi）

## 1. プロジェクトの前提

- **家庭内 Wi-Fi 限定**: 家族の写真・動画を外部クラウドに出さず、LAN 内だけで共有する前提で設計する。
- **原本と閲覧用の分離**: 無劣化の原本は `weaver` 側の SSD、軽量な閲覧用ファイルは `hata` 側のローカルディスクに置く。
- **重い処理はクライアントに持たせない**: 動画・HEIC 変換は `ito` で行わず、`hata` 経由で `weaver`（別リポジトリ）に任せる。
- **ハイブリッドリポジトリ構成**: API 契約型（`@tsumugi/contracts`）を共有する `ito`・`hata` はこのモノレポで一体管理し、ランタイム・依存ツール（Rust / FFmpeg / ImageMagick）と配備先マシンが異なる `weaver` は独立リポジトリへ分離する。
- **DB と Redis の役割分担**: 変換ジョブの正本は PostgreSQL（`FOR UPDATE SKIP LOCKED` によるクラッシュ耐性のある永続キュー）とし、Redis は認証系の短期レート制限と稼働監視に用いる（Redis 停止時も変換ジョブや閲覧を止めない）。

## 2. リポジトリ内の役割分担

| パス | 役割 |
|---|---|
| `packages/contracts/` | `hata` と `ito` で共有する API 契約型（`.d.ts`）。API の入出力を変えるときはここを単一の正本にする。 |
| `apps/hata/` | Fastify API サーバー（認証・家族管理・アップロード・署名 URL 配信・DB マイグレーション）。 |
| `apps/ito/` | Expo / React Native フロントエンド（iOS / Android / Web）。 |
| `tests/` | Docker Compose 上で動かす統合テストと強制終了復旧テスト。 |

## 3. 依存関係とビルド互換

- 本番 Dockerfile は `pnpm install --frozen-lockfile` を使うため、理由なくパッケージを追加・更新しない。
- `apps/hata` の本番ビルド出力先（`dist/server.js`, `dist/db/migrate.js`, `dist/reprocess.js`）の構造を壊さない。
- `.env` や認証情報、実メディアファイルは絶対にコミットしない。

## 4. コメントとドキュメントの方針

- コメントは**日本語**で統一する。
- コードを読めばわかる「何をしているか（What）」ではなく、**「なぜその設計・制約にしているのか（Why）」**を簡潔に書く。
- 同じ説明を複数ファイルに重複させず、詳細がある場合はリンクで参照する。
