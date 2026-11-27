# 形式検証レポート（自動生成）

`node scripts/run-v3-quint-suite.mjs` の出力です。手で編集しません。

- 開始日時: 2026-11-27T09:11:27.789Z
- 総合結果: **PASS**（35/35）

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | 21.0.13.1 |
| Apalache | 0.62.4 (build 7954daf) |
| TLC（Apalache同梱） | 表示値 2026.11.27.092801（実行ごとに変わる時刻形式のため、ビルド版の特定には使えない） |

## モデルの設定

- formal/toolchain-smoke.qnt（SHA-256: 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b）
- formal/poc_minimal.qnt（SHA-256: 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49）
- formal/f1_turn_types.qnt（SHA-256: 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c）
  - 初期HP（INITIAL_HP）: 4
  - 攻撃力（ATK）: 2
  - 1手番の行動枠数（SLOTS_PER_TURN）: 2
  - 移動力（MOVE_LIMIT）: 2
  - 道路化の通行回数（ROAD_THRESHOLD）: 2
  - 部隊（UNIT_IDS）: Set("A0", "A1", "B0", "B1")
- formal/f1_turn_types_tests.qnt（SHA-256: cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c）
- formal/f1_turn_movement.qnt（SHA-256: 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132）
  - インスタンス f1_turn_movement: BOARD=BOARD_2X4_HEX、MAX_TURNS=2、PLOTTABLE=UNIT_IDS、TRACK_SNAPSHOT=true、TRAFFIC_CAP=NO_TRAFFIC_CAP
  - インスタンス f1_turn_ten_turns: BOARD=BOARD_2X4_HEX、MAX_TURNS=10、PLOTTABLE=Set("A0", "B0")、TRACK_SNAPSHOT=false、TRAFFIC_CAP=ROAD_THRESHOLD
  - TLC設定（formal/tlc-f1.json）: { "maxHeap": "-Xmx1G", "workers": "8" }
  - Apalacheのヒープ（JVM_ARGS）: -Xmx8G
- formal/witnesses/f1_turn_witnesses.qnt（SHA-256: ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c）
  - インスタンス f1_turn_witnesses: BOARD=BOARD_2X4_HEX、MAX_TURNS=2、PLOTTABLE=UNIT_IDS、TRACK_SNAPSHOT=true、TRAFFIC_CAP=NO_TRAFFIC_CAP

## 検査結果

「違反」が期待の行は、反例が見つかることが正しい結果です。所要時間の全体はJVM起動などを含む実測、ツールはQuintの表示値です。

