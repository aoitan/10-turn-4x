# M5a 形式検証レポート（自動生成）

`node scripts/run-m5a-quint-suite.mjs` の出力です。手で編集しません。

- 開始: 2026-12-03T12:48:23.182Z
- 終了: 2026-12-03T13:03:47.269Z（検査の所要合計 15.0分（899378ms）、うち TLC 全探索・負例 10.9分（654889ms）、直列）
- 総合結果: **PASS**（検査 21/21、OS の TMPDIR の SANY* の増加 0 件、M1〜M4b の .qnt のハッシュ不一致 0 件、tests/regressions/itf/ .gitkeep のみ）
- Apalache の JVM: -Xmx8G（TLA+ 変換のサーバー）、TLC: tlc2.TLC を直接起動（-Xmx4G・workers 8。Witness は workers 1）
- OS の TMPDIR（/var/folders/sr/gyjtnpgs6lb8wc87qsm0jzp00000gn/T）の SANY*: スイート前 1124 件・後 1124 件・新規 0 件

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | openjdk version "21.0.13.1" 2026-11-17 LTS |
| Apalache | .tools/quint/apalache-dist-0.62.4/apalache/lib/apalache.jar |

## モデルの SHA-256（formal/ 以下の全 .qnt 18 本。M1〜M4b の 16 本は docs/handoffs/reports/m4b-verification.md の値と照合）

| ファイル | SHA-256 | m4b-verification.md との照合 |
|---|---|---|
| formal/f0_mvp_integrated.qnt | e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1 | 一致 |
| formal/f1_turn_movement.qnt | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 | 一致 |
| formal/f1_turn_types.qnt | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c | 一致 |
| formal/f1_turn_types_tests.qnt | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c | 一致 |
| formal/f2_road_supply.qnt | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db | 一致 |
| formal/f3_economy_turn.qnt | eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e | 一致 |
| formal/f4_domestic_combat.qnt | cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836 | 一致 |
| formal/f5_tech_ranged.qnt | 7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe | 一致 |
| formal/f6_hybrid_fog.qnt | 9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f | M5a で新規 |
| formal/poc_minimal.qnt | 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49 | 一致 |
| formal/toolchain-smoke.qnt | 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b | 一致 |
| formal/witnesses/f0_witnesses.qnt | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 | 一致 |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | 一致 |
| formal/witnesses/f2_witnesses.qnt | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a | 一致 |
| formal/witnesses/f3_witnesses.qnt | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb | 一致 |
| formal/witnesses/f4_witnesses.qnt | 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff | 一致 |
| formal/witnesses/f5_witnesses.qnt | dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95 | 一致 |
| formal/witnesses/f6_witnesses.qnt | 76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909 | M5a で新規 |

## 検査結果

「違反」が期待の行は、反例が見つかることが正しい結果です（tlc2.TLC の終了コードは不変条件違反12、時相性質違反13）。
所要は JVM 起動・TLA+ 変換を含む実測です。TLC はすべて、TLA+ 変換に使った Apalache サーバーの終了（close）と Apalache JVM の不在を確かめてから起動しました（各生ログ artifacts/m5a-suite/<ID>.log に記録）。

