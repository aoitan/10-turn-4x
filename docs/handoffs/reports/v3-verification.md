# 形式検証レポート（自動生成）

`node scripts/run-v3-quint-suite.mjs` の出力です。手で編集しません。

- 開始日時: 2026-11-27T15:23:50.521Z
- 総合結果: **PASS**（37/37）

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | 21.0.13.1 |
| Apalache | 0.62.4 (build 7954daf) |
| TLC（Apalache同梱） | 表示値 2026.11.27.152649（実行ごとに変わる時刻形式のため、ビルド版の特定には使えない） |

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
  - TLC設定（formal/tlc-f1.json）: { "maxHeap": "-Xmx4G", "workers": "8" }
  - Apalacheのヒープ（JVM_ARGS）: -Xmx8G
- formal/witnesses/f1_turn_witnesses.qnt（SHA-256: ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c）
  - インスタンス f1_turn_witnesses: BOARD=BOARD_2X4_HEX、MAX_TURNS=2、PLOTTABLE=UNIT_IDS、TRACK_SNAPSHOT=true、TRAFFIC_CAP=NO_TRAFFIC_CAP

## 検査結果

「違反」が期待の行は、反例が見つかることが正しい結果です。所要時間の全体はJVM起動などを含む実測、ツールはQuintの表示値です。

