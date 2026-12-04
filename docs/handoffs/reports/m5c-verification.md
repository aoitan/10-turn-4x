# M5c 形式検証レポート（自動生成）

`node scripts/run-m5c-quint-suite.mjs` の出力です。手で編集しません。

- 開始: 2026-12-04T20:03:08.519Z
- 終了: 2026-12-04T20:15:27.276Z（検査の所要合計 11.9分（715036ms）、うち TLC 全探索・負例 8.8分（525900ms）、直列）
- 総合結果: **PASS**（検査 19/19、OS の TMPDIR の SANY* の増加 0 件、M1〜M5a の .qnt のハッシュ不一致 0 件、tests/regressions/itf/ .gitkeep のみ）
- Apalache の JVM: -Xmx8G（TLA+ 変換のサーバー）、TLC: tlc2.TLC を直接起動（-Xmx4G・workers 8。Witness は workers 1）
- OS の TMPDIR（/var/folders/sr/gyjtnpgs6lb8wc87qsm0jzp00000gn/T）の SANY*: スイート前 1131 件・後 1131 件・新規 0 件

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | openjdk version "21.0.13.1" 2026-11-17 LTS |
| Apalache | .tools/quint/apalache-dist-0.62.4/apalache/lib/apalache.jar |

## モデルの SHA-256（formal/ 以下の全 .qnt 20 本。M1〜M5a の 18 本は docs/handoffs/reports/m5a-verification.md の値と照合）

| ファイル | SHA-256 | m5a-verification.md との照合 |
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
| formal/f7_ruins_choice.qnt | 441445d0acfc02d4d1fc2b27b29a5b0e1e4046e6dbb28489c7d83ca9f5e45762 | M5c で新規 |
| formal/poc_minimal.qnt | 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49 | 一致 |
| formal/toolchain-smoke.qnt | 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b | 一致 |
| formal/witnesses/f0_witnesses.qnt | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 | 一致 |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | 一致 |
| formal/witnesses/f2_witnesses.qnt | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a | 一致 |
| formal/witnesses/f3_witnesses.qnt | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb | 一致 |
| formal/witnesses/f4_witnesses.qnt | 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff | 一致 |
| formal/witnesses/f5_witnesses.qnt | dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95 | 一致 |
| formal/witnesses/f6_witnesses.qnt | 76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909 | 一致 |
| formal/witnesses/f7_witnesses.qnt | 91d5ad9cf8da358a3e2889d3c815b7a60ae62c25e25db4347ddff03027453f0a | M5c で新規 |

## 検査結果

「違反」が期待の行は、反例が見つかることが正しい結果です（tlc2.TLC の終了コードは不変条件違反12、時相性質違反13）。
所要は JVM 起動・TLA+ 変換を含む実測です。TLC はすべて、TLA+ 変換に使った Apalache サーバーの終了（close）と Apalache JVM の不在を確かめてから起動しました（各生ログ artifacts/m5c-suite/<ID>.log に記録）。

