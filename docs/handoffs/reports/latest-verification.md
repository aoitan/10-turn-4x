# 形式検証レポート（自動生成）

`node scripts/run-quint-suite.mjs` の出力です。手で編集しません。

- 開始日時: 2026-11-25T10:12:58.790Z
- 総合結果: **PASS**（42/42）

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | 21.0.13.1 |
| Apalache | 0.62.4 (build 7954daf) |
| TLC（Apalache同梱） | 表示値 2026.11.25.111326（実行ごとに変わる時刻形式のため、ビルド版の特定には使えない） |

## モデルの設定

- formal/toolchain-smoke.qnt（SHA-256: 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b）
- formal/poc_minimal.qnt（SHA-256: 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49）
  - 盤面のノード（NODES）: Set(0, 1, 2)
  - 部隊（UNIT_IDS）: Set("P1", "P2")
  - 初期HPの候補（INITIAL_HPS）: Set(2, 4)
  - 攻撃力（ATK）: 2
- formal/core_types.qnt（SHA-256: 0c09c4b349535b9f7989a9f5e1acef8b161096d657c4622ed4a30f8def85c7c2）
- formal/f1_slot_movement.qnt（SHA-256: 20f47eb26b71cc5c2bface7cc23361eb23376864361ca4ccf126dc7cfb80d1ed）
  - 部隊（UNIT_IDS）: Set("A0", "A1", "B0", "B1")
  - 初期HP（INITIAL_HP）: 4
  - 攻撃力（ATK）: 2
  - 1ターンの行動枠数（SLOTS_PER_TURN）: 2
  - 道路化の通行回数（ROAD_THRESHOLD）: 2
  - インスタンス f1_slot_movement: BOARD=LINE7、MAX_TURNS=3、PLOTTABLE=UNIT_IDS
  - インスタンス f1_board_2x4: BOARD=BOARD_2X4、MAX_TURNS=2、PLOTTABLE=UNIT_IDS
  - インスタンス f1_ten_turns: BOARD=LINE7、MAX_TURNS=10、PLOTTABLE=Set("A0", "B0")
  - F1のTLC設定（formal/tlc-f1.json）: { "maxHeap": "-Xmx1G", "workers": "8" }
  - Apalacheのヒープ（JVM_ARGS）: -Xmx8G
- formal/f1_symmetry.qnt（SHA-256: 9ab850cf3f616868d550833be86ca068f4305895877fdd08a3826f0d87b6f474）
- formal/witnesses/f1_witnesses.qnt（SHA-256: 3f058929fcdfdf346b42b3cb4a7f75893b3251cab29e3d3e2f7759a0409c45f8）
  - インスタンス f1_witnesses: BOARD=LINE7、MAX_TURNS=3、PLOTTABLE=UNIT_IDS
  - インスタンス f1_witnesses_2x4: BOARD=BOARD_2X4、MAX_TURNS=2、PLOTTABLE=UNIT_IDS

## 検査結果

「違反」が期待の行は、反例が見つかることが正しい結果です。所要時間の全体はJVM起動などを含む実測、ツールはQuintの表示値です。