| ID | モデル | 種類 | 対象 | 期待 | 結果 | 判定 | 終了コード | 全体(ms) | ツール(ms) | 指定max-steps | 検査した最大ステップ | TLC generated | TLC distinct | TLC深さ | TLC残り | テスト | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| smoke-typecheck | formal/toolchain-smoke.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 590 | — | — | — | — | — | — | — | — | — |
| smoke-apalache | formal/toolchain-smoke.qnt | apalache | bounded | 成功 | 成功 | OK | 0 | 6076 | 5035 | 8 | 8 | — | — | — | — | — | — |
| smoke-tlc | formal/toolchain-smoke.qnt | tlc | bounded | 成功 | 成功 | OK | 0 | 699 | — | — | — | 5 | 4 | 4 | 0 | — | — |
| poc-typecheck | formal/poc_minimal.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 1144 | — | — | — | — | — | — | — | — | — |
| poc-test | formal/poc_minimal.qnt | test | runテスト | 成功 | 成功 | OK | 0 | 1305 | — | — | — | — | — | — | — | 8成功/0失敗 | — |
| poc-run-mbt | formal/poc_minimal.qnt | run | ITF生成（--mbt） | 成功 | 成功 | OK | 0 | 1219 | 42 | 5 | 5 | — | — | — | — | — | ITF 6状態、全状態にmbt情報あり |
| poc-apalache-stacking | formal/poc_minimal.qnt | apalache | invNoStacking | 成功 | 成功 | OK | 0 | 4922 | 3989 | 5 | 5 | — | — | — | — | — | — |
| poc-tlc-stacking | formal/poc_minimal.qnt | tlc | invNoStacking | 成功 | 成功 | OK | 0 | 870 | — | — | — | 57 | 23 | 3 | 0 | — | — |
| poc-apalache-witness | formal/poc_minimal.qnt | apalache | witnessNoConflictYet | 違反 | 違反 | OK | 1 | 4557 | 3666 | 5 | 1 | — | — | — | — | — | 反例ITF 2状態、最終状態で競合あり |
| poc-tlc-witness | formal/poc_minimal.qnt | tlc | witnessNoConflictYet | 違反 | 違反 | OK | 12 | 821 | — | — | — | 8 | 8 | 2 | 6 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-types-typecheck | formal/f1_turn_types.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 1029 | — | — | — | — | — | — | — | — | — |
| v3-types-test | formal/f1_turn_types_tests.qnt | test | runテスト | 成功 | 成功 | OK | 0 | 1777 | — | — | — | — | — | — | — | 15成功/0失敗 | — |
| v3-move-typecheck | formal/f1_turn_movement.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 3008 | — | — | — | — | — | — | — | — | — |
| v3-move-test | formal/f1_turn_movement.qnt（f1_turn_movement） | test | runテスト | 成功 | 成功 | OK | 0 | 5197 | — | — | — | — | — | — | — | 33成功/0失敗 | — |
| v3-move-test-ten-turns | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | test | runテスト（D-12・縮約） | 成功 | 成功 | OK | 0 | 3617 | — | — | — | — | — | — | — | 9成功/0失敗 | — |
| v3-witness-typecheck | formal/witnesses/f1_turn_witnesses.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 3162 | — | — | — | — | — | — | — | — | — |
| v3-witness-test | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | test | runテスト（述語の正例・負例） | 成功 | 成功 | OK | 0 | 5305 | — | — | — | — | — | — | — | 23成功/0失敗 | — |
| v3-run-mbt | formal/f1_turn_movement.qnt（f1_turn_movement） | run | ITF生成（--mbt）と独立チェッカーでの遷移分類 | 成功 | 成功 | OK | 0 | 2812 | 184 | 24 | 24 | — | — | — | — | — | ITF 25状態、全状態にmbt情報あり、独立チェッカーで24遷移を分類、ITF 25状態、全状態にmbt情報あり、独立チェッカーで24遷移を分類、ITF 25状態、全状態にmbt情報あり、独立チェッカーで24遷移を分類 |
| v3-apalache-main | formal/f1_turn_movement.qnt（f1_turn_movement） | apalache | invP01_NoStacking、invP02_SlotAndMpBounds、invP03_OwnerOnlyUpdatedAtTurnEnd、invP05_EmptyCapitalPassDoesNotWin、invP06_NoRevisitWithinTurn、invP07_TrafficAndRoadConsistency、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen、invWinnerMatchesCapitals、invHpRange、invTrafficNonNegative、invUnitStandsOnOwnLand | 成功 | 成功 | OK | 0 | 16778 | 14511 | 2 | 2 | — | — | — | — | — | — |
| v3-apalache-neg-capture-p03 | formal/f1_turn_movement.qnt（f1_turn_movement） | apalache | invP03_OwnerOnlyUpdatedAtTurnEnd（stepCaptureOnMove） | 違反 | 違反 | OK | 1 | 7987 | 5821 | 2 | 1 | — | — | — | — | — | — |
| v3-apalache-neg-revisit-p06 | formal/f1_turn_movement.qnt（f1_turn_movement） | apalache | invP06_NoRevisitWithinTurn（stepRevisit） | 違反 | 違反 | OK | 1 | 8639 | 6458 | 2 | 2 | — | — | — | — | — | — |
| v3-tlc-main | formal/f1_turn_movement.qnt（f1_turn_movement） | tlc | invP01_NoStacking、invP02_SlotAndMpBounds、invP03_OwnerOnlyUpdatedAtTurnEnd、invP05_EmptyCapitalPassDoesNotWin、invP06_NoRevisitWithinTurn、invP07_TrafficAndRoadConsistency、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen、invWinnerMatchesCapitals、invHpRange、invTrafficNonNegative、invUnitStandsOnOwnLand、時相 propTurnTransitions | 成功 | 成功 | OK | 0 | 119540 | — | — | — | 2378185 | 1492893 | 22 | 0 | — | — |
| v3-tlc-ten-turns | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | tlc | invP01_NoStacking、invP02_SlotAndMpBounds、invP03_OwnerOnlyUpdatedAtTurnEnd、invP05_EmptyCapitalPassDoesNotWin、invP06_NoRevisitWithinTurn、invP07_TrafficAndRoadConsistency、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen、invWinnerMatchesCapitals、invHpRange、invTrafficNonNegative、invUnitStandsOnOwnLand、時相 propTurnTransitions（Option A+B） | 成功 | 成功 | OK | 0 | 125642 | — | — | — | 3741345 | 1571209 | 44 | 0 | — | — |
| v3-tlc-neg-capture-p03 | formal/f1_turn_movement.qnt（f1_turn_movement） | tlc | invP03_OwnerOnlyUpdatedAtTurnEnd（stepCaptureOnMove） | 違反 | 違反 | OK | 12 | 1067 | — | — | — | 2 | 2 | 2 | 0 | — | 反例あり |
| v3-tlc-neg-revisit-p06 | formal/f1_turn_movement.qnt（f1_turn_movement） | tlc | invP06_NoRevisitWithinTurn（stepRevisit） | 違反 | 違反 | OK | 12 | 1093 | — | — | — | 10 | 10 | 3 | 5 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-tlc-neg-thaw-p11 | formal/f1_turn_movement.qnt（f1_turn_movement） | tlc | invP11_FinishedIsFrozen（stepThawFinished） | 違反 | 違反 | OK | 12 | 2130 | — | — | — | 1990 | 1624 | 7 | 1127 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-tlc-neg-capture-ten | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | tlc | 時相 propTurnTransitions（stepCaptureOnMove） | 違反 | 違反 | OK | 13 | 1205 | — | — | — | 2 | 2 | 2 | 0 | — | 反例あり |
| v3-tlc-neg-revisit-ten | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | tlc | 時相 propTurnTransitions（stepRevisit） | 違反 | 違反 | OK | 13 | 1228 | — | — | — | 7 | 7 | 4 | 1 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-tlc-neg-thaw-ten | formal/f1_turn_movement.qnt（f1_turn_ten_turns） | tlc | 時相 propTurnTransitions（stepThawFinished） | 違反 | 違反 | OK | 13 | 1817 | — | — | — | 808 | 630 | 12 | 252 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| v3-witness-W-01 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | tlc | not_W01_step1StopCapture | 違反 | 違反 | OK | 12 | 1489 | — | — | — | 19 | 16 | 3 | 11 | — | 反例発見時点で打ち切り（状態数は途中の値）、反例3状態、T1 Playing/NoWinner、移動 A0 3→6 / 手番終了(A) |
| v3-witness-W-02 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | tlc | not_W02_twoStepPassNonCapture | 違反 | 違反 | OK | 12 | 1923 | — | — | — | 812 | 673 | 6 | 461 | — | 反例発見時点で打ち切り（状態数は途中の値）、反例6状態、T2 Playing/NoWinner、移動 A1 2→1 / 手番終了(A) / 移動 B1 5→6 / 移動 B1 6→2 / 手番終了(B) |
| v3-witness-W-03 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | tlc | not_W03_twoUnitsSameTurn | 違反 | 違反 | OK | 12 | 1282 | — | — | — | 8 | 8 | 3 | 3 | — | 反例発見時点で打ち切り（状態数は途中の値）、反例3状態、T1 Playing/NoWinner、移動 A0 3→6 / 移動 A1 2→1 |
| v3-witness-W-04 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | tlc | not_W04_step1ThenAttackFailStaysOnMid | 違反 | 違反 | OK | 12 | 1418 | — | — | — | 12 | 12 | 3 | 7 | — | 反例発見時点で打ち切り（状態数は途中の値）、反例3状態、T1 Playing/NoWinner、移動 A0 3→6 / 攻撃 A0@6→5（不発） |
| v3-witness-W-05 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | tlc | not_W05_attackKillAdvance | 違反 | 違反 | OK | 12 | 1655 | — | — | — | 185 | 157 | 5 | 107 | — | 反例発見時点で打ち切り（状態数は途中の値）、反例5状態、T1 Playing/NoWinner、移動 A0 3→6 / 攻撃 A0@6→5（不発） / 攻撃 A1@2→5（撃破・進入） / 手番終了(A) |
| v3-witness-W-06 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | tlc | not_W06_emptyCapitalPassNonWin | 違反 | 違反 | OK | 12 | 4721 | — | — | — | 60629 | 46514 | 10 | 28770 | — | 反例発見時点で打ち切り（状態数は途中の値）、反例10状態、T2 Playing/NoWinner、移動 A1 2→1 / 手番終了(A) / 移動 B1 5→2 / 移動 B0 4→5 / 移動 B0 5→6 / 手番終了(B) / 移動 A1 1→4 / 移動 A1 4→5 / 手番終了(A) |
| v3-witness-W-07 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | tlc | not_W07_capitalFallFrozen | 違反 | 違反 | OK | 12 | 1908 | — | — | — | 4157 | 3305 | 8 | 2248 | — | 反例発見時点で打ち切り（状態数は途中の値）、反例8状態、T1 Finished/WinnerB、移動 A0 3→6 / 移動 A1 2→1 / 手番終了(A) / 移動 B1 5→2 / 移動 B1 2→3 / 手番終了(B) / 決着後(B) |
| v3-witness-W-08 | formal/witnesses/f1_turn_witnesses.qnt（f1_turn_witnesses） | tlc | not_W08_roadBuilt | 違反 | 違反 | OK | 12 | 1201 | — | — | — | 117 | 102 | 5 | 68 | — | 反例発見時点で打ち切り（状態数は途中の値）、反例5状態、T1 Playing/NoWinner、移動 A0 3→6 / 移動 A1 2→3 / 移動 A0 6→2 / 移動 A1 3→6 |

