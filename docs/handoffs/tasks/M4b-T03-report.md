# M4b-T03 完了報告：F5 ITF-MBT 照合と 20+ ミュータント検証

- 実施日: 2026-11-30
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。`npm run typecheck`・`quint:check`・`npm test`・`mbt:fresh`・`mbt:f4:fresh`・`mbt:f5:fresh`・`build` はすべて終了コード0（§5）。
  - `formal/` 配下16本の `.qnt` と `src/` は変えていない（`git diff --name-only formal/ src/` は空）。
  - `tests/regressions/itf/` は `.gitkeep` だけ。
- TS コア（`src/core/`）と F5 形式モデルの不一致は見つからなかった。固定セットは 4492 ステップ、新規シード 50 本は 2550 ステップで、すべて一致した。

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| `tests/mbt/models/f5_ranged_mbt.qnt` | 新規。`formal/f5_tech_ranged.qnt` を変えずに、`f5_mbt` と同じ定数の `f5_machine` を import する。台本 step 7本と探索 step 1本を置く（§2） |
| `scripts/generate-f5-traces.mjs` | 新規。固定シード 20261201 の `f5_mbt` 50本を `artifacts/m4b-traces` に、補完 37本（シード 20261202）を `artifacts/m4b-ranged-traces` に出す。`--fresh` を付けると、新規シード（`F5_SEED` で指定可）の50本を `artifacts/m4b-fresh-traces` に足す。どの出力先にも `seed.json` を残す |
| `tests/mbt/f5-model.ts` | 新規。`BOARD_2X6_F5`（別名 `F5_BOARD`）、`F5_UNIT_IDS`、`F5_TECH_IDS`、換算表 `F5_CONFIG_KEY_TO_RULE`（57キー）、`F5_MACHINE_CONSTANTS`、`F5_MODEL_RULE_OVERRIDES`、`f5RuleConfig`、`F5_MODEL_CONFIG`、照合インスタンス9件、`.qnt` の読み出し |
| `tests/mbt/f5-state-projection.ts` | 新規。観測18項目の射影と、イベントから組み立てる要約 |
| `tests/mbt/f5-replay-runner.ts` | 新規。再生、会心・ファンブルの差し替え、許可集合の照合、回帰 ITF と差分 JSON の保存 |
| `tests/mbt/f5-witness-set.ts`・`tests/mbt/f5-coverage.ts` | 新規。W5-01〜W5-08 の受入条件と、非空虚性の集計（必須38事象） |
| `tests/mbt/helpers/f5-engine-mutations.ts` | 新規。M4b の規則を壊したエンジン33種 |
| `tests/mbt/f5-model.test.ts`・`tests/mbt/f5-conformance.test.ts` | 新規（§6） |
| `scripts/f5-tech-ranged-witness.mjs` | `F5_INSTANCES` に `f5_ranged_mbt` を1件追加しただけ（F4 の `f4_combat_mbt` と同じ扱い）。規則の実装は変えていない |
| `tests/unit/f5-tech-ranged-witness.test.ts` | instanceMatchesModelTest がガイド付きモデルも読むように更新 |
| `package.json` | `mbt:f5:traces`・`mbt:f5:fresh` を追加し、`pretest` の末尾に `npm run mbt:f5:traces` を連結 |

## 2. 照合の仕組み

- **毎ステップ完全一致で比べるもの**:
  1. 観測18項目
     - F4 の16項目に `techs` と `techFirstUnlockedTurn` を加えたもの
     - VP 内訳は `techs` を含む9項目
     - `techs` は整列済み・重複なしの配列で比べる。TS 側に重複や未知の技術があれば射影エラーにする
     - `techFirstUnlockedTurn` はモデルの `NO_TURN = 0` を TS の `null` に対応させる。TS の値が 0・負数・非整数なら、丸めずに射影エラーにする
  2. `lastAction` の要約22項目
     - 操作の種別ごとの要約: StepMove・MeleeAttack・RangedAttack・BuildFacility・Recruit・UnlockTech・AdditionalResearch・EndPlayerTurn・StayFinished
     - あわせて `tech`・`fumble`・`spread`・`capitalDefenseGranted` と、長距離のダメージ・反撃・撃破を比べる
     - 攻撃前の写し `pre*` は、近接と長距離の両方で1つ前の状態と照合する
  3. 許可される操作の集合
     - 比べる操作: 移動・近接・長距離・建設、徴兵、UNLOCKERS × UNLOCKABLE の解禁、追加研究、手番終了
     - モデル側は独立チェッカーの `f5Successors` で列挙する
     - 決着後は、全コマンド（解禁4種・長距離・追加研究を含む）が `GameFinished` で拒否され、状態もイベントも変わらないことを確かめる
