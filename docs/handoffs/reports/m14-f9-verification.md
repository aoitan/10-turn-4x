# M14-WP2 F9 形式検証レポート（自動生成）

`node scripts/run-m14-f9-quint-suite.mjs`（`npm run quint:verify:f9`）と `node scripts/m14-f9-mutations.mjs`（`npm run formal:mutation:f9`）の出力から
`scripts/f9-report.mjs` が生成します。手で編集しません。仕様: `docs/spec/extension-architecture-and-effects.md` §5.1.1・§5.3。

- 実行: 2026-12-13T23:15:01.778Z 〜 2026-12-13T23:26:04.670Z
- 総合結果: **PASS**（検査 29/29、TLC 全探索 11 件すべて残りキュー 0: はい、OS の TMPDIR の SANY* 新規 0 件、凍結ファイルの不一致 0 件）
- バージョン: Node.js v24.19.0・Quint 0.34.0・Java openjdk version "21.0.13.1" 2026-11-17 LTS
- JVM: Apalache -Xmx8G、TLC tlc2.TLC（-Xmx4G・workers 8・Witness は workers 1）
- OS の TMPDIR（/var/folders/sr/gyjtnpgs6lb8wc87qsm0jzp00000gn/T）の SANY*: 前 20 件・後 20 件・新規 0 件

## TLC 全探索（正例・allInvariants）

探索打ち切り（状態数・時間の上限）は不合格です。全件「残りキュー 0」で状態空間を全探索して終わっています。

| ID | インスタンス | 有限モデル境界と性質 | 判定 | 生成状態 | 固有状態 | 深さ | 残りキュー | 所要 |
|---|---|---|---|---|---|---|---|---|
| f9-tlc-compose-combat | f9_compose_combat | 戦闘 CombatAtkMod -2..+4・発生元4（同種資源2）・キー2・同時3・基礎 {1,3}: L3 全順序・入力順非依存・L4 >= 1（allInvariants） | OK（違反なし） | 389762 | 159266 | 5 | 0 | 33.0秒 |
| f9-tlc-compose-keys | f9_compose_keys | 戦闘 CombatAtkMod -2..+4・発生元2・異種キー4・同時4: 異種キー全加算・同一キー非累積・入力順非依存・L4 >= 1（allInvariants） | OK（違反なし） | 2975239 | 900775 | 6 | 0 | 5.6分 |
| f9-tlc-compose-cost | f9_compose_cost | 徴兵コスト差分 -8..+4・発生元3・キー2・同時3・基礎 {2,8}: L3・L4 >= 0（allInvariants） | OK（違反なし） | 889098 | 361818 | 5 | 0 | 1.2分 |
| f9-tlc-compose-threshold | f9_compose_threshold | 勝利閾値 VictoryThresholdMod -8..+4・発生元3・キー2・同時3・基礎 {1,6}: L3・L4 >= 0（allInvariants） | OK（違反なし） | 889098 | 361818 | 5 | 0 | 1.2分 |
| f9-tlc-compose-yield | f9_compose_yield | 安定産出 YieldMod(tile) 0..+4・同種資源2マス（タイル単位評価）・キー2・同時3（allInvariants） | OK（違反なし） | 25781 | 10781 | 5 | 0 | 7.0秒 |
| f9-tlc-compose-heal | f9_compose_heal | 接続回復 AutoHealMod 0..+6・発生元3・キー2・同時3・HP 1..4: 回復量 >= 0・HP 0..maxHp（allInvariants） | OK（違反なし） | 280452 | 115812 | 5 | 0 | 27.9秒 |
| f9-tlc-compose-road | f9_compose_road | 道路閾値 RoadThresholdOverride 1..3・上書き同時3・基礎 1..3: L2 min 置換・0件で L1 維持・L4 >= 1（allInvariants） | OK（違反なし） | 17067 | 7347 | 5 | 0 | 5.1秒 |
| f9-tlc-emblem | f9_emblem | 紋章 0..3・5枚プール・選択6回: 上限3・重複・代替ボーナス真理値表・PRNG 3回/選択・プール長5（allInvariants） | OK（違反なし） | 11416 | 4751 | 7 | 0 | 4.0秒 |
| f9-tlc-turnend | f9_turnend | 手番末（A 部隊3・陸10/海1・遺跡2・HP 1..4）: 段階順序・③首都陥落打ち切り・遺跡キュー・CaptureHeal 1回・凍結（allInvariants） | OK（違反なし） | 161280 | 117120 | 5 | 0 | 12.9秒 |
| f9-tlc-civ | f9_civ | 文明5種×2勢力: 経済 -6・科学 -4・初期技術・偵察初回1歩の非対称（L4 >= 0）（allInvariants） | OK（違反なし） | 50 | 25 | 1 | 0 | 3.8秒 |
| f9-tlc-fog | f9_fog | 公開観測が同一の2状態（非公開: 敵紋章・霧内の接続資源）: 予測の非干渉（allInvariants） | OK（違反なし） | 384 | 256 | 2 | 0 | 3.7秒 |

