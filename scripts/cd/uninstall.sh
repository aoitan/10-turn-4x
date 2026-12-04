#!/bin/bash
# CD を止める。配信済みファイル（CD_ROOT）は残すので、不要なら手で消す。
set -euo pipefail

CD_ROOT="${CD_ROOT:-$HOME/.local/share/10-turn-4x-cd}"
AGENTS="$HOME/Library/LaunchAgents"
uid="$(id -u)"

tailscale serve --https=443 off || true
for label in local.10-turn-4x.cd local.10-turn-4x.server; do
  launchctl bootout "gui/$uid/$label" 2>/dev/null || true
  rm -f "$AGENTS/$label.plist"
done

echo "停止しました。配信ファイルとログは $CD_ROOT に残っています。"