| ID | 系 | 種類 | 対象 | 期待 | 判定 | 終了コード | 所要 | TLC generated | TLC distinct | TLC深さ | TLC残り | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| f7-tlc-choice-move | F7 | tlc | 2T・A1/B1・移動と近接（単一遺跡の選択フェーズ・相手側の phase 秘匿）: P7-01〜P7-04（allInvariants）＋時相 propF7Transitions | 成功 | OK | 0 | 32.1秒（32128ms） | 3285 | 2288 | 16 | 0 | — |
| f7-tlc-choice-multi | F7 | tlc | 2T・A0/A1・A の追加研究（同一手番の2遺跡キュー・残り行動枠0での選択）: allInvariants＋propF7Transitions | 成功 | OK | 0 | 40.8秒（40846ms） | 10425 | 5126 | 20 | 0 | — |
| f7-tlc-capital-fall | F7 | tlc | 2T・BOARD_F7_FALL・B0/B1（首都陥落と遺跡踏破が重なる手番終了: 選択の後に ③ で決着・全公開）: allInvariants＋propF7Transitions | 成功 | OK | 0 | 37.2秒（37165ms） | 5898 | 3341 | 15 | 0 | — |
| f7-tlc-ruins-recapture | F7 | tlc | 3T・A1/B1（探索済みの遺跡の再領有では再提示・再報酬しない）: allInvariants＋propF7Transitions | 成功 | OK | 0 | 1.4分（82478ms） | 85004 | 59603 | 22 | 0 | — |
| f7-tlc-no-choice | F7 | tlc | 2T・A1/B1・RUINS_CHOICE_ENABLED = false（後方互換: 即時報酬・即交代）: allInvariants＋propF7Transitions | 成功 | OK | 0 | 33.3秒（33333ms） | 2947 | 2119 | 14 | 0 | — |
| f7-tlc-no-fog | F7 | tlc | 2T・A1/B1・霧なし（相手側にも phase と候補を公開する境界）: allInvariants＋propF7Transitions | 成功 | OK | 0 | 32.4秒（32405ms） | 3285 | 2288 | 16 | 0 | — |
| f7-tlc-neg-leaks-phase-p03 | F7 | tlc | invF7_P03（stepF7LeaksPhaseToOpponent: 霧ありの進行中に相手側の観測へ F7RuinsRewardChoice・保留を載せる M5c-03 違反） | 違反 | OK | 12 | 31.3秒（31327ms） | 52 | 47 | 6 | 19 | — |
| f7-tlc-neg-leaks-phase-temporal | F7 | tlc | 時相 propF7Transitions 単独（stepF7LeaksPhaseToOpponent） | 違反 | OK | 13 | 31.6秒（31586ms） | 46 | 41 | 6 | 18 | — |
| f7-tlc-neg-other-action-p01 | F7 | tlc | invF7_P01（stepF7AllowsOtherActionInChoice: 選択フェーズ中に通常の操作・手番終了を通す M5c-01 違反） | 違反 | OK | 12 | 32.5秒（32512ms） | 1075 | 501 | 10 | 284 | — |
| f7-tlc-neg-other-action-temporal | F7 | tlc | 時相 propF7Transitions 単独（stepF7AllowsOtherActionInChoice） | 違反 | OK | 13 | 31.5秒（31486ms） | 71 | 34 | 7 | 17 | — |
| f7-tlc-neg-double-reward-p02 | F7 | tlc | invF7_P02（stepF7DoubleRuinsReward: 同じ遺跡をキューに2回積む二重提示・二重報酬） | 違反 | OK | 12 | 37.2秒（37164ms） | 64 | 59 | 6 | 27 | — |
| f7-tlc-neg-double-reward-temporal | F7 | tlc | 時相 propF7Transitions 単独（stepF7DoubleRuinsReward） | 違反 | OK | 13 | 33.0秒（32986ms） | 43 | 38 | 6 | 19 | — |
| f7-tlc-neg-consumes-slot-p01 | F7 | tlc | invF7_P01（stepF7ConsumesSlotOnChoice: 選択に行動枠1を要求して消費する M5c-01 の行動枠0違反） | 違反 | OK | 12 | 35.2秒（35228ms） | 5919 | 3294 | 12 | 853 | — |
| f7-tlc-neg-consumes-slot-temporal | F7 | tlc | 時相 propF7Transitions 単独（stepF7ConsumesSlotOnChoice） | 違反 | OK | 13 | 35.3秒（35256ms） | 5315 | 3025 | 12 | 865 | — |
| f7-witness-W7-01 | F7 | witness | not_W7_01_zeroSlotChoice | 違反 | OK | 12 | 37.5秒（37453ms） | 144 | 105 | 7 | 50 | 反例7状態（f7_witnesses_main・BOARD_2X6_F5・選択あり・霧あり）、T1 Playing/NoReason・F7PlayerTurn、A1 1→7 / A0 0→1 / A1 7→8 / 追加研究(A) +4 / 領有確定(A)→選択 [A1@8] / 報酬選択(A) 8#0・手番終了完遂（固定フィクスチャと同一） |
| f7-witness-W7-02 | F7 | witness | not_W7_02_multiRuinsQueue | 違反 | OK | 12 | 38.8秒（38826ms） | 1067 | 754 | 12 | 281 | 反例12状態（f7_witnesses_main・BOARD_2X6_F5・選択あり・霧あり）、T2 Finished/EconomicVictory・F7GameOver、A1 1→7 / A0 0→1 / 手番終了(A) / 手番終了(B) / A1 7→8 / A0 1→7 / A1 8→3 / A0 7→8 / 領有確定(A)→選択 [A0@8, A1@3] / 報酬選択(A) 8#0 / 報酬選択(A) 3#0・手番終了完遂（固定フィクスチャと同一） |
| f7-witness-W7-03 | F7 | witness | not_W7_03_phaseHidden | 違反 | OK | 12 | 37.0秒（36979ms） | 13 | 11 | 4 | 5 | 反例4状態（f7_witnesses_main・BOARD_2X6_F5・選択あり・霧あり）、T1 Playing/NoReason・F7RuinsRewardChoice、A1 1→7 / A1 7→8 / 領有確定(A)→選択 [A1@8]（固定フィクスチャと同一） |
| f7-witness-W7-04 | F7 | witness | not_W7_04_capitalFallAfterChoice | 違反 | OK | 12 | 38.1秒（38143ms） | 43 | 34 | 7 | 12 | 反例7状態（f7_witnesses_fall・BOARD_F7_FALL・選択あり・霧あり）、T1 Finished/CapitalFall・F7GameOver、手番終了(A) / B0 4→3 / B1 7→1 / B1 1→0 / 領有確定(B)→選択 [B0@3] / 報酬選択(B) 3#0・手番終了完遂（固定フィクスチャと同一） |
| f7-witness-W7-05 | F7 | witness | not_W7_05_immediateReward | 違反 | OK | 12 | 37.7秒（37735ms） | 9 | 8 | 4 | 3 | 反例4状態（f7_witnesses_nochoice・BOARD_2X6_F5・選択なし・霧あり）、T1 Playing/NoReason・F7PlayerTurn、A1 1→7 / A1 7→8 / 手番終了(A)・即時探索 8（固定フィクスチャと同一） |