合計: 生成 5639627・固有 2039769 状態。

## 到達必須 Witness（§5.3）

否定の不変条件の最短反例を TLC で探し、ITF へ変換して独立チェッカー（scripts/f9-checks.mjs）が目標を再確認し、
`tests/mbt/fixtures/m14-f9-witnesses/` に固定しています（`tests/mbt/f9-conformance.test.ts` が TS エンジンで完全再生）。

| Witness | main | 判定 | 状態数 | 内容（独立チェッカー） | ITF SHA-256 |
|---|---|---|---|---|---|
| W9-01 | f9_witnesses_combat | OK | 4 | 3ステップ（状態 4）・同一 stackKey に同じ \|delta\| の3発生元（符号混在・同種資源2マス）。代表は正の delta・sourceKind・sourceId の全順序で一意（固定フィクスチャと同一） | ae17f14ee995632a955dbc4a24fb5f75180de0049742d305e8b90963586d0510 |
| W9-02 | f9_witnesses_yield | OK | 3 | 2ステップ（状態 3）・同種資源2マス（tile:2・tile:5 の nectar）が同じ stackKey・同値で各マス単位に産出（合計は2マス分）（固定フィクスチャと同一） | 920bca1d770e0086fe8c612bfe25c1b897bfd8bcf5bfb83770708b05b4ad2325 |
| W9-03 | f9_witnesses_road | OK | 4 | 3ステップ（状態 4）・L2 上書きの競合（3件、最小値が同値2件）。代表は sourceKind 優先順で一意、L1 を置換（固定フィクスチャと同一） | 107fd204d5c36ea0017cd895647b309859ff56412495c13b143d780269399bf1 |
| W9-04 | f9_witnesses_road | OK | 2 | 1ステップ（状態 2）・L2 上書き1件が L1 より大きい値で置換（基礎 1 → 上書き 3）（固定フィクスチャと同一） | 195549cd0c2322bc2701eaa43795b161ecc9d163124215c7b7d7444dec77a7a1 |
| W9-05 | f9_witnesses_combat | OK | 2 | 1ステップ（状態 2）・L4 クランプ: 戦闘ダメージの生値 <= 0 を 1 へ丸める（固定フィクスチャと同一） | b86e15cbd1538acfe4ddb4d5dcaa6f699965b196cbe9b7c1e41ab0504ebdd2df |
| W9-06 | f9_witnesses_heal | OK | 2 | 1ステップ（状態 2）・L4 クランプ: 回復で maxHp を超える分を切り詰める（固定フィクスチャと同一） | 2d48f0b46cd99e550efd01fd176be507fe1a7b1bf8e93c90771b64b867753ba2 |
| W9-07 | f9_witnesses_emblem | OK | 5 | 4ステップ（状態 5）・紋章3個所持で4個目（新規 ID）を選ぶと追加せず代替ボーナス（PRNG 3回・プール長5のまま）（固定フィクスチャと同一） | 8eba9c25971654442b1d35c691796cb71d2ad0bf72cbe78e31846f7ae96d8c2d |
| W9-08 | f9_witnesses_emblem | OK | 3 | 2ステップ（状態 3）・紋章0〜2個で同一 emblemId を再取得すると代替ボーナス（固定フィクスチャと同一） | ef28ed00392a5edbae6104185f1dbcdb643f16d6faee52ac4104db40d04a5484 |
| W9-09 | f9_witnesses_emblem | OK | 7 | 6ステップ（状態 7）・真理値表 §4.2 の全4行に到達（固定フィクスチャと同一） | eff34c9b046d0a935929b709f2a07042753c8d2eac78625639ed10b21fdb10aa |
| W9-10 | f9_witnesses_turnend | OK | 2 | 1ステップ（状態 2）・CaptureHeal（中立地の新規領有）（固定フィクスチャと同一） | c1d6efa9b2c4eab4e0cf8e3f4df8f2f1a9c3f35accd47e77de44942cf32a77ff |
| W9-11 | f9_witnesses_turnend | OK | 2 | 1ステップ（状態 2）・CaptureHeal（敵領奪取）（固定フィクスチャと同一） | c1d6efa9b2c4eab4e0cf8e3f4df8f2f1a9c3f35accd47e77de44942cf32a77ff |
| W9-12 | f9_witnesses_turnend | OK | 3 | 2ステップ（状態 3）・段階順序: CaptureHeal → 遺跡選択 → ④ 生産 → ⑤ 接続回復 → ⑤ TerrainRegenerate（固定フィクスチャと同一） | 4a9ac066185e77e29ebda3f2fb963464781f3112752b59b9a4f4f5b520bc58bf |
| W9-13 | f9_witnesses_turnend | OK | 2 | 1ステップ（状態 2）・③ 首都陥落で即時決着し、森の接続自領にいる要回復部隊にも ④・⑤ を実行しない（固定フィクスチャと同一） | 1595f6a63bceba0cd35b88bd5359c203ba3ca02e663384382e0d7bd107b2d847 |
| W9-14 | f9_witnesses_turnend | OK | 4 | 3ステップ（状態 4）・複数遺跡キュー（継続局）: sortedUnitIds 昇順に2件選択し、②〜⑤ は最後の選択後に1回だけ（固定フィクスチャと同一） | c1a69a4cc223b9f6c1efe053d4e689441b819b771c245ebc8dd6ac8666bce135 |
| W9-15 | f9_witnesses_turnend | OK | 4 | 3ステップ（状態 4）・複数遺跡キュー（首都陥落局）: 2件選択の後 ③ で即時決着し、④・⑤・TerrainRegenerate は走らない（固定フィクスチャと同一） | ab988d25920cae91245ca97e243378e9547abac169768c82911cfb72e713342f |
| W9-16 | f9_witnesses_civ | OK | 1 | 0ステップ（状態 1）・M9/M10 非対称: A 経済文明（経済勝利資金 -6）・B 科学文明（終端技術 -4）（固定フィクスチャと同一） | dbb0f9d28c1a6c173af3c8a0d25c2fb090a71b42d63e5f4b8bdd3085081e6aa0 |
| W9-17 | f9_witnesses_civ | OK | 1 | 0ステップ（状態 1）・M9/M10 非対称: A 軍事文明（初期技術 Combat）・B 偵察文明（初回1歩の偵察視界 first_step_once）（固定フィクスチャと同一） | 9eab040dca838ecfc4b6951b5ab23f627f8308e0455018ce957b839fa92aa973 |
| W9-18 | f9_witnesses_fog | OK | 2 | 1ステップ（状態 2）・霧の非干渉: 非公開の差（敵紋章・霧内の接続資源）で実ダメージが異なっても、公開観測と予測は完全一致（固定フィクスチャと同一） | f3497325425e4d4bcf1e638544f27b6ddc87b28736506271d9ac8aaf8ab0ea56 |

