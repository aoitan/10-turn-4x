# M7b-A01 統合再監査報告書

- 判定: `REQUEST_CHANGES`
- 指摘件数: `Blocker: 0 / Major: 0 / Minor: 1 / Question: 0`
- 対象は `HEAD 3859383351a1a6dce6c983b726ea608e357ec31a`。比較基準は `v0.7-m7a-approved`（`8175abfd8583f63c97f25b1f5b344ae408170719`）。`git merge-base --is-ancestor f22ade5 HEAD` は exit 0。
- 検証環境は macOS 26.6.2（25G83、arm64）、Apple Git 2.50.1、Node v24.19.0、npm 12.0.2、Vite 8.3.8、Vitest 5.1.1、zsh 5.9、Pandoc 3.8.3。
- Pass 1 の6件と Pass 2 は通過。全ユニットはアーカイブのみで **65ファイル、1,885件成功、失敗0**、無視対象の ITF 8本を追加した隔離実行で **65ファイル、1,893件成功、失敗0**。§1b と §1c の指定例は通過し、改行を含む引数で表示からの再実行に失敗した。
- 元の `node_modules/.vite` の inode・mtime・size は `101535181|1796454050|128` で前後一致。元の `TMPDIR` 直下の `SANY*` は **1,134 → 1,134（増分 +0）**。隔離ディレクトリは削除済み。

[再監査ブリーフ](M7b-A01-reaudit1-brief.md) · [Pass 1 Sol](M7b-A01-sol-report.md) · [Pass 2 Luna](M7b-A01-luna-report.md) · [M7b-fix1 実装報告](../tasks/M7b-fix1-report.md)

## Minor 1 — バッククォートと改行を含む引数が CommonMark 表示で変わる

