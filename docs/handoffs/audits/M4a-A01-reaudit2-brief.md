# 監査指示書：M4a-A01-reaudit2（最終修正確認および Pass 1 + Pass 2 統合監査）

- 対象フェーズ: M4a 独立監査（Reaudit 2 / Consolidation）
- 担当モデル: Codex（GPT-6.2 Sol）
- 参照する先行レポート:
  - Pass 1: `docs/handoffs/audits/M4a-A01-sol-report.md`（指摘 `M4a-A01-S01`〜`S06`）
  - Pass 2: `docs/handoffs/audits/M4a-A01-luna-report.md`（PASS・指摘 0 件）
- 修正実装コミット・報告:
  - `M4a-T04-fix1a`（`4cc8249` / `docs/handoffs/tasks/M4a-T04-fix1a-report.md`）：`S03`, `S06`, `S05` 初回対応
  - `M4a-T04-fix1b`（`d4ced85` / `docs/handoffs/tasks/M4a-T04-fix1b-report.md`）：`S01`, `S02`, `S04` 初回対応
  - `M4a-T04-fix2a`（`f6543ef` / `docs/handoffs/tasks/M4a-T04-fix2a-report.md`）：`S05` 探索範囲コメント整合・`m4a-verification.md` 再生成
  - `M4a-T04-fix2b`（`ab58cdc` / `docs/handoffs/tasks/M4a-T04-fix2b-report.md`）：`S01` 盤面外 `pointerup` 同期・矢印/`disabled` 時スクロール追従、`S04` 可視領域内フォーカス追従、`fakeJavaDir` レース解消
- 最終出力ファイル: **`docs/handoffs/audits/M4a-A01-audit-report.md`**

---

## 0. 監査の基本原則

1. **一次情報の独立検証**: 実装・修正報告書の記述をそのまま信用せず、仕様スナップショット（`docs/spec/game-design-v0.2.md`、`docs/decisions/decision-log.md`、`docs/m4a-domestic-terrain-plan.md`）、形式モデル（`formal/`）、TS 実装（`src/`）、ビルド成果物、実テスト・実ブラウザ操作結果から直接検証すること。
2. **作業ツリーのクリーン維持**: 検証用の一時ファイル・隔離コピー・Chrome プロファイルは `/tmp` など作業ツリー外に配置し、監査完了後に削除すること。ワークスペース内は最終出力 **`docs/handoffs/audits/M4a-A01-audit-report.md`** の作成のみを行うこと（既存ファイルを編集・削除しないこと）。
3. **M1〜M3 不変境界の確認**: M1〜M3 の 12 本の `.qnt` ファイルの SHA-256 が `docs/handoffs/reports/m3-verification.md` と一致し、`formal/` 全 14 本が `docs/handoffs/reports/m4a-verification.md` と一致していること。

---

## 1. 個別指摘（S01〜S06）の再検証項目

### 1.1 `M4a-A01-S01`（Major：Tab フォーカス可視化・ポインター切替・矢印スクロール追従）
ヘッドレス Chrome で **`1440×1000`・`1280×720`・`390×844`** の 3 ビューポートについて実測検証すること：
1. ネイティブ `Tab` キーでタイル要素（`g[data-tile-id]`）へ移動したとき、高コントラストな `:focus-visible` 表示が適用され、`app.cursorTile`（`data-cursor`）が同期し、再描画後も同 ID タイルに DOM フォーカスが維持され、`Enter` / `Space` が一致するタイルへ作用すること。
2. **盤面外 `pointerup` 後の Tab 同期（`fix2b` 検証）**: 7×7 で `#0` 上にて `pointerdown` し、盤面外へ移動して `pointerup`（`click` なし）を行い、続けて `Esc` → `Tab` 連打 → `Enter` を行っても `PointerFocusGuard` が残留せず、`document.activeElement` と `data-cursor` が全ステップで一致すること。同時に通常のマウスクリック選択・移動（`pointerdown -> focusin -> pointerup -> click`）に干渉しないこと。
3. **矢印キー移動での可視領域追従（`fix2b` 検証）**: 7×7 で `#1` から右矢印キーで右端（`#3`, `#5`, `#6` 等）へ移動した際、`#board.scrollLeft` が追従し、対象タイルが `#board` およびウィンドウの可視矩形内に収まっていること。

