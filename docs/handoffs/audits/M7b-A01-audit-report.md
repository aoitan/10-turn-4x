# M7b-A01 統合再監査報告書

- 判定: `REQUEST_CHANGES`
- 指摘件数: `Blocker: 0 / Major: 0 / Minor: 1 / Question: 0`
- 対象は `HEAD 76d51fb67b5e71b758ea3893dd5bf59209a18798`（`M7b-fix1 f22ade5` を含む）。比較基準は `v0.7-m7a-approved`（`8175abfd8583f63c97f25b1f5b344ae408170719`）。
- macOS 26.6.2、Apple Git 2.50.1、Node v24.19.0、npm 12.0.2、Vite 8.3.8、Vitest 5.1.1、zsh 5.9 で検証した。
- 隔離ビルドと型チェックは exit 0。全ユニットはアーカイブのみで **65ファイル・1884件成功・失敗0**、無視対象 ITF 8本を加えた隔離再実行で **65ファイル・1892件成功・失敗0**。
- 元の `node_modules/.vite` の inode・mtime・size は実行前後とも `101535181|1796454050|128`。元の `TMPDIR` 直下の `SANY*` は 1134 → 1134（増分 +0）。隔離先は削除済み。
- Pass 1 の6件、Pass 2 の禁止領域・境界・件数、§1b の空白入り再現コマンドと例外型を下記に記録した。バッククォート入り引数の再現コマンドに表示上の不具合が1件残る。

[再監査ブリーフ](M7b-A01-reaudit1-brief.md) · [Sol 監査](M7b-A01-sol-report.md) · [Luna 監査](M7b-A01-luna-report.md) · [M7b-fix1 実装報告](../tasks/M7b-fix1-report.md)

## 指摘

