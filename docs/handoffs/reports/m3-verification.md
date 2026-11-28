# M3 形式検証レポート（自動生成）

`node scripts/run-m3-quint-suite.mjs` の出力です。手で編集しません。

- 開始: 2026-11-28T10:32:25.341Z
- 終了: 2026-11-28T10:57:20.610Z（検査の所要合計 24.3分（1459550ms）、直列）
- 総合結果: **PASS**（50/50）
- Apalache の JVM: -Xmx8G（TLA+ 変換と Apalache 有界検査のサーバー）、TLC: tlc2.TLC を直接起動（-Xmx4G・workers 8、formal/tlc-f1.json と同じ。Witness は F1 2・F2/F3 4・F0 1 workers）

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | openjdk version "21.0.13.1" 2026-11-17 LTS |
| Apalache | .tools/quint/apalache-dist-0.62.4/apalache/lib/apalache.jar |

## モデルの SHA-256（formal/ 以下の全 .qnt）

| ファイル | SHA-256 |
|---|---|
| formal/f0_mvp_integrated.qnt | e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1 |
| formal/f1_turn_movement.qnt | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 |
| formal/f1_turn_types.qnt | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c |
| formal/f1_turn_types_tests.qnt | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c |
| formal/f2_road_supply.qnt | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db |
| formal/f3_economy_turn.qnt | eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e |
| formal/poc_minimal.qnt | 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49 |
| formal/toolchain-smoke.qnt | 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b |
| formal/witnesses/f0_witnesses.qnt | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c |
| formal/witnesses/f2_witnesses.qnt | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a |
| formal/witnesses/f3_witnesses.qnt | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb |

## 検査結果

「違反」が期待の行は、反例が見つかることが正しい結果です（tlc2.TLC の終了コードは不変条件違反12、時相性質違反13）。
所要は JVM 起動・TLA+ 変換を含む実測です。TLC はすべて、TLA+ 変換に使った Apalache サーバーの終了（close）と Apalache JVM の不在を確かめてから起動しました（各生ログ artifacts/m3-suite/<ID>.log に記録）。

