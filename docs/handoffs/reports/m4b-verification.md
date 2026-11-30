# M4b 形式検証レポート（自動生成）

`node scripts/run-m4b-quint-suite.mjs` の出力です。手で編集しません。

- 開始: 2026-11-30T04:48:16.728Z
- 終了: 2026-11-30T04:56:53.046Z（検査の所要合計 8.0分（481240ms）、うち TLC 全探索・負例 6.4分（385194ms）、直列）
- 総合結果: **PASS**（検査 35/35、OS の TMPDIR の SANY* の増加 0 件、M4a までの .qnt のハッシュ不一致 0 件）
- Apalache の JVM: -Xmx8G（TLA+ 変換のサーバー）、TLC: tlc2.TLC を直接起動（-Xmx4G・workers 8。Witness は workers 1）
- OS の TMPDIR（/var/folders/sr/gyjtnpgs6lb8wc87qsm0jzp00000gn/T）の SANY*: スイート前 1121 件・後 1121 件・新規 0 件

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | openjdk version "21.0.13.1" 2026-11-17 LTS |
| Apalache | .tools/quint/apalache-dist-0.62.4/apalache/lib/apalache.jar |

## モデルの SHA-256（formal/ 以下の全 .qnt 16 本。M1〜M4a の 14 本は docs/handoffs/reports/m4a-verification.md の値と照合）

| ファイル | SHA-256 | m4a-verification.md との照合 |
|---|---|---|
| formal/f0_mvp_integrated.qnt | e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1 | 一致 |
| formal/f1_turn_movement.qnt | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 | 一致 |
| formal/f1_turn_types.qnt | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c | 一致 |
| formal/f1_turn_types_tests.qnt | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c | 一致 |
| formal/f2_road_supply.qnt | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db | 一致 |
| formal/f3_economy_turn.qnt | eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e | 一致 |
| formal/f4_domestic_combat.qnt | cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836 | 一致 |
| formal/f5_tech_ranged.qnt | 7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe | M4b で新規 |
| formal/poc_minimal.qnt | 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49 | 一致 |
| formal/toolchain-smoke.qnt | 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b | 一致 |
| formal/witnesses/f0_witnesses.qnt | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 | 一致 |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | 一致 |
| formal/witnesses/f2_witnesses.qnt | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a | 一致 |
| formal/witnesses/f3_witnesses.qnt | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb | 一致 |
| formal/witnesses/f4_witnesses.qnt | 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff | 一致 |
| formal/witnesses/f5_witnesses.qnt | dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95 | M4b で新規 |

## 検査結果

「違反」が期待の行は、反例が見つかることが正しい結果です（tlc2.TLC の終了コードは不変条件違反12、時相性質違反13）。
所要は JVM 起動・TLA+ 変換を含む実測です。TLC はすべて、TLA+ 変換に使った Apalache サーバーの終了（close）と Apalache JVM の不在を確かめてから起動しました（各生ログ artifacts/m4b-suite/<ID>.log に記録）。