| ID | 系 | 種類 | 対象 | 期待 | 判定 | 終了コード | 所要 | TLC generated | TLC distinct | TLC深さ | TLC残り | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| f6-tlc-fog-move | F6 | tlc | 2T・A1/B1・移動と近接: P6-01〜P6-08（allInvariants）＋時相 propF6Transitions（P6-03・非干渉・F5 の遷移規則） | 成功 | OK | 0 | 38.3秒（38299ms） | 2947 | 2119 | 14 | 0 | — |
| f6-tlc-fog-redark | F6 | tlc | 3T・A1/B1・移動と近接（再暗転・敵の占領を伏せたスナップショット・再接近での更新）: allInvariants＋propF6Transitions | 成功 | OK | 0 | 1.6分（95062ms） | 78236 | 56219 | 20 | 0 | — |
| f6-tlc-fog-ranged | F6 | tlc | 2T・A1/B1・戦闘技術（長距離攻撃と1歩外の視認・視界外の首都の自動防衛）: allInvariants＋propF6Transitions | 成功 | OK | 0 | 59.2秒（59199ms） | 38209 | 23596 | 16 | 0 | — |
| f6-tlc-fog-economy | F6 | tlc | 2T・操作なし・全4技術の解禁（両勢力）・B の追加研究（経済の秘匿・科学勝利の全公開。ADR-M5a-01 で徴兵を分割）: allInvariants＋propF6Transitions | 成功 | OK | 0 | 50.7秒（50705ms） | 10006 | 4401 | 13 | 0 | — |
| f6-tlc-fog-misfire | F6 | tlc | 2T・操作なし・両勢力の徴兵不発（不発時の経済の秘匿。ADR-M5a-01 で f6_fog_economy から分割）: allInvariants＋propF6Transitions | 成功 | OK | 0 | 38.3秒（38294ms） | 744 | 481 | 22 | 0 | — |
| f6-tlc-no-fog | F6 | tlc | 2T・A1/B1・戦闘技術・霧なし（FOG_ENABLED = false の境界）: allInvariants＋propF6Transitions | 成功 | OK | 0 | 46.6秒（46576ms） | 38209 | 23596 | 16 | 0 | — |
| f6-tlc-neg-pass-reveals-p04 | F6 | tlc | invF6_P04（stepFogPassRevealsNeighbors: 通過中に周囲1マスまで開ける M5a-03 違反） | 違反 | OK | 12 | 36.3秒（36317ms） | 2 | 2 | 2 | 0 | — |
| f6-tlc-neg-pass-reveals-temporal | F6 | tlc | 時相 propF6Transitions 単独（stepFogPassRevealsNeighbors） | 違反 | OK | 13 | 35.8秒（35823ms） | 2 | 2 | 2 | 0 | — |
| f6-tlc-neg-leaks-snapshot-temporal | F6 | tlc | 時相 propF6Transitions 単独（stepFogLeaksSnapshot: 再暗転マスのスナップショットが視界外の変化を即時に漏らす D-10 違反。1状態の不変条件では見えない） | 違反 | OK | 13 | 34.4秒（34376ms） | 11 | 10 | 4 | 0 | — |
| f6-tlc-neg-leaks-hidden-unit-p05 | F6 | tlc | invF6_P05（stepFogLeaksHiddenUnit: 1歩外より遠い未視認の敵を観測に載せる M5a-03 違反） | 違反 | OK | 12 | 37.2秒（37181ms） | 2 | 2 | 2 | 0 | — |
| f6-tlc-neg-leaks-hidden-unit-temporal | F6 | tlc | 時相 propF6Transitions 単独（stepFogLeaksHiddenUnit） | 違反 | OK | 13 | 35.7秒（35652ms） | 2 | 2 | 2 | 0 | — |
| f6-tlc-neg-leaks-economy-p06 | F6 | tlc | invF6_P06（stepFogLeaksEconomy: 進行中に相手の経済・VP を漏らす M5a-05 違反） | 違反 | OK | 12 | 36.5秒（36517ms） | 2 | 2 | 2 | 0 | — |
| f6-tlc-neg-leaks-economy-temporal | F6 | tlc | 時相 propF6Transitions 単独（stepFogLeaksEconomy） | 違反 | OK | 13 | 37.4秒（37427ms） | 2 | 2 | 2 | 0 | — |
| f6-tlc-neg-stays-hidden-p08 | F6 | tlc | invF6_P08（stepFogStaysHiddenAfterFinish: 決着しても霧を全公開しない M5a-05 違反） | 違反 | OK | 12 | 36.3秒（36316ms） | 251 | 230 | 9 | 129 | — |
| f6-tlc-neg-stays-hidden-temporal | F6 | tlc | 時相 propF6Transitions 単独（stepFogStaysHiddenAfterFinish） | 違反 | OK | 13 | 37.1秒（37145ms） | 246 | 224 | 8 | 129 | — |
| f6-witness-W6-01 | F6 | witness | not_W6_01_passThenEndReveal | 違反 | OK | 12 | 39.9秒（39866ms） | 9 | 8 | 4 | 3 | 反例4状態（f6_witnesses_fog・霧あり）、T1 Playing/NoReason、探索済み A[0,1,2,3,6,7,8,9,11]・B[0,4,5,9,10,11]、A1 1→7 / A1 7→8 / 手番終了(A)（固定フィクスチャを更新） |
| f6-witness-W6-02 | F6 | witness | not_W6_02_redarkenStaleRefresh | 違反 | OK | 12 | 41.3秒（41284ms） | 1976 | 1728 | 13 | 489 | 反例13状態（f6_witnesses_fog・霧あり）、T3 Finished/VpVictory、探索済み A[0,1,2,3,4,5,6,7,8,9,10,11]・B[0,1,2,3,4,5,6,7,8,9,10,11]、A1 1→7 / A1 7→8 / 手番終了(A) / B1 10→4 / B1 4→3 / 手番終了(B) / 手番終了(A) / B1 3→4 / 手番終了(B) / A1 8→3 / 手番終了(A) / 手番終了(B)（固定フィクスチャを更新） |
| f6-witness-W6-03 | F6 | witness | not_W6_03_unitSightRanged | 違反 | OK | 12 | 41.9秒（41868ms） | 614 | 499 | 8 | 277 | 反例8状態（f6_witnesses_fog・霧あり）、T2 Playing/NoReason、探索済み A[0,1,2,3,6,7,8,9,11]・B[0,4,5,9,10,11]、A1 1→7 / A1 7→8 / 手番終了(A) / 解禁(B) Combat / 射撃 B1@10→8（3） / 手番終了(B) / A1 8→7（固定フィクスチャを更新） |
| f6-witness-W6-04 | F6 | witness | not_W6_04_hiddenEconomy | 違反 | OK | 12 | 39.4秒（39400ms） | 7 | 7 | 3 | 4 | 反例3状態（f6_witnesses_fog・霧あり）、T1 Playing/NoReason、探索済み A[0,1,2,6,7,11]・B[0,4,5,9,10,11]、解禁(A) Combat / 追加研究(A) +4（固定フィクスチャを更新） |
| f6-witness-W6-05 | F6 | witness | not_W6_05_finishReveal | 違反 | OK | 12 | 43.6秒（43640ms） | 1939 | 1500 | 8 | 938 | 反例8状態（f6_witnesses_fog・霧あり）、T2 Finished/ScienceVictory、探索済み A[0,1,2,3,4,5,6,7,8,9,10,11]・B[0,1,2,3,4,5,6,7,8,9,10,11]、解禁(A) Combat / 追加研究(A) +4 / 解禁(A) Navigation / 手番終了(A) / 手番終了(B) / 追加研究(A) +4 / 解禁(A) Medieval・科学勝利（固定フィクスチャを更新） |
| f6-witness-W6-06 | F6 | witness | not_W6_06_noFogBoundary | 違反 | OK | 12 | 38.4秒（38431ms） | 2 | 2 | 2 | 0 | 反例2状態（f6_witnesses_nofog・霧なし）、T1 Playing/NoReason、探索済み A[0,1,2,3,4,5,6,7,8,9,10,11]・B[0,1,2,3,4,5,6,7,8,9,10,11]、追加研究(A) +4（固定フィクスチャを更新） |

