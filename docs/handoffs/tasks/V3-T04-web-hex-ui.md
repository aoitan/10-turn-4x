# タスク指示書：V3-T04（v0.3 ヘクス＋キーボード対応 Web ルール確認 UI・用語集刷新）

- 親仕様：[`docs/spec/game-design-v0.3-draft.md`](../../spec/game-design-v0.3-draft.md)、[`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§6 `V3-01`〜`V3-10`）、[`docs/decisions/open-questions.md`](../../decisions/open-questions.md)（§5 `V3-Q1`〜`V3-Q4`）、`src/core/*.ts`
- 担当モデル：**Claude Code（Sonnet 5.5）**
- 作業手順：TDD（失敗テスト先行 → 実装 → 全テスト・型検査・Quint・ビルド確認）および日本語コミット規約（**バッククォート禁止**、追加テスト列挙）を厳守すること。
- 完了報告：`docs/handoffs/tasks/V3-T04-report.md` に結果・変更ファイル・追加テスト・実行ログを記録すること。

---

## 絶対不変・境界ルール（厳守）

- `formal/**`、`src/core/**`、`tests/mbt/**`、`tests/unit/core-*`、`docs/handoffs/reports/v3-verification.md`、`scripts/**` は変更しないこと（`src/core/` が UI/DOM/座標計算から完全に独立した状態を維持する）。
- M3 以降の要素（収入・生産・補給接続の経済効果・施設建設UI・徴兵・追加研究・技術伝播・VP計算・霧・クリティカル・長距離攻撃・AI・BGM/SE）は**一切混ぜない**（道路化の視覚表示・`stationedAtTurnStart` 表示の補足程度に留める）。

---

## 実装仕様

### 1. 用語集とメッセージ（`docs/glossary.md`, `src/web/messages.ts`）
1. **`docs/glossary.md`**：v0.3 仕様（ヘクス6近傍、交互逐次ターン A→B、行動枠2、1歩移動・残り移動力2、手番終了時領有、通過非領有、敵首都通過非陥落、`V3-Q2` 不発残留、引き分け `Draw`、時間切れ `D-12`、道路、`COMMAND_REJECTION_REASONS` 14種、および M2-v0.3 未実装リスト）に合わせて全面刷新する。
2. **`src/web/messages.ts`**：
   - すべての `GameEvent`（`UnitStepped`, `MeleeCombatResolved`, `RoadBuilt`, `UnitDefeated`, `TilesCapturedAtTurnEnd`, `PlayerTurnEnded`, `TurnAdvanced`, `GameEnded`）を網羅する純粋フォーマット関数（`assertNever` による網羅保証）。
   - すべての `COMMAND_REJECTION_REASONS`（14種：`GameFinished`, `WrongPhase`, `NotOwnUnit`, `UnitDefeated`, `NoActionSlot`, `NoMovementPoints`, `AlreadyAttacked`, `InvalidTileId`, `NotAdjacent`, `ImpassableTerrain`, `FriendlyOccupied`, `EnemyOccupied`, `NoEnemyAtTarget`, `RevisitInSameTurn`）を、用語集と一致した短く事実ベースの日本語文言へ変換。
   - 決着メッセージ（勝者・`Draw` 引き分け・`TimeUp` 時間切れ＋両軍領土数）および操作ヒント文言。

### 2. キーボード操作ロジック（新規純粋モジュール `src/web/keyboard.ts`、旧 `plot-input.ts` は廃止）
- **DOM 非依存の純粋ロジック**として、`layoutMeta` `(x, y)` を用いたヘクス盤面カーソル移動とキー入力解釈を提供すること（`V3-06`・`V3-Q4`）：
  1. **カーソル移動（矢印キー / WASD / QEZC）**：
     - `ArrowUp` / `W`、`ArrowDown` / `S`、`ArrowLeft` / `A`、`ArrowRight` / `D`：現在カーソルタイルから隣接マス（または盤面全体の中でその視覚方向に最も近い隣接/近傍マス）へ移動する純粋関数 `moveHexCursor(graph, currentTile, direction)`。端で進めないときは現在タイルを維持する。
     - `Q`（左上 NW）・`E`（右上 NE）・`Z`（左下 SW）・`C`（右下 SE）：pointy-top ヘクス斜め4方向の直接カーソル移動もサポートする。
  2. **アクションキー**：
     - `Enter` / `Space`：カーソル上のタイルを選択（部隊未選択なら自軍部隊を選択、部隊選択中ならそのタイルへ1歩移動または攻撃、別自軍部隊の上なら選択切替）。
     - **`Escape`（フォーカス解除／選択解除）**：「1歩だけ動きたい」「別部隊へ切り替えたい」ときに迷わないよう、選択中の部隊 `selectedUnitId` を即座に `null` に戻す。
  3. **フォーム要素保護**：`<textarea>`, `<input>`, `<select>`, `<button>` 自身のフォーカス上での誤奪取を防ぐ判定（例：`shouldIgnoreBoardKey(eventTargetTagName, key)`：`textarea` / `input` / `select` 内では盤面キーを奪わない。`<button>` 上では `Enter`/`Space` をブラウザ標準ボタン押下に譲り、`Escape` は選択解除として許可等）。

### 3. 画面状態コントローラ（`src/web/controller.ts`）
- `SELECTABLE_BOARDS`：`["grid4x5_hex", "grid2x4_hex", "grid3x3_hex"]`（既定盤面はプレイ感の確認しやすい `grid4x5_hex` とし、盤面セレクタで3種を即座に切り替え可能）。
- 状態 `AppState`：
  - `boardId`, `game` (`EngineState`), `selectedUnitId: UnitId | null`, `cursorTile: TileId`, `uncheckedMode: boolean`（不正操作をそのままエンジンへ渡して14種の拒否文言を確認できる検証チェックボックス）, `log`, `lastRejection: string | null`
- 操作関数（DOM 非依存の純粋関数）：
  - `createAppState(boardId)` / `selectBoard(state, boardId)` / `restartGame(state)`
  - `clickOrActivateTile(state, tileId)`:
    - `game.status === "Finished"` なら操作無効（拒否記録または無視、決着後操作ロック）。
    - `selectedUnitId === null`：クリック先に生存自軍部隊がいれば選択。`uncheckedMode` で非自軍/空マスなら `stepUnit` 等を試して拒否文言を確認可能にするか、未選択時クリックのヒントを表示。
    - `selectedUnitId !== null`：同じ部隊を再クリックなら選択解除（1歩止めにも使える！）。別の生存自軍部隊ならそちらへ選択切替。隣接敵部隊なら `attackUnit`、そうでなければ `stepUnit`（`uncheckedMode === false` のときのみUI側でも候補外なら切替/ガイド可能、`uncheckedMode === true` ならそのままエンジンへ渡して `COMMAND_REJECTION_REASONS` を発火させる）。
    - 行動結果：部隊がまだ生存し `mp > 0` なら `selectedUnitId` を維持して続けて2歩目や攻撃を狙えるようにし、`mp === 0` や攻撃後・消滅後は自動で `selectedUnitId = null` に戻す（あるいは `mp === 0` で自動解除）。
  - `deselectUnit(state)`（`Esc` および「選択解除 (Esc)」ボタン用）
  - `endCurrentTurn(state)`（`endPlayerTurn` 呼び出し、次手番へ移行時は新アクティブ勢力の最初の生存部隊へ `cursorTile` を移動すると便利）
  - `moveCursor(state, direction)` / `toggleUncheckedMode(state)`
  - `availableActions(state)`：`endTurn`, `deselect`, `canControlBoard`（`Playing` のみ有効、`Finished` ではすべて無効ロック）

### 4. ヘクス専用 SVG 盤面描画（`src/web/board.ts`）と DOM 配線（`src/web/main.ts`, `index.html`）
- **`board.ts`**（純粋 SVG 文字列生成、DOM 非依存）：
  - `buildHexPolygonPoints(cx, cy, radius)` で **pointy-top 正六角形** を描画（正方形セル描画コードは不要）。
  - **色＋形/記号アクセシビリティ**：
    - 領有：`[A]` 青系塗＋実線枠 / `[B]` 赤系塗＋破線枠 / 中立＋「終領」予定マーク（手番中の自軍部隊が滞在中の非自領Landマスには、手番終了で領有される予定を示すラベル・記号を表示）
    - 地形：`海`（青＋波線記号/文字）、`山`（灰＋`▲山`）、`首都`（`★首都A` / `★首都B`）
    - 道路・通行：通行回数 `通:{n}`、`hasRoad` で `道` バッジと太線装飾
    - 部隊：A軍は円＋`●A0`/`●A1`、B軍は菱形＋`◆B0`/`◆B1`、`HP:{hp} 移:{mp}`、行動済み/未行動表示
    - ハイライト：選択部隊枠、移動可能（`歩`・緑枠）、攻撃可能（`攻`・赤橙太枠）、キーボードカーソル（二重太枠・`カーソル`表示）、各タイル `<g role="button" tabindex="0" data-tile-id="..." aria-label="...">`
  - `renderLegend()` にヘクス・キーボード操作（矢印 / WASD / QEZC / Enter・Space / Esc）と記号の意味を網羅表示。
- **`index.html` & `main.ts`**：
  - 旧「予約（両軍2枠）」パネルを **「手番操作・選択部隊・アクション（手番終了 / 選択解除 Esc / キー操作ガイド / 無制限入力テストモード）」** パネルへ刷新。
  - 作業後メモ枠（M3 前のプレイフィール・キーボード操作感記録用）を維持。
  - `window` / `document` キーダウンリスナーで矢印キー・WASD・QEZC・Enter・Space・Escape を配線（テスト可能なハンドラ関数に分離すること）。

---

## テストと検証要件（厳守）

1. **旧テスト削除・刷新**：
   - `tests/unit/web-plot-input.test.ts` を削除し、`tests/unit/messages.test.ts`、`tests/unit/web-keyboard.test.ts`、`tests/unit/web-controller.test.ts`、`tests/unit/web-board.test.ts`、`tests/unit/web-boundary.test.ts`、`tests/unit/web-labels.test.ts`、`tests/unit/web-memo.test.ts` を TDD（Red → Green）で刷新・追加すること。
   - キーボード操作（WASD / 矢印 / QEZC による3盤面すべてのカーソル移動、Enter/Space での選択・1歩移動・攻撃、Esc でのフォーカス解除、textarea 入力中のキー保護）、14種拒否理由・8種イベント網羅、決着後操作ロック、`src/core` UI 非依存、用語集一致を必ず検証すること。
2. **全リポジトリ最終確認コマンド（すべて終了コード 0）**：
   - `npm run typecheck`
   - `npm run quint:check`
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run build`
3. **`docs/handoffs/tasks/V3-T04-report.md`** を作成し、日本語コミットメッセージ（バッククォート禁止・追加テスト列挙）で `main` にコミットして終了すること。
