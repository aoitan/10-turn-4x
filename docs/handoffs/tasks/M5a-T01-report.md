# M5a-T01 完了報告：形式モデル F6（ハイブリッド霧・観測射影）・Witness W6-01〜W6-06・M5a スイート

- 実施日: 2026-12-03
- 担当: Claude Code（Opus 5.5）
- ブランチ: main（push はしていない）
- 結果: **完了**。
  - node scripts/run-m5a-quint-suite.mjs は **21/21 件が期待どおり**（TLC 全探索6・TLC 負例9・Witness 6、直列で合計 15.0 分、うち TLC 全探索・負例 10.9 分）。
  - OS の TMPDIR の SANY* は前後とも 1124 件で、**新規 0 件**。
  - docs/handoffs/reports/m5a-verification.md を自動生成した。
- 既存 16 本（M1〜M4b）の .qnt は変えていない。
  - shasum -a 256 の値は docs/handoffs/reports/m4b-verification.md の表と 16 本すべて一致。スイートの照合でも不一致 0 件。
- tests/regressions/itf/ は .gitkeep のみ。
- 終了コード 0 を確認したもの: npm run typecheck、formal:typecheck:f6、formal:test:f6、formal:simulate:f6、quint:verify:m5a、quint:check、npm test（vitest 59 ファイル・1975 件）、npm run build。

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| formal/f6_hybrid_fog.qnt | 新規。f6_types（可視性3段階・観測の型・HIDDEN_*・視界と観測射影の純粋関数・F6_MODEL_CONFIG）、f6_machine（F5 の遷移を写し、霧の1次変数 explored・snapshots・observation を加えた機械。P6-01〜P6-08 の不変条件、時相 propF6Transitions、FOG_BUG による負例5種）、インスタンス12（f6_mbt、TLC 全探索6、負例5） |
| formal/witnesses/f6_witnesses.qnt | 新規。W6-01〜W6-06 の否定の不変条件とガイド付き step、正例・負例の run テスト。インスタンス f6_witnesses_fog・f6_witnesses_nofog |
| scripts/f6-hybrid-fog-witness.mjs | 新規。独立チェッカー。補助変数を読まず1次変数だけから霧と観測を計算し直し、W6-01〜W6-06 の正例を受理し、偽造を拒否する |
| scripts/m5a-checks.mjs | 新規。検査一覧21件、.qnt の定数を読む parseF6Instances、換算表 renderM5aStepTable、既存 16 本の一覧 |
| scripts/run-m5a-quint-suite.mjs | 新規。formal-checks.mjs の直列フローで実行し、レポートを生成。SANY* の増加、既存 16 本の SHA-256、tests/regressions/itf/ を確かめ、どれかが崩れれば終了コード1 |
| scripts/tlc-trace-to-itf.mjs | convertF6TlcTraceToItf（24変数）を追記。既存の変換器は変えていない |
| tests/unit/f6-hybrid-fog-witness.test.ts・tests/unit/helpers/f6-itf-builder.ts | 新規（§6） |
| tests/mbt/fixtures/m5a-witnesses/W6-01..06.itf.json | TLC の最短反例の固定フィクスチャ（スイートが artifacts/m5a-witnesses と同期） |
| docs/handoffs/reports/m5a-verification.md | スイートの自動生成レポート |
| package.json | formal:typecheck:f6・formal:test:f6・formal:simulate:f6・quint:verify:m5a を追加し、quint:check に f6 を連結 |

F6_MODEL_CONFIG は F5_MODEL_CONFIG と同じ値（初期資金4、施設・徴兵の費用4、行動枠の閾値 6・12 など）。盤面は BOARD_2X6_F5 をそのまま使う。

## 2. ADR-M5a-01: 経済インスタンスの分割

### 背景（実測）

- 前回の実行で、f6-tlc-fog-economy（RECRUITERS = PLAYERS、UNLOCKERS = PLAYERS、UNLOCKABLE = TECH_IDS、RESEARCHERS = PLAYERS、MAX_TURNS = 2）は 12 分を超えても収束しなかった。
- 解禁4技術、両勢力の追加研究、徴兵の不発が手番ごとに掛け合わさり、行動枠（最大5）の使い道の組合せが爆発したと見ている（原因の分解は測っていない）。

### 決定

1. f6_fog_economy を RECRUITERS = Set()、UNLOCKERS = PLAYERS、UNLOCKABLE = TECH_IDS、RESEARCHERS = Set("B")、MAX_TURNS = 2 に絞る。
   - 両勢力の解禁と、B の追加研究による相手経済の秘匿を検査する。
   - 中世の科学勝利で決着したときの全公開も検査する。この設定でも科学勝利に届くことを quint run で確認した（victoryReason != ScienceVictory の違反が見つかる）。
2. 徴兵不発時の秘匿を確かめるため、f6_fog_misfire（RECRUITERS = PLAYERS、UNLOCKERS = Set()、UNLOCKABLE = Set()、RESEARCHERS = Set()、MAX_TURNS = 2）を新設する。
   - scripts/m5a-checks.mjs に f6-tlc-fog-misfire として追加した。
