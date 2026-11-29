# M4a 形式検証レポート（自動生成）

`node scripts/run-m4a-quint-suite.mjs` の出力です。手で編集しません。

- 開始: 2026-11-29T03:03:59.243Z
- 終了: 2026-11-29T03:08:54.991Z（検査の所要合計 4.5分（272550ms）、直列）
- 総合結果: **PASS**（23/23）
- Apalache の JVM: -Xmx8G（TLA+ 変換のサーバー）、TLC: tlc2.TLC を直接起動（-Xmx4G・workers 8。Witness は workers 1）

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | openjdk version "21.0.13.1" 2026-11-17 LTS |
| Apalache | .tools/quint/apalache-dist-0.62.4/apalache/lib/apalache.jar |

## モデルの SHA-256（formal/ 以下の全 .qnt。M1〜M3 の値は docs/handoffs/reports/m3-verification.md と同じであること）

| ファイル | SHA-256 |
|---|---|
| formal/f0_mvp_integrated.qnt | e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1 |
| formal/f1_turn_movement.qnt | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 |
| formal/f1_turn_types.qnt | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c |
| formal/f1_turn_types_tests.qnt | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c |
| formal/f2_road_supply.qnt | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db |
| formal/f3_economy_turn.qnt | eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e |
| formal/f4_domestic_combat.qnt | cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836 |
| formal/poc_minimal.qnt | 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49 |
| formal/toolchain-smoke.qnt | 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b |
| formal/witnesses/f0_witnesses.qnt | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c |
| formal/witnesses/f2_witnesses.qnt | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a |
| formal/witnesses/f3_witnesses.qnt | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb |
| formal/witnesses/f4_witnesses.qnt | 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff |

## 検査結果

「違反」が期待の行は、反例が見つかることが正しい結果です（tlc2.TLC の終了コードは不変条件違反12、時相性質違反13）。
所要は JVM 起動・TLA+ 変換を含む実測です。TLC はすべて、TLA+ 変換に使った Apalache サーバーの終了（close）と Apalache JVM の不在を確かめてから起動しました（各生ログ artifacts/m4a-suite/<ID>.log に記録）。