## Witness ITF

| Witness | 状態数 | SHA-256 | ファイル |
|---|---|---|---|
| W7-01 | 7 | e884c68407e8b3556f360458098c7ae47de0f0919051192ecb8ca8260e5c9091 | artifacts/m5c-witnesses/W7-01.itf.json |
| W7-02 | 12 | 3449ea148c38114e7a9821c617383cfa9c3b5387ceae690cd70435a57472dd3f | artifacts/m5c-witnesses/W7-02.itf.json |
| W7-03 | 4 | 3e58c944032bbb8348d61360a7b3696b7878dd88cb5e1a173f20bf62d7a60fa0 | artifacts/m5c-witnesses/W7-03.itf.json |
| W7-04 | 7 | e100f95891033633009d7dd58d96d0c32ce32b538f96feac3b5a83896ee8bc0d | artifacts/m5c-witnesses/W7-04.itf.json |
| W7-05 | 4 | c99ef52732a6eaa0b7f98e5de2bf99f5c6061348a12fd4e68a8f91296bdc50b5 | artifacts/m5c-witnesses/W7-05.itf.json |

## ステップ換算表（反例の長さ・検査の深さとゲームターン数）

1 Quint ステップは1操作（1歩移動・近接攻撃・長距離攻撃・施設建設・徴兵（出現／不発）・技術の解禁・追加研究・手番終了・遺跡の報酬選択・決着後の無変化）。
選択ありで未探索の遺跡を初回領有する手番終了は、① 領有確定だけの1ステップ（選択フェーズへ）になり、②〜⑧ は最後の報酬選択のステップで行う。
霧と観測の同期は各ステップの中で行う（霧だけのステップはない）。
盤面・「部隊（操作できる）」の数と名前・選択と霧の設定は、各モジュールの f7_machine の定数を .qnt から読み取った値です（scripts/m5c-checks.mjs の parseF7Instances）。

| 対象 | 盤面 | 部隊（操作できる） | 1手番の操作数（上限） | 1ゲームターン（A＋B） | 設定ターン | 選択・霧・候補数 | 検査の深さ |
|---|---|---|---|---|---|---|---|
| F7 f7_choice_move | BOARD_2X6_F5 | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜4 | 2〜8 | 2 | 選択あり・霧あり・候補 1 | TLC 全探索（深さ 16）、TLC 負例（反例の深さ 6・6・10・7・6・6） |
| F7 f7_choice_multi | BOARD_2X6_F5 | 2（A0・A1。徴兵なし、解禁なし、追加研究 A、会心なし） | A: 1〜12 / B: 1〜1 | 2〜13 | 2 | 選択あり・霧あり・候補 1 | TLC 全探索（深さ 20）、TLC 負例（反例の深さ 12・12） |
| F7 f7_capital_fall | BOARD_F7_FALL | 2（B0・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | A: 1〜1 / B: 1〜7 | 2〜8 | 2 | 選択あり・霧あり・候補 1 | TLC 全探索（深さ 15） |
| F7 f7_ruins_recapture | BOARD_2X6_F5 | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜4 | 2〜8 | 3 | 選択あり・霧あり・候補 1 | TLC 全探索（深さ 22） |
| F7 f7_no_choice | BOARD_2X6_F5 | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜3 | 2〜6 | 2 | 選択なし・霧あり・候補 1 | TLC 全探索（深さ 14） |
| F7 f7_no_fog | BOARD_2X6_F5 | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜4 | 2〜8 | 2 | 選択あり・霧なし・候補 1 | TLC 全探索（深さ 16） |
| F7 f7_mbt | BOARD_2X6_F5 | 6（A0・A1・A2・B0・B1・B2。徴兵 A/B、解禁 A/B: 戦闘・内政・中世・航海、追加研究 A/B（ファンブルあり）、会心あり） | 1〜18 | 2〜36 | 3 | 選択あり・霧あり・候補 1 | quint run --mbt（TLC 全探索はしない） |
| F7 f7_witnesses_main | BOARD_2X6_F5 | 2（A0・A1。徴兵なし、解禁なし、追加研究 A、会心なし） | A: 1〜12 / B: 1〜1 | 2〜13 | 3 | 選択あり・霧あり・候補 1 | 反例の長さ W7-01: 6ステップ、W7-02: 11ステップ、W7-03: 3ステップ |
| F7 f7_witnesses_fall | BOARD_F7_FALL | 2（B0・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | A: 1〜1 / B: 1〜7 | 2〜8 | 3 | 選択あり・霧あり・候補 1 | 反例の長さ W7-04: 6ステップ |
| F7 f7_witnesses_nochoice | BOARD_2X6_F5 | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜3 | 2〜6 | 3 | 選択なし・霧あり・候補 1 | 反例の長さ W7-05: 3ステップ |