## Witness ITF

| Witness | 状態数 | SHA-256 | ファイル |
|---|---|---|---|
| W6-01 | 4 | caab8a1b0244db20816bd07a51e64dc7d5510276fa2c650d38d5ddcf5ec3e141 | artifacts/m5a-witnesses/W6-01.itf.json |
| W6-02 | 13 | 8292a08c104e50117f7bb647693ec514e82f90c7120814dfcd8b813fcafa5c46 | artifacts/m5a-witnesses/W6-02.itf.json |
| W6-03 | 8 | aaaeaf4733be0c8cb0ddae7d6ad2812a9ac59b31b5647451d23baea045873482 | artifacts/m5a-witnesses/W6-03.itf.json |
| W6-04 | 3 | b58243e072a8ed70790fd4f2af9e037fd65d70d3a9dedc962694f0b97288857b | artifacts/m5a-witnesses/W6-04.itf.json |
| W6-05 | 8 | e89345dfad9800f855affe6830e2c75cfae28e24441482f0ed630655b51915a8 | artifacts/m5a-witnesses/W6-05.itf.json |
| W6-06 | 2 | d119bcaa53a0ed7a71c50767e2f9371ed5da6a87d569b45a834cbfd5aba23491 | artifacts/m5a-witnesses/W6-06.itf.json |