## 凍結ファイルの SHA-256（基準コミット ae66c0d の固定ハッシュ・ブロブと照合）

| ファイル | 固定ハッシュ | 基準ブロブ | 作業ツリー | 照合 |
|---|---|---|---|---|
| formal/f0_mvp_integrated.qnt | e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1 | e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1 | e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1 | 一致 |
| formal/f1_turn_movement.qnt | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 | 一致 |
| formal/f1_turn_types.qnt | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c | 一致 |
| formal/f1_turn_types_tests.qnt | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c | 一致 |
| formal/f2_road_supply.qnt | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db | 一致 |
| formal/f3_economy_turn.qnt | eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e | eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e | eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e | 一致 |
| formal/f4_domestic_combat.qnt | cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836 | cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836 | cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836 | 一致 |
| formal/f5_tech_ranged.qnt | 7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe | 7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe | 7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe | 一致 |
| formal/f6_hybrid_fog.qnt | 9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f | 9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f | 9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f | 一致 |
| formal/f7_ruins_choice.qnt | 441445d0acfc02d4d1fc2b27b29a5b0e1e4046e6dbb28489c7d83ca9f5e45762 | 441445d0acfc02d4d1fc2b27b29a5b0e1e4046e6dbb28489c7d83ca9f5e45762 | 441445d0acfc02d4d1fc2b27b29a5b0e1e4046e6dbb28489c7d83ca9f5e45762 | 一致 |
| formal/f8_round_end_balance.qnt | e15b860f56ea8b19c56837c1444f75f38a7ed5ebc1e941e2a9ec6657ba81efb7 | e15b860f56ea8b19c56837c1444f75f38a7ed5ebc1e941e2a9ec6657ba81efb7 | e15b860f56ea8b19c56837c1444f75f38a7ed5ebc1e941e2a9ec6657ba81efb7 | 一致 |
| formal/witnesses/f0_witnesses.qnt | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 | 一致 |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | 一致 |
| formal/witnesses/f2_witnesses.qnt | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a | 一致 |
| formal/witnesses/f3_witnesses.qnt | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb | 一致 |
| formal/witnesses/f4_witnesses.qnt | 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff | 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff | 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff | 一致 |
| formal/witnesses/f5_witnesses.qnt | dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95 | dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95 | dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95 | 一致 |
| formal/witnesses/f6_witnesses.qnt | 76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909 | 76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909 | 76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909 | 一致 |
| formal/witnesses/f7_witnesses.qnt | 91d5ad9cf8da358a3e2889d3c815b7a60ae62c25e25db4347ddff03027453f0a | 91d5ad9cf8da358a3e2889d3c815b7a60ae62c25e25db4347ddff03027453f0a | 91d5ad9cf8da358a3e2889d3c815b7a60ae62c25e25db4347ddff03027453f0a | 一致 |
| formal/witnesses/f8_witnesses.qnt | e43f311a58cffb2c308afb63f536b659b6fd0836030add9734cf2117febd7eb1 | e43f311a58cffb2c308afb63f536b659b6fd0836030add9734cf2117febd7eb1 | e43f311a58cffb2c308afb63f536b659b6fd0836030add9734cf2117febd7eb1 | 一致 |
| tests/mbt/models/f4_combat_mbt.qnt | 26d7e36a695ea5887a9828a9c4d4f26444593d8420fb793a4a1c1102f5380ff8 | 26d7e36a695ea5887a9828a9c4d4f26444593d8420fb793a4a1c1102f5380ff8 | 26d7e36a695ea5887a9828a9c4d4f26444593d8420fb793a4a1c1102f5380ff8 | 一致 |
| tests/mbt/models/f5_ranged_mbt.qnt | 1967944c9c0cc51778a9535cffe6a6f8da4b36e1175a4d4f0ac24d356465ede5 | 1967944c9c0cc51778a9535cffe6a6f8da4b36e1175a4d4f0ac24d356465ede5 | 1967944c9c0cc51778a9535cffe6a6f8da4b36e1175a4d4f0ac24d356465ede5 | 一致 |
| tests/mbt/models/f6_fog_mbt.qnt | f3484c6756a26615750bb363eecc326954e8de715ba69118f2067b438e609810 | f3484c6756a26615750bb363eecc326954e8de715ba69118f2067b438e609810 | f3484c6756a26615750bb363eecc326954e8de715ba69118f2067b438e609810 | 一致 |
| tests/mbt/models/f7_ruins_choice_mbt.qnt | b7d5d326f0beea659fc52d384056b7b0ff1fa9cdc1f14fb1f945f08ae804f2a7 | b7d5d326f0beea659fc52d384056b7b0ff1fa9cdc1f14fb1f945f08ae804f2a7 | b7d5d326f0beea659fc52d384056b7b0ff1fa9cdc1f14fb1f945f08ae804f2a7 | 一致 |