**Minor 1 — バッククォートを含む再現コマンドが Markdown 表示で欠損する。** CLI が受理するパス ``variants `tick`.json`` と ID ``custom `tick` id`` を指定した。シェル引用されたコマンドを Markdown のソースから取り出せば exit 0 になる。レポートはコマンド全体を単一バッククォートで囲むため、CommonMark で表示すると引数内のバッククォートが区切りに消費される。表示テキストからコピーしたコマンドはパスと ID が変わり、CLI がファイルを開けず exit 2 になった。コマンド本体に含まれる最長のバッククォート列より長い区切りで囲み、表示から取得したテキストが元のコマンドと一致する回帰テストを追加する。 [シェル引用](../../../src/sim/report.ts#L160) · [Markdown の組み立て](../../../src/sim/report.ts#L193)

## Pass 1 と §1b

| 項目 | コード確認と実測 |
| --- | --- |
| Pass 1 Major 1 | `getSimBoardPreset(spec.board)` から得た `preset` を追跡経路の `createInitialState` の第3引数に渡す。両スクリプトが完走し、5×5・6×6・7×7の各行に首都隣到達の集計が出た。 [cell.ts](../../../scripts/balance-research/lib/cell.ts#L58) |
| Pass 1 Major 2 | `activeGroups` は予約された基準 ID だけを外してグループを集める。CLI 掃引の `比較表: baseline` に `econ-treasury-48（Sol custom）`、`比較表: sol` に `sol-other（Other）` が出た。両グループに3種の情報前提の表がある。 [report.ts](../../../src/sim/report.ts#L54) |
| Pass 1 Major 3 | `cli.ts` から `sweep.ts` に渡した `variantsPath` をレポートで使う。組み込みと同名の `econ-treasury-48` にも実パスが出た。生成コマンドをそのまま再実行し資金閾値999、両ラウンド末フラグ true、霧なしと同じ結果を確認した。 [cli.ts](../../../src/sim/cli.ts#L100) · [sweep.ts](../../../src/sim/sweep.ts#L272) · [report.ts](../../../src/sim/report.ts#L165) |
| Pass 1 Minor 4 | 霧なし3条件の混在掃引で「今回は fogEnabled=false の 3 条件に適用」。霧なし1条件に絞ると「1 条件に適用」。混在掃引に「該当しない」はなく、霧なし観測の比較表2枚には「baseline 行なし」があり「先頭行が基準」は出なかった。霧あり条件だけの対照では「該当しない」と「先頭行が基準」が出た。 [注記](../../../src/sim/report.ts#L72) · [比較表](../../../src/sim/report.ts#L119) |
| Pass 1 Minor 5 | 実装名 `createRuleConfig` と `RuleConfig` 両プロパティの JSDoc が `undefined` の省略扱いと非 boolean の `RangeError` を明記。両フラグで `undefined → false`、`true → true`、数値・文字列・null・オブジェクト・配列・bigint の拒否を実測した。 [RuleConfig](../../../src/core/ruleset.ts#L100) · [createRuleConfig](../../../src/core/ruleset.ts#L349) · [テスト](../../../tests/unit/core-round-end-flags.test.ts#L28) |
| Pass 1 Minor 6 | 標準出力の先頭は「情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）」。README の説明と一致し、5盤面すべて `symmetric= true`。首都間距離は 5 / 6 / 8 / 10 / 14。 [出力](../../../scripts/balance-research/boards-symmetry.ts#L4) · [README](../../../scripts/balance-research/README.md#L12) |
| §1b Major 1 | `variants with space.json` と `custom id`、および空白・単一引用符・`&`・括弧を組み合わせた実パスと ID で、npm を含む生成コマンドを無加工で `zsh -c` に渡し exit 0。設定と局結果は元と一致した。既存回帰テストは空白入りパスと ID のコマンドを Node CLI に差し替えて `sh -c` で実行する。バッククォートの表示上の失敗は上記 Minor 1。 [引用処理](../../../src/sim/report.ts#L158) · [回帰テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L332) |
| §1b Minor 1 | 両フラグの各4入力 `Object.create(null)`、`{ toString: null, valueOf: null }`、`1n`、`Symbol("flag")` はすべて `RangeError`。同じ入力を既定設定の全71キーへ個別に渡し、さらに `treasurySlotThresholds` の不正要素として渡した計288件でも `RangeError` を確認した。全キーの個別指定284件では例外文のキー名も照合した。両プロパティの JSDoc が `{@link createRuleConfig}` を参照する。 [例外文の値変換](../../../src/core/ruleset.ts#L341) · [回帰テスト](../../../tests/unit/core-round-end-flags.test.ts#L32) |

### 隔離実行

| コマンド | 終了コード | 結果 |
| --- | ---: | --- |
| `JOBS=2 node scripts/balance-research/midboard-sweep.ts 1` | 0 | 60/60条件、各1局。4×5・5×5・6×6・7×7に各15行。 |
| `JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1` | 0 | 18/18条件、各1局。5×5・6×6・7×7に各6行。 |
| `node scripts/balance-research/boards-symmetry.ts` | 0 | 指定の標準出力先頭と全5盤面の対称性を確認。 |
| `JOBS=2 node scripts/balance-research/round-end-capital.ts 4 victory` | 0 | 32条件×4局、`observation_only_fog_on / fogEnabled=true`。 |
| `JOBS=2 node scripts/balance-research/civ-mcts.ts 1` | 0 | 7組×1局、`full_info_ignores_fog / fogEnabled=true`。 |
| `npm run typecheck` | 0 | `tsc --noEmit` 成功。 |
| `npm run build -- --configLoader runner` | 0 | 24モジュール、`dist/index.html` と `dist/assets/index-GZpjqIQg.js`。 |
| `npm run build` | 0 | 同じ24モジュールと2成果物。 |
| `npx --no-install vitest run tests/unit --configLoader runner --reporter=dot` | 0 | アーカイブのみで `Test Files 65 passed (65)`、`Tests 1884 passed (1884)`、失敗0。 |
| 同じ全ユニットコマンドに ITF 8本を追加した隔離コピーを使用 | 0 | `Test Files 65 passed (65)`、`Tests 1892 passed (1892)`、失敗0。 |
| `npx --no-install vitest run tests/unit/core-round-end-flags.test.ts tests/unit/sim-m7b-research-import.test.ts --configLoader runner --reporter=dot` | 0 | 2ファイル・62件成功。 |
| `node audit-replay.mjs` | 0 | 下記の CLI 掃引、比較表と霧の注記のアサーション、生成コマンドの再実行。初回の監査用スクリプトは見出しから英語の情報前提 ID を探して失敗したため、表内の情報前提行を検査するよう訂正して再実行した。 |
| `node audit-rules.mjs` | 0 | 5プリセット、両フラグと全71設定キーの例外型をアサーション。 |
| `node audit-render.mjs` | 0 | 下記の表示欠損と終了コードをアサーションして再現。 |

### CLI 入力とコマンド証跡

隔離先の `variants with space.json` と `variants with 'space' & (special).json` は同じ内容。

```json
[
  {"id":"econ-treasury-48","label":"Sol custom","group":"baseline","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"roundEndCapitalFall":true,"economicVictoryTreasury":999}},
  {"id":"sol-other","label":"Other","group":"sol","fogEnabled":true,"configOverrides":{}},
  {"id":"custom id","label":"Spaced custom","group":"sol","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"roundEndCapitalFall":true,"economicVictoryTreasury":999}},
  {"id":"custom 'id' & (special)","label":"Special custom","group":"sol","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"roundEndCapitalFall":true,"economicVictoryTreasury":999}}
]
```

下記の4掃引はすべて exit 0。macOS 上の実行ログでは隔離先の実パスが `/private/tmp` から始まる。

```sh
npm run sim:balance -- --variants '/private/tmp/m7b-audit-G73Lu8F5/variants with space.json' --board grid6x6_hex --mcts-games 1 --noisy-games 4 --iterations 20 --rollout-steps 48 --seed 20261205
npm run sim:balance -- --variants '/private/tmp/m7b-audit-G73Lu8F5/variants with space.json' --variant sol-other --board grid6x6_hex --mcts-games 1 --noisy-games 4 --iterations 20 --rollout-steps 48 --seed 20261205
npm run sim:balance -- --variants '/private/tmp/m7b-audit-G73Lu8F5/variants with space.json' --variant econ-treasury-48 --board grid6x6_hex --mcts-games 1 --noisy-games 4 --iterations 20 --rollout-steps 48 --seed 20261205
npm run sim:balance -- --variants "/private/tmp/m7b-audit-G73Lu8F5/variants with 'space' & (special).json" --variant "custom 'id' & (special)" --board grid6x6_hex --mcts-games 1 --noisy-games 4 --iterations 20 --rollout-steps 48 --seed 20261205
```

下記の各行を1引数として `spawnSync("zsh", ["-c", command])` へ渡した。すべて exit 0。元と再現の ID、overrides、霧、情報前提、シードと盤面、勝敗と VP、棋譜抜粋と全手数の表示を照合した。3局とも `full_info_ignores_fog / fogEnabled=false`、シード20261205、`WinnerB / ScienceVictory`、4ターン、VP A 96 : B 98、全43手。

```sh
npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-G73Lu8F5/variants with space.json' --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48
npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-G73Lu8F5/variants with space.json' --variant 'custom id' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48
npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-G73Lu8F5/variants with '\''space'\'' & (special).json' --variant 'custom '\''id'\'' & (special)' --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48
```

### Minor 1 の再現コマンド

``variants `tick`.json`` の内容は ``[{"id":"custom `tick` id","label":"Backtick","group":"sol","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"economicVictoryTreasury":999}}]``。初回 CLI を次の1行目として実行し exit 0。生成された Markdown ソースから区切りだけを外したコマンドが2行目。表示から取得した全文は3行目に変わった。2〜3行目はそれぞれ `zsh -c` に渡した。

```sh
npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-G73Lu8F5/variants `tick`.json' --variant 'custom `tick` id' --mcts-games 0 --noisy-games 1 --iterations 20 --rollout-steps 48
npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-G73Lu8F5/variants `tick`.json' --variant 'custom `tick` id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 20 --rollout-steps 48
npm run sim:balance -- --board grid6x6_hex --variants '/private/tmp/m7b-audit-G73Lu8F5/variants tick.json' --variant 'custom tick id' --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 20 --rollout-steps 48
```

2行目は exit 0。生成された「再現コマンド」の Markdown 1行を `pandoc -f commonmark -t html`（3.8.3、exit 0）の標準入力に渡すと、HTML は `<code>…/variants </code>tick<code>.json' --variant 'custom </code>tick<code> id' …</code>` になった。最初のコード要素だけを実行すると exit 1、`zsh:1: unmatched '`。全表示テキストの3行目では exit 2、`sim:balance: --variants のファイルを読めない`（`ENOENT`）。

### ルール設定の直接プローブ

隔離先の `audit-rules.mjs` の検証本体。ランタイムで受け取った全対象キーについて、非 boolean や数値以外の値が例外文の整形を経由しても `RangeError` になることを検証した。

```js
import assert from 'node:assert/strict'
import * as rules from './src/core/ruleset.ts'
const { createRuleConfig, DEFAULT_RULE_CONFIG, M4A_RULE_CONFIG } = rules
const flags = ['roundEndVictory', 'roundEndCapitalFall']
for (const [name, config] of Object.entries(rules)) {
  if (name.endsWith('_RULE_CONFIG')) assert.deepEqual(flags.map(f => config[f]), [false, false])
}
const bad = [Object.create(null), { toString: null, valueOf: null }, 1n, Symbol('flag')]
for (const flag of flags) {
  assert.equal(createRuleConfig({ [flag]: undefined })[flag], M4A_RULE_CONFIG[flag])
  assert.equal(createRuleConfig({ [flag]: true })[flag], true)
  for (const value of [null, 0, 1, 'yes', {}, []]) {
    assert.throws(() => createRuleConfig({ [flag]: value }), RangeError)
  }
}
for (const key of Object.keys(DEFAULT_RULE_CONFIG)) {
  for (const value of bad) {
    assert.throws(() => createRuleConfig({ [key]: value }), {
      name: 'RangeError',
      message: new RegExp('RuleConfig\\.' + key + ' '),
    })
  }
}
for (const value of bad) assert.throws(() => createRuleConfig({ treasurySlotThresholds: [value] }), RangeError)
```

## Pass 2 — 禁止領域・境界・件数

- `git diff --name-only v0.7-m7a-approved..HEAD` の全体を読み、`git diff --name-only v0.7-m7a-approved..HEAD -- formal/ src/core/types.ts src/core/map-graph.ts src/web/ index.html tests/mbt/` は出力0行。 `git ls-tree -r --name-only HEAD tests/regressions/itf/` と `find tests/regressions/itf -mindepth 1 -print` はともに `tests/regressions/itf/.gitkeep` だけを出力。
- `src/sim/` の import/export と `rg -n 'src/web|[/.]web/|process\.exit|node:fs|console\.' src/sim` の結果を確認。Web 依存は0件。実コードのファイル I/O と `process.exit` の参照は `cli.ts` だけで、直接の `console.*` も0件。 [CLI 境界](../../../src/sim/cli.ts#L5)
- `M4A_RULE_CONFIG` の両既定値は `false`。派生の `M4B_RULE_CONFIG`、`M5A_RULE_CONFIG`、`DEFAULT_RULE_CONFIG`、`M3_RULE_CONFIG` でも両方 `false` を直接プローブで確認。 [定義と派生](../../../src/core/ruleset.ts#L179)
- `f1-turn-witness.test.ts` は存在する3ディレクトリの `*.itf.json` を列挙し、`it.each(files)` で1本につき1件登録する。アーカイブには固定8本と別経路2本があり、`test ! -e "$audit_dir/artifacts/v3-witnesses"` は成功した。元ツリーの `W-01.itf.json` から `W-08.itf.json` は `git check-ignore -v artifacts/v3-witnesses/*.itf.json` で全8本が `.gitignore:4:artifacts/` に一致。 `cp artifacts/v3-witnesses/*.itf.json "$audit_dir/artifacts/v3-witnesses/"` でその8本を隔離先に加え、同じ全ユニットコマンドで **1892 − 8 = 1884** を再現した。ブリーフ §3 の 1883/1891 は前回の値。今回の HEAD では §1b の空白入り再現コマンドの回帰テストが1件増えており、§2 の 1884/1892 と実測が一致する。 [動的登録](../../../tests/unit/f1-turn-witness.test.ts#L528) · [追加テスト](../../../tests/unit/sim-m7b-research-import.test.ts#L332)

### 形式仕様の SHA-256

`git ls-tree -r --name-only v0.7-m7a-approved formal/` と `git ls-tree -r --name-only HEAD formal/` をそれぞれ `rg '\.qnt$'` で絞り、一覧を `cmp` で照合した。各パスで `git show "v0.7-m7a-approved:$f" | shasum -a 256` と `shasum -a 256 "$audit_dir/$f"` の値を比較。サブディレクトリを含む20ファイルのパスと SHA-256 がすべて一致した。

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

`mktemp -d /tmp/m7b-audit-XXXXXXXX` で `/tmp/m7b-audit-G73Lu8F5` を確保し、`git archive HEAD | tar -x -C "$audit_dir"` で展開した。依存は `rsync -a --exclude=/.vite --exclude=/.vite-temp node_modules/ "$audit_dir/node_modules/"` で独立コピーとし、コピー外を参照するシンボリックリンクは0件。隔離コピー内の設定で `cacheDir` を Vite は `./logs/vite-cache`、Vitest は `./logs/vitest-cache` に指定した。全ユニットおよび関連テストと主ビルドは `--configLoader runner` を使用し、通常の `npm run build` も隔離先で実行した。実行時の `TMPDIR`・`TMP`・`TEMP`・npm キャッシュ・XDG キャッシュ、プローブ、出力はすべて隔離先配下。既存 Vite（PID 73394、port 5173）および隣接ワークツリーへの操作は行っていない。

| 確認 | 実行前 | 隔離先削除後 |
| --- | --- | --- |
| `stat -f '%i|%m|%z' node_modules/.vite` | `101535181|1796454050|128` | `101535181|1796454050|128` |
| `find "$TMPDIR" -maxdepth 1 -name 'SANY*' -prune -print` | 1134件 | 1134件（増分 +0、ソートした一覧も一致） |
| `find "$TMPDIR" -name 'SANY*' -prune -print` の読み取り可能範囲 | 1140件 | 1140件（増分 +0） |

再帰計数は macOS がアクセスを制限する `TemporaryItems` で前後とも読み取りエラーが出たため、読み取り可能範囲の値。直下の計数と一覧比較は正常終了した。隔離先を削除し、ディレクトリが存在しないことを確認してから本報告書を保存した。作業開始時の `GIT_OPTIONAL_LOCKS=0 git status --porcelain=v1 --untracked-files=all` は空で、保存後の出力は以下の1行。

```text
 M docs/handoffs/audits/M7b-A01-audit-report.md
```