| ID | 系 | 種類 | 対象 | 期待 | 判定 | 終了コード | 所要 | TLC generated | TLC distinct | TLC深さ | TLC残り | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| f5-tlc-ranged-combat | F5 | tlc | 2T・A1/B1・戦闘技術・会心: P5-01〜P5-11（allInvariants）＋時相 propF5Transitions | 成功 | OK | 0 | 16.5秒（16521ms） | 40611 | 24971 | 16 | 0 | — |
| f5-tlc-tech-spread | F5 | tlc | 3T・操作なし・全4技術・A の追加研究: allInvariants＋時相 propF5Transitions | 成功 | OK | 0 | 25.5秒（25532ms） | 241042 | 96786 | 18 | 0 | — |
| f5-tlc-domestic | F5 | tlc | 2T・A0/A1・内政技術: allInvariants＋時相 propF5Transitions | 成功 | OK | 0 | 13.3秒（13281ms） | 7546 | 4403 | 15 | 0 | — |
| f5-tlc-navigation | F5 | tlc | 2T・A0/A1・航海技術: allInvariants＋時相 propF5Transitions | 成功 | OK | 0 | 16.0秒（16015ms） | 32614 | 18702 | 15 | 0 | — |
| f5-tlc-medieval-victory | F5 | tlc | 2T・操作なし・全4技術・追加研究: allInvariants＋時相 propF5Transitions | 成功 | OK | 0 | 22.6秒（22577ms） | 183086 | 71551 | 16 | 0 | — |
| f5-tlc-ten-turns | F5 | tlc | 10T・戦闘技術の解禁と伝播: allInvariants（要約なしで有効な部分）＋時相 propF5Transitions・propF5_P12_EventuallyFinished（weakFair） | 成功 | OK | 0 | 13.7秒（13671ms） | 459 | 410 | 24 | 0 | — |
| f5-tlc-neg-medieval-prereq-p06 | F5 | tlc | invF5_P06（stepMedievalNoPrereq: 先行2系統未満の中世解禁 M4b-01 違反） | 違反 | OK | 12 | 12.5秒（12516ms） | 238 | 157 | 6 | 100 | — |
| f5-tlc-neg-medieval-no-victory-p06 | F5 | tlc | invF5_P06（stepMedievalNoVictory: 中世を解禁しても決着しない M4b-02 違反） | 違反 | OK | 12 | 13.1秒（13065ms） | 938 | 812 | 8 | 527 | — |
| f5-tlc-neg-medieval-no-victory-temporal | F5 | tlc | 時相 propF5Transitions（stepMedievalNoVictory: 手番中に中世が増える） | 違反 | OK | 13 | 12.6秒（12639ms） | 1289 | 1114 | 9 | 729 | — |
| f5-tlc-neg-spread-early-temporal | F5 | tlc | 時相 propF5Transitions（stepSpreadEarly: 世界初解禁から1ターン後の伝播 M4b-03 違反） | 違反 | OK | 13 | 13.3秒（13308ms） | 120 | 105 | 6 | 49 | — |
| f5-tlc-neg-ranged-no-tech-p07 | F5 | tlc | invF5_P07（stepRangedNoTech: 戦闘技術なしの長距離攻撃 M4b-05 違反） | 違反 | OK | 12 | 12.3秒（12295ms） | 142 | 117 | 8 | 73 | — |
| f5-tlc-neg-ranged-no-tech-temporal | F5 | tlc | 時相 propF5Transitions（stepRangedNoTech） | 違反 | OK | 13 | 13.2秒（13161ms） | 109 | 93 | 6 | 58 | — |
| f5-tlc-neg-defense-no-tech-p07 | F5 | tlc | invF5_P07（stepDefenseNoTech: 戦闘技術なしの防衛施設建設 M4b-02 違反） | 違反 | OK | 12 | 12.6秒（12647ms） | 39 | 32 | 8 | 13 | — |
| f5-tlc-neg-defense-no-tech-temporal | F5 | tlc | 時相 propF5Transitions（stepDefenseNoTech） | 違反 | OK | 13 | 12.3秒（12285ms） | 36 | 30 | 8 | 12 | — |
| f5-tlc-neg-ranged-after-move-p07 | F5 | tlc | invF5_P07（stepRangedAfterMove: 移動後の長距離攻撃 M4b-05 違反） | 違反 | OK | 12 | 12.6秒（12645ms） | 330 | 281 | 8 | 193 | — |
| f5-tlc-neg-ranged-after-move-temporal | F5 | tlc | 時相 propF5Transitions（stepRangedAfterMove） | 違反 | OK | 13 | 13.2秒（13226ms） | 422 | 356 | 8 | 236 | — |
| f5-tlc-neg-ranged-range-p07 | F5 | tlc | invF5_P07（stepRangedAnyRange: 距離1・3への長距離攻撃 M4b-05 違反） | 違反 | OK | 12 | 12.6秒（12614ms） | 154 | 140 | 7 | 89 | — |
| f5-tlc-neg-sea-no-navigation-p10 | F5 | tlc | invF5_P10（stepSeaNoNavigation: 航海技術なしの海進入 M4b-02 違反） | 違反 | OK | 12 | 12.5秒（12454ms） | 2 | 2 | 2 | 0 | — |
| f5-tlc-neg-sea-no-navigation-temporal | F5 | tlc | 時相 propF5Transitions（stepSeaNoNavigation: 航海技術なしの海進入。inTurnOk の移動先 canEnter M4b-A01-S02） | 違反 | OK | 13 | 12.3秒（12256ms） | 2 | 2 | 2 | 0 | — |
| f5-tlc-neg-counter-no-defense-p08 | F5 | tlc | invF5_P08（stepRangedCounterAlways: 防衛施設なしの長距離反撃 M4b-05 違反） | 違反 | OK | 12 | 12.2秒（12223ms） | 304 | 263 | 7 | 172 | — |
| f5-tlc-neg-counter-no-defense-temporal | F5 | tlc | 時相 propF5Transitions（stepRangedCounterAlways） | 違反 | OK | 13 | 12.8秒（12850ms） | 247 | 215 | 7 | 141 | — |
| f5-tlc-neg-survive-ranged-counter-p08 | F5 | tlc | invF5_P08（stepRangedSurviveLethal: 致死の長距離反撃でも攻撃側が HP1 で残る） | 違反 | OK | 12 | 14.8秒（14841ms） | 31199 | 21261 | 14 | 5007 | — |
| f5-tlc-neg-survive-ranged-counter-temporal | F5 | tlc | 時相 propF5Transitions（stepRangedSurviveLethal） | 違反 | OK | 13 | 16.3秒（16307ms） | 30254 | 20706 | 14 | 5185 | — |
| f5-tlc-neg-survive-melee-counter-p08 | F5 | tlc | invF5_P08（stepMeleeSurviveLethal: 致死の近接反撃でも攻撃側が HP1 で残る M4a-A01-S03） | 違反 | OK | 12 | 14.7秒（14744ms） | 20091 | 14432 | 12 | 6179 | — |
| f5-tlc-neg-survive-melee-counter-temporal | F5 | tlc | 時相 propF5Transitions（stepMeleeSurviveLethal） | 違反 | OK | 13 | 15.3秒（15285ms） | 19005 | 13762 | 12 | 6087 | — |
| f5-tlc-neg-thaw-p11 | F5 | tlc | invF5_P11（stepThawFinished: 決着後状態変更） | 違反 | OK | 12 | 13.1秒（13092ms） | 1424 | 1137 | 9 | 732 | — |
| f5-tlc-neg-stall-p12 | F5 | tlc | 時相 P5-12（stepStallAtLimit: 10T で終わらない） | 違反 | OK | 13 | 13.1秒（13144ms） | 397 | 348 | 22 | 0 | — |
| f5-witness-W5-01 | F5 | witness | not_W5_01_combatUnlockMountainShot | 違反 | OK | 12 | 15.4秒（15446ms） | 255 | 218 | 6 | 145 | 反例6状態（f5_witnesses_ranged）、T1 Playing/NoWinner/NoReason、資金 A15・B4・科学 A10・B0、A1 1→7 / A1 7→8 / 手番終了(A) / 解禁(B) Combat・首都防衛 / 射撃 B1@10→8（3・山越し）（固定フィクスチャと同一） |
| f5-witness-W5-02 | F5 | witness | not_W5_02_rangedCounterExchange | 違反 | OK | 12 | 1.9秒（1914ms） | 5719 | 4521 | 9 | 2871 | 反例9状態（f5_witnesses_ranged）、T2 Playing/NoWinner/NoReason、資金 A15・B6・科学 A7・B3、A1 1→7 / A1 7→8 / 解禁(A) Combat・首都防衛 / 手番終了(A) / 解禁(B) Combat・首都防衛 / 建設 B1@10 Defense / 手番終了(B) / 射撃 A1@8→10（1・反撃2・山越し）（固定フィクスチャと同一） |
| f5-witness-W5-03 | F5 | witness | not_W5_03_navigationSeaRoute | 違反 | OK | 12 | 15.5秒（15488ms） | 102 | 69 | 5 | 40 | 反例5状態（f5_witnesses_tech）、T1 Playing/NoWinner/NoReason、資金 A4・B4・科学 A0・B3、解禁(A) Navigation / A0 0→6 / A0 6→7 / A1 1→6（固定フィクスチャと同一） |
| f5-witness-W5-04 | F5 | witness | not_W5_04_domesticFacilityBonus | 違反 | OK | 12 | 15.7秒（15680ms） | 313 | 282 | 7 | 169 | 反例7状態（f5_witnesses_tech）、T2 Playing/NoWinner/NoReason、資金 A11・B10・科学 A12・B6、建設 A0@0 Science / 解禁(A) Domestic / 手番終了(A) / 手番終了(B) / 建設 A1@1 Economic / 手番終了(A)（固定フィクスチャと同一） |
| f5-witness-W5-05 | F5 | witness | not_W5_05_combatSpreadCapitalDefense | 違反 | OK | 12 | 15.9秒（15921ms） | 16 | 16 | 7 | 3 | 反例7状態（f5_witnesses_tech）、T3 Playing/NoWinner/NoReason、資金 A22・B16・科学 A9・B9、解禁(A) Combat・首都防衛 / 手番終了(A) / 手番終了(B) / 手番終了(A) / 手番終了(B) / 手番終了(A)・伝播 Combat（固定フィクスチャと同一） |
| f5-witness-W5-06 | F5 | witness | not_W5_06_researchNormalAndFumble | 違反 | OK | 12 | 15.0秒（15038ms） | 11 | 11 | 4 | 5 | 反例4状態（f5_witnesses_tech）、T1 Playing/NoWinner/NoReason、資金 A6・B0・科学 A10・B5、追加研究(A) +4 / 手番終了(A) / 追加研究(B) +2・ファンブル（固定フィクスチャと同一） |
| f5-witness-W5-07 | F5 | witness | not_W5_07_medievalScienceVictory | 違反 | OK | 12 | 14.7秒（14692ms） | 4266 | 3242 | 8 | 2177 | 反例8状態（f5_witnesses_tech）、T2 Finished/WinnerA/ScienceVictory、資金 A2・B10・科学 A3・B6、解禁(A) Combat・首都防衛 / 追加研究(A) +4 / 解禁(A) Navigation / 手番終了(A) / 手番終了(B) / 追加研究(A) +4 / 解禁(A) Medieval・科学勝利（固定フィクスチャと同一） |
| f5-witness-W5-08 | F5 | witness | not_W5_08_combatBlockedThenUnlocked | 違反 | OK | 12 | 1.9秒（1867ms） | 6138 | 4860 | 9 | 3094 | 反例9状態（f5_witnesses_ranged）、T2 Playing/NoWinner/NoReason、資金 A22・B6・科学 A13・B3、A1 1→7 / A1 7→8 / 手番終了(A) / 解禁(B) Combat・首都防衛 / 射撃 B1@10→8（3・山越し） / 手番終了(B) / 手番終了(A) / 建設 B1@10 Defense（固定フィクスチャと同一） |

