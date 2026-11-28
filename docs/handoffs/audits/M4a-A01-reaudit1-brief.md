# 監査指示書：M4a-A01-reaudit1（修正確認および Pass 1 + Pass 2 統合監査）

- 対象フェーズ: M4a 独立監査（Reaudit 1 / Consolidation）
- 担当モデル: Codex（GPT-6.2 Sol）
- 参照する先行レポート:
  - Pass 1: `docs/handoffs/audits/M4a-A01-sol-report.md`（指摘 `M4a-A01-S01`〜`S06`）
  - Pass 2: `docs/handoffs/audits/M4a-A01-luna-report.md`（PASS・指摘 0 件）
- 修正実装コミット・報告:
  - `M4a-T04-fix1a`（`4cc8249` / `docs/handoffs/tasks/M4a-T04-fix1a-report.md`）：`S03`, `S06`, `S05` 対応
  - `M4a-T04-fix1b`（`d4ced85` / `docs/handoffs/tasks/M4a-T04-fix1b-report.md`）：`S01`, `S02`, `S04` 対応
- 最終出力ファイル: **`docs/handoffs/audits/M4a-A01-audit-report.md`**

---

## 0. 監査の基本原則

1. **一次情報の独立検証**: 修正レポートの記載をそのまま信用せず、仕様スナップショット（`docs/spec/game-design-v0.2.md`、`docs/decisions/decision-log.md`、`docs/m4a-domestic-terrain-plan.md`）、形式モデル（`formal/`）、TS 実装（`src/`）、ビルド成果物、実テスト・実ブラウザ操作結果から直接検証すること。
2. **M1〜M3 不変境界の確認**: M1〜M3 の 12 本の `.qnt` ファイルの SHA-256 が `docs/handoffs/reports/m3-verification.md` および `m4a-verification.md` の値と一致しており、回帰がないこと。
3. **新規デグレード・副作用の探索**: `fix1a` / `fix1b` の修正によって、クリック操作、キー操作、モバイル/デスクトップ表示、形式検証、MBT 回帰などに新たな不具合が生じていないかも検証すること。

---

## 1. 個別指摘（S01〜S06）の再検証項目

### 1.1 `M4a-A01-S01`（Major：Tab フォーカス可視化とカーソル同期）
- `index.html`、`src/web/focus.ts`、`src/web/controller.ts`、`src/web/main.ts` を精査すること。
- ヘッドレスブラウザ（Playwright / Chrome）で実際にアプリを起動し、以下を実測検証すること：
  1. ネイティブ `Tab` キーでタイル要素（`g[data-tile-id]`）へ移動したとき、高コントラストのフォーカス表示（`:focus-visible` の可視枠）が適用され、`app.cursorTile`（盤面ハイライト）が即座に同期し、再描画後もフォーカス要素が維持されること。
  2. 同期した状態で `Enter` / `Space` を押した際、ハイライトおよびフォーカス表示と一致するタイルに対して選択・行動が実行されること。
  3. **副作用チェック**: マウスクリック（`pointerdown`〜`click`）による選択・移動が、`focusin` 同期や再描画による DOM 差し替えで邪魔されず確実に機能すること。
  4. `Esc` キーでフォーカスを手放した後も `cursorTile` が保持され、その後に再度 `Tab` で別タイルへ入ると再同期されること。

### 1.2 `M4a-A01-S02`（Major：SVG 重なり解消・狭小ビューポート可読性・`#tile-detail`）
- `src/web/board.ts`、`index.html`、`src/web/controller.ts`、`src/web/main.ts`、`tests/unit/web-board.test.ts` を精査すること。
- ヘッドレスブラウザ上で **`1440x1000`・`1280x720`・`390x844`** の 3 ビューポートを実測検証すること：
  1. 盤面上の SVG `<text>` 要素の実測 `getBBox()`（同一タイル内に所有・通行・道・補給・収穫・施設複数・回復/終領・ユニット・行動済・印が載る最多表示状態を含む）について、垂直・水平とも **重なり 0 件** かつ六角形境界内に収まっていること。
  2. `390x844`（および `1280x720`）において、`#board` がスクロール可能で SVG が極端に縮小されず、スクロール状態で盤面内最小文字の CSS 実測サイズが可読サイズ（概ね 10px 以上）を保っていること。またデスクトップ表示（`1440x1000`）が破綻していないこと。
  3. `#tile-detail` が通常本文サイズ（`>= 13px〜14px`）で、カーソル移動・選択・建設・徴兵・戦闘・手番経過に応じて全詳細（地形・座標・所有・補給・通行/道・収穫・施設・遺跡・部隊）を正確にライブ更新すること。