## 性質ごとの到達・検証マトリクス（P-01〜P-12）

| 性質ID | 対象ルール | 形式定義 | Apalache 2手 | TLC 2T主設定 | TLC 10T縮約 | 形式探索外（テストのみの範囲） |
|---|---|---|---|---|---|---|
| P-01 | 重なり禁止（1マス最大1体） | invP01_NoStacking | 前提到達 | 前提到達 | 前提到達 | 3T以降の全4体、3×3・4×5盤面（TS単体・fast-check） |
| P-02 | 行動枠上限・MP=2・手番外最小化 | invP02_SlotAndMpBounds | 前提到達 | 前提到達 | 前提到達 | 3T以降の全4体、枠数・MP変更設定（TS単体・fast-check・設定伝播） |
| P-03 | 手番中非領有・終了時滞在陸マスのみ領有（V3-05） | invP03_OwnerOnlyUpdatedAtTurnEnd / propTurnTransitions | 前提到達（負例1手で検出） | 前提到達（負例1手で検出） | 前提到達（時相＋負例で検出、写し不変条件は空虚） | 3T以降の全4体、別盤面、seaPassable=true 時の海非領有（TS単体・fast-check） |
| P-04 | M3送り：道路の所有勢力非依存・補給接続寄与 | 未定義（M3） | 未検査 | 未検査 | 未検査 | M3（F2）対象。道路化フラグ整合のみ P-07・W-08 で検証 |
| P-05 | 空の敵首都通過非陥落（#5・V3-05 ※補給遮断はM3） | invP05_EmptyCapitalPassDoesNotWin / propTurnTransitions | 空虚PASS（通過抜け終了は最短9手のため未到達） | 前提到達（W-06 で9手到達確認） | 空虚PASS（写し分岐無効。手番中非領有は時相で間接保証） | 3T以降の全4体、別盤面（TS単体・fast-check・MBT破壊 M08） |
| P-06 | 同手番内の往復・再訪禁止（V3-Q3・#6 ※先着重複はM3） | invP06_NoRevisitWithinTurn / propTurnTransitions | 前提到達（負例2手で検出） | 前提到達（負例2手で検出） | 前提到達（時相＋負例で検出） | 3T以降の全4体、別盤面、禁止コマンド拒否 RevisitInSameTurn（TS単体・fast-check） |
| P-07 | 実進入・撃破進入のみ通行+1・道路化整合（#7・V3-Q2 ※二重計上はM3） | invP07_TrafficAndRoadConsistency / propTurnTransitions | 一部前提到達／空虚PASS（移動+1・不発+0は到達、撃破進入・道路化は最短4手で未到達） | 前提到達（W-04・W-05・W-08 で全事象到達） | 前提到達（通行上限2で時相検証、実数3以上は未検査） | 3T以降の通行実数3以上、道路閾値変更設定、別盤面（TS単体・fast-check・設定伝播） |
| P-08 | 前提解消：同時プロット処理順非依存 | 対象外（v0.3逐次制で消滅） | 未検査（対象外） | 未検査（対象外） | 未検査（対象外） | 対称盤面（2×4・4×5）の勢力交換可換性（TS property テスト） |
| P-09 | 前提解消：同着相打ちの領有不変 | 対象外（v0.3逐次制で消滅） | 未検査（対象外） | 未検査（対象外） | 未検査（対象外） | 近接の反撃死（攻撃側HP2→HP4敵）の盤面不変・枠非返還（Quint run テスト・TS単体・fast-check） |
| P-10 | 海進入不可・中立・通行0・道路なし（V3-01・#12） | invP10_SeaImpassableAndUnowned | 前提到達 | 前提到達 | 前提到達 | seaPassable=true 時の海進入＋非領有維持、山進入不可（TS単体・fast-check・設定伝播） |
| P-11 | 決着後の全観測項目凍結・操作ロック（V3-07・D-12） | invP11_FinishedIsFrozen / propTurnTransitions | 空虚PASS（決着到達は最短4〜6手のため未到達） | 前提到達（W-07・負例 stepThawFinished で検出） | 前提到達（時相＋負例 stepThawFinished で検出） | 3盤面・20手番終了後の全299操作拒否と参照同一性（TS単体・MBT） |
| P-12 | 10T終了時の規定決着（D-12 暫定 TimeUp、正式VPはM3） | invWinnerMatchesCapitals | 空虚PASS（MAX_TURNS=2 かつ2手でT1止まり） | 一部到達（2T上限の TimeUp のみ、10Tは未検査） | 前提到達（A0/B0 縮約10Tで TimeUp 全探索、公平性つき活性は未検査） | 3盤面・全4部隊での10T時間切れ＋領土数表示（TS単体・fast-check）。正式VP決着はM3 |

