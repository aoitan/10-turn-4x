# 監査指示書：M4a-A01-reaudit3（S05 検証レポート整合の差分限定再監査）

- 対象フェーズ: M4a 独立監査（Reaudit 3 / Final Consolidation）
- 担当モデル: Codex（GPT-6.2 Sol）
- 参照レポート:
  - 統合監査（Reaudit 2 / `fb39826`）: `docs/handoffs/audits/M4a-A01-audit-report.md`（S01〜S04・S06 解消、残件 S05 Minor 1 件）
  - 修正報告（`996287d`）: `docs/handoffs/tasks/M4a-T04-fix3-report.md`
- 対象ファイル:
  - `scripts/run-m4a-quint-suite.mjs`
  - `docs/handoffs/reports/m4a-verification.md`
- 最終出力ファイル: **`docs/handoffs/audits/M4a-A01-audit-report.md`**（既存レポートへ Reaudit 3 の最終結果を反映・統合更新すること）

---

## 0. 差分限定再監査の原則

1. **既確認範囲の再保証と差分限定**: `fb39826`（Reaudit 2）において `S01`・`S02`・`S03`・`S04`・`S06` の解消、実 Chrome 3 画面、MBT、OS `TMPDIR` はすべて確認済みである。今回の差分 `fb39826..HEAD` に `src/`・`index.html`・`formal/`・`tests/` への変更が含まれないことを一次確認した上で、`S05` 修正およびレポート整合に集中して再監査すること。
2. **一次情報確認**: `scripts/run-m4a-quint-suite.mjs`、生成された `docs/handoffs/reports/m4a-verification.md`、`formal/f4_domestic_combat.qnt`（生成 TLA+ または実装）、`tests/mbt/models/f4_combat_mbt.qnt`、`scripts/generate-f4-traces.mjs` を直接照合すること。
3. **作業ツリーの維持**: 作業ツリー内の変更は **`docs/handoffs/audits/M4a-A01-audit-report.md` の更新 1 ファイルのみ** とし、検証用一時ファイルは作業ツリー外に配置して監査完了時に削除すること。

---

## 1. 確認項目

1. **変更スコープ確認**:
   - `git diff fb39826..HEAD -- src/ index.html formal/ tests/` が空であること。
   - `git diff fb39826..HEAD --stat` が指示書・報告書・`scripts/run-m4a-quint-suite.mjs`・`docs/handoffs/reports/m4a-verification.md` のみであること。
2. **`M4a-A01-S05` 解消確認**:
   - `scripts/run-m4a-quint-suite.mjs` および再生成された `docs/handoffs/reports/m4a-verification.md` のステップ換算表「部隊（操作できる）」欄が、実際の TLA+ 設定と一致していること：
     - `f4_main`: `6`（`UNIT_IDS`）
     - `f4_two_turns`: `2`（`Set("A1", "B1")`）
     - `f4_recruit`: `2`（`Set("A1", "A2")`）
     - `f4_ten_turns`: `0`（`Set()`）
     - `f4_mbt`: `6`、`f4_combat_mbt`: `6`、`f4_witnesses_main`: `4`、`f4_witnesses_facility`: `2`、`f4_witnesses_crit`: `2`
   - `P4-08` 要約検査が有効なインスタンス列挙に `f4_combat_mbt`（`TRACK_SNAPSHOT = true` かつ `scripts/generate-f4-traces.mjs` で `--invariant=allInvariants` 実行）が含まれていること。
   - 必要に応じ軽量な整合テスト／再チェック（`npm run typecheck`, `npm run quint:check` や隔離ディレクトリでの検証スイート/MBT確認等）で実動作・生成結果との齟齬がないことを確認すること。
3. **不変境界・全体健全性確認**:
   - `formal/` 全 14 本の SHA-256 が再生成された `docs/handoffs/reports/m4a-verification.md` と一致すること（うち M1〜M3 の 12 本は `docs/handoffs/reports/m3-verification.md` と同一、`formal/f4_domestic_combat.qnt` = `cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836`）。
   - `m4a-verification.md` が `23/23 PASS` を記録していること。
   - `tests/regressions/itf/` が `.gitkeep` のみであること。

---

## 2. 最終出力要件（`docs/handoffs/audits/M4a-A01-audit-report.md`）

Pass 1・Pass 2・Reaudit 2・Reaudit 3 を統合した最終監査レポートとして `docs/handoffs/audits/M4a-A01-audit-report.md` を更新すること。以下を明記すること：
- 総合判定（Blocker 0 / Major 0 / Minor 0 / Question 0 であれば **`APPROVE`**）
- `M4a-A01-S01`〜`S06` の全件 `RESOLVED`（または残存時ステータス）とエビデンスリンク
- `fb39826..HEAD` の差分検証結果および Step 6 最終確認への移行可否