| ID | モデル | 種類 | 対象 | 期待 | 結果 | 判定 | 終了コード | 全体(ms) | ツール(ms) | 指定max-steps | 検査した最大ステップ | TLC generated | TLC distinct | TLC深さ | TLC残り | テスト | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| smoke-typecheck | formal/toolchain-smoke.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 183 | — | — | — | — | — | — | — | — | — |
| smoke-apalache | formal/toolchain-smoke.qnt | apalache | bounded | 成功 | 成功 | OK | 0 | 3847 | 3187 | 8 | 8 | — | — | — | — | — | — |
| smoke-tlc | formal/toolchain-smoke.qnt | tlc | bounded | 成功 | 成功 | OK | 0 | 3441 | 321 | — | — | 5 | 4 | 4 | 0 | — | — |
| poc-typecheck | formal/poc_minimal.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 361 | — | — | — | — | — | — | — | — | — |
| poc-test | formal/poc_minimal.qnt | test | runテスト | 成功 | 成功 | OK | 0 | 408 | — | — | — | — | — | — | — | 8成功/0失敗 | — |
| poc-run-mbt | formal/poc_minimal.qnt | run | ITF生成（--mbt） | 成功 | 成功 | OK | 0 | 366 | 14 | 5 | 5 | — | — | — | — | — | ITF 6状態、全状態にmbt情報あり |
| poc-apalache-stacking | formal/poc_minimal.qnt | apalache | invNoStacking | 成功 | 成功 | OK | 0 | 4769 | 3871 | 5 | 5 | — | — | — | — | — | — |
| poc-tlc-stacking | formal/poc_minimal.qnt | tlc | invNoStacking | 成功 | 成功 | OK | 0 | 3741 | 293 | — | — | 57 | 23 | 3 | 0 | — | — |
| poc-apalache-witness | formal/poc_minimal.qnt | apalache | witnessNoConflictYet | 違反 | 違反 | OK | 1 | 4398 | 3484 | 5 | 1 | — | — | — | — | — | 反例ITF 2状態、最終状態で競合あり |
| poc-tlc-witness | formal/poc_minimal.qnt | tlc | witnessNoConflictYet | 違反 | 違反 | OK | 1 | 3691 | 294 | — | — | 8 | 8 | 2 | 6 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-types-typecheck | formal/f1_turn_types.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 368 | — | — | — | — | — | — | — | — | — |
| v3-types-test | formal/f1_turn_types_tests.qnt | test | runテスト | 成功 | 成功 | OK | 0 | 614 | — | — | — | — | — | — | — | 15成功/0失敗 | — |
| v3-move-typecheck | formal/f1_turn_movement.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 1095 | — | — | — | — | — | — | — | — | — |
| v3-move-test | formal/f1_turn_movement.qnt（f1_turn_movement） | test | runテスト | 成功 | 成功 | OK | 0 | 2788 | — | — | — | — | — | — | — | 33成功/0失敗 | — |
| v3-move-test-ten-turns | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | test | runテスト（D-12・縮約） | 成功 | 成功 | OK | 0 | 1574 | — | — | — | — | — | — | — | 9成功/0失敗 | — |
| v3-witness-typecheck | formal/witnesses/f1_turn_witnesses.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 1335 | — | — | — | — | — | — | — | — | — |
| v3-witness-test | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | test | runテスト（述語の正例・負例） | 成功 | 成功 | OK | 0 | 3069 | — | — | — | — | — | — | — | 23成功/0失敗 | — |
| v3-run-mbt | formal/f1_turn_movement.qnt（f1_turn_movement） | run | ITF生成（--mbt）と独立チェッカーでの遷移分類 | 成功 | 成功 | OK | 0 | 1279 | 109 | 24 | 24 | — | — | — | — | — | ITF 25状態、全状態にmbt情報あり、独立チェッカーで24遷移を分類、ITF 25状態、全状態にmbt情報あり、独立チェッカーで24遷移を分類、ITF 25状態、全状態にmbt情報あり、独立チェッカーで24遷移を分類 |
| v3-apalache-main | formal/f1_turn_movement.qnt（f1_turn_movement） | apalache | invP01_NoStacking、invP02_SlotAndMpBounds、invP03_OwnerOnlyUpdatedAtTurnEnd、invP05_EmptyCapitalPassDoesNotWin、invP06_NoRevisitWithinTurn、invP07_TrafficAndRoadConsistency、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen、invWinnerMatchesCapitals、invHpRange、invTrafficNonNegative、invUnitStandsOnOwnLand | 成功 | 成功 | OK | 0 | 729000 | 726815 | 5 | 5 | — | — | — | — | — | — |
| v3-tlc-main | formal/f1_turn_movement.qnt（f1_turn_movement） | tlc | invP01_NoStacking、invP02_SlotAndMpBounds、invP03_OwnerOnlyUpdatedAtTurnEnd、invP05_EmptyCapitalPassDoesNotWin、invP06_NoRevisitWithinTurn、invP07_TrafficAndRoadConsistency、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen、invWinnerMatchesCapitals、invHpRange、invTrafficNonNegative、invUnitStandsOnOwnLand、時相 propTurnTransitions | 成功 | 成功 | OK | 0 | 87699 | 82547 | — | — | 2378185 | 1492893 | 22 | 0 | — | — |
| v3-tlc-ten-turns | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | tlc | invP01_NoStacking、invP02_SlotAndMpBounds、invP03_OwnerOnlyUpdatedAtTurnEnd、invP05_EmptyCapitalPassDoesNotWin、invP06_NoRevisitWithinTurn、invP07_TrafficAndRoadConsistency、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen、invWinnerMatchesCapitals、invHpRange、invTrafficNonNegative、invUnitStandsOnOwnLand、時相 propTurnTransitions（Option A+B） | 成功 | 成功 | OK | 0 | 108177 | 102943 | — | — | 3741345 | 1571209 | 44 | 0 | — | — |
| v3-tlc-neg-capture-p03 | formal/f1_turn_movement.qnt（f1_turn_movement） | tlc | invP03_OwnerOnlyUpdatedAtTurnEnd（stepCaptureOnMove） | 違反 | 違反 | OK | 1 | 5510 | 369 | — | — | 2 | 2 | 2 | 0 | — | 反例あり |
| v3-tlc-neg-revisit-p06 | formal/f1_turn_movement.qnt（f1_turn_movement） | tlc | invP06_NoRevisitWithinTurn（stepRevisit） | 違反 | 違反 | OK | 1 | 5474 | 387 | — | — | 28 | 28 | 5 | 10 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-tlc-neg-thaw-p11 | formal/f1_turn_movement.qnt（f1_turn_movement） | tlc | invP11_FinishedIsFrozen（stepThawFinished） | 違反 | 違反 | OK | 1 | 5642 | 597 | — | — | 4004 | 3276 | 9 | 2281 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-tlc-neg-capture-ten | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | tlc | 時相 propTurnTransitions（stepCaptureOnMove） | 違反 | 違反 | OK | 1 | 5344 | 370 | — | — | 2 | 2 | 2 | 0 | — | 反例あり |
| v3-tlc-neg-revisit-ten | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | tlc | 時相 propTurnTransitions（stepRevisit） | 違反 | 違反 | OK | 1 | 5395 | 382 | — | — | 10 | 10 | 5 | 1 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-tlc-neg-thaw-ten | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | tlc | 時相 propTurnTransitions（stepThawFinished） | 違反 | 違反 | OK | 1 | 5589 | 562 | — | — | 1393 | 1060 | 14 | 429 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-witness-W-01 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | apalache | not_W01_step1StopCapture | 違反 | 違反 | OK | 1 | 13475 | 10435 | 3 | 2 | — | — | — | — | — | 反例3状態、T1 Playing/NoWinner、移動 A1 2→1 / 手番終了(A) |
| v3-witness-W-02 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | apalache | not_W02_twoStepPassNonCapture | 違反 | 違反 | OK | 1 | 36466 | 33348 | 5 | 5 | — | — | — | — | — | 反例6状態、T2 Playing/NoWinner、移動 A1 2→6 / 手番終了(A) / 移動 B1 5→1 / 移動 B1 1→2 / 手番終了(B) |
| v3-witness-W-03 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | apalache | not_W03_twoUnitsSameTurn | 違反 | 違反 | OK | 1 | 11801 | 8807 | 3 | 2 | — | — | — | — | — | 反例3状態、T1 Playing/NoWinner、移動 A0 3→6 / 移動 A1 2→1 |
| v3-witness-W-04 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | apalache | not_W04_step1ThenAttackFailStaysOnMid | 違反 | 違反 | OK | 1 | 12893 | 9849 | 3 | 2 | — | — | — | — | — | 反例3状態、T1 Playing/NoWinner、移動 A0 3→6 / 攻撃 A0@6→5（不発） |
| v3-witness-W-05 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | apalache | not_W05_attackKillAdvance | 違反 | 違反 | OK | 1 | 21082 | 17914 | 5 | 4 | — | — | — | — | — | 反例5状態、T2 Playing/NoWinner、攻撃 A1@2→5（不発） / 手番終了(A) / 攻撃 B1@5→2（撃破・進入） / 手番終了(B) |
| v3-witness-W-06 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | apalache | not_W06_emptyCapitalPassNonWin | 違反 | 違反 | OK | 1 | 383820 | 380796 | 9 | 9 | — | — | — | — | — | 反例10状態、T2 Playing/NoWinner、移動 A1 2→1 / 手番終了(A) / 移動 B1 5→2 / 移動 B0 4→5 / 移動 B0 5→6 / 手番終了(B) / 移動 A1 1→4 / 移動 A1 4→5 / 手番終了(A) |
| v3-witness-W-07 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | apalache | not_W07_capitalFallFrozen | 違反 | 違反 | OK | 1 | 82001 | 78944 | 8 | 7 | — | — | — | — | — | 反例8状態、T1 Finished/WinnerB、移動 A0 3→6 / 移動 A1 2→1 / 手番終了(A) / 移動 B1 5→2 / 移動 B1 2→3 / 手番終了(B) / 決着後(B) |
| v3-witness-W-08 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | apalache | not_W08_roadBuilt | 違反 | 違反 | OK | 1 | 16816 | 13673 | 6 | 4 | — | — | — | — | — | 反例5状態、T1 Playing/NoWinner、移動 A0 3→6 / 移動 A1 2→3 / 移動 A0 6→2 / 移動 A1 3→6 |