### 1.2 `M4a-A01-S02`（Major：SVG 重なり解消・狭小ビューポート可読性・`#tile-detail`）
上記 3 ビューポートにおいて実測検証すること：
1. 盤面上の全 SVG `<text>` 要素（最多表示状態を含む）の実測 `getBBox()` 同士の交差 0 件、および所属六角形からの境界外はみ出し 0 件であること。
2. `390×844`・`1280×720` で `#board` がスクロール可能であり、最小実効フォントサイズが可読範囲（約 10px 前後）を保ち、`1440×1000` 表示も破綻していないこと。
3. `#tile-detail` が通常本文サイズ（`14px` 相当、`aria-live="polite"`）で状態遷移に追従してライブ更新されること。

### 1.3 `M4a-A01-S03`（Major：F4 致死反撃時の攻撃側除去不変条件）
- `formal/f4_domestic_combat.qnt` の `invF4_P08_HpAndCombat`・`propF4Transitions`・`stepSurviveLethalCounter`、および `docs/handoffs/reports/m4a-verification.md` を精査し、致死反撃で攻撃側が残存する不正遷移を TLC が拒絶すること（`f4-tlc-neg-survive-counter-p08` の反例検出と `f4-tlc-main` / `f4-tlc-two-turns` 等の通過）を確認すること。

### 1.4 `M4a-A01-S04`（Minor：disabled 化ボタンからのフォーカス喪失防止・可視領域追従）
- 3 ビューポート実測で、建設ボタン（`#build-economic` 等）、徴兵ボタン（`#recruit`）、選択解除（`#deselect`）、手番終了（`#end-turn` 決着時を含む）を実行して元ボタンが `disabled` になった際、`document.activeElement` が `BODY` に落ちず、かつフォールバック先（ボタンまたは `#48`/`#45` 等のカーソルタイル）が `#board` およびウィンドウの可視矩形内に収まっていること。

### 1.5 `M4a-A01-S05`（Minor：F4 探索範囲コメント・レポート整合）
- `formal/f4_domestic_combat.qnt`（L483 `PLOTTABLE` コメントおよび L1625–1629 `f4_main` コメント）、`tests/mbt/models/f4_combat_mbt.qnt`、`scripts/run-m4a-quint-suite.mjs`、`docs/handoffs/tasks/M4a-T01-report.md`、`docs/handoffs/reports/m4a-verification.md` の記述が TLA+ 実装設定・探索範囲と一致していること。

### 1.6 `M4a-A01-S06`（Minor：OS `TMPDIR` への `SANY*` 残存ゼロ＋テスト安定性）
- `scripts/formal-jvm.mjs`、`scripts/formal-checks.mjs`、`tests/unit/formal-jvm-tmpdir.test.ts`（`fakeJavaDir` 孤児プロセスレース解消を含む）を精査し、スイート実行前後の OS `TMPDIR` 内 `SANY*` 増加 0 件およびテスト安定性を確認すること。

---

## 2. 全体検証と最終統合レポート出力

以下を独立確認すること：
- `npm run typecheck`
- `npm run quint:check`
- `npm test`
- `npm run mbt:fresh`
- `npm run mbt:f4:fresh`
- `npm run build`
- `node scripts/run-m4a-quint-suite.mjs`（必要に応じて隔離コピーで実行し、作業ツリーの `docs/handoffs/reports/m4a-verification.md` のタイムスタンプ変更・汚染を起こさないこと）
- `tests/regressions/itf/` が `.gitkeep` のみであること
- `formal/` 14 本の SHA-256 一致（特に M1〜M3 の 12 本が `m3-verification.md` と同一、全 14 本が `m4a-verification.md` と同一）

検証完了後、Pass 1（`M4a-A01-sol-report.md`）・Pass 2（`M4a-A01-luna-report.md`）・Reaudit 2 の全結果を統合した **`docs/handoffs/audits/M4a-A01-audit-report.md`** を出力すること。

レポート必須項目：
1. 総合判定（**`APPROVE`** または **`REQUEST_CHANGES`**）および集計（Blocker / Major / Minor / Question 件数）
2. S01〜S06 それぞれの検証方法・実測エビデンス・最終ステータス
3. 3 ビューポート実 Chrome 実測・形式検証・MBT・M1〜M3 不変境界・OS `TMPDIR` 検証の結果詳細
4. Pass 1・Pass 2 との統合確認結果および次ステップ（`APPROVE` 時は Step 6 最終確認へ進行可）