| ID | 系 | 種類 | 対象 | 期待 | 判定 | 終了コード | 所要 | TLC generated | TLC distinct | TLC深さ | TLC残り | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| f1-tlc-main | F1 | tlc | 12不変条件＋時相 propTurnTransitions | 成功 | OK | 0 | 1.3分（75068ms） | 2378185 | 1492893 | 22 | 0 | — |
| f1-tlc-ten-turns | F1 | tlc | 12不変条件＋時相 propTurnTransitions（Option A+B） | 成功 | OK | 0 | 1.7分（103223ms） | 3741345 | 1571209 | 44 | 0 | — |
| f1-tlc-neg-capture-p03 | F1 | tlc | invP03（stepCaptureOnMove） | 違反 | OK | 12 | 3.8秒（3794ms） | 2 | 2 | 2 | 0 | — |
| f1-tlc-neg-revisit-p06 | F1 | tlc | invP06（stepRevisit） | 違反 | OK | 12 | 3.5秒（3549ms） | 28 | 28 | 5 | 10 | — |
| f1-tlc-neg-thaw-p11 | F1 | tlc | invP11（stepThawFinished） | 違反 | OK | 12 | 4.0秒（3994ms） | 3900 | 3164 | 9 | 2196 | — |
| f1-apalache-main | F1 | apalache | 12不変条件（--max-steps=2） | 成功 | OK | 0 | 14.7秒（14661ms） | — | — | — | — | Apalache 深さ 2 |
| f1-witness-W-01 | F1 | witness | not_W01_step1StopCapture | 違反 | OK | 12 | 4.4秒（4395ms） | 19 | 16 | 3 | 11 | 反例3状態、T1 Playing/NoWinner、移動 A0 3→6 / 手番終了(A) |
| f1-witness-W-02 | F1 | witness | not_W02_twoStepPassNonCapture | 違反 | OK | 12 | 0.7秒（722ms） | 899 | 749 | 7 | 526 | 反例6状態、T2 Playing/NoWinner、移動 A1 2→1 / 手番終了(A) / 移動 B1 5→6 / 移動 B1 6→2 / 手番終了(B) |
| f1-witness-W-03 | F1 | witness | not_W03_twoUnitsSameTurn | 違反 | OK | 12 | 0.5秒（504ms） | 8 | 8 | 3 | 3 | 反例3状態、T1 Playing/NoWinner、移動 A0 3→6 / 移動 A1 2→1 |
| f1-witness-W-04 | F1 | witness | not_W04_step1ThenAttackFailStaysOnMid | 違反 | OK | 12 | 0.5秒（477ms） | 12 | 12 | 3 | 7 | 反例3状態、T1 Playing/NoWinner、移動 A0 3→6 / 攻撃 A0@6→5（不発） |
| f1-witness-W-05 | F1 | witness | not_W05_attackKillAdvance | 違反 | OK | 12 | 0.5秒（533ms） | 191 | 170 | 5 | 119 | 反例5状態、T1 Playing/NoWinner、移動 A0 3→6 / 攻撃 A0@6→5（不発） / 攻撃 A1@2→5（撃破・進入） / 手番終了(A) |
| f1-witness-W-06 | F1 | witness | not_W06_emptyCapitalPassNonWin | 違反 | OK | 12 | 3.8秒（3801ms） | 60455 | 46365 | 10 | 28667 | 反例10状態、T2 Playing/NoWinner、移動 A1 2→1 / 手番終了(A) / 移動 B1 5→2 / 移動 B0 4→5 / 移動 B0 5→6 / 手番終了(B) / 移動 A1 1→4 / 移動 A1 4→5 / 手番終了(A) |
| f1-witness-W-07 | F1 | witness | not_W07_capitalFallFrozen | 違反 | OK | 12 | 0.9秒（936ms） | 3855 | 3087 | 8 | 2117 | 反例8状態、T1 Finished/WinnerB、移動 A0 3→6 / 移動 A1 2→1 / 手番終了(A) / 移動 B1 5→2 / 移動 B1 2→3 / 手番終了(B) / 決着後(B) |
| f1-witness-W-08 | F1 | witness | not_W08_roadBuilt | 違反 | OK | 12 | 0.5秒（530ms） | 123 | 108 | 5 | 72 | 反例5状態、T1 Playing/NoWinner、移動 A0 3→6 / 移動 A1 2→3 / 移動 A0 6→2 / 移動 A1 3→6 |
| f2-tlc-land | F2 | tlc | invP04_RoadMatchesEntryHistory、invP05_SupplyMatchesClosure、invP10_SeaUnownedAndRoutes、invUnitsConsistent（P-05 は冪集合カット版） | 成功 | OK | 0 | 31.4秒（31416ms） | 504979 | 240322 | 27 | 0 | — |
| f2-tlc-sea | F2 | tlc | invP04_RoadMatchesEntryHistory、invP05_SupplyMatchesClosure、invP10_SeaUnownedAndRoutes、invUnitsConsistent（P-05 は冪集合カット版） | 成功 | OK | 0 | 7.7分（461813ms） | 7362281 | 3035673 | 30 | 0 | — |
| f2-tlc-neg-reset-road-p04 | F2 | tlc | invP04（stepResetRoadOnCapture） | 違反 | OK | 12 | 2.9秒（2929ms） | 23 | 21 | 5 | 3 | — |
| f2-tlc-neg-ignore-blockade-p05 | F2 | tlc | invP05（stepIgnoreEnemyBlockade） | 違反 | OK | 12 | 3.1秒（3073ms） | 57 | 55 | 6 | 23 | — |
| f2-tlc-neg-capture-sea-p10 | F2 | tlc | invP10（stepCaptureSeaTile） | 違反 | OK | 12 | 3.0秒（3036ms） | 59 | 50 | 6 | 25 | — |
| f2-witness-W2-01 | F2 | witness | not_W2_01_neutralRoadConnects | 違反 | OK | 12 | 4.1秒（4068ms） | 3816 | 3101 | 10 | 1742 | 反例9状態（BOARD_2X4_HEX）、T2 Playing/NoWinner、移動 A1 2→1 / 手番終了(A) / 移動 B1 5→6 / 移動 B1 6→2 / 手番終了(B) / 移動 A0 3→6 / 移動 A0 6→5 / 手番終了(A) |
| f2-witness-W2-02 | F2 | witness | not_W2_02_cutToEnclave | 違反 | OK | 12 | 0.6秒（570ms） | 50 | 48 | 6 | 23 | 反例5状態（BOARD_2X4_HEX）、T1 Playing/NoWinner、移動 A0 3→6 / 移動 A1 2→1 / 手番終了(A) / 移動 B1 5→2 |
| f2-witness-W2-03 | F2 | witness | not_W2_03_enclaveReconnected | 違反 | OK | 12 | 0.8秒（845ms） | 649 | 576 | 8 | 347 | 反例8状態（BOARD_2X4_HEX）、T2 Playing/NoWinner、移動 A0 3→6 / 移動 A1 2→1 / 手番終了(A) / 移動 B1 5→2 / 手番終了(B) / 移動 A0 6→5 / 手番終了(A) |
| f2-witness-W2-04 | F2 | witness | not_W2_04_seaRouteConnects | 違反 | OK | 12 | 4.0秒（3994ms） | 4081 | 3350 | 10 | 2202 | 反例9状態（BOARD_3X3_HEX）、T2 Playing/NoWinner、移動 A0 2→1 / 移動 A0 1→4 / 手番終了(A) / 移動 B1 3→1 / 手番終了(B) / 移動 A0 4→3 / 手番終了(A) / 移動 B1 1→4 |
| f3-tlc-main | F3 | tlc | 5不変条件＋時相2本 | 成功 | OK | 0 | 11.2秒（11245ms） | 41701 | 23413 | 25 | 0 | — |
| f3-tlc-ten-turns | F3 | tlc | 5不変条件＋時相2本 | 成功 | OK | 0 | 1.7分（99857ms） | 1071475 | 682861 | 47 | 0 | — |
| f3-tlc-neg-double-harvest-p06-p07 | F3 | tlc | P-06・P-07（stepDoubleHarvestInSameTurn） | 違反 | OK | 12 | 4.1秒（4088ms） | 25 | 22 | 5 | 5 | — |
| f3-tlc-neg-thaw-p11 | F3 | tlc | P-11（stepThawEconomicAfterFinish） | 違反 | OK | 12 | 4.1秒（4124ms） | 351 | 316 | 10 | 183 | — |
| f3-tlc-neg-stall-p12 | F3 | tlc | 時相 P-12（stepStallBeforeMaxTurns） | 違反 | OK | 13 | 1.1分（68239ms） | 797793 | 528632 | 32 | 40269 | — |
| f3-apalache-main | F3 | apalache | allInvariants（--max-steps=3） | 成功 | OK | 0 | 2.5分（149735ms） | — | — | — | — | Apalache 深さ 3 |
| f3-witness-W3-01 | F3 | witness | not_W3_01_sameTurnRecaptureNoHarvest | 違反 | OK | 12 | 4.8秒（4770ms） | 12042 | 8721 | 14 | 2705 | 反例13状態（ECO_TREE7）、T2 Finished/WinnerB/EconomicVictory、資金 A5・B12、移動 A1 1→2 / 攻撃 A1 2→3 / 手番終了(A) / 攻撃 B1 3→2（撃破） / 移動 B0 4→3 / 手番終了(B) / 移動 A0 0→1 / 手番終了(A) / 攻撃 B1 2→1 / 移動 B0 3→2 / 攻撃 B0 2→1（撃破） / 手番終了(B) |
| f3-witness-W3-02 | F3 | witness | not_W3_02_mixedSettlement | 違反 | OK | 12 | 0.4秒（433ms） | 399 | 350 | 8 | 194 | 反例7状態（ECO_TREE7）、T2 Playing/NoWinner/NoReason、資金 A7・B4、移動 A1 1→2 / 移動 A1 2→5 / 手番終了(A) / 手番終了(B) / 移動 A0 0→6 / 手番終了(A) |
| f3-witness-W3-03 | F3 | witness | not_W3_03_healConnectedNotEnclave | 違反 | OK | 12 | 0.9秒（925ms） | 6972 | 5275 | 12 | 1986 | 反例12状態（ECO_TREE7）、T2 Playing/NoWinner/NoReason、資金 A6・B5、移動 A1 1→2 / 移動 A1 2→5 / 手番終了(A) / 移動 B1 3→2 / 移動 B0 4→3 / 移動 B1 2→1 / 移動 B0 3→2 / 手番終了(B) / 攻撃 A0 0→1 / 攻撃 A1 5→2 / 手番終了(A) |
| f3-witness-W3-04 | F3 | witness | not_W3_04_economicVictory | 違反 | OK | 12 | 0.4秒（443ms） | 140 | 127 | 7 | 73 | 反例5状態（ECO_TREE7）、T2 Finished/WinnerA/EconomicVictory、資金 A10・B6、移動 A0 0→6 / 手番終了(A) / 手番終了(B) / 手番終了(A) |
| f3-witness-W3-05 | F3 | witness | not_W3_05_simultaneousEconomicDraw | 違反 | OK | 12 | 0.9秒（931ms） | 1757 | 1478 | 10 | 735 | 反例9状態（ECO_TREE7）、T3 Finished/Draw/EconomicVictory、資金 A12・B10、移動 A0 0→6 / 移動 A1 1→2 / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 移動 A1 2→1 / 手番終了(A) |
| f3-witness-W3-06 | F3 | witness | not_W3_06_turnLimitVpDecision | 違反 | OK | 12 | 10.3秒（10266ms） | 129956 | 101671 | 23 | 27833 | 反例22状態（ECO_LINE4）、T10 Finished/WinnerA/VpVictory、資金 A39・B20、移動 A0 0→1 / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) |
| f0-tlc-main | F0 | tlc | P-01〜P-12 の12不変条件＋時相 propF0Transitions | 成功 | OK | 0 | 4.4分（264976ms） | 3220738 | 2034997 | 22 | 0 | — |
| f0-tlc-ten-turns | F0 | tlc | allInvariants（写しなしで有効な部分）＋時相 propF0Transitions（生の前後状態で精算・収穫を照合）・propF0_P12_EventuallyFinished（weakFair） | 成功 | OK | 0 | 9.9秒（9917ms） | 20807 | 14579 | 36 | 0 | — |
| f0-tlc-neg-capture-on-move-p03 | F0 | tlc | invF0_P03（stepCaptureOnMove: 即時領有） | 違反 | OK | 12 | 6.1秒（6085ms） | 2 | 2 | 2 | 0 | — |
| f0-tlc-neg-double-harvest-p06-p07 | F0 | tlc | invF0_P06・invF0_P07（stepDoubleHarvest: 同ターン再収穫） | 違反 | OK | 12 | 6.1秒（6062ms） | 51 | 42 | 5 | 23 | — |
| f0-tlc-neg-thaw-p11 | F0 | tlc | invF0_P11（stepThawFinished: 決着後状態変更） | 違反 | OK | 12 | 6.2秒（6180ms） | 262 | 221 | 7 | 139 | — |
| f0-tlc-neg-ignore-blockade-p05 | F0 | tlc | invF0_P05（stepIgnoreBlockade: 敵遮断の無視） | 違反 | OK | 12 | 6.2秒（6209ms） | 154 | 136 | 6 | 84 | — |
| f0-tlc-neg-stall-p12 | F0 | tlc | 時相 P-12（stepStallAtLimit: 10T で終わらない） | 違反 | OK | 13 | 8.9秒（8884ms） | 18239 | 12011 | 36 | 0 | — |
| f0-witness-W0-01 | F0 | witness | not_W0_01_oneStepCaptureFirstArrivalConnected | 違反 | OK | 12 | 6.8秒（6801ms） | 12 | 11 | 3 | 8 | 反例3状態（f0_witnesses_main）、T1 Playing/NoWinner/NoReason、資金 A5・B0、A0 3→6 / 手番終了(A)（固定フィクスチャと同一） |
| f0-witness-W0-02 | F0 | witness | not_W0_02_neutralRoadConnects | 違反 | OK | 12 | 3.9秒（3858ms） | 25931 | 21626 | 9 | 14916 | 反例9状態（f0_witnesses_main）、T2 Playing/NoWinner/NoReason、資金 A10・B4、A1 2→1 / 手番終了(A) / B1 5→6 / B1 6→2 / 手番終了(B) / A0 3→6 / A0 6→5 / 手番終了(A)（固定フィクスチャと同一） |
| f0-witness-W0-03 | F0 | witness | not_W0_03_cutEnclaveThenReconnect | 違反 | OK | 12 | 9.7秒（9666ms） | 79254 | 64605 | 10 | 43479 | 反例10状態（f0_witnesses_main）、T3 Finished/WinnerA/EconomicVictory、資金 A16・B10、A1 2→1 / 手番終了(A) / B1 5→2 / 手番終了(B) / A0 3→6 / 手番終了(A) / 手番終了(B) / A0 6→5 / 手番終了(A)（固定フィクスチャと同一） |
| f0-witness-W0-04 | F0 | witness | not_W0_04_sameTurnRecaptureNoHarvest | 違反 | OK | 12 | 0.6秒（626ms） | 218 | 182 | 5 | 124 | 反例5状態（f0_witnesses_main）、T2 Playing/NoWinner/NoReason、資金 A5・B4、A1 2→1 / 手番終了(A) / B1 5→2 / 手番終了(B)（固定フィクスチャと同一） |
| f0-witness-W0-05 | F0 | witness | not_W0_05_killEnterThenHeal | 違反 | OK | 12 | 0.7秒（695ms） | 139 | 120 | 5 | 82 | 反例5状態（f0_witnesses_main）、T1 Finished/WinnerA/EconomicVictory、資金 A6・B0、A0 3→6 / 攻撃 A0→5 / 攻撃 A1→5（撃破） / 手番終了(A)（固定フィクスチャと同一） |
| f0-witness-W0-06 | F0 | witness | not_W0_06_economicVictory | 違反 | OK | 12 | 0.7秒（652ms） | 35 | 31 | 4 | 23 | 反例4状態（f0_witnesses_main）、T1 Finished/WinnerA/EconomicVictory、資金 A6・B0、A0 3→6 / A1 2→1 / 手番終了(A)（固定フィクスチャと同一） |
| f0-witness-W0-07 | F0 | witness | not_W0_07_capitalFallFrozen | 違反 | OK | 12 | 1.7秒（1722ms） | 6554 | 5597 | 8 | 3882 | 反例8状態（f0_witnesses_main）、T1 Finished/WinnerB/CapitalFall、資金 A5・B0、A1 2→1 / A0 3→2 / 手番終了(A) / B1 5→6 / B1 6→3 / 手番終了(B) / 決着後(B)（固定フィクスチャと同一） |
| f0-witness-W0-08 | F0 | witness | not_W0_08_turnLimitVpDecision | 違反 | OK | 12 | 44.2秒（44230ms） | 332452 | 236709 | 22 | 96286 | 反例22状態（f0_witnesses_ten）、T10 Finished/WinnerA/VpVictory、資金 A59・B40、A0 3→6 / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B)（固定フィクスチャと同一） |

