# タスク定義書: M5c-T01 — 形式モデル F7（遺跡の選択式報酬フレームワーク）と Witness W7-01〜W7-05

- **親ベースライン**: `m5c` Step 0 完了コミット（`7e450f2`）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - `docs/m5c-ruins-choice-plan.md`
  - `docs/decisions/decision-log.md`（§12 `M5c-01`〜`M5c-06`）
  - `formal/f6_hybrid_fog.qnt` / `formal/witnesses/f6_witnesses.qnt`（既存パターン参考・**変更禁止**）
  - `scripts/m5a-checks.mjs`, `scripts/run-m5a-quint-suite.mjs`, `scripts/f6-hybrid-fog-witness.mjs`, `scripts/tlc-trace-to-itf.mjs`, `docs/handoffs/reports/m5a-verification.md`

---

## 0. 絶対に守る制約
1. **既存 18 本（M1〜M5a）の `.qnt` 不変**: `formal/` 既存の 18 ファイル（`f0`〜`f6` とその Witness、`poc_minimal`、`toolchain-smoke`）の SHA-256 は 1 バイトも変更しない。`F7` で新規作成するのは `formal/f7_ruins_choice.qnt` と `formal/witnesses/f7_witnesses.qnt` の 2 本のみ。
2. **TDD 厳守（Red → Green）**: `tests/unit/f7-ruins-choice-witness.test.ts`（および必要なら `tests/unit/helpers/f7-itf-builder.ts`）の失敗（Red）を先に確認してからモデル・チェッカー・スイートを仕上げること。
3. **Apalache / TLC 直列実行 & OS `TMPDIR` 衛生**: 検証実行は `scripts/formal-checks.mjs` の `runChecksSerially` を使用し、OS `TMPDIR` の `SANY*` 残存数を増やさないこと。
4. **状態空間の実測に基づくインスタンス分割**:
   - 各目的別 TLC 全探索インスタンスが高速（合計数分以内・queue 0 完走）で終わるよう、複数遺跡踏破・選択フェーズ・行動枠 0・霧秘匿・首都陥落順序・後方互換に焦点を絞ったインスタンス分割にすること（`f7_mbt` は `quint run --mbt` / M5c-T03 MBT 専用）。
5. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を明記する。`tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。

---

## 1. M5c-T01 成果物と仕様要件

### 1-1. `formal/f7_ruins_choice.qnt` & `formal/witnesses/f7_witnesses.qnt`
- **`F7` の状態モデル**（`f5_types`・`f5_rules`・`f6_types` を `import` して再利用するか、`f6_hybrid_fog.qnt` と同等の盤面・状態機械へ以下を統合）:
  - **フェーズ型**: `F7Phase = F7PlayerTurn | F7RuinsRewardChoice | F7GameOver`
  - **候補・保留型**:
    - `F7RuinsOption = { id: str, treasury: int, science: int, heal: int }`（今回定数候補プールは 1 種 `"classic_ruins_cache"`: `treasury = cfg.ruinsExploreTreasury`, `science = cfg.ruinsExploreScience`, `heal = 0`）
    - `F7PendingRuinsChoice = { unitId: UnitId, tileId: TileId, candidates: List[F7RuinsOption] }`
    - 状態変数: `f7Phase: F7Phase`, `pendingRuinsChoices: List[F7PendingRuinsChoice]`（選択中以外は空 `List()`）
    - 設定フラグ: `RUINS_CHOICE_ENABLED: bool`, `RUINS_CANDIDATE_COUNT: int`（規定 `1`）
  - **遷移規則（`M5c-01`〜`M5c-03`）**:
    1. `EndPlayerTurn` は `f7Phase == F7PlayerTurn` でのみ実行可。
       - ① 領有確定（`captureStations`: `unitIds` の標準順 `"A0", "A1", "A2", "B0", "B1", "B2"` の昇順で滞在陸マスを領有確定・防衛施設破壊・先着収入）。未探索遺跡の初回領有が発生したとき:
         - `RUINS_CHOICE_ENABLED == true`: その遺跡では即時に `ruinsExplored = true` や報酬加算を行わず、`pendingRuinsChoices` へ `{ unitId, tileId, candidates }` を積む。1 件以上積まれたら `f7Phase = F7RuinsRewardChoice` とし、② 補給再計算〜⑧ 手番交代を保留してステップを終える（`remainingSlots` は変更しない、手番も交代しない）。
         - `RUINS_CHOICE_ENABLED == false`: 従来 `F6` と同様に即座に `ruinsExplored = true`・報酬加算・`exploredRuinsCount + 1` を適用し、そのまま ②〜⑧ へ進む。
    2. `chooseRuinsReward(choiceIndex)`（`ChooseRuinsReward`）は `f7Phase == F7RuinsRewardChoice` かつ `pendingRuinsChoices.length() > 0` かつ `0 <= choiceIndex < head.candidates.length()` のときのみ実行可。
       - **行動枠消費は `0`**（`remainingSlots == 0` でも実行可、`remainingSlots` 不変）。
       - キュー先頭の `tileId` について `ruinsExplored = true`、`exploredRuinsCount[activePlayer] + 1`、選択した候補の効果（`treasury`, `science`, 対象生き残り部隊への `heal`）を適用する。
       - 残りキューが空でなければ `f7Phase = F7RuinsRewardChoice` のまま待機（次ステップで残りを選択）。
       - 残りキューが空になった瞬間に、保留していた ② 補給再計算 → ③ 首都陥落 → ④ 安定生産 → ⑤ 回復 → ⑥ 経済勝利 → ⑦ ターン末 VP → ⑧ 手番交代（＋技術伝播＋次手番行動枠算出）を完遂し、`f7Phase` を `F7PlayerTurn`（未決着時）または `F7GameOver`（決着時）へ戻す。
    3. `f7Phase == F7RuinsRewardChoice` の間は `ChooseRuinsReward` 以外の全操作（`StepMove`, `MeleeAttack`, `BuildFacility`, `Recruit`, `RangedAttack`, `UnlockTech`, `AdditionalResearch`, `EndPlayerTurn`）を拒否する。
  - **観測射影の拡張（`M5c-03`）**:
    - `F7Observation` に `phase: F7Phase` と `hasPendingChoice: bool`（および `pendingTile: TileId`, `candidateCount: int` 等、`observe(p)` の射影）を持たせる。
    - `FOG_ENABLED and status == Playing` かつ `viewer != activePlayer`（相手側観測）では、`f7Phase == F7RuinsRewardChoice` 中であっても **`obs.phase == F7PlayerTurn` かつ `obs.hasPendingChoice == false`・`obs.pendingTile == OFF_BOARD`** に正規化して秘匿する。
    - 手番側（`viewer == activePlayer`）には `obs.phase == F7RuinsRewardChoice`・`obs.hasPendingChoice == true`・候補内容を公開する。`status == Finished` 時は全公開。
  - **不変条件 / 時相性質（`P7-01`〜`P7-04`）**:
    - `P7-01`（フェーズ排他・行動枠 0）: `f7Phase == F7RuinsRewardChoice` ⇔ `pendingRuinsChoices.length() > 0`、`RuinsRewardChoice` 中の遷移は `ChooseRuinsReward` のみで `remainingSlots` 不変、`status == Finished` ⇔ `f7Phase == F7GameOver`。
    - `P7-02`（単調性・二重報酬禁止・キュー完遂）: 保留キュー中の各タイルは未探索（`not(tiles[t].ruinsExplored)`）かつ重複なし、適用ごとに `ruinsExplored` が `false -> true` となり `exploredRuinsCount` が 1 増え、キュー空で必ず手番完了する。
    - `P7-03`（霧秘匿・観測非干渉）: `FOG_ENABLED and status == Playing` のとき、相手側観測の `phase` は常に `F7PlayerTurn` かつ `hasPendingChoice == false`、視界外の遺跡踏破や保留報酬によって相手観測が変化しない（`propF7Transitions` に組込）。
    - `P7-04`（コア規則・決着時全公開）: `F6` の全性質（視界・スナップショット・経済秘匿・決着全公開）も同時に成立する。
  - **負例（壊れたステップ、`BUG` フラグ切替）**:
    - `LeaksPhaseToOpponent`: 相手側観測へ `F7RuinsRewardChoice`（または `hasPendingChoice`）を露出してしまう → `P7-03` 違反＆`propF7Transitions` 違反。
    - `AllowsOtherActionInChoice`: `F7RuinsRewardChoice` 中に通常操作や `EndPlayerTurn` を通してしまう → `P7-01` / `propF7Transitions` 違反。
    - `DoubleRuinsReward`: 1 つの遺跡に二重提示・二重報酬してしまう → `P7-02` / `propF7Transitions` 違反。
    - `ConsumesSlotOnChoice`: `ChooseRuinsReward` で行動枠を消費（または `remainingSlots > 0` を要求）してしまう → `P7-01` / `propF7Transitions` 違反。

### 1-2. Witness `W7-01`〜`W7-05`（`formal/witnesses/f7_witnesses.qnt`）
- `W7-01`: 単一遺跡の初回領有（`remainingSlots == 0` を含む）→ `F7RuinsRewardChoice` → `ChooseRuinsReward(0)` → 手番交代完了
- `W7-02`: 同一手番に 2 ユニットが別々の未探索遺跡を踏破 → キュー 2 件が `sortedUnitIds` 昇順で連続選択 → 完了
- `W7-03`: 霧 ON 進行中に手番側が `F7RuinsRewardChoice` へ入った瞬間、手番側観測は `F7RuinsRewardChoice` かつ相手側観測は `F7PlayerTurn`・`hasPendingChoice == false` を保つ境界
- `W7-04`: 首都陥落条件と遺跡踏破が重なった状態から報酬選択後に決着（`CapitalFall` / `F7GameOver`）および全公開へ到達する整合境界
- `W7-05`: `RUINS_CHOICE_ENABLED == false` で従来どおり即時報酬＋即交代になる後方互換境界

### 1-3. スクリプト・変換・単体テスト・レポート・`package.json`
- `scripts/tlc-trace-to-itf.mjs`: `convertF7TlcTraceToItf` を追加。
- `scripts/f7-ruins-choice-witness.mjs`: 補助変数を読まず 1 次変数のみから `W7-01`〜`W7-05` の正例確認＆偽造負例拒否を行う独立 JS チェッカー。
- `scripts/m5c-checks.mjs` & `scripts/run-m5c-quint-suite.mjs`: TLC 全探索＋負例＋Witness 5 本を直列実行し、`artifacts/m5c-witnesses/` と `tests/mbt/fixtures/m5c-witnesses/` を同期し、`docs/handoffs/reports/m5c-verification.md` を生成する（**既存 18 本 M1〜M5a の `.qnt` SHA-256 を `docs/handoffs/reports/m5a-verification.md` の表と照合**し、OS `TMPDIR` `SANY*` 残存数 +0 検査も行う）。
- `package.json`: `formal:typecheck:f7`, `formal:test:f7`, `formal:simulate:f7`, `quint:verify:m5c` を追加し、`quint:check` に `f7` を組み込む。
- `tests/unit/f7-ruins-choice-witness.test.ts`（+ `tests/unit/helpers/f7-itf-builder.ts`）: TDD Red → Green で独立チェッカー正例・負例・偽造検査・スイート一覧・フィクスチャ同期・18 本 SHA 不変をテスト。

---

## 2. 検証要件・成果物
以下すべて終了コード `0` を確認:
1. `npm run typecheck`
2. `npm run formal:typecheck:f7 && npm run formal:test:f7 && npm run formal:simulate:f7`
3. `npm run quint:verify:m5c`（全件 PASS、OS `TMPDIR` `SANY*` 新規残存 0）
4. `npm run quint:check`
5. `npx vitest run tests/unit/f7-ruins-choice-witness.test.ts tests/unit/tlc-trace-to-itf.test.ts`（＋必要に応じて `npm test`）
6. `npm run build`
7. 既存 18 本（M1〜M5a）の `.qnt` の SHA-256 が完全に不変であること、`tests/regressions/itf/` に `.gitkeep` のみ、作業ツリーがクリーンであること。
8. `docs/handoffs/tasks/M5c-T01-report.md` を作成（TLC 状態数・所要時間・分割理由と制約・`F7_MODEL_CONFIG`・`M5c-T02`/`M5c-T03` への引き継ぎ事項）し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
