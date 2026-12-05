# M7a 実装・検証計画：ルール値比較つきモンテカルロ探索シミュレータ

- **基準ベースライン**: `v0.6-m6b-approved`（`45d74d8`）
- **仕様根拠**: [`docs/decisions/decision-log.md`](decisions/decision-log.md) §15（`M7a-01`〜`M7a-06`）

---

## 1. M7a スコープ境界

### M7a に含めるもの
1. **オフライン探索シミュレータ `src/sim/`**:
   - `types.ts`: `InfoRegime`（`full_info_ignores_fog` / `observation_only_fog_on` / `observation_only_fog_off`）、掃引バリアント定義、試合・集計結果・抽出リプレイ型。
   - `actions.ts`: `EngineState` 上の確定昇順合法手列挙（満杯徴兵 `{ kind: "Recruit" }` の `tile` 省略仕様遵守）、コマンドキー、短縮表記、`replayMatchCommands`。
   - `mcts.ts`: `valueForA` 統一保持による複数行動手番対応の決定論 UCT-MCTS（Mulberry32、ガイド付きロールアウト、`epsilon`-greedy）。
   - `policies.ts`: `heuristic`・`noisy-heuristic`（観測射影のみ、`rankAiCandidates` top-K 温度サンプリング）・`mcts-fullinfo`（全情報・霧無視）。
   - `sweep.ts`: `grid7x7_hex` 上での基準＋4 軸ルール値掃引（資源 `+2/+1/0`、遺跡 `+4・+4 / +4・0 / 0・+4 / 0・0`、経済資金 `36/48/60`、経済接続マス `8/12/16`）と統計・注目局コマンド列抽出。
   - `report.ts`: **冒頭・各比較表行・全抽出リプレイの 3 箇所すべてに `infoRegime` と `fogEnabled` を明記**する Markdown レポート生成器。
   - `cli.ts` ＋ `package.json` `"sim:balance": "node src/sim/cli.ts"`。
2. **TDD 単体・境界・情報非干渉テスト（`tests/unit/sim-m7a.test.ts`）**。
3. **実測バランス掃引レポート（`docs/reports/M7a-balance-sweep.md`）** と `docs/glossary.md` M7a 節。
4. **Codex 独立品質監査（`M7a-A01`: Sol + Luna → 必要時是正 → `APPROVE`）**。

### M7a に含めないもの（対象外）
- `formal/` 全 20 本の `.qnt`、`src/core/`、`src/web/`、`index.html`、`tests/mbt/` の変更
- `DEFAULT_RULE_CONFIG` の数値変更（M7a は比較調査のみ）
- Web UI への MCTS 搭載・ピンチズーム・強化学習・IS-MCTS

---

## 2. タスク構成
- **Step 1**: M6b クローズ（`main` FF マージ、`v0.6-m6b-approved` タグ・push）、`m7a` ブランチ作成
- **Step 2**: Step 0 文書化（`decision-log.md` §15・本計画書）
- **Step 3 (`M7a-T01` / Claude Sonnet)**: `src/sim/` + `package.json` + `tests/unit/sim-m7a.test.ts`（TDD Red→Green）+ `docs/glossary.md` + 実測 `docs/reports/M7a-balance-sweep.md` 生成・直接検証
- **Step 4 (`M7a-A01` / Codex Sol + Luna)**: 独立品質監査・必要時修正・`APPROVE`
- **Step 5**: 最終直接検証・`origin/m7a` プッシュ・実測比較サマリ報告