- **非決定の写像**: `src/core/` にテスト用の分岐は入れていない。
  - 近接の `crit`: その1回だけ `critRatePercent` を 0 か 100 にする
  - 追加研究の `fumble`: その1回だけ `researchFumbleRatePercent` を 0 か 100 にする
  - 結果の `config` は元に戻す
  - 追加研究では、どちらの場合も PRNG がちょうど1回進むことを f5FumbleAdapterTest で確かめた
  - 長距離攻撃は差し替えない。`critRatePercent = 100` でもダメージが変わらず、PRNG も進まないことを f5RangedNoCritNoRngTest で確かめた
- **ガイド付きモデル `f5_ranged_mbt`**: 台本 step は、状態から次の1手を決める `plan*` を持つ。その1手を、値域が1点の nondet（機械と同じ名前 id・dst・target・kind・tech・fumble）で実行する。台本は決定的に動き、台本が尽きたら手番終了にし、決着後は `stayFinished` にする。どの step も機械の操作を呼ぶだけなので、`f5_mbt` の step の部分関係になる。`--invariant=allInvariants` 付きで生成した。
  - lethalStep: 山越し射撃 → 未解禁の拒否境界 → B が解禁 → 防衛施設への射撃で致死の反撃
  - counterStep: 防衛施設の長距離反撃で双方が被弾 → T3 に長距離で撃破（進入なし）
  - minDamageStep: 森＋防衛施設の目標で最低1ダメージ
  - navigationStep: 航海の解禁 → 海 6 へ2回進入して航路化 → 航路経由の補給接続 → T3 に B へ伝播
  - domesticStep: 経済施設 +1 と科学施設 +1 → T3 に B へ伝播
  - spreadStep: T3 に B へ戦闘技術が伝播し、首都に防衛施設が付く → 技術 VP を含む VP 決着
  - medievalStep: 追加研究の通常 +4 → 2系統 → ファンブル +2 → 中世で即時 ScienceVictory
  - skirmishStep（30本）: 実行できる引数だけに絞った無作為の操作

## 3. 照合結果・カバレッジ

| 対象 | 本数 | ステップ数（状態数） | 生成時間 | 結果 |
|---|---:|---:|---:|---|
| 固定シード `f5_mbt`（20261201、`--max-steps=50`、標本1000） | 50 | 2550 | 約32秒 | 全ステップ一致（重複2割未満） |
| 補完・台本（20261202、7系統×1本、標本1） | 7 | 357 | 各約3.5秒 | 全ステップ一致 |
| 補完・探索 skirmishStep（20261202、標本1000） | 30 | 1530 | 約29秒 | 全ステップ一致 |
| Witness W5-01〜W5-08（固定・生成版） | 8＋8 | 55（各） | — | 全ステップ一致し、独立チェッカーで事象を確認 |
| 新規シード `f5_mbt`（`mbt:f5:fresh`、シード 213936132） | 50 | 2550 | 約32秒 | 全ステップ一致 |

- `mbt:f5:traces` は1回あたり約85秒かかる。`npm test` 全体は216秒、`mbt:f5:fresh` は153秒だった。
- 固定セット（f5_mbt 50本・補完37本・Witness 8本、4492ステップ）で起きた事象と本数は次のとおり。f5CoverageTest と f5PinnedCoverageTest が、必須38事象すべての発生を表明する。

| 事象 | 本数 | 事象 | 本数 |
|---|---:|---|---:|
| Combat 解禁 / 解禁で首都の自動防衛 | 81 / 81 | 防衛施設の建設（戦闘技術あり） | 13 |
| 未解禁で防衛施設の建設を拒否 / 長距離攻撃を拒否 | 95 / 51 | 長距離攻撃 / 山越し / 丘 +1 | 16 / 12 / 8 |
| 防衛施設の長距離反撃 | 4 | 致死の長距離反撃 | 1 |
| 長距離の撃破（進入なし） | 3 | 長距離の最低1保証 | 1 |
| Navigation 解禁 / 海への進入 / 海の航路化 | 77 / 54 / 13 | Domestic 解禁 / 経済施設 +1 / 科学施設 +1 | 66 / 30 / 23 |
| 技術伝播（2ターン後） | 27 | Combat 伝播で首都の自動防衛 | 11 |
| 追加研究 通常 +4 / ファンブル +2 | 64 / 57 | Medieval で即時 ScienceVictory | 64 |
| 技術 VP の計上 | 86 | 決着 VpVictory / ScienceVictory | 24 / 64 |
| 近接攻撃 / 会心あり / 会心なし | 10 / 6 / 6 | 徴兵 / 建設 / stayFinished | 66 / 73 / 87 |

