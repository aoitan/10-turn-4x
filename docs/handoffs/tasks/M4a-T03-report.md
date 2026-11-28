# M4a-T03 完了報告：F4 MBT リプレイ照合・Witness 照合・ミューテーションテスト

- 実施日: 2026-11-29
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。`npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run mbt:f4:fresh && npm run build` はすべて終了コード0（§4）。
  `formal/` 配下の `.qnt` と `src/` は変えていない。`tests/regressions/itf/` は `.gitkeep` だけ。
- TS コア（`src/core/`）と形式モデルの不一致は見つからなかった（§3）。

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| `scripts/generate-f4-traces.mjs` | 新規。固定シードの `f4_mbt` 50本（`artifacts/m4a-traces`、シード 20261129）と、戦闘・決着の補完51本（`artifacts/m4a-combat-traces`、シード 20261130）を生成する。`--fresh` で毎回変わるシード（`F4_SEED` で指定可）の `f4_mbt` 50本（`artifacts/m4a-fresh-traces`）を加える。どの出力先にも `seed.json` を残す |
| `tests/mbt/models/f4_combat_mbt.qnt` | 新規。戦闘補完用のモジュール。`formal/f4_domestic_combat.qnt` を変えずに `f4_machine` を import し、ガイド付き step を定義する（§2） |
| `tests/mbt/f4-model.ts` | 新規。TS 側の `BOARD_2X6_F4`（BoardPreset）、`F4_MODEL_CONFIG` の換算（`F4_MODEL_RULE_OVERRIDES`・`f4RuleConfig`）、照合するインスタンスの定数、`.qnt` ソースから定数を読む小さなパーサー |
| `tests/mbt/f4-state-projection.ts` | 新規。観測16項目の射影と、イベントから組み立てる要約。未配置の予備（`deployed = false`）は TS の `units` に無い状態として写す。配置済みは `units[id]` として写す |
| `tests/mbt/f4-replay-runner.ts` | 新規。F4 の再生（§2）。会心は1回の `attackUnit` だけ `critRatePercent` を 100 / 0 に差し替える。回帰 ITF と差分 JSON の保存も行う |
| `tests/mbt/f4-coverage.ts` | 新規。照合で起きた事象の集計（空振りの防止） |
| `tests/mbt/f4-witness-set.ts` | 新規。W4-01〜W4-08 一式の受入条件（8本ちょうど・独立チェッカーで事象を確認・TS と全ステップ一致） |
| `tests/mbt/helpers/f4-engine-mutations.ts` | 新規。M4a の規則を壊したエンジン24種 |
| `tests/mbt/f4-model.test.ts`・`tests/mbt/f4-conformance.test.ts` | 新規。§5 |
| `scripts/f4-domestic-witness.mjs` | `F4_INSTANCES` に `f4_combat_mbt`（3T・全部隊・徴兵なし・会心あり）を1件だけ追加。規則の実装は変えていない |
| `package.json` | `mbt:f4:traces`・`mbt:f4:fresh` を追加。`pretest` の末尾に `npm run mbt:f4:traces` を連結 |

## 2. 照合の仕組み

- **毎ステップ比べるもの（完全一致）**:
  1. 観測16項目。`turn`・`activePlayer`・`phase`・`remainingSlots`・`maxSlotsThisTurn`・`status`・`winner`・`victoryReason`・`units`・`tiles`・`treasury`・`science`・`connectedTiles`・`defeatedEnemyCount`・`exploredRuinsCount`・`vpBreakdown`。部隊は9項目（位置・HP・移動力・行動済み・移動済み・訪問・手番開始位置・newlyRecruited と、units への有無で表す deployed）。タイルは8項目（所有・通行回数・道路・収穫・遺跡探索済み・施設3種）
  2. `lastAction` の要約。種別・勢力・部隊・出発マス・目標マス・施設・徴兵の結果・会心・与ダメージ・被ダメージ・撃破・領有・先着・安定生産（接続・飛び地）・回復・遺跡探索・防衛施設の破壊を、TS のイベントから組み立てた値と比べる。攻撃前の写し（`preAttacker` など）は1つ前の状態と照合する
  3. **許可される操作の集合**。PLOTTABLE の部隊の移動・攻撃・建設、RECRUITERS の徴兵、手番終了について、TS が受け付ける操作を独立チェッカーの `f4Successors` が列挙する操作と比べる。移動後の建設のように、拒否すべき操作を受け付けてしまう誤りは、受け付けた操作の結果を比べるだけでは見つからない。そのため、この比較を加えた
