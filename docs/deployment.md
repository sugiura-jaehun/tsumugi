# Mac weaver + Debian 13 hata

原本はMacの追加SSD、変換済みはDebianのディスクに保存します。以下のIP・パスは例です。実際の環境に合わせて変更してください。システム設定は各サーバーで適用します。

| 項目 | weaver | hata |
|---|---|---|
| OS | macOS + Docker Desktop | Debian 13 + Docker Engine / Compose |
| LAN IP | 192.168.1.20 | 192.168.1.10 |
| 原本 | /Volumes/WeaverSSD/tsumugi（追加SSD） | /mnt/weaver-originals（MacからNFSv3） |
| 変換済み | DockerのNFSボリューム /derived | /srv/tsumugi/derived（ローカルディスク） |
| HTTP | なし | Nginx → 127.0.0.1:3000 → hata |

Mac側でDebianのNFSをホストにマウントしてからDockerへ再共有する手順は使いません。Docker DesktopのLinux VMがDebianのNFSを直接マウントします。NFS接続できなければコンテナの起動が失敗するため、代わりにローカルの空フォルダへ出力することもありません。

## 1. Mac：原本SSDをNFS公開

SSDを `/Volumes/WeaverSSD` にマウントし、その中に `tsumugi` フォルダを作ります。既存SSDをフォーマットする必要はありません。APFSなどmacOSのNFSサーバーで公開できるローカルファイルシステムを使います。

```sh
diskutil info /Volumes/WeaverSSD
id -u
id -g
mkdir -p /Volumes/WeaverSSD/tsumugi
```

`mkdir` 前にSSDが実際にマウントされていることを確認してください。フォルダはMacの運用ユーザーで読み書きできる状態にします。`id` が返したUID/GIDを使い、Macの `/etc/exports` に次を追加します。例の `501:20` は実際の値に置き換えます。Linuxのexports構文とは異なります。

```text
/Volumes/WeaverSSD/tsumugi -mapall=501:20 -fspath=/Volumes/WeaverSSD 192.168.1.10
```

`-mapall` でDebianからの書き込みをMacの運用ユーザーに対応付けます。`-fspath` はSSDが外れているときに同名の別フォルダを公開しないための指定です。

```sh
sudo nfsd checkexports
sudo nfsd enable
sudo nfsd update
showmount -e localhost
```

macOSのファイアウォールでDebianからのNFS/RPC接続を許可します。MacのNFSサーバーにはNFSv3で接続します（2049だけでなくrpcbindやmountd等のRPCポートも必要）。ポート制限がある場合は `man nfs.conf` の固定ポート設定と `rpcinfo -p localhost` を確認します。スリープ中は原本のアップロードと変換が止まるので、サーバー運用時はMacの自動スリープを無効にします。

## 2. Debian：Macの原本をマウント

```sh
sudo apt update
sudo apt install nfs-common nfs-kernel-server nginx
sudo mkdir -p /mnt/weaver-originals
sudo mount -t nfs -o vers=3,proto=tcp,hard 192.168.1.20:/Volumes/WeaverSSD/tsumugi /mnt/weaver-originals
findmnt /mnt/weaver-originals
```

Debianの `/etc/fstab` に追加します。起動時のマウントに時間がかかる場合も、ローカルフォルダへ書き込まないようにします。

```text
192.168.1.20:/Volumes/WeaverSSD/tsumugi /mnt/weaver-originals nfs vers=3,proto=tcp,hard,_netdev 0 0
```

コンテナ起動前に `mountpoint -q /mnt/weaver-originals` が成功することを確認します。自動起動を設定する場合は、Dockerの再起動ポリシーより先にNFSをマウントする必要があります。専用サーバーなら `systemctl edit docker.service` で次の依存関係を追加できます（この場合、Mac停止時はDocker全体の起動も待機します）。

```ini
[Unit]
RequiresMountsFor=/mnt/weaver-originals /srv/tsumugi/derived
```

## 3. Debian：変換済みフォルダをMacにNFS公開

例ではDebianの保存用UID/GIDを `1000:1000` にします。両方のCompose環境変数の `STORAGE_UID` / `STORAGE_GID` も同じ値にします。MacのログインUIDをDebianに合わせる必要はありません。

```sh
sudo install -d -o 1000 -g 1000 -m 0755 /srv/tsumugi/derived
```

Debianの `/etc/exports.d/tsumugi.exports` に追加します。

```text
/srv/tsumugi/derived 192.168.1.20(rw,sync,no_subtree_check,all_squash,anonuid=1000,anongid=1000,insecure)
```

`all_squash` でMac/Dockerからの書き込みを保存用UID/GIDに対応付けます。`insecure` はDocker DesktopのNAT経由で非特権送信元ポートになっても接続できる指定です。許可するクライアントはMacのIPに限定します。NFSは暗号化されないため、家庭内LANのみで使用します。

```sh
sudo systemctl enable --now nfs-kernel-server
sudo exportfs -ra
sudo exportfs -v
```