## F9 モデル

| ファイル | SHA-256 |
|---|---|
| formal/f9_extension_effects.qnt | 4a0621469faa2d9e11cf1977d44348942c9564fa99866876d3b52553388bb394 |
| formal/witnesses/f9_witnesses.qnt | 05373ac9beef01ae5816f015b08bbbb3c0b36ffedc4fcea3d9ba596183977276 |

## 意図的変異テスト（`npm run formal:mutation:f9`）

- 実行: 2026-12-14T00:07:20.129Z
- 結果: **変異 18/18 件を検出**（形式 11 件・TS 7 件）、変異前の基準 11/11 件が成立、一時ディレクトリの残り 0 件

### 形式側（formal/f9_extension_effects.qnt の一時コピーを1件ずつ書き換え、狙った不変条件を TLC 全探索）

| ID | 変異 | インスタンス | 不変条件 | 変更行 | 判定 | 生成状態 | 深さ | 補足 |
|---|---|---|---|---|---|---|---|---|
| FM1-stackkey-double-count | stackKey 二重加算（同一キーの全発生元を applied にする） | f9_compose_combat | invL3AtMostOnePerKey | 1 | 検出 | 162 | 3 | — |
| FM2-fourth-emblem | 紋章4個目を許可（上限判定 >= 3 を >= 4 にする） | f9_emblem | invEmblemCap | 1 | 検出 | 321 | 6 | — |
| FM3-fog-leak | 霧漏洩（予測の先制ダメージに真状態の実ダメージを使う） | f9_fog | invFogNonInterference | 1 | 検出 | 141 | 2 | — |
| FM4-missing-l4-clamp | L4 クランプ欠落（戦闘ダメージ >= 1 の丸めをしない） | f9_compose_combat | invL4Clamp | 1 | 検出 | 209 | 4 | — |
| FM5-recovery-order-inversion | ⑤ 段階順序の逆転（TerrainRegenerate → 接続回復）。終端 HP ではなく段階別イベント列で検出 | f9_turnend | invStageOrder | 15 | 検出 | 13576 | 2 | — |
| FM6-no-capital-fall-check | ③ 首都陥落判定の欠落（B 首都を奪っても決着しない） | f9_turnend | invCapitalFallDecides | 1 | 検出 | 13640 | 2 | — |
| FM7-no-halt-after-capital-fall | ③ 決着後も ④ 生産・⑤ 回復を実行する（即時リターンの欠落） | f9_turnend | invHaltAfterCapitalFall | 1 | 検出 | 13640 | 2 | — |
| FM8-order-dependent-representative | 同値競合の代表が入力順依存（sourceKind・sourceId の全順序を外す） | f9_compose_combat | invPermutationInvariant | 981 | 検出 | 150 | 4 | — |
| FM9-l2-zero-replacement | L2 Override 0件で L1 を 0 に置換する | f9_compose_road | invL2Override | 1 | 検出 | — | — | 初期状態で違反（TLC は探索統計を出さない） |
| FM10-capture-heal-skips-enemy | CaptureHeal が敵領奪取で発火しない（中立地だけ） | f9_turnend | invCaptureHealFires | 1 | 検出 | 13578 | 2 | — |
| FM11-mutates-finished-state | 決着後の idle が部隊 A0 の HP を有効範囲内で 1 書き換える（4 なら 3、それ以外は +1。invHpRange は成立したまま） | f9_turnend | invFrozenAfterFinish | 344 | 検出 | 27336 | 3 | — |

