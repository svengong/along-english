#!/bin/zsh
set -eu
cd "${0:A:h}"
if ! /usr/bin/curl -fsS --max-time 2 http://127.0.0.1:17681/api/status 2>/dev/null | /usr/bin/grep -q '"Along"'; then
  ./start.sh &
  service=$!
  trap 'kill "$service" 2>/dev/null || true' EXIT INT TERM
  for i in {1..80}; do
    kill -0 "$service" 2>/dev/null || { echo "启动失败，请检查上面的错误。"; exit 1; }
    /usr/bin/curl -fsS http://127.0.0.1:17681/api/status 2>/dev/null | /usr/bin/grep -q '"Along"' && break
    sleep .25
  done
fi
/usr/bin/open http://127.0.0.1:17681/
if [[ -n "${service:-}" ]]; then
  echo "请保留此窗口。用完后按 Control+C 退出服务。"
  wait "$service"
fi
