# 再監査指示書：V3-A01-reaudit2（V3-T04-fix2 修正検証および統合最終判定）

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当監査役: **Codex GPT-6.2 Sol**
- 出力先: `docs/handoffs/audits/V3-A01-audit-report.md`（既存の統合監査レポートを更新・上書き）

---

## 参照一次情報・前段監査ドキュメント

- 仕様・決定記録・用語集:
  - `docs/spec/game-design-v0.3-draft.md`
  - `docs/decisions/decision-log.md`（§6 `V3-01`〜`V3-10`、`ADR-V3-M1-01`）
  - `docs/decisions/open-questions.md`（§5 `V3-Q1`〜`V3-Q4`）
  - `docs/glossary.md`
- 形式モデル・スクリプト・ソース・テスト:
  - `formal/f1_turn_types.qnt`、`formal/f1_turn_types_tests.qnt`、`formal/f1_turn_movement.qnt`、`formal/witnesses/f1_turn_witnesses.qnt`
  - `scripts/f1-turn-witness.mjs`、`scripts/run-v3-quint-suite.mjs`、`docs/handoffs/reports/v3-verification.md`
  - `src/core/*.ts`、`src/web/*.ts`
  - `tests/unit/f1-turn-witness.test.ts`、`tests/unit/web-focus.test.ts`、`tests/mbt/**`
- 前回監査・修正指示・修正報告（無条件信用禁止・一次情報で裏取りすること）:
  - `docs/handoffs/audits/V3-A01-audit-brief.md`
  - `docs/handoffs/audits/V3-A01-reaudit1-brief.md`
  - `docs/handoffs/audits/V3-A01-audit-report.md`（前回：`REQUEST_CHANGES`, Blocker 0 / Major 1 / Minor 2 / Question 0）
  - `docs/handoffs/tasks/V3-T04-fix2.md`、`docs/handoffs/tasks/V3-T04-fix2-report.md`

---

## 再監査で確認すべき項目

1. **`V3-A01-R1-M01`（Major：JS チェッカーの厳格デコードと初期状態照合）**:
   - `scripts/f1-turn-witness.mjs` が正規化前に `#map` 重複キーを拒否し、部隊キーを文字列限定、タイルキーを厳格 ITF `#bigint` 整数（文字列 `"7"` を拒否）限定としているか。
   - `#bigint`（`/^-?\d+$/` かつ安全な整数・余剰キーなし）、`#set`（重複・異型拒否）、Option タグ（未知タグ拒否）を厳格検査するか。
   - `checkTurnWitness` が `states[0]` を F1 の実際の `init`（`Playing`, `PlayerTurn`, `A`, `remainingSlots=2`, `turn=1`, A mp=2 / B mp=0, タイル所有 `2,3:A / 4,5:B`, `traffic=0`, `hasRoad=false` 等）と全項目照合し、前回再現した 5 例の不正 ITF＋初期枠/初期 HP 改変を含むすべての偽造入力を JS チェッカー単体で拒否するか（破壊・負例テストで確認）。
   - 正規の fixed 8 本・alternate（W-01 / W-07）・形式スイート再生成 8 本のすべてが JS チェッカーと TS MBT の両方を通過するか。
2. **`V3-A01-R1-m01`（Minor：P-11 単独分離負例とコメント・レポート整合）**:
   - `formal/f1_turn_movement.qnt` に追加された `stayFinishedCorruptStationedWith`（および `corruptStationedAfterFinishIsRejectedTest`）が、12 個の不変条件のうち **P-11 だけ** を破り、`P-02` を含む残り 11 個が成立することを Quint 実行で確認できるか。
   - 既存の MP 解凍負例における `P-02` と `P-11` の重なりが、モデル・テスト・検証レポート等に整合して説明されているか。
3. **`V3-A01-R1-m02`（Minor：イベントリスナー登録先の用語整合）**:
   - `docs/spec/game-design-v0.3-draft.md` L21 および `tests/unit/web-focus.test.ts` 冒頭コメントが `src/web/main.ts` の `document.addEventListener("keydown", handleKeyDown)` と一致しているか（その他現行ファイルに齟齬が残っていないか）。
4. **再現性・形式検証・リポジトリ健全性**:
   - `formal/*.qnt` 全 6 ファイルの SHA-256 と `docs/handoffs/reports/v3-verification.md`（特に `f1_turn_movement.qnt` 更新後）の 6/6 一致および全 35 項目 PASS を確認すること（Apalache / TLC は直列実行、ポーリングループ禁止）。
   - `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0 であり、`tests/regressions/itf/` に不要ファイルがなく、`V3-A01-audit-report.md` 以外の差分を残さないこと。

---

## 出力仕様（`docs/handoffs/audits/V3-A01-audit-report.md`）

5 章構成（`## 全体判定`、`## 必須指摘一覧`、`## 質問/ADR候補`、`## 検証ログサマリー`、`## 未検証範囲とM3へのリスク`）で最終統合監査レポートを更新・出力すること。