## ステップ換算表（反例の長さ・検査の深さとゲームターン数）

1 Quint ステップは1操作（1歩移動・近接攻撃・長距離攻撃・施設建設・徴兵（出現／不発）・技術の解禁・追加研究・手番終了・決着後の無変化）。
霧の同期は各操作・手番終了・決着と同じステップの中で行う（霧だけのステップはない）。
「部隊（操作できる）」の数と名前、霧の設定は、各モジュールの f6_machine の定数を .qnt から読み取った値です（scripts/m5a-checks.mjs の parseF6Instances）。

| 対象 | 部隊（操作できる） | 1手番の操作数（上限） | 1ゲームターン（A＋B） | 設定ターン | 霧（FOG_ENABLED・FOG_BUG） | 検査の深さ |
|---|---|---|---|---|---|---|
| F6 f6_fog_move | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜3 | 2〜6 | 2 | 霧あり・NoBug | TLC 全探索（深さ 14） |
| F6 f6_fog_redark | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜3 | 2〜6 | 3 | 霧あり・NoBug | TLC 全探索（深さ 20） |
| F6 f6_fog_ranged | 2（A1・B1。徴兵なし、解禁 A/B: 戦闘、追加研究なし、会心なし） | 1〜4 | 2〜8 | 2 | 霧あり・NoBug | TLC 全探索（深さ 16） |
| F6 f6_fog_economy | 0（操作なし。徴兵なし、解禁 A/B: 戦闘・内政・中世・航海、追加研究 B、会心なし） | A: 1〜5 / B: 1〜10 | 2〜15 | 2 | 霧あり・NoBug | TLC 全探索（深さ 13） |
| F6 f6_fog_misfire | 0（操作なし。徴兵 A/B、解禁なし、追加研究なし、会心なし） | 1〜6 | 2〜12 | 2 | 霧あり・NoBug | TLC 全探索（深さ 22） |
| F6 f6_no_fog | 2（A1・B1。徴兵なし、解禁 A/B: 戦闘、追加研究なし、会心なし） | 1〜4 | 2〜8 | 2 | 霧なし・NoBug | TLC 全探索（深さ 16） |
| F6 f6_neg_pass_reveals | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜3 | 2〜6 | 2 | 霧あり・PassRevealsNeighbors | TLC 負例（反例の深さ 2・2） |
| F6 f6_neg_leaks_snapshot | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜3 | 2〜6 | 2 | 霧あり・LeaksSnapshot | TLC 負例（反例の深さ 4） |
| F6 f6_neg_leaks_hidden_unit | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜3 | 2〜6 | 2 | 霧あり・LeaksHiddenUnit | TLC 負例（反例の深さ 2・2） |
| F6 f6_neg_leaks_economy | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜3 | 2〜6 | 2 | 霧あり・LeaksEconomy | TLC 負例（反例の深さ 2・2） |
| F6 f6_neg_stays_hidden | 2（A1・B1。徴兵なし、解禁なし、追加研究なし、会心なし） | 1〜3 | 2〜6 | 2 | 霧あり・StaysHiddenAfterFinish | TLC 負例（反例の深さ 9・8） |
| F6 f6_mbt | 6（A0・A1・A2・B0・B1・B2。徴兵 A/B、解禁 A/B: 戦闘・内政・中世・航海、追加研究 A/B（ファンブルあり）、会心あり） | 1〜16 | 2〜32 | 3 | 霧あり・NoBug | quint run --mbt（TLC 全探索はしない） |
| F6 f6_witnesses_fog | 2（A1・B1。徴兵なし、解禁 A/B: 戦闘・内政・中世・航海、追加研究 A/B、会心なし） | 1〜12 | 2〜24 | 3 | 霧あり・NoBug | 反例の長さ W6-01: 3ステップ、W6-02: 12ステップ、W6-03: 7ステップ、W6-04: 2ステップ、W6-05: 7ステップ |
| F6 f6_witnesses_nofog | 2（A1・B1。徴兵なし、解禁 A/B: 戦闘・内政・中世・航海、追加研究 A/B、会心なし） | 1〜12 | 2〜24 | 3 | 霧なし・NoBug | 反例の長さ W6-06: 1ステップ |