- **予備の有界化**: モデルは1陣営3体の ID 枠である。予備を使い切った後に空きマスがある状況の徴兵は、モデルに無いので許可集合の比較から外した。TS は A3 以降を出せる。
- **操作の決め方**: `--mbt` は `mbt::actionTaken`・`mbt::nondetPicks`（id・dst・target・crit・kind）から決める。TLC の Witness は独立チェッカーの `classifyF4Transitions` で逆算する。会心の有無で結果が同じ攻撃は、`lastAction.crit` を使う。
- **会心**: `createRuleConfig({ ...config, critRatePercent: crit ? 100 : 0 })` にした状態で、通常の `attackUnit` を呼ぶ。結果の状態の `config` は元に戻す。`src/core/` にテスト用の分岐は入れていない。
- **戦闘・決着の補完（`tests/mbt/models/f4_combat_mbt.qnt`）**:
  - 実測した問題: `f4_mbt` の素のランダム実行では、nondet の「部隊 × 全マス」がほとんど外れ、手番終了ばかりが選ばれる。固定シードの50本では、攻撃が1回（会心あり）だけだった。指示書が挙げた `f4_two_turns` も30本で攻撃1回、首都陥落と Draw は0本だった。
  - 対処: 機械の操作（`stepMoveWith`・`meleeAttackWith`・`buildWith`・`EndPlayerTurn`・`stayFinished`）をそのまま使い、nondet の値域だけを、その状態で実行できる引数に絞った step を3つ定義した。
    - `combatStep`（30本）: 移動・攻撃・防衛施設の建設。手番終了は、動けず攻撃もできないときだけ
    - `rushStep`（20本）: 相手首都へ近づく移動と攻撃だけ
    - `idleStep`（1本）: 手番終了だけ。3T 末に同点で Draw
  - どれも `f4_machine` の step の部分関係なので、トレースは同じ定数の機械で到達できる。`--invariant=allInvariants` を付けて生成している。

## 3. 照合結果

| 対象 | 本数 | 結果 |
|---|---:|---|
| 固定シード `f4_mbt`（20261129、40ステップ） | 50 | 全ステップ一致（重複なし） |
| 戦闘・決着の補完（20261130） | 51 | 全ステップ一致 |
| 新規シード `f4_mbt`（`mbt:f4:fresh`、シード 368832542） | 50 | 全ステップ一致 |
| Witness W4-01〜W4-08（固定フィクスチャ・生成版） | 8＋8 | 全ステップ一致。独立チェッカーでも事象を確認 |

固定セット（`f4_mbt` 50本・補完51本・Witness 8本、合計4203ステップ）で起きた事象の本数を示す。
- 攻撃: 攻撃48、会心あり33、会心なし34、丘+1 16、森-1 17、防衛施設-1 11、防衛施設で最低1 2、撃破進入27、反撃撃破16、防衛施設の破壊2
- 内政: 建設78、経済施設の生産22、科学施設の生産26、徴兵の出現32、不発37、行動枠の閾値増加107、遺跡の探索77、資源の資金・科学108、首都の科学108、飛び地の安定生産15、自動回復46
- 決着: VpVictory 55、EconomicVictory 45、CapitalFall 1、DrawResult 1

固定シードの `f4_mbt` と補完トレースだけでも、移動・攻撃・会心あり/なし・建設・徴兵・不発・遺跡・4種の決着が起きる（f4PinnedCoverageTest）。

**ミュータント（24種、すべて検出し、回帰 ITF と差分 JSON の保存を確認）**

- 施設: buildAfterMoveAllowed（許可集合）、buildSameFacilityTwice（許可集合）、facilityCostNotCharged、defenseSurvivesCapture、economicDestroyedOnCapture、vpIgnoresFacilities
- 遺跡・資源・科学: doubleRuinsExplore、ruinsNoBonus、capitalScienceMissing、enclaveFullIncome、resourceNoScience
- 徴兵: recruitActsSameTurn、recruitChargesOnMisfire、recruitAddsTraffic、recruitedFlagNotCleared
- 行動枠: slotsUpdateMidTurn、slotBonusIgnored
- 戦闘: hillBonusOnMovedUnit、hillIgnored、forestIgnored、defenseFacilityIgnored、defenseAllowsZeroDamage、critOnCounterAttack、critIgnored

ミュータントの回帰ファイルは一時ディレクトリへ保存し、テストの後に消す。クリーンな実行の後、`tests/regressions/itf/` は `.gitkeep` だけである（f4RegressionDirCleanTest）。

## 4. 完了条件の確認

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | 終了コード0 |
| `npm run quint:check` | 終了コード0 |
| `npm test`（pretest で `mbt:f4:traces` を含む） | 終了コード0（vitest 46ファイル・1409件） |
| `npm run mbt:fresh` | 終了コード0 |
| `npm run mbt:f4:fresh` | 終了コード0（新規シード 368832542、f4-conformance 204件） |
| `npm run build` | 終了コード0 |

`git diff --stat -- formal src` は空。`ls -a tests/regressions/itf` の結果は `.gitkeep` だけ。

## 5. 追加テスト（TDD: Red → Green）

