# 独立監査指示書：M3-A01（M3 補給・経済・VP決着・7×7ヘクス縦切り監査）

対象ディレクトリ：`/Users/aoitan/workspace/100apps/10-turn-4x`
監査基準一次情報：
- `docs/m3-supply-economy-plan.md`、`docs/decisions/decision-log.md` §6〜§7（`M3-01`〜`M3-07`, `ADR-M3-01`）、`docs/decisions/open-questions.md`
- `docs/spec/game-design-v0.3-draft.md`、`docs/glossary.md`
- `formal/*.qnt` 全12ファイル（特に `f2_road_supply.qnt`, `f3_economy_turn.qnt`, `f0_mvp_integrated.qnt`, `witnesses/{f2,f3,f0}_witnesses.qnt`）
- `scripts/{itf-strict,tlc-trace-to-itf,f2-supply-witness,f3-economy-witness,f0-mvp-witness,generate-f0-traces,run-m3-quint-suite}.mjs`
- `src/core/*.ts`、`src/web/*.ts`、`index.html`、`package.json`
- `tests/mbt/**`、`tests/unit/**`、`docs/handoffs/reports/m3-verification.md`
- （参考のみ・無条件信用禁止）`docs/handoffs/tasks/M3-T01a-report.md`, `M3-T01b-report.md`, `M3-T02-report.md`, `M3-T03-report.md`, `M3-T04-report.md`

---

## Pass 1 担当：Codex GPT-6.2 Sol（項目 1〜4：論理・F2/F3/F0形式・Witness・MBT・破壊テスト）

出力先：`docs/handoffs/audits/M3-A01-sol-report.md`

1. **形式モデル（F2 / F3 / F0）と M3 ルール整合**：
   - **`F2`（`formal/f2_road_supply.qnt`）**：2×4 陸・3×3 海解禁上で、道路/航路（閾値 2・所有不問・単調非減少）、`M3-04` 補給接続（`!hasEnemyUnit && (owner == p || (owner == None && hasRoad))`）、`P-04`（独立進入履歴一致）、`P-05`（冪集合カット条件の非同語反復検証）、`P-10`（海非領有）および負例 TLC 3 件が成立するか。
   - **`F3`（`formal/f3_economy_turn.qnt`）**：閉形式接続式（木グラフ検算つき）、`EndPlayerTurn` 8段階順序、先着（`+1`）と安定生産（`+2/+1`）双方の `harvestedThisTurn = true`（`P-06`/`P-07` `incomeLedger` 台帳一致）、接続回復（`+1`、上限4）、経済勝利（同時 `Draw`）、10T VP 決着＋`weakFair` 付き時相 `eventually(status == Finished)`、負例 TLC 3 件（停止検証含む）および Apalache 有界検査が成立するか。
   - **`F0`（`formal/f0_mvp_integrated.qnt`）**：F1+F2+F3 統合 8段階順序、`P-01`〜`P-12`（Warshall 推移閉包との独立 P-05 照合・`weakFair` 時相含む）、負例 TLC 5 件が成立するか。また `f0_mvp_ten_turns` 縮約（`A0` のみ操作等、`ADR-M3-01`・`m3-verification.md` 制約記述）が正直・妥当か。
2. **独立 Witness チェッカー群と厳格生 ITF デコード（`scripts/itf-strict.mjs`, `f2-supply-witness.mjs`, `f3-economy-witness.mjs`, `f0-mvp-witness.mjs`）**：
   - 生 ITF の重複キー・異型キー・不正 `#bigint` リテラル・未知タグ・セット重複・状態 0 の初期値逸脱を正規化前に確実に拒否できるか。
   - 補助変数（`lastAction`, `actualEntries`, `turnIncomeLedger`, `prev*`, `cutTiles`）を改変・削除しても判定に漏れがないか。全 Witness（`W2-01..04`, `W3-01..06`, `W0-01..08`）で意図した事象が本当に起きているか生トレースを確認。
3. **TS コアエンジン（`src/core/`）と MBT リプレイ照合（`tests/mbt/`）**：
   - `EndPlayerTurn` 8段階順序（`captureStations` ＋先着 → 供給再計算 → 首都陥落即時終了 → 安定生産＆収穫済記録 → 接続回復 → 経済勝利 → 10T VP ＆ 3 段タイブレーク → 手番交代・B手番末リセット）が形式モデルと一致するか。
   - `tests/mbt/state-projection.ts` がダミー除外・暫定上書きゼロで 13 観測項目＋イベント要約を比較しているか。
   - 隔離一時コピー上で実ソース（`resolver.ts`, `supply.ts`, `economy.ts`, `victory.ts`）を壊す破壊テスト（移動領有、道路閾値、遮断無視、途中再計算漏れ、二重収穫、収穫解除漏れ、飛地収入誤り、回復対象/上限誤り、首都陥落後生産、経済勝利無効、VP 資金漏れ・1T遅延、決着後ロック解除等）を実施し、ユニット／property／MBT での検出率を実測すること。