| ID | モデル | 種類 | 対象 | 期待 | 結果 | 判定 | 終了コード | 全体(ms) | ツール(ms) | 指定max-steps | 検査した最大ステップ | TLC generated | TLC distinct | TLC深さ | TLC残り | テスト | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| smoke-typecheck | formal/toolchain-smoke.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 378 | — | — | — | — | — | — | — | — | — |
| smoke-apalache | formal/toolchain-smoke.qnt | apalache | bounded | 成功 | 成功 | OK | 0 | 6420 | 5512 | 8 | 8 | — | — | — | — | — | — |
| smoke-tlc | formal/toolchain-smoke.qnt | tlc | bounded | 成功 | 成功 | OK | 0 | 5417 | 518 | — | — | 5 | 4 | 4 | 0 | — | — |
| poc-typecheck | formal/poc_minimal.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 954 | — | — | — | — | — | — | — | — | — |
| poc-test | formal/poc_minimal.qnt | test | runテスト | 成功 | 成功 | OK | 0 | 967 | — | — | — | — | — | — | — | 8成功/0失敗 | — |
| poc-run-mbt | formal/poc_minimal.qnt | run | ITF生成（--mbt） | 成功 | 成功 | OK | 0 | 852 | 31 | 5 | 5 | — | — | — | — | — | ITF 6状態、全状態にmbt情報あり |
| poc-apalache-stacking | formal/poc_minimal.qnt | apalache | invNoStacking | 成功 | 成功 | OK | 0 | 8638 | 7170 | 5 | 5 | — | — | — | — | — | — |
| poc-tlc-stacking | formal/poc_minimal.qnt | tlc | invNoStacking | 成功 | 成功 | OK | 0 | 6227 | 580 | — | — | 57 | 23 | 3 | 0 | — | — |
| poc-apalache-witness | formal/poc_minimal.qnt | apalache | witnessNoConflictYet | 違反 | 違反 | OK | 1 | 7988 | 6377 | 5 | 1 | — | — | — | — | — | 反例ITF 2状態、最終状態で競合あり |
| poc-tlc-witness | formal/poc_minimal.qnt | tlc | witnessNoConflictYet | 違反 | 違反 | OK | 1 | 6282 | 578 | — | — | 8 | 8 | 2 | 6 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| poc-tlc-settled | formal/poc_minimal.qnt | tlc | eventuallySettled | 成功 | 成功 | OK | 0 | 6391 | 616 | — | — | 57 | 23 | 3 | 0 | — | — |
| poc-tlc-settled-broken | formal/poc_minimal.qnt | tlc | eventuallySettledBroken（stepBroken） | 違反 | 違反 | OK | 1 | 6354 | 643 | — | — | 84 | 32 | 3 | 0 | — | 反例あり |
| poc-tlc-settled-unfair | formal/poc_minimal.qnt | tlc | eventuallySettledWithoutFairness | 違反 | 違反 | OK | 1 | 6498 | 635 | — | — | 57 | 23 | 3 | 0 | — | 反例あり |
| core-typecheck | formal/core_types.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 681 | — | — | — | — | — | — | — | — | — |
| core-test | formal/core_types_tests.qnt | test | runテスト | 成功 | 成功 | OK | 0 | 924 | — | — | — | — | — | — | — | 9成功/0失敗 | — |
| f1-typecheck | formal/f1_slot_movement.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 5010 | — | — | — | — | — | — | — | — | — |
| f1-witness-typecheck | formal/witnesses/f1_witnesses.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 5409 | — | — | — | — | — | — | — | — | — |
| f1-test-line7 | formal/f1_slot_movement.qnt（f1_slot_movement） | test | runテスト | 成功 | 成功 | OK | 0 | 14045 | — | — | — | — | — | — | — | 61成功/0失敗 | — |
| f1-test-2x4 | formal/f1_slot_movement.qnt（f1_board_2x4） | test | runテスト | 成功 | 成功 | OK | 0 | 6956 | — | — | — | — | — | — | — | 10成功/0失敗 | — |
| f1-test-ten-turns | formal/f1_slot_movement.qnt（f1_ten_turns） | test | runテスト（D-12） | 成功 | 成功 | OK | 0 | 6170 | — | — | — | — | — | — | — | 6成功/0失敗 | — |
| f1-run-mbt | formal/f1_slot_movement.qnt（f1_slot_movement） | run | ITF生成（--mbt） | 成功 | 成功 | OK | 0 | 5753 | 219 | 12 | 12 | — | — | — | — | — | ITF 13状態、全状態にmbt情報あり、ITF 13状態、全状態にmbt情報あり、ITF 13状態、全状態にmbt情報あり |
| f1-symmetry-typecheck | formal/f1_symmetry.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 5681 | — | — | — | — | — | — | — | — | — |
| f1-apalache-line7 | formal/f1_slot_movement.qnt（f1_slot_movement） | apalache | invP01_NoStacking、invP02_OneCommandPerUnitPerTurn、invP03_PassThroughDoesNotCapture、invP09_MutualKillNoOwnerOrTrafficChange、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen | 成功 | 成功 | OK | 0 | 1348589 | 1339512 | 8 | 8 | — | — | — | — | — | — |
| f1-apalache-2x4 | formal/f1_slot_movement.qnt（f1_board_2x4） | apalache | invP01_NoStacking、invP02_OneCommandPerUnitPerTurn、invP03_PassThroughDoesNotCapture、invP09_MutualKillNoOwnerOrTrafficChange、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen | 成功 | 成功 | OK | 0 | 1071437 | 1067302 | 8 | 8 | — | — | — | — | — | — |
| f1-apalache-line7-p08 | formal/f1_slot_movement.qnt（f1_slot_movement） | apalache | invP08_PlayerSymmetry | 成功 | 成功 | OK | 0 | 151645 | 147870 | 4 | 4 | — | — | — | — | — | — |
| f1-apalache-symmetry-line7 | formal/f1_symmetry.qnt（f1_symmetry） | apalache | invP08_AnyBoard | 成功 | 成功 | OK | 0 | 132669 | 128510 | 0 | 0 | — | — | — | — | — | — |
| f1-apalache-symmetry-2x4 | formal/f1_symmetry.qnt（f1_symmetry_2x4） | apalache | invP08_AnyBoard | 成功 | 成功 | OK | 0 | 234723 | 230617 | 0 | 0 | — | — | — | — | — | — |
| f1-tlc-line7 | formal/f1_slot_movement.qnt（f1_slot_movement） | tlc | invP01_NoStacking、invP02_OneCommandPerUnitPerTurn、invP03_PassThroughDoesNotCapture、invP08_PlayerSymmetry、invP09_MutualKillNoOwnerOrTrafficChange、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen、invTrafficOnlyFromEntry、invFailedMoveReturnsToStart、invUnitStandsOnOwnLand、invWinnerMatchesCapitals、invHpRange、invP08_EventSymmetry、obsFollowerAlwaysKills、obsLineNeverFailsDependent | 成功 | 成功 | OK | 0 | 125887 | 119033 | — | — | 1417570 | 1047745 | 14 | 0 | — | — |
| f1-tlc-2x4 | formal/f1_slot_movement.qnt（f1_board_2x4） | tlc | invP01_NoStacking、invP02_OneCommandPerUnitPerTurn、invP03_PassThroughDoesNotCapture、invP08_PlayerSymmetry、invP09_MutualKillNoOwnerOrTrafficChange、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen、invTrafficOnlyFromEntry、invFailedMoveReturnsToStart、invUnitStandsOnOwnLand、invWinnerMatchesCapitals、invHpRange、invP08_EventSymmetry、obsFollowerAlwaysKills | 成功 | 成功 | OK | 0 | 441663 | 434218 | — | — | 3416637 | 2470788 | 10 | 0 | — | — |
| f1-tlc-ten-turns | formal/f1_slot_movement.qnt（f1_ten_turns） | tlc | invP01_NoStacking、invP02_OneCommandPerUnitPerTurn、invP03_PassThroughDoesNotCapture、invP08_PlayerSymmetry、invP09_MutualKillNoOwnerOrTrafficChange、invP10_SeaImpassableAndUnowned、invP11_FinishedIsFrozen、invTrafficOnlyFromEntry、invFailedMoveReturnsToStart、invUnitStandsOnOwnLand、invWinnerMatchesCapitals、invHpRange、invP08_EventSymmetry、obsFollowerAlwaysKills | 成功 | 成功 | OK | 0 | 79412 | 72368 | — | — | 753548 | 574119 | 42 | 0 | — | — |
| f1-witness-W-01a | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W01_sameDestEntry | 違反 | 違反 | OK | 1 | 21484 | 16432 | 12 | 3 | — | — | — | — | — | 反例4状態、T1枠2、命令 A1: 2→3 / B0: 5→4→3、結果 A1 2(HP2)→消滅 / B0 5(HP4)→3(HP2) |
| f1-witness-W-01b | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W01_pushback | 違反 | 違反 | OK | 1 | 18338 | 12907 | 12 | 2 | — | — | — | — | — | 反例3状態、T1枠1、命令 A1: 2→3 / B0: 5→4→3、結果 A1 2(HP4)→2(HP2) / B0 5(HP4)→5(HP2) |
| f1-witness-W-01c | formal/witnesses/f1_witnesses.qnt（f1_witnesses_2x4） | apalache | not_W01_dependentFailed | 違反 | 違反 | OK | 1 | 22850 | 17740 | 8 | 3 | — | — | — | — | — | 反例4状態、T1枠2、命令 A1: 2→1→5 / B1: 5→6、結果 A0 6(HP4)→6(HP2) / A1 2(HP4)→5(HP4) / B1 5(HP4)→消滅 |
| f1-witness-W-02 | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W02_twoUnitsInTurn | 違反 | 違反 | OK | 1 | 20267 | 14986 | 12 | 3 | — | — | — | — | — | 反例4状態、T1枠2、命令 A1: 2→3 / B0: 5→4、結果 A1 2(HP4)→2(HP2) / B0 5(HP4)→4(HP4) / B1 3(HP4)→3(HP2) |
| f1-witness-W-03 | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W03_passThroughNonCapture | 違反 | 違反 | OK | 1 | 20956 | 15707 | 12 | 3 | — | — | — | — | — | 反例4状態、T1枠2、命令 B1: 4→3→2、結果 A1 2(HP2)→消滅 / B1 4(HP4)→2(HP4) |
| f1-witness-W-08 | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W08_symmetricConflict | 違反 | 違反 | OK | 1 | 21133 | 16008 | 12 | 2 | — | — | — | — | — | 反例3状態、T1枠1、命令 A1: 2→3 / B1: 4→3、結果 A1 2(HP4)→2(HP2) / B1 4(HP4)→4(HP2) |
| f1-witness-W-08s | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W08_symmetricSameDest | 違反 | 違反 | OK | 1 | 19607 | 14493 | 12 | 2 | — | — | — | — | — | 反例3状態、T1枠1、命令 A0: 1→2→3 / B0: 5→4→3、結果 A0 1(HP4)→1(HP2) / B0 5(HP4)→5(HP2) |
| f1-witness-W-08h | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W08_symmetricHeadOn | 違反 | 違反 | OK | 1 | 19560 | 14389 | 12 | 2 | — | — | — | — | — | 反例3状態、T1枠1、命令 A1: 2→3→4 / B1: 4→3→2、結果 A1 2(HP4)→2(HP2) / B1 4(HP4)→4(HP2) |
| f1-witness-W-09 | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W09_mutualKill | 違反 | 違反 | OK | 1 | 31725 | 26512 | 12 | 6 | — | — | — | — | — | 反例7状態、T2枠1、命令 A0: 1→2→3 / B1: 3→2、結果 A0 1(HP2)→消滅 / B1 3(HP2)→消滅 |
| f1-witness-W-11 | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W11_finishedFrozen | 違反 | 違反 | OK | 1 | 146120 | 140967 | 12 | 8 | — | — | — | — | — | 反例9状態、T2、Finished/WinnerB、決着後のステップ1 |
| f1-witness-W-D11 | formal/witnesses/f1_witnesses.qnt（f1_witnesses） | apalache | not_W_D11_thirdUnitBlocksWinner | 違反 | 違反 | OK | 1 | 33915 | 29279 | 12 | 6 | — | — | — | — | — | 反例7状態、T2枠1、命令 A1: 2→3→4 / B0: 5→4→3、結果 A1 2(HP2)→消滅 / B0 5(HP4)→5(HP2) |
| f1-witness-W-D13 | formal/witnesses/f1_witnesses.qnt（f1_witnesses_2x4） | apalache | not_W_D13_secondCombatReducedHp | 違反 | 違反 | OK | 1 | 20617 | 15959 | 8 | 3 | — | — | — | — | — | 反例4状態、T1枠2、命令 A1: 2→1 / B1: 5→6→2、結果 A1 2(HP4)→消滅 / B0 1(HP4)→1(HP2) / B1 5(HP4)→2(HP4) |

