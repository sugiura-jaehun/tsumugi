# 運用・復旧

## 監視

`GET /health` はプロセスの生存確認です。`GET /ready` はDB・Redis・原本側の一時ファイル書込み/同期/削除・変換先の参照・weaverの生存時刻を確認し、異常時503を返します。内部パスや接続情報は返しません。本番Composeは `/ready` を監視します。Dockerのunhealthyは通知や再起動を自動実施しないので、運用の監視先からも確認してください。

weaverは10秒ごとに原本の参照とhata側変換先への書込み・同期を確認します。NFS断は最大45秒程度でworkerチェックに反映されます。ホスト側の `mountpoint /mnt/weaver-originals`、Macの `diskutil info /Volumes/WeaverSSD` も確認してください。空ディレクトリへの取り違えやディスク残量はこのAPIだけでは判定できません。

## 更新

旧weaverを停止 → 新hataを起動（DBマイグレーション）→ 新weaverを起動、の順序です。DBの `processing` が永続キューになり、旧Redisリストの通知は参照しません。通常の変換エラーは5秒間隔で最大3回、プロセス強制終了は再起動後に再処理します。`failed` は原因解消後、`node dist/reprocess.js` で確認してから `--apply` で再登録できます（readyも対象になるので件数を必ず確認）。

本番hataイメージにはコンパイル済みJSと本番依存だけを含め、pnpm/tsx/ito開発環境は含めません。コンテナ内の管理操作は `node dist/db/migrate.js` / `node dist/reprocess.js` を使います。

## バックアップ

必須は **PostgreSQL、Macの原本SSD、秘密設定** の3点です。変換済みも一緒に保存すれば復旧が早くなります。別ディスク・別端末に暗号化して保存し、Gitには登録しません。バックアップ先の容量と権限を事前確認してください。

整合性を優先する手順（メンテナンス停止あり）:

1. Debianのhataを停止してアップロードを止める。Macのweaverも停止する。DBは起動したまま。
2. Debianで `docker compose --env-file .env.hata -f compose.hata.yml exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > /安全な別ディスク/backup/database.dump`。終了コード0とファイルサイズを確認する。
3. Macの `/Volumes/WeaverSSD/tsumugi/` を、日時別の新しいバックアップディレクトリへ `rsync -a` 等でコピーする（`--delete` は使わない）。同じ停止期間中にDebianの `/srv/tsumugi/derived/` も任意でコピーする。
4. `.env.hata` とweaverの `.env`、NFS/Nginx設定をアクセス制限・暗号化して保存する。DBダンプの一覧を `pg_restore --list` で確認し、定期的に別環境で復元試験する。
5. hata・weaverを起動し、`/ready` と写真・動画・Live Photoの閲覧を確認する。

## 復元

1. **本番DBへ直接上書きせず**、新しい空のPostgreSQL17環境とストレージに復元する。hata/weaverは停止しておく。
2. 原本を元と同じ相対パス構造で戻す。変換済みのバックアップがあれば別のderivedルートに戻す。UID/GID、NFSマウント先を確認する。
3. 空DBへ `pg_restore --no-owner --no-privileges -U <DBユーザー> -d <空のDB名> <database.dump>` を実行し、全処理成功を確認する。既存DBを消す `--clean` は使わない。
4. 新hataを起動しマイグレーションを適用、weaverを起動する。変換済みを復元しなかった場合は `node dist/reprocess.js` で原本存在確認後、`node dist/reprocess.js --apply` で再生成する。processingは自動復旧する。未完了uploadingはアプリから再アップロードが必要。
5. 元の件数、サンプル原本のハッシュ、全種別の閲覧、署名URLの権限を確認してから本番の接続先を切り替える。旧環境とバックアップは確認完了まで保持する。

Redisは現在の変換ジョブの正本ではなく、復元時に旧リストを戻す必要はありません。上記は復旧手順であり、バックアップの実行・スケジューリングは別途必要です。