4. **実行効率と直列遵守**：
   - `Apalache` と `TLC` を絶対に並列実行しないこと。ポーリングループ（tail 監視ループ等）禁止。コマンドはブロッキング実行で回収し、`npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` 及び `.qnt` 12ファイルの SHA-256 照合（必要に応じ `node scripts/run-m3-quint-suite.mjs` の再実行・スポットチェック）を実施。

---

## Pass 2 担当：Codex GPT-6 Luna（項目 5〜10：設定伝播・境界・7×7対称性・Web UI・用語集・再現性）

出力先：`docs/handoffs/audits/M3-A01-luna-report.md`

5. **`RuleConfig` 全パラメータ外出しと伝播**：既存 8 個＋ M3 新規 11 個（`initialTreasury`, `connectedIncome`, `enclaveIncome`, `firstArrivalIncome`, `healAmount`, `economicVictoryTiles`, `economicVictoryTreasury`, `vpPerConnectedTile`, `vpPerEnclaveTile`, `vpPerTreasury`, `vpPerDefeat`）の直書きがないか。
6. **`src/core/` 純粋境界と 7×7 ヘクス対称性（`M3-06`）**：
   - `src/core/`（`supply.ts`, `economy.ts` 含む）に DOM / Web API / 乱数 / 時刻 / IO が混入していないか。
   - `grid7x7_hex` が odd-r 7 行の **上下鏡映 `(r, c) -> (6 - r, c)`** で厳密なグラフ自己同型（辺・地形・首都・初期領有・初期部隊・到達可能性）を満たしているか。
7. **M3 スコープ厳守**：M4+ 機能（施設建設・徴兵・追加研究・技術ツリー/伝播・森/丘地形バフ戦闘効果・クリティカル・長距離・初期3枠化/資金ボーナス・霧・AI・BGM/SE）が混入していないか。
8. **Web UI とキーボード／非色依存表現（`src/web/*`, `index.html`）**：
   - 4 盤面（`2×4`, `3×3`, `4×5`, `grid7x7_hex`）の切替・レスポンシブ SVG 表示。
   - 色だけでなく文字・記号・線種で「接続／飛地」「今T収穫済」「道路／航路」「回復予定」を区別でき、`role="button"`, `tabindex`, `aria-label` が整っているか。
   - HUD に両軍の所持資金・接続/飛地数・経済勝利進捗・撃破数・現在 VP 内訳が表示され、7×7 盤面を含め矢印/WASD/QEZC/`Enter`/`Space`/`Esc`（選択解除＋DOMフォーカス解放）が機能し、`Finished` 後にロックされるか。
9. **文言・用語集一致（`docs/glossary.md`, `src/web/messages.ts`）**：M3 新イベント 3 種・`EconomicVictory` / `VpVictory` / `Draw`・VP 内訳・拒否理由が `assertNever` で網羅され、用語集と一致しているか。
10. **再現性・検証レポート整合（`docs/handoffs/reports/m3-verification.md`）**：全 12 個の `.qnt` SHA-256、ステップ換算表、50 検査結果、制約（`f0_mvp_main` 2T・`f0_mvp_ten_turns` A0 限定・`F2` P-05 カットのみ等）の誠実な記載、`tests/regressions/itf/` の清潔さ。

---

## 統合フェーズ（GPT-6.2 Sol）

出力先：`docs/handoffs/audits/M3-A01-audit-report.md`

- `M3-A01-sol-report.md` と `M3-A01-luna-report.md` を統合し、一次ソースで境界・反例を確認の上、以下の 5 章立てで記録する：
  1. `## 全体判定`（`**APPROVE**` または `**REQUEST_CHANGES**`、Blocker / Major / Minor / Question 件数）
  2. `## 必須指摘一覧`（および `### 改善指摘`）
  3. `## 質問/ADR候補`
  4. `## 検証ログサマリー`
  5. `## 未検証範囲とM4へのリスク`

※ すべての監査フェーズにおいて、終了時点で規定の報告書以外の作業ツリー差分・一時ファイルを絶対に残さないこと（`tests/regressions/itf/` も `.gitkeep` のみ維持）。
