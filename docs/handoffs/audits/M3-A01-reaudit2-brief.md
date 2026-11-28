# 監査指示書：M3-A01 再監査2（M3-T04-fix2 確認）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: `M3-T04-fix2`（[`docs/handoffs/tasks/M3-T04-fix2-report.md`](../tasks/M3-T04-fix2-report.md)、最新コミット `1301071` まで）
- **前回監査報告**: [`docs/handoffs/audits/M3-A01-audit-report.md`](M3-A01-audit-report.md)（`REQUEST_CHANGES`: Blocker 0 / Major 1 / Minor 3 / Question 0）
- **担当監査役**: Codex（**GPT-6.2 Sol**）
- **出力先**: [`docs/handoffs/audits/M3-A01-audit-report.md`](M3-A01-audit-report.md) を更新（再監査2の結果を反映し、最終判定を明記すること）

---

## 0. 監査の前提と厳守ルール

1. 実装報告を鵜呑みにせず、一次情報（ソースコード、形式モデル `.qnt`、`m3-verification.md`、テスト実行結果、実ブラウザ Chrome 実動作）を直接検証すること。
2. 確認中にコードやドキュメントを恒久編集しないこと（一時的検証やミューテーション実験を行う場合は必ず元に戻すこと）。
3. もし Quint / Apalache / TLC を追加実行する場合は、必ず **直列実行（Apalache と TLC を同時起動しない）** とすること。

---

## 1. 今回の確認項目（全4件＋全体回帰）

1. **`M3-A01-R01`（Major）の実コードおよび実ブラウザ（Headless Chrome）検証**
   - `src/web/focus.ts`、`src/web/controller.ts`、`src/web/main.ts`、`tests/unit/web-controller.test.ts` を確認すること。
   - **重要**: `M3-T04-fix2-report.md` には `jsdom` 不在のため `handleKeyDown` の実 DOM 統合テストは未実施と明記されている。前回同様にローカル Dev Server（または preview）と実 Chrome を使い、実際のブラウザ DOM 上で以下を操作検証すること：
     1. 盤面タイルに `Tab` でフォーカスを移した状態で `Enter` / `Space` を押したとき、`state.cursorTile` ではなく DOM フォーカス中のタイルが選択／移動／攻撃の対象になること（前回の reproducer：A0 を選択し矢印で別タイルへ移動後、`Tab` でさらに別タイルへ移して `Enter` を押しても元のカーソル先へ動かないこと）。
     2. `Tab` で移したフォーカス状態から矢印 / WASD / QEZC を押したとき、フォーカス中タイルを起点に移動し、再描画後もフォーカスとカーソルが一致すること。
     3. `Esc` を押してフォーカスを手放した状態（盤面外フォーカス）では、従来どおり `cursorTile` を起点に矢印 / WASD / QEZC / `Enter` / `Space` が動作し、移動後にフォーカスが盤面へ戻ること。
   - あわせて、`M3-T04-fix2` の単体テスト方針（DOM 境界を `focusedTileIdOf` に切り出した設計）に抜け穴（たとえば `data-tile-id=""` や非整数・負数など、またはタイル内子要素にフォーカスがある場合の挙動、`Space` での画面スクロール抑止など）がないか確認すること。

2. **`M3-A01-R02`（Minor）の実コードおよび実ブラウザ検証**
   - `src/web/board.ts` と `src/core/resolver.ts`（`resolveEndPlayerTurn` の ①→②→③）を比較し、首都陥落予定の判定漏れ・誤抑制がないか確認すること。
   - 前回監査で見つかった 2×4 の再現手順を単体テストおよび実ブラウザで再確認し、首都陥落する手番終了前に `回復+1` と `aria-label` の回復予定表示が消えていること、一方で非首都陥落ターンには従来どおり `回復+1` が表示されることを確認すること。

3. **`S04`（Minor）の形式モデル実式照合**
   - `formal/f0_mvp_integrated.qnt`（574〜930行）の実際の式と、`scripts/run-m3-quint-suite.mjs` および生成された [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md)（147〜153行）を突合し、`TRACK_SNAPSHOT = false` のときに `P-02`・`P-09`・`P-11`（および `P-03`・`P-04`・`P-06`・`P-07`・`P-08`）のどの部分が無効になり、どの部分が有効で、`propF0Transitions` が何を代替し何を代替しないかの記述に虚偽や過不足がないか確認すること。

4. **`S05`（Minor）の用語集・計画書・F3 モデル照合**
   - `formal/f3_economy_turn.qnt`、`formal/witnesses/f3_witnesses.qnt` と [`docs/glossary.md`](../../glossary.md)（113行、131〜137行）・[`docs/m3-supply-economy-plan.md`](../../m3-supply-economy-plan.md)（§3.1）を突合し、両首都陥落機構・`W3-06`・`tenTurnsVpDrawTest`・`w06Test` の記述が事実と完全一致しているか確認すること。

5. **全体整合性・完了コマンド検証**
   - `formal/*.qnt` および `formal/witnesses/*.qnt` 全12本の SHA-256 が [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md) と一致すること（モデル無改変）。
   - `npm run typecheck`・`npm run quint:check`・`npm test`・`npm run mbt:fresh`・`npm run build` がすべて pass すること。
   - `tests/regressions/itf/` に `.gitkeep` 以外のファイルが残らないこと。
   - 本リポジトリの状態がクリーンであること。

---

## 2. 判定基準

- **`APPROVE`**: Blocker 0件 **かつ** Major 0件（未解決・未合意の重大指摘なし、上記4件および実 Chrome 動作がすべて確認済み）。
- **`REQUEST_CHANGES`**: Blocker 1件以上、または Major 1件以上、または解消されていない指摘・新たな不具合を発見した場合（再現手順と修正要件を明記すること）。

監査完了後、[`docs/handoffs/audits/M3-A01-audit-report.md`](M3-A01-audit-report.md) を最新の監査結果（最終判定・全指摘ステータス・再監査2の実測ログ・SHA-256・Chrome 検証結果）で更新すること。
