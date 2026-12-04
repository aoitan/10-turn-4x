# M5c 実装・形式検証計画：遺跡の選択式報酬フレームワーク（F7）

- **基準ベースライン**: `v0.5-m5b-approved`（`21768ca`）
- **仕様根拠**: [`docs/decisions/decision-log.md`](decisions/decision-log.md) §12（`M5c-01`〜`M5c-06`）、[`docs/decisions/open-questions.md`](decisions/open-questions.md)

---

## 1. M5c スコープ境界

### M5c に含めるもの
1. **状態遷移・選択フェーズ（`M5c-01`）**:
   - `Phase = "PlayerTurn" | "RuinsRewardChoice" | "GameOver"`。
   - `EndPlayerTurn` 内の ① 領有確定（`captureStations`）で未探索遺跡の初回領有が発生し `config.ruinsChoiceEnabled === true` の場合、② 補給再計算〜⑧ 手番交代を一時保留し `phase = "RuinsRewardChoice"`・`pendingRuinsChoices`（`sortedUnitIds` 昇順キュー）へ遷移する。
   - `RuinsRewardChoice` 中の行動枠消費は `0`、`ChooseRuinsReward(choiceIndex)` 以外の全操作は `WrongPhase`、範囲外は `InvalidRuinsChoice` で拒否。キュー空になった瞬間に ②〜⑧ を自動完遂する。
   - `config.ruinsChoiceEnabled === false` のときは従来どおり即時適用。
2. **拡張可能候補スキーマ・RNG・設定（`M5c-02`）**:
   - `RuinsRewardOption { id, label, effects: { treasury?, science?, heal? }, tags?, tier? }`。
   - `PendingRuinsChoice { unitId, tileId, candidates }`。
   - `RuleConfig` に `ruinsChoiceEnabled`, `ruinsCandidateCount`（今回 `1`）を追加。`M5A_RULE_CONFIG`（`fogEnabled: true, ruinsChoiceEnabled: false`）を新設し、`DEFAULT_RULE_CONFIG` は `ruinsChoiceEnabled: true, ruinsCandidateCount: 1`。
   - `drawRuinsCandidates(pool, count, rngState)`: `pool.length <= count` 時は `rngState` 不消費（既存バランス・乱数系列完全不変）。
3. **霧秘匿・観測射影・イベント可視性（`M5c-03`）**:
   - 霧 ON 進行中の相手側（`viewer !== activePlayer`）観測では `pendingRuinsChoice: null` かつ `phase` を `"PlayerTurn"` に正規化して秘匿。
   - 手番側および `God` には `phase: "RuinsRewardChoice"`・`pendingRuinsChoice`（キュー先頭）を公開。
   - `RuinsRewardOffered` イベント追加、`RuinsExplored` に `rewardId?: string` 追加（進行中は `event.player === viewer` のみ、決着後は全公開）。
4. **決定論 AI フック（`M5c-04`）**:
   - `AiCommand` に `ChooseRuinsReward`、`src/core/ai.ts` に `scoreRuinsRewardOption(option, context, profile)` を新設（確定的タイブレーク：`option.id` 昇順 → `choiceIndex` 昇順）。
   - `runAiTurn` / `stepAiPlayer` で `RuinsRewardChoice` を手番完遂まで自動処理。
5. **新規形式モデル `F7`・ITF-MBT・`fast-check` 非干渉（`M5c-05`）**:
   - 既存 18 本 `.qnt` 不変維持。`formal/f7_ruins_choice.qnt`・`formal/witnesses/f7_witnesses.qnt`・`tests/mbt/models/f7_ruins_choice_mbt.qnt`＋15 種以上ミュータント＋`fast-check` 情報非干渉検証。
6. **Web UI（`M5c-06`）**:
   - `#ruins-choice-panel`（手番側人間手番のみ表示、他操作無効化、AI 手番/相手視点で秘匿、決着後ログ全表示）、`docs/glossary.md` 更新、Chrome 3 ビューポート検証。

### M5c に含めないもの（後続範囲外）
- 候補 3 つ化、国家特性、新効果種別や報酬の数値バランス再設計
- 既存 18 本の `.qnt`（M1〜M5a）の改変
- `P2-UI-LAYOUT`、本番アート、BGM/SE

---