## 実行コマンド

- smoke-typecheck: `./scripts/quint typecheck formal/toolchain-smoke.qnt`
- smoke-apalache: `./scripts/quint verify formal/toolchain-smoke.qnt --backend=apalache --max-steps=8 --invariant=bounded`
- smoke-tlc: `./scripts/quint verify formal/toolchain-smoke.qnt --backend=tlc --tlc-config=formal/tlc.json --invariant=bounded`
- poc-typecheck: `./scripts/quint typecheck formal/poc_minimal.qnt`
- poc-test: `./scripts/quint test formal/poc_minimal.qnt`
- poc-run-mbt: `./scripts/quint run formal/poc_minimal.qnt --mbt --seed=1 --max-samples=10 --max-steps=5 --out-itf=artifacts/poc.itf.json`
- poc-apalache-stacking: `./scripts/quint verify formal/poc_minimal.qnt --backend=apalache --max-steps=5 --invariant=invNoStacking`
- poc-tlc-stacking: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --invariant=invNoStacking`
- poc-apalache-witness: `./scripts/quint verify formal/poc_minimal.qnt --backend=apalache --max-steps=5 --invariant=witnessNoConflictYet --out-itf=artifacts/poc-witness.itf.json`
- poc-tlc-witness: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --invariant=witnessNoConflictYet`
- v3-types-typecheck: `./scripts/quint typecheck formal/f1_turn_types.qnt`
- v3-types-test: `./scripts/quint test formal/f1_turn_types_tests.qnt`
- v3-move-typecheck: `./scripts/quint typecheck formal/f1_turn_movement.qnt`
- v3-move-test: `./scripts/quint test formal/f1_turn_movement.qnt --main=f1_turn_movement`
- v3-move-test-ten-turns: `./scripts/quint test formal/f1_turn_movement.qnt --main=f1_turn_ten_turns`
- v3-witness-typecheck: `./scripts/quint typecheck formal/witnesses/f1_turn_witnesses.qnt`
- v3-witness-test: `./scripts/quint test formal/witnesses/f1_turn_witnesses.qnt`
- v3-run-mbt: `./scripts/quint run formal/f1_turn_movement.qnt --main=f1_turn_movement --mbt --seed=1 --max-samples=20 --max-steps=24 --n-traces=3 --out-itf=artifacts/v3-run_{seq}.itf.json`
- v3-apalache-main: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_movement --backend=apalache --max-steps=5 --invariants invP01_NoStacking invP02_SlotAndMpBounds invP03_OwnerOnlyUpdatedAtTurnEnd invP05_EmptyCapitalPassDoesNotWin invP06_NoRevisitWithinTurn invP07_TrafficAndRoadConsistency invP10_SeaImpassableAndUnowned invP11_FinishedIsFrozen invWinnerMatchesCapitals invHpRange invTrafficNonNegative invUnitStandsOnOwnLand`
- v3-tlc-main: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_movement --backend=tlc --tlc-config=formal/tlc-f1.json --invariants invP01_NoStacking invP02_SlotAndMpBounds invP03_OwnerOnlyUpdatedAtTurnEnd invP05_EmptyCapitalPassDoesNotWin invP06_NoRevisitWithinTurn invP07_TrafficAndRoadConsistency invP10_SeaImpassableAndUnowned invP11_FinishedIsFrozen invWinnerMatchesCapitals invHpRange invTrafficNonNegative invUnitStandsOnOwnLand --temporal=propTurnTransitions`
- v3-tlc-ten-turns: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_ten_turns --backend=tlc --tlc-config=formal/tlc-f1.json --invariants invP01_NoStacking invP02_SlotAndMpBounds invP03_OwnerOnlyUpdatedAtTurnEnd invP05_EmptyCapitalPassDoesNotWin invP06_NoRevisitWithinTurn invP07_TrafficAndRoadConsistency invP10_SeaImpassableAndUnowned invP11_FinishedIsFrozen invWinnerMatchesCapitals invHpRange invTrafficNonNegative invUnitStandsOnOwnLand --temporal=propTurnTransitions`
- v3-tlc-neg-capture-p03: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_movement --backend=tlc --tlc-config=formal/tlc-f1.json --step=stepCaptureOnMove --invariant=invP03_OwnerOnlyUpdatedAtTurnEnd`
- v3-tlc-neg-revisit-p06: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_movement --backend=tlc --tlc-config=formal/tlc-f1.json --step=stepRevisit --invariant=invP06_NoRevisitWithinTurn`
- v3-tlc-neg-thaw-p11: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_movement --backend=tlc --tlc-config=formal/tlc-f1.json --step=stepThawFinished --invariant=invP11_FinishedIsFrozen`
- v3-tlc-neg-capture-ten: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_ten_turns --backend=tlc --tlc-config=formal/tlc-f1.json --step=stepCaptureOnMove --no-invariant --temporal=propTurnTransitions`
- v3-tlc-neg-revisit-ten: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_ten_turns --backend=tlc --tlc-config=formal/tlc-f1.json --step=stepRevisit --no-invariant --temporal=propTurnTransitions`
- v3-tlc-neg-thaw-ten: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_ten_turns --backend=tlc --tlc-config=formal/tlc-f1.json --step=stepThawFinished --no-invariant --temporal=propTurnTransitions`
- v3-witness-W-01: `./scripts/quint verify formal/witnesses/f1_turn_witnesses.qnt --main=f1_turn_witnesses --backend=apalache --max-steps=3 --invariant=not_W01_step1StopCapture --out-itf=artifacts/v3-witnesses/W-01.itf.json`
- v3-witness-W-02: `./scripts/quint verify formal/witnesses/f1_turn_witnesses.qnt --main=f1_turn_witnesses --backend=apalache --max-steps=5 --invariant=not_W02_twoStepPassNonCapture --out-itf=artifacts/v3-witnesses/W-02.itf.json`
- v3-witness-W-03: `./scripts/quint verify formal/witnesses/f1_turn_witnesses.qnt --main=f1_turn_witnesses --backend=apalache --max-steps=3 --invariant=not_W03_twoUnitsSameTurn --out-itf=artifacts/v3-witnesses/W-03.itf.json`
- v3-witness-W-04: `./scripts/quint verify formal/witnesses/f1_turn_witnesses.qnt --main=f1_turn_witnesses --backend=apalache --max-steps=3 --invariant=not_W04_step1ThenAttackFailStaysOnMid --out-itf=artifacts/v3-witnesses/W-04.itf.json`
- v3-witness-W-05: `./scripts/quint verify formal/witnesses/f1_turn_witnesses.qnt --main=f1_turn_witnesses --backend=apalache --max-steps=5 --invariant=not_W05_attackKillAdvance --out-itf=artifacts/v3-witnesses/W-05.itf.json`
- v3-witness-W-06: `./scripts/quint verify formal/witnesses/f1_turn_witnesses.qnt --main=f1_turn_witnesses --backend=apalache --max-steps=9 --invariant=not_W06_emptyCapitalPassNonWin --out-itf=artifacts/v3-witnesses/W-06.itf.json`
- v3-witness-W-07: `./scripts/quint verify formal/witnesses/f1_turn_witnesses.qnt --main=f1_turn_witnesses --backend=apalache --max-steps=8 --invariant=not_W07_capitalFallFrozen --out-itf=artifacts/v3-witnesses/W-07.itf.json`
- v3-witness-W-08: `./scripts/quint verify formal/witnesses/f1_turn_witnesses.qnt --main=f1_turn_witnesses --backend=apalache --max-steps=6 --invariant=not_W08_roadBuilt --out-itf=artifacts/v3-witnesses/W-08.itf.json`

## 制約・未検証範囲

- 1 Quintステップ = 1操作（StepMove / MeleeAttack / EndPlayerTurn / 決着後の stayFinished）。1プレイヤー手番は1〜5ステップ（行動枠2×移動力2＋手番終了）、1ゲームターンはA手番＋B手番。
- Apalache の主設定の有界検査は --max-steps=5（A手番の最大5ステップを完走。6ステップ目以降は不変条件84個の検査が1ステップ数十分かかるため、TLC に任せる）。2ターン全域（最大20ステップ＋決着後1）は TLC 全探索で網羅する。
- f1_turn_ten_turns は ADR-V3-M1-01（Option A+B）の縮約: 操作できる部隊を絞り、TRACK_SNAPSHOT=false（lastAction に遷移前の写しと操作の詳細を残さない）、TRAFFIC_CAP=ROAD_THRESHOLD（通行回数を2で頭打ち）。写しを使う不変条件の部分（P-03 の領有差分、P-05 の通過判定、P-06 の訪問差分、P-07 の増分）はこの設定では検査せず、要約を使わない時相 propTurnTransitions で領有・通行（頭打ち込み）・往復禁止・決着後凍結を調べる。
- TRAFFIC_CAP=2 の頭打ちは、道路化判定（traffic >= 2）・移動・戦闘・領有・時間切れに影響しない。通行回数の実数（3以上）の網羅は主設定（頭打ちなし・2ターン）だけで行う。
- propTurnTransitions は TLC だけで検査する（Apalache の時相検査は実験的で、対話の確認を求めるため使わない）。TLC 負例6本は、壊れた step（移動時の領有・再訪ガードだけを外した往復・決着後に1部隊の MP だけが戻る）を不変条件または時相性質が拒否することを確かめる。決着後の MP 解凍は、P-02 も Finished で mp == 0 を求めるため P-02 と P-11 の両方を破る（run テスト thawAfterFinishIsRejectedTest で残る10個の成立を確認）。P-11 だけの分離は、決着後に手番開始位置だけを変える run テスト corruptStationedAfterFinishIsRejectedTest で、12個のうち P-11 だけが破れることを確かめる。
- TLCは --max-steps を使わず、反例ITFも出力しない。反例ITFはApalacheで生成する。quintはTLCに -deadlock を渡すため、デッドロックは検査していない。違反を見つけた検査は反例発見時点で止まる。
- Witness の ITF は scripts/f1-turn-witness.mjs が、lastAction・frozen・postFinishSteps を使わずに確かめる。正規化の前に ITF の表現を厳格に検査し（整数は #bigint の10進文字列、集合の重複要素・map の重複キー・部隊キーは文字列、タイルキーは整数以外・未知の列挙と Option のタグを拒否）、各状態の部隊8項目・タイル3項目とキー集合を欠けなく読み、連続する状態は規則どおりに作れる次の状態（移動・攻撃・手番終了・決着後の無変化）との完全一致で1操作に分類する（行動枠・MP・訪問履歴・手番の交替・ターン進行・撃破後の位置を含む）。完全な Witness では状態0が F1 の init と一致することも求める。盤面は BOARD_2X4_HEX、ターン上限は2に固定。
- Apalacheは既定の符号化だけを使う。
- F1（v0.3）に含まないもの: 収入、生産、補給、道路の効果、施設、徴兵、研究、地形バフ（V3-08 は stationedAtTurnStart の記録だけ）、VP、AI、霧、長距離攻撃、海の解禁。
- 盤面は 2×4 odd-r ヘクスのみ。3ターン目以降の全部隊の展開と、ほかの盤面は未検証（V3-T02 以降の TS エンジンと fast-check で補う）。
- TLCの深さは、ワーカーが複数のとき厳密でないことがある（状態数は変わらない）。
- TypeScriptの型検査・Vitest はこのスイートに含めない（npm run typecheck と npm test で確認する）。