## 検査の範囲

- TLC 全探索 6 本（f6_fog_move・f6_fog_redark・f6_fog_ranged・f6_fog_economy・f6_fog_misfire・f6_no_fog）は、すべて allInvariants（P6-01・P6-02・P6-04〜P6-08。P6-07 は F5 の P5-01〜P5-11）と
  propF6Transitions（P6-03 探索単調性・スナップショットの非漏洩・観測の非干渉・決着後の霧の凍結と、F5 の遷移規則 transitionOk）を検査する。
- TLC 負例 9 本。霧の壊れたステップ5種（stepFogPassRevealsNeighbors・stepFogLeaksSnapshot・stepFogLeaksHiddenUnit・stepFogLeaksEconomy・
  stepFogStaysHiddenAfterFinish）は、どれも時相性質 propF6Transitions 単独で違反になる（M4b-A01 S02 の教訓）。不変条件で見える4種は対応する P6 の
  不変条件単独でも違反になる。stepFogLeaksSnapshot は、漏れた値も1状態としては「ありうる値」なので時相性質だけが検出する
  （f6_neg_leaks_snapshot の run テスト snapshotLeakPassesInvariantsTest が、不変条件を通ることを示す）。

## 制約・未検証の範囲

- F6 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。
- 非干渉（P6-06）は2つの実行を比べるハイパー性質だが、TLC では1つの遷移の前後で検査する: 進行中のまま、p の視界とその上のマス・
  p の部隊と p から見える部隊・p の経済（霧なしなら相手の経済も）・p の explored が変わらなければ observe(p) は変わらない。
  視界の外での変化が後の観測に漏れないことは、再暗転マスのスナップショットを遷移前のまま保つ条件（同じ時相性質）と P6-02 の組で担保する。
- 霧の規則の全探索は目的別のインスタンスに分ける（ADR-M4a-01 と同じ方針）。全探索していない組み合わせ: 3 部隊以上の移動と霧、
  戦闘と内政・航海・追加研究の同時発生、3T 以上の長距離戦、航海技術の海の部隊の視界（海は領有しないので部隊だけが視界源になる）、
  徴兵で出現した部隊の視界。これらは f6_mbt（3T・全6部隊・全操作）のシミュレーション（allInvariants）と M5a-T03 の MBT 照合で補う。
- VP 内訳（vpBreakdown）は進行中はコアでも NoVp なので、秘匿の負例（stepFogLeaksEconomy）が実際に漏らすのは資金・科学・補給接続・遺跡探索数。
- 観測射影に技術（techs・techFirstUnlockedTurn）・撃破数・ターン・手番は含めない（M5a-05 で公開情報。M5a-T02a の PlayerObservation で扱う）。
- 設定は F6_MODEL_CONFIG（= F5_MODEL_CONFIG）と FOG_ENABLED（既定 true）。M5a 既定値との換算は docs/handoffs/tasks/M5a-T01-report.md。
- Apalache サーバーは apalache-mc を経由せず同じ JVM 引数で java を直接起動し、java.io.tmpdir と子プロセスの TMPDIR をスイートの一時ディレクトリ（.tmp-m5a-suite-*/os-tmp）にする。
  スイート終了時に Apalache の JVM がないことを確かめてから一時ディレクトリごと削除し、OS の TMPDIR に SANY* を残さない（M4a-A01-S06。上の件数で確認）。
