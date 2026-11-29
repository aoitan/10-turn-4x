# タスク指示書：M4a-T04-fix3（S05 検証レポート生成元の操作可能部隊数と P4-08 対象整合）

- 対象フェーズ: M4a 独立監査対応（Reaudit 2 残件 fix3）
- 担当モデル: Claude Code（Opus 5.5）
- 参照レポート: `docs/handoffs/audits/M4a-A01-audit-report.md`（S05 Minor 1 件）
- 修正対象: `scripts/run-m4a-quint-suite.mjs`（2 箇所のみ）
- 自動再生成対象: `docs/handoffs/reports/m4a-verification.md`

## 0. 厳守事項

1. **`formal/` 配下（全 14 本の `.qnt`）、`src/` 配下、`index.html`、`tests/` 配下は変更禁止**。
2. `docs/handoffs/reports/m4a-verification.md` は手編集禁止。必ず `node scripts/run-m4a-quint-suite.mjs` の実行により自動再生成すること。
3. 日本語コミット規約を厳守し、**コミットメッセージにはバッククォートを含めないこと**。

---

## 1. 修正対象（`scripts/run-m4a-quint-suite.mjs` の 2 箇所のみ）

### 1.1 ステップ換算表の「部隊（操作できる）」列の実 TLA+ `PLOTTABLE` 設定への整合（L114–116 付近）

生成される TLA+ の実 `PLOTTABLE`（操作できる部隊 ID 数）に合わせるため、以下 3 行を修正すること：
- `f4_two_turns`: `4（A1・B1、徴兵なし・会心あり）` → `2（A1・B1、徴兵なし・会心あり）`
- `f4_recruit`: `4（A1・A2、A の徴兵）` → `2（A1・A2、A の徴兵）`
- `f4_ten_turns`: `4（操作なし）` → `0（操作なし）`

（`f4_main: 6`、`f4_mbt: 6`、`f4_combat_mbt: 6`、`f4_witnesses_main: 4`、`f4_witnesses_facility: 2`、`f4_witnesses_crit: 2` は実設定と一致しているため維持）

### 1.2 `P4-08` 要約検査の有効インスタンス列挙への `f4_combat_mbt` 追加（L129 付近）

`tests/mbt/models/f4_combat_mbt.qnt` も `TRACK_SNAPSHOT = true` かつ `--invariant=allInvariants` で実行されるため、以下を修正すること：
- 修正前: `TRACK_SNAPSHOT = true の f4_main・f4_two_turns・f4_recruit・f4_mbt と Witness`
- 修正後: `TRACK_SNAPSHOT = true の f4_main・f4_two_turns・f4_recruit・f4_mbt・f4_combat_mbt と Witness`

---

## 2. 検証とレポート提出（直列実行厳守）

1. OS の `TMPDIR` 内の `SANY*` 件数・一覧をスイート実行前後で比較し、新規 `SANY*` 増加が 0 件であることを確認する。
2. `node scripts/run-m4a-quint-suite.mjs` を直列実行し、23/23 PASS（exit 0）かつ `docs/handoffs/reports/m4a-verification.md` が自動再生成されたことを確認する。
3. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt` を実行し、全 14 本が再生成後の `docs/handoffs/reports/m4a-verification.md` と一致（うち M1〜M3 の 12 本は `m3-verification.md` と一致、`formal/f4_domestic_combat.qnt` = `cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836`）することを確認する。
4. `npm run typecheck && npm run quint:check && npm test && npm run build` がすべて exit 0 でパスすることを確認する。
5. `ls -la tests/regressions/itf/` が `.gitkeep` のみであることを確認する。
6. 検証結果をまとめた `docs/handoffs/tasks/M4a-T04-fix3-report.md` を作成し、日本語コミットメッセージ（バッククォートなし）で `git commit` すること。
