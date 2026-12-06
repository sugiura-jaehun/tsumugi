# Tsumugi

家庭内ネットワークで家族の写真・動画を共有するアプリです。`ito`（Expo）、`hata`（Fastify API）、PostgreSQL、Redisと、隣接リポジトリの `weaver`（Rust/ffmpeg）をDocker Composeで起動します。

## リポジトリ構成

```text
tsumugi/
├── AGENTS.md             # AI エージェント向け入口（guideline/ への参照）
├── guideline/            # 全体・バックエンド・フロントエンド・レビュー規約
├── packages/contracts/   # hata / ito 間で共有する API 契約型 (@tsumugi/contracts)
├── apps/hata/            # Fastify API サーバー（認証・家族管理・アップロード・署名配信）
│   └── src/
│       ├── app.ts        # Fastify インスタンス構築・プラグイン登録
│       ├── server.ts     # 起動エントリポイントとグレースフルシャットダウン
│       ├── routes/       # ドメイン別 HTTP ルート (auth / family / uploads / media / files / health)
│       ├── auth.ts       # scrypt ハッシュ（定数時間ダミー検証付き）・招待コード・JWT / owner 認可
│       ├── rateLimit.ts  # Redis アトミック Lua カウンタによる認証レート制限（障害時フェイルオープン）
│       ├── storage.ts    # 原本/変換済み 2 ルート管理・パストラバーサル防御・ドメイン分離 HMAC 署名 URL
│       ├── range.ts      # HTTP Byte Range ヘッダパーサ
│       ├── reprocess.ts  # 既存メディア再変換メンテナンス CLI
│       └── errors.ts     # ZodError / AppError 共通エラーハンドラ
├── apps/ito/             # Expo / React Native フロントエンド
│   └── src/
│       ├── components/   # 認証・家族管理・招待・カード・プレビュー・選択バー
│       ├── hooks/        # カーソル一覧・処理中ポーリングフック
│       ├── services/     # API クライアント・端末/Web ダウンロード
│       └── theme/        # デザイントークン（カラーパレット）
├── deploy/nginx/         # Debian ホスト向けリバースプロキシ設定例
├── docs/                 # 配備手順・運用/復旧手順
└── tests/                # Docker 統合テスト・強制終了復旧テスト
```

## ローカル起動

1. `cp .env.example .env` を実行し、パスワードと `JWT_SECRET` を変更します。
2. 実機から使う場合は、`.env` の `TSUMUGI_LAN_HOST` と `EXPO_PUBLIC_API_URL` をDockerを動かすMacの家庭内LAN IPにします。
3. `docker compose up --build` を実行します。
4. Expo Goまたは開発ビルドでMetroのQRコードを開きます。最初の登録者が家族の管理者になります。

APIのヘルスチェックは `http://localhost:3000/health`、Swagger UI（OpenAPI 3.1）は `http://localhost:3000/docs`（JSON は `/docs/json`）です。ローカルでは原本を `./storage`、変換済みを `./derived-storage` に保存します。

## Mac weaver + Debian 13 hata

**原本の実体はweaverの追加SSD、変換済みの実体はhataのローカルディスクです。** 2つのディレクトリを逆方向にNFS共有します。weaverは変換後、hataのNFSフォルダへ書き込みます。hataはそのローカルフォルダから配信します。

| 保存内容 | 実体のあるサーバー | hataからの参照 | weaverからの参照 |
|---|---|---|---|
| 原本・Live Photoの原動画 | weaverの追加SSD | NFS経由でアップロードを書き込む | ローカルSSDから読む |
| 変換済みJPEG/MP4・サムネイル | hata | ローカルディスクから配信 | NFS経由で書き込む |

実際の設定は [Mac / Debian 13 配備手順](docs/deployment.md) を参照してください。Macの原本は `/Volumes/WeaverSSD/tsumugi` を `nfsd` で公開し、DebianでNFSv3マウントします。変換先はMacのDocker DesktopからDebianのNFSv4を直接マウントします。

Debian側はホスト上のNginxからDocker内のhataへ転送します。hataの3000番ポートは `127.0.0.1` のみで待ち受けます。設定例は `deploy/nginx/tsumugi.conf`、hata用のComposeは `compose.hata.yml`、Mac用のComposeは隣接する `weaver/docker-compose.yml` です。

同梱Nginx設定はLAN内HTTPの疎通確認用です。HTTPS用の証明書設定、MacとDebianで異なるNFSの設定・UID対応・起動順序も配備手順に記載しています。コンテナ内では原本が `/storage`、変換済みが `/derived` ですが、実体は別のサーバーです。

