# M8a-2 F8 形式検証レポート（自動生成）

`node scripts/run-m8a-quint-suite.mjs` の出力です。手で編集しません。

- 開始: 2026-12-06T13:36:33.187Z
- 終了: 2026-12-06T13:44:49.539Z（所要合計 8.0分（478959ms）、うち TLC 全探索・負例 4.7分（284577ms）、直列）
- 総合結果: **PASS**（検査 13/13、OS の TMPDIR の SANY* 増加 0 件、既存 20 本の .qnt ハッシュ不一致 0 件、tests/regressions/itf/ .gitkeep のみ）
- Apalache の JVM: -Xmx8G、TLC: tlc2.TLC（-Xmx4G・workers 8・Witness は workers 1）
- OS の TMPDIR（/var/folders/sr/gyjtnpgs6lb8wc87qsm0jzp00000gn/T）の SANY*: 前 1136 件・後 1136 件・新規 0 件

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | openjdk version "21.0.13.1" 2026-11-17 LTS |
| Apalache | .tools/quint/apalache-dist-0.62.4/apalache/lib/apalache.jar |

## モデルの SHA-256（formal/ 以下の全 .qnt 22 本。既存 20 本は m5c-verification.md と照合）

| ファイル | SHA-256 | m5c-verification.md との照合 |
|---|---|---|
| formal/f0_mvp_integrated.qnt | e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1 | 一致 |
| formal/f1_turn_movement.qnt | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 | 一致 |
| formal/f1_turn_types.qnt | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c | 一致 |
| formal/f1_turn_types_tests.qnt | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c | 一致 |
| formal/f2_road_supply.qnt | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db | 一致 |
| formal/f3_economy_turn.qnt | eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e | 一致 |
| formal/f4_domestic_combat.qnt | cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836 | 一致 |
| formal/f5_tech_ranged.qnt | 7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe | 一致 |
| formal/f6_hybrid_fog.qnt | 9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f | 一致 |
| formal/f7_ruins_choice.qnt | 441445d0acfc02d4d1fc2b27b29a5b0e1e4046e6dbb28489c7d83ca9f5e45762 | 一致 |
| formal/f8_round_end_balance.qnt | e15b860f56ea8b19c56837c1444f75f38a7ed5ebc1e941e2a9ec6657ba81efb7 | M8a-2 で新規 |
| formal/poc_minimal.qnt | 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49 | 一致 |
| formal/toolchain-smoke.qnt | 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b | 一致 |
| formal/witnesses/f0_witnesses.qnt | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 | 一致 |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | 一致 |
| formal/witnesses/f2_witnesses.qnt | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a | 一致 |
| formal/witnesses/f3_witnesses.qnt | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb | 一致 |
| formal/witnesses/f4_witnesses.qnt | 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff | 一致 |
| formal/witnesses/f5_witnesses.qnt | dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95 | 一致 |
| formal/witnesses/f6_witnesses.qnt | 76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909 | 一致 |
| formal/witnesses/f7_witnesses.qnt | 91d5ad9cf8da358a3e2889d3c815b7a60ae62c25e25db4347ddff03027453f0a | 一致 |
| formal/witnesses/f8_witnesses.qnt | e43f311a58cffb2c308afb63f536b659b6fd0836030add9734cf2117febd7eb1 | M8a-2 で新規 |

## 検査結果

