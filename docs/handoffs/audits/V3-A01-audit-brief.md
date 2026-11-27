# 独立監査指示書：V3-A01（v0.3 ヘクス＋逐次ターン版 縦切り監査）

対象ディレクトリ：`/Users/aoitan/workspace/100apps/10-turn-4x`
監査基準一次情報：
- `docs/spec/game-design-v0.3-draft.md`、`docs/decisions/decision-log.md`（§6 `V3-01`〜`V3-10`、`ADR-V3-M1-01`）、`docs/decisions/open-questions.md`（§5 `V3-Q1`〜`V3-Q4`）
- `docs/v0.3-rule-check-plan.md`、`docs/glossary.md`
- `formal/f1_turn_types.qnt`、`formal/f1_turn_types_tests.qnt`、`formal/f1_turn_movement.qnt`、`formal/witnesses/f1_turn_witnesses.qnt`
- `scripts/f1-turn-witness.mjs`、`scripts/generate-f1-traces.mjs`、`scripts/run-v3-quint-suite.mjs`、`scripts/quint-output.mjs`
- `src/core/*.ts`、`src/web/*.ts`、`index.html`、`package.json`、`tsconfig.json`
- `tests/mbt/**`、`tests/unit/**`、`docs/handoffs/reports/v3-verification.md`
- （参考のみ・無条件信用禁止）`docs/handoffs/tasks/V3-T01-report.md`〜`V3-T04-report.md`

---

## Pass 1 担当：Codex GPT-6.2 Sol（項目 1〜6：論理・形式・Witness・MBT・破壊テスト）

出力先：`docs/handoffs/audits/V3-A01-sol-report.md`

1. **形式モデルと v0.3 ルール整合**：
   - `formal/f1_turn_movement.qnt` が `V3-01`〜`V3-10`・`V3-Q1`〜`V3-Q3`（特に手番終了時のみ `Land` 領有、`V3-Q1` 1歩目行動枠消費＆別部隊切替後の2歩目移動、`V3-Q2` 1歩後攻撃不発時の中間マス残留、`V3-Q3`/`#6` 往復禁止、`#5` 空首都通過非陥落、`D-06` 両首都陥落 `Draw`、`D-12` 10T時間切れ＋`P-11` 全観測項目凍結）を正しく表現し、不変条件＋時相遷移性質 `propTurnTransitions` が空虚でないか。
   - `ADR-V3-M1-01`（Option A+B：`f1_turn_ten_turns` の `TRACK_SNAPSHOT = false`, `TRAFFIC_CAP = ROAD_THRESHOLD`）の適用境界と負例 TLC（`stepCaptureOnMove`, `stepRevisit`, `stepThawFinished`）が妥当かつ再現できるか。
2. **Apalache Witness 8本と独立 JS チェッカー（`scripts/f1-turn-witness.mjs`）**：
   - 過去の v0.2 監査で問題になった **補助変数依存（`lastAction`, `frozen`, `postFinishSteps`）や不正コマンド・予約すり抜けの偽陰性** がないか。
   - `tests/mbt/fixtures/witnesses/W-01..W-08.itf.json` の生 JSON を確認し、`scripts/f1-turn-witness.mjs` が前後の生状態差（部隊位置・HP・領有・通行回数・道路フラグ）だけで正しく判定し、偽 `lastAction` や不正遷移・1歩目未経由攻撃等の負例を確実に拒否できるか。
3. **TS コアエンジン（`src/core/`）と MBT リプレイ照合（`tests/mbt/`）**：
   - `tests/mbt/state-projection.ts` がダミー除外ゼロで状態変数8つ・部隊8項目・タイル3項目を厳密比較し、`tests/mbt/replay-runner.ts` が `lastAction` の遷移前写し不備や状態差分を確実に検出できるか。
   - 隔離一時コピー／メモリ上で `src/core/` の主要ルール（`StepMove` 即時領有、往復許可、2部隊目枠不消費、不発攻撃時の出発元戻し／通行加算、撃破非進入、空首都通過時即勝利、`seaPassable=true` 時の海マス領有、決着後ロック解除等）を壊す破壊テストを実施し、ユニットテスト／property テスト／MBT のいずれで検出されるか実測すること。