Red は実装前に確かめた。`npx vitest run tests/mbt/f4-model.test.ts tests/mbt/f4-conformance.test.ts` は、`f4-replay-runner.ts`・`f4-state-projection.ts` などが未作成のため、2ファイルとも失敗した（テスト0件）。その後に実装して Green にした。

- `tests/mbt/f4-model.test.ts`（17件）
  - ソースとの照合
    - f4BoardSourceTest: 辺21本・地形・陸の特徴・首都・初期領有・初期配置
    - f4UnitIdsSourceTest: 部隊 ID 枠と MAX_UNITS_PER_PLAYER、INITIAL_HP・ATK・MOVE_LIMIT・ROAD_THRESHOLD・OFF_BOARD
    - f4DefaultConfigSourceTest: F4_M4A_DEFAULT_CONFIG と DEFAULT_RULE_CONFIG（換算表の全40キー）
    - f4ModelConfigSourceTest: F4_MODEL_CONFIG の縮めた8項目と f4RuleConfig
    - f4InstanceSourceTest: 8インスタンスの MAX_TURNS・PLOTTABLE・RECRUITERS・ALLOW_CRIT・TRACK_SNAPSHOT・TRAFFIC_CAP・CFG・BOARD
  - 射影
    - f4InitialProjectionTest: 初期状態の一致と、予備が units に出ないこと
    - f4RecruitProjectionTest: 徴兵した A2 の出現と newlyRecruited
    - f4ProjectionStrictTest: 枠外の A3・施設の重複・知らない項目の拒否
    - f4NextUnitSeqTest: nextUnitSeq と配置済み部隊数の整合
  - 会心
    - f4CritAdapterTest: crit の true / false でダメージが 3 / 2 になること、config を元に戻すこと
- `tests/mbt/f4-conformance.test.ts`（154件。F4_FRESH=1 のときは新規50本を加えて204件）
  - f4TraceSetTest・f4MbtConformanceTest（固定50本、`F4_FRESH=1` のとき新規50本も）
  - f4CombatTraceSetTest・f4CombatConformanceTest（補完51本）
  - Witness
    - f4WitnessFixtureSetTest・f4WitnessSetAcceptanceTest・f4WitnessGeneratedSyncTest・f4WitnessConformanceTest（固定8本・生成8本）
    - 受入条件: f4WitnessMissingTest・f4WitnessEventMissingTest・f4WitnessSummaryForgedTest（W4-08 の lastAction.crit の偽装を TS 照合で拒否する）
  - 空振りの防止: f4CoverageTest（31事象）・f4PinnedCoverageTest
  - ミュータント: f4MutationCountTest・f4MutationDetectedTest（24種）・f4RegressionDirCleanTest

## 6. 制約・次回確認すること

- 許可集合のモデル側は、Quint ではなく独立チェッカー `scripts/f4-domestic-witness.mjs` の再実装である。
  M4a-T01 で確かめたのは、チェッカーの後続がモデルの全ステップを含むこと（モデル ⊆ チェッカー）である。逆向きは、今回 TS と一致したことで間接的に支えられているにすぎない。
- 固定セットで起きない事象がある。次の3つはミュータント候補から外した。
  - 未行動の部隊が中立マスにいる状況: 手番末に滞在マスを必ず領有するので起きない（buildOnNeutralLand は等価ミュータントになる）
  - 施設のあるマスへの先着: 奪ったマスが同じターンに収穫済みであることが多い（firstArrivalIncludesFacility）
  - 飛び地の資源マスの生産（enclaveResourceFullYield）
  - 後の2つが必要になったら、遮断・奪取を狙ったガイド付き step か Witness を追加する。
- 首都陥落と Draw は、補完トレースでそれぞれ1本だけ起きる。固定シードを変えると消え得る。そのため f4PinnedCoverageTest が検出する。
- 10T の VP 決着の TS 照合はしていない。`f4_ten_turns` は通行回数を頭打ちにした縮約であり、TS と比べられないためである。

## 7. 作業メモ（ペインと改善）

- **ペイン**: 指示書のとおり `f4_two_turns` で戦闘を補おうとした。しかし、30本で攻撃が1回しか起きなかった。素の `quint run` は、nondet が値域全体から選ばれて外れた操作が無効になり、常に有効な手番終了に偏るためである。
  - **改善**: `formal/` を変えずに、テスト側の `.qnt` で `f4_machine` を import した。nondet の値域だけを「実行できる引数」に絞ったガイド付き step にすると、51本で攻撃48回・首都陥落・Draw まで届いた。照合側は操作名の読み替え表 1つで済んだ。
- **ペイン**: 移動後建設のような「拒否すべきものを受け付ける」ミュータントは、受け付けた操作の結果を比べるだけの再生では検出できない。
  - **改善**: 独立チェッカーの後続列挙と TS の受け付け判定を、毎状態で突き合わせることにした（約4000状態で数秒）。
