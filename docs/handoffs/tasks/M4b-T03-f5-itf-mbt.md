# タスク定義書: M4b-T03 — F5 ITF-MBT 照合と 20+ ミュータント検証（TDD 厳守）

- **親ベースライン**: `M4b-T02c`（`fdd739c`）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - `formal/f5_tech_ranged.qnt`（正準モデル。**変更禁止**）
  - `formal/witnesses/f5_witnesses.qnt`（**変更禁止**）
  - `docs/handoffs/tasks/M4b-T01-report.md`（特に §6 `F5_MODEL_CONFIG`、§8 補足）
  - `docs/handoffs/tasks/M4b-T02b-report.md`（§8 `M4b-T03` への引き継ぎ、`TechSpread` の turn と順序、ファンブル時の PRNG）
  - `docs/handoffs/tasks/M4b-T02-report.md`
  - 既存の `F4` MBT 一式（参考構成）:
    - `scripts/generate-f4-traces.mjs`
    - `tests/mbt/models/f4_combat_mbt.qnt`
    - `tests/mbt/f4-model.ts`, `tests/mbt/f4-model.test.ts`
    - `tests/mbt/f4-state-projection.ts`
    - `tests/mbt/f4-replay-runner.ts`
    - `tests/mbt/f4-coverage.ts`
    - `tests/mbt/f4-witness-set.ts`
    - `tests/mbt/f4-conformance.test.ts`
    - `tests/mbt/helpers/f4-engine-mutations.ts`

---