3. 複合の組合せは全探索しない。次の2つで担保する。
   - f6_mbt の quint run --mbt（3T・全6部隊・全操作・会心とファンブルあり）
   - M5a-T03 の検証
   - 対象の組合せは、同じ手番での徴兵＋A の追加研究＋解禁など。

### 結果（実測）

| インスタンス | distinct | 生成 | 深さ | 所要 |
|---|---:|---:|---:|---|
| f6_fog_economy（分割前） | — | — | — | 12 分超で未収束（打ち切り） |
| f6_fog_economy（分割後） | 4401 | 10006 | 13 | 50.7 秒 |
| f6_fog_misfire（新設） | 481 | 744 | 22 | 38.3 秒 |

所要には、TLA+ 変換と JVM 起動の約 35 秒が含まれる。状態数2の負例でも 35〜37 秒かかっている。

### 制約

- 「A の追加研究」と「両勢力の徴兵不発」は、霧ありの TLC 全探索では個別にしか通らない。
  - A の追加研究の秘匿は W6-04（TLC の最短反例）と f6_mbt で見ている。
- 同じ手番に解禁・追加研究・徴兵を混ぜたときの非干渉は、全探索の保証がない。

## 3. 引き継ぎ中に直した点: 観測漏れの負例を「壊れたステップ」に限定

- 初回の実行で、f6-tlc-neg-leaks-hidden-unit-p05 が NG になった。
  - TLC は違反（終了コード12）を返したが、判定は「TLC の結果が violation でした」だった。
  - 原因: FOG_BUG = LeaksHiddenUnit の漏れが初期状態の観測にも入っていた。
  - 初期状態で違反すると、TLC は「states generated, distinct states found, states left on queue」の行を出さない。そのため quint-output.mjs の parseTlcStats が統計を読めず、判定が NG になった。
  - LeaksEconomy も同じ構造だった。
- 対処: fogStepOf に引数 inStep を足した。
  - 初期状態（fogInit）では false にし、観測の漏れ（LeaksHiddenUnit・LeaksEconomy）を入れない。
  - 負例はどれも「壊れたステップ」（stepFog…）なので、初期状態は正しく、反例の深さは2になる。
  - M1〜M4b でも共有している quint-output.mjs は変えていない。
- TDD の順序:
  1. run テストを先に変えた。対象は hiddenUnitLeakIsRejectedTest と economyLeakIsRejectedTest。
     - 新しい期待: 初期状態は漏れず不変条件を満たし、EndPlayerTurn の後に漏れて不変条件違反になる。
  2. 赤（Expect condition does not hold true）を確認した。
  3. モデルを直して緑を確認した。
- 直した後の深さは、P05・P06 と時相単独のどれも2。

## 4. 検証結果（TLC 状態数・深さ・所要。m5a-verification.md より）

| ID | 期待 | 結果 | distinct | 深さ | 所要 |
|---|---|---|---:|---:|---|
| f6-tlc-fog-move | 成功 | OK | 2119 | 14 | 38.3 秒 |
| f6-tlc-fog-redark | 成功 | OK | 56219 | 20 | 95.1 秒 |
| f6-tlc-fog-ranged | 成功 | OK | 23596 | 16 | 59.2 秒 |
| f6-tlc-fog-economy | 成功 | OK | 4401 | 13 | 50.7 秒 |
| f6-tlc-fog-misfire | 成功 | OK | 481 | 22 | 38.3 秒 |
| f6-tlc-no-fog | 成功 | OK | 23596 | 16 | 46.6 秒 |
| f6-tlc-neg-pass-reveals-p04 / -temporal | 違反 | OK（12 / 13） | 2 / 2 | 2 / 2 | 36.3 / 35.8 秒 |
| f6-tlc-neg-leaks-snapshot-temporal | 違反 | OK（13） | 10 | 4 | 34.4 秒 |
| f6-tlc-neg-leaks-hidden-unit-p05 / -temporal | 違反 | OK（12 / 13） | 2 / 2 | 2 / 2 | 37.2 / 35.7 秒 |
| f6-tlc-neg-leaks-economy-p06 / -temporal | 違反 | OK（12 / 13） | 2 / 2 | 2 / 2 | 36.5 / 37.4 秒 |
| f6-tlc-neg-stays-hidden-p08 / -temporal | 違反 | OK（12 / 13） | 230 / 224 | 9 / 8 | 36.3 / 37.1 秒 |
| f6-witness-W6-01 | 違反 | OK | 8 | 4 | 39.9 秒 |
| f6-witness-W6-02 | 違反 | OK | 1728 | 13 | 41.3 秒 |
| f6-witness-W6-03 | 違反 | OK | 499 | 8 | 41.9 秒 |
| f6-witness-W6-04 | 違反 | OK | 7 | 3 | 39.4 秒 |
| f6-witness-W6-05 | 違反 | OK | 1500 | 8 | 43.6 秒 |
| f6-witness-W6-06 | 違反 | OK | 2 | 2 | 38.4 秒 |

