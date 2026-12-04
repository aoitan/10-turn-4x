# タスク定義書: M5b-T02 — Web UI の AI 対戦モード・自動進行・思考秘匿・用語集更新（TDD 厳守）

- **親ベースライン**: `7ce96a2`（`M5b-T01` TS コア決定論 AI 実装・コミット）
- **担当**: Claude Code（Sonnet 5.5 / `--model sonnet`）
- **主参照資料**:
  - [`docs/m5b-ai-plan.md`](../../m5b-ai-plan.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§11 `M5b-01`〜`M5b-06`）
  - [`docs/handoffs/tasks/M5b-T01-report.md`](./M5b-T01-report.md)
  - [`src/core/engine.ts`](../../../src/core/engine.ts)（M5b 再エクスポート: `AI_PROFILES`, `AiProfile`, `stepAiPlayer`, `runAiTurn`, `AiStepOutcome` 等）
  - [`docs/glossary.md`](../../glossary.md)

---

## 0. 絶対に守る制約
1. **変更許可範囲**:
   - `index.html`
   - `src/web/controller.ts`, `src/web/board.ts`, `src/web/messages.ts`, `src/web/focus.ts`, `src/web/main.ts`
   - `docs/glossary.md`
   - `tests/unit/web-*.test.ts`（新規 `tests/unit/web-m5b-ai.test.ts`＋既存テスト必要時整合）
   - `docs/handoffs/tasks/M5b-T02-report.md`
2. **変更禁止範囲**:
   - `formal/` 配下全 18 本の `.qnt`、`src/core/`、`tests/mbt/` は一切変更しない。
   - `P2-UI-LAYOUT`（スマホ時の手番終了/徴兵メニュー配置・スクロール戻し等の PoC レイアウト調整）は変更しない。
   - `index.html` のインライン SVG favicon を維持する。
   - `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。
3. **既存 M5a / 390 タッチ保護**:
   - `M5a-T04` / `M5a-T04-fix1` のすべての情報漏洩ゼロ規則（`S01`〜`S04`・`Q01`）と 390×844 タッチ 1 タップ選択・移動（`PointerFocusGuard`）を壊さないこと。
4. **TDD（Red → Green → Refactor）**:
   - 先に `tests/unit/web-m5b-ai.test.ts` を書いて Red を確認してから本体を実装し、Green・整理まで行うこと。
5. **非バッククォート原則・日本語コミット**:
   - コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 実装仕様

### 1-1. UI コントロール（`index.html` / `src/web/focus.ts` / `src/web/main.ts`）
1. **`index.html` に AI 対戦コントロールを追加**（既存コントロールの ID・既定値は維持、`#fog-enabled` は既定 checked、`#view-mode` は既定 `active`）:
   - `#match-mode`（`<select>`）:
     - `human-vs-human`（既定・`人間 vs 人間`）
     - `human-vs-ai`（`人間（勢力A） vs AI（勢力B）`）
     - `ai-vs-human`（`AI（勢力A） vs 人間（勢力B）`）
     - `ai-vs-ai`（`AI vs AI（観戦）`）
   - `#ai-profile`（`<select>`）:
     - `balanced`（既定・`バランス`） / `aggressive`（`攻撃重視`） / `science`（`科学重視`）
   - `#ai-auto`（`<input type="checkbox" checked>`）: `AI 自動進行`（約 250ms 間隔で AI 手番を自動進行）
   - `#ai-step`（`<button type="button">`）: `AI 1手進める`
   - `#ai-run-turn`（`<button type="button">`）: `AI 手番完了`
   - `#ai-status`（ステータス表示領域）: AI 状態・思考理由表示欄（非公開条件は §1-2 参照）
2. **`src/web/focus.ts`**:
   - `FocusTargetId` および `FOCUS_ORDER` に `match-mode`, `ai-profile`, `ai-auto`, `ai-step`, `ai-run-turn` を登録し、`focus.test.ts` / `web-m5a-fog.test.ts` のフォーカス順と整合させる。
   - `#ai-step` / `#ai-run-turn` 操作後にそのボタンが無効化されても `document.activeElement` が `BODY` に落ちないよう `pickFocusFallback` と連動させる。

### 1-2. 対戦モード・視点・非漏洩・タイマー安全制御（`src/web/controller.ts` / `src/web/messages.ts` / `src/web/main.ts`）
1. **状態フィールドと公開関数（`src/web/controller.ts`）**:
   - `MATCH_MODES = ["human-vs-human", "human-vs-ai", "ai-vs-human", "ai-vs-ai"] as const`、`MatchMode = (typeof MATCH_MODES)[number]`
   - `AppState` に `matchMode: MatchMode`（既定 `"human-vs-human"`）、`aiProfile: AiProfile`（既定 `"balanced"`）、`aiAutoPlay: boolean`（既定 `true`）、`aiBlockedUnexplored: readonly TileId[]`（AI 手番内の `ImpassableTerrain` 未探索記憶、手番切替/ゲーム再開でクリア）、`lastAiDecision: { readonly player: PlayerId; readonly decision: AiDecision; readonly fallback: boolean } | null` を追加。
   - **重要: 人間固定視点（`effectiveViewer`）**:
     - `viewMode === "active"` かつ `matchMode === "human-vs-ai"` なら **AI 手番中でも常に `"A"`**。
     - `viewMode === "active"` かつ `matchMode === "ai-vs-human"` なら **AI 手番中でも常に `"B"`**。
     - `human-vs-human` または `ai-vs-ai` で `viewMode === "active"` なら従来どおり `game.activePlayer`。
     - これにより、`human-vs-ai` / `ai-vs-human` で AI の手番が自動進行していても、人間の画面に AI 側の視界・資金・科学・ログが一瞬も切り替わって漏れない。
   - **AI 手番判定と操作ガード（`isAiTurn(app)`）**:
     - `playerIsAi(matchMode, player)`・`isAiTurn(app)`（`status === "Playing" && playerIsAi(app.matchMode, app.game.activePlayer)`）。
     - `isAiTurn(app)` の間は、人間の盤面移動・攻撃・建設・徴兵・技術解禁・追加研究・`endCurrentTurn` を無効/拒否（既存の `isReadOnlyView` または同等ガードに統合。ただし `isAiTurn` でも人間視点 `human-vs-ai` 中なら自分の手番に戻るまで読み取り専用で盤面カーソル閲覧・視点切替等は可能）。
   - **操作関数**:
     - `setMatchMode(app, mode)`: 設定切替時に安全に適用（`aiBlockedUnexplored`・`lastAiDecision`・選択状態をクリア。現在の盤面・設定のまま途中切替可、または仕様に合う一貫動作とし、テストで明示）。
     - `setAiProfile(app, profile)` / `toggleAiAutoPlay(app)`
     - `advanceAiStep(app)`: `isAiTurn(app)` でなければ変更なし。`stepAiPlayer(app.game, { profile: app.aiProfile, blockedUnexploredTiles: app.aiBlockedUnexplored })` を実行し、各ステップ前後で `isEventObservableBy` ＋ `projectEventForViewer` を使った通常コマンドと**まったく同じルール**で `app.log` にイベントを積み（`visibleTo` と `textByViewer` を厳格付与！）、`aiBlockedUnexplored`（手番が替わったら `[]` にリセット）と `lastAiDecision` を更新する。選択中の `selectedUnitId` が消滅/移動した場合は整合的に掃除する。
     - `advanceAiTurn(app)`: `advanceAiStep` を最大 `MAX_AI_STEPS_PER_TURN` 回（手番が相手へ渡るか `status === "Finished"` まで）安全に反復し、1 手ずつ同様にログを積む。
2. **AI 思考理由・状態表示の非漏洩（`formatAiStatus` / `#ai-status`）**:
   - `visibleAiStatus(app)`（または `messages.ts` の整形関数）:
     - `matchMode === "human-vs-human"` かつ `lastAiDecision === null`: 非強調/待機文言（例: `対戦: 人間 vs 人間`）。
     - 霧あり進行中（`game.config.fogEnabled && game.status === "Playing"`）で、人間が対局しているモード（`human-vs-ai` / `ai-vs-human`）かつ `effectiveViewer !== "God"` かつ `effectiveViewer !== lastAiDecision?.player` の場合:
       - **絶対に `decision.reason` や選んだマス/建設予定/内部思考を出さない！**（例: `AI（勢力B）思考・行動中` のみ表示し、人間の手番へ戻ったら直前の AI 内部理由も隠す）。
     - `God` 視点、決着後（`status === "Finished"`）、`!game.config.fogEnabled`、または `ai-vs-ai`（観戦モード）で `effectiveViewer === "God" || effectiveViewer === lastAiDecision.player`: `decision.reason`（評価点・選んだ手など）を表示可。
3. **タイマー制御の安全性（`src/web/main.ts`）**:
   - AI 自動進行タイマーは常に単一ハンドル（`let aiTimerId: number | null = null`）で管理し、`clearAiTimer()` を状態更新（モード変更・手動 `ai-step` / `ai-run-turn`・盤面変更・霧トグル・リスタート・アンチェック切替・決着・アンロード）のたびに必ず先に呼ぶ（二重タイマー・古いタイマー発火・決着後の実行ゼロ）。
   - Vite / Chrome 上で約 250ms 間隔で `isAiTurn(app) && app.aiAutoPlay` のときだけスケジュールする。
   - **重要**: 自動タイマー起動前の既定は `human-vs-human` なので、通常の `/` を開いた既存のテスト・人間の手動操作には勝手なタイマーが一切走らない。

### 1-3. 用語集（`docs/glossary.md`）と既存境界テスト
1. **`docs/glossary.md`**:
   - M5b の用語節を追加（決定論ヒューリスティック AI / 観測射影入力 `AiDecisionContext` / 非チート情報非干渉 / プロファイル 3 種 / 対戦モード 4 種 / AI 手番中の固定人間視点 / 思考理由の秘匿 / 未探索障害マスの記憶）。
2. **`tests/unit/web-boundary.test.ts`**:
   - 従来の「M4a/M4b/M5a では AI は対象外」表現の境界テストを M5b（`src/core/ai.ts` 経由の決定論ヒューリスティック AI 連携は許可、強化学習・P2-UI-LAYOUT・BGM/SE・本番アートは依然範囲外）へ整合更新する。
3. **新規 `tests/unit/web-m5b-ai.test.ts`（TDD 先行作成）**:
   - 既定が `matchMode: "human-vs-human"`, `aiProfile: "balanced"`, `aiAutoPlay: true` であること
   - `human-vs-ai` で AI 手番（勢力 B）中も `effectiveViewer === "A"` に固定され、DOM/SVG・経済 HUD・詳細・`visibleLog`・`#ai-status` に AI の秘匿情報・`decision.reason`・秘匿移動/建設ログが一切出ないこと（非干渉確認＋`God` 視点で理由が出る対照）
   - `ai-vs-human` で AI 手番（勢力 A）中も `effectiveViewer === "B"` に固定されること
   - `isAiTurn` 中は人間の操作ボタン（移動/攻撃/建設/徴兵/技術/追加研究/手番終了）が無効化されること
   - `advanceAiStep` / `advanceAiTurn` で A→B 手番が進み、AI 行動が通常のイベントログ（`visibleTo`・`textByViewer`・S03 補正マスク・S04 決着後全公開込み）として記録されること
   - 3 プロファイル切替と、`ai-vs-ai` で 10 ターン以内の決着まで到達でき、決着後は全部隊・全経済・`decision.reason`・全過去ログが閲覧できること
   - `index.html` の新 ID（`#match-mode`, `#ai-profile`, `#ai-auto`, `#ai-step`, `#ai-run-turn`, `#ai-status`）＋インライン SVG favicon 維持、`FOCUS_ORDER` 登録、`docs/glossary.md` M5b 節の記載確認

---

## 2. 検証要件・報告
1. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（18 本無変更）
2. `git diff --name-only` 確認（`src/core/`・`formal/`・`tests/mbt/` 無変更）
3. `npm run typecheck`
4. `npm test`
5. `npm run build`
6. **実ヘッドレス Chrome 検証（3 ビューポート: `1440×1000`, `1280×720`, `390×844`）**:
   - `human-vs-ai` で人間（A）が手番終了すると AI（B）が自動または `#ai-step` / `#ai-run-turn` で手番を完遂して A の手番へ戻ること、その間に A の画面に B の秘匿情報・`decision.reason`・秘匿ログが露出しないこと。
   - `ai-vs-ai`（自動進行含む）で決着まで到達し、エラー・タイマー例外・停止不良がないこと。
   - 390×844 タッチ入力で `#10` 1 タップ選択→`#11` 1 タップ移動が引き続き動作すること（S02 非破壊）。
   - 全 3 ビューポートで SVG `getBBox()` 重なり 0・ヘクス外はみ出し 0・404 / `console.error` / `pageerror` 0。検証用 Chrome / Vite / 一時ファイルを完全削除。
7. `tests/regressions/itf/` が `.gitkeep` のみ確認。
8. `docs/handoffs/tasks/M5b-T02-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
