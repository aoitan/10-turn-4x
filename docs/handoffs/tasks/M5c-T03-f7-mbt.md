# タスク定義書: M5c-T03 — F7 ITF-MBT 照合・Witness 再生・専用ミュータント（15種以上全殺傷）

- **親ベースライン**: `m5c` `M5c-T02` 完了コミット（`560c355`）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - `docs/m5c-ruins-choice-plan.md`・`docs/decisions/decision-log.md` §12
  - `formal/f7_ruins_choice.qnt`・`formal/witnesses/f7_witnesses.qnt`（**変更禁止**）
  - `docs/handoffs/tasks/M5c-T01-report.md`（§2 ADR-M5c-01・§5 引き継ぎ事項）
  - `scripts/f7-ruins-choice-witness.mjs`・`scripts/generate-f6-traces.mjs`
  - `tests/mbt/f6-{model,model.test,state-projection,replay-runner,coverage,witness-set,conformance.test}.ts`・`tests/mbt/helpers/f6-engine-mutations.ts`

---

## 0. 絶対に守る制約
1. **形式モデル不変**: `formal/` 配下全 20 本の `.qnt`（M1〜M5c）は一切変更しない。
2. **プロダクションコード不変原則**: `src/core/`・`src/web/` の変更は原則禁止（照合でバグが見つかった場合のみ最小修正して報告へ明記する）。
3. **TDD（Red → Green）厳守**: `tests/mbt/f7-model.test.ts`・`tests/mbt/f7-conformance.test.ts`（またはミュータント検証）の Red を先に確認してから各 MBT モジュールを仕上げること。
4. **`ADR-M5c-01` と `nondetPicks` 注意事項（`M5c-T01-report.md` §5）**:
   - `tests/mbt/models/f7_ruins_choice_mbt.qnt` は `quint run --mbt` 専用とする（TLC / TLA+ 変換を行わない）。型表上限（396 MB 問題）を意識し、`f7_ruins_choice.qnt` を `import` する場合もインスタンス数は最小（例: ガイド付き `f7_choice_mbt`＋`nofog`/`nochoice` 境界）に抑えること。
   - `f7_mbt` で生成される ITF の `nondetPicks` には中間値束縛用の `nondet` も含まれる。ステップデコーダでは `mbt::actionTaken` と操作引数キーのみを参照し、中間束縛で誤読しないこと。
5. **回帰ディレクトリ衛生**: クリーンな実行終了時の `tests/regressions/itf/` は `.gitkeep` のみにする（ミュータント検査の回帰出力は OS 一時ディレクトリ `mkdtempSync` に書き、`afterAll` で削除する）。
6. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 成果物・実装要件

### 1-1. モデル・トレース生成スクリプト・`package.json`
1. **`tests/mbt/models/f7_ruins_choice_mbt.qnt`**:
   - `formal/f7_ruins_choice.qnt` を `import` し、`f7_mbt` と同じ `CFG = F7_MODEL_CONFIG`, `BOARD = BOARD_2X6_F5`, `MAX_TURNS = 3` を基準にしたガイド付き step を用意する（単なるランダム `--mbt` で起きにくい事象を補完）：
     - 同一手番 2 遺跡踏破 → 昇順連続選択（`remainingSlots === 0` 含む）
     - 霧 ON 進行中での相手側 `phase` / `pendingRuinsChoice` 秘匿境界
     - 既探索遺跡の再領有（再提示・再報酬なし）
     - 技術/徴兵と選択フェーズの混在・回復・決着時全公開
     - `RUINS_CHOICE_ENABLED = false` および `FOG_ENABLED = false` 境界インスタンス
2. **`scripts/generate-f7-traces.mjs`**:
   - `node scripts/generate-f7-traces.mjs`（固定シード、`npm test` の `pretest` 用）→ `artifacts/m5c-traces/`（`f7_mbt`）＋ `artifacts/m5c-choice-traces/`（`f7_ruins_choice_mbt` ガイド・比較インスタンス）
   - `node scripts/generate-f7-traces.mjs --fresh`（環境変数 `F7_SEED` 対応）→ `artifacts/m5c-fresh-traces/`
   - 各ディレクトリの `seed.json` に生成条件・シードを記録し、事前削除してから必要本数と `--max-steps` を検証する。
3. **`package.json`**:
   - `"mbt:f7:traces": "node scripts/generate-f7-traces.mjs"`
   - `"mbt:f7:fresh": "node scripts/generate-f7-traces.mjs --fresh && F7_FRESH=1 vitest run tests/mbt/f7-conformance.test.ts"`
   - `"pretest"` に `&& npm run mbt:f7:traces` を連結。

### 1-2. F7 MBT ランナー・状態射影・カバレッジ・Witness セット（`tests/mbt/f7-*.ts`）
- `tests/mbt/f7-model.ts` & `tests/mbt/f7-model.test.ts`:
  - `F7_MODEL_CONFIG`, `F7_INSTANCES`（`f7_mbt`, `f7_witnesses_main`, `f7_witnesses_fall`, `f7_witnesses_nochoice`, ガイドモデル等）, `BOARD_F7_FALL` の初期所有/初期位置対応。
  - `.qnt` ソース定数との 1 対 1 一致検証。
