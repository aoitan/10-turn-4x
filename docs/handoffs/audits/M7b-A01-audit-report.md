# M7b-A01 統合再監査報告

- 判定: **APPROVE**
- 指摘件数: **Blocker: 0 / Major: 0 / Minor: 0 / Question: 0**
- 対象: `v0.7-m7a-approved`（タグオブジェクト `8175abfd8583f63c97f25b1f5b344ae408170719`、コミット `d149b1b343e8f42a41d8a02984055f9b368c28ec`）から `HEAD`（`d37292d72afce8b36f4eb51dc78ad0bd83452a5c`）まで。`M7b-fix1`（`f22ade5`）と再監査修正 `76d51fb`、`3859383`、`05e100d`、`d37292d` を含む。
- 監査担当の経緯: 第1回〜第4回は Codex Sol（`gpt-6.2-sol`）が監査した。第4回の指摘 3 件（Major 1 / Minor 2）は `d37292d` で修正済み。Codex が第5回の途中で週次クォータ上限に達したため、**第5回は Claude Opus（`claude-opus-5-5`）が独立に引き継いで実施した**。第5回は Codex の途中成果を使わず、全項目をクリーンな隔離ディレクトリで再実行した。
- 実行環境: macOS（Darwin 25.6.0）、Node v24.19.0、zsh、`/bin/sh`（macOS 標準の Bash 3.2 sh モード）。CommonMark レンダラーは参照実装 `commonmark.js` 0.31.2 を隔離ディレクトリ内だけにインストールして使用した。
- 隔離結果: `node_modules/.vite` は前後とも `101535181|1796454050|128`。`$TMPDIR/SANY*` は前後とも 1,134 件で、増分 **+0**。隔離コピーでのユニットテストは **65 ファイル・1,887 件成功・失敗 0**。witness 8 本を隔離側だけに追加した再計測は **65 ファイル・1,895 件成功・失敗 0**。
- 監査資料: [統合再監査ブリーフ](M7b-A01-reaudit1-brief.md)、[Pass 1 報告](M7b-A01-sol-report.md)、[Pass 2 報告](M7b-A01-luna-report.md)、[修正報告](../tasks/M7b-fix1-report.md)。

## 指摘

なし。第4回の指摘 3 件はすべて解消を確認した（下記 §第4回指摘の修正確認）。

### 件数に含めない補足