| ID | 系 | 種類 | 対象 | 期待 | 判定 | 終了コード | 所要 | TLC generated | TLC distinct | TLC深さ | TLC残り | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| f4-tlc-main | F4 | tlc | 1T・全6部隊・徴兵・会心: P4-01〜P4-12（allInvariants）＋時相 propF4Transitions | 成功 | OK | 0 | 34.4秒（34426ms） | 144978 | 85116 | 14 | 0 | — |
| f4-tlc-two-turns | F4 | tlc | 2T・A1/B1・会心: allInvariants＋時相 propF4Transitions | 成功 | OK | 0 | 29.9秒（29877ms） | 118861 | 77769 | 14 | 0 | — |
| f4-tlc-recruit | F4 | tlc | 2T・A1/A2・A の徴兵: allInvariants＋時相 propF4Transitions | 成功 | OK | 0 | 23.5秒（23478ms） | 70963 | 33751 | 17 | 0 | — |
| f4-tlc-ten-turns | F4 | tlc | allInvariants（要約なしで有効な部分）＋時相 propF4Transitions・propF4_P12_EventuallyFinished（weakFair） | 成功 | OK | 0 | 7.4秒（7415ms） | 23 | 22 | 22 | 0 | — |
| f4-tlc-neg-build-after-move-p07 | F4 | tlc | invF4_P07（stepBuildAfterMove: 移動後建設 D-08 違反） | 違反 | OK | 12 | 7.1秒（7065ms） | 115 | 88 | 6 | 58 | — |
| f4-tlc-neg-build-after-move-temporal | F4 | tlc | 時相 propF4Transitions（stepBuildAfterMove: 移動後建設 D-08 違反） | 違反 | OK | 13 | 7.2秒（7184ms） | 65 | 50 | 5 | 40 | — |
| f4-tlc-neg-keep-defense-temporal | F4 | tlc | 時相 propF4Transitions（stepKeepDefenseOnCapture: 占領後も防衛施設が残る M4a-04 違反） | 違反 | OK | 13 | 9.7秒（9672ms） | 14246 | 11539 | 11 | 7351 | — |
| f4-tlc-neg-double-ruins-p10 | F4 | tlc | invF4_P10（stepDoubleRuins: 遺跡の探索ボーナス再発動 M4a-07 違反） | 違反 | OK | 12 | 7.5秒（7508ms） | 3113 | 2590 | 10 | 1831 | — |
| f4-tlc-neg-recruit-acts-p02 | F4 | tlc | invF4_P02（stepRecruitActsSameTurn: 徴兵した手番に行動 D-09 違反） | 違反 | OK | 12 | 6.8秒（6806ms） | 65 | 50 | 5 | 33 | — |
| f4-tlc-neg-recruit-acts-temporal | F4 | tlc | 時相 propF4Transitions（stepRecruitActsSameTurn: 徴兵した部隊が同じ手番に移動 D-09 違反） | 違反 | OK | 13 | 6.9秒（6919ms） | 25 | 20 | 4 | 6 | — |
| f4-tlc-neg-slots-follow-temporal | F4 | tlc | 時相 propF4Transitions（stepSlotsFollowTreasury: 手番中に行動枠の上限が変わる D-05 違反） | 違反 | OK | 13 | 6.9秒（6886ms） | 65 | 51 | 5 | 42 | — |
| f4-tlc-neg-crit-counter-p08 | F4 | tlc | invF4_P08（stepCritOnCounter: 反撃にクリティカル M4a-02 違反） | 違反 | OK | 12 | 7.0秒（7033ms） | 707 | 574 | 8 | 434 | — |
| f4-tlc-neg-survive-counter-p08 | F4 | tlc | invF4_P08（stepSurviveLethalCounter: 致死反撃でも攻撃側が HP1 で残る M4a-A01-S03） | 違反 | OK | 12 | 7.0秒（7007ms） | 677 | 586 | 8 | 416 | — |
| f4-tlc-neg-thaw-p11 | F4 | tlc | invF4_P11（stepThawFinished: 決着後状態変更） | 違反 | OK | 12 | 7.3秒（7265ms） | 1144 | 961 | 8 | 733 | — |
| f4-tlc-neg-stall-p12 | F4 | tlc | 時相 P4-12（stepStallAtLimit: 10T で終わらない） | 違反 | OK | 13 | 6.9秒（6869ms） | 21 | 20 | 20 | 0 | — |
| f4-witness-W4-01 | F4 | witness | not_W4_01_terrainBuffs | 違反 | OK | 12 | 20.2秒（20195ms） | 68607 | 45132 | 11 | 30350 | 反例11状態（f4_witnesses_main）、T2 Playing/NoWinner/NoReason、資金 A22・B15・科学 A6・B7、A1 1→2 / A0 0→1 / A0 1→7 / 手番終了(A) / B1 10→9 / B1 9→8 / 手番終了(B) / 攻撃 A1→8（3） / 手番終了(A) / 攻撃 B1→7（1）（固定フィクスチャと同一） |
| f4-witness-W4-02 | F4 | witness | not_W4_02_defenseClampAndCaptureDestroy | 違反 | OK | 12 | 22.8秒（22786ms） | 64920 | 59101 | 17 | 11962 | 反例17状態（f4_witnesses_facility）、T4 Finished/WinnerB/VpVictory、資金 A32・B36・科学 A12・B16、A1 1→7 / 手番終了(A) / B1 10→9 / B1 9→8 / 手番終了(B) / 建設 A1@7 Defense / 手番終了(A) / 攻撃 B1→7（1） / 手番終了(B) / 建設 A1@7 Economic / 手番終了(A) / 手番終了(B) / A1 7→2 / 手番終了(A) / B1 8→7 / 手番終了(B)（固定フィクスチャと同一） |
| f4-witness-W4-03 | F4 | witness | not_W4_03_stackedFacilityProduction | 違反 | OK | 12 | 8.4秒（8364ms） | 177 | 175 | 6 | 118 | 反例6状態（f4_witnesses_main）、T2 Playing/NoWinner/NoReason、資金 A12・B10・科学 A8・B3、建設 A0@0 Economic / 手番終了(A) / 手番終了(B) / 建設 A0@0 Science / 手番終了(A)（固定フィクスチャと同一） |
| f4-witness-W4-04 | F4 | witness | not_W4_04_recruitThenActNextTurn | 違反 | OK | 12 | 8.5秒（8452ms） | 626 | 490 | 6 | 345 | 反例6状態（f4_witnesses_main）、T2 Playing/NoWinner/NoReason、資金 A7・B10・科学 A3・B3、A1 1→2 / 徴兵 A2@1 / 手番終了(A) / 手番終了(B) / A2 1→7（固定フィクスチャと同一） |
| f4-witness-W4-05 | F4 | witness | not_W4_05_recruitMisfire | 違反 | OK | 12 | 8.3秒（8252ms） | 10 | 10 | 2 | 8 | 反例2状態（f4_witnesses_main）、T1 Playing/NoWinner/NoReason、資金 A6・B4・科学 A2・B0、徴兵不発（固定フィクスチャと同一） |
| f4-witness-W4-06 | F4 | witness | not_W4_06_slotBonusFixedInTurn | 違反 | OK | 12 | 8.3秒（8251ms） | 11 | 11 | 4 | 5 | 反例4状態（f4_witnesses_main）、T2 Playing/NoWinner/NoReason、資金 A12・B10・科学 A5・B3、徴兵不発 / 手番終了(A) / 手番終了(B)（固定フィクスチャと同一） |
| f4-witness-W4-07 | F4 | witness | not_W4_07_resourceAndRuinsOnce | 違反 | OK | 12 | 12.5秒（12505ms） | 26730 | 17756 | 10 | 11918 | 反例10状態（f4_witnesses_main）、T3 Playing/NoWinner/NoReason、資金 A24・B19・科学 A10・B6、A1 1→2 / A1 2→3 / 手番終了(A) / B1 10→4 / 手番終了(B) / A1 3→2 / 手番終了(A) / B1 4→3 / 手番終了(B)（固定フィクスチャと同一） |
| f4-witness-W4-08 | F4 | witness | not_W4_08_critFirstStrikeOnly | 違反 | OK | 12 | 8.3秒（8335ms） | 205 | 167 | 6 | 96 | 反例6状態（f4_witnesses_crit）、T1 Playing/NoWinner/NoReason、資金 A15・B4・科学 A7・B0、A1 1→2 / A1 2→3 / 手番終了(A) / B1 10→4 / 攻撃 B1→3（3・会心）（固定フィクスチャと同一） |