## 4. ミュータント（33種、全数検出）

- 33種すべてを検出した。
- それぞれ想定した evidence を含む差分を確かめた。
- 回帰 ITF と差分 JSON は `mkdtempSync(join(tmpdir(), "f5-itf-mutation-"))` の配下に保存したことを確かめ、`afterAll` で削除した。

| ID | 壊した規則 | 検出したトレース・ステップ | evidence |
|---|---|---|---|
| unlockConsumesSlot | 解禁で行動枠を1消費 | W5-01・4 UnlockTech | remainingSlots |
| unlockScienceNotCharged | 解禁で科学を引かない | W5-01・4 | science |
| combatTechCostWrong | 戦闘技術コストの定数違い（2） | W5-01・4 | science |
| combatNoCapitalDefense | 解禁で首都の自動防衛なし | W5-01・4 | defenseFacility |
| nonCombatUnlockGrantsDefense | Combat 以外の解禁でも首都防衛 | W5-03・1 | defenseFacility |
| defenseWithoutCombat | 未解禁で防衛施設を建設 | W5-01・1 | 許可される操作の集合 |
| rangedWithoutCombat | 未解禁で長距離攻撃 | W5-01・4 | 許可される操作の集合 |
| rangedAfterMove | 移動後でも長距離攻撃 | minDamage_0・7 | 許可される操作の集合 |
| rangedAnyDistance | 距離1・3にも長距離攻撃 | W5-01・5 | 許可される操作の集合 |
| rangedCrit | 長距離に会心を乗せる | W5-02・8 | .hp |
| rangedKillEnters | 長距離の撃破で進入し通行回数を増やす | counter_0・11 | .pos |
| rangedHillIgnored | 長距離の丘 +1 なし | W5-01・5 | .hp |
| rangedDefenseIgnored | 長距離の目標防衛施設 −1 なし | W5-02・8 | .hp |
| rangedForestIgnored | 長距離の目標の森 −1 なし | skirmish_11・25 | .hp |
| rangedMinDamageBroken | 長距離の最低1保証なし | minDamage_0・11 | .hp |
| rangedCounterSkipped | 防衛施設ありで反撃しない | W5-02・8 | .hp |
| rangedCounterWithoutDefense | 防衛施設なしでも反撃 | W5-01・5 | .hp |
| lethalRangedCounterSurvives | 致死の長距離反撃で HP1 生存 | lethal_0・10 | .hp |
| lethalRangedCounterNoDefeatCount | 致死の反撃で撃破数が増えない | lethal_0・10 | defeatedEnemyCount |
| seaWithoutNavigation | 航海なしで海へ進入 | W5-01・1 | 許可される操作の集合 |
| domesticBonusMissing | 内政の施設 +1 なし | W5-04・3 | science |
| domesticBonusWithoutTech | 内政なしでも経済施設 +1 | skirmish_1・9 | treasury |
| spreadEarly | 伝播が1ターン後に早発火 | W5-04・6 | techs |
| spreadNever | 2ターン後でも伝播しない | W5-05・6 | techs |
| spreadNoCapitalDefense | Combat 伝播で首都防衛なし | W5-05・6 | defenseFacility |
| nonCombatSpreadGrantsDefense | Combat 以外の伝播でも首都防衛 | domestic_0・8 | defenseFacility |
| researchFumbleNotHalved | ファンブルでも +4 | W5-06・3 | science |
| researchNoCost | 追加研究で資金を消費しない | W5-06・1 | treasury |
| researchNoSlot | 追加研究で行動枠を消費しない | W5-06・1 | remainingSlots |
| medievalOnePrereq | 中世を前提1系統で解禁 | W5-04・5 | 許可される操作の集合 |
| medievalNoVictory | 中世の解禁で決着・凍結しない | W5-07・7 | status |
| vpIgnoresTechs | VP に技術 VP を合算しない | W5-07・7 | vpBreakdown |
| vpExcludesMedieval | 技術 VP に中世を数えない | W5-07・7 | vpBreakdown |

タスク定義書の例のうち、BOARD_2X6_F5 の到達可能な状態では起こり得ない2つは、等価ミュータントとして外した。代わりに、近い誤りのミュータントを入れた。

- 例4「敵が首都を占領中でも付与する」: 首都を占領した手番の終了処理③で必ず CapitalFall になるため、首都が自領でない進行中の状態に到達しない。代わりに nonCombatUnlockGrantsDefense と nonCombatSpreadGrantsDefense（付与条件の誤り）を入れた。
- 例18 の前半「中世が伝播する」: 中世の解禁は即時に決着するため、伝播の判定に到達しない。代わりに spreadNever と spreadNoCapitalDefense を入れた。