変異前の基準（同じ不変条件が元のモデルで成立すること＝検出が空虚でないことの確認）:

| ID | 判定 | 生成状態 | 固有状態 | 深さ | 残りキュー |
|---|---|---|---|---|---|
| base-f9_compose_combat-invL3AtMostOnePerKey | 成立 | 389762 | 159266 | 5 | 0 |
| base-f9_emblem-invEmblemCap | 成立 | 11416 | 4751 | 7 | 0 |
| base-f9_fog-invFogNonInterference | 成立 | 384 | 256 | 2 | 0 |
| base-f9_compose_combat-invL4Clamp | 成立 | 389762 | 159266 | 5 | 0 |
| base-f9_turnend-invStageOrder | 成立 | 161280 | 117120 | 5 | 0 |
| base-f9_turnend-invCapitalFallDecides | 成立 | 161280 | 117120 | 5 | 0 |
| base-f9_turnend-invHaltAfterCapitalFall | 成立 | 161280 | 117120 | 5 | 0 |
| base-f9_compose_combat-invPermutationInvariant | 成立 | 389762 | 159266 | 5 | 0 |
| base-f9_compose_road-invL2Override | 成立 | 17067 | 7347 | 5 | 0 |
| base-f9_turnend-invCaptureHealFires | 成立 | 161280 | 117120 | 5 | 0 |
| base-f9_turnend-invFrozenAfterFinish | 成立 | 161280 | 117120 | 5 | 0 |