## 0. 絶対に守る制約
1. **形式モデルの不変性**: `formal/` 配下の全 16 本の `.qnt` ファイルは一切変更しない。ガイド付き補助モデルは `tests/mbt/models/f5_ranged_mbt.qnt` のように `tests/mbt/models/` 配下へ置き、元の `formal/f5_tech_ranged.qnt` の部分関係（同じ定数の `f5_machine` を import）として構築する。
2. **TDD（Red → Green → Refactor）**: モデル照合テスト・状態射影・ミュータント期待検出テストの枠を先に用意し、失敗確認後にリプレイヤ・射影・トレース生成を整えて全緑にすること。
3. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。
4. **回帰フォルダ保全**: `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない（ミューテーション検証での出力先は `mkdtempSync(join(tmpdir(), ...))` を使用して `afterAll` で削除する）。
5. **非決定性の正確な写像**:
   - `MeleeAttack` の `crit` は F4 MBT と同じく、当該コマンド実行時だけ `critRatePercent` を `0` または `100` に差し替える。
   - `AdditionalResearch` の `fumble` は F5 で非決定なので、当該コマンド実行時だけ `researchFumbleRatePercent` を `0` または `100` に差し替える（通常実行時は PRNG が 1 回進むことも確認）。
   - `RangedAttack` は会心なし・PRNG 不変であることも確認する。

---

## 1. 成果物と詳細仕様

### 1-1. トレース生成・ガイド付きモデル・`package.json`
1. `tests/mbt/models/f5_ranged_mbt.qnt`:
   - `formal/f5_tech_ranged.qnt` を変更せず import するガイド付き Quint モジュール（`f5_mbt` だけでは出にくい長距離攻撃・防衛施設反撃・致死長距離反撃・航海＆航路化・内政増産・技術伝播+2T・追加研究ファンブル・中世科学勝利・未解禁拒否境界を確実に起こす部分関係 step 群を用意する）。
2. `scripts/generate-f5-traces.mjs`:
   - `npm run mbt:f5:traces`（固定シード）:
     - `artifacts/m4b-traces`: `formal/f5_tech_ranged.qnt` の `f5_mbt`（固定シード・50 本以上）
     - `artifacts/m4b-ranged-traces`: `tests/mbt/models/f5_ranged_mbt.qnt` のガイド付きトレース群（全 M4b 事象を確実に網羅する本数・ステップ数）
   - `npm run mbt:f5:fresh`（`--fresh` ＋ `F5_FRESH=1 vitest run tests/mbt/f5-conformance.test.ts`）:
     - 毎回異なるシード（または `F5_SEED` 指定）で `artifacts/m4b-fresh-traces` に生成・照合する。
3. `package.json`:
   - `mbt:f5:traces`, `mbt:f5:fresh` スクリプトを追加し、`pretest` に `npm run mbt:f5:traces` を組み込む（クリーン環境で `npm test` 単体実行しても落ちないようにする）。

### 1-2. F5 モデル定数・状態射影・リプレイヤ
1. `tests/mbt/f5-model.ts` & `tests/mbt/f5-model.test.ts`:
   - `BOARD_2X6_F5`（`F5_BOARD`）、`F5_UNIT_IDS`、`F5_CONFIG_KEY_TO_RULE`、`F5_MACHINE_CONSTANTS`、`F5_MODEL_CONFIG` を定義。
   - `.qnt` ソースをパースし、`F5_M4B_DEFAULT_CONFIG` が TS の `DEFAULT_RULE_CONFIG` と 1 対 1 一致すること、`F5_MODEL_CONFIG` と `BOARD_2X6_F5` が `.qnt` と一致することをテストで証明する。
2. `tests/mbt/f5-state-projection.ts`:
   - F5 の全観測 **18 項目**（F4 の 16 項目に `VpRecord.techs` を含む ＋ `techs` ＋ `techFirstUnlockedTurn`）を 1 対 1 で射影し、隠れた差異を丸めない。
   - `techFirstUnlockedTurn`: Quint の `NO_TURN = 0` ↔ TS の `null`（`1..` の正整数はそのまま一致比較）。
   - `techs`: `TechId` 集合（配列ソート済み重複なし）を双方比較する。
   - `lastAction` 要約: `StepMoveAction`, `MeleeAttackAction`, `RangedAttackAction`, `BuildFacilityAction`, `RecruitAction`, `UnlockTechAction`, `AdditionalResearchAction`, `EndPlayerTurnAction`, `StayFinishedAction`、および `spread` / `capitalDefenseGranted` / 長距離ダメージ・反撃・撃破フラグを照合する。
3. `tests/mbt/f5-replay-runner.ts`:
   - `mbt::actionTaken` / `mbt::nondetPicks`（`f5_mbt` とガイド付き `f5_ranged_mbt` のアクション名双方）を TS エンジンコマンドへ変換して実行する。
   - 毎ステップで、①観測 18 項目の完全一致、②重要イベント要約の一致、③許可される操作の集合（`StepMove`, `MeleeAttack`, `RangedAttack`, `BuildFacility`, `Recruit`, `UnlockTech`, `AdditionalResearch`, `EndPlayerTurn`）の完全一致を検証する（決着後は全コマンドが `GameFinished` 等で拒否されることも含む）。

### 1-3. Witness 照合・カバレッジ（非空虚性）・適合テスト・20+ ミュータント
1. `tests/mbt/f5-witness-set.ts` & `tests/mbt/f5-coverage.ts`:
   - `tests/mbt/fixtures/m4b-witnesses/W5-01.itf.json`〜`W5-08.itf.json`（および存在すれば `artifacts/m4b-witnesses/`）全 8 本を TS コアで再生し、全ステップ一致＋`f5-tech-ranged-witness.mjs` の事象検査 PASS を確認する。
   - `f5CoverageOf`: 空振り防止のため、生成・再生したトレース全体で M4b 全主要事象が実際に発生したことをアサートする（Combat 解禁・首都自動防衛・山越し長距離・海越しまたは防衛施設長距離反撃・致死長距離反撃・Navigation 解禁と海進入・海航路化・Domestic 施設+1・技術伝播+2T・Combat 伝播首都防衛・追加研究通常+4とファンブル+2・Medieval 即時 ScienceVictory・技術 VP 計上）。
2. `tests/mbt/helpers/f5-engine-mutations.ts`（**M4b 規則を中心に 20 種以上**）:
   - `F5EngineAdapter` 上で TS コア規則を 1 か所ずつ壊すミュータントを **20 種以上**定義し、全数が F5 MBT 照合（状態/要約/許可集合のどれか）で確実に捕捉され、想定する `evidence` を含む差分レポートと回帰 ITF が一時ディレクトリに生成されることを検証する。
   - 例として以下を漏れなく網羅する方向で 20 種以上用意すること:
     1. Combat 解禁時に行動枠を 1 消費してしまう
     2. Combat 解禁時に科学コストを誤る（引かない／定数違い）
     3. Combat 解禁時に自軍首都へ自動防衛を付与しない
     4. 敵が首都を占領中でも Combat 解禁/伝播時に防衛施設を付与してしまう
     5. Combat 未解禁でも防衛施設建設を許可してしまう
     6. Combat 未解禁でも長距離攻撃を許可してしまう
     7. 移動後（歩く前制約違反）でも長距離攻撃を許可してしまう
     8. 距離 1 または 3（距離 2 以外）へ長距離攻撃を許可してしまう
     9. 長距離攻撃で会心を乗せてしまう
     10. 長距離撃破時にターゲットマスへ攻撃側が進入してしまう／通行回数を増やす
     11. 長距離攻撃の丘ボーナスまたは森/防衛軽減を落とす・最低 1 ダメージ保証を壊す
     12. 目標生存かつ防衛施設ありなのに長距離反撃をスキップする
     13. 防衛施設がない目標に対しても長距離反撃が発生してしまう
     14. 致死長距離反撃で攻撃側が生存してしまう／防衛側の撃破数が増えない
     15. Navigation 未解禁なのに海進入（または海上の敵への近接攻撃）を許可してしまう
     16. Domestic 解禁時に経済・科学施設の安定産出へ +1 しない（または先着収入にも加算する）
     17. 技術伝播が 2 ターン未満で早発火する（または 2 ターン経過しても伝播しない）
     18. 伝播対象外の Medieval が伝播してしまう（または Combat 伝播時の首都防衛付与を落とす）
     19. 追加研究ファンブル時に半減せず通常 +4 にしてしまう（または資金を消費しない）
     20. Medieval を前提 2 系統未満で許可してしまう／解禁しても ScienceVictory 即決着・凍結にしない
     21. 10T VP に解禁技術 VP（Medieval 含む）を合算しない
3. `tests/mbt/f5-conformance.test.ts`（および必要なら `f5-state-projection.test.ts`）:
   - 固定シードトレース・ガイド付きトレース・（`F5_FRESH=1` 時）新規シードトレース・Witness 8 本・非空虚性・ミューテーション全数検出＋一時回帰 ITF 保存をすべて Vitest テストとして実行する。

---

## 2. 検証要件・報告
1. `npm run typecheck`
2. `npm run quint:check`
3. `npm test`
4. `npm run mbt:fresh`
5. `npm run mbt:f4:fresh`
6. `npm run mbt:f5:fresh`
7. `npm run build`
8. 既存 16 本の `.qnt`（`formal/` 配下）が無変更であること（`git diff --name-only formal/` が空）
9. `tests/regressions/itf/` が `.gitkeep` のみであること
10. `docs/handoffs/tasks/M4b-T03-report.md` を作成（カバレッジ実績表、20+ ミュータント全数検出結果表、F5_MODEL_CONFIG と各実行時間・トレース本数・ステップ数、M4b-T04 への引き継ぎ事項）。
11. 日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