## Witness ITF

| Witness | 状態数 | SHA-256 | ファイル |
|---|---|---|---|
| W-01 | 3 | e6bf32dcb16fda5708e5c399199b946d39f2cea86fb2b200fd8cf932315b159e | artifacts/v3-witnesses/W-01.itf.json |
| W-02 | 6 | 879938d58fc4448a5cdc8265ddea7a5dcb326e557642081f3a3bd9e7112e7834 | artifacts/v3-witnesses/W-02.itf.json |
| W-03 | 3 | a811f51376ee187190f171a04bc000f5d0c03d9ef5b861468a960d2fc652734c | artifacts/v3-witnesses/W-03.itf.json |
| W-04 | 3 | af879b4599f16be9647d7a1e09d82e92a15b656f667144532b453fcac333ffd4 | artifacts/v3-witnesses/W-04.itf.json |
| W-05 | 5 | 8b2514e906a90c87f8e71e4f8c7fa20e8b9317ba3d69aea5db32776dc689d5b3 | artifacts/v3-witnesses/W-05.itf.json |
| W-06 | 10 | 3a6c17b9d8717779a6a66d022f0665449ded4f22c44a8428648d42104525a7b1 | artifacts/v3-witnesses/W-06.itf.json |
| W-07 | 8 | 720c10e7dee32c7b290cdedce5add20bdee0f388b2ebe1e8463b5983819537c5 | artifacts/v3-witnesses/W-07.itf.json |
| W-08 | 5 | 610fab57eb23794a8948b5fa22bdd7713de1e4e0cd24800b8e30da1e532c8ba9 | artifacts/v3-witnesses/W-08.itf.json |
| W2-01 | 9 | 040e3a4cc55f0ce4b10c9b1eda24f01fdfc24c1a0cf778d91b0a155ecf865bd3 | artifacts/m3-witnesses/W2-01.itf.json |
| W2-02 | 5 | 24e5b58a8c04d5a2235c6b76157175cd1bd00961b12c672913a6d01dcf8683c0 | artifacts/m3-witnesses/W2-02.itf.json |
| W2-03 | 8 | 6e7d67b8fe81e7f3659b93aedc3b95a769428d97c1c291f32a3e192c5513e432 | artifacts/m3-witnesses/W2-03.itf.json |
| W2-04 | 9 | 410b7f7740e64637845dbedefd9affae1ec8f8cca737199d0894811aa2233af5 | artifacts/m3-witnesses/W2-04.itf.json |
| W3-01 | 13 | 41e8b08a444677725e2faf903434bec8d8994b959f57d58d41abef95484fe28b | artifacts/m3-witnesses/W3-01.itf.json |
| W3-02 | 7 | 3b69033be1e42ea22af543c08c5e3e28b64f962435599d81e13e8c328a3e5003 | artifacts/m3-witnesses/W3-02.itf.json |
| W3-03 | 12 | 9df5090a83bd9c3d7bd08b56fa2b9fdd9b809c96ad6e630ddaeb275a4f6ea29b | artifacts/m3-witnesses/W3-03.itf.json |
| W3-04 | 5 | 30b2617389593ddfc9f409558d6c8dea7166b246cbce4c7fee82288887e1c7bb | artifacts/m3-witnesses/W3-04.itf.json |
| W3-05 | 9 | 7cdb8950bc132f042f679a41be40c8839eb40b7a8d8d355f7f7e2feec23aeae5 | artifacts/m3-witnesses/W3-05.itf.json |
| W3-06 | 22 | 121dddc678eb6cafec7ca12a44e96494d1513d8eb1140a4c51c5ed648397ee86 | artifacts/m3-witnesses/W3-06.itf.json |
| W0-01 | 3 | 9d1824f3b52a3a74a71b87adf7e1b9b0aa6fad913bdd576afa63fb940fc4d6eb | artifacts/m3-witnesses/W0-01.itf.json |
| W0-02 | 9 | 4931b870e58037773dd740976009fbabd9b02669126cd69e7c90a4c1a3625b41 | artifacts/m3-witnesses/W0-02.itf.json |
| W0-03 | 10 | 8c8491c2cb49baaad0c108567ab9de2478e23cedd40d65f3ed63453613fe7b7e | artifacts/m3-witnesses/W0-03.itf.json |
| W0-04 | 5 | fe061c1cf7914e9e246cbc35ea051f27b9fef6f50081d45fd749c55c7dc5768b | artifacts/m3-witnesses/W0-04.itf.json |
| W0-05 | 5 | 370230dd9b76a2cc7e8019cab9e10f4909fa27a4378f7910fc497b94532ec3e5 | artifacts/m3-witnesses/W0-05.itf.json |
| W0-06 | 4 | 34372d2a5444d500de00716f9273f8ecfad30dedee1abc0eaf6694a3830b3c42 | artifacts/m3-witnesses/W0-06.itf.json |
| W0-07 | 8 | e6f335e2b08e3460fbce4e8613c7607f17a85bc63921a2180217bf4480364012 | artifacts/m3-witnesses/W0-07.itf.json |
| W0-08 | 22 | bf111877e0765da2e465137358d00ea514d871c830f0460e4d6d0c9a160279fb | artifacts/m3-witnesses/W0-08.itf.json |