## Witness ITF

| Witness | 状態数 | SHA-256 | ファイル |
|---|---|---|---|
| W4-01 | 11 | cf0ddb6e7433f6b01a3a5417492abc3eb5e9b6675398cf302bbefdaf77616fd0 | artifacts/m4a-witnesses/W4-01.itf.json |
| W4-02 | 17 | 4b12405a446570f8ae2ba16a86ecd933324dbb859c0fc24e4ecef1f7400c2074 | artifacts/m4a-witnesses/W4-02.itf.json |
| W4-03 | 6 | ccfa4fdd57a744ec66c72dc659785535c4e73225ab14943af1341ff00e1cc1a2 | artifacts/m4a-witnesses/W4-03.itf.json |
| W4-04 | 6 | b4b3d8965a2fb4c038c4a2554eea812d5a3017e84508b21d87b3a8ca56548a50 | artifacts/m4a-witnesses/W4-04.itf.json |
| W4-05 | 2 | 082a4725398cb772652ff50c095c5811f5420043eda903f0b71f561a86ee783a | artifacts/m4a-witnesses/W4-05.itf.json |
| W4-06 | 4 | 964bcb1ed5df73900e2f5807e0985803b9e71fffb0527b95242943d599c6e8a7 | artifacts/m4a-witnesses/W4-06.itf.json |
| W4-07 | 10 | 42401a2aee2bdfb1801ae3b8909bce32d44798420e0545370c59bfe537da938d | artifacts/m4a-witnesses/W4-07.itf.json |
| W4-08 | 6 | ce08da8fc03010c5c06b99c2cdf655a728f04cd3ab6e118c2160c7c92033152d | artifacts/m4a-witnesses/W4-08.itf.json |

