# 再監査指示書：A01-reaudit1（M0〜M2＋T04-fix1 独立再監査）

あなたは独立監査役（**Codex / GPT-6.2 Sol**）として、`A01-vertical-slice-audit-report.md`（`REQUEST_CHANGES`）に対する修正 `T04-fix1`（`docs/handoffs/tasks/T04-fix1-report.md` 及びコミット `7beadc4`）を一次情報から独立に検証し、`docs/handoffs/audits/A01-reaudit1-report.md` を出力してください。

- 対象ディレクトリ：`/Users/aoitan/workspace/100apps/10-turn-4x`
- 参照する一次情報：
  - `docs/handoffs/audits/A01-vertical-slice-audit-report.md`
  - `docs/spec/game-design-v0.2.md`、`docs/initial-implementation-plan.md`
  - `docs/decisions/decision-log.md`、`docs/decisions/open-questions.md`
  - `formal/core_types.qnt`、`formal/f1_slot_movement.qnt`、`formal/f1_symmetry.qnt`、`formal/witnesses/f1_witnesses.qnt`
  - `scripts/f1-witness.mjs`、`scripts/run-quint-suite.mjs`
  - `tests/mbt/state-projection.ts`、`tests/mbt/replay-runner.ts`、`tests/mbt/f1-conformance.test.ts`、`tests/mbt/fixtures/witnesses/*.itf.json`
  - `tests/unit/f1-witness.test.ts`、`tests/unit/p08-boundary.test.ts`、`tests/unit/messages.test.ts`
  - `docs/handoffs/reports/latest-verification.md`
  - （参考のみ・無条件信用禁止）`docs/handoffs/tasks/T04-fix1-report.md`

---

## 必須再監査項目

1. **A01-01（Major）の解消確認**：
   - `formal/witnesses/f1_witnesses.qnt` の `not_W02_twoUnitsInTurn`（`w02`）と `scripts/f1-witness.mjs` の `W-02` 判定が、補助変数 `movedThisTurn` を無検証で信用せず、同一ターンの異なる2枠で同勢力の別2部隊が予約先へ実際に移動・進入し生存していることを証拠（`lastCommands`, 枠前後の `pos` 等）で検証しているか。
   - `formal/f1_slot_movement.qnt` の `invMovedThisTurnIsActual` が実際の状態遷移の進入と一致しているか（一時コピーで意図的変異を試す等して検証）。
   - `W-01b` の `movedThisTurn` を改変する負例が、独立チェッカー・モデル双方の検査で確実に落ちるか。
2. **A01-02（Major）の解消確認**：
   - `formal/f1_slot_movement.qnt` の修正により Apalache 生成 Witness 12本すべてから `unit: "None"` ダミー失効が本当に消滅したか（全12本、`tests/mbt/fixtures/witnesses/*.itf.json` および再生成後の `artifacts/witnesses/*.itf.json` で直接確認）。
   - `tests/mbt/state-projection.ts` / `replay-runner.ts` からダミー除外ロジックが撤廃され、`None / UnitDead`・未知理由・`A1`・`Ghost`・余剰件数などの負例をすべて検出・失敗できるか。
   - `formal/f1_slot_movement.qnt` での絞り込みが正当な失効コマンドや通常遷移の意味を変えていないか（TLC 全探索・MBT リプレイで確認）。
3. **A01-03（Minor）の解消確認**：
   - `W-11` が最初の決着状態から最終状態までの全観測項目と `phase == GameOver` の不変性を検証し、`phase = Plotting` 等の改変負例を落とすか。
   - `W-01c` と `W-D13` のモデル述語・独立チェッカー双方が、当事者（`blocker`, `leader`, `follower`）・予約・位置・HP 変化（D-13 の残 HP 引き継ぎ含む）を整合検証しているか。なお現在のパラメータ（HP=4, ATK=2）において `obsFollowerAlwaysKills` により追従側が常に第2戦闘で撃破して進入する前提の妥当性も一次確認すること。
4. **A01-04（Minor）＆ A01-05（Question）の確認**：
   - `formal/f1_symmetry.qnt`、`docs/decisions/decision-log.md`（ADR-M1-01 / ADR-M1-02）、`docs/handoffs/reports/latest-verification.md` の境界記述と `invP08_TrafficWithinRange`（`P08_MAX_TRAFFIC = 12`）が正確かつ一致しているか。
   - `docs/decisions/open-questions.md` に A01-05 が明記されているか。
5. **非破壊・整合性・再現性確認**：
   - `src/` が不要に変更されておらず（あるいは変更点がある場合のみ詳細確認）、`npm run typecheck`・`npm run quint:check`・`npm test`・`npm run mbt:fresh`・`npm run build` がすべてパスすること。
   - `docs/handoffs/reports/latest-verification.md` に記載された SHA-256 ハッシュ（`core_types.qnt`, `f1_slot_movement.qnt`, `f1_symmetry.qnt`, `f1_witnesses.qnt` ほか）と実際のファイル内容、`artifacts/suite/*.log`（存在する場合）および Witness 12本のフィクスチャ一致が整合していること。
   - 一部の重要形式検査（例：`./scripts/quint test`、Affected Apalache Witness や `invP08_AnyBoard`、あるいは TLC の変更箇所確認）を**直列で**再検証すること（Apalache と TLC の同時起動厳禁）。
   - `T04-fix1` の過程で、新しい `Blocker` / `Major` / 偽陰性・仕様逸脱が生じていないこと。

---

## 出力フォーマット（厳守）

`docs/handoffs/audits/A01-reaudit1-report.md` に以下の章立てで記録すること：

1. **全体判定**：`**APPROVE**` または `**REQUEST_CHANGES**`（Blocker / Major / Minor / Question 件数を明記）
2. **A01-01〜A01-05 の追跡結果テーブル**（ID / 前回 Severity / 検証結論 `RESOLVED` or `OPEN` / 一次根拠と再現確認）
3. **新規指摘一覧**（該当なしの場合は「なし」、ある場合は ID / Severity / ファイル:行 / 根拠 / 推奨修正）
4. **独立実行ログサマリー**（コマンド・結果・SHA-256 照合・生 ITF 確認内容・破壊/負例試行の要約と復元確認）
5. **未検証範囲**（実ブラウザ手動プレイ等、今回再実行・確認していない事項）

作業終了時、`docs/handoffs/audits/A01-reaudit1-report.md` 以外の作業ツリー差分や未追跡一時ファイルを絶対に残さないこと（一時コピー破壊テストは自己検証後に復元すること）。
