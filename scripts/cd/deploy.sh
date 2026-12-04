#!/bin/bash
# 10-turn-4x のブランチ別 CD。launchd から数分ごとに起動される。
#
# 1. 専用の bare クローンで origin の全ブランチを fetch する
# 2. 前回配信したコミットから変わったブランチだけ、型検査とビルドを行う
# 3. 成功したら www/<フォルダ名> を新しい dist に差し替える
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

# --- 排他：手動実行と launchd 実行が重ならないようにする ---
# ロックには持ち主の PID を書く。持ち主が生きている限り、古くても奪わない。
acquire_lock() {
  if mkdir "$LOCK" 2>/dev/null; then
    printf '%s\n' "$$" >"$LOCK/pid"
    return 0
  fi
  local owner
  owner="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [ -n "$owner" ] && kill -0 "$owner" 2>/dev/null; then
    return 1
  fi
  # PID が書かれる前の一瞬を誤って奪わないよう、PID の無いロックは1分待つ
  if [ -z "$owner" ] && [ -z "$(find "$LOCK" -maxdepth 0 -mmin +1 2>/dev/null)" ]; then
    return 1
  fi
  log "stale lock (pid=${owner:-none}) removed"
  rm -rf "$LOCK"
  mkdir "$LOCK" 2>/dev/null || return 1
  printf '%s\n' "$$" >"$LOCK/pid"
}
release_lock() {
  # 自分のロックだけを消す
  if [ "$(cat "$LOCK/pid" 2>/dev/null || true)" = "$$" ]; then
    rm -rf "$LOCK"
  fi
}
if ! acquire_lock; then
  log "another run is in progress; skip"
  exit 0
fi
trap release_lock EXIT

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

# ブランチ名 → 配信フォルダ名（一対一）
# URL・ファイル名に安全な文字だけのブランチ名はそのまま使う。
# それ以外は安全な文字に置き換えた名前に「~」とブランチ名のハッシュを付ける。
# git のブランチ名には「~」を使えないので、そのまま使う名前とは衝突しない。
# 一覧ページの index.html と、作業用の「.」始まりの名前は予約する。
folder_of() {
  local branch="$1"
  case "$branch" in
    index.html | .*) ;;
    *[!A-Za-z0-9._-]*) ;;
    *) printf '%s' "$branch"; return ;;
  esac
  local slug hash
  slug="$(printf '%s' "$branch" | sed -e 's#[^A-Za-z0-9._-]#-#g' -e 's#^\.#-#')"
  hash="$(printf '%s' "$branch" | shasum | cut -c1-8)"
  printf '%s~%s' "$slug" "$hash"
}

html_escape() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g' -e "s/'/\&#39;/g"
}

# refname:short はタグと同名だと heads/... を返すので、完全な名前から接頭辞を外す
branches="$(git -C "$MIRROR" for-each-ref --format='%(refname)' refs/heads/ | sed 's#^refs/heads/##')"
live_folders=""
changed=0

# 失敗したら 1 を返す。set -e は if の条件内では効かないので、各段を明示的に確認する。
build_branch() {
  local branch="$1" folder="$2" sha="$3"
  local tree="$WORK/$folder"
  local buildlog="$LOGS/build-$folder.log"

  if [ -d "$tree" ]; then
    git -C "$tree" checkout --quiet --detach --force "$sha" || return 1
    git -C "$tree" clean -fdxq -e node_modules || return 1
  else
    git -C "$MIRROR" worktree add --quiet --detach "$tree" "$sha" || return 1
  fi
  [ "$(git -C "$tree" rev-parse HEAD)" = "$sha" ] || return 1

  # base はブランチの設定に関わらず相対パスに固定する（古いブランチもサブパスで動くように）
  (
    cd "$tree" &&
      echo "== $branch @ $sha ($(date))" &&
      npm ci --no-audit --no-fund &&
      npm run typecheck &&
      npm run build -- --base=./ &&
      test -f dist/index.html
  ) >"$buildlog" 2>&1 || return 1

  local staging="$WWW/.staging-$folder"
  local old="$WWW/.old-$folder"
  rm -rf "$staging" "$old" || return 1
  cp -R "$tree/dist" "$staging" || return 1
  printf '%s\n' "$sha" >"$staging/.deployed-commit" || return 1

  # 差し替え：旧フォルダを退避してから新フォルダを置く。置けなければ旧フォルダを戻す。
  if [ -d "$WWW/$folder" ]; then
    mv "$WWW/$folder" "$old" || return 1
  fi
  if ! mv "$staging" "$WWW/$folder"; then
    if [ -d "$old" ]; then mv "$old" "$WWW/$folder" || true; fi
    return 1
  fi
  rm -rf "$old" || true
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
      label="$(html_escape "$branch")"
      deployed="$(cat "$STATE/$folder.deployed" 2>/dev/null || true)"
      failed="$(cat "$STATE/$folder.failed" 2>/dev/null || true)"
      if [ -n "$deployed" ] && [ -d "$WWW/$folder" ]; then
        # folder は安全な文字と「~」だけなので、そのまま URL に使える
        line="<a href=\"./$folder/\">$label</a> <code>${deployed:0:7}</code>"
      else
        line="$label"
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
