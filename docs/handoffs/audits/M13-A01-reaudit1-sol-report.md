# M13-A01 独立再監査報告書 — Re-audit 1

**Verdict: REQUEST_CHANGES**

| Blocker | Major | Minor |
| ---: | ---: | ---: |
| 1 | 3 | 0 |

**監査役** Sol  
**対象** M13 Stage 0 の修正後ワークツリー  
**比較元** `1acc610c37264d8ae7328d62b321a2e3ac3a6b7e`

`searchSeed` を明示した対局では、対局seedを変えても探索入力と棋譜が一致した。一方、通常の `sim:balance --ismcts-games 1` は独立した探索seedを供給できず、前回の対局seed依存が残る。比較表の席別集計と逐次実行は改善したが、意思決定時間の計測範囲には実装差がある。指定の162テストは通過したものの、地形拒否の分岐と予算枯渇後の再探索を壊す変異を、追加テストが検出できなかった。新規に、全情報MCTSの掃引が明示プロファイルを無視することも再現した。

## 前回9件の判定

| ID | 判定 | 独立再検証結果 |
| --- | --- | --- |
| B1 | 明示seed経路は合格、統合経路は未解消 | 固定 `searchSeed` で探索入力23回分と棋譜54手が一致。通常のISMCTS掃引が使う省略経路では、同一観測から探索seedと初手が変わった。 |
| B2 | 解消 | 全陸13マスの2経路遮断を再構成。6種すべて1回目で整合。強制矛盾では棄却9回、木適用・逆伝播ともに0。 |
| M1 | 解消 | 遺跡2件の継続、近接撃破進入後の初回偵察、未移動・不存在ID、相手補給・霧、再暗転、首都の初回領有を検証。 |
| M2 | 解消 | HEADとの27対局で棋譜を含む戻り値が一致。`--ismcts-games 0` 相当のMarkdownも `baseline` と全条件でバイト一致。 |
| M3 | 解消 | 掲載されたISMCTSコマンドを同一・異種プロファイルの2条件で実行。勝者・理由・ターン・VP・総手数・掲載棋譜が一致。 |
| M4 | 部分解消 | 仮想・実適用、席別加重平均、時間軸の逐次既定、スピードアップの定義は確認。棋譜記録の計測範囲が方式間で異なる。 |
| M5 | 部分解消 | 固定山、遺跡、偵察、再暗転、次手番の乱数独立を確認。拒否分岐と予算枯渇時の統合テストに退行検知の穴が残る。 |
| m1 | 解消 | Stage 0で受理後の観測を合流させる契約を明記。実際に複数の地物が同じ受理キーに入り、地形拒否は別キーに入った。 |
| m2 | 解消 | 非`balanced`の根基準評価を両方式で確認。根A・相手Bのどちらで打ち切っても `economic / science` の割当は固定。 |

## 未解消事項と新規指摘

### B1 — Blocker — 通常のISMCTS掃引が対局seedから探索seedを生成する

前回指摘に対する明示 `searchSeed` の修正は機能している。`grid7x7_hex`・霧あり・A=ISMCTS・B=heuristic、8反復・ロールアウト6、`transformInitialState` で同一の状態を返す条件で、対局seedだけを `1 → 2` に変えた。`searchSeed=4242` では、探索入口のサニタイズ済みコンテキストと渡したseedが23呼び出しすべて一致した。初回探索seedは両局とも `3388255144`、初手は `A0→9`。棋譜54手と意思決定統計も一致し、両局とも `WinnerA / VpVictory`、VP `245:124` だった。

`searchSeed` を省略し、同一の固定初期状態で通常探索を1手に絞ると次の差を再現した。双方のサニタイズ済み `config.rngSeed` は `0` だった。

| 対局seed | 探索入口のseed | 初手 |
| ---: | ---: | --- |
| 1 | `814657751` | `A1→9` |
| 2 | `2239381829` | `A0→4` |

