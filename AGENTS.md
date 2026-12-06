# AGENTS.md

このリポジトリ（`tsumugi`）で作業するときは、**作業内容に応じて以下のガイドラインを最初に読んでから**着手してください。

## ガイドライン一覧

| 作業内容 | 最初に読むファイル |
|---|---|
| すべての作業（必読） | [`guideline/overview.md`](./guideline/overview.md) |
| AI コーディング時の原則・禁止事項・契約変更手順（必読） | [`guideline/ai-coding.md`](./guideline/ai-coding.md) |
| バックエンド（`apps/hata`）・API・DB・ストレージ | [`guideline/backend.md`](./guideline/backend.md) |
| フロントエンド（`apps/ito`）・UI / UX・状態管理 | [`guideline/frontend.md`](./guideline/frontend.md) |
| コードレビュー・リファクタリング・PR 前の最終確認 | [`guideline/review.md`](./guideline/review.md) |

## 作業完了前の必須チェック

変更を終えたら、最低限以下が通ることを確認してください。

```sh
pnpm typecheck
pnpm test
pnpm --filter @tsumugi/hata build
```
