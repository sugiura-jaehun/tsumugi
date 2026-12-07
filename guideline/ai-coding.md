# AI コーディングガイドライン（tsumugi）

AI エージェント（Codex / Claude / Antigravity / Cursor 等）を用いて実装・修正・リファクタリングを行う際は、既存の設計品質と安全性を維持するため以下のルールを厳守する。

## 1. 契約ファーストの変更順序（Single Source of Truth）

API のリクエスト・レスポンス・ステータスを変更する場合は、推測で片側だけ修正せず、必ず以下の順序で一気通貫に更新する。

1. `packages/contracts/src/index.d.ts`（共有 API 契約型の正本）
2. `apps/hata/src/routes/<domain>.ts`（Zod スキーマとビジネスロジック）
3. `apps/hata/src/routes/<domain>.openapi.ts` および `src/openapi.ts`（OpenAPI 3.1 定義）
4. `apps/hata/src/routes/<domain>.test.ts`（`openapi.test.ts` の 1 対 1 一致検証を含む）
5. `apps/ito/src/services/api.ts` および関連コンポーネント・フック

隣接リポジトリ `weaver` と共有する **DB カラム・`status` 値・ストレージキー構造（`{familyId}/{category}/{fileName}`）・`CLAIM_NEXT_JOB_SQL` 先頭文字列** を変更する場合は、ワークスペースルートの `../AGENTS.md` の横断不変条件を必ず確認する。

## 2. AI が出しやすい不具合を防ぐ設計原則

- **外部依存の注入（DI）を徹底する**: DB・Redis・ファイルシステム・現在時刻などの副作用は、ルート登録関数やロジック関数のデフォルト引数（`repo` / `deps` / `options`）として受け取り、実インフラなしでミリ秒単位の単体テストが書ける構造を保つ。
- **CLI エントリポイントの副作用分離**: `reprocess.ts` 等の運用スクリプトは、`import` されただけで DB 接続や終了処理が走らないよう純粋な実行関数をエクスポートし、直接実行判定（`import.meta.url`）のブロック内でのみ起動する。
- **非同期競合・セッション境界の保護**: フロントエンドの `useEffect`・ページネーション・ポーリング処理では、ログアウトやトークン切替時に進行中の古いレスポンスを破棄（世代カウンタやクリーンアップフラグ）し、前セッションのデータ混入や不要なエラーアラートを防ぐ。
- **外部 API 戻り値のステータス確認**: `fetch` や `FileSystem.downloadAsync` など HTTP 4xx/5xx でも例外を投げない API では、必ず HTTP ステータスコードを検証し、一時ファイルを確実に削除する。

## 3. 禁止事項（ガードレール）

- **テストの形骸化禁止**: テストを通すためにアサーションを削除・緩和したり、`any`・`@ts-ignore`・`@ts-expect-error`・非 null アサーション（`!`）で型エラーを握り潰したりしない。
- **ロックファイル互換の維持**: 本番 Dockerfile と CI は `pnpm install --frozen-lockfile` で動作する。明確な理由とロックファイル更新なしに `package.json` の依存パッケージを追加・変更しない。
- **E2E セレクタの無断変更禁止**: `tests/e2e/web.e2e.mjs`（Playwright）や `tests/e2e/android/smoke.yaml`（Maestro）は画面上のロール・ボタン名・プレースホルダーを参照している。ラベルや `accessibilityLabel` を変える場合は必ず E2E シナリオとの整合を確認する。
- **ハルシネーションの防止**: 存在しない Expo / Fastify API や環境変数を推測で記述しない。仕様や UI 方針に曖昧さがある場合は、独断で大きな変更を行わず人間に確認する。

## 4. セキュリティ・同時実行の必須チェック

AI がコードを生成・修正した際は、特に見落とされやすい以下の観点をセルフレビューする。

- 認証後の全 SQL（`SELECT` / `UPDATE` / `DELETE` / カーソル検索）に `family_id` 境界が含まれているか。
- パスワード・トークン検証で応答時間差による情報漏えい（未登録メール時の KDF スキップや非定数時間比較）が起きていないか。
- 署名付き URL が `status === 'ready'` かつ変換済みカテゴリ（`processed` / `thumbnails`）のみに制限され、JWT 秘密鍵と用途別ドメイン分離されているか。
- 入力不備（不正な `Content-Type` や非ストリームボディ等）が未捕捉例外の 500 エラーにならず、4xx として安全に処理されるか。

## 5. 仕様としての日本語テストと段階的検証

- 単体・結合・E2E テストは、人間が見出しを読むだけで仕様の過不足（正常系・異常系・境界値・権限・競合）を監査できるよう自然な日本語で記述し、テスト本体は `Given / When / Then` コメントで前提・操作・期待結果を明確に区切る。
- 作業完了前に必ず以下のコマンドを順に実行し、すべて成功することを確認する。

```sh
pnpm typecheck
pnpm test
pnpm --filter @tsumugi/hata build
```