## ステップ換算表（反例の長さ・検査の深さとゲームターン数）

1 Quint ステップは1操作（1歩移動・近接攻撃・施設建設・徴兵（出現／不発）・手番終了・決着後の無変化）。1部隊は1手番に最大2操作（建設は1操作で移動力を使い切る）、
徴兵は部隊に依らず行動枠1を使う1操作、手番終了が1操作。行動枠の上限は手番開始時の所持金で 3〜5（F4_MODEL_CONFIG の閾値 {6, 12}）。

| 対象 | 部隊（操作できる） | 1手番の操作数 | 1ゲームターン（A＋B） | 設定ターン | 検査の深さ |
|---|---|---|---|---|---|
| F4 f4_main | 6（全部・徴兵 A/B・会心あり） | 1〜7 | 2〜14 | 1 | TLC 全探索（深さ 14） |
| F4 f4_two_turns | 2（A1・B1、徴兵なし・会心あり） | 1〜3 | 2〜6 | 2 | TLC 全探索（深さ 14） |
| F4 f4_recruit | 2（A1・A2、A の徴兵） | 1〜7 / B: 1 | 2〜8 | 2 | TLC 全探索（深さ 17） |
| F4 f4_ten_turns | 0（操作なし） | 1 | 2 | 10 | TLC 全探索（深さ 22、weakFair 時相込み） |
| F4 MBT・シミュレーション f4_mbt | 6（全部・徴兵 A/B・会心あり） | 1〜7 | 2〜14 | 2 | quint run --mbt（TLC 全探索はしない。ADR-M4a-01） |
| F4 MBT 補完 f4_combat_mbt（tests/mbt/models/f4_combat_mbt.qnt） | 6（全部・徴兵なし・会心あり） | 1〜7 | 2〜14 | 3 | quint run --mbt（ガイド付き combatStep・rushStep・idleStep。TLC 全探索はしない） |
| F4 Witness W4-01・W4-03〜W4-07（f4_witnesses_main） | 4（A0・A1・A2・B1） | 1〜7 | 2〜14 | 3 | 反例の長さ W4-01: 10ステップ、W4-03: 5ステップ、W4-04: 5ステップ、W4-05: 1ステップ、W4-06: 3ステップ、W4-07: 9ステップ |
| F4 Witness W4-02（f4_witnesses_facility） | 2（A1・B1） | 1〜3 | 2〜6 | 4 | 反例の長さ W4-02: 16ステップ |
| F4 Witness W4-08（f4_witnesses_crit） | 2（A1・B1、会心あり） | 1〜3 | 2〜6 | 1 | 反例の長さ W4-08: 5ステップ |

## 制約・未検証の範囲