## 5. 完了条件の確認

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | 終了コード0 |
| `npm run quint:check` | 終了コード0（151秒） |
| `npm test`（pretest で `mbt:f5:traces` を含む） | 終了コード0（vitest 55ファイル・1870件） |
| `npm run mbt:fresh` | 終了コード0（164件） |
| `npm run mbt:f4:fresh` | 終了コード0（204件） |
| `npm run mbt:f5:fresh` | 終了コード0（新規シード 213936132、f5-conformance 199件） |
| `npm run build` | 終了コード0 |

- `git diff --name-only formal/` は空だった。
- `ls -a tests/regressions/itf` の結果は `.gitkeep` だけだった。

## 6. 追加・更新したテスト（TDD）

- **Red**: `f5-model.test.ts`・`f5-conformance.test.ts` を先に書いた。実装モジュールが無い状態で `npx vitest run` を実行し、2ファイルとも失敗することを確かめた（`Cannot find module './f5-model.ts'`）。
- **Green**: 射影・リプレイヤ・トレース生成・ミュータントの順に整えた。ミュータントの空リストで、f5MutationCountTest だけが失敗することも確かめた。
- **Refactor**: 一時的な設定の差し替えを `withTemporaryConfig` にまとめ、ミュータントからも使うようにした。

テスト一覧:

- `tests/mbt/f5-model.test.ts`（20件）
  - f5BoardSourceTest、f5UnitIdsSourceTest、f5DefaultConfigSourceTest、f5ModelConfigSourceTest
  - f5InstanceSourceTest（9インスタンス）
  - f5InitialProjectionTest、f5TechProjectionTest、f5ProjectionStrictTest、f5VpProjectionTest
  - f5CritAdapterTest、f5FumbleAdapterTest、f5RangedNoCritNoRngTest
- `tests/mbt/f5-conformance.test.ts`（148件。F5_FRESH=1 のときは199件）
  - 固定シード: f5TraceSetTest、f5MbtConformanceTest
  - 補完: f5RangedTraceSetTest、f5RangedConformanceTest
  - Witness: f5WitnessFixtureSetTest、f5WitnessSetAcceptanceTest、f5WitnessGeneratedSyncTest、f5WitnessConformanceTest
  - Witness の受入条件: f5WitnessMissingTest、f5WitnessEventMissingTest、f5WitnessSummaryForgedTest
  - 空振りの防止: f5CoverageTest、f5PinnedCoverageTest
  - ミュータント: f5MutationCountTest、f5MutationDetectedTest（33種）、f5RegressionDirCleanTest
- 更新: `tests/unit/f5-tech-ranged-witness.test.ts` の instanceMatchesModelTest（ガイド付きモデル f5_ranged_mbt を含めて照合）

## 7. M4b-T04 への引き継ぎ

- `pretest` が約85秒長くなった。内訳は、`f5_mbt` 50本が32秒、探索 step 30本が29秒、台本7本が各3.5秒。
  - 時間を詰める必要が出たら、探索 step の標本数（1000）を減らすのが最も効く。
- 致死の長距離反撃と長距離の最低1保証は、台本でそれぞれ1回だけ起きる。
  - 台本は決定的に動く。ただし、規則か F5_MODEL_CONFIG を変えたら、台本の手順を見直すこと（f5PinnedCoverageTest が検出する）。
- 起きていない事象: 海越し（共通の隣接に海を含む）の長距離攻撃、海上の敵への近接攻撃、攻撃側の森・防衛施設による反撃の最低1保証。
  - 必要になったら、台本 step を1つ足す。
- 許可集合のモデル側は、独立チェッカーの再実装である（F4 と同じ制約）。
- `f5_ten_turns` は通行回数を頭打ちにした縮約なので、TS とは照合していない。10T の VP 決着の TS 照合は、引き続き対象外である。
- Web の技術パネル・射撃表示・文言は T04 の範囲であり、今回は触れていない。

## 8. 作業メモ（ペインと改善）

- **ペイン**: 決定的な台本を `if` で書くと、`mbt::actionTaken` が step 名（例: counterStep）になり、照合側で操作を特定できない。
  - **改善**: 各操作を、ガードを付けた名前付き action（PlanMove など）にした。`any` の分岐として並べると、分岐の名前が記録される。小さな probe で先に確かめたので、手戻りはなかった。
- **ペイン**: `quint run` は `--n-traces` の本数に関係なく、`--max-samples` の本数をすべて実行する。決定的な台本でも標本1000本の時間がかかってしまう。
  - **改善**: 実行ごとに標本数を持たせ、台本は標本1にした。
