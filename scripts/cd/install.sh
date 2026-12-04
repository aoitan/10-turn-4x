#!/bin/bash
# macOS に CD を入れる。何度実行してもよい（設定を上書きして再読み込みする）。
#
# 入れるもの:
#   - local.10-turn-4x.cd     : INTERVAL 秒ごとに deploy.sh を実行
#   - local.10-turn-4x.server : www/ を 127.0.0.1:PORT で配信する静的サーバー
#   - tailscale serve         : tailnet の https://<このMac>/ を 127.0.0.1:PORT へ中継
#
# App Store 版の Tailscale はサンドボックス内で動き、フォルダを直接配信できないため、
# ローカルの静的サーバーを挟んでいる。
#
# 使い方: scripts/cd/install.sh            （Node は PATH 上のものを使う）
#         NODE_BIN_DIR=/path/to/node/bin scripts/cd/install.sh
set -euo pipefail

CD_ROOT="${CD_ROOT:-$HOME/.local/share/10-turn-4x-cd}"
PORT="${PORT:-8714}"
INTERVAL="${INTERVAL:-300}"
REPO_URL="${REPO_URL:-https://github.com/aoitan/10-turn-4x}"
AGENTS="$HOME/Library/LaunchAgents"
CD_LABEL="local.10-turn-4x.cd"
SERVER_LABEL="local.10-turn-4x.server"
HERE="$(cd "$(dirname "$0")" && pwd)"

if [ -z "${NODE_BIN_DIR:-}" ]; then
  node_path="$(command -v node || true)"
  if [ -z "$node_path" ]; then
    echo "node が見つかりません。Node 24 を入れてから再実行するか、NODE_BIN_DIR を指定してください。" >&2
    exit 1
  fi
  NODE_BIN_DIR="$(dirname "$node_path")"
fi
node_major="$("$NODE_BIN_DIR/node" -p 'process.versions.node.split(".")[0]')"
if [ "$node_major" != "24" ]; then
  echo "Node 24 が必要です（見つかったのは $("$NODE_BIN_DIR/node" -v)）。" >&2
  exit 1
fi

is_uint() { case "$1" in '' | *[!0-9]*) return 1 ;; esac; }
if ! is_uint "$PORT" || [ ${#PORT} -gt 5 ] || [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  echo "PORT は 1〜65535 の整数で指定してください（指定値: '$PORT'）。" >&2
  exit 1
fi
if ! is_uint "$INTERVAL" || [ ${#INTERVAL} -gt 9 ] || [ "$INTERVAL" -lt 1 ]; then
  echo "INTERVAL は 1 以上の整数（秒）で指定してください（指定値: '$INTERVAL'）。" >&2
  exit 1
fi

# launchd に登録する前に Tailscale を確かめ、途中で失敗して半端な状態にならないようにする
if ! command -v tailscale >/dev/null 2>&1; then
  echo "tailscale コマンドが見つかりません。Tailscale を入れてから再実行してください。" >&2
  exit 1
fi
if ! tailscale status >/dev/null 2>&1; then
  echo "Tailscale が接続されていません（tailscale status が失敗）。ログインして接続してから再実行してください。" >&2
  exit 1
fi

# plist に埋め込む値は XML としてエスケープする（例: パスに & を含む場合）
xml_escape() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g' -e "s/'/\&apos;/g"
}
X_CD_ROOT="$(xml_escape "$CD_ROOT")"
X_REPO_URL="$(xml_escape "$REPO_URL")"
X_NODE_BIN_DIR="$(xml_escape "$NODE_BIN_DIR")"

mkdir -p "$CD_ROOT/bin" "$CD_ROOT/www" "$CD_ROOT/logs" "$AGENTS"
# 作業コピーのブランチを切り替えても動き続けるよう、スクリプトは CD_ROOT に複製する
cp "$HERE/deploy.sh" "$CD_ROOT/bin/deploy.sh"
chmod +x "$CD_ROOT/bin/deploy.sh"

cat >"$AGENTS/$CD_LABEL.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$CD_LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$X_CD_ROOT/bin/deploy.sh</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>CD_ROOT</key><string>$X_CD_ROOT</string>
    <key>REPO_URL</key><string>$X_REPO_URL</string>
    <key>NODE_BIN_DIR</key><string>$X_NODE_BIN_DIR</string>
  </dict>
  <key>StartInterval</key><integer>$INTERVAL</integer>
  <key>RunAtLoad</key><true/>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>5</integer>
  <key>StandardOutPath</key><string>$X_CD_ROOT/logs/deploy.log</string>
  <key>StandardErrorPath</key><string>$X_CD_ROOT/logs/deploy.log</string>
</dict>
</plist>
EOF

cat >"$AGENTS/$SERVER_LABEL.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$SERVER_LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string>
    <string>-m</string>
    <string>http.server</string>
    <string>--bind</string>
    <string>127.0.0.1</string>
    <string>--directory</string>
    <string>$X_CD_ROOT/www</string>
    <string>$PORT</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$X_CD_ROOT/logs/server.log</string>
  <key>StandardErrorPath</key><string>$X_CD_ROOT/logs/server.log</string>
</dict>
</plist>
EOF

uid="$(id -u)"
for label in "$SERVER_LABEL" "$CD_LABEL"; do
  launchctl bootout "gui/$uid/$label" 2>/dev/null || true
  launchctl bootstrap "gui/$uid" "$AGENTS/$label.plist"
done

tailscale serve --bg "http://127.0.0.1:$PORT"

echo
echo "インストールしました。"
echo "  配信元   : $CD_ROOT/www （ブランチごとに www/<フォルダ名>/）"
echo "  ログ     : $CD_ROOT/logs/deploy.log, build-<フォルダ名>.log"
echo "  今すぐ実行: launchctl kickstart gui/$uid/$CD_LABEL"
tailscale serve status