- F4 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。
- F4 は状態数を抑えるため遷移前の写し（pre*）を要約に持たない。遷移前後の比較（手番中の領有・収穫・遺跡・行動枠上限の不変、建設の歩く前条件と即時費用、
  徴兵の出現マスと費用、不発の不消費と小ボーナス、手番終了の精算（先着は地形基礎のみ・遺跡は1回・防衛施設だけ占領破壊・施設込みの安定生産）、
  次手番の行動枠上限、決着後の凍結）は時相性質 propF4Transitions が生の前後状態から検査する。近接の先制ダメージ式（丘・森・防衛・会心・最低1、反撃は ATK）は
  要約に残した攻撃前の最小限の値から不変条件 P4-08 が検査する（TRACK_SNAPSHOT = true の f4_main・f4_two_turns・f4_recruit・f4_mbt・f4_combat_mbt と Witness）。
  致死反撃（先制で撃破できず攻撃前 HP が反撃以下）では、P4-08 が攻撃側の消滅（HP0・盤外・stationedAtTurnStart も盤外・newlyRecruited なし）を要求し、
  propF4Transitions も手番中のステップで生存し続ける手番側の部隊の HP が不変か反撃 ATK だけ減って1以上であることを生の前後状態から検査する（M4a-A01-S03）。
  負例 f4-tlc-neg-survive-counter-p08 は f4_two_turns でこの違反を検出する（f4_main の1T では致死反撃に届かないので f4_two_turns で行う）。
- 全探索は目的別の4インスタンスに分ける（ADR-M4a-01）: f4_main（1T・全6部隊・徴兵・会心）、f4_two_turns（2T・A1/B1・徴兵なし・会心）、f4_recruit（2T・A1/A2・A の徴兵）、
  f4_ten_turns（10T・操作なし）。2T・全6部隊の f4_mbt は、徴兵なし・4部隊でも5分で 75万 distinct・待ち行列増加中と10分以内に収まらないため全探索せず、MBT とシミュレーションに使う。
  全探索していない組み合わせ: 2T 目の徴兵と戦闘の同時発生、A0・B0・B2 が2T 目に動く経路。これらは f4_mbt のシミュレーション（allInvariants）と M4a-T03 の MBT 照合で補う。
- 10T の盤上操作（移動・攻撃・建設・徴兵）を伴う遷移は、現行 F4 の TLC・シミュレーション・MBT のいずれでも検査していない未検証範囲である。f4_ten_turns は操作なし、
  f4_mbt は MAX_TURNS = 2、補完の f4_combat_mbt は 3、Witness の最長は f4_witnesses_facility の 4。formal:simulate:f4 の f4_ten_turns（--max-steps=50）も手番終了と決着後の自己ループだけである（M4a-A01-S05）。
- 設定は F4_MODEL_CONFIG（初期資金4・施設4・徴兵4・行動枠の閾値 {6, 12}・経済勝利 接続5/資金20、その他の単価・配点は M4a 既定値）。M4a 既定値との換算は docs/handoffs/tasks/M4a-T01-report.md。
- f4_ten_turns は要約なし（TRACK_SNAPSHOT = false）なので、要約を使う不変条件の部分（P4-03・P4-06〜P4-08・P4-10 の afterEnd／建設・攻撃の要約の検査、
  P4-09 の (afterEnd and status == Playing) implies ecoW == NoWinner の経済勝利の分岐）は常に真になる。
- 徴兵の予備は1陣営1体（1陣営3体の ID 枠、MAX_UNITS_PER_PLAYER = 3）。予備を使い切った後に候補が空いていても徴兵はできない（不発は候補が埋まっているときだけ）。
- TS との照合（MBT）は M4a-T03 で、通行回数を頭打ちしないインスタンスだけで行う。トレース生成器 scripts/generate-f4-traces.mjs が通常トレースに使うのは
  f4_mbt（固定・新規各50本）と f4_combat_mbt（combatStep 30本・rushStep 20本・idleStep 1本）で、これに Witness（f4_witnesses_main・f4_witnesses_facility・f4_witnesses_crit の固定8本）を加える。
- Apalache サーバーは apalache-mc を経由せず同じ JVM 引数で java を直接起動し、java.io.tmpdir と子プロセスの TMPDIR をスイートの一時ディレクトリ（.tmp-m4a-suite-*/os-tmp）にする。
  スイート終了時に Apalache の JVM がないことを確かめてから一時ディレクトリごと削除し、OS の TMPDIR に SANY* を残さない（M4a-A01-S06）。