## ゲームターン数とQuintステップ数の対応

必要ステップ数は T×(S+2)（初期状態を除く遷移数）。決着後の停止の確認には、さらに1ステップ要ります。「不足」の行は、設定のターン上限まで到達せず、完走できるターン数までしか調べていません。

| ID | バックエンド | ゲームターン数 | 行動枠数(S) | 必要Quintステップ数 T×(S+2) | 指定--max-steps | 完走できるターン数 | 判定 |
|---|---|---|---|---|---|---|---|
| f1-run-mbt | quint run | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-apalache-line7 | Apalache | 3 | 2 | 12 | 8 | 2 | 不足 |
| f1-apalache-2x4 | Apalache | 2 | 2 | 8 | 8 | 2 | 足りる |
| f1-apalache-line7-p08 | Apalache | 3 | 2 | 12 | 4 | 1 | 不足 |
| f1-tlc-line7 | TLC | 3 | 2 | 12 | 指定なし（網羅） | 3 | 足りる |
| f1-tlc-2x4 | TLC | 2 | 2 | 8 | 指定なし（網羅） | 2 | 足りる |
| f1-tlc-ten-turns | TLC | 10 | 2 | 40 | 指定なし（網羅） | 10 | 足りる |
| f1-witness-W-01a | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-01b | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-01c | Apalache | 2 | 2 | 8 | 8 | 2 | 足りる |
| f1-witness-W-02 | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-03 | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-08 | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-08s | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-08h | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-09 | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-11 | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-D11 | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |
| f1-witness-W-D13 | Apalache | 2 | 2 | 8 | 8 | 2 | 足りる |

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
- poc-tlc-settled: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant --temporal=eventuallySettled`
- poc-tlc-settled-broken: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant --step=stepBroken --temporal=eventuallySettledBroken`
- poc-tlc-settled-unfair: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant --temporal=eventuallySettledWithoutFairness`
- core-typecheck: `./scripts/quint typecheck formal/core_types.qnt`
- core-test: `./scripts/quint test formal/core_types_tests.qnt`
- f1-typecheck: `./scripts/quint typecheck formal/f1_slot_movement.qnt`
- f1-witness-typecheck: `./scripts/quint typecheck formal/witnesses/f1_witnesses.qnt`
- f1-test-line7: `./scripts/quint test formal/f1_slot_movement.qnt`
- f1-test-2x4: `./scripts/quint test formal/f1_slot_movement.qnt --main=f1_board_2x4`
- f1-test-ten-turns: `./scripts/quint test formal/f1_slot_movement.qnt --main=f1_ten_turns`
- f1-run-mbt: `./scripts/quint run formal/f1_slot_movement.qnt --mbt --seed=1 --max-samples=20 --max-steps=12 --n-traces=3 --out-itf=artifacts/f1-smoke_{seq}.itf.json`
- f1-symmetry-typecheck: `./scripts/quint typecheck formal/f1_symmetry.qnt`
- f1-apalache-line7: `./scripts/quint verify formal/f1_slot_movement.qnt --main=f1_slot_movement --backend=apalache --max-steps=8 --invariants invP01_NoStacking invP02_OneCommandPerUnitPerTurn invP03_PassThroughDoesNotCapture invP09_MutualKillNoOwnerOrTrafficChange invP10_SeaImpassableAndUnowned invP11_FinishedIsFrozen`
- f1-apalache-2x4: `./scripts/quint verify formal/f1_slot_movement.qnt --main=f1_board_2x4 --backend=apalache --max-steps=8 --invariants invP01_NoStacking invP02_OneCommandPerUnitPerTurn invP03_PassThroughDoesNotCapture invP09_MutualKillNoOwnerOrTrafficChange invP10_SeaImpassableAndUnowned invP11_FinishedIsFrozen`
- f1-apalache-line7-p08: `./scripts/quint verify formal/f1_slot_movement.qnt --main=f1_slot_movement --backend=apalache --max-steps=4 --invariants invP08_PlayerSymmetry`
- f1-apalache-symmetry-line7: `./scripts/quint verify formal/f1_symmetry.qnt --main=f1_symmetry --backend=apalache --max-steps=0 --invariant=invP08_AnyBoard`
- f1-apalache-symmetry-2x4: `./scripts/quint verify formal/f1_symmetry.qnt --main=f1_symmetry_2x4 --backend=apalache --max-steps=0 --invariant=invP08_AnyBoard`
- f1-tlc-line7: `./scripts/quint verify formal/f1_slot_movement.qnt --main=f1_slot_movement --backend=tlc --tlc-config=formal/tlc-f1.json --invariants invP01_NoStacking invP02_OneCommandPerUnitPerTurn invP03_PassThroughDoesNotCapture invP08_PlayerSymmetry invP09_MutualKillNoOwnerOrTrafficChange invP10_SeaImpassableAndUnowned invP11_FinishedIsFrozen invTrafficOnlyFromEntry invFailedMoveReturnsToStart invUnitStandsOnOwnLand invWinnerMatchesCapitals invHpRange invP08_EventSymmetry obsFollowerAlwaysKills obsLineNeverFailsDependent`
- f1-tlc-2x4: `./scripts/quint verify formal/f1_slot_movement.qnt --main=f1_board_2x4 --backend=tlc --tlc-config=formal/tlc-f1.json --invariants invP01_NoStacking invP02_OneCommandPerUnitPerTurn invP03_PassThroughDoesNotCapture invP08_PlayerSymmetry invP09_MutualKillNoOwnerOrTrafficChange invP10_SeaImpassableAndUnowned invP11_FinishedIsFrozen invTrafficOnlyFromEntry invFailedMoveReturnsToStart invUnitStandsOnOwnLand invWinnerMatchesCapitals invHpRange invP08_EventSymmetry obsFollowerAlwaysKills`
- f1-tlc-ten-turns: `./scripts/quint verify formal/f1_slot_movement.qnt --main=f1_ten_turns --backend=tlc --tlc-config=formal/tlc-f1.json --invariants invP01_NoStacking invP02_OneCommandPerUnitPerTurn invP03_PassThroughDoesNotCapture invP08_PlayerSymmetry invP09_MutualKillNoOwnerOrTrafficChange invP10_SeaImpassableAndUnowned invP11_FinishedIsFrozen invTrafficOnlyFromEntry invFailedMoveReturnsToStart invUnitStandsOnOwnLand invWinnerMatchesCapitals invHpRange invP08_EventSymmetry obsFollowerAlwaysKills`
- f1-witness-W-01a: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W01_sameDestEntry --out-itf=artifacts/witnesses/W-01a.itf.json`
- f1-witness-W-01b: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W01_pushback --out-itf=artifacts/witnesses/W-01b.itf.json`
- f1-witness-W-01c: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses_2x4 --backend=apalache --max-steps=8 --invariant=not_W01_dependentFailed --out-itf=artifacts/witnesses/W-01c.itf.json`
- f1-witness-W-02: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W02_twoUnitsInTurn --out-itf=artifacts/witnesses/W-02.itf.json`
- f1-witness-W-03: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W03_passThroughNonCapture --out-itf=artifacts/witnesses/W-03.itf.json`
- f1-witness-W-08: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W08_symmetricConflict --out-itf=artifacts/witnesses/W-08.itf.json`
- f1-witness-W-08s: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W08_symmetricSameDest --out-itf=artifacts/witnesses/W-08s.itf.json`
- f1-witness-W-08h: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W08_symmetricHeadOn --out-itf=artifacts/witnesses/W-08h.itf.json`
- f1-witness-W-09: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W09_mutualKill --out-itf=artifacts/witnesses/W-09.itf.json`
- f1-witness-W-11: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W11_finishedFrozen --out-itf=artifacts/witnesses/W-11.itf.json`
- f1-witness-W-D11: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --backend=apalache --max-steps=12 --invariant=not_W_D11_thirdUnitBlocksWinner --out-itf=artifacts/witnesses/W-D11.itf.json`
- f1-witness-W-D13: `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=f1_witnesses_2x4 --backend=apalache --max-steps=8 --invariant=not_W_D13_secondCombatReducedHp --out-itf=artifacts/witnesses/W-D13.itf.json`