- 霧の負例5種は、どれも時相 propF6Transitions 単独で違反になった（M4b-A01 S02 の教訓）。
- 不変条件でも見える4種は、対応する P6 の不変条件単独でも違反になった。
- 再暗転スナップショットの漏れは、1状態としては「ありうる値」なので、時相性質だけで検出する。
- スイート全体: npm run quint:verify:m5a は実時間 15 分 24 秒、終了コード 0。

## 5. M5a-T02a への引き継ぎ事項

- TS 側の霧と観測射影は、f6_types の純粋関数に合わせる。
  - 視界: 自領と隣接1マス、未移動の部隊の位置と隣接1マス、移動済みの部隊は通過マス自身だけ。
  - unitSight: 視界と1歩外。
  - スナップショット: 視界内で上書きし、視界外は保持する。
  - 秘匿: 霧ありの進行中は、相手の資金・科学・接続・遺跡数・VP を伏せる。
  - 決着: 全公開する。
- 初期探索: 両首都を探索済みの起点にする。相手首都は Explored で、そこを起点にした1歩外の敵視認はしない。
- 固定フィクスチャ tests/mbt/fixtures/m5a-witnesses/W6-01〜06 は、TS 側の MBT 再生の入力に使える。
- ADR-M5a-01 で全探索から外した複合組合せ（同一手番の解禁・両勢力の追加研究・徴兵の混在）は、M5a-T03 で TS 側の MBT と性質テストで重点的に確かめる。
- 負例の FOG_BUG（LeaksHiddenUnit・LeaksEconomy）は、遷移でだけ有効になる（§3）。TS 側の変異テストで同じ壊れ方を作るときも、遷移の後に漏らす形にすると比較しやすい。

## 6. 追加・更新したテスト

### tests/unit/f6-hybrid-fog-witness.test.ts（57件。うち it.each 展開を含む）

- witnessListTest、variableSetTest、initialFogTest、noFogInitialTest、passRuleTest、instanceMatchesModelTest、unknownWitnessTest
- classifyMoveEndTest、classifyRangedTest、instanceRestrictionTest、auxiliaryIgnoredTest、mbtKeysAllowedTest
- positiveTest（W6-01〜W6-06 の正例、it.each）
- 負例: w01NoEndTest、w02NoCaptureTest、w03NoLeaveTest、w04NoUnlockTest、w05VpFinishTest、w06FogInstanceTest
- 偽造の拒否: passRevealForgedTest、exploredPassForgedTest、snapshotLeakForgedTest、hiddenUnitLeakForgedTest、economyLeakForgedTest、finishHiddenForgedTest、exploredShrinkForgedTest、coreRuleForgedTest、initialStateForgedTest
- 厳格デコード: duplicateKeyTest、missingVariableTest、extraFieldTest、unknownVisibilityTagTest
- フィクスチャ: fixtureTest（W6-01〜W6-06、it.each）、fixtureSyncTest
- 生テキストと変換器: rawTextAcceptTest、rawDuplicateTurnTest、convertRejectsUnknownVarTest、convertRejectsMissingFogVarTest
- スイート一覧: suiteListTest（今回、TLC 全探索6本へ更新）、suiteWitnessTest、suiteTemporalAloneTest、suiteInvariantNegativeTest、suiteCountTest（今回、21項目へ更新）、economySplitTest（今回追加。ADR-M5a-01 の分割と f6-tlc-fog-misfire の登録）、existingQntListTest、stepTableTest、packageScriptsTest

### formal/f6_hybrid_fog.qnt の run テスト（21件）

- f6_mbt: visibilityRulesTest、initialFogTest、passThenEndTest、redarkenTest、unitSightTest、economyHiddenTest、finishRevealTest、turnLimitRevealTest、turnLimitTest
- f6_fog_move・f6_fog_redark: turnLimitTest
- f6_fog_ranged: rangedVisibleTest
- f6_fog_economy: researchHiddenTest（今回追加）
- f6_fog_misfire: misfireHiddenTest（今回、f6_fog_economy から移設）
- f6_no_fog: noFogTest
- 負例のインスタンス:
  - passRevealIsRejectedTest
  - snapshotLeakPassesInvariantsTest
  - hiddenUnitLeakIsRejectedTest（今回更新。初期状態は漏れず、1ステップ後に漏れる）
  - economyLeakIsRejectedTest（今回更新。同上）
  - staysHiddenIsRejectedTest

### formal/witnesses/f6_witnesses.qnt の run テスト（11件）

- w01Test、w01AlreadyVisibleNegativeTest
- w02Test、w02NoCaptureNegativeTest
- w03Test、w03StaysNegativeTest
- w04Test、w04ResearchOnlyNegativeTest
- w05Test、w05VpNegativeTest
- w06Test