## ステップ換算表（--max-steps・反例の長さとゲームターン数）

1 Quint ステップは1操作（1歩移動・近接攻撃・手番終了・決着後の無変化）。1部隊は1手番に最大2操作、手番終了が1操作。

| 対象 | 部隊（操作できる） | 1手番の操作数 | 1ゲームターン（A＋B） | 設定ターン | 全ターン完走に要るステップ | 検査の深さ |
|---|---|---|---|---|---|---|
| F1 f1_turn_movement | 4（4） | 1〜5 | 2〜10 | 2 | 4〜20 | TLC 全探索（全到達状態）、Apalache --max-steps=2 |
| F1 f1_turn_ten_turns | 4（A0・B0） | 1〜3 | 2〜6 | 10 | 20〜60 | TLC 全探索（Option A+B） |
| F2 land / sea | 4 / 4（全部） | — | — | 3 | — | TLC 全探索（全到達状態） |
| F3 main / ten | 4 / 2（全部） | 1〜5 / 1〜3 | 2〜10 / 2〜6 | 3 / 10 | 6〜30 / 20〜60 | TLC 全探索、Apalache --max-steps=3（main） |
| F0 f0_mvp_main | 4（4） | 1〜5 | 2〜10 | 2 | 4〜20 | TLC 全探索（深さ 22） |
| F0 f0_mvp_ten_turns | 4（A0） | A: 1〜3 / B: 1 | 2〜4 | 10 | 20〜40 | TLC 全探索（深さ 36、weakFair 時相込み） |
| F0 MBT（scripts/generate-f0-traces.mjs） | 4（4） | 1〜5 | 2〜10 | 2 | 4〜20 | --max-steps=40（全トレースが決着し、残りは stayFinished）、固定シード 20261128 の50本 |
| F0 Witness W0-01〜W0-07 | 4（4） | 1〜5 | 2〜10 | 3 | — | 反例の長さ W0-01: 2ステップ、W0-02: 8ステップ、W0-03: 9ステップ、W0-04: 4ステップ、W0-05: 4ステップ、W0-06: 3ステップ、W0-07: 7ステップ |
| F0 Witness W0-08 | 4（A0・B0） | 1〜3 | 2〜6 | 10 | 20〜60 | 反例の長さ W0-08: 21ステップ |