### TS 側（tests/mbt/f9-replay-runner.ts の変異アダプターで固定 Witness を再生。src/core は変更しない）

| ID | 変異 | Witness | 変異前 | 判定 | 最初の差分 |
|---|---|---|---|---|---|
| TS-M1-stackkey-double-count | stackKey 二重加算（同一キーを発生元ごとに全加算） | W9-01 | 適合 | 検出（step 2） | res[0].applied.length: 期待 1 / 実際 2 |
| TS-M2-fourth-emblem | 紋章4個目を許可（上限3の判定をすり抜ける） | W9-07 | 適合 | 検出（step 4） | state.emblems.length: 期待 3 / 実際 4 |
| TS-M3-fog-leak | 霧漏洩（予測が真状態 God の観測を読む） | W9-18 | 適合 | 検出（step 1） | pred[0].uncertain: 期待 true / 実際 false |
| TS-M4-missing-l4-clamp | L4 クランプ欠落（戦闘ダメージ >= 1 の丸めをしない） | W9-05 | 適合 | 検出（step 1） | res[0].clampDelta: 期待 2 / 実際 0 |
| TS-M5-recovery-order-inversion | ⑤ 段階順序の逆転（TerrainRegenerate → 接続回復） | W9-12 | 適合 | 検出（step 2）・終端 HP 一致=true・段階イベントで検出=true | state.stepEvents[2].amount: 期待 2 / 実際 1 |
| TS-M6-faction-level-yield-dedup | 同種資源2マスを勢力単位で除重（産出半減） | W9-02 | 適合 | 検出（step 2） | res[0].suppressed.length: 期待 0 / 実際 1 |
| TS-M7-mutates-finished-state | 決着後の手番終了を受理し部隊 A0 の HP を 1 書き換える（決着後凍結の破れ） | W9-13 | 適合 | 検出（step 1） | afterFinish.EndPlayerTurn.ok: 期待 false / 実際 true |

回復順序の逆転（FM5・TS-M5）は上限付き非負加算のため終端 HP が一致し得ます。TS-M5 は終端 HP が一致したまま、
段階別イベント（`UnitAutoHealed.sourceKind`・発火順・適用量）の差で検出しています（§4.3 回復順序の検出契約）。

## MBT トレース

- `artifacts/m14-f9-traces/`: freshシード（baseSeed=555699）、22 実行・176 本（生成 2026-12-14T00:03:06.002Z）。再生は `tests/mbt/f9-conformance.test.ts`。

## 保証境界（§5.1.1）

TLC が全探索で保証するのは上表の各インスタンスが定義する有限モデル（盤面・効果値域・同時キー数・競合数・キュー長）の状態空間だけです。
MBT が保証するのは生成・固定したトレースに対する TypeScript 実装の1ステップ適合だけです。境界外の実島定義（6×6 盤面や任意の効果組合せ）は、
F9 で検証した代数則（L2 可換 min・stackKey 全順序・L4 クランプ・0連鎖）との対応設計、`validateCoreIslandManifest`、fast-check、島別 Witness で担保し、一般証明は主張しません。