| ID | 系 | 種類 | 対象 | 期待 | 判定 | 終了コード | 所要 | TLC generated | TLC distinct | TLC深さ | TLC残り | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| f8-tlc-round-end-medieval | F8 | tlc | 2T・A1/B1・追加研究と技術解禁: 中世ラウンド末遅延・同時達成科学VP還元（allInvariants＋propF8Transitions） | 成功 | OK | 0 | 56.8秒（56827ms） | 48686 | 28522 | 20 | 0 | — |
| f8-tlc-econ-lockin-excl | F8 | tlc | 2T・BOARD_F8_ECON・A1/B1: 経済ロックイン維持・占領敵地除外・tileFirstOwner不変（allInvariants＋propF8Transitions） | 成功 | OK | 0 | 21.8秒（21762ms） | 3549 | 2129 | 17 | 0 | — |
| f8-tlc-capital-fall-immediate | F8 | tlc | 2T・BOARD_F8_FALL・A0/B0: 首都陥落の即時決着優先（allInvariants＋propF8Transitions） | 成功 | OK | 0 | 19.5秒（19526ms） | 783 | 479 | 15 | 0 | — |
| f8-tlc-tribe-choice | F8 | tlc | 2T・A1/B1: 部族5種プール三択・行動枠0選択・HP回復（allInvariants＋propF8Transitions） | 成功 | OK | 0 | 24.0秒（23973ms） | 314 | 178 | 10 | 0 | — |
| f8-tlc-neg-overwrite-first-owner | F8 | tlc | 時相 propF8Transitions（stepF8BugOverwriteFirstOwner: 占領時に既存の tileFirstOwner を上書きするバグ） | 違反 | OK | 13 | 27.9秒（27912ms） | 62 | 54 | 9 | 28 | — |
| f8-tlc-neg-immediate-medieval | F8 | tlc | 時相 propF8Transitions（stepF8BugImmediateMedieval: roundEndVictory 下で中世解禁時に即決着するバグ） | 違反 | OK | 13 | 28.1秒（28062ms） | 498 | 406 | 10 | 252 | — |
| f8-tlc-neg-drop-lockin | F8 | tlc | 時相 propF8Transitions（stepF8BugDropLockIn: B 手番末に roundEndLockedEconA を無視するバグ） | 違反 | OK | 13 | 54.3秒（54336ms） | 16657 | 11849 | 15 | 4590 | — |
| f8-tlc-neg-skip-science-refund | F8 | tlc | 時相 propF8Transitions（stepF8BugSkipScienceRefund: 同時達成時に中世科学コスト還元を省略するバグ） | 違反 | OK | 13 | 52.2秒（52179ms） | 18188 | 12874 | 15 | 4789 | — |
| f8-witness-W8-01 | F8 | witness | not_W8_01_roundEndMedieval | 違反 | OK | 12 | 31.5秒（31466ms） | 1761 | 1049 | 12 | 167 | 反例12状態（f8_witnesses_main）、T3 Finished/ScienceVictory、建設 A1@1 Science / 解禁(A) Combat / 解禁(A) Navigation / 手番終了(A) / 手番終了(B) / 研究(A) +2 / 手番終了(A) / 手番終了(B) / 解禁(A) Medieval / 手番終了(A) / 手番終了(B)（固定フィクスチャを更新） |
| f8-witness-W8-02 | F8 | witness | not_W8_02_econLockInSurvivesDisruption | 違反 | OK | 12 | 31.7秒（31660ms） | 947 | 521 | 13 | 69 | 反例13状態（f8_witnesses_main）、T2 Finished/EconomicVictory、建設 A0@0 Economic / A1 1→7 / 手番終了(A) / B1 10→4 / 研究(B) +2 / 手番終了(B) / A1 7→1 / 手番終了(A) / B1 4→3 / B1 3→8 / B1 8→7 / 手番終了(B)（固定フィクスチャを更新） |
| f8-witness-W8-03 | F8 | witness | not_W8_03_simultaneousScienceRefundWins | 違反 | OK | 12 | 1.3分（77939ms） | 8130 | 5083 | 14 | 850 | 反例14状態（f8_witnesses_main）、T3 Finished/ScienceVictory、建設 A1@1 Science / 解禁(A) Combat / 手番終了(A) / 研究(B) +2 / 手番終了(B) / 解禁(A) Navigation / 研究(A) +2 / 手番終了(A) / B1 10→4 / 手番終了(B) / 解禁(A) Medieval / 手番終了(A) / 手番終了(B)（固定フィクスチャを更新） |
| f8-witness-W8-04 | F8 | witness | not_W8_04_capturedTileExcludedFromEcon | 違反 | OK | 12 | 26.9秒（26929ms） | 8 | 8 | 5 | 1 | 反例5状態（f8_witnesses_econ）、T2 Playing/NoReason、A1 1→7 / 手番終了(A) / 手番終了(B) / 手番終了(A)（固定フィクスチャを更新） |
| f8-witness-W8-05 | F8 | witness | not_W8_05_tribeThreeChoiceHeal | 違反 | OK | 12 | 26.4秒（26388ms） | 185 | 150 | 11 | 41 | 反例11状態（f8_witnesses_main）、T2 Playing/NoReason、A1 1→7 / 手番終了(A) / B1 10→4 / B1 4→3 / 選択突入(B) [B1@3] / 部族選択(B) tribe_merchant・完遂 / A1 7→8 / 攻撃 A1→3(3) / 選択突入(A) [A1@8] / 部族選択(A) tribe_vanguard・完遂（固定フィクスチャを更新） |

## Witness ITF

| Witness | 状態数 | SHA-256 | ファイル |
|---|---|---|---|
| W8-01 | 12 | 4803ccbedfaa1c325c23f0680304d6e6331763854247f86883aae8001071cc63 | artifacts/m8a-witnesses/W8-01.itf.json |
| W8-02 | 13 | 475f9918d5bb0ff2acb8fb2899239da33058965f4fe76ffc4e1f98f3f33c15ec | artifacts/m8a-witnesses/W8-02.itf.json |
| W8-03 | 14 | c1b61cb31990516829d2d98be7270877c94bed6dc8006e9fad9aa952b7809dc4 | artifacts/m8a-witnesses/W8-03.itf.json |
| W8-04 | 5 | e0687bbe101237dcf4cdc578ed6ee3fb631c6caf69f96582e76039aac13f32fa | artifacts/m8a-witnesses/W8-04.itf.json |
| W8-05 | 11 | aaab64b129ecbf7307087425f3bff297b99196bedea23264fe9c5ad67b3a2613 | artifacts/m8a-witnesses/W8-05.itf.json |

## ステップ換算表

| 区分 | モデル／検査 | 構成 | 深さ・結果 |
|---|---|---|---|
| 正例全探索 | f8-tlc-round-end-medieval | BOARD_2X6_F5 / 部隊 Set("A1", "B1") / 2T | 深さ 20 |
| 正例全探索 | f8-tlc-econ-lockin-excl | BOARD_F8_ECON / 部隊 Set("A1", "B1") / 2T | 深さ 17 |
| 正例全探索 | f8-tlc-capital-fall-immediate | BOARD_F8_FALL / 部隊 Set("A0", "B0") / 2T | 深さ 15 |
| 正例全探索 | f8-tlc-tribe-choice | BOARD_2X6_F5 / 部隊 Set("A1", "B1") / 1T | 深さ 10 |
| Witness 5件 | W8-01〜W8-05 | f8_witnesses_main / f8_witnesses_econ | W8-01: 11ステップ、W8-02: 12ステップ、W8-03: 13ステップ、W8-04: 4ステップ、W8-05: 10ステップ |

