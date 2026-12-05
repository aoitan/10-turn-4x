# M7b-A01 統合再監査報告

- 判定: **REQUEST_CHANGES**
- 指摘件数: **Blocker: 0 / Major: 1 / Minor: 2 / Question: 0**
- 対象: `v0.7-m7a-approved` (`8175abfd8583f63c97f25b1f5b344ae408170719`) から `HEAD` (`05e100de498a979a7835595235596a95b7fc06ae`) まで。`M7b-fix1` (`f22ade5`) と追加修正 `76d51fb`、`3859383`、`05e100d` を含む。
- 実行環境: macOS 26.6.2 (25G83, arm64)、Node 24.19.0、npm 12.0.2、Vite 8.3.8、Vitest 5.1.1、zsh 5.9、`/bin/sh` は Bash 3.2.57、CommonMark レンダラー `commonmark==0.9.1`。
- 隔離結果: `node_modules/.vite` の前後 `101535181|1796454050|128`、OS の `TMPDIR` で読み取り可能だった範囲の `SANY*` は前後とも 1,140 件、増分 **+0**。隔離コピーは 65 ファイル・1,886 件成功、witness 8 本だけを追加した隔離再計測は 65 ファイル・1,894 件成功。いずれも失敗 0 件。
- 監査資料 [統合再監査ブリーフ](M7b-A01-reaudit1-brief.md)、[Pass 1 報告](M7b-A01-sol-report.md)、[Pass 2 報告](M7b-A01-luna-report.md)、[修正報告](../tasks/M7b-fix1-report.md)。

## 指摘