## 制約・未検証範囲

- poc_minimal にはターンがないため、ステップ換算表の対象外（1ステップ=1行動枠の解決）。
- Apalacheは指定max-stepsまでの有界検査。換算表で「不足」の行は、完走できるターン数までしか調べていない。TLCは各インスタンスの到達可能状態をターン上限まで網羅するが、違反を見つけた検査は反例発見時点で止まる。
- TLCは --max-steps を使わず、反例ITFも出力しない。反例ITFはApalacheで生成する。quintはTLCに -deadlock を渡すため、デッドロックは検査していない。
- P-08: 経路つきのApalache検査は4ステップ（1ターン）まで。それより深い範囲は、任意の盤面・任意の命令から1枠だけ解決する f1_symmetry（Apalache、深さに依存しない。通行回数は0〜12）と、TLCの全探索で調べる。
- Apalacheは既定の符号化だけを使う。funArrays は P-11 で偽の反例（値を比べると一致している）を出したため、採用しない。
- F1の網羅範囲: 7マスの一列は3ターン、2×4は2ターンまで。4ターン目以降の長い展開と、3×3・7×7・ヘクスは未検証（M2のエンジンとfast-checkで補う）。
- f1_ten_turns は予約できる部隊を A0・B0 に絞った縮約で、10ターンの時間切れ（D-12）と決着後の停止を調べる。10ターン全域の戦闘の網羅ではない。
- F1に含まないもの: 先着収入、安定生産、補給接続、道路の効果、施設、徴兵、研究、技術伝播、VP、AI、霧、クリティカル、長距離攻撃、海の解禁、3枠目。
- 途中マスだけを共有する交差と、空の敵首都の通過（#5）は一列・2×4では作れないため、5マスの十字盤面の run テストだけで確認した。
- PlotTurn は不正な予約を生成しない。不正な予約の失効（#6、P-02の重複など）は run テストで確認した。
- TLCの深さは、ワーカーが複数のとき厳密でないことがある（状態数は変わらない）。
- poc_minimal の初期HP2は競合後の部隊に相当する検証用の設定で、正本の初期値ではない。eventuallySettled は step の弱公平性を前提とし、TLCだけで検査した。
- toolchain-smoke は導入確認用のカウンタで、ゲームのルールを表さない。
- TypeScriptの型検査・Vitest・fast-checkはこのスイートに含めない（npm run typecheck と npm test で確認する）。