## 制約・未検証の範囲

- F0・F2 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。
- F2 の TLC 全探索は冪集合カット版 P-05（invP05_SupplyMatchesClosure）だけを検査する。距離 witness 版（invP05_SupplyClosureNoPowerset）は M3-T01a の全探索（sea 2時間26分）で通過済み。
- F0 f0_mvp_main は MAX_TURNS = 2。MAX_TURNS = 3 は3分で深さ16・待ち行列151万と増え続け10分以内に収まらなかった（M3-T03 実測）。3ターン目に届く事象（遮断→飛び地 +1→奪還→接続 +2）は Witness W0-03（MAX_TURNS = 3）で確かめる。
- F0 f0_mvp_ten_turns は ADR-V3-M1-01 の Option A+B（写しなし・通行回数を閾値で頭打ち）に加え、操作できる部隊を A0 に絞る（B は毎手番すぐ手番終了。B の部隊は盤上に残り、攻撃・反撃・遮断の相手になる）。A0・B0 を操作する設定は、weakFair 時相込みで7分経っても深さ26・120万 distinct、時相なしでも4分で深さ28・240万 distinct、A0・A1 は weakFair 込みで2分で深さ18・55万 distinct と、どれも待ち行列が増え続けた（資金が経路ごとに違うため）。
  f0_mvp_ten_turns の allInvariants は P-01〜P-12 の12個の式を列挙するが、TRACK_SNAPSHOT = false では遷移前の写し（pre・lastAction の精算記録）を使う部分が真になり、実質的に検査されない。対象は P-02（手番内の MP・行動済みの前後比較）、P-03（手番内の領有不変）、P-04（道路の前後比較）、P-06（精算前の未収穫・先着と安定生産の排他・収穫済みの保持・精算後の収穫記録）、P-07（台帳と資金差分の照合）、P-08（回復の前後比較）、P-09 の一部（決着時の VP 内訳と前状態の照合）。
  これらは時相性質 propF0Transitions が生の前後状態（tiles・units・treasury とその次状態）だけから代わりに検査する: 手番内の移動・戦闘では領有・資金・収穫記録が変わらない、手番終了では資金差分が前状態の未収穫の自領への先着（新規領有）と安定生産（接続・飛び地）の規則どおりの合計と厳密に一致する、A 手番終了・決着時は収入が発生したマスが収穫済みになり既存の収穫記録も残る、未決着の B 手番終了は全マスの収穫記録が消える。道路・MP の前後比較と回復量の照合は propF0Transitions の対象外で、f0_mvp_main（写しあり）の全探索で検査する。
  10T の VP 決着の TS 照合は、A0・B0 を操作する Witness W0-08 で行う。
- TS との照合（MBT）は通行回数を頭打ちしないインスタンス（f0_mvp_main・f0_witnesses_main・f0_witnesses_ten）だけで行う。
- F1 の Witness・TLC は M2 の F1 モデルの検査で、M3 の経済・補給は含まない（F1 の TS 照合は F0 の MBT に置き換えた）。