`--variants` のファイル名を `"variants \u0060tick\u0060\nline.json"`、ID を `"custom \u0060tick\u0060\nid"` とした。ここで `\n` は実際の LF。初回 CLI は両引数を受理して exit 0。生成 Markdown のソースから LF を保持して取り出したコマンドも `zsh -c` で exit 0 となり、ID と資金閾値999を確認した。レポート全体を `pandoc -f commonmark -t json` に渡すと、コードスパン内の LF が空白に正規化された。その `Code` ノードのコマンドを無加工で実行すると、空白入りの別パスを開こうとして `ENOENT`、exit 2 になった。[ID の入力検証](../../../src/sim/sweep.ts#L125) · [シェル引用](../../../src/sim/report.ts#L160) · [コードスパン生成](../../../src/sim/report.ts#L165)

CLI が受理する引数を表示から再実行できるよう、改行をシェル評価時に復元する一行の表現に変換し、CommonMark の表示テキストから同じ argv に戻ることを回帰テストに追加する。単独のバッククォートと最長3連続のバッククォートは、それぞれ2本と4本の区切りおよび両端1スペースで保持できた。今回の指摘は、§1b の特殊文字と §1c のコードスパンに共通する同じ1件として数えた。

## Pass 1 と追加検証

| 項目 | コードと実行の証跡 |
| --- | --- |
| Pass 1 Major 1 | `getSimBoardPreset(spec.board)` で取得した `preset` を `track: true` 経路の `createInitialState` の第3引数へ渡す。両スモークとも exit 0。`grid5x5_hex`、`grid6x6_hex`、`grid7x7_hex` の集計行と首都隣到達列を確認。 [cell.ts](../../../scripts/balance-research/lib/cell.ts#L80) |
| Pass 1 Major 2 | `activeGroups` は予約 ID `baseline` を除いてグループを集める。混在 JSON 入力では `比較表: baseline` と `比較表: sol` が各3表あり、前者に `econ-treasury-48`、後者に `sol-other` が出た。 [report.ts](../../../src/sim/report.ts#L55) |
| Pass 1 Major 3 | CLI が `variantsPath` を掃引結果まで引き渡す。組み込みと同名の `econ-treasury-48` にも `--variants` の実パスと `--variant econ-treasury-48` が出た。表示をそのまま実行し、両ラウンド末フラグ `true`、資金閾値999、霧なし、局結果と棋譜情報の一致を確認。 [cli.ts](../../../src/sim/cli.ts#L100) · [sweep.ts](../../../src/sim/sweep.ts#L275) · [report.ts](../../../src/sim/report.ts#L179) |
| Pass 1 Minor 4 | 霧なし1条件と3条件の実行で各件数の注記を確認。混在時に「すべて fogEnabled=true」「該当しない」は0件。`observation_only_fog_off` の比較表2枚は「baseline 行なし」を表示し、「先頭行が基準」は0件。霧ありのみの対照では「すべて fogEnabled=true なので該当しない」を確認。 [注記](../../../src/sim/report.ts#L72) · [比較表](../../../src/sim/report.ts#L119) |
| Pass 1 Minor 5 | 現行の設定解決関数 `createRuleConfig` と `RuleConfig` の両プロパティに、`undefined` の省略扱いと非 boolean の `RangeError` が明記されている。両フラグの `undefined`・`true`・`false` の結果と、数値2種、文字列、null、オブジェクト、配列、bigint の拒否を直接確認し、既存テストも成功。 [RuleConfig](../../../src/core/ruleset.ts#L100) · [createRuleConfig](../../../src/core/ruleset.ts#L349) · [テスト](../../../tests/unit/core-round-end-flags.test.ts#L32) |
| Pass 1 Minor 6 | `boards-symmetry.ts` の標準出力先頭は `情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）`。README の先頭出力要件と説明に一致。5盤面が `symmetric= true`、首都間距離は 5 / 6 / 8 / 10 / 14。 [スクリプト](../../../scripts/balance-research/boards-symmetry.ts#L4) · [README](../../../scripts/balance-research/README.md#L12) |
| §1b Major 1 | `variants with space.json` と `custom id`、および空白・単一引用符・`&`・括弧を含むパスと ID で、表示から得た `npm run sim:balance` コマンドが `zsh -c` で exit 0。設定と局結果は元と一致。空白入り引数の回帰テストが存在し成功。LF を含むケースは Minor 1。 [回帰テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L332) |
| §1b Minor 1 | `Object.create(null)`、`{ toString: null, valueOf: null }`、`1n`、`Symbol("flag")` を両フラグを含む既定値の全71キーへ個別に渡し、全284件がキー名付きの `RangeError`。`treasurySlotThresholds` の不正要素4件も `RangeError`。両プロパティの JSDoc が `{@link createRuleConfig}` を参照。 [例外整形](../../../src/core/ruleset.ts#L341) · [フラグの回帰テスト](../../../tests/unit/core-round-end-flags.test.ts#L32) |
| §1c | 指定のバッククォート入りパスと ID、および連続列・ID 先頭末尾のバッククォートを含む入力で、`最長列 + 1` 本の区切りと前後パディングを確認。Pandoc の `Code` は各1個で、コマンド本体と一致。`zsh -c` で exit 0・元設定一致。回帰テストが存在し成功。LF を併用したケースは Minor 1。 [フォーマッター](../../../src/sim/report.ts#L165) · [回帰テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L358) |

## Pass 2

- `git diff --name-only v0.7-m7a-approved..HEAD` の対象パスを確認。`git diff --name-only v0.7-m7a-approved..HEAD -- formal/ src/core/types.ts src/core/map-graph.ts src/web/ index.html tests/mbt/` は exit 0・出力0行。`git ls-tree -r --name-only HEAD tests/regressions/itf/` と、元ツリーおよび隔離先での `find tests/regressions/itf -mindepth 1 -print` は、いずれも `tests/regressions/itf/.gitkeep` の1行。
- `rg -n '^(import|export)|\bfs\b|process\.|console\.|import\(' src/sim` で import/export と副作用の参照を確認。`src/web/` への依存は0件。`node:fs` と `process.exit` は CLI 境界だけで、`console.*` は0件。 [CLI 境界](../../../src/sim/cli.ts#L5)
- `M4A_RULE_CONFIG` の定義は両フラグ `false`。派生の `M4B_RULE_CONFIG`、`M5A_RULE_CONFIG`、`DEFAULT_RULE_CONFIG`、`M3_RULE_CONFIG` も全て `false / false` を直接アサートした。 [プリセット定義](../../../src/core/ruleset.ts#L179)
- `git check-ignore -v artifacts/v3-witnesses/*.itf.json` は `W-01.itf.json` から `W-08.itf.json` の全8本で `.gitignore:4:artifacts/` に一致。隔離直後の `test ! -e "$audit_dir/artifacts/v3-witnesses"` は exit 0。テストは存在する3ディレクトリを `existsSync` と `readdirSync` で列挙し、`it.each(files)` で各ファイル1件を登録する。固定8本と別経路2本は両実行に含まれ、無視対象の8本に由来する追加ケースだけが 0 → 8 に変わる。隔離先に `mkdir -p "$audit_dir/artifacts/v3-witnesses"` と `cp artifacts/v3-witnesses/*.itf.json "$audit_dir/artifacts/v3-witnesses/"` を行ってから同じ全ユニットコマンドを再実行し、**1,893 − 8 = 1,885** を再現した。 [動的ケースの登録](../../../tests/unit/f1-turn-witness.test.ts#L528)
- §3 の「1883/1891」は `M7b-fix1` 時点の件数。以降に §1b と §1c の回帰テストが各1件追加され、現 HEAD は §2 が指定する **1885/1893** と一致する。 [§1b の追加テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L332) · [§1c の追加テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L358)

### 隔離実行のコマンドと結果

| コマンド | 終了コード | 結果 |
| --- | ---: | --- |
| `npm run typecheck` | 0 | `tsc --noEmit` |
| `npm run build` | 0 | `vite build`、24モジュール、`dist/index.html` と `dist/assets/index-GZpjqIQg.js`、95ms |
| `npm run build -- --configLoader runner` | 0 | 同じ24モジュールと成果物、99ms |
| `npx --no-install vitest run tests/unit --configLoader runner --reporter=dot` | 0 | `Test Files 65 passed (65)`、`Tests 1885 passed (1885)`、失敗0 |
| `npx --no-install vitest run tests/unit --configLoader runner --reporter=dot`（ITF 8本追加後） | 0 | `Test Files 65 passed (65)`、`Tests 1893 passed (1893)`、失敗0 |
| `npx --no-install vitest run tests/unit/core-round-end-flags.test.ts tests/unit/sim-m7b-research-import.test.ts --configLoader runner --reporter=dot` | 0 | `Test Files 2 passed (2)`、`Tests 63 passed (63)`、失敗0 |
| `JOBS=2 node scripts/balance-research/midboard-sweep.ts 1` | 0 | `60/60` 条件、`N=1`。4×5、5×5、6×6、7×7に各15行、`observation_only_fog_on / fogEnabled=true` |
| `JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1` | 0 | `18/18` 条件、`N=1`。5×5、6×6、7×7に各6行、`observation_only_fog_on / fogEnabled=true` |
| `node scripts/balance-research/boards-symmetry.ts` | 0 | 指定の先頭行と全5盤面の対称性 |
| `JOBS=2 node scripts/balance-research/round-end-capital.ts 4 victory` | 0 | 32条件 × 4局、`observation_only_fog_on / fogEnabled=true` |
| `JOBS=2 node scripts/balance-research/civ-mcts.ts 1` | 0 | 7組 × 1局、`full_info_ignores_fog / fogEnabled=true` |
| `node .audit/probe.mjs` | 0 | CLI・CommonMark・シェルの下記コマンド、比較表と注記、プリセットと例外型のアサーション。既知の LF ケースでは期待した失敗コード2を検出 |
| `node --input-type=module`（標準入力の追加プローブ） | 0 | LF ケースの Markdown ソースからコマンド本体を抽出し `zsh -c` に渡すと exit 0。元の LF と資金閾値999を確認 |

### CLI と CommonMark の実行証跡

`v.json` の通常の混在実行は次の2条件を使用した。霧ありのみの対照は2番目だけ。霧なし3条件の対照は同じ2条件に、1番目と同じ上書き・`group: "sol"` で ID が `custom id` と `custom 'id' & (special)` の2条件を加えた。その他の JSON は1条件で、上書きと霧設定は1番目と同じ、グループは `sol`、ID はそれぞれ argv に記録した値。

```json
[
  {"id":"econ-treasury-48","label":"Sol custom","group":"baseline","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"roundEndCapitalFall":true,"economicVictoryTreasury":999}},
  {"id":"sol-other","label":"Other","group":"sol","fogEnabled":true,"configOverrides":{}}
]
```

パーサーには生成された再現コマンドの Markdown 行を標準入力で渡した。LF ケースではレポート全文を渡した。Pandoc JSON から `t === "Code"` の `c[1]` を取得し、`spawnSync("zsh", ["-c", code])` の引数1個として無加工で渡した。成功した5つの再現すべてで、元と再現の ID・overrides・霧・情報前提・シードと盤面・勝敗と VP・棋譜抜粋と全手数の7行が一致した。以下は argv と終了コードの実ログ。JSON の `\n` は引数内の実際の LF を示す。

~~~~text
["npm","run","sim:balance","--","--board","grid6x6_hex","--mcts-games","1","--noisy-games","4","--iterations","20","--rollout-steps","48","--seed","20261205","--variants","/private/tmp/m7b-audit-jTSwic9F/.audit/v.json"]
exit=0
mixed: baseline=3, sol=3, fogOffTables=2, fogOffCount=1
["pandoc","-f","commonmark","-t","json"]
exit=0
Markdown="- 再現コマンド: `npm run sim:balance -- --board grid6x6_hex --variants /private/tmp/m7b-audit-jTSwic9F/.audit/v.json --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48`"
["zsh","-c","npm run sim:balance -- --board grid6x6_hex --variants /private/tmp/m7b-audit-jTSwic9F/.audit/v.json --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48"]
exit=0
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 96 : B 98
["npm","run","sim:balance","--","--board","grid6x6_hex","--mcts-games","1","--noisy-games","4","--iterations","20","--rollout-steps","48","--seed","20261205","--variants","/private/tmp/m7b-audit-jTSwic9F/.audit/v.json","--variant","sol-other"]
exit=0
["npm","run","sim:balance","--","--board","grid6x6_hex","--mcts-games","1","--noisy-games","4","--iterations","20","--rollout-steps","48","--seed","20261205","--variants","/private/tmp/m7b-audit-jTSwic9F/.audit/v.json"]
exit=0
["npm","run","sim:balance","--","--board","grid6x6_hex","--mcts-games","1","--noisy-games","4","--iterations","20","--rollout-steps","48","--seed","20261205","--variants","/private/tmp/m7b-audit-jTSwic9F/.audit/variants with space.json","--variant","custom id"]
exit=0
["pandoc","-f","commonmark","-t","json"]
exit=0
Markdown="- 再現コマンド: `npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants with space.json' --variant 'custom id' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48`"
["zsh","-c","npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants with space.json' --variant 'custom id' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48"]
exit=0
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 96 : B 98
["npm","run","sim:balance","--","--board","grid6x6_hex","--mcts-games","1","--noisy-games","4","--iterations","20","--rollout-steps","48","--seed","20261205","--variants","/private/tmp/m7b-audit-jTSwic9F/.audit/variants with 'space' & (special).json","--variant","custom 'id' & (special)"]
exit=0
["pandoc","-f","commonmark","-t","json"]
exit=0
Markdown="- 再現コマンド: `npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants with '\\''space'\\'' & (special).json' --variant 'custom '\\''id'\\'' & (special)' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48`"
["zsh","-c","npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants with '\\''space'\\'' & (special).json' --variant 'custom '\\''id'\\'' & (special)' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48"]
exit=0
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 96 : B 98
["npm","run","sim:balance","--","--board","grid6x6_hex","--mcts-games","1","--noisy-games","4","--iterations","20","--rollout-steps","48","--seed","20261205","--variants","/private/tmp/m7b-audit-jTSwic9F/.audit/variants `tick`.json","--variant","custom `tick` id"]
exit=0
["pandoc","-f","commonmark","-t","json"]
exit=0
Markdown="- 再現コマンド: `` npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants `tick`.json' --variant 'custom `tick` id' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48 ``"
["zsh","-c","npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants `tick`.json' --variant 'custom `tick` id' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48"]
exit=0
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 96 : B 98
["npm","run","sim:balance","--","--board","grid6x6_hex","--mcts-games","1","--noisy-games","4","--iterations","20","--rollout-steps","48","--seed","20261205","--variants","/private/tmp/m7b-audit-jTSwic9F/.audit/variants `` and ``` ticks.json","--variant","```custom ``tick` id`"]
exit=0
["pandoc","-f","commonmark","-t","json"]
exit=0
Markdown="- 再現コマンド: ```` npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants `` and ``` ticks.json' --variant '```custom ``tick` id`' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48 ````"
["zsh","-c","npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants `` and ``` ticks.json' --variant '```custom ``tick` id`' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48"]
exit=0
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 96 : B 98
["npm","run","sim:balance","--","--board","grid6x6_hex","--mcts-games","1","--noisy-games","4","--iterations","20","--rollout-steps","48","--seed","20261205","--variants","/private/tmp/m7b-audit-jTSwic9F/.audit/variants `tick`\nline.json","--variant","custom `tick`\nid"]
exit=0
["pandoc","-f","commonmark","-t","json"]
exit=0
["zsh","-c","npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants `tick` line.json' --variant 'custom `tick` id' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48"]
exit=2
sim:balance: --variants のファイルを読めない: /private/tmp/m7b-audit-jTSwic9F/.audit/variants `tick` line.json（ENOENT: no such file or directory, open '/private/tmp/m7b-audit-jTSwic9F/.audit/variants `tick` line.json'）
["zsh","-c","npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-jTSwic9F/.audit/variants `tick`\nline.json' --variant 'custom `tick`\nid' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48"]
exit=0
economicVictoryTreasury=999; ID includes LF
~~~~

### 形式仕様の SHA-256

`git ls-tree -r --name-only "$ref" formal/ | rg '\.qnt$'` を両 ref で実行し、一覧を `cmp` で比較した。各ファイルを `git show "v0.7-m7a-approved:$f" | shasum -a 256` と `shasum -a 256 "$audit_dir/$f"` で照合し、サブディレクトリを含む20本すべてで一致した。

```text
e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1  formal/f0_mvp_integrated.qnt
3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132  formal/f1_turn_movement.qnt
2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c  formal/f1_turn_types.qnt
cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c  formal/f1_turn_types_tests.qnt
8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db  formal/f2_road_supply.qnt
eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e  formal/f3_economy_turn.qnt
cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836  formal/f4_domestic_combat.qnt
7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe  formal/f5_tech_ranged.qnt
9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f  formal/f6_hybrid_fog.qnt
441445d0acfc02d4d1fc2b27b29a5b0e1e4046e6dbb28489c7d83ca9f5e45762  formal/f7_ruins_choice.qnt
10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49  formal/poc_minimal.qnt
6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b  formal/toolchain-smoke.qnt
9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008  formal/witnesses/f0_witnesses.qnt
ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c  formal/witnesses/f1_turn_witnesses.qnt
484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a  formal/witnesses/f2_witnesses.qnt
cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb  formal/witnesses/f3_witnesses.qnt
0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff  formal/witnesses/f4_witnesses.qnt
dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95  formal/witnesses/f5_witnesses.qnt
76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909  formal/witnesses/f6_witnesses.qnt
91d5ad9cf8da358a3e2889d3c815b7a60ae62c25e25db4347ddff03027453f0a  formal/witnesses/f7_witnesses.qnt
```

## 隔離と後片付け

`mktemp -d /tmp/m7b-audit-XXXXXXXX` で `/tmp/m7b-audit-jTSwic9F` を作り、`git archive HEAD | tar -x -C "$audit_dir"` で追跡ファイルを展開した。`cp -RP node_modules "$audit_dir/node_modules"` で依存を複製し、隔離先の依存に含まれるシンボリックリンク10本を解決して隔離先の外への参照が0本であることを確認した。隔離先だけで Vite/Vitest の `cacheDir` に `./.audit/vite-cache` と `./.audit/vitest-cache` を指定。実行時の `TMPDIR`・`TMP`・`TEMP` は隔離先の `.audit/tmp`、`npm_config_cache` は `.audit/npm`、`XDG_CACHE_HOME` は `.audit/cache`。テスト・ビルド・スモーク・一時 JSON・プローブ・ログを隔離先に置き、通常ビルドと runner ビルドは順に再実行して確認した。PID `73394`、port `5173`、隣接ワークツリー `../10-turn-4x-balance-research` への操作は行っていない。

| 計測コマンド | 実行前 | 削除後 |
| --- | --- | --- |
| `stat -f '%i|%m|%z' node_modules/.vite` | `101535181|1796454050|128` | `101535181|1796454050|128` |
| `find "$TMPDIR" -maxdepth 1 -name 'SANY*' -prune -print \| LC_ALL=C sort` | 1134件 | 1134件、増分 +0、ソート済み一覧が完全一致 |
| `find "$TMPDIR" -name 'SANY*'` の読み取り可能範囲 | 1140件 | 1140件、増分 +0 |

再帰計数の前後とも、macOS に読み取りを制限された `TemporaryItems` で `Operation not permitted` が出た。直下の一覧取得は前後とも正常終了。`rm -rf /tmp/m7b-audit-jTSwic9F` と `test ! -e /tmp/m7b-audit-jTSwic9F` は exit 0。

作業開始時の `git --no-optional-locks status --porcelain=v1 --untracked-files=all` は出力0行。報告書の保存後は以下の1行。

```text
 M docs/handoffs/audits/M7b-A01-audit-report.md
```