1. **Major｜§1c — LF を含む有効な ID で、CommonMark 表示から再現コマンドが消える。** ファイル名を `` variants `tick`\nhtml.json ``、ID を `` custom `tick`\n<!--\nid `` とした。`\n` は入力の実 LF を表す。CLI は終了 0、元の Markdown にはカスタム局の単一行 ANSI-C 再現コマンドが 2 行あった。CommonMark で文書全体を描画すると、ID がそのまま差し込まれた行の `<!--` から HTML コメントブロックが始まり、カスタム局のコマンドを持つインライン `<code>` は 0 件になった。生 Markdown のスパン内容を取り出した対照実験では `zsh -c` が終了 0。条件名を表示する箇所で制御文字を可視化し、Markdown 構文として解釈されない表記にしてから、文書全体を CommonMark で描画する回帰テストを追加すれば再検証できる。[入力検証](../../../src/sim/sweep.ts#L117) · [冒頭の条件名](../../../src/sim/report.ts#L109) · [再生見出し](../../../src/sim/report.ts#L230)
2. **Minor｜Pass 1 Minor 5 — ブリーフが指定する `resolveRuleConfig` の JSDoc を確認できない。** 基準タグと HEAD の両方で `git grep -n resolveRuleConfig <rev> -- src tests` は一致なし、終了 1。実装名は `createRuleConfig` で、その JSDoc と `RuleConfig` の両プロパティの JSDoc は要求された契約を記載している。実行プローブも合格。ブリーフの参照名を実装に合わせれば、この項目を記載どおり検証できる。[ブリーフ §1](M7b-A01-reaudit1-brief.md#1-pass-1sol-指摘-6-件の修正検証) · [RuleConfig](../../../src/core/ruleset.ts#L100) · [createRuleConfig](../../../src/core/ruleset.ts#L349)
3. **Minor｜Pass 1 Minor 6 — README が stdout 先頭行の全文と一致しない。** stdout は指定文を完全一致で出力する。README は `情報前提: 該当なし` の部分だけを出力例とし、除外理由は周囲の説明文に置いている。意味は一致するが、厳密な文言照合は不合格。README に stdout の先頭行全文を載せ、テストで全行を照合できる。[README](../../../scripts/balance-research/README.md#L12) · [出力元](../../../scripts/balance-research/boards-symmetry.ts#L4) · [既存テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L432)

## 隔離と非接触の証跡

| 計測コマンド | 実行前 | 実行後 |
|---|---:|---:|
| `stat -f '%i\|%m\|%z' node_modules/.vite` | `101535181\|1796454050\|128` | `101535181\|1796454050\|128` |
| `find "$TMPDIR" -name 'SANY*' -print \| wc -l` | 1,140 | 1,140 |
| `git --no-optional-locks status --porcelain=v1` | 出力なし | 報告書を書き込む直前まで出力なし |

OS の `TMPDIR` の再帰走査では、macOS の保護済み `TemporaryItems` に `Operation not permitted` が出た。前後の 1,140 は同じコマンドで読めた範囲の件数。監査プロセスの一時ファイル先は下記の隔離ディレクトリに固定した。前後とも既存 Vite の PID 73394 とポート 5173 に対する操作を行わず、隣接ワークツリーの読み書きや Git 操作も行っていない。

~~~sh
audit_dir=$(mktemp -d /tmp/m7b-audit-XXXXXXXX)
git archive HEAD | tar -x -C "$audit_dir"
# 実際のパスは /tmp/m7b-audit-8E8ImGty（macOS の実体は /private/tmp 配下）
# node_modules は shutil.copytree(..., symlinks=True) で物理コピー。
# .vite / .vite-temp / .cache を除外し、残るリンクの解決先がコピー内にあることを全件確認。
cd "$audit_dir"
mkdir -p .audit/{tmp,npm,cache,zsh}
export TMPDIR="$PWD/.audit/tmp" TMP="$PWD/.audit/tmp" TEMP="$PWD/.audit/tmp"
export XDG_CACHE_HOME="$PWD/.audit/cache" npm_config_cache="$PWD/.audit/npm"
export ZDOTDIR="$PWD/.audit/zsh" npm_config_update_notifier=false
~~~

Vite と Vitest のキャッシュはコピー側の `node_modules` に生成された。必須の `npm run build` と `--configLoader runner` 付きのビルドをともに実行した。検証終了後に隔離ディレクトリを削除し、削除後の `test ! -e /tmp/m7b-audit-8E8ImGty` を確認した。

## Pass 1 — 6 件の照合

| 要件 | 結果 | 証跡 |
|---|---|---|
| Major 1 — `track: true` と実験盤面 | 合格 | `runCell` が `getSimBoardPreset(spec.board)` で取得した `preset` を `createInitialState` の第3引数に渡す。`midboard-sweep.ts` は 60 条件、`midboard-resource-science.ts` は 18 条件完走。両方で 5×5、6×6、7×7 の出力行を確認。 |
| Major 2 — カスタムの `baseline` と `sol` | 合格 | `activeGroups` は基準 **ID** のみをグループ収集から除く。実 CLI の比較表で `baseline` グループに `econ-treasury-48（Sol custom）`、`sol` に `sol-other（Other）` を確認。 |
| Major 3 — 組み込み ID と衝突するカスタム条件 | 合格 | `cli.ts` → `sweep.ts` → `report.ts` で `variantsPath` を保持。生成されたカスタム局 4 件すべてに実パスと `--variant econ-treasury-48` があり、実コマンドを `zsh -c` で再実行するとすべて終了 0。`economicVictoryTreasury=999`、`roundEndVictory=true`、`fogEnabled=false` に加え、盤面・シード・結果・コマンド列抜粋が元の局と一致。 |
| Minor 4 — 霧と基準行の注記 | 合格 | `fogOffCount` の 0・1・2 条件を CLI で再現。1・2 のとき件数を表示し、全条件 `fogEnabled=true` や「該当しない」の文言は出なかった。`observation_only_fog_off` の基準行なしの表は「baseline 行なし」を表示し、「先頭行が基準」は出なかった。 |
| Minor 5 — 省略と例外 | 挙動は合格、参照名は不一致 | 両フラグで `undefined` が既定値を継承し、`null`、`0`、`1`、文字列、オブジェクト、配列、bigint、symbol、null prototype、破損した変換メソッドの各指定は `RangeError`。実装と型の JSDoc、およびユニットテストでも確認。指定された関数名は指摘 2。 |
| Minor 6 — 対称性スクリプトの先頭行 | stdout は合格、README 全文は不一致 | 先頭行は `情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）`。5 盤面すべて `symmetric=true`、首都間距離 5 / 6 / 8 / 10 / 14。README は指摘 3。 |

コード照合先 [cell.ts](../../../scripts/balance-research/lib/cell.ts#L59) · [report.ts](../../../src/sim/report.ts#L55) · [CLI](../../../src/sim/cli.ts#L100) · [sweep.ts](../../../src/sim/sweep.ts#L272) · [フラグのテスト](../../../tests/unit/core-round-end-flags.test.ts#L26)。

## Pass 2 — 不変条件と件数

- **禁止領域**。`git diff --name-only v0.7-m7a-approved..HEAD -- formal/ src/core/types.ts src/core/map-graph.ts src/web/ index.html tests/mbt/` は出力なし。`git ls-files -- 'formal/*.qnt'` に対応する 20 本（直下 12 本、`formal/witnesses/` 8 本）の全 SHA-256 が基準タグと一致。`git ls-tree -r --name-only HEAD -- tests/regressions/itf/` と実ファイルの `find` は `tests/regressions/itf/.gitkeep` のみ。
- **境界**。`src/sim/` の import と API 使用箇所を確認。`src/web/` への依存は 0。`process.exit`、`node:fs`、ファイル入出力は `src/sim/cli.ts` にあり、純粋モジュールにこれらや直接の `console.*` は 0。公開プリセット `M4A_RULE_CONFIG`、`M4B_RULE_CONFIG`、`M5A_RULE_CONFIG`、`DEFAULT_RULE_CONFIG`、`M3_RULE_CONFIG` を Node で import し、両フラグの計 10 値がすべて `false` と確認。
- **件数**。`.gitignore` の `artifacts/` に該当するワークスペースの `W-01.itf.json` から `W-08.itf.json` を `git check-ignore -v` で確認。クリーンアーカイブにはこのディレクトリがなく、固定 8 本と別経路 2 本はある。`existsSync` → `readdirSync` → `it.each(files)` が存在する witness につき 1 ケースを登録する。最初の隔離実行が 1,886 件、無変更の隔離コピーに当該 8 ファイルだけ追加した再実行が 1,894 件。したがって `1894 - 8 = 1886`。追加コピーは再実行後に除去した。[動的登録](../../../tests/unit/f1-turn-witness.test.ts#L528) · [ignore 設定](../../../.gitignore#L4)

~~~sh
git archive v0.7-m7a-approved formal | tar -x -C "$audit_dir/.audit/base"
# 以下は隔離コピー内で実行
find formal -type f -name '*.qnt' | LC_ALL=C sort | xargs shasum -a 256 > .audit/formal.head.sha
(cd .audit/base && find formal -type f -name '*.qnt' | LC_ALL=C sort | xargs shasum -a 256) > .audit/formal.base.sha
diff -u .audit/formal.base.sha .audit/formal.head.sha
wc -l .audit/formal.head.sha
shasum -a 256 .audit/formal.head.sha .audit/formal.base.sha
~~~

`diff` は終了 0・出力なし。`wc` は 20。ファイル名付き SHA-256 一覧そのものの SHA-256 は両方とも `d53277110d07c8a52c37a9f14848b8784db0a4ee0283a793fe3bd49c8478c63b`。

## §1b — シェル引用と RangeError

- `variants with space.json` と `custom id`、さらにアポストロフィ・`&`・`$`・セミコロン入りのパスと ID を実 CLI から生成。表示された `npm run sim:balance -- ...` を置換せず `zsh -c` で各 2 回再実行し、すべて終了 0。設定と試合データが元と一致。空白パスの回帰テストは存在し、テスト内では npm ラッパーを Node 呼び出しに置き換えて `sh` を使用。[回帰テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L332)
- `Object.create(null)`、`{ toString: null, valueOf: null }`、`1n`、`Symbol("flag")` の 4 値を `DEFAULT_RULE_CONFIG` の 71 キーすべてと `treasurySlotThresholds: [0, value]` に渡し、288 件すべて `RangeError`。両フラグの `undefined` と不正値 20 入力も独立に確認。両プロパティの JSDoc に `{@link createRuleConfig}` と契約本文がある。[検証実装](../../../src/core/ruleset.ts#L341) · [回帰テスト](../../../tests/unit/core-round-end-flags.test.ts#L32)

~~~js
// 隔離ルートで node --input-type=module に入力した検証の主要部
import assert from 'node:assert/strict'
import * as rule from './src/core/ruleset.ts'
const flags = ['roundEndVictory', 'roundEndCapitalFall']
const values = [Object.create(null), {toString: null, valueOf: null}, 1n, Symbol('flag')]
for (const [key, preset] of Object.entries(rule).filter(([key]) => key.endsWith('_RULE_CONFIG'))) {
  for (const flag of flags) assert.equal(preset[flag], false, key)
}
for (const flag of flags) {
  assert.equal(rule.createRuleConfig({[flag]: undefined})[flag], rule.DEFAULT_RULE_CONFIG[flag])
  for (const value of [null, 0, 1, 'yes', {}, [], ...values]) {
    assert.throws(() => rule.createRuleConfig({[flag]: value}), RangeError)
  }
}
for (const key of Object.keys(rule.DEFAULT_RULE_CONFIG)) {
  for (const value of values) {
    assert.throws(() => rule.createRuleConfig({[key]: value}), RangeError)
  }
}
for (const value of values) {
  assert.throws(() => rule.createRuleConfig({treasurySlotThresholds: [0, value]}), RangeError)
}
~~~

## §1c — CommonMark と LF

- 指定のバッククォート例は、本文の最長 1 個に対してフェンス 2 個、前後にスペースを 1 個ずつ出力。最長 3 個と `&<` を混ぜた追加例でもフェンス 4 個で、HTML から復号したテキストが損失なく一致。各例のカスタム局 2 件を `zsh -c` で再実行し、すべて終了 0。
- 指定のバッククォート＋LF 例は実ファイル名と実 ID に LF を含む。カスタム局 2 件の再現コマンドはそれぞれ物理的に 1 行で、パスと ID の両方を ANSI-C `$'...'` で引用し、実 LF を `\n` と表現。文書全体を `commonmark.commonmark(stdout)` で描画し、Python `HTMLParser(convert_charrefs=True)` で子要素のコードテキストを取得。取得したコマンドを変更せず `zsh -c` と `sh -c` に渡し、計 4 回すべて終了 0。JSON 設定・霧・情報前提・盤面とシード・結果・棋譜抜粋の 6 項目が元の局と一致した。
- 両回帰テストは存在し、全件ユニット実行で成功。回帰テストはスパンを独自復号するため、文書の周辺構造まで評価する独立プローブを追加した。その結果は指摘 1。 [コードスパン生成](../../../src/sim/report.ts#L191) · [バッククォートの回帰テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L371) · [LF の回帰テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L399)

## 実行コマンドと出力

| 隔離ルートでのコマンド | 終了コード | 出力・確認結果 |
|---|---:|---|
| `npm run typecheck` | 0 | `tsc --noEmit` |
| `npm run build` | 0 | `vite build`、24 modules transformed、`dist/index.html` と `dist/assets/index-GZpjqIQg.js` |
| `npm run build -- --configLoader runner` | 0 | 24 modules transformed、同じ出力ファイル名 |
| `npx --no-install vitest run tests/unit --configLoader runner --reporter=dot` | 0 | `Test Files 65 passed (65)` / `Tests 1886 passed (1886)` / failed 0 |
| `npx --no-install vitest run tests/unit --configLoader runner --reporter=dot`（witness 8 本を隔離側だけに追加） | 0 | `Test Files 65 passed (65)` / `Tests 1894 passed (1894)` / failed 0 |
| `JOBS=2 node scripts/balance-research/midboard-sweep.ts 1` | 0 | `60/60 塊（60 条件・2 並列）`。`grid4x5_hex`、`grid5x5_hex`、`grid6x6_hex`、`grid7x7_hex` 各 15 行 |
| `JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1` | 0 | `18/18 塊（18 条件・2 並列）`。`grid5x5_hex`、`grid6x6_hex`、`grid7x7_hex` 各 6 行 |
| `node scripts/balance-research/boards-symmetry.ts` | 0 | 指定の情報前提行、5 盤面対称 |
| `python3 -m pip --isolated --disable-pip-version-check install --no-cache-dir --target "$PWD/.audit/parser" commonmark==0.9.1` | 0 | CommonMark レンダラーを隔離先にインストール |
| `PYTHONPATH="$PWD/.audit/parser" PYTHONDONTWRITEBYTECODE=1 python3 .audit/replay.py` | 0 | 下記の通常ケースの argv、レンダリング結果、再実行結果を記録 |

### CLI プローブの入力と argv

カスタム条件の共通値は `{"label":"Sol custom","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"economicVictoryTreasury":999}}`。衝突ケースは `id="econ-treasury-48"`、`group="baseline"` と、`{"id":"sol-other","label":"Other","group":"sol","fogEnabled":true,"configOverrides":{}}` を同じ配列に格納。空白・特殊文字・バッククォート・LF の各ケースは該当 ID を `group="sol"` で作成した。霧の対照実験は霧あり 1 条件と霧なし 2 条件。以下は `subprocess.run` に渡した argv の JSON 表記。`\n` は引数配列では LF、再実行用シェル文字列の `\\n` はバックスラッシュと `n` を表す。

~~~text
["npm", "run", "sim:balance", "--", "--board", "grid6x6_hex", "--variants", "/private/tmp/m7b-audit-8E8ImGty/.audit/v.json", "--mcts-games", "1", "--noisy-games", "4", "--iterations", "20"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants /private/tmp/m7b-audit-8E8ImGty/.audit/v.json --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants /private/tmp/m7b-audit-8E8ImGty/.audit/v.json --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants /private/tmp/m7b-audit-8E8ImGty/.audit/v.json --variant econ-treasury-48 --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 20 --rollout-steps 48"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants /private/tmp/m7b-audit-8E8ImGty/.audit/v.json --variant econ-treasury-48 --seed 20261206 --mcts-games 0 --noisy-games 1 --iterations 20 --rollout-steps 48"] exit 0
collision verified 4 report replay(s); fences, HTML text, argv and match data
["npm", "run", "sim:balance", "--", "--board", "grid6x6_hex", "--variants", "/private/tmp/m7b-audit-8E8ImGty/.audit/variants with space.json", "--mcts-games", "0", "--noisy-games", "1", "--iterations", "2", "--rollout-steps", "4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-8E8ImGty/.audit/variants with space.json' --variant 'custom id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-8E8ImGty/.audit/variants with space.json' --variant 'custom id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
space verified 2 report replay(s); fences, HTML text, argv and match data
["npm", "run", "sim:balance", "--", "--board", "grid6x6_hex", "--variants", "/private/tmp/m7b-audit-8E8ImGty/.audit/variants apostrophe's & $ ;.json", "--mcts-games", "0", "--noisy-games", "1", "--iterations", "2", "--rollout-steps", "4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-8E8ImGty/.audit/variants apostrophe'\\''s & $ ;.json' --variant 'custom apostrophe'\\''s & $ ; id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-8E8ImGty/.audit/variants apostrophe'\\''s & $ ;.json' --variant 'custom apostrophe'\\''s & $ ; id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
special verified 2 report replay(s); fences, HTML text, argv and match data
["npm", "run", "sim:balance", "--", "--board", "grid6x6_hex", "--variants", "/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`.json", "--mcts-games", "0", "--noisy-games", "1", "--iterations", "2", "--rollout-steps", "4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`.json' --variant 'custom `tick` id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`.json' --variant 'custom `tick` id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
tick verified 2 report replay(s); fences, HTML text, argv and match data
["npm", "run", "sim:balance", "--", "--board", "grid6x6_hex", "--variants", "/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick```&<.json", "--mcts-games", "0", "--noisy-games", "1", "--iterations", "2", "--rollout-steps", "4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick```&<.json' --variant 'custom `tick```&< id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick```&<.json' --variant 'custom `tick```&< id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
ticks verified 2 report replay(s); fences, HTML text, argv and match data
["npm", "run", "sim:balance", "--", "--board", "grid6x6_hex", "--variants", "/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`\nline.json", "--mcts-games", "0", "--noisy-games", "1", "--iterations", "2", "--rollout-steps", "4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants $'/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`\\nline.json' --variant $'custom `tick`\\nid' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
["sh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants $'/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`\\nline.json' --variant $'custom `tick`\\nid' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
["zsh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants $'/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`\\nline.json' --variant $'custom `tick`\\nid' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
["sh", "-c", "npm run sim:balance -- --board grid6x6_hex --variants $'/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`\\nline.json' --variant $'custom `tick`\\nid' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4"] exit 0
lf verified 2 report replay(s); fences, HTML text, argv and match data
["npm", "run", "sim:balance", "--", "--board", "grid6x6_hex", "--variants", "/private/tmp/m7b-audit-8E8ImGty/.audit/fog-zero.json", "--mcts-games", "0", "--noisy-games", "1", "--iterations", "2"] exit 0
fog-zero verified
["npm", "run", "sim:balance", "--", "--board", "grid6x6_hex", "--variants", "/private/tmp/m7b-audit-8E8ImGty/.audit/fog-two.json", "--mcts-games", "0", "--noisy-games", "1", "--iterations", "2"] exit 0
fog-two verified

~~~

### §1c の不合格ケースのコマンド証跡

入力 JSON の `id` は `` "custom `tick`\n<!--\nid" ``。`group="sol"` と上記の共通設定を使用した。CLI 実行後、stdout 全体を `commonmark.commonmark(stdout)` に渡した。

~~~text
["npm","run","sim:balance","--","--board","grid6x6_hex","--variants","/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`\nhtml.json","--mcts-games","0","--noisy-games","1","--iterations","2","--rollout-steps","4"] exit 0
生 Markdown で --variants を含む再現コマンド行: 2
表示 HTML のインライン <code> で --variants を含む再現コマンド: 0
~~~

生スパンの内容を直接渡す対照も実行した。以下は `zsh -c` に1引数として渡した内容で、終了コードは 0。

~~~sh
npm run sim:balance -- --board grid6x6_hex --variants $'/private/tmp/m7b-audit-8E8ImGty/.audit/variants `tick`\nhtml.json' --variant $'custom `tick`\n<!--\nid' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 2 --rollout-steps 4
~~~
