# タスク定義書: M5a-T04 — Web UI 霧表現・視点切替・用語集更新（TDD 厳守）

- **親ベースライン**: `M5a-T03`（`94af506`）
- **担当**: Claude Code（Sonnet 5.5 / `--model sonnet`）
- **主参照資料**:
  - [`docs/m5a-hybrid-fog-plan.md`](../../m5a-hybrid-fog-plan.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§10 `M5a-01`〜`M5a-06`、`ADR-M5a-01`）
  - [`docs/decisions/open-questions.md`](../../decisions/open-questions.md)（`D-10` 確定、`P2-UI-LAYOUT` は M5a 対象外）
  - [`src/core/observation.ts`](../../../src/core/observation.ts)（`projectObservation`, `isEventObservableBy`, `projectEventsForPlayer`, `ObservationViewer`, `PlayerObservation`, `ObservedTile`, `ObservedUnit`, `ObservedEconomyView`）
  - [`docs/handoffs/tasks/M5a-T02-report.md`](./M5a-T02-report.md) / [`M5a-T03-report.md`](./M5a-T03-report.md)
  - [`docs/glossary.md`](../../glossary.md)

---

## 0. 絶対に守る制約
1. **変更許可範囲**:
   - `index.html`
   - `src/web/controller.ts`, `src/web/board.ts`, `src/web/messages.ts`, `src/web/focus.ts`, `src/web/main.ts`
   - `docs/glossary.md`
   - `tests/unit/web-*.test.ts`（新規 `tests/unit/web-m5a-fog.test.ts`＋既存テストの後方互換維持）
   - `docs/handoffs/tasks/M5a-T04-report.md`
2. **変更禁止範囲**:
   - `formal/` 配下全 18 本の `.qnt`、`src/core/`、`tests/mbt/` は一切変更しない。
   - `P2-UI-LAYOUT`（スマホ時の手番終了/徴兵メニュー配置やタップ時の左上スクロール戻し等の PoC レイアウト調整）は合意済み対象外のため変更しない。
   - `index.html` のインライン SVG favicon（`M4b` S01 修正）は削除・破壊しない。
   - `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。
3. **TDD（Red → Green → Refactor）**:
   - 先に `tests/unit/web-m5a-fog.test.ts` を書いて失敗（Red）を確認してから、UI・コントローラ・盤面・ログ・用語集を実装し、全合格（Green）・整理（Refactor）すること。
4. **情報漏洩ゼロ原則**:
   - Web UI の描画関数・詳細表示・HUD・戦闘/長距離プレビュー・行動枠・VP 内訳・ログは、すべて `projectObservation(game, effectiveViewer)` および `isEventObservableBy(...)` のフィルタ結果のみを参照すること。生の `game.tiles`, `game.units`, `game.treasury`, `game.science`, `game.connectedTiles`, `game.exploredRuinsCount`, `game.vpBreakdown`, `game.remainingSlots`, `game.maxSlotsThisTurn` から視界外・相手秘匿情報を描画や DOM 属性（`data-*`・`title`・`aria-label`・テキスト）に一切出さないこと。
5. **非バッククォート原則・日本語コミット**:
   - コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 実装仕様

### 1-1. UI コントロール（`index.html` / `src/web/main.ts` / `src/web/controller.ts`）
1. **`#fog-enabled`（チェックボックス）**:
   - 既定 ON（`checked`、`DEFAULT_RULE_CONFIG.fogEnabled === true` 準拠）。例: `戦場の霧`。
   - 切替（または `#restart`）時は現在の `boardPreset`・`seaPassable`・`fogEnabled`（および `uncheckedMode`）を維持して `createRuleConfig({ ...DEFAULT_RULE_CONFIG, fogEnabled, seaPassable })` で再初期化する。
2. **`#view-mode`（`<select>`）**:
   - 選択肢: `active`（「手番視点（既定）」）、`A`（「A視点」）、`B`（「B視点」）、`God`（「全公開（God）」）。
   - `effectiveViewer(app): ObservationViewer` は `app.viewMode === "active" ? app.game.activePlayer : app.viewMode` とする。
   - `#view-mode` 変更時は `EngineState` を一切変更せず即座に再描画する。
3. **フォーカス管理（`src/web/focus.ts`）**:
   - `FOCUS_ORDER` / `FocusTargetId` に `#fog-enabled`・`#view-mode` を整合的に登録し、`web-focus.test.ts` と整合させる。

### 1-2. 観測射影ベースの描画・操作制限（`src/web/controller.ts` / `src/web/board.ts`）
1. **非手番視点での読み取り専用ガード**:
   - `effectiveViewer !== "God" && effectiveViewer !== game.activePlayer` かつ `game.status === "Playing"` のとき、画面上の盤面選択・操作ハイライト・行動ボタン（施設建設・徴兵・技術解禁・追加研究・手番終了など。または操作ボタンを `disabled` にし移動/攻撃対象ハイライトを出さない）で相手手番の行動可能情報や `remainingSlots` を漏らさない。
2. **盤面 SVG の 3 段階視覚化（`src/web/board.ts`）**:
   - `obs = projectObservation(game, effectiveViewer)` の `obs.tiles` と `obs.units` のみを入力とする（`BoardTileView` 等に `visibility`, `unitSeen` 等を反映）。
   - **`Unexplored`（`data-visibility="Unexplored"`）**:
     - 暗色の霧塗りつぶしとし、ラベルは `?` とする。地形・特徴（森/山/遺跡/海）・道・施設・領有・首都・通行量を一切描画しない（`aria-label` や `title` 等にも出さない）。
     - ただし `obs.units` にそのマス上の敵部隊が存在する場合（`unitSightTiles` による 1 歩外視認）は、未探索霧タイルの背景・`?` の上に部隊マーカー（`data-unit-seen="true"`, HP 等）を重ねて描画し、タイル下地は `Unexplored` のまま保つ。
   - **`Explored`（`data-visibility="Explored"`）**:
     - 通常より明度/彩度を抑えた記憶スタイル＋短い印 `記憶`（例: 右上または下部サブ印で他の文字と重ならない配置）を描画し、`obs.tiles[t].snapshot`（凍結された領有・施設・道・通行量等）と静的地形/特徴/首都のみを描く。
   - **`Visible`（`data-visibility="Visible"`）**:
     - 現行どおりの live 表現を描画する。
   - すべてのタイルの `<text>` 要素が `getBBox()` でヘクス境界から はみ出さず、ラベル同士・部隊マーカーと重ならないこと（1440×1000 / 1280×720 / 390×844 の 3 ビューポートで確認）。
3. **攻撃・長距離プレビューの非漏洩**:
   - 選択中の味方部隊から攻撃可能・射程内にある敵部隊のうち、相手マスの `obs.tiles[pos].visibility !== "Visible"`（`Unexplored` や `Explored` の 1 歩外視認対象）に対しては、実際の地形（森 +1 等）や防衛施設から計算した数値プレビュー（`攻(2/1)` や `射(1/1)` 等）を出さない。
   - 非 `Visible` マス上の長距離射程ターゲットには `射(?)`（かつ `data-ranged-counter` 等で地形/防衛有無を推測できる属性を付けない）、近接対象には `攻(?)` と表示する。`visibility === "Visible"` のときだけ従来のダメージ数値予測を表示する。

### 1-3. タイル詳細・経済 HUD・ログフィルタ（`src/web/controller.ts` / `src/web/messages.ts`）
1. **タイル詳細（`describeTileDetail`）**:
   - `obs.tiles[tileId]` のみに基づき、`Unexplored` なら座標＋`未探索（視界外）`（1 歩外視認の敵部隊がいる場合のみ部隊名・HP を表示）のみとし、地形・特徴・施設・領有・通行量・遺跡有無を漏らさない。
   - `Explored` なら `探索済み（記憶・視界外）`＋スナップショット内容（最後に視界内にあった時点の領有・施設・道等）と静的地形・特徴・首都を表示する。
2. **経済 HUD・ターン/行動枠・VP 内訳（`buildEconomyHud` / `renderEconomyHudHtml` / status）**:
   - `obs.economy[p].shown === false` の勢力は `資金 ? / 科学 ? / 連結 ? / 遺跡 ?` のように秘匿表示し、`data-economy-shown="false"` を付与する。
   - `obs.remainingSlots === null`（霧あり・相手手番の観測時）は `残り行動枠: 非公開` として実残数を出さない。
   - `obs.vpBreakdown === null`（霧あり進行中）は VP 内訳数値を非表示とし、決着後・`God`・霧なし時のみ全公開表示する。
3. **イベントログ・拒否表示（`visibleTo` タグ付きフィルタ）**:
   - コマンド成功時は各 `GameEvent` ごとに `isEventObservableBy(ev, "A", before, after)` / `isEventObservableBy(ev, "B", before, after)` を評価してログ項目へ `visibleTo`（`"A"` / `"B"` の集合、`God` は常に閲覧可）を保存する。
   - コマンド拒否時は実行側勢力 `actor` のみ閲覧可とする。
   - 表示時には現在の `effectiveViewer` で可視なログのみを描画するため、手番交代や `#view-mode` 切替を行っても、相手の手番の秘匿移動（視界外 `UnitStepped`）・施設建設・徴兵・研究・解禁や拒否理由が絶対に露出しないこと。

### 1-4. 用語集（`docs/glossary.md`）と後方互換テスト
1. **`docs/glossary.md`**:
   - M5a の用語節（戦場の霧 / 未探索 Unexplored / 探索済み Explored / 視界内 Visible / スナップショット / 1 歩外視認 unitSightTiles / 通過時非周囲公開 / 手番終了周囲公開 / 観測射影 PlayerObservation / 視点切替 / `fogEnabled` / `M4B_RULE_CONFIG` 等）を追加し、既存用語番号・形式と揃える。
2. **既存 Web テストと新規 `tests/unit/web-m5a-fog.test.ts`**:
   - 既存 M3 / M4a / M4b Web テスト（`tests/unit/web-*.test.ts`）のうち「開始直後から敵軍・全盤面・両経済が見える」ことを前提としたテストは、`createAppState({ config: M4B_RULE_CONFIG })` / `fogEnabled: false` または `God` 視点等を使って後方互換として検証する（ルールの意図を弱めない）。
   - 新規 `tests/unit/web-m5a-fog.test.ts` に TDD で以下をテストする:
     - 既定が `fogEnabled: true` かつ `viewMode: "active"` で始まること
     - 初期状態で相手首都のみ `Explored`・他未達マスが `Unexplored`・敵経済が `shown: false` であること
     - `Explored` の敵首都や他マスでの敵行動が `Explored` スナップショットを更新せず漏れないこと
     - 移動途中マス（周囲未開放）→ 手番終了（周囲 1 マス公開）が SVG `data-visibility` に反映されること
     - `Unexplored` タイル上の 1 歩外敵部隊描画（`data-unit-seen="true"`）と下地未探索維持、および `射(?)` / `攻(?)` の非漏洩（数値プレビュー・反撃予測なし）
     - `#view-mode`（`active` / `A` / `B` / `God`）切替で盤面・HUD・タイル詳細・ログ（`visibleTo`）が即時に切り替わり、相手の秘匿ログ/残行動枠が漏れないこと
     - `#fog-enabled` トグルによる霧 ON/OFF 再初期化と、決着時（科学勝利/首都陥落/VP 決着）の全タイル/全経済/VP 内訳全公開

---

## 2. 検証要件・報告
1. `npm run typecheck`
2. `npm test`
3. `npm run build`
4. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（18 本無変更確認）および `git diff --name-only`（`src/core/`・`formal/`・`tests/mbt/` 無変更確認）
5. **実ヘッドレス Chrome（3 ビューポート: `1440x1000`, `1280x720`, `390x844`）での生 UI 検証**:
   - Vite を起動して実際に Chrome で操作し、霧 ON（既定）で `Unexplored`（`?`）、`Explored`（`記憶`）、1 歩外敵部隊、視点切替（`active` / `A` / `B` / `God`）、相手経済 `?`、SVG 全 `<text>` の `getBBox()` 重なり 0・ヘクス外はみ出し 0、404 / `console.error` / `pageerror` 0 件を実測すること。検証用の一時 Chrome / Vite プロセス・一時ディレクトリはすべて終了・削除すること。
6. `docs/handoffs/tasks/M5a-T04-report.md` を作成し、上記実測値・SVG 計測結果・追加/更新テスト一覧をまとめること。
7. 日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットし、`tests/regressions/itf/` に `.gitkeep` 以外が残らないことを確認すること。