## 実行コマンド

- smoke-typecheck: `./scripts/quint typecheck formal/toolchain-smoke.qnt`
- smoke-apalache: `./scripts/quint verify formal/toolchain-smoke.qnt --backend=apalache --max-steps=8 --invariant=bounded`
- smoke-tlc: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 1 -config smoke-tlc.cfg smoke-tlc.tla`
- poc-typecheck: `./scripts/quint typecheck formal/poc_minimal.qnt`
- poc-test: `./scripts/quint test formal/poc_minimal.qnt`
- poc-run-mbt: `./scripts/quint run formal/poc_minimal.qnt --mbt --seed=1 --max-samples=10 --max-steps=5 --out-itf=artifacts/poc.itf.json`
- poc-apalache-stacking: `./scripts/quint verify formal/poc_minimal.qnt --backend=apalache --max-steps=5 --invariant=invNoStacking`
- poc-tlc-stacking: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 1 -config poc-tlc-stacking.cfg poc-tlc-stacking.tla`
- poc-apalache-witness: `./scripts/quint verify formal/poc_minimal.qnt --backend=apalache --max-steps=5 --invariant=witnessNoConflictYet --out-itf=artifacts/poc-witness.itf.json`
- poc-tlc-witness: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 1 -config poc-tlc-witness.cfg poc-tlc-witness.tla`
- v3-types-typecheck: `./scripts/quint typecheck formal/f1_turn_types.qnt`
- v3-types-test: `./scripts/quint test formal/f1_turn_types_tests.qnt`
- v3-move-typecheck: `./scripts/quint typecheck formal/f1_turn_movement.qnt`
- v3-move-test: `./scripts/quint test formal/f1_turn_movement.qnt --main=f1_turn_movement`
- v3-move-test-ten-turns: `./scripts/quint test formal/f1_turn_movement.qnt --main=f1_turn_ten_turns`
- v3-witness-typecheck: `./scripts/quint typecheck formal/witnesses/f1_turn_witnesses.qnt`
- v3-witness-test: `./scripts/quint test formal/witnesses/f1_turn_witnesses.qnt`
- v3-run-mbt: `./scripts/quint run formal/f1_turn_movement.qnt --main=f1_turn_movement --mbt --seed=1 --max-samples=20 --max-steps=24 --n-traces=3 --out-itf=artifacts/v3-run_{seq}.itf.json`
- v3-apalache-main: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_movement --backend=apalache --max-steps=2 --invariants invP01_NoStacking invP02_SlotAndMpBounds invP03_OwnerOnlyUpdatedAtTurnEnd invP05_EmptyCapitalPassDoesNotWin invP06_NoRevisitWithinTurn invP07_TrafficAndRoadConsistency invP10_SeaImpassableAndUnowned invP11_FinishedIsFrozen invWinnerMatchesCapitals invHpRange invTrafficNonNegative invUnitStandsOnOwnLand`
- v3-apalache-neg-capture-p03: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_movement --backend=apalache --max-steps=2 --step=stepCaptureOnMove --invariant=invP03_OwnerOnlyUpdatedAtTurnEnd`
- v3-apalache-neg-revisit-p06: `./scripts/quint verify formal/f1_turn_movement.qnt --main=f1_turn_movement --backend=apalache --max-steps=2 --step=stepRevisit --invariant=invP06_NoRevisitWithinTurn`
- v3-tlc-main: `java -Xmx4G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 5 -config v3-tlc-main.cfg v3-tlc-main.tla`
- v3-tlc-ten-turns: `java -Xmx4G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 5 -config v3-tlc-ten-turns.cfg v3-tlc-ten-turns.tla`
- v3-tlc-neg-capture-p03: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-tlc-neg-capture-p03.cfg v3-tlc-neg-capture-p03.tla`
- v3-tlc-neg-revisit-p06: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-tlc-neg-revisit-p06.cfg v3-tlc-neg-revisit-p06.tla`
- v3-tlc-neg-thaw-p11: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-tlc-neg-thaw-p11.cfg v3-tlc-neg-thaw-p11.tla`
- v3-tlc-neg-capture-ten: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-tlc-neg-capture-ten.cfg v3-tlc-neg-capture-ten.tla`
- v3-tlc-neg-revisit-ten: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-tlc-neg-revisit-ten.cfg v3-tlc-neg-revisit-ten.tla`
- v3-tlc-neg-thaw-ten: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-tlc-neg-thaw-ten.cfg v3-tlc-neg-thaw-ten.tla`
- v3-witness-W-01: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-witness-W-01.cfg -dumpTrace json artifacts/v3-witnesses/W-01.itf.json v3-witness-W-01.tla`
- v3-witness-W-02: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-witness-W-02.cfg -dumpTrace json artifacts/v3-witnesses/W-02.itf.json v3-witness-W-02.tla`
- v3-witness-W-03: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-witness-W-03.cfg -dumpTrace json artifacts/v3-witnesses/W-03.itf.json v3-witness-W-03.tla`
- v3-witness-W-04: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-witness-W-04.cfg -dumpTrace json artifacts/v3-witnesses/W-04.itf.json v3-witness-W-04.tla`
- v3-witness-W-05: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-witness-W-05.cfg -dumpTrace json artifacts/v3-witnesses/W-05.itf.json v3-witness-W-05.tla`
- v3-witness-W-06: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-witness-W-06.cfg -dumpTrace json artifacts/v3-witnesses/W-06.itf.json v3-witness-W-06.tla`
- v3-witness-W-07: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-witness-W-07.cfg -dumpTrace json artifacts/v3-witnesses/W-07.itf.json v3-witness-W-07.tla`
- v3-witness-W-08: `java -Xmx1G -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers 2 -config v3-witness-W-08.cfg -dumpTrace json artifacts/v3-witnesses/W-08.itf.json v3-witness-W-08.tla`