## 2. 新規型・API 設計
- **`src/core/types.ts`**: `Phase` 拡張、`RuinsRewardEffects`, `RuinsRewardOption`, `PendingRuinsChoice`, `UnitCommand` に `ChooseRuinsReward`, `COMMAND_REJECTION_REASONS` に `"InvalidRuinsChoice"`
- **`src/core/ruins.ts`**: `getRuinsRewardPool(config)`, `drawRuinsCandidates(pool, count, rngState)`, `applyRuinsRewardOption(...)`
- **`src/core/ruleset.ts`**: `ruinsChoiceEnabled`, `ruinsCandidateCount`, `M5A_RULE_CONFIG`, `DEFAULT_RULE_CONFIG` 更新
- **`src/core/observation.ts`**: `PlayerObservation.pendingRuinsChoice`, 相手側 `phase` 正規化, `RuinsRewardOffered` 可視判定
- **`src/core/ai.ts` / `ai-runner.ts`**: `scoreRuinsRewardOption`, `ChooseRuinsReward` 生成・連続実行

---

## 3. `F7` 形式モデル検証性質（`P7-01`〜`P7-04`）と Witness（`W7-01`〜`W7-05`）
- **不変条件 / 時相性質 (`P7-01`〜`P7-04`)**:
  - `P7-01`（フェーズ排他・行動枠 0）: `phase == "RuinsRewardChoice"` 中は `ChooseRuinsReward` 以外の操作を全て拒否し、`remainingSlots` が変化せず、残り枠 0 でも選択できる。
  - `P7-02`（単調性・二重報酬禁止・キュー完遂）: 1 遺跡につき初回領有時に最大 1 回のみ提示・探索済み化され、キューが空になった時点で必ず `EndPlayerTurn` 後半処理（補給→勝敗/交代）が完了する。
  - `P7-03`（霧秘匿・観測非干渉性）: `fogEnabled && status == "Playing"` 中、非手番側の観測 `phase` は常に `"PlayerTurn"`、`pendingRuinsChoice` は `None` であり、手番側の保留候補や報酬内容を差し替えても非手番側観測が変わらない（意図的漏洩の負例を TLC で反証）。
  - `P7-04`（複数遺跡キュー・決着時全公開）: 同ターン 2 遺跡踏破時に `sortedUnitIds` 順で連続選択でき、決着到達時は双方の観測で全状態が公開される。
- **Witness (`W7-01`〜`W7-05`)**:
  - `W7-01`: 単一遺跡の初回領有 → `RuinsRewardChoice` → `ChooseRuinsReward(0)` → 手番交代（枠 0 確認）
  - `W7-02`: 同一ターン 2 ユニットによる 2 遺跡踏破 → 昇順キュー連続選択 2 回 → 完了
  - `W7-03`: 霧 ON 進行中、A が `RuinsRewardChoice` 待機中に B 観測が `phase="PlayerTurn"`・`pendingRuinsChoice=None` を保つ境界
  - `W7-04`: 首都陥落＋遺跡踏破または経済勝利直結報酬での順序整合・決着後全公開
  - `W7-05`: `ruinsChoiceEnabled = false` での従来即時報酬パス（後方互換）

---

## 4. タスク構成と担当モデル
1. **`M5c-T01`（Opus 5.5）**: `formal/f7_ruins_choice.qnt`・`formal/witnesses/f7_witnesses.qnt`・`scripts/{m5c-checks,f7-ruins-choice-witness,run-m5c-quint-suite}.mjs`・`tests/unit/f7-ruins-choice-witness.test.ts`・`docs/handoffs/reports/m5c-verification.md`
2. **`M5c-T02`（Opus 5.5）**: TS コア・`src/core/ruins.ts`・観測射影・AI フック・TDD 単体＆`fast-check` 非干渉テスト（既存 F6 MBT 整合含む）
3. **`M5c-T03`（Opus 5.5）**: `tests/mbt/models/f7_ruins_choice_mbt.qnt`・`scripts/generate-f7-traces.mjs`・`tests/mbt/f7-*`・15 種以上専用ミュータント
4. **`M5c-T04`（Sonnet 5.5）**: Web UI（`#ruins-choice-panel`・秘匿・ログ表示・`docs/glossary.md`）＋ TDD 単体＆実 Chrome 3 ビューポート検証
5. **`M5c-A01`（Codex GPT-6.2 Sol / GPT-6 Luna）**: Pass 1・Pass 2・必要時修正・統合再監査 **`APPROVE`**
6. **最終検証＆プッシュ**: `check:toolchain`・`quint:verify:m5c`・`mbt:f7:fresh`・`build`・Vite HTTP 200・`git push -u origin m5c`