## Witness ITF

| Witness | 状態数 | SHA-256 | ファイル |
|---|---|---|---|
| W5-01 | 6 | 77327f72ce07b3ac6f5b172f7778f8a449041777256419f49b31f472f225b70b | artifacts/m4b-witnesses/W5-01.itf.json |
| W5-02 | 9 | 312022bca8f27999d66423969d46e30f99baf00fcfcea0462ac702d3e4281d6f | artifacts/m4b-witnesses/W5-02.itf.json |
| W5-03 | 5 | 8e0dafac510a101ab3fb032b09194b7cfce501fb0d11df96f5a8d1eb34399c03 | artifacts/m4b-witnesses/W5-03.itf.json |
| W5-04 | 7 | 8d4ff10085360bf42d75c001e1225b926042ee39dacb87885048aa0bc8f56353 | artifacts/m4b-witnesses/W5-04.itf.json |
| W5-05 | 7 | bcd9b072fa5cbc3a8f0a65631bd91200a97282dfaea17fa53ea67276a61fd3e1 | artifacts/m4b-witnesses/W5-05.itf.json |
| W5-06 | 4 | 18ed9ad0993ca37d7f9aa86550c86501f991e552fc18835a9d3622e819f43fc7 | artifacts/m4b-witnesses/W5-06.itf.json |
| W5-07 | 8 | ba17276fa7de310432b2afb50e556836570ac91c341f72bf247a6637a5e5eeae | artifacts/m4b-witnesses/W5-07.itf.json |
| W5-08 | 9 | 8b48ddf65046426d33c298d5bce9fc71833c5270615e906c0fb678092e9df6e0 | artifacts/m4b-witnesses/W5-08.itf.json |