1. ブリーフ §2-3 には「隔離コピーでは `f1-turn-witness.test.ts` 内の動的ケースが 0 件となる」とある。実際の走査対象は `tests/mbt/fixtures/witnesses`、`tests/mbt/fixtures/witness-alternates`、`artifacts/v3-witnesses` の 3 ディレクトリ（[動的登録](../../../tests/unit/f1-turn-witness.test.ts#L529)）。追跡済みの前 2 つにある 10 本は隔離コピーにも残るため、0 件になるのは `artifacts/v3-witnesses` 由来の分だけになる。`1895 - 8 = 1887` の件数整合は実測で成り立つため、判定には影響しない。
2. `escapeMarkdownText`（[report.ts](../../../src/sim/report.ts#L61)）は `\ < > ` | ~` と制御文字だけを処理する。`*`、`_`、`[`、`&` を含む ID は強調、リンク、文字参照として表示が変わりうる。追加プローブ（下記 E3）では、HTML ノード 0 件、再現コマンドの `<code>` は 4/4 件残った。再現コマンドは失われないので、表示上の注意として記録する。

## 隔離と非接触の証跡

| 計測 | 実行前（04:42:12 JST） | 実行後（04:45:06 JST） |
|---|---:|---:|
| `stat -f '%i\|%m\|%z' node_modules/.vite` | `101535181\|1796454050\|128` | `101535181\|1796454050\|128` |
| `ls -d "$TMPDIR"/SANY* \| wc -l`（`TMPDIR=/var/folders/sr/.../T/`） | 1,134 | 1,134 |
| `git status --porcelain \| wc -l` | 0 | 0（この報告書を書き込む前） |
| `ps -p 73394` | `node .../node_modules/.bin/vite` | 同一 PID で稼働中 |

PID 73394 とポート 5173 には操作していない。`../10-turn-4x-balance-research` の読み書きや Git 操作も行っていない。

~~~sh
A=$(mktemp -d /tmp/m7b-audit-XXXXXX)           # 実体: /tmp/m7b-audit-WfBlEA
git archive HEAD | tar -x -C "$A"               # 追跡ファイルのみ展開
rsync -a --exclude '/.vite' --exclude '/.vite-temp' --exclude '/.cache' node_modules/ "$A/node_modules/"
#   ↑ シンボリックリンクではなく物理コピー。.vite を除外し、コピー内のシンボリックリンク 10 本はすべて相対パス（絶対パス 0 本）であることを確認
cd "$A"; mkdir -p .audit/{tmp,npm,cache,zsh}
export TMPDIR="$A/.audit/tmp/" TMP="$A/.audit/tmp" TEMP="$A/.audit/tmp" \
       XDG_CACHE_HOME="$A/.audit/cache" npm_config_cache="$A/.audit/npm" \
       ZDOTDIR="$A/.audit/zsh" npm_config_update_notifier=false
# ……全検証……
rm -rf "$A"; test ! -e "$A" && echo "removed $A"   # → removed /tmp/m7b-audit-WfBlEA
ls -d /tmp/m7b-audit-*                               # → no matches found
~~~

Vite と Vitest のキャッシュは、コピー側の `$A/node_modules/.vite/vitest` に生成された。生成先は削除前に確認した。ワークスペース側の `.vite` の inode、mtime、size は変わっていない。

## 実行コマンドと結果（すべて隔離ルート `/tmp/m7b-audit-WfBlEA` 内）

| コマンド | 終了コード | 結果 |
|---|---:|---|
| `npm run typecheck` | 0 | `tsc --noEmit` |
| `npm run build` | 0 | `dist/index.html 12.21 kB`・`dist/assets/index-GZpjqIQg.js 125.97 kB`、`built in 240ms` |
| `npx --no-install vitest run tests/unit --configLoader runner --reporter=dot` | 0 | `Test Files 65 passed (65)` / `Tests 1887 passed (1887)` / failed 0 |
| 同上（`artifacts/v3-witnesses/W-01〜W-08.itf.json` を隔離側にだけコピー。実行後に `rm -rf artifacts`） | 0 | `Test Files 65 passed (65)` / `Tests 1895 passed (1895)` / failed 0 |
| `JOBS=2 node scripts/balance-research/midboard-sweep.ts 1` | 0 | `60/60 塊（60 条件・2 並列）`。`grid4x5_hex`・`grid5x5_hex`・`grid6x6_hex`・`grid7x7_hex` 各 15 行 |
| `JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1` | 0 | `18/18 塊（18 条件・2 並列）`。`grid5x5_hex`・`grid6x6_hex`・`grid7x7_hex` 各 6 行 |
| `node scripts/balance-research/boards-symmetry.ts` | 0 | 先頭行は下記 Minor 2 のとおり。5 盤面すべて `symmetric= true`、首都間距離 5 / 6 / 8 / 10 / 14 |
| `node .audit/rule.mjs "$A/src/core/ruleset.ts"` | 0 | 下記 Pass 1 Minor 5 / §1b |
| `npm install --ignore-scripts commonmark@0.31.2`（`$A/.audit/cm` 内、`npm_config_cache` も隔離） | 0 | `added 4 packages` |
| `node .audit/probe.mjs "$A"` | 0 | 全 52 検査 OK・`ALL PASS`（下記 E1・E2） |
| `node src/sim/cli.ts ... --variants .audit/probe/extra.json ...` ＋ commonmark 解析 | 0 | `htmlNodes 0 rawRepro 4 renderedCode 4`（E3） |

## 第4回指摘の修正確認

### Major 1 — LF・HTML コメント開始列を含む ID / label / group（`src/sim/report.ts`）

修正内容をコードで確認した。`visualizeControlChars` は制御文字を `\n`・`\r`・`\xNN` などの可視表記に置き換える。`escapeMarkdownText` はさらに `\ < > ` | ~` をバックスラッシュでエスケープする。条件名を表示する箇所は 5 か所あり、すべてこの処理を通る。表の行（[L70](../../../src/sim/report.ts#L70)）、実行条件（[L147](../../../src/sim/report.ts#L147)）、比較表見出し（[L159](../../../src/sim/report.ts#L159)）、差分表（[L184](../../../src/sim/report.ts#L184)）、リプレイ見出し（[L268](../../../src/sim/report.ts#L268)）。`- variantId:` のコードスパン（[L270](../../../src/sim/report.ts#L270)）も可視化後の値を使う。再現コマンドは従来どおり単一行の ANSI-C 引用（[quoteShellArg](../../../src/sim/report.ts#L229)）を使う。

**E1（nasty ケース・実 CLI プローブ）**: 次の 2 条件を、ファイル名に実 LF を含む JSON に書き出した。

~~~json
[{"id":"custom `tick`\n<!--\nid","label":"label\n<!--\n|pipe","group":"grp\n<!--","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"economicVictoryTreasury":999}},
 {"id":"after\n<div>\n```\n","label":"x\r\n# h\n    indent","group":"grp\n<!--","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"economicVictoryTreasury":999}}]
~~~

~~~text
["npm","run","--silent","sim:balance","--","--board","grid3x3_hex","--variants","/tmp/m7b-audit-WfBlEA/.audit/probe/variants `tick`\nhtml.json","--mcts-games","1","--noisy-games","2","--iterations","2","--rollout-steps","4"] exit=0
OK   nasty: html_block/html_inline nodes in full-document AST = 0
OK   nasty: raw custom repro lines=10, rendered inline <code> repro=10
OK   nasty: no literal <!-- in rendered HTML
OK   nasty: label rendered visibly as label\n<!--\n|pipe
OK   nasty: zsh -c replay exit=0 999=true sameMatch=true :: "npm run sim:balance -- --board grid3x3_hex --variants $'/tmp/m7b-audit-WfBlEA/.audit/probe/variants `tick`\\nhtml.json' --variant $'custom `tick`\\n<!--\\nid' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 2 --rollout-steps 4"
OK   nasty: sh -c replay  exit=0 999=true sameMatch=true :: （同上）
OK   nasty: zsh -c / sh -c replay exit=0 999=true sameMatch=true :: "... --variant $'after\\n<div>\\n```\\n' --seed 20261205 --mcts-games 1 --noisy-games 0 ..."
OK   nasty: zsh -c / sh -c replay exit=0 999=true sameMatch=true :: "... --variant $'custom `tick`\\n<!--\\nid' --seed 20261206 --mcts-games 0 --noisy-games 1 ..."
OK   nasty: zsh -c / sh -c replay exit=0 999=true sameMatch=true :: "... --variant $'after\\n<div>\\n```\\n' --seed 20261206 --mcts-games 0 --noisy-games 1 ..."
（10 本の再現コマンド × zsh / sh = 20 回すべて exit 0）
~~~

検査方法: CLI の stdout 全体を `new commonmark.Parser().parse(md)` で解析し、AST を走査した。`html_block` と `html_inline` のノードは 0 件だった。生 Markdown の `- 再現コマンド:` 行のうち `--variants` を含む 10 行に対し、レンダリング後の `code` ノード（インライン `<code>`）が 10 件あった。各 `code` ノードの `literal` は表示テキストに当たる。これを**加工せず** `zsh -c` と `sh -c` に渡した。すべて exit 0 で、出力に `"economicVictoryTreasury":999` を含んだ。さらに、同じ variantId・seed・infoRegime の元リプレイと再実行結果を照合し、`configOverrides`・`fogEnabled`・`結果`（勝者・勝因・ターン・VP）・`コマンド列抜粋` が一致した（`sameMatch=true`）。

生 Markdown の表示例（エスケープ済み・単一行）:

~~~text
- 条件グループ: custom（baseline, custom \`tick\`\\n\<!--\\nid, after\\n\<div\>\\n\`\`\`\\n）
| 全情報 MCTS（…）（full_info_ignores_fog） | fogEnabled=false | custom \`tick\`\\n\<!--\\nid（label\\n\<!--\\n\|pipe） | 1 | …
## 比較表: grp\\n\<!-- — 観測のみ（霧なし公開盤面）（fogEnabled=false）
### custom \`tick\`\\n\<!--\\nid — 最短勝利局（6 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=false］
- variantId: `` custom `tick`\n<!--\nid ``
~~~

**E3（追加の攻撃入力）**: ID `amp &lt;!-- *em [link](x) _u_ #`、label `&#60;!-- ]] **`、group `g &lt;!--` で CLI を実行し、exit 0。文書全体の AST は HTML ノード 0 件、再現コマンドの `code` は 4/4 件だった。文字参照 `&lt;!--` は `<!--` という文字列として表示され、HTML コメントにはならない。

回帰テスト: [Major1/Reaudit4](../../../tests/unit/sim-m7b-research-import.test.ts#L432)。全件実行で成功した。

### Minor 1 — ブリーフの関数名（`createRuleConfig`）

ブリーフ §1-5 の記述は `createRuleConfig` / `RuleConfig` に修正されている（`d37292d` の差分で確認）。`src/core/ruleset.ts` の実装名 `createRuleConfig`（[L354](../../../src/core/ruleset.ts#L354)）と一致する。JSDoc の記述も確認した。[L349-353](../../../src/core/ruleset.ts#L349) は「undefined のキーは省略扱いとして既定値を継承する」「それ以外の非 boolean・範囲外の値は RangeError で拒否する（roundEndVictory / roundEndCapitalFall も含む）」と記載している。`RuleConfig` の両プロパティ（[L100-103](../../../src/core/ruleset.ts#L100)）は `{@link createRuleConfig} で undefined は省略扱い、非 boolean は RangeError。` と記載している。

### Minor 2 — README の stdout 先頭行全文

~~~text
$ node scripts/balance-research/boards-symmetry.ts | head -1
情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）
$ grep -nF -- "<上記の行そのもの>" scripts/balance-research/README.md
12:- `boards-symmetry.ts` は盤面の構造検査専用（AI・対戦・霧探索なし）のため、先頭に `情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）` を出力する。
~~~

stdout の先頭行と README の記載が全文で一致した。回帰テスト（[Minor6](../../../tests/unit/sim-m7b-research-import.test.ts#L475)）も `toBe(expectedLine)` と README の全文 `toContain` で照合する形に強化されている。

## Pass 1 — 6 件の照合

| 要件 | 結果 | 証跡 |
|---|---|---|
| Major 1 — `track: true` と実験盤面 | 合格 | [cell.ts L59](../../../scripts/balance-research/lib/cell.ts#L59) で `getSimBoardPreset(spec.board)` を取得し、[L80](../../../scripts/balance-research/lib/cell.ts#L80) で `createInitialState(spec.board, …, preset)` の第3引数に渡す。`midboard-sweep.ts 1` は 60/60、`midboard-resource-science.ts 1` は 18/18 で完走（exit 0）。5×5・6×6・7×7 の出力行を確認。 |
| Major 2 — `group: "baseline"` と `group: "sol"` | 合格 | E2（下記）の CLI 出力に `## 比較表: baseline — …` と `## 比較表: sol — …` が情報前提ごとに両方あった（計 6 表）。 |
| Major 3 — 組み込み ID と同名のカスタム条件 | 合格 | E2 で、`econ-treasury-48` の再現コマンドはすべて `--variants '/tmp/m7b-audit-WfBlEA/.audit/probe/v collide.json' --variant econ-treasury-48` を含んだ。`zsh -c` と `sh -c` での再実行はすべて exit 0 で、`economicVictoryTreasury=999`、元局と一致した。 |
| Minor 4 — 霧と基準行の注記 | 合格 | fogEnabled=false が 0 / 1 / 2 条件のとき、注記はそれぞれ「今回の掃引条件はすべて fogEnabled=true なので該当しない」「fogEnabled=false の 1 条件に適用」「2 条件に適用」となった。`observation_only_fog_off` の表は「（この情報前提には baseline 行なし）。」で、「先頭行が基準」とは書かれなかった。 |
| Minor 5 — 省略と例外・JSDoc | 合格 | 上記 Minor 1 の JSDoc に加え、実行プローブを行った。両フラグの `undefined` は既定 `false` を継承した。`null`・`0`・`1`・`"yes"`・`{}`・`[]`・`Object.create(null)`・`{toString:null,valueOf:null}`・`1n`・`Symbol("flag")` はすべて `RangeError` になった。テストは [core-round-end-flags.test.ts L28-L39](../../../tests/unit/core-round-end-flags.test.ts#L28)。 |
| Minor 6 — 対称性スクリプトの先頭行と README | 合格 | 上記 Minor 2。 |

**E2（衝突ケース・実 CLI プローブ）**: `[{"id":"econ-treasury-48","label":"Sol custom","group":"baseline","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"economicVictoryTreasury":999}},{"id":"sol-other","label":"Other","group":"sol","fogEnabled":true,"configOverrides":{}}]` を、空白入りのファイル名 `v collide.json` に保存して実行した。

~~~text
["npm","run","--silent","sim:balance","--","--board","grid3x3_hex","--variants","/tmp/m7b-audit-WfBlEA/.audit/probe/v collide.json","--mcts-games","1","--noisy-games","2","--iterations","2","--rollout-steps","4"] exit=0
OK   collision: html_block/html_inline nodes in full-document AST = 0
OK   collision: raw custom repro lines=10, rendered inline <code> repro=10
OK   collision: both baseline & sol comparison tables
OK   collision: repro uses --variants path + --variant id
OK   collision: zsh -c / sh -c replay exit=0 999=true sameMatch=true :: "npm run sim:balance -- --board grid3x3_hex --variants '/tmp/m7b-audit-WfBlEA/.audit/probe/v collide.json' --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 2 --rollout-steps 4"
OK   collision: zsh -c / sh -c replay exit=0 999=true sameMatch=true :: "... --variant econ-treasury-48 --seed 20261206 --mcts-games 0 --noisy-games 1 ..."
OK   collision: zsh -c / sh -c replay exit=0 sameMatch=true :: "... --variant sol-other --seed 20261205 / 20261206 ..."
ALL PASS（E1 と合わせて 52 検査）
~~~

プローブ自体の不具合も記録しておく。初回のプローブは、元リプレイの照合キーを「seed＋infoRegime」だけで作っていた。同じシードを共有する別条件（`sol-other`）のブロックで上書きされ、`econ-treasury-48` の全情報局 4 件で `sameMatch=false` と誤判定した。キーに variantId を加えて再実行すると、全 52 検査が合格した。製品コードの問題ではない。

## Pass 2 — 不変条件と件数

- **禁止領域**: `git diff --name-only v0.7-m7a-approved..HEAD -- formal/ src/core/types.ts src/core/map-graph.ts src/web/ index.html tests/mbt/ | wc -l` の結果は **0**。
- **形式モデル**: 隔離ルートで次を実行した。

  ~~~sh
  git archive v0.7-m7a-approved formal | tar -x -C "$A/.audit/base"
  find formal -type f -name '*.qnt' | LC_ALL=C sort | xargs shasum -a 256 > .audit/h.sha
  (cd .audit/base && find formal -type f -name '*.qnt' | LC_ALL=C sort | xargs shasum -a 256) > .audit/b.sha
  diff .audit/b.sha .audit/h.sha     # 出力なし・exit 0
  wc -l < .audit/h.sha               # 20
  shasum -a 256 .audit/h.sha .audit/b.sha
  # d53277110d07c8a52c37a9f14848b8784db0a4ee0283a793fe3bd49c8478c63b  .audit/h.sha
  # d53277110d07c8a52c37a9f14848b8784db0a4ee0283a793fe3bd49c8478c63b  .audit/b.sha
  ~~~

  20 本すべての SHA-256 が基準タグと一致した。一覧ファイル自体のハッシュは、第1回〜第4回の記録値とも一致する。
- **ITF 回帰ディレクトリ**: `find tests/regressions/itf` と `git ls-tree -r --name-only HEAD -- tests/regressions/itf/` の結果は、どちらも `tests/regressions/itf/.gitkeep` だけだった。
- **境界**: `src/sim/` から `src/web` への import は 0 件。`process.exit`・`node:fs`・`console.` を含むファイルは `src/sim/cli.ts` だけ（`grep -rlE 'process\.exit|node:fs|from "fs"|console\.' src/sim`）。純粋モジュールの IO 非依存はユニットテスト（[L253](../../../tests/unit/sim-m7b-research-import.test.ts#L253)）でも検査されており、成功した。
- **既定値**: `ruleset.ts` が公開する `*_RULE_CONFIG` は `DEFAULT_RULE_CONFIG`・`M3_RULE_CONFIG`・`M4A_RULE_CONFIG`・`M4B_RULE_CONFIG`・`M5A_RULE_CONFIG` の 5 つ。動的 import で読み込み、各プリセットの `roundEndVictory` と `roundEndCapitalFall`（計 10 値）がすべて `false` であることを確認した。全キーに異常値 4 種を与えた分も含め、`RangeError` の検査は 304 件すべて合格した。
- **件数整合**: 隔離コピーでは 1,887 件、`artifacts/v3-witnesses/*.itf.json` の 8 本を隔離側にだけ追加すると 1,895 件で、`1895 - 8 = 1887`。根拠は次のとおり。`.gitignore:4:artifacts/` が `artifacts/v3-witnesses/W-01.itf.json` を除外する（`git check-ignore -v` で確認）。[f1-turn-witness.test.ts L529-L536](../../../tests/unit/f1-turn-witness.test.ts#L529) は `existsSync` → `readdirSync` → `it.each(files)` の順に、存在する witness 1 本につき 1 ケースを登録する。追跡済みの `tests/mbt/fixtures/` 2 ディレクトリにある 10 本は、両方の実行で共通に数えられる（件数に含めない補足 1）。

## §1b・§1c の既存項目

- §1b Major 1（空白・特殊文字の引用）: E2 では、空白入りの `--variants` パスを単一引用で再実行し、成功した。回帰テスト [L332](../../../tests/unit/sim-m7b-research-import.test.ts#L332) は全件実行で成功した。
- §1b Minor 1（RangeError）: 上記「既定値」の 304 件と Pass 1 Minor 5 のとおり。
- §1c（バッククォートのコードスパン・ANSI-C 単一行引用）: E1 のパス `variants `tick`\nhtml.json` と ID `custom `tick`\n<!--\nid` は、バッククォートと LF を両方含む。フェンス 2 本と前後スペースで出力され、CommonMark 表示から `zsh -c` / `sh -c` で再実行して成功した。回帰テスト [L371](../../../tests/unit/sim-m7b-research-import.test.ts#L371)・[L399](../../../tests/unit/sim-m7b-research-import.test.ts#L399)・[L432](../../../tests/unit/sim-m7b-research-import.test.ts#L432) は存在し、成功した。

## 結論

第4回の指摘 3 件はすべて解消している。Pass 1 の 6 件、Pass 2 の不変条件、件数整合（1,887 / 1,895）、隔離・非接触の条件をすべて満たすことを、クリーンな隔離環境で独立に確認した。判定は **APPROVE**。
