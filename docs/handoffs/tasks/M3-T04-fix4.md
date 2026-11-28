# タスク指示書：M3-T04-fix4（M3-A01 再監査3 残存 Minor 1件 S04 の完全是正）

- **担当実装役**: Claude Code（**Sonnet 5.5**）
- **根拠**: [`docs/handoffs/audits/M3-A01-audit-report.md`](../audits/M3-A01-audit-report.md)（再監査3：`REQUEST_CHANGES`、Blocker 0 / Major 0 / Minor 1 / Question 0）
- **報告先**: [`docs/handoffs/tasks/M3-T04-fix4-report.md`](M3-T04-fix4-report.md)

---

## 0. 厳守事項（スコープ・手順）

1. **形式モデル（`formal/*.qnt`・`formal/witnesses/*.qnt`）および `src/` 配下は一切編集しない**。12本の `.qnt` ファイルの SHA-256 ハッシュは [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md) と完全一致を維持すること。
2. `v0.2-m2-approved`・`v0.3-m2-approved`・`docs/spec/game-design-v0.2.md` は触らないこと。
3. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止。

---

## 1. 修正対象（`S04` 残存3点の補記）

- **修正ファイル**: `scripts/run-m3-quint-suite.mjs`（133〜135行付近）→ 直列実行で [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md) を自動再生成する（手編集しない）。
- **補記要件**（[`docs/handoffs/audits/M3-A01-audit-report.md`](../audits/M3-A01-audit-report.md#L37) および [`formal/f0_mvp_integrated.qnt`](../../../formal/f0_mvp_integrated.qnt#L590-L784) の実式と一字一句一致させること）：
  1. **`P-02`**: 手番外・決着後に加え、**死亡部隊（`not(isAlive(u))`）でも（手番側を含め）** MP が 0 で `actedThisTurn`・`hasMovedThisTurn` が偽、`visitedThisTurn` が空になる一時状態条件が有効であることを明記する。
  2. **`P-09`**: 撃破数・VP 内訳と状態の整合・Draw 対応・決着理由整合に加え、**進行中は首都未陥落（`status == Playing implies capW == NoWinner`）** が有効であることを明記する。
  3. **`P-11`**: 決着時の整合に加え、**進行中（`else` 節）は `frozen == Set()` かつ `phase == PlayerTurn`** が有効であることを明記する。

※ すでに解消済みの `P-03`・`P-04`・`P-06`・`P-07`・`P-08` や末尾段落の意味は崩さないこと。

---

## 2. 完了条件・検証コマンド

1. `node scripts/run-m3-quint-suite.mjs` を **直列実行（Apalache と TLC を同時起動しない）** で完了し、`docs/handoffs/reports/m3-verification.md` を自動再生成（50/50 PASS）。
2. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt` が `m3-verification.md` の 12本と完全一致。
3. `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0。
4. `ls -la tests/regressions/itf/` が `.gitkeep` のみ。
5. [`docs/handoffs/tasks/M3-T04-fix4-report.md`](M3-T04-fix4-report.md) を作成し、日本語（バッククォート禁止）でコミットする。
