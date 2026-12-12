# M13-A01 独立再監査報告書 — Re-audit 2

**Verdict: REQUEST_CHANGES**

| Blocker | Major | Minor |
| ---: | ---: | ---: |
| 0 | 1 | 0 |

**監査役** Sol  
**監査対象** M13 Stage 0 の Fix 2 適用後ワークツリー  
**比較元 HEAD** `1acc610c37264d8ae7328d62b321a2e3ac3a6b7e`

B1・M4・N1 は解消した。M5 では、前回指定された2つの変異を対応するテストが検出するようになった。現行実装が拒否後に同じ探索内で別手を選び、予算枯渇後の再試行で仮想適用を行わないことも独立プローブで確認した。ただし、この2つの挙動を個別に壊す変異は、対応するテストを通過した。Fix 2 が求める退行検知を満たすまで、M5 を Major 1件として残す。 [再監査ブリーフ](M13-A01-reaudit2-brief.md) · [前回報告](M13-A01-reaudit1-sol-report.md) · [Fix 2 修正仕様](../tasks/M13-A01-fix2.md)

## 前回残件の判定

| ID | 判定 | 独立再検証結果 |
| --- | --- | --- |
| B1 | 解消 | 探索seed省略時、固定初期状態で対局seedを `1 → 2` に変えても、A席・B席それぞれの探索入力と全棋譜が一致した。掃引と比較workerでも探索seedの分離を確認した。 |
| M4 | 解消 | `record` 内だけで時計を進めると、両方式とも通常の1意思決定に `5 ms` を計上した。ISMCTSの早期脱出でも経過時間を計上した。 |
| M5 | 部分解消・Major | `blocked:<tile>` → `ok` と再試行の `minIterations: 0` → `1` は検出した。同一探索内の拒否後継続と、反復を増やさず仮想適用だけが増える退行は、対応テストで検出できなかった。 |
| N1 | 解消 | 全情報MCTSの `economic` と `science` で実CLIの勝敗・棋譜が分岐し、掲載コマンドで各結果を再現した。プロファイル省略時はHEADと一致した。 |

## B1 — 対局seedと探索seedの分離