`runBalanceSweep` のISMCTS呼び出しは `searchSeed` を渡さず、`sim:balance` は探索seedを受け付けない。したがって、M3のリプレイは再現できる一方、通常のISMCTS掃引ではA00の独立マスター要件を満たせない。観測境界における入力依存と初手への影響を確認した。仮想の戦闘や遺跡の乱数結果が実局の結果と一致することまでは示していない。 [policies.ts](../../src/sim/policies.ts#L133) · [sweep.ts](../../src/sim/sweep.ts#L295) · [cli.ts](../../src/sim/cli.ts#L61) · [A00事前レビュー](M13-A00-prereview-sol.md)

比較workerにも限定的な依存が残る。`deriveSearchSeed(6202564, 0, matchSeed)` は `matchSeed=2657738101` で `2657738102`、`matchSeed=2657738102` で `2657738101` を返した。探索seedの候補と対局seedが数値として一致する場合だけ、対局seedを参照して探索seedを変えている。 [compare-ai-worker.ts](../../scripts/balance-research/compare-ai-worker.ts#L30)

**修正条件** ISMCTSを起動する対局・掃引・比較経路で独立した探索マスターを供給し、掃引の再現コマンドにも反映する。workerの導出から対局seedとの衝突判定を外す。ISMCTSを使わず探索seedも省略した従来の対局は、M2で確認した共有ストリームを維持する。

### M4 — Major — 意思決定時間の計測範囲が比較表の記述と異なる

全情報MCTSは実局適用と `record` の後に時計を読む。ISMCTSは `stepAiPlayer` による実局適用の後、`record` の前に時計を読む。比較表は両方式とも「実局への適用・記録まで」と説明している。 [policies.ts](../../src/sim/policies.ts#L198) · [policies.ts](../../src/sim/policies.ts#L263) · [compare-ai-methods.ts](../../scripts/balance-research/compare-ai-methods.ts#L297)

`record` に入ったときだけ仮想時計を5 ms進める計測を、メモリ上で追加した。`maxTotalSteps=1`、各方式2反復・ロールアウト3で、両方とも通常意思決定1回、実適用1回、仮想適用8回だった。その1回の `totalElapsedMsA` は全情報MCTSが `5`、ISMCTSが `0`。記録だけにかかる同一の時間が、片方の `ms/手` から外れる。

**修正条件** 両方式の時計を同じ処理境界で開始・終了し、比較表の記述と一致させる。決定、実局適用、記録にそれぞれ異なる時間を割り当てる疑似時計テストで検証できる。

### M5 — Major — 追加テストが地形拒否の分岐消失と予算枯渇後の最低反復復活を見逃す

指定テストの該当コールバックを、同じVitestの `expect` を用いて個別に再実行した。モジュールの変更はメモリ上だけで適用した。

| 対象テスト | 変異 | 元コード | 変異後 |
| --- | --- | --- | --- |
| `unexploredMountainBranchTest` | 地形拒否の結果トークン `blocked:<tile>` を `ok` に置換 | 通過 | **通過** |
| `stepMoveRetryTest` | 枯渇時の再試行を `minIterations: 0` から `1` に変更 | 通過 | **通過** |
| `streamIndependenceTest` | 独立時も両席がAの乱数ストリームを共有 | 通過 | **失敗** |

山フィクスチャそのものは有効だった。実盤のマス3は未探索の山で `A1→3` は `ImpassableTerrain`。根の行動枝を計測すると、探索seed `2`・30反復で同じ `StepMove:A1:3` に受理11回と `blocked:3` 1回が入った。`unexploredMountainBranchTest` は別途サンプラーの受理と拒否の両方を確認するが、探索木内の結果キーを検査していない。

実局の再試行も発生した。固定山・探索seed `1`・予算0では、Aの地形再試行1回、予期しない拒否0回、意思決定35回、実適用36回。再試行入口の `minIterations` は元コードで `0`、変異では `1` だったが、現行テストのアサーションを双方が満たした。単体の `zeroBudgetFallbackTest` は直接 `minIterations: 0` を渡すため、ランナーがその値を渡さなくなる退行を補えない。 [sim-ismcts.test.ts](../../tests/unit/sim-ismcts.test.ts#L422) · [sim-ismcts.test.ts](../../tests/unit/sim-ismcts.test.ts#L810) · [sim-ismcts.test.ts](../../tests/unit/sim-ismcts.test.ts#L844)

**修正条件** 固定seedで同じ根の枝に受理子と拒否子が作られ、拒否後に対象マスを除いた同手番の候補へ進むことを検査する。実局の再試行テストは、再試行に複数候補が残る局面で、予算0の再試行が仮想適用・反復を増やさないことまで検査する。

### N1 — Major — 全情報MCTSの掃引で明示プロファイルが無視される

`sim:balance` は `--profile economic` と `--profile science` を受理する。`runBalanceSweep` は、noisy-heuristicとISMCTSにはプロファイルを渡すが、全情報MCTSの対局には渡さない。全情報MCTSだけを実行するCLIで両プロファイルを指定したところ、どちらも `WinnerA / ScienceVictory`、9ターン、VP `245:184`、114手で、掲載コマンドからもプロファイルが消えた。 [cli.ts](../../src/sim/cli.ts#L106) · [sweep.ts](../../src/sim/sweep.ts#L264) · [report.ts](../../src/sim/report.ts#L257)

| 同じ盤面・seed・探索予算での実行経路 | 指定 | 勝者・理由 | ターン | VP A:B | 手数 |
| --- | --- | --- | ---: | --- | ---: |
| 掃引CLI | `economic` | `WinnerA / ScienceVictory` | 9 | `245:184` | 114 |
| 掃引CLI | `science` | `WinnerA / ScienceVictory` | 9 | `245:184` | 114 |
| `playSimMatch` を直接呼び出し | 両席 `economic` | `WinnerB / EconomicVictory` | 7 | `198:240` | 116 |
| `playSimMatch` を直接呼び出し | 両席 `science` | `WinnerA / ScienceVictory` | 7 | `108:103` | 82 |

コマンドは `npm run sim:balance -- --group baseline --mcts-games 1 --noisy-games 0 --ismcts-games 0 --iterations 2 --rollout-steps 3 --profile economic`。`science` への置換で同じ結果を再現した。盤面は `grid7x7_hex`、seedは `20261205`。指定プロファイルが反映されたと誤認すると、非`balanced`の方式間比較が成立しない。

**修正条件** 明示されたプロファイルを全情報MCTSにも渡し、実際に使った値を掲載コマンドに復元する。プロファイルを省略した場合はHEAD互換性を保持する。

## 解消項目の実行証跡

### B2 — 13マスの2経路遮断と矛盾粒子の排除

全陸の2経路 `0–1–2–3–4–5–6` と `0–7–8–9–10–11–6` に、枝 `3–12`、`9–12` を接続した。首都A/Bは `0/12`、A領とA部隊は `0/6`、B部隊は `3/9`。両経路の中立道路はAの霧記憶にあり、`3/9` はAの部隊視界外。実局およびAの観測の補給はともに `[0]` だった。

- サンプルseed `1, 2, 3, 9, 17, 101` は全件 `attempts=1`、`consistent=true`、再計算したA補給 `[0]`。観測整合チェッカーも通過した。
- 探索seed `1`、6反復、ロールアウト4、`verifyDeterminization=true` で6シミュレーション完了。
- 未移動の `A1` を `first_step_once` の偵察部隊とする履歴を強制した。サンプラーは `maxAttempts=2` で `consistent=false`。検証付き探索は9粒子を棄却し、`determinizations/simulations/rootVisits/visits/engineApplyCalls` はすべて `0`、`exploredNodes=1`。観測から `A0→1` を返した。 [determinize.ts](../../src/sim/determinize.ts#L486) · [determinize.ts](../../src/sim/determinize.ts#L705) · [ismcts.ts](../../src/sim/ismcts.ts#L510)

### M1 — 履歴と破壊検査

- **遺跡キュー** `grid7x7_hex` で `A0@21`、`A1@7` から手番を終了し、キュー `[21, 7]` を生成した。履歴ありの粒子は全件を保持し、候補0を選んでも実局と同じく `RuinsRewardChoice` を継続。末尾削除と2件目の候補ID順反転は例外になった。履歴なしでは先頭だけの仮説となり、候補0で `PlayerTurn` に進んだ。 [determinize.ts](../../src/sim/determinize.ts#L627) · [determinize.ts](../../src/sim/determinize.ts#L1065)
- **近接撃破進入と偵察** `grid6x6_hex` の `first_step_once` で `A0` が `B1@3` を撃破して進入。続く `A1→6` で、実局と履歴 `null` の粒子はいずれもマス12を開いた。偵察を `A0` が消費済みとする仮説では開かなかった。正しい履歴 `null` との不一致、未移動 `A1`、不存在 `A9` をそれぞれ拒否した。 [determinize.ts](../../src/sim/determinize.ts#L601) · [determinize.ts](../../src/sim/determinize.ts#L1052)
- **補給・霧・初回領有** seed `61` の通常手番まで60手進め、B補給を空にする変更、Bの霧を空にする変更、Aの再暗転マス30の記憶の道路フラグを反転する変更を個別に拒否した。`economicExcludeCapturedTiles=true` の整合粒子は首都の初回領有とAの公開自力開拓接続数 `3` を保持し、B首都の初回領有をAに変える破壊を拒否した。飛び地や非公開の初回領有は、文書化された距離・観測個数の仮説として扱われる。 [determinize.ts](../../src/sim/determinize.ts#L565) · [determinize.ts](../../src/sim/determinize.ts#L823) · [determinize.ts](../../src/sim/determinize.ts#L1025)

### M2 — HEADの棋譜・Markdownとの直接比較

Nodeのモジュールフックで、`git show 1acc610:<path>` のソースと相対依存を読み込み、現行と同じプロセスで比較した。`grid7x7_hex`・baseline・seed `1, 2, 20261205`、A/Bそれぞれ `mcts-fullinfo`・`noisy-heuristic`・`heuristic` の全組合せ、MCTSは2反復・ロールアウト3。27局すべてで棋譜を含む戻り値全体が一致した。

前回の同seedミラー反例も解消した。`20261205` の全情報MCTSは114手・科学勝利・VP `245:184`、noisy-heuristicは69手・首都陥落・VP `84:74`。`ismctsGames=0`、各従来方式1局のMarkdownは `baseline` が7,625バイト、全条件が52,980バイトでHEADと完全一致した。CLIでの `--ismcts-games 0` 実行でも限定情報の表記は出なかった。 [policies.ts](../../src/sim/policies.ts#L140) · [report.ts](../../src/sim/report.ts#L115) · [report.ts](../../src/sim/report.ts#L298)

### M3 — 掲載コマンドの実行

次の入力でレポートを生成し、`再現コマンド` 欄から取り出したコマンドをシェルで実行した。両実行の結果行と棋譜抜粋行を照合した。

```sh
npm run sim:balance -- --group baseline --mcts-games 0 --noisy-games 0 --ismcts-games 1 --iterations 2 --rollout-steps 3 --profile economic
npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261205 --mcts-games 0 --noisy-games 0 --ismcts-games 1 --profile economic --iterations 2 --rollout-steps 3

npm run sim:balance -- --group baseline --mcts-games 0 --noisy-games 0 --ismcts-games 1 --iterations 2 --rollout-steps 3 --profile-a economic --profile-b science
npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261205 --mcts-games 0 --noisy-games 0 --ismcts-games 1 --profile-a economic --profile-b science --iterations 2 --rollout-steps 3
```

| 指定 | 元レポートと再実行で一致した結果 | 手数 |
| --- | --- | ---: |
| `--profile economic` | `WinnerA / EconomicVictory`、6ターン、VP `176:121` | 93 |
| `--profile-a economic --profile-b science` | `Draw / Draw`、7ターン、VP `179:143` | 93 |

両条件で先頭12手の掲載抜粋も一致した。 [report.ts](../../src/sim/report.ts#L257) · [sweep.ts](../../src/sim/sweep.ts#L295)

### M4・m2 — 比較集計と評価契約

- **席別集計** `runCompareTask` を探索側がA/Bの両方で実行して、探索側の統計を合計意思決定数で割り直した。軸Aの対heuristicで、全情報MCTSは意思決定 `58+53`、ノード・シム・仮想適用・実適用／手が `2.6 / 1.7 / 66.5 / 1.0`。ISMCTSは `57+57`、`4.7 / 1.9 / 70.2 / 1.1`。双方とも表と一致し、heuristic席は `-`。ノードの定義差は表に明記されている。 [compare-ai-worker.ts](../../scripts/balance-research/compare-ai-worker.ts#L104) · [compare-ai-methods.ts](../../scripts/balance-research/compare-ai-methods.ts#L225)
- **逐次・並列** 全軸15カード・30局を実行。反復数カードは2並列、時間予算カードは既定の1並列。反復数カードの再計測で、表示上の逐次 `40.5` 秒 ÷ 並列 `21.4` 秒、スピードアップ `1.90` 倍。軸Bで `--time-jobs 2` を明示すると、時間カードに `2（参考値・逐次が主基準）` が付いた。軸Aだけを `JOBS=1/2` で再実行し、3カードの勝敗・VP・ターンと非時刻の探索指標は一致した。時刻の値は各実行の観測値。 [compare-ai-methods.ts](../../scripts/balance-research/compare-ai-methods.ts#L287) · [compare-ai-methods.ts](../../scripts/balance-research/compare-ai-methods.ts#L348)
- **評価契約** 根がAの同一局面で `profile=economic`・`opponentProfile=science` を指定し、両方式の葉評価呼び出しを記録した。葉の手番がAでもBでも `(profileA, profileB)=(economic, science)`。ロールアウトの優先度も行動者に従い根側・相手側の指定を使う。既定の `balanced / balanced` の評価一致は指定テストで通過した。なお、根が `balanced` で相手だけを非`balanced`にする明示指定は、全情報MCTSでは互換分岐により無視され、ISMCTSでは反映される。今回のm2修正指示は根が非`balanced`の場合を対象としている。 [mcts.ts](../../src/sim/mcts.ts#L243) · [ismcts.ts](../../src/sim/ismcts.ts#L483) · [objectives.ts](../../src/sim/objectives.ts#L253)

### m1 — Stage 0の観測分岐

固定山の根の `A1→3` で、粒子上の `Plain`・`Forest`・`Hill`・`Resource` が同じ `ok|1|A|PlayerTurn|Playing` に入ることと、拒否が `blocked:3|1|A|PlayerTurn|Playing` に入ることを実測した。コードは、受理後の新規地形・資源・敵観測・戦闘結果をStage 0ではキーに含めず、一般の観測分岐をStage 2の範囲と明記している。 [ismcts.ts](../../src/sim/ismcts.ts#L358)

## 追加の非漏洩・範囲確認

- 霧ありのB手番で、未探索マス0の地物・資源種別、実局の設定seedと乱数状態、プリセット資源フラグ、相手資金、全局イベント連番を同時に変えた。サニタイズ済み入力は一致。固定探索seed `3, 9, 61` の粒子のデータと探索結果も3件とも一致した。粒子比較では再生成されるグラフ関数の参照を除き、マップの内容を含めて比較した。探索側にプリセットを引き直す経路や、実局のイベント列を直接渡す経路は確認されなかった。B1のランナー経由のseed依存は別途再現済み。 [determinize.ts](../../src/sim/determinize.ts#L107) · [policies.ts](../../src/sim/policies.ts#L225)
- `formal/` と `tests/regressions/itf/` に、HEADとの差分・未追跡ファイルはなかった。`src/core/ai.ts`、`src/web/messages.ts`、`index.html` は既存の作業差分があり、経済重視プロファイルとHTMLの別の表示変更を確認した。この差分にISMCTSを組み込む変更は確認されなかった。未コミットの変更から作業者や導入時期は確定できない。
- `cell.ts` の既存呼び出しを `round-end-capital.ts` と `civ-mcts.ts` で再実行し、それぞれ48条件、7条件を完走した。 [cell.ts](../../scripts/balance-research/lib/cell.ts#L54)

## 再検証コマンド結果

| コマンド・実行方式 | 結果 |
| --- | --- |
| `node -v` | `v24.19.0` |
| `npm run typecheck` | exit `0` |
| `./node_modules/.bin/vitest run tests/unit/sim-m7a.test.ts tests/unit/sim-ismcts.test.ts --configLoader runner --cache=false` | exit `0`。2ファイル、162件通過。 |
| `npm run sim:balance -- --group baseline --mcts-games 1 --noisy-games 1 --ismcts-games 0 --iterations 2 --rollout-steps 3` | exit `0`。従来2方式を実行し、限定情報の表記なし。 |
| `sim:balance` のISMCTS元コマンドと掲載コマンド各2本 | 4実行とも exit `0`。M3の表のとおり一致。 |
| `JOBS=2 node scripts/balance-research/compare-ai-methods.ts --axes A,B,C,D --n 1 --iter 2 --time 1 --measure-speedup` | exit `0`。15カード、30局。反復数カードの逐次再計測も完走。 |
| `JOBS=1` と `JOBS=2` で `node scripts/balance-research/compare-ai-methods.ts --axes A --n 1 --iter 2` | 両方完走。3カードの非時刻結果が一致。 |
| `JOBS=2 node scripts/balance-research/compare-ai-methods.ts --axes B --n 1 --iter 2 --time 1 --time-jobs 2` | exit `0`。3カードを並列の参考値として出力。 |
| `JOBS=2 node scripts/balance-research/round-end-capital.ts 1` | 48条件完走。 |
| `JOBS=2 node scripts/balance-research/civ-mcts.ts 1` | exit `0`。7条件完走。 |
| `git diff --check` | exit `0`。 |
| `node --input-type=module -e …` | B1の探索入力、B2とM1の合成局面、HEAD比較、時計・評価・分岐の計測、非公開入力の改変不変性、テスト変異を独立に実行。反例は各指摘に記載。 |

監査中のリポジトリ内の編集・書き込みはゼロ。`/tmp` の一時ディレクトリ作成もサンドボックスで拒否されたため、独立プローブと変異検証はすべてインライン実行とメモリ上のモジュール差し替えで完了した。監査範囲は指定のStage 0・ソース・テスト・関連CLI。全テストスイート、形式検証、ブラウザ操作、長時間の対戦強度測定は今回の判定範囲外。