4. **実行効率と直列遵守**：
   - `Apalache` と `TLC` は絶対に並列実行しないこと。長時間の監視ループ（tail ポーリング）は避け、必要コマンドを単一ブロッキング実行でまとめて回収すること。`npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` 及び対象 `.qnt` SHA-256 照合を実施。

---

## Pass 2 担当：Codex GPT-6 Luna（項目 7〜14：設定伝播・境界・ヘクスUI・キーボード操作・再現性）

出力先：`docs/handoffs/audits/V3-A01-luna-report.md`

7. **`RuleConfig` パラメータ外出しと伝播**：`initialHp`, `attackPower`, `slotsPerTurn`, `moveLimit`, `maxTurns`, `roadThreshold`, `seaPassable`（`true` でも海非領有）のマジックナンバー直書きがないか。
8. **`src/core/` 境界・座標非依存・対称性**：`src/core/` に DOM・Web API・乱数・時刻・ファイル IO が混入しておらず、`layoutMeta` がゲームロジックに影響しないか。
9. **M2-v0.3 スコープ厳守**：経済・補給・施設建設 UI・徴兵・研究・技術伝播・霧・クリティカル・長距離攻撃・AI・BGM/SE 等の M3+ 機能が紛れ込んでいないか。
10. **ヘクス盤面 UI とアクセシビリティ（`src/web/board.ts`, `index.html`）**：
    - `grid4x5_hex`, `grid2x4_hex`, `grid3x3_hex` の3種のみ（正方形描画・旧盤面の残骸なし）。
    - 色だけでなく形・文字・線種・記号（`[A]`/`[B]`、`●`/`◆`、`海`/`山`/`首都`/`道`/`終領→`/`歩`/`攻`/`カーソル`、`role="button"`, `tabindex`, `aria-label`）が揃っているか。
11. **キーボード操作と「1歩止め」UX（`src/web/keyboard.ts`, `controller.ts`, `main.ts`）**：
    - 矢印キー / WASD / QEZC による3盤面でのカーソル移動、`Enter`/`Space` の選択・1歩移動・攻撃、`Escape` の選択解除・フォーカス解除、`<textarea>` / `<input>` / `<select>` 入力時のキー保護、`Finished` 後の操作ロック。
12. **文言・用語集一致（`docs/glossary.md`, `src/web/messages.ts`）**：8種イベント・14種拒否理由・勝者/引き分け/時間切れ文言が用語集と矛盾なく、`assertNever` で網羅されているか。
13. **再現性・検証レポート整合（`docs/handoffs/reports/v3-verification.md`）**：ツール固定バージョン、6個の `.qnt` の SHA-256 一致、ステップ換算と未検証制約（5ステップ有界・`f1_turn_ten_turns` 縮約・`BOARD_2X4_HEX` 限定等）の記述に誇張・矛盾がないか。

---

## 統合フェーズ（GPT-6.2 Sol）

出力先：`docs/handoffs/audits/V3-A01-audit-report.md`

- `V3-A01-sol-report.md` と `V3-A01-luna-report.md` を統合し、境界判定・反例再現を一次ソースで確認の上、以下の章立てで記録する：
  1. `## 全体判定`（`**APPROVE**` または `**REQUEST_CHANGES**`、Blocker / Major / Minor / Question 件数）
  2. `## 必須指摘一覧`（および `### 改善指摘`）
  3. `## 質問/ADR候補`
  4. `## 検証ログサマリー`
  5. `## 未検証範囲とM3へのリスク`

※ すべての監査フェーズにおいて、終了時点で規定の報告書以外の作業ツリー差分・一時ファイルを絶対に残さないこと。