`grid7x7_hex`、霧あり、8反復・ロールアウト6で、`transformInitialState` が両対局に同じ初期状態を返すようにした。`searchSeed` を省略し、`playSimMatch` へ渡す対局seedだけを `1 → 2` に変えた。探索入口でサニタイズ済みコンテキストと `rngSeed` を採取し、席の組合せごとに全呼び出し、全棋譜、意思決定統計を照合した。固定探索マスター `0x517cc1b7` を明示した対照実行とも一致した。 [policies.ts](../../../src/sim/policies.ts#L135)

| A / B | 一致した探索入力 | ISMCTSの初回 `rngSeed` | 対局の初手 | 全手数 |
| --- | ---: | ---: | --- | ---: |
| ISMCTS / heuristic | 62件 | `3424550535` | `A1→9` | 127 |
| heuristic / ISMCTS | 68件 | `96407121` | `A1→1` | 135 |

掃引は `baseSeed=1` と `2` で各方式を1局ずつ動かし、対局ランナーの入口を計測した。両実行ともISMCTSへ `1367130551` を渡し、探索seed未指定の全情報MCTSとnoisy-heuristicには `searchSeed` が渡らなかった。実CLIでも対局seed `20261205` と `20261206` の両方で `--search-seed 1367130551` が掲載された。勝敗と全手数は対局seedに応じて変わり、各対局は自身の掲載コマンドで再現した。明示値 `77` と、3方式に明示値 `0` を渡したケースも再現した。 [sweep.ts](../../../src/sim/sweep.ts#L271) · [cli.ts](../../../src/sim/cli.ts#L104) · [types.ts](../../../src/sim/types.ts#L92) · [report.ts](../../../src/sim/report.ts#L257)

比較workerは `searchSeedBase=6202564`、局番号 `0` で `runCompareTask` を実行した。対局seedが `2657738101` と `2657738102` のどちらでも、ランナーに渡す探索seedは `2657738101` だった。前回の衝突値でも結果が変わらず、`deriveSearchSeed` の引数は2つ、局番号 `1` の出力は `1009801126` だった。 [compare-ai-worker.ts](../../../scripts/balance-research/compare-ai-worker.ts#L30) · [workerの対局呼び出し](../../../scripts/balance-research/compare-ai-worker.ts#L85)

## M4 — 意思決定時間の計測境界

`record` 内の `commands.push` の直前だけで疑似時計を `5 ms` 進めた。`maxTotalSteps=1`、両方式とも2反復・ロールアウト3で、通常の意思決定1回と実適用1回を計測した。その後の強制終了20手は意思決定時間の集計から外れていた。 [全情報MCTSの記録と計測](../../../src/sim/policies.ts#L202) · [ISMCTSの記録と計測](../../../src/sim/policies.ts#L272)

| A席の方式 | 意思決定 | 実適用 | 仮想適用 | `totalElapsedMsA` |
| --- | ---: | ---: | ---: | ---: |
| `mcts-fullinfo` | 1 | 1 | 8 | 5 ms |
| `ismcts` | 1 | 1 | 8 | 5 ms |

別のプローブでは `stepAiPlayer` に `advanced: false` と `decision: null` を返させ、その呼び出しでだけ `7 ms` 進めた。ISMCTS側は通常の意思決定1回、実適用0回、`totalElapsedMsA=7` を記録し、強制終了へ移った。早期脱出経路も経過時間を計上している。 [policies.ts](../../../src/sim/policies.ts#L282)

## M5 — Major — 拒否後の探索継続と仮想適用ゼロを対応テストが保証しない

### 現行実装で確認した挙動

- **探索木の地形拒否。** 固定山フィクスチャ、探索seed `2`、30反復・ロールアウト6で `blockedOutcomeNodes=2`、`blockedOutcomeTiles=[3, 4]`。根の `StepMove:A1:3` は受理11回、拒否1回だった。拒否した反復では `blocked:3|1|A|PlayerTurn|Playing` の直後、同じ粒子のロールアウトでAの第1手番を保ち、ブロック記憶 `[3]` 付きで `A0→1` を選んだ。 [地形拒否の処理](../../../src/sim/ismcts.ts#L345) · [木の展開とロールアウト](../../../src/sim/ismcts.ts#L583)
- **実局の予算枯渇後の再試行。** 固定山フィクスチャ、探索マスター `5`、`maxTotalSteps=1`、上限20反復・最低4反復・ロールアウト4、予算10 ms。疑似時計は最初の3回を `0`、以降を `1000` とした。初回探索は4反復・仮想適用21回で `A1→3` を返し、実局が地形で拒否した。再試行は残予算0、`minIterations=0`、0反復・仮想適用0回で `A0→1` を返し、実局で受理された。集計は意思決定1回、地形再試行1回、実適用2回、予期しない拒否0回だった。 [policies.ts](../../../src/sim/policies.ts#L243) · [ismcts.ts](../../../src/sim/ismcts.ts#L514)

### 変異検証

Nodeのモジュールフックでソースをメモリ上だけで差し替え、対象テストの登録済みコールバックを、同じVitestの `expect` で再実行した。元コードでは両テストが通過した。各変異は個別に適用した。

| 対象テスト | 変異 | 対象テストの結果 | 独立プローブでの結果 |
| --- | --- | --- | --- |
| `unexploredMountainBranchTest` | `applyInSim` の `blocked:<tile>` を `ok` に置換 | **失敗・検出** | `blockedOutcomeNodes=0`、`blockedOutcomeTiles=[]`。 |
| `stepMoveRetryBudgetTest` | 予算枯渇後の再試行を `minIterations=0` から `1` に変更 | **失敗・検出** | 合計4→5反復、仮想適用21→26回。 |
| `unexploredMountainBranchTest` | 拒否子を作った直後、`step.stuck` と同様に `blocked:` でもその反復の探索を打ち切る | **通過・未検出** | 根の `blocked:3` は残り、その粒子での次の一手が消えた。 |
| `stepMoveRetryBudgetTest` | ランナー経由の予算枯渇フォールバックに、結果を破棄する仮想適用を1回追加 | **通過・未検出** | 再試行は0反復のまま、仮想適用0→1回。合計 `totalVirtualApplyCallsA` は21→22。 |

`unexploredMountainBranchTest` は拒否ノードの存在を確認した後、`[3]` を事前にブロックした別のコンテキストで探索を起動している。元の探索を拒否直後に打ち切ると、その別実行は引き続き合法手を返す。`stepMoveRetryBudgetTest` は合計反復数を確認するが、仮想適用回数はアサートしていない。両変異を検出できるテストを追加することが残件となる。具体的には、固定seedの同じ粒子で受理・拒否の枝と拒否直後の同手番の別手を追跡し、実局側は探索マスター `5` の1意思決定で再試行の0反復・仮想適用0回、または初回分と対局集計の一致を検査する。 [地形拒否テスト](../../../tests/unit/sim-ismcts.test.ts#L424) · [予算枯渇テスト](../../../tests/unit/sim-ismcts.test.ts#L947) · [Fix 2 の修正条件](../tasks/M13-A01-fix2.md)

## N1 — 全情報MCTSの掃引プロファイルと再現

実際の `npm run sim:balance` を実行し、Markdownから掲載コマンドを抽出して再実行した。比較した項目は勝者、勝利理由、ターン、VP、全手数、掲載された先頭12手。全条件で元出力と再実行が一致した。 [プロファイルの引き渡し](../../../src/sim/sweep.ts#L279) · [掲載コマンドの組み立て](../../../src/sim/report.ts#L257)

| 全情報MCTSの指定 | 勝者・理由 | ターン | VP A:B | 全手数 | 掲載コマンドのプロファイル指定 |
| --- | --- | ---: | ---: | ---: | --- |
| `--profile economic` | `WinnerB / EconomicVictory` | 7 | `198:240` | 116 | `--profile economic` |
| `--profile science` | `WinnerA / ScienceVictory` | 7 | `108:103` | 82 | `--profile science` |
| A=`economic`、B=`science` | `WinnerA / EconomicVictory` | 7 | `212:121` | 91 | `--profile-a economic --profile-b science` |
| 省略 | `WinnerA / ScienceVictory` | 9 | `245:184` | 114 | 省略 |

実行した元コマンドと掲載コマンドの例。

```sh
npm run sim:balance -- --group baseline --mcts-games 1 --noisy-games 0 --ismcts-games 0 --iterations 2 --rollout-steps 3 --profile economic
npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261205 --mcts-games 1 --noisy-games 0 --profile economic --iterations 2 --rollout-steps 3

npm run sim:balance -- --group baseline --mcts-games 1 --noisy-games 0 --ismcts-games 0 --iterations 2 --rollout-steps 3 --profile science
npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261205 --mcts-games 1 --noisy-games 0 --profile science --iterations 2 --rollout-steps 3

npm run sim:balance -- --group baseline --mcts-games 0 --noisy-games 0 --ismcts-games 1 --iterations 2 --rollout-steps 3
npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261205 --mcts-games 0 --noisy-games 0 --ismcts-games 1 --search-seed 1367130551 --iterations 2 --rollout-steps 3
```

上記ISMCTSの既定ケースは `WinnerA / ScienceVictory`、9ターン、VP `181:163`、117手。対局seedを `20261206` にしたケースは同じ探索マスターで `WinnerB / ScienceVictory`、8ターン、VP `178:198`、103手だった。

## HEAD互換確認

`git show <HEAD>:<path>` でHEADのソースと相対依存を読み、現行版と同じNodeプロセスで別モジュールとして実行した。`grid7x7_hex`・baseline、対局seed `1`、`2`、`20261205`、両席の `mcts-fullinfo`・`noisy-heuristic`・`heuristic` の全組合せを比較した。ISMCTS・探索seed・プロファイル指定のない27局すべてで、全棋譜を含む戻り値が一致した。

Markdownは所要時間を付ける前のフォーマッタ出力を比較した。探索seedとプロファイルを省略し、現行側を `ismctsGames=0`、2反復・ロールアウト3とした。

| 条件グループ | 全情報MCTS / noisy-heuristic の各条件局数 | HEADとの比較 |
| --- | --- | --- |
| `baseline` | 1 / 1 | 7,625バイト完全一致 |
| `all` | 1 / 1 | 52,980バイト完全一致 |
| `baseline` | 1 / 0 | 4,971バイト完全一致 |

## 再検証コマンド結果

| コマンド・実行方式 | 結果 |
| --- | --- |
| `node -v` | `v24.19.0` |
| `npm run typecheck` | exit `0`。 |
| `./node_modules/.bin/vitest run tests/unit/sim-m7a.test.ts tests/unit/sim-ismcts.test.ts --configLoader runner --cache=false` | 通常サンドボックスでは一時ディレクトリの `mkdir` が `EPERM`。exit `1`、`sim-m7a` の62件は通過。`--configLoader native` でも同じ制約を確認。 |
| `TMPDIR=/tmp ./node_modules/.bin/vitest run tests/unit/sim-m7a.test.ts tests/unit/sim-ismcts.test.ts --configLoader runner --cache=false` | リポジトリ外の一時領域を使える権限で実行。exit `0`、2ファイル・168件通過。 |
| `npm run sim:balance -- …` とMarkdownに掲載されたコマンドの再実行 | 元CLI 9実行、重複を除いた掲載コマンド11実行。すべて exit `0`。勝敗・ターン・VP・全手数・掲載棋譜が対応する元出力と一致。 |
| `node --input-type=module -e …` による独立プローブ | B1の探索入口・掃引・worker、M4の通常・早期脱出、M5の実測と4種の変異、27局とMarkdown 3条件のHEAD照合を完了。変異に対する個別テストの成否はM5に記載。 |
| `git diff --check` | exit `0`。 |

監査ではリポジトリ内のファイルを編集・書き込みしていない。CLIは標準出力を使い、プローブと変異はメモリ上で実行した。今回の判定範囲は指定の残件4件、関連するCLI・worker、HEAD互換、および指定2テストファイル。全テストスイート、形式検証、ブラウザ、対戦強度の計測は検証範囲外。