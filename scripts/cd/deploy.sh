#!/bin/bash
# 10-turn-4x のブランチ別 CD。launchd から数分ごとに起動される。
#
# 1. 専用の bare クローンで origin の全ブランチを fetch する
# 2. 前回配信したコミットから変わったブランチだけ、型検査とビルドを行う
# 3. 成功したら www/<ブランチ名> を新しい dist に差し替える
# 4. origin から消えたブランチの配信フォルダと作業ツリーを片付ける
#
# 利用者の作業コピーには一切触れない。設定は環境変数で上書きできる。
set -euo pipefail

CD_ROOT="${CD_ROOT:-$HOME/.local/share/10-turn-4x-cd}"
REPO_URL="${REPO_URL:-https://github.com/aoitan/10-turn-4x}"
# launchd は PATH が最小なので、install.sh が Node の場所をここに書き込む
if [ -n "${NODE_BIN_DIR:-}" ]; then
  export PATH="$NODE_BIN_DIR:$PATH"
fi
export PATH="$PATH:/usr/bin:/bin:/usr/sbin:/sbin"

MIRROR="$CD_ROOT/mirror.git"
WORK="$CD_ROOT/work"
WWW="$CD_ROOT/www"
STATE="$CD_ROOT/state"
LOGS="$CD_ROOT/logs"
LOCK="$CD_ROOT/.lock"
export npm_config_cache="$CD_ROOT/npm-cache"

mkdir -p "$WORK" "$WWW" "$STATE" "$LOGS"

log() { printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*"; }

# 手動実行と launchd 実行が重ならないようにする
if ! mkdir "$LOCK" 2>/dev/null; then
  # 前回が異常終了してロックが残った場合（2時間以上前）は奪う
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then
    log "stale lock removed"
    rmdir "$LOCK" 2>/dev/null || true
    mkdir "$LOCK"
  else
    log "another run is in progress; skip"
    exit 0
  fi
fi
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  log "ERROR: node/npm not found (PATH=$PATH)"
  exit 1
fi

if [ ! -d "$MIRROR" ]; then
  log "cloning $REPO_URL"
  git clone --bare --quiet "$REPO_URL" "$MIRROR"
fi

git -C "$MIRROR" fetch --quiet --prune origin '+refs/heads/*:refs/heads/*'
git -C "$MIRROR" worktree prune

# ブランチ名をフォルダ名にする（/ などは - に置き換える）
folder_of() { printf '%s' "$1" | sed 's#[^A-Za-z0-9._-]#-#g'; }

branches="$(git -C "$MIRROR" for-each-ref --format='%(refname:short)' refs/heads/)"
live_folders=""
changed=0

build_branch() {
  local branch="$1" folder="$2" sha="$3"
  local tree="$WORK/$folder"
  local buildlog="$LOGS/build-$folder.log"

  if [ -d "$tree" ]; then
    git -C "$tree" checkout --quiet --detach --force "$sha"
    git -C "$tree" clean -fdxq -e node_modules
  else
    git -C "$MIRROR" worktree add --quiet --detach "$tree" "$sha"
  fi

  # `|| return` の中では set -e が効かないので、各段を && でつなぐ
  (
    cd "$tree" &&
      echo "== $branch @ $sha ($(date))" &&
      npm ci --no-audit --no-fund &&
      npm run typecheck &&
      npm run build &&
      test -f dist/index.html
  ) >"$buildlog" 2>&1 || return 1

  local staging="$WWW/.staging-$folder"
  local old="$WWW/.old-$folder"
  rm -rf "$staging" "$old"
  cp -R "$tree/dist" "$staging"
  printf '%s\n' "$sha" >"$staging/.deployed-commit"
  # 差し替え：旧フォルダを退避してから新フォルダを置く（切り替わりは一瞬）
  if [ -d "$WWW/$folder" ]; then
    mv "$WWW/$folder" "$old"
  fi
  mv "$staging" "$WWW/$folder"
  rm -rf "$old"
}

for branch in $branches; do
  folder="$(folder_of "$branch")"
  live_folders="$live_folders $folder "
  sha="$(git -C "$MIRROR" rev-parse "refs/heads/$branch")"

  # 配信済み、または同じコミットで失敗済みなら何もしない（失敗を数分ごとに繰り返さない）
  if [ "$(cat "$STATE/$folder.deployed" 2>/dev/null)" = "$sha" ]; then continue; fi
  if [ "$(cat "$STATE/$folder.failed" 2>/dev/null)" = "$sha" ]; then continue; fi

  log "build $branch ($sha) -> www/$folder"
  if build_branch "$branch" "$folder" "$sha"; then
    printf '%s\n' "$sha" >"$STATE/$folder.deployed"
    rm -f "$STATE/$folder.failed"
    log "deployed $branch ($sha)"
  else
    printf '%s\n' "$sha" >"$STATE/$folder.failed"
    log "FAILED $branch ($sha); see $LOGS/build-$folder.log"
  fi
  changed=1
done

# origin から消えたブランチを片付ける
for state_file in "$STATE"/*.deployed "$STATE"/*.failed; do
  [ -e "$state_file" ] || continue
  name="$(basename "$state_file")"
  folder="${name%.*}"
  case "$live_folders" in *" $folder "*) continue ;; esac
  log "remove deleted branch folder www/$folder"
  rm -rf "$WWW/$folder" "$WWW/.staging-$folder" "$WWW/.old-$folder"
  if [ -d "$WORK/$folder" ]; then
    git -C "$MIRROR" worktree remove --force "$WORK/$folder" || rm -rf "$WORK/$folder"
  fi
  rm -f "$STATE/$folder.deployed" "$STATE/$folder.failed" "$LOGS/build-$folder.log"
  changed=1
done

# トップページ：ブランチ一覧
if [ "$changed" = 1 ] || [ ! -f "$WWW/index.html" ]; then
  {
    echo '<!doctype html><html lang="ja"><head><meta charset="utf-8">'
    echo '<meta name="viewport" content="width=device-width, initial-scale=1">'
    echo '<title>10-turn-4x branches</title>'
    echo '<style>body{font-family:system-ui,sans-serif;margin:2em;line-height:1.6}code{color:#57534e}.ng{color:#b91c1c}</style>'
    echo '</head><body><h1>10-turn-4x</h1><ul>'
    for branch in $branches; do
      folder="$(folder_of "$branch")"
      deployed="$(cat "$STATE/$folder.deployed" 2>/dev/null || true)"
      failed="$(cat "$STATE/$folder.failed" 2>/dev/null || true)"
      line=""
      if [ -n "$deployed" ] && [ -d "$WWW/$folder" ]; then
        line="<a href=\"./$folder/\">$branch</a> <code>${deployed:0:7}</code>"
      else
        line="$branch"
      fi
      if [ -n "$failed" ]; then
        line="$line <span class=\"ng\">build failed at <code>${failed:0:7}</code></span>"
      fi
      echo "<li>$line</li>"
    done
    echo "</ul><p><small>updated $(date '+%Y-%m-%d %H:%M')</small></p></body></html>"
  } >"$WWW/.index.html.tmp"
  mv "$WWW/.index.html.tmp" "$WWW/index.html"
fi
