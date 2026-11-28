# 監査指示書：M3-A01 再監査3（M3-T04-fix3 確認）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: `M3-T04-fix3`（[`docs/handoffs/tasks/M3-T04-fix3-report.md`](../tasks/M3-T04-fix3-report.md)、最新コミット `2a93fa3` まで）
- **前回監査報告**: [`docs/handoffs/audits/M3-A01-audit-report.md`](M3-A01-audit-report.md)（再監査2：`REQUEST_CHANGES`、Blocker 0 / Major 0 / Minor 2 / Question 0）
- **担当監査役**: Codex（**GPT-6.2 Sol**）
- **出力先**: [`docs/handoffs/audits/M3-A01-audit-report.md`](M3-A01-audit-report.md) を更新（再監査3の結果を反映し、最終判定を確定すること）

---

## 0. 監査の前提と厳守ルール

1. 実装報告を鵜呑みにせず、一次情報（`formal/f0_mvp_integrated.qnt`、`formal/f3_economy_turn.qnt`、`formal/witnesses/f3_witnesses.qnt`、`artifacts/m3-witnesses/W3-06.itf.json`、`scripts/run-m3-quint-suite.mjs`、`docs/handoffs/reports/m3-verification.md`、`docs/glossary.md`、`docs/m3-supply-economy-plan.md`、テスト実行結果）を直接照合すること。
2. 確認中にコードやドキュメントを恒久編集しないこと（一時変更は必ず除去し、監査完了後の差分は `docs/handoffs/audits/M3-A01-audit-report.md` のみにすること）。
3. もし Quint / Apalache / TLC を追加実行する場合は、必ず **直列実行（Apalache と TLC を同時起動しない）** とすること。

---

## 1. 今回の確認項目（残存 Minor 2件＋無改変・回帰確認）

1. **`S04`（Minor）の完全照合**
   - `scripts/run-m3-quint-suite.mjs` および自動再生成された [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md)（147〜156行）を、`formal/f0_mvp_integrated.qnt`（574〜873行）の実際の式と照合すること：
     - `P-02`・`P-03`・`P-04`・`P-06`・`P-07`・`P-08`・`P-09`・`P-11` それぞれについて、`TRACK_SNAPSHOT = false` で有効な部分／無効になる部分／`propF0Transitions` の照合範囲に食い違いや欠落がないか（特に `P-03` の `afterStay`・`la.captured` 非参照、`P-06` の `next(turn) == turn` における A 手番末と決着 B 手番末の両方での `harvestAfterEnd` および未決着 B の `noHarvest`、`P-07` の `endFirst` 前所有者条件・`endStable` 領有確定後 `ownersAfterEnd` 基準および首都陥落時空集合・次状態 `next(connectedTiles)` 区分・台帳非参照）。
     - `m3-verification.md` の実行結果が `50/50 PASS` であること。

2. **`S05`（Minor）の完全照合**
   - `artifacts/m3-witnesses/W3-06.itf.json` の `states[20]`（`winner`・`victoryReason`・`turn`・`treasury`）および SHA-256 が `m3-verification.md` と一致すること。
   - [`docs/glossary.md`](../../glossary.md#L113)（113行および131〜137行の対応表）と [`docs/m3-supply-economy-plan.md`](../../m3-supply-economy-plan.md#L54)（§3.1）の記述が、`w06` 述語・保存 `W3-06.itf.json`（`Draw / VpVictory`）・`tenTurnsVpDrawTest`・`w06Test`・`tenTurnsVpWinTest`・`w06WinTest`・`capitalWinner` / `CapitalFall` の事実と完全一致しているか確認すること。

3. **無改変・全体回帰の確認**
   - `git diff a41e1f7..HEAD` で `formal/` および `src/` に差分が一切ないこと。
   - `formal/*.qnt` および `formal/witnesses/*.qnt` 全12本の SHA-256 が [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md) と一致すること。
   - `npm run typecheck`・`npm run quint:check`・`npm test`・`npm run mbt:fresh`・`npm run build` がすべて pass すること。
   - `tests/regressions/itf/` に `.gitkeep` 以外のファイルが残らないこと。

---

## 2. 判定基準

- **`APPROVE`**: Blocker 0件 **かつ** Major 0件 **かつ** 残存 Minor（`S04`・`S05`）を含む全指摘が解消済み（未解決指摘なし）。
- **`REQUEST_CHANGES`**: 新規または残存の Blocker / Major / Minor を検出した場合。

監査完了後、[`docs/handoffs/audits/M3-A01-audit-report.md`](M3-A01-audit-report.md) を再監査3の最新結果（全体判定・全指摘ステータス・検証実績・SHA-256 一致）で更新すること（これまでの再監査1・2の記録もセクション構成を保って残すこと）。