## 検査の範囲

- TLC 全探索 6 本（f7_choice_move・f7_choice_multi・f7_capital_fall・f7_ruins_recapture・f7_no_choice・f7_no_fog）は、すべて allInvariants（P7-01 フェーズ排他・行動枠0、P7-02 キューの整合、
  P7-03 霧秘匿、P7-04 = F6 の全不変条件。コアは F5 の P5-01〜P5-11 の写し）と propF7Transitions（F5 の遷移規則・① 領有確定・中間と最後の報酬選択・
  選択ありの即時報酬の禁止・探索単調性・スナップショットの非漏洩・観測の非干渉（選択フェーズの観測を含む）・決着後の凍結）を検査する。
- TLC 負例 8 本。意図的バグ4種（stepF7LeaksPhaseToOpponent・stepF7AllowsOtherActionInChoice・stepF7DoubleRuinsReward・
  stepF7ConsumesSlotOnChoice）は、どれも時相性質 propF7Transitions 単独と、対応する P7 の不変条件単独の両方で違反になる。

## 制約・未検証の範囲

- F7 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。
- 候補プールは1種・候補数1（M5c-02）。choiceIndex の非決定は 0 だけで、候補3つ化・抽選（rngState の消費）は形式モデルの対象外（M5c のスコープ外）。
- 選択フェーズの間は ② 補給再計算と ③ 首都陥落を保留するので、P5-05（補給接続の閉包）と P5-09 の「進行中なら首都は落ちていない」は選択フェーズ中だけ検査しない
  （どちらも最後の報酬選択のステップで計算し直し、propF7Transitions の endOk が遷移として検査する）。
- 非干渉は1つの遷移の前後で検査する（F6 と同じ）: 進行中のまま、p の視界と見えるもの・p の経済・p の explored・p の選択フェーズの観測が変わらなければ observe(p) は変わらない。
  霧ありの相手側の選択フェーズの観測は常に正規化値なので、相手の遺跡踏破・保留・候補・報酬は、視界内の盤面の変化を除いて相手側へ漏れない。
- 首都陥落の順序は BOARD_F7_FALL（BOARD_2X6_F5 と同じグラフで初期の領有と配置だけを変えた盤面）で検査する。BOARD_2X6_F5 では首都陥落と遺跡踏破が
  同じ手番に重なるまでに 3 ターン以上・4 部隊以上の操作が要り、全探索の状態数が大きくなりすぎるため。
- 全探索していない組み合わせ: 3 部隊以上の移動と選択フェーズ、戦闘技術・内政・航海・徴兵と選択フェーズの同時発生、回復つきの候補（今回は回復0）。
  これらは f7_mbt（3T・全6部隊・全操作）のシミュレーション（allInvariants）と M5c-T03 の MBT 照合で補う。
- 設定は F7_MODEL_CONFIG（= F5_MODEL_CONFIG）と FOG_ENABLED・RUINS_CHOICE_ENABLED・RUINS_CANDIDATE_COUNT（既定 true・true・1）。
- Apalache サーバーは apalache-mc を経由せず同じ JVM 引数で java を直接起動し、java.io.tmpdir と子プロセスの TMPDIR をスイートの一時ディレクトリ（.tmp-m5c-suite-*/os-tmp）にする。
  スイート終了時に Apalache の JVM がないことを確かめてから一時ディレクトリごと削除し、OS の TMPDIR に SANY* を残さない（M4a-A01-S06。上の件数で確認）。
