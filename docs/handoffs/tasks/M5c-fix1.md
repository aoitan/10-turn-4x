# タスク定義書: M5c-fix1 — M5c-A01 監査指摘（SOL-01 / SOL-02 & LUNA-01 / SOL-03）の一括是正（TDD 厳守）

- **親ベースライン**: `m5c`（`8c87059`、M5c-A01 Pass 1 Sol / Pass 2 Luna 監査報告書コミット済み）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **参照資料**:
  - `docs/handoffs/audits/M5c-A01-sol-report.md`（`SOL-01`, `SOL-02`, `SOL-03`）
  - `docs/handoffs/audits/M5c-A01-luna-report.md`（`LUNA-01`）
  - `docs/decisions/decision-log.md`（§11 `M5b-04`・§12 `M5c-06`）
  - `docs/glossary.md`
  - `src/core/ai.ts`, `tests/unit/core-m5c-ruins-choice.test.ts`, `tests/unit/web-m5c-ruins-choice.test.ts`, `tests/unit/web-m5b-ai.test.ts`

---

## 0. 絶対に守る制約
1. **形式モデル不変**: `formal/` 配下全 20 本の `.qnt`（M1〜M5c）は一切変更しない。
2. **TDD（Red → Green → Refactor）厳守**:
   - 先に `tests/unit/core-m5c-ruins-choice.test.ts`（`aiScoreRuinsOptionPrototypeTagsTest`）と `tests/unit/web-m5c-ruins-choice.test.ts`（`m5cAiPendingChoiceViewBoundaryTest`）を追加して **Red**（`aiScoreRuinsOptionPrototypeTagsTest` が既存 `w.tags[tag]` で `NaN` 失敗すること等）を確認してから修正・文書更新に入ること。
3. **非チート・純粋性維持**: `src/core/ai.ts` の `EngineState` / `MapGraph` 非依存・純粋性を維持する。
4. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。`tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。

---

## 1. 是正内容

### 1-1. `Minor SOL-02` / `LUNA-01`（`src/core/ai.ts`）: 未知タグの継承プロパティ参照による `NaN` 修正
- **修正**: `src/core/ai.ts` の `scoreRuinsRewardOption` 内で `w.tags[tag] ?? 0` としている箇所を、`Object.hasOwn(w.tags, tag) ? w.tags[tag] : 0`（自前プロパティのみ参照）に改める。
- **TDD テスト**（`tests/unit/core-m5c-ruins-choice.test.ts` に `aiScoreRuinsOptionPrototypeTagsTest` を追加）:
  - `toString`, `constructor`, `__proto__`, `valueOf`, `hasOwnProperty` の各タグを持つ候補（例: 資金 `+1`）と、タグなし・または通常の高得点候補（例: 資金 `+10`）を並べて、`balanced` / `aggressive` / `science` の全 3 プロファイルでスコアが `Number.isFinite` であること、既知タグ（`economy`, `science`）以外の継承タグは `+0` 扱いとなり高得点候補が正しく 1 位に選ばれることを検証する。

### 1-2. `Major SOL-01` & `Question SOL-03`（仕様・用語集の整合確定＋境界テスト追加）
1. **`docs/decisions/decision-log.md` §12 `M5c-06` の明確化**（`M5b-04` との完全整合）:
   - `human-vs-ai` / `ai-vs-human` で `#view-mode === "active"`（既定）の間は、AI 手番中（`RuinsRewardChoice` 待機中を含む）も常に人間視点へ固定し、相手 AI の `#ruins-choice-panel`・提示候補・`RuinsRewardOffered`/`RuinsExplored` ログ・`#ai-status` 思考理由をすべて秘匿する。
   - ルール確認・観戦用の仕様例外として、`#view-mode` で明示的に `A視点` / `B視点` / `全公開（God）` を選んだ場合はその視点の観測・ログ・AI 思考理由を表示する（ただし AI 手番中はどの視点でも盤面操作・行動ボタン・`#ruins-choice-panel` はすべて無効・読み取り専用とする）。
   - 人間手番中の `God` 視点は既存 `isReadOnlyView` 規定どおり操作代行可（通常操作・`#ruins-choice-panel` 選択とも可）、AI 手番中の `God` 視点は操作不可（読み取り専用）とする。
2. **`docs/glossary.md` M5c 節の明確化**:
   - `#ruins-choice-panel` / `phase` 秘匿 / 明示視点切替（M5b-04 例外）・`God` 視点の操作境界（人間手番は操作代行可、AI 手番は全視点で操作不可・読み取り専用）を明記し、決定ログ・テスト仕様と 1 対 1 に揃える。
3. **`docs/handoffs/tasks/M5c-T04-web-ui.md` §1-2 の紛らわしい文言整理は行わない方針**（実装・確定仕様の正本は `decision-log.md` と `glossary.md` であり、M5c-A01 再監査では `decision-log.md` §12・`glossary.md`・`M5c-fix1` を基準にする。または必要に応じ `M5c-fix1-report.md` に解決経緯を明記する）。
4. **TDD 境界テスト**（`tests/unit/web-m5c-ruins-choice.test.ts` に `m5cAiPendingChoiceViewBoundaryTest` を追加）:
   - `7×7`・霧 ON・`human-vs-ai` で実際に AI（勢力 B）が遺跡を踏破して `game.phase === "RuinsRewardChoice"` に待機している状態を作る。
   - `viewMode === "active"`（人間固定視点）では `#ruins-choice-panel`（`inRuinsChoice` / `pendingRuinsChoice`）が `false / null`、AI の `RuinsRewardOffered` ログも思考理由も完全に非表示（0 件）、AI 手番中操作不可であることを検証する。
   - 仕様例外として明示 `setViewMode(app, "B")` / `setViewMode(app, "God")` に切り替えた場合は観測・`RuinsRewardOffered` ログが閲覧できる一方、AI 手番中のため `inRuinsChoice === false`・`pendingRuinsChoice === null`・`chooseRuinsRewardAction` で状態が進まず、手番終了も候補選択ボタンも出ないことを検証する。
   - その後 AI が 1 手進めて `ChooseRuinsReward` を選んで人間 A に手番が戻った際、`viewMode === "active"` の A 画面に直前の AI 思考理由や秘匿遺跡ログが漏れないことも検証する。

---

## 2. 検証要件・成果物
以下すべて終了コード `0` を確認:
1. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（20 本すべて完全不変）
2. `npm run typecheck`
3. `npx vitest run tests/unit/core-m5c-ruins-choice.test.ts tests/unit/core-m5c-property.test.ts tests/unit/core-purity.test.ts tests/unit/web-m5c-ruins-choice.test.ts tests/unit/web-m5b-ai.test.ts tests/unit/web-m5a-fog.test.ts tests/unit/web-boundary.test.ts`
4. `npm run mbt:f7:fresh`（または `npm test` と `npm run build` の両方）
5. `npm test` & `npm run build`
6. `tests/regressions/itf/` に `.gitkeep` のみ、作業ツリークリーン。
7. `docs/handoffs/tasks/M5c-fix1-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
