# M7b-A01 統合再監査報告書

- 判定: `REQUEST_CHANGES`
- 指摘件数: `Blocker: 0 / Major: 1 / Minor: 1 / Question: 0`
- 対象: `HEAD 655348ee415bf4c8a09fa4539fdd7d1d0719949a`（`M7b-fix1 f22ade5` を含む）。基準: `v0.7-m7a-approved`（`8175abfd8583f63c97f25b1f5b344ae408170719`）。
- 検証環境: macOS 26.6.2、Apple Git 2.50.1、Node v24.19.0、npm 12.0.2、Vite 8.3.8、Vitest 5.1.1。隔離先は `/tmp/m7b-audit-stiDYpKl`。検証後に削除済み。
- 隔離の前後: 元の `node_modules/.vite` の inode・mtime・size はともに `101535181|1796454050|128`。元の `TMPDIR` 直下の `SANY*` は 1,134 → 1,134、読み取り可能な範囲の再帰計数は 1,140 → 1,140。いずれも増分 `+0`。
- Pass 1 の証跡は下記の6項目と実行コマンドを参照。Pass 2 は禁止領域の差分0件、形式仕様20本の SHA-256 一致、純粋性検査、全5プリセットの既定値を確認。隔離ビルドと型チェックは exit 0。全ユニットはアーカイブのみで **65 ファイル・1,883 件・失敗0**、無視対象 ITF 8 ファイルを加えた隔離再実行で **65 ファイル・1,891 件・失敗0**。

[再監査ブリーフ](M7b-A01-reaudit1-brief.md) · [前回 Sol 監査](M7b-A01-sol-report.md) · [前回 Luna 監査](M7b-A01-luna-report.md) · [M7b-fix1 実装報告](../tasks/M7b-fix1-report.md)

## 指摘

