# 再監査指示書：M3-A01-reaudit1（M3-T04-fix1 修正検証および統合最終判定）

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当監査役: **Codex GPT-6.2 Sol**（Pass 1 是正検証 ＋ Pass 2 統合 ＋ 最終判定）
- 出力先: `docs/handoffs/audits/M3-A01-audit-report.md`

---

## 参照一次情報・前段監査ドキュメント

- 仕様・決定記録・計画・用語集:
  - `docs/m3-supply-economy-plan.md`、`docs/decisions/decision-log.md` §6〜§7（`M3-01`〜`M3-07`, `ADR-M3-01`）
  - `docs/decisions/open-questions.md`、`docs/spec/game-design-v0.3-draft.md`、`docs/glossary.md`
- 形式モデル・ランナー・デコーダ・テスト:
  - `formal/*.qnt` 全 12 ファイル
  - `scripts/{formal-jvm,formal-checks,m3-checks,run-m3-quint-suite,run-f2-checks,run-f3-checks,run-v3-quint-suite,itf-strict,tlc-trace-to-itf,f1-turn-witness,f2-supply-witness,f3-economy-witness,f0-mvp-witness,m3-s02-mutations}.mjs`
  - `src/core/*.ts`、`src/web/*.ts`、`tests/mbt/**`、`tests/unit/**`
  - `docs/handoffs/reports/m3-verification.md`
- 前回監査・修正指示・修正報告（無条件信用禁止・一次情報で裏取りすること）:
  - `docs/handoffs/audits/M3-A01-audit-brief.md`
  - `docs/handoffs/audits/M3-A01-sol-report.md`（Blocker 0 / Major 3 / Minor 2 / Question 1）
  - `docs/handoffs/audits/M3-A01-luna-report.md`（PASS: Blocker 0 / Major 0 / Minor 0 / Question 0）
  - `docs/handoffs/tasks/M3-T04-fix1.md`、`docs/handoffs/tasks/M3-T04-fix1-report.md`

---

## 再監査で確認すべき項目

1. **`M3-A01-S01`（Major：Apalache JVM 終了待機と TLC 直列分離）**:
   - `scripts/formal-jvm.mjs`, `scripts/formal-checks.mjs`, `scripts/run-m3-quint-suite.mjs`, `scripts/run-f2-checks.mjs`, `scripts/run-f3-checks.mjs` を確認し、すべての TLC 実行・Witness 実行が `quint compile --target=tlaplus` 後に Apalache JVM へ SIGTERM 送信＆プロセス終了（`close`/消失）待機・不在アサートを経てから `tlc2.TLC` を起動しているか（`quint verify --backend=tlc` による並存が残っていないか）。
   - `tests/unit/m3-quint-suite.test.ts` の検証内容と、Apalache 有界検査ログの正規取得を確認。
2. **`M3-A01-S02`（Major：P-06 / P-07 形式性質の 3 つの穴の解消）**:
   - `formal/f0_mvp_integrated.qnt`（主設定：手番終了時かつ同ターン内での `firstArrival ∪ stableConnected ∪ stableEnclave` 収穫マーク必須化、および 10T 縮約 `propF0Transitions` の生前後状態からの収入差分・二重収穫抑止検査）と `formal/f3_economy_turn.qnt`（`propP11P12_Transitions` 等による B 手番末ターン進行時のリセット前精算と `treasury` 増分一致検証）を一次ソースで検査すること。
   - Pass 1 で指摘した 3 つの破壊変異（`ts2 = ts1`、`B` ターン進行時 `+1` 誤加算、F0 10T `endWith(false, false)`）を隔離一時コピー（または `scripts/m3-s02-mutations.mjs` の処理検証・独自変異検証）で再現し、すべて拒否されることを確認すること。
3. **`M3-A01-S03`（Major：生 JSON 重複オブジェクトキーの拒否）**:
   - `scripts/itf-strict.mjs` の `parseStrictJson` および `tests/mbt/itf-parser.ts` / `replay-runner.ts` / `scripts/run-m3-quint-suite.mjs` / `scripts/tlc-trace-to-itf.mjs` / 各 Witness チェッカーを確認し、トップレベル・状態 0（`"…::turn":{"#bigint":"999"},"…::turn":{"#bigint":"1"}` 等）・ネストオブジェクト・TLC JSON 入力の重複メンバーキーを `JSON.parse` 上書き前にすべて拒否できるか（かつエスケープ文字列リテラル内の疑似重複を誤検出しないか）を独自再現テストで確認すること。
4. **`S04`（Minor）・`S05`（Minor）・`S06`（Question）の解消**:
   - `S04`：`docs/handoffs/reports/m3-verification.md` と `scripts/run-m3-quint-suite.mjs` / `m3-checks.mjs` で F2 P-05 範囲、F0 10T の不変条件 vs 時相性質代用範囲、ステップ換算表の `F0 MBT`/`W0-01..07` 部隊数表記（1〜5 / 2〜10）、`F2 sea` 部隊数（4部隊）が整合しているか。
   - `S05`：`docs/glossary.md` 等に F3 縮約（`EconomicVictory`/`VpVictory` 経路保持）と F0/TS（`DrawResult`/`Draw` 専用理由）の対応表が明記されているか。
   - `S06`：`docs/decisions/decision-log.md` §7・`docs/m3-supply-economy-plan.md`・`formal/witnesses/f2_witnesses.qnt`（`w03ReclaimBlockerTest`）で、元の遮断マス自体の奪還再接続と別ルート再接続の双方が明記・確認されているか。
5. **Pass 2 項目・再現性・リポジトリ健全性**:
   - `formal/` 以下全 12 個の `.qnt` の実測 SHA-256 と `docs/handoffs/reports/m3-verification.md`（50/50 PASS）が 12/12 一致するか。
   - `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0 か、また `tests/regressions/itf/` が `.gitkeep` のみか（`git status --short` 確認）。
   - ※ Apalache と TLC は絶対に並列実行せず、ポーリングループ（tail 監視等）は禁止。ブロッキング実行で完了を待つこと。

---

## 出力仕様（`docs/handoffs/audits/M3-A01-audit-report.md`）

`M3-A01-audit-brief.md` に準拠し、Pass 1・Pass 2・Reaudit1 を統合した最終監査レポートを **`docs/handoffs/audits/M3-A01-audit-report.md`** へ以下の 5 章立てで出力すること：

1. `## 全体判定`（`**APPROVE**` または `**REQUEST_CHANGES**`、Blocker / Major / Minor / Question 件数）
2. `## 必須指摘一覧`（未解決がなければ 0 件と明記し、`### 改善指摘`・Pass 1/2/S01〜S06 解消確認表を含む）
3. `## 質問/ADR候補`
4. `## 検証ログサマリー`
5. `## 未検証範囲とM4へのリスク`

※ 終了時点で `docs/handoffs/audits/M3-A01-audit-report.md` 以外の作業ツリー差分・一時ファイルを一切残さないこと。