## ステップ換算表（反例の長さ・検査の深さとゲームターン数）

1 Quint ステップは1操作（1歩移動・近接攻撃・長距離攻撃・施設建設・徴兵（出現／不発）・技術の解禁・追加研究・手番終了・決着後の無変化）。
1部隊は1手番に最大2操作（建設と長距離攻撃は1操作で移動力を使い切る）。技術の解禁は行動枠0で、解禁できる技術の数だけ重ねられる。
追加研究・徴兵は部隊に依らず行動枠1を使う。行動枠の上限は手番開始時の所持金で 3〜5（F5_MODEL_CONFIG の閾値 {6, 12}）。
「部隊（操作できる）」の数と名前は、各モジュールの f5_machine の PLOTTABLE を .qnt から読み取った値です（scripts/m4b-checks.mjs の parseF5Instances）。

| 対象 | 部隊（操作できる） | 1手番の操作数（上限） | 1ゲームターン（A＋B） | 設定ターン | 要約（TRACK_SNAPSHOT） | 検査の深さ |
|---|---|---|---|---|---|---|
| F5 f5_ranged_combat | 2（A1・B1。徴兵なし、解禁 A/B: 戦闘、追加研究なし、会心あり） | 1〜4 | 2〜8 | 2 | あり | TLC 全探索（深さ 16） |
| F5 f5_tech_spread | 0（操作なし。徴兵なし、解禁 A/B: 戦闘・内政・中世・航海、追加研究 A（ファンブルあり）、会心なし） | A: 1〜10 / B: 1〜5 | 2〜15 | 3 | あり | TLC 全探索（深さ 18） |
| F5 f5_domestic | 2（A0・A1。徴兵なし、解禁 A: 内政、追加研究なし、会心なし） | A: 1〜6 / B: 1〜1 | 2〜7 | 2 | あり | TLC 全探索（深さ 15） |
| F5 f5_navigation | 2（A0・A1。徴兵なし、解禁 A: 航海、追加研究なし、会心なし） | A: 1〜6 / B: 1〜1 | 2〜7 | 2 | あり | TLC 全探索（深さ 15） |
| F5 f5_medieval_victory | 0（操作なし。徴兵なし、解禁 A/B: 戦闘・内政・中世・航海、追加研究 A/B（ファンブルあり）、会心なし） | 1〜10 | 2〜20 | 2 | あり | TLC 全探索（深さ 16） |
| F5 f5_ten_turns | 0（操作なし。徴兵なし、解禁 A/B: 戦闘、追加研究なし、会心なし） | 1〜2 | 2〜4 | 10 | なし | TLC 全探索（深さ 24、weakFair 時相込み） |
| F5 f5_mbt | 6（A0・A1・A2・B0・B1・B2。徴兵 A/B、解禁 A/B: 戦闘・内政・中世・航海、追加研究 A/B（ファンブルあり）、会心あり） | 1〜16 | 2〜32 | 3 | あり | quint run --mbt（TLC 全探索はしない） |
| F5 f5_witnesses_ranged | 2（A1・B1。徴兵なし、解禁 A/B: 戦闘、追加研究なし、会心なし） | 1〜4 | 2〜8 | 3 | あり | 反例の長さ W5-01: 5ステップ、W5-02: 8ステップ、W5-08: 8ステップ |
| F5 f5_witnesses_tech | 2（A0・A1。徴兵なし、解禁 A/B: 戦闘・内政・中世・航海、追加研究 A/B（ファンブルあり）、会心なし） | A: 1〜14 / B: 1〜10 | 2〜24 | 3 | あり | 反例の長さ W5-03: 4ステップ、W5-04: 6ステップ、W5-05: 6ステップ、W5-06: 3ステップ、W5-07: 7ステップ |