1. **Major 1 — 空白を含む JSON パスで生成された再現コマンドが失敗する（Pass 1 の Major 3）。** CLI は引用符付きで渡されたパスを受理して掃引を実行する。レポートは `variantsPath` を引用せず埋め込むため、出力をそのまま zsh で再実行するとパスが分割され、`sim:balance: 不明な引数: with`、exit 2 となった。出力のパスに引用符を付けると exit 0 となり、元の設定と結果が一致した。パスとバリアント ID をそれぞれ1つのシェル引数として安全に引用し、生成したコマンドを実行する回帰テストを追加する。 [report.ts](../../../src/sim/report.ts#L168) · [CLI の引数処理](../../../src/sim/cli.ts#L68)
2. **Minor 1 — ラウンド末フラグの不正値が常に `RangeError` になるという契約を満たさない（Pass 1 の Minor 5）。** 両フラグに `Object.create(null)` または `{ toString: null, valueOf: null }` を渡すと、エラー文の `String(merged[key])` が先に失敗し、`TypeError: Cannot convert object to primitive value` が発生した。通常のオブジェクト・配列・bigint などはプローブで `RangeError` を確認した。リポジトリのテストは bigint とこのオブジェクト境界をカバーしていない。値の文字列化に依存せず `RangeError` を送出し、両フラグのテストに上記境界と bigint を加える。設定を解決する実装名は `createRuleConfig`。その JSDoc には省略と例外の契約があるので、`RuleConfig` の関連プロパティの JSDoc からも参照できるようにする。 [ruleset.ts](../../../src/core/ruleset.ts#L341) · [例外生成](../../../src/core/ruleset.ts#L378) · [フラグのテスト](../../../tests/unit/core-round-end-flags.test.ts#L28)

## Pass 1 — Sol 指摘6件

| 元の指摘 | コードと実行の確認結果 |
| --- | --- |
| Major 1 | 解消。関数入口で `getSimBoardPreset(spec.board)` から取得した `preset` を `spec.track` 内で `createInitialState` の第3引数に渡す。ブリーフの `spec.preset` に相当する値はローカル変数で保持する。両スクリプトは exit 0。各出力に 5×5・6×6・7×7 の行と首都隣到達の集計がある。 [cell.ts](../../../scripts/balance-research/lib/cell.ts#L58) |
| Major 2 | 解消。`activeGroups` は予約された基準 **ID** だけを除外してグループを集める。掃引で `比較表: baseline` に `econ-treasury-48（Sol custom）`、`比較表: sol` に `sol-other（Other）` が出た。 [report.ts](../../../src/sim/report.ts#L55) |
| Major 3 | 一部解消。CLI で保持したパスをスイートに伝搬し、組み込みと同名でもカスタム条件の実パスを出力する。空白のないパスでは、出力をそのまま実行して設定・霧・情報前提・シード・勝敗・VP・棋譜抜粋が元の局と一致した。空白を含むパスでは上記 Major 1 が残る。 [cli.ts](../../../src/sim/cli.ts#L100) · [sweep.ts](../../../src/sim/sweep.ts#L272) · [report.ts](../../../src/sim/report.ts#L158) |
| Minor 4 | 解消。混在入力の冒頭注記は「今回は fogEnabled=false の 1 条件に適用」。出力全体に「今回の掃引条件はすべて」「該当しない」がなく、`observation_only_fog_off` の比較表2枚には「baseline 行なし」があり「先頭行が基準」がないことを確認した。 [report.ts](../../../src/sim/report.ts#L72) · [表の注記](../../../src/sim/report.ts#L117) |
| Minor 5 | 一部解消。`createRuleConfig` の JSDoc は `undefined` を省略として扱うことと、両フラグの非 boolean に対する `RangeError` を記述する。単体テストと直接呼び出しで両フラグの `undefined → false`、`true → true` を確認した。例外型の境界とテストの不足は上記 Minor 1 を参照。 [ruleset.ts](../../../src/core/ruleset.ts#L341) |
| Minor 6 | 解消。標準出力の先頭は `情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）`。README の「構造検査専用・AI／対戦／霧探索なし・先頭に情報前提の適用外を表示」と整合し、5盤面がすべて `symmetric= true`。 [boards-symmetry.ts](../../../scripts/balance-research/boards-symmetry.ts#L4) · [README](../../../scripts/balance-research/README.md#L12) |

### 研究スクリプトと関連テスト

| 隔離先で実行したコマンド | exit | 実測 |
| --- | ---: | --- |
| `JOBS=2 node scripts/balance-research/midboard-sweep.ts 1` | 0 | 60/60 条件完走、各1局。4×5・5×5・6×6・7×7 の各15行。 |
| `JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1` | 0 | 18/18 条件完走、各1局。5×5・6×6・7×7 の各6行。 |
| `node scripts/balance-research/boards-symmetry.ts` | 0 | 指定の情報前提が先頭。首都間距離は盤面順に 5・6・8・10・14。 |
| `JOBS=2 node scripts/balance-research/round-end-capital.ts 4 victory` | 0 | 32 条件×4局、`observation_only_fog_on / fogEnabled=true`。 |
| `JOBS=2 node scripts/balance-research/civ-mcts.ts 1` | 0 | 7組×1局、`full_info_ignores_fog / fogEnabled=true`。 |
| `npx --no-install vitest run tests/unit/core-round-end-flags.test.ts tests/unit/sim-m7b-research-import.test.ts --configLoader runner --reporter=dot` | 0 | 2ファイル・61件成功。 |

### CLI の入力と再実行

隔離先の `.audit/variants.json` を次の内容で作り、同じ内容を `.audit/variants with space.json` にコピーした。これらのパスは macOS 上の実行ログでは `/private/tmp` として出力された。

```json
[
  {"id":"econ-treasury-48","label":"Sol custom","group":"baseline","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"economicVictoryTreasury":999}},
  {"id":"sol-other","label":"Other","group":"sol","configOverrides":{}}
]
```

実行した掃引と再現コマンド。再現出力は指定のバリアント・シードの先頭リプレイから採取し、表示されたコマンドをそのまま `zsh -c` で実行した。

```sh
npm run sim:balance -- --board grid6x6_hex --variants /private/tmp/m7b-audit-stiDYpKl/.audit/variants.json --mcts-games 1 --noisy-games 4 --iterations 20
npm run sim:balance -- --board grid6x6_hex --variants "/private/tmp/m7b-audit-stiDYpKl/.audit/variants with space.json" --mcts-games 1 --noisy-games 4 --iterations 20
zsh -c 'npm run sim:balance -- --board grid6x6_hex --variants /private/tmp/m7b-audit-stiDYpKl/.audit/variants.json --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48'
zsh -c 'npm run sim:balance -- --board grid6x6_hex --variants /private/tmp/m7b-audit-stiDYpKl/.audit/variants with space.json --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48'
zsh -c 'npm run sim:balance -- --board grid6x6_hex --variants "/private/tmp/m7b-audit-stiDYpKl/.audit/variants with space.json" --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48'
npm run sim:balance -- --board grid6x6_hex --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48
```

順に exit **0 / 0 / 0 / 2 / 0 / 0**。3行目と5行目は元のカスタム局と同じく `economicVictoryTreasury=999`、`roundEndVictory=true`、`fogEnabled=false`、`WinnerB / ScienceVictory`、4ターン、VP A 96 : B 98、棋譜43手。6行目の組み込み対照では `economicVictoryTreasury=48`、`fogEnabled=true`、`WinnerA / ScienceVictory`、3ターン、VP A 53 : B 45、棋譜22手。

### 設定の直接プローブ

隔離先で `node --input-type=module` に次を渡した。exit 0。5プリセットで両フラグが `false`。両フラグで `undefined` と `true` のアサーションが通り、通常の不正値は各9入力で `RangeError`。最後の2種類は両フラグで `TypeError` を出力した。

```js
import assert from "node:assert/strict";
import * as config from "./src/core/ruleset.ts";
const flags = ["roundEndVictory", "roundEndCapitalFall"];
for (const [name, preset] of Object.entries(config)) {
  if (!name.endsWith("_RULE_CONFIG")) continue;
  for (const flag of flags) assert.equal(preset[flag], false);
}
for (const flag of flags) {
  assert.equal(config.createRuleConfig({ [flag]: undefined })[flag], false);
  assert.equal(config.createRuleConfig({ [flag]: true })[flag], true);
  for (const value of [null, 0, 1, "yes", {}, [], 1n, Symbol("flag"), () => {}]) {
    assert.throws(() => config.createRuleConfig({ [flag]: value }), RangeError);
  }
  for (const value of [Object.create(null), { toString: null, valueOf: null }]) {
    try { config.createRuleConfig({ [flag]: value }); }
    catch (error) { console.log(flag, error.name, error.message); }
  }
}
```

## Pass 2 — 不変条件と件数

- `git diff --name-only v0.7-m7a-approved..HEAD` 全体を確認した。追加で `git diff --exit-code --name-only v0.7-m7a-approved..HEAD -- formal/ src/core/types.ts src/core/map-graph.ts src/web/ index.html tests/mbt/` は出力なし、exit 0。元の作業ツリーで `find tests/regressions/itf -mindepth 1 -print` を実行し、`git archive HEAD tests/regressions/itf | tar -tf -` でも確認した。含まれるファイルはいずれも `tests/regressions/itf/.gitkeep` の1件。
- `rg -n 'from |import\(|require\(|process\.exit|console\.|node:fs' src/sim` で import を確認し、web への依存は0件。さらに `rg -n --glob '*.ts' '(\.\./web|src/web/|node:fs|process\s*\.\s*exit\b|console\s*\.)' src/sim` の実コード該当は CLI 境界の `node:fs` と `process.exit(2)` のみ。純粋モジュールにファイル I/O、強制終了、直接の `console.*` 呼び出しはなかった。 [CLI 境界](../../../src/sim/cli.ts#L5)
- `M4A_RULE_CONFIG` で両フラグを `false` と定義。派生の `M4B_RULE_CONFIG`、`M5A_RULE_CONFIG`、`DEFAULT_RULE_CONFIG`、`M3_RULE_CONFIG` もコードと直接プローブの双方で `false / false`。 [ruleset.ts](../../../src/core/ruleset.ts#L179)

| 隔離先で実行したコマンド | exit | 実測 |
| --- | ---: | --- |
| `npm run typecheck` | 0 | `tsc --noEmit` 成功。 |
| `npm run build` | 0 | Vite 8.3.8、24モジュール、`dist/index.html` と `dist/assets/index-DS5lRMfI.js` を生成。 |
| `npm run build -- --configLoader runner` | 0 | 24モジュール、同じ2成果物を生成。 |
| `npx --no-install vitest run tests/unit --configLoader runner --reporter=dot` | 0 | アーカイブのみで `Test Files 65 passed (65)` / `Tests 1883 passed (1883)` / 失敗0。 |
| `npx --no-install vitest run tests/unit --configLoader runner --reporter=dot` | 0 | 同じ隔離先に ITF 8本を追加後、`Test Files 65 passed (65)` / `Tests 1891 passed (1891)` / 失敗0。 |

`tests/unit/f1-turn-witness.test.ts:528–539` は `existsSync` で存在するディレクトリを選び、`readdirSync` で集めた `*.itf.json` ごとに `it.each(files)` を1ケース登録する。隔離先には追跡済みの標準8本と別経路2本があるが、`artifacts/v3-witnesses` ディレクトリは存在せず、そこから登録されるケースは0件。元の作業ツリーの `W-01.itf.json` から `W-08.itf.json` までは `find artifacts/v3-witnesses -maxdepth 1 -type f -name '*.itf.json' -print` で8本を確認。 `git ls-files artifacts/v3-witnesses` は出力なし、`git check-ignore -v artifacts/v3-witnesses/*.itf.json` は全8本で `.gitignore:4:artifacts/`。その8本だけを隔離先の同じ相対パスにコピーして、同じコマンドで1,891件を再現した。よって **1,891 − 8 = 1,883**。 [動的登録](../../../tests/unit/f1-turn-witness.test.ts#L528)

### 形式仕様の SHA-256

`git ls-tree -r --name-only v0.7-m7a-approved -- formal/` と `git ls-tree -r --name-only HEAD -- formal/` の出力をそれぞれ `rg '\.qnt$'` で絞り、パス一覧を `diff -u` で照合した。各パスの基準タグ版は `git show "v0.7-m7a-approved:$entry" | shasum -a 256`、HEAD 版はアーカイブ内で `shasum -a 256 "$entry"` を実行。パス一覧とハッシュ一覧はいずれも `diff -u` が出力なし、exit 0。両方の SHA-256 を以下に示す。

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

- 元の作業ツリーから `mktemp -d /tmp/m7b-audit-XXXXXXXX`、`git archive HEAD | tar -x -C "/tmp/m7b-audit-stiDYpKl"`、`cp -RP node_modules "/tmp/m7b-audit-stiDYpKl/node_modules"` を実行。依存内のシンボリックリンクはすべて隔離先に解決された。コピーした Vite キャッシュを隔離先で除去し、アーカイブ側の一時設定のみで `cacheDir` を Vite は `./.audit/vite-cache`、Vitest は `./.audit/vitest-cache` に指定。検証プロセスの `TMPDIR`、`TMP`、`TEMP`、`npm_config_cache`、`XDG_CACHE_HOME` を隔離先の `.audit/` 配下に向けた。ログ、JSON、コピーした ITF、ビルド出力も同じ隔離先に置いた。
- 初回の隔離用設定で `configLoader: "runner"` を Vite の設定オブジェクトに入れたため、初回の `npm run typecheck` は `TS2769`、exit 1。隔離用設定からこのプロパティを取り除き、上表の型チェックとビルドを再実行した。runner は Vitest と追加の Vite ビルドで CLI フラグとして指定した。初回ビルド自体は exit 0。
- `stat -f '%i|%m|%z' node_modules/.vite` は実行前・隔離先削除後とも `101535181|1796454050|128`。元の `TMPDIR` で `find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'SANY*' -print | wc -l` を測り、再帰では `find "${TMPDIR:-/tmp}" -name 'SANY*' -print | LC_ALL=C sort` の前後のパス一覧を照合した。再帰で macOS によりアクセスを拒否されたパスは前後とも同じ42件。監査プロセスは隔離先の一時ディレクトリを使用し、その配下の `SANY*` は0件。
- Vite PID `73394` とポート `5173` への操作・接続、隣接ワークツリー `../10-turn-4x-balance-research` への読み書き・Git 操作は行っていない。
- Python の `shutil.rmtree` で上記の隔離ディレクトリを削除し、`test ! -e "/tmp/m7b-audit-stiDYpKl"` は exit 0。元の `git --no-optional-locks status --short` は監査開始前と隔離先の削除後、報告書を書く直前に出力なし。