- `tests/mbt/f7-state-projection.ts`:
  - コア 18 項目＋霧（`explored`, `snapshots`, `observation`）＋ **F7 選択項目（`f7Phase`, `pendingRuinsChoices`, `observation.phase`, `observation.hasPendingChoice`, `observation.pendingTile`, `observation.candidateCount`）** を厳密に射影・照合。
  - TS 側拡張検証: 相手側の `PlayerObservation.phase === "PlayerTurn"` / `pendingRuinsChoice === null`（霧 ON 進行中）、手番側 `pendingRuinsChoice` 内容一致、`RuinsRewardOffered` / `RuinsExplored` イベントフィルタの非漏洩＆決着時全公開、`BOARD_F7_FALL` 対応。
- `tests/mbt/f7-replay-runner.ts`:
  - `CORE_F7_ENGINE: F7EngineAdapter`（`chooseRuinsReward`, `applyCommand`, `endPlayerTurn`, `projectObservation`, `projectEventsForPlayer`）。
  - `--mbt`（`f7_mbt` / ガイド step、中間 `nondet` 束縛を無視して操作＋引数のみ読む）および TLC Witness（`f7-ruins-choice-witness.mjs` の遷移分類を使用、`tests/mbt/fixtures/m5c-witnesses/W7-01..05.itf.json` と `artifacts/m5c-witnesses/` の両方、`W7-04` の `BOARD_F7_FALL` を含む）を 1 ステップずつ全比較。
  - 選択フェーズ中の許可操作集合が `[ChooseRuinsReward(0)]` のみであること、各ステップ前後の `observation`・`explored`・`snapshots`・`remainingSlots`・`f7Phase`・`pendingRuinsChoices` が完全一致することを検証。
- `tests/mbt/f7-coverage.ts`:
  - 重複除外、最小イベント網羅（`RuinsRewardOffered`, `RuinsExplored`, 選択フェーズ中の他コマンド拒否、2 遺跡連続選択、決着後公開、`ruinsChoiceEnabled = false` 即時経路）。
- `tests/mbt/f7-witness-set.ts`:
  - `W7-01`〜`W7-05` の必須イベント・ステップ数・到達状態チェック。

### 1-3. 専用ミュータント 15 種以上全殺傷（`tests/mbt/helpers/f7-engine-mutations.ts`）
`F7EngineAdapter` を 1 点だけ意図的に壊した **15 種以上**のミュータントを実装し、`f7-conformance.test.ts` で**全件不一致検出＋想定 `evidence` パス出力＋一時ディレクトリ保存＋`tests/regressions/itf/` クリーン**を検証する:
1. `leaksPhaseToOpponent`: 霧 ON 進行中に相手 `observation.phase` へ `"RuinsRewardChoice"` を露出
2. `leaksPendingChoiceToOpponent`: 霧 ON 進行中に相手 `observation.pendingRuinsChoice` を非 `null` 露出
3. `hidesChoiceFromActivePlayer`: 手番側 `observation.pendingRuinsChoice` を `null` にしてしまう
4. `activePhaseMaskedAsPlayerTurn`: 手番側 `observation.phase` を `"PlayerTurn"` に誤マスク
5. `consumesSlotOnChoice`: `chooseRuinsReward` で `remainingSlots` を 1 消費
6. `rejectsZeroSlotChoice`: `remainingSlots === 0` のとき選択を拒否
7. `allowsEndTurnInChoice`: `RuinsRewardChoice` 中に `EndPlayerTurn` を許可
8. `allowsStepMoveInChoice`: `RuinsRewardChoice` 中に `StepMove` を許可
9. `immediateRewardInsteadOfChoice`: `ruinsChoiceEnabled: true` でも選択フェーズに入らず即時報酬
10. `doubleRuinsReward`: 同一遺跡を 2 回キューに積む・または 2 回探索カウント加算
11. `wrongMultiQueueOrder`: 2 遺跡キューの順序を逆順（降順）にする
12. `earlyTurnEndBeforeQueueEmpty`: キュー残ありの 1 件目選択後に ②〜⑧・手番交代を走らせてしまう
13. `recaptureOffersRuinsAgain`: 既に `ruinsExplored: true` の遺跡を再領有した際に再提示する
14. `eventsLeakRuinsOffered`: 霧 ON 進行中に `RuinsRewardOffered` を相手イベントログへ漏洩
15. `finishHidesChoiceOrRuinsLog`: 決着時に相手観測や過去 `RuinsRewardOffered` を隠したままにする
16. `noChoiceConfigStillEntersPhase`: `ruinsChoiceEnabled: false` でも選択フェーズへ入ってしまう

---

## 2. 検証要件・成果物
以下すべて終了コード `0` を確認:
1. `npm run typecheck`
2. `npm run mbt:f7:fresh`
3. `npm run mbt:f6:fresh`
4. `npm test`（`pretest` に `mbt:f7:traces` が組み込まれ全体がパスすること）
5. `npm run build`
6. `formal/` 全 20 本の `.qnt` の SHA-256 無変更、`tests/regressions/itf/` に `.gitkeep` のみ、作業ツリークリーン。
7. `docs/handoffs/tasks/M5c-T03-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