## 要約（TRACK_SNAPSHOT）の適用範囲

- TRACK_SNAPSHOT = true（要約 lastAction を使う不変条件の部分も検査する）: f5_mbt・f5_ranged_combat・f5_tech_spread・f5_domestic・f5_navigation・f5_medieval_victory・f5_witnesses_ranged・f5_witnesses_tech
- TRACK_SNAPSHOT = false（要約は種別と手番の勢力だけ）: f5_ten_turns。このインスタンスでは、要約を使う不変条件の部分（P5-03・P5-06〜P5-08・P5-10 の
  手番終了・解禁・建設・攻撃の要約の検査、P5-09 の (afterEnd and status == Playing) implies ecoW == NoWinner）は常に真になる。
  遷移の正しさは時相性質 propF5Transitions（要約を使わず、観測18項目の前後だけで判定する）で検査する。
- TLC 全探索 6 本（f5_ranged_combat・f5_tech_spread・f5_domestic・f5_navigation・f5_medieval_victory・f5_ten_turns）は、すべて allInvariants（P5-01〜P5-11）と propF5Transitions を検査する。
  f5_ten_turns だけは weakFair の P5-12（propF5_P12_EventuallyFinished）も検査する。TLC 負例は 21 本。

## 制約・未検証の範囲

- F5 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。
- F5 は状態数を抑えるため遷移前の写し（pre*）を要約に持たない。遷移前後の比較（手番中の領有・収穫・遺跡・行動枠上限の不変、技術の解禁（コスト・
  行動枠0・世界初解禁ターン・首都の自動防衛）、追加研究（行動枠1・資金・通常／ファンブル）、建設の歩く前条件と防衛施設の戦闘技術、徴兵、
  戦闘（近接・長距離の先制と反撃、致死反撃の攻撃側消滅、長距離の非進入と通行回数の不変）、手番終了の精算（内政技術の施設 +1 を含む）、
  伝播（先行技術だけ・世界初解禁から2ターン後・戦闘技術の首都自動防衛）、中世の即時科学勝利、決着後の凍結）は、時相性質 propF5Transitions が
  生の前後状態から検査する。近接・長距離の先制ダメージ式と反撃は、要約に残した攻撃前の最小限の値から不変条件 P5-08 も検査する。
