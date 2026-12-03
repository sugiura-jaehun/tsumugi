# フロントエンドガイドライン（apps/ito）

## 1. コンポーネント・状態管理の設計

- `App.tsx` に画面・モーダル・スタイルを詰め込まない。画面単位・機能単位で `src/components/` に分割する。
- データ取得やポーリングなどの副作用ロジックは `src/hooks/` へ切り出す（例: `useMediaFeed`）。
- API 通信と保存処理は `src/services/` にまとめ、コンポーネントから直接 `fetch` を散らさない。
- プラットフォーム固有の処理（端末保存と Web ダウンロードなど）は `.native.ts` / `.web.ts` に分離し、共通処理は `.shared.ts` に寄せる。

## 2. スタイルと UI / UX

- カラーコードの直書きを避け、`src/theme/colors.ts` のデザイントークンを使う。
- `StyleSheet.create` は 1 プロパティ 1 行で整形し、見通しを保つ。
- 大量メディアの一覧には `@shopify/flash-list`、画像表示には `expo-image` を使う。
- UI の操作感・導線・余白の最終調整は実機での触り心地を重視し、勝手に大きなレイアウト変更をしない。
- 操作要素には `accessibilityRole` / `accessibilityLabel` を付け、エラーメッセージには `accessibilityRole="alert"` を付ける。

## 3. 型安全性・リソース管理・セキュリティ

- 型定義は `@tsumugi/contracts` をベースにし、重複定義を増やさない。
- 非 null アサーション（`!`）や `any` は使わず、ガード節や明確な条件分岐で型を絞り込む。
- `setTimeout` や非同期コールバックを使うコンポーネントでは、`useEffect` のクリーンアップで確実にタイマー解除・キャンセル処理を行う。
- 同じローカルファイル URI を複数回 `fetch` しない（Blob は 1 回読み込んで再利用する）。
- `EXPO_PUBLIC_*` はアプリ本体に埋め込まれる公開値のため、トークンやパスワードなど秘密情報を絶対に置かない。

## 4. E2E テスト方針

- 画面操作の変更時は `tests/e2e/web.e2e.mjs`（PC Chrome + スマホ Android Chrome `Pixel 7`）および Android APK スモークフロー（`tests/e2e/android/smoke.yaml`）のケースが仕様と合っているか確認する。
- テストケースは日本語で記述し、人間が読んで主要ユーザーフローと端末差分（ホバー／タッチ、レイアウト崩れ、確認ダイアログ）を把握できる状態を保つ。
