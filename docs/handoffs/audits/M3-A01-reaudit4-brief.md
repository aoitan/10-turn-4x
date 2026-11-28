# 監査指示書：M3-A01 再監査4（M3-T04-fix4 確認）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: `M3-T04-fix4`（[`docs/handoffs/tasks/M3-T04-fix4-report.md`](../tasks/M3-T04-fix4-report.md)、最新コミット `ca496e5` まで）
- **前回監査報告**: [`docs/handoffs/audits/M3-A01-audit-report.md`](M3-A01-audit-report.md)（再監査3：`REQUEST_CHANGES`、Blocker 0 / Major 0 / Minor 1 / Question 0）
- **担当監査役**: Codex（**GPT-6.2 Sol**）
- **出力先**: [`docs/handoffs/audits/M3-A01-audit-report.md`](M3-A01-audit-report.md) を更新（再監査4の結果を反映し、最終判定を確定すること）

---

## 0. 監査の前提と厳守ルール

1. 一次情報（`formal/f0_mvp_integrated.qnt`、`scripts/run-m3-quint-suite.mjs`、`docs/handoffs/reports/m3-verification.md`、テスト実行結果、ハッシュ）を直接照合すること。
2. 一時変更は必ず除去し、監査完了後の作業ツリー差分は `docs/handoffs/audits/M3-A01-audit-report.md` のみにすること。
3. Quint / Apalache / TLC を追加実行する場合は必ず **直列実行** とすること。

---

## 1. 今回の確認項目

1. **`S04`（Minor）残存3点の完全解消**
   - `scripts/run-m3-quint-suite.mjs` および自動再生成された [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md)（148〜156行）を、`formal/f0_mvp_integrated.qnt`（590〜873行）と照合し、前回残存していた3点（`P-02` の `not(isAlive(u))`、P-09 の `status == Playing implies capW == NoWinner`、`P-11` の `else` 節 `frozen == Set()` かつ `phase == PlayerTurn`）が正確に補記され、既存箇所との不整合がないこと。
   - `m3-verification.md` が `50/50 PASS` であること。

2. **無改変・全体回帰の確認**
   - `git diff 16d47db..HEAD` で `formal/` および `src/` に差分がないこと。
   - `formal/*.qnt` および `formal/witnesses/*.qnt` 全12本の SHA-256 が [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md) と一致すること。
   - `npm run typecheck`・`npm run quint:check`・`npm test`・`npm run mbt:fresh`・`npm run build` がすべて pass すること。
   - `tests/regressions/itf/` に `.gitkeep` 以外のファイルが残らないこと。

---

## 2. 判定基準

- **`APPROVE`**: Blocker 0件 **かつ** Major 0件 **かつ** Minor 0件（`S04` を含む全指摘が解消済み）。
- **`REQUEST_CHANGES`**: 新規または残存の指摘が残る場合。

監査完了後、[`docs/handoffs/audits/M3-A01-audit-report.md`](M3-A01-audit-report.md) を再監査4の最新結果で更新すること（再監査1〜3の記録も保持すること）。
