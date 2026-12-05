# M7b-A01 独立監査 Pass 1 — Sol

**Verdict `REQUEST_CHANGES`**

| Blocker | Major | Minor | Question |
|---:|---:|---:|---:|
| 0 | 3 | 3 | 0 |

対象は `m7b` の `488c9f7acfa5b865ff638449abd54cb40ece41b9`。比較基準は `v0.7-m7a-approved`（`d149b1b`）。指定の実行チェックはすべて終了コード 0。追加プローブで、実験盤面の研究スクリプトが棋譜の再生時に停止することと、受理されたカスタム条件が比較表から欠落したり、再現コマンドで別の条件に切り替わったりすることを確認した。

判定には監査ブリーフ、決定ログ §16、バランス研究計画 §3・§4.1、M7b 用語集、M7b-T01 指示書・報告を用いた。[監査ブリーフ](M7b-A01-audit-brief.md) · [決定ログ](../../decisions/decision-log.md#16-m7b-移行決定事項2026-12-06--バランス研究計画の確定と実験基盤の取り込み) · [研究計画](../../balance-research-plan.md) · [用語集](../../glossary.md) · [タスク指示書](../tasks/M7b-T01-research-import.md) · [実装報告](../tasks/M7b-T01-report.md)

## 指摘

1. **Major — 実験盤面の追跡付き研究スクリプトが停止する。** `JOBS=2 node scripts/balance-research/midboard-sweep.ts 1` と `JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1` はともに終了コード 1。試合の生成では実験プリセットを使うが、`track: true` の再生では `createInitialState` の第3引数にプリセットを渡していない。本番一覧の検索で実験盤面が引けず、`assertBoard` が `board` の `graph` を読み出すところで失敗する。再生にも取得済みの `preset` を渡すか、共通の再生経路にそろえる。両スクリプトの実験盤面で終了コード 0 と追跡集計を確認する。[cell.ts](../../../scripts/balance-research/lib/cell.ts#L80)
2. **Major — `group: "baseline"` のカスタム条件が比較表から欠落する。** カスタム ID に `group: "baseline"` を指定し、別条件に `group: "sol"` を指定して掃引すると、終了コード 0 で両条件を実行し、欠落側の注目リプレイも出力するが、比較表には後者のグループしか出ない。例えば `{"id":"econ-treasury-48","label":"Sol custom","group":"baseline","fogEnabled":false,"configOverrides":{"roundEndVictory":true,"economicVictoryTreasury":999}}` と `{"id":"sol-other","label":"Other","group":"sol","configOverrides":{}}` の配列で再現する。パーサーが許可するグループを比較表に列挙する。基準条件の識別には予約 ID を使う。[report.ts](../../../src/sim/report.ts#L55) · [sweep.ts](../../../src/sim/sweep.ts#L128)
3. **Major — 組み込みと同じ ID のカスタム条件を再現できない。** 上記の `econ-treasury-48` に対して表示された再現コマンドをそのまま実行すると、元の `economicVictoryTreasury=999`、`roundEndVictory=true`、`fogEnabled=false` の局が、組み込みの `economicVictoryTreasury=48`、`roundEndVictory=false`、`fogEnabled=true` の局に変わる。条件の出所を ID の一致だけで判定しているため、`--variants <variants.json>` が省かれる。カスタム掃引で実行した条件には、その JSON を指定する再現コマンドを出す。[report.ts](../../../src/sim/report.ts#L152) · [cli.ts](../../../src/sim/cli.ts#L100)
4. **Minor — 霧なし条件を含む掃引の説明と表が矛盾する。** 霧あり・霧なしのカスタム条件を同時指定すると、冒頭表には `observation_only_fog_off` と `fogEnabled=false` が出る一方、その直下では「今回の掃引条件はすべて fogEnabled=true」と説明する。また霧なし観測の比較表に基準行が存在しない場合も「先頭行が基準」と表示する。実行した条件に合わせて説明を生成し、基準がない場合は明記する。[report.ts](../../../src/sim/report.ts#L93) · [report.ts](../../../src/sim/report.ts#L112)
5. **Minor — 明示的な `undefined` が両フラグで受理される。** `createRuleConfig({ roundEndVictory: undefined })` と `createRuleConfig({ roundEndCapitalFall: undefined })` は `RangeError` を投げず `false` を返した。共通マージが `undefined` を省略として扱うためで、既定動作への影響は確認されていない。監査ブリーフの「非 boolean は拒否」を満たすには、両キーについて省略と明示指定を区別するか、省略扱いを認める仕様を明文化する必要がある。[ruleset.ts](../../../src/core/ruleset.ts#L342)
6. **Minor — 盤面対称性スクリプトの出力には情報前提の表記がない。** `boards-symmetry.ts` は AI も対戦も実行しないため、`infoRegime` と `fogEnabled` の値は該当なし。監査ブリーフ §Pass 1 の出力確認条件と README の「各スクリプトは結果の先頭に情報前提を 1 行出力する」に合わせるなら、該当なしを明示するか、両文書で盤面検査を適用外とする。[boards-symmetry.ts](../../../scripts/balance-research/boards-symmetry.ts#L1) · [README](../../../scripts/balance-research/README.md#L22)

## 実験フラグの検証

- `DEFAULT`、`M5A`、`M4B`、`M4A`、`M3` の5プリセットで両フラグが `false`。両フラグに対する文字列、数値 `0`・`1`、`null`、配列、オブジェクトの12入力はすべて `RangeError`。明示的な `undefined` は指摘5のとおり。
- A の中世解禁直後と A 手番末はいずれも `Playing`。A・B それぞれの経済単独達成でも A 手番末は決着せず、B 手番末で達成側が `EconomicVictory`。中世の単独達成は同じ決着点で `ScienceVictory`。
- 同時達成のプローブは接続閾値1、資金閾値50。A に中世の前提技術を付与し、A の科学と B の開始資金を変えて両手番を実行した。開始科学100ではコスト10を引いた科学90が VP に残り、B の開始資金100でも A が勝った。科学をコストちょうどにすると B が勝った。

| A 開始科学 | 中世コスト | 解禁直後の A 科学 | B 開始資金 | 最終 VP A / B | B 手番末の結果 |
|---:|---:|---:|---:|---:|---|
| 10 | 10 | 0 | 0 | 34 / 19 | WinnerA / ScienceVictory |
| 10 | 10 | 0 | 100 | 34 / 119 | WinnerB / EconomicVictory |
| 100 | 10 | 90 | 100 | 124 / 119 | WinnerA / ScienceVictory |
| 100 | 10 | 90 | 105 | 124 / 124 | Draw / Draw |
| 100 | 10 | 90 | 106 | 124 / 125 | WinnerB / EconomicVictory |
| 24 | 24 | 0 | 100 | 34 / 119 | WinnerB / EconomicVictory |

- 首都陥落は 7×7 の B 首都45で検証。フラグが `false` のときは A の占領手番末に `WinnerA / CapitalFall`。両フラグが `true` のときは A 所有を確定した状態で B に交代した。B が手番を終えると `WinnerA / CapitalFall`。同じ交代状態から B0 が44から攻撃して首都を奪還すると、B 所有で第2ターンに進んだ。交代後の状態の差し替えは行っていない。

## 盤面・棋譜・CLI の検証

- `src/core/types.ts` と `src/core/map-graph.ts` は基準タグと差分ゼロで、アーカイブ内の SHA-256 も基準と一致した。本番の `BOARD_IDS` と `BOARD_PRESETS` の実行時キーはいずれも `grid2x4_hex`、`grid3x3_hex`、`grid4x5_hex`、`grid7x7_hex` の4盤面。
- 実験3盤面の `isMirrorSymmetric` はすべて `true`。初期部隊は重複なしの陸上配置で、合法手を実行できた。各盤面でシード `20261205` と `20261207`、両フラグ有効・霧あり、A 資金 +8 と B 科学 +3 の `transformInitialState` を使い、計6局を完走。棋譜は5×5で46・73手、6×6で49・56手、10×10で63・77手。全手が受理され、最終 `EngineState` が深い比較で一致した。最終状態の取得には隔離内で戻り値に観測項目を1つ足したソースの複製を使い、元の `playSimMatch` の戻り値と複製の集計・棋譜が一致することも確認した。
- `npm run sim:balance -- --board grid6x6_hex --variants <隔離内JSON> --mcts-games 1 --noisy-games 4 --iterations 20` は終了コード 0。霧あり・霧なしを混ぜた入力の冒頭表、比較表、注目リプレイで `infoRegime` と `fogEnabled` の組を確認した。値は全情報 MCTS の `true`・`false`、観測のみの `observation_only_fog_on / true` と `observation_only_fog_off / false`。冒頭注記と基準行の矛盾、および追加ケースの条件欠落・再現コマンドは指摘2〜4のとおり。
- JSON 構文不正、`configOverrides.roundEndVictroy`、予約 `id: "baseline"` はいずれも終了コード 2。stderr で構文、未知キー名、予約 ID をそれぞれ特定できた。

## 研究スクリプト・指定コマンド

| 隔離内のコマンド | 終了コード | 観測結果 |
|---|---:|---|
| `node scripts/balance-research/boards-symmetry.ts` | 0 | 5盤面すべて対称。首都間距離は 5 / 6 / 8 / 10 / 14。情報前提の出力は指摘6のとおり |
| `JOBS=2 node scripts/balance-research/round-end-capital.ts 4 victory` | 0 | 32条件 × 4局。結果ヘッダに `observation_only_fog_on` と `fogEnabled=true` |
| `JOBS=2 node scripts/balance-research/civ-mcts.ts 1` | 0 | 7組 × 1局。結果ヘッダに `full_info_ignores_fog` と `fogEnabled=true` |
| `npm run typecheck` | 0 | `tsc --noEmit` 成功 |
| `npx --no-install vitest run tests/unit/core-round-end-flags.test.ts tests/unit/sim-m7b-research-import.test.ts --configLoader runner` | 0 | 2ファイル・53件成功 |
| `npm run build -- --configLoader runner` | 0 | Vite 8.3.8、24モジュールを変換して出力 |

README の情報前提表、計画 §3・§4.2、`civ-mcts.ts` と共通ワーカー、両対戦スモークの出力は整合した。観測のみの方策は霧あり、全情報 MCTS はルール上 `fogEnabled=true` でも探索では `EngineState` を直接使う。「AI はすべて霧あり」に相当する説明は README と計画に残っていない。履歴結果の再計測や Pass 2 の全ユニット・形式仕様検査はこの報告の対象外。

## 隔離と後片付け

- 最初の実行検証前に `git archive HEAD` を OS の `TMPDIR` 配下の `m7b-a01-sol.kONrOEPr` に展開。Node `v24.19.0` を使用し、依存は隔離内で `npm ci`。依存・npm キャッシュ・プローブ・JSON・ビルド出力をこのコピーに置いた。プロセスの `TMPDIR` はコピー内の `.audit/tmp` に向けた。
- コピー内だけで Vite の `cacheDir` を `./.audit/vite-cache`、Vitest を `./.audit/vitest-cache` に指定し、両コマンドに `--configLoader runner` を付けた。
- PID `73394` は前後とも同一の起動時刻で `[::1]:5173` を待ち受けていた。プロセス・ポートに対する操作は行わず、OS の一覧で確認した。保存用 worktree `../10-turn-4x-balance-research` への操作は行っていない。
- アーカイブとその配下を削除し、作成した一時ディレクトリの残存は0。OS `TMPDIR` 直下の `SANY*` は開始時 1,134、削除後 1,134、差分 `+0`。元の作業ツリーは報告書作成の直前にクリーンだった。

| 元リポジトリの `node_modules/.vite` | 開始前 | 隔離コピー削除後 |
|---|---:|---:|
| 存在 | あり | あり |
| inode | 101535181 | 101535181 |
| mode | 40755 | 40755 |
| size | 128 | 128 |
| atime | 1796454050 | 1796454050 |
| mtime | 1796454050 | 1796454050 |
| ctime | 1796454050 | 1796454050 |
| birth | 1795438721 | 1795438721 |
