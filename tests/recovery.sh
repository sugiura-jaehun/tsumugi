#!/bin/sh
# Disposable compose.test.yml environment only. Run media.integration.mjs first.
set -eu
cd "$(dirname "$0")/.."
dc() { docker compose -p tsumugi-media-test -f compose.test.yml "$@"; }

# Given: weaver を停止した状態で、正常メディア 5 件を processing キューへ再投入する
dc kill -s SIGKILL weaver
dc exec -T hata node --input-type=module - --prepare < tests/recovery.integration.mjs
worker=$(dc ps -aq weaver)

# When: weaver を起動し、変換トランザクションの行ロック保持中を観測した瞬間に SIGKILL で強制終了させる
docker start "$worker" >/dev/null
observed=0
for attempt in $(seq 1 100); do
  active=$(dc exec -T postgres psql -U tsumugi -d tsumugi -Atc "SELECT count(*) FROM pg_stat_activity WHERE state='idle in transaction' AND query LIKE 'SELECT id, kind,%'")
  if [ "$active" -gt 0 ]; then
    docker kill --signal KILL "$worker" >/dev/null
    observed=1
    break
  fi
  sleep 0.05
done

# Then: 実行中トランザクションの強制中断を観測でき、再起動後に全ジョブがロールバックから正常完了へ復旧する
test "$observed" = 1
echo 'PASS worker killed after observing an in-flight conversion transaction'
docker start "$worker" >/dev/null
dc exec -T hata node --input-type=module - < tests/recovery.integration.mjs