## メディア処理

写真、動画、Live Photoをhataにアップロードすると、原本はNFS経由でweaverのSSDに保存されます。全種類が `processing` になり、PostgreSQL上の永続ジョブとしてweaverが変換します。Redisはログイン・新規登録のブルートフォース対策（短期レート制限）と稼働監視に使用し、Redis停止中も変換ジョブは失われません。

- 写真（HEIC/JPEG/PNG/WebP）: 長辺最大2560pxのJPEGと長辺最大640pxのJPEGサムネイル。向きを補正し、透明部分は白背景にします。アニメーション画像は先頭フレームを使用します。
- 動画: H.264/AAC MP4とJPEGサムネイル。
- Live Photo: 静止画をJPEG、ペア動画をH.264/AAC MP4に変換し、JPEGサムネイルも作成します。

原本は変更しません。weaverの一時ディレクトリで全変換を終えた後、hataのNFSフォルダへ `.writing` ファイルとしてコピーし、同期・リネームします。すべてのファイルの保存が成功してからDBを `ready` に更新します。失敗時は `failed` となり、途中結果のURLは公開しません。

```text
weaver SSD /Volumes/WeaverSSD/tsumugi/{familyId}/
  original/{mediaId}.{元拡張子}
  live/{mediaId}.{元動画拡張子}

hata /srv/tsumugi/derived/{familyId}/
  processed/{mediaId}.jpg          # 写真・Live Photo
  processed/{mediaId}.mp4          # 動画
  processed/{mediaId}.live.mp4     # Live Photoの変換動画
  thumbnails/{mediaId}.jpg
```

DBは原本の `original_key` / `paired_video_key` と変換済みの `processed_key` / `processed_paired_video_key` / `thumbnail_key` を別々に保持します。アプリは15分有効のhataの署名URLで変換済みを閲覧します。Live Photoは変換JPEG/MP4を写真・動画の切替で表示します。Apple固有のネイティブLive Photoとしての再保存は行いません（現在のダウンロード操作は静止画を保存）。

監視、再試行、更新順序、バックアップ・復元は [運用手順](docs/operations.md) を参照してください。

### 既存データの移行

旧構成の原本ディレクトリ構造を維持してweaverのSSDに配置してください。旧 `STORAGE_HOST_PATH` は `ORIGINAL_STORAGE_HOST_PATH` に変更し、hata用の `DERIVED_STORAGE_HOST_PATH` を追加します。旧変換済みファイルは自動削除・移動しません。既存画像と動画を新しいhata側保存先へ再生成するには、DBマイグレーション後、新weaverを起動して以下を実行します。

```sh
# 対象件数と原本の存在確認（変更なし）
docker compose --env-file .env.hata -f compose.hata.yml exec hata node dist/reprocess.js
# ready / failed の既存メディアを再変換
docker compose --env-file .env.hata -f compose.hata.yml exec hata node dist/reprocess.js --apply
```

再変換が終わるまで対象は処理中になります。旧変換ファイルも残るため、新しい配信を確認した後に必要に応じて整理してください。先にhataのDBマイグレーションを適用してから新weaverを起動します。

`EXPO_PUBLIC_*` はアプリに埋め込まれる公開値です。パスワードやJWTシークレットを入れないでください。

## 検証

```sh
pnpm typecheck
pnpm test
docker build --target test -t tsumugi-weaver-media-test ../weaver
docker run --rm tsumugi-weaver-media-test
docker compose -p tsumugi-media-test -f compose.test.yml up -d --build postgres redis hata weaver fixtures
docker compose -p tsumugi-media-test -f compose.test.yml run --rm --build test
# 3回再試行・停止検知・変換中強制終了からの復旧
sh tests/recovery.sh
# 上記の専用テスト環境だけを削除（本来のstorageには触れない）
docker compose -p tsumugi-media-test -f compose.test.yml down -v

# ito 画面 E2E（PC Chrome + スマホ Android Chrome）
docker compose -p tsumugi-web-e2e -f compose.e2e.yml up -d --build postgres redis hata weaver ito-web
docker compose -p tsumugi-web-e2e -f compose.e2e.yml run --rm --build e2e
docker compose -p tsumugi-web-e2e -f compose.e2e.yml down -v
```

統合テストは独立したDockerボリュームを使い、JPEG/PNG/HEIC/動画/Live Photoのアップロード、原本保持、変換先分離、hata配信、失敗時の非公開を確認します。2台間のNFSマウントと実機での再生は配備先で確認してください。