- 致死反撃（近接は ATK、長距離は防衛施設の反撃）で攻撃前 HP が尽きる攻撃側は、P5-08（要約から）と propF5Transitions（前後状態から）の両方が
  消滅（HP0・盤外・stationedAtTurnStart も盤外・newlyRecruited なし）を要求する。負例 f5-tlc-neg-survive-{ranged,melee}-counter-{p08,temporal} が
  それぞれ f5_ranged_combat（2T）でこの違反を検出する（M4a-A01-S03 の教訓）。
- 全探索は目的別のインスタンスに分ける（ADR-M4a-01 と同じ方針）。全探索していない組み合わせ: 3T 以上の長距離戦（A1/B1 の 3T は 125万 distinct・4分で、
  予算に収まらないため採らなかった）、3 部隊以上の長距離戦、戦闘と内政・航海・追加研究の同時発生、徴兵と技術の同時発生、B 側の航海。
  これらは f5_mbt（3T・全6部隊・全操作）のシミュレーション（allInvariants）と M4b-T03 の MBT 照合で補う。
- 10T の盤上操作（移動・攻撃・建設・徴兵）を伴う遷移は、TLC では検査していない（f5_ten_turns は部隊の操作なしで、戦闘技術の解禁と伝播だけ）。
- 設定は F5_MODEL_CONFIG（F4_MODEL_CONFIG と同じ縮小＋初期科学3・技術コスト 先行3系統3／中世5）。M4b 既定値との換算は docs/handoffs/tasks/M4b-T01-report.md §6。
- 中世技術は解禁と同時に決着するので、中世の伝播は構造上起きない。P5-06 が「中世を持つのは勝者だけ」を、伝播の計算が先行3系統だけを対象にすることを
  propF5Transitions が検査する（中世を含めた伝播の負例は、中世が決着せずに残る負例 stepMedievalNoVictory でしか到達しないため置かない）。
- 確認用トグル seaPassable は、true のとき航海技術なしで海へ進入できる（解禁済みの技術には数えない）。F5_MODEL_CONFIG では false で、true の挙動は run テストの canEnter だけで確かめる。
- 長距離攻撃は海の目標も撃てる（航海技術は不要。進入しないため）。近接攻撃は撃破時に進入するので、海の目標には航海技術が要る。
- 徴兵の予備は1陣営1体（1陣営3体の ID 枠、F4 と同じ）。
- Apalache サーバーは apalache-mc を経由せず同じ JVM 引数で java を直接起動し、java.io.tmpdir と子プロセスの TMPDIR をスイートの一時ディレクトリ（.tmp-m4b-suite-*/os-tmp）にする。
  スイート終了時に Apalache の JVM がないことを確かめてから一時ディレクトリごと削除し、OS の TMPDIR に SANY* を残さない（M4a-A01-S06。上の件数で確認）。