Mac上のDockerからDebianへはNFSv4/TCP 2049で接続します。Debian側のファイアウォールでMacからの接続だけを許可します。Docker Desktopのネットワーク構成によって送信元が異なる場合は、Debian側で確認した送信元だけを許可します。エクスポートを全ホストへ広げないでください。

## 4. hataを起動

DebianにDocker EngineとComposeプラグインを導入済みの前提です。tsumugiディレクトリで `.env.hata.example` を `.env.hata` にコピーし、IP・秘密値・パスを設定します。DB/RedisのURL内のパスワードは必要に応じURLエンコードします。

```sh
mountpoint -q /mnt/weaver-originals && docker compose --env-file .env.hata -f compose.hata.yml up -d --build
curl --fail http://127.0.0.1:3000/health
```

`hata` の3000番ポートはDebianのループバックだけに公開します。PostgreSQL/RedisはMacから接続するためDebianのLAN IPに公開します。5432/6379のアクセスをMacに限定してください。Docker公開ポートにも適用されるファイアウォールルールを使います。

## 5. DebianでNginxを設定

`deploy/nginx/tsumugi.conf` の `server_name` を実際のホスト名/IPに変更してから設置します。ファイルの直接公開はせず、署名URLの検証を含め全リクエストをhataへ渡します。

```sh
sudo install -m 0644 deploy/nginx/tsumugi.conf /etc/nginx/sites-available/tsumugi
sudo ln -s /etc/nginx/sites-available/tsumugi /etc/nginx/sites-enabled/tsumugi
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
curl --fail http://192.168.1.10/health
```

既に同名サイトやシンボリックリンクがある場合は内容を確認して更新します。既存の別サイトを削除する必要はありません。アプリとhataの `EXPO_PUBLIC_API_URL` はNginxのURL（例 `http://192.168.1.10`）に合わせます。署名URLにもこの公開URLが使われます。

同梱設定はLAN内のHTTP疎通確認用です。HTTPSにする際は、端末が信頼する証明書と秘密鍵をDebianへ設置し、同じserverブロックの `listen 80;` を以下に変更します。

```nginx
listen 443 ssl;
ssl_certificate /etc/nginx/tls/tsumugi.crt;
ssl_certificate_key /etc/nginx/tls/tsumugi.key;
ssl_protocols TLSv1.2 TLSv1.3;
```

`server_name` は証明書と一致する名前にします。家庭内DNSで名前を解決できるようにし、プライベートCAの場合は利用端末にもCAを信頼させます。80番を残す場合は別serverブロックでHTTPSへリダイレクトします。`EXPO_PUBLIC_API_URL` も `https://...` に変更してhataを再作成し、アプリ側にも反映します。ドメイン・証明書が未確定のため、自動の証明書発行は含めていません。

アップロード上限はAPIと同じ500MiB、アップロードの事前バッファリングは無効、転送待機時間は300秒です。通常のアクセスログは署名URLのトークンを残さないため無効にしています。エラーログにはURLが含まれる場合があるため管理者だけが扱ってください。

## 6. Macでweaverを起動

Docker Desktopを起動し、Settings → Resources → File sharingでSSDの `/Volumes/WeaverSSD/tsumugi` を共有できることを確認します。macOSから外部ボリュームへのアクセス許可を求められた場合も許可します。

weaverディレクトリの `.env.example` を `.env` にコピーします。

```dotenv
ORIGINAL_STORAGE_HOST_PATH=/Volumes/WeaverSSD/tsumugi
HATA_NFS_HOST=192.168.1.10
HATA_NFS_EXPORT=/srv/tsumugi/derived
STORAGE_UID=1000
STORAGE_GID=1000
DATABASE_URL=postgres://tsumugi:実際のパスワード@192.168.1.10:5432/tsumugi
```

```sh
diskutil info /Volumes/WeaverSSD
docker compose config --quiet
docker compose up -d --build
docker compose logs --tail=50 weaver
```

原本はSSDの読み取り専用bind mount、変換先はDockerが直接マウントするNFSボリュームです。Macで `mountpoint`、`exportfs`、systemdは使いません。SSDを接続・マウントしてからDocker Desktopとワーカーを起動してください。NFSサーバー/エクスポート先を変更する場合、既存Dockerボリュームのdriver設定は自動更新されません。ワーカー停止後に対象ボリュームの設定を確認し、新しい名前のボリュームへ切り替えてください。

## 配備先での確認

1. MacのSSDへ書き込まれた原本をDebianのNFSマウントから参照できる。
2. アプリから写真・動画・Live Photoをアップロードすると原本がMacのSSDに保存される。
3. 変換済みがDebianの `/srv/tsumugi/derived` に作成され、Macの原本SSDには作成されない。
4. Nginx経由で表示・動画再生・ダウンロードできる。
5. 再起動後もSSDとNFSが利用可能になってからサービスが立ち上がる。

これらの実機確認は別途必要です。ローカルのDocker統合テストは2台間のNFSやiPhoneの再生確認を代替しません。

参照: macOS付属の `man exports` / `man nfsd`、[Docker NFS volumes](https://docs.docker.com/engine/storage/volumes/#create-a-service-which-creates-an-nfs-volume)、[Nginx proxy設定](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)。