## 制約・未検証範囲

- スイート総経過時間（壁時計）: 182.2 秒（並列実行・tlc2.TLC 直接起動）。
- 1 Quintステップ = 1操作（StepMove / MeleeAttack / EndPlayerTurn / 決着後の stayFinished）。1プレイヤー手番は1〜5ステップ（行動枠2×移動力2＋手番終了）、1ゲームターンはA手番＋B手番。
- Apalache の主設定の有界検査は --max-steps=2（State 0〜2 の SMT クロスチェック）。2ターン全域（最大20ステップ＋決着後1）は直後の TLC 全探索（v3-tlc-main）で網羅するため、重複する深さ5の有界探索を省いている。あわせて Apalache 負例2本（stepCaptureOnMove・stepRevisit）を --max-steps=2 で実行し、1〜2手目の検査が空虚でないことを確認する。stepThawFinished（決着到達に最短6〜7手）は TLC 負例で担保する。
- f1_turn_ten_turns は ADR-V3-M1-01（Option A+B）の縮約: 操作できる部隊を絞り、TRACK_SNAPSHOT=false（lastAction に遷移前の写しと操作の詳細を残さない）、TRAFFIC_CAP=ROAD_THRESHOLD（通行回数を2で頭打ち）。写しを使う不変条件の部分（P-03 の領有差分、P-05 の通過判定、P-06 の訪問差分、P-07 の増分）はこの設定では検査せず、要約を使わない時相 propTurnTransitions で領有・通行（頭打ち込み）・往復禁止・決着後凍結を調べる。
- TRAFFIC_CAP=2 の頭打ちは、道路化判定（traffic >= 2）・移動・戦闘・領有・時間切れに影響しない。通行回数の実数（3以上）の網羅は主設定（頭打ちなし・2ターン）だけで行う。
- propTurnTransitions は TLC だけで検査する（Apalache の時相検査は実験的で、対話の確認を求めるため使わない）。TLC 負例6本は、壊れた step（移動時の領有・再訪ガードだけを外した往復・決着後に1部隊の MP だけが戻る）を不変条件または時相性質が拒否することを確かめる。決着後の MP 解凍は、P-02 も Finished で mp == 0 を求めるため P-02 と P-11 の両方を破る（run テスト thawAfterFinishIsRejectedTest で残る10個の成立を確認）。P-11 だけの分離は、決着後に手番開始位置だけを変える run テスト corruptStationedAfterFinishIsRejectedTest で、12個のうち P-11 だけが破れることを確かめる。
- TLC 検査（11本）と Witness 反例（8本）は、quint compile --target=tlaplus で生成した TLA+ を同梱の tlc2.TLC（-Xmx4G / -XX:+UseParallelGC、重い2本は各5ワーカー並列）で直接実行している。quint が生成する設定と同様に -deadlock を渡すため、デッドロックは検査していない。違反を見つけた検査は反例発見時点で止まる。
- Witness 8本は TLC の `-dumpTrace json` を scripts/tlc-trace-to-itf.mjs で厳格 ITF へ変換して出力し、scripts/f1-turn-witness.mjs が lastAction・frozen・postFinishSteps を使わずに連続状態差から確かめ、さらに tests/mbt/f1-conformance.test.ts が TS コアで全ステップ再生する。Apalache 自身の反例 ITF 出力経路は poc-apalache-witness で引き続き確認している。
- Witness チェッカー（scripts/f1-turn-witness.mjs）は正規化の前に ITF の表現を厳格に検査し（整数は #bigint の10進文字列、集合の重複要素・map の重複キー・部隊キーは文字列、タイルキーは整数以外・未知の列挙と Option のタグを拒否）、各状態の部隊8項目・タイル3項目とキー集合を欠けなく読み、連続する状態は規則どおりに作れる次の状態（移動・攻撃・手番終了・決着後の無変化）との完全一致で1操作に分類する（行動枠・MP・訪問履歴・手番の交替・ターン進行・撃破後の位置を含む）。完全な Witness では状態0が F1 の init と一致することも求める。盤面は BOARD_2X4_HEX、ターン上限は2に固定。
- Apalacheは既定の符号化だけを使う。
- F1（v0.3）に含まないもの: 収入、生産、補給、道路の効果、施設、徴兵、研究、地形バフ（V3-08 は stationedAtTurnStart の記録だけ）、VP、AI、霧、長距離攻撃、海の解禁。
- 盤面は 2×4 odd-r ヘクスのみ。3ターン目以降の全部隊の展開と、ほかの盤面は未検証（V3-T02 以降の TS エンジンと fast-check で補う）。
- TLCの深さは、ワーカーが複数のとき厳密でないことがある（状態数は変わらない）。
- TypeScriptの型検査・Vitest はこのスイートに含めない（npm run typecheck と npm test で確認する）。