### 1.3 `M4a-A01-S03`（Major：F4 致死反撃時の攻撃側除去不変条件）
- `formal/f4_domestic_combat.qnt` の `invF4_P08_HpAndCombat`・`propF4Transitions`・`stepSurviveLethalCounter`、および `docs/handoffs/reports/m4a-verification.md` を精査すること。
- `formal/f4_domestic_combat.qnt` の SHA-256 がレポートと一致すること、および致死反撃で攻撃側が HP1 等で盤上に残る不正遷移を TLC が実際に検出し拒絶する（`f4-tlc-neg-survive-counter-p08` の反例検出と `f4-tlc-main` / `f4-tlc-two-turns` の通過、必要に応じ小規模モデルでの直接検証）ことを確認すること。

### 1.4 `M4a-A01-S04`（Minor：disabled 化ボタンからのフォーカス喪失防止）
- `src/web/focus.ts`、`src/web/main.ts`、`tests/unit/web-focus.test.ts` を精査すること。
- 実ブラウザ上で、建設ボタン（`#build-economic` 等）、徴兵ボタン（`#recruit`）、選択解除（`#deselect`）、手番終了（`#end-turn`）をキーボードフォーカスした状態から実行し、再描画後に元ボタンが `disabled` になった際、`document.activeElement` が `BODY` に落ちず決定論的な有効操作要素（他ボタン／カーソルタイル／リセットボタン）へ移ることを実測確認すること。

### 1.5 `M4a-A01-S05`（Minor：F4 文言・コメント・レポート整合）
- `formal/f4_domestic_combat.qnt`、`tests/mbt/models/f4_combat_mbt.qnt`、`scripts/run-m4a-quint-suite.mjs`、`docs/handoffs/tasks/M4a-T01-report.md`、`docs/handoffs/reports/m4a-verification.md` の記述が実装された状態探索範囲・性質・コメントと一致していること。

### 1.6 `M4a-A01-S06`（Minor：OS `TMPDIR` への `SANY*` 残存ゼロ）
- `scripts/formal-jvm.mjs`、`scripts/formal-checks.mjs`、`tests/unit/formal-jvm-tmpdir.test.ts` を精査すること。
- `apalacheServerJavaArgs` と `runWithSessionTmp` が OS の `TMPDIR` を汚さず終了後にセッションディレクトリを確実削除することを確認すること（必要なら軽量な Quint コンパイル／検証呼び出しで OS `TMPDIR` の `SANY*` 前後差分を確認）。

---

## 2. 全体コマンド検証と最終統合レポート出力

以下を独立確認（既存の作業コピー破壊を避けつつ、必要に応じ隔離コピー等も併用）すること：
- `npm run typecheck`
- `npm run quint:check`
- `npm test`
- `npm run mbt:fresh`
- `npm run mbt:f4:fresh`
- `npm run build`
- `tests/regressions/itf/` に回帰ファイルが残っていないこと（`.gitkeep` のみ）
- 14 本の `.qnt` ファイルの SHA-256 一致（特に M1〜M3 の 12 本が `m3-verification.md` と同一）

検証完了後、Pass 1（`M4a-A01-sol-report.md`）・Pass 2（`M4a-A01-luna-report.md`）・Reaudit 1 の全結果を統合した **`docs/handoffs/audits/M4a-A01-audit-report.md`** を作成すること。

レポートには必ず以下を含めること：
1. 総合判定（**`APPROVE`** または **`REQUEST_CHANGES`**）および集計（Blocker / Major / Minor / Question 件数）
2. S01〜S06 それぞれの検証方法・実測エビデンス・最終ステータス（RESOLVED 等）
3. 新規破壊テスト・実ブラウザ実測（3 ビューポート `getBBox()`・Tab・クリック・フォーカスフォールバック・OS `TMPDIR` 等）の結果詳細
4. Pass 2（`M4a-A01-luna-report.md`）および形式検証サマリーとの統合確認結果
5. 次ステップへの勧告（`APPROVE` 時は Step 6 最終確認へ進めてよい旨を明記）
