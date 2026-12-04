# M5b 実装・検証計画：決定論ヒューリスティック AI 対戦（観測射影ベース・非チート）

- **基準ベースライン**: `v0.5-m5a-approved`（`84da6de`）
- **仕様根拠**: [`docs/decisions/decision-log.md`](decisions/decision-log.md) §11（`M5b-01`〜`M5b-06`）、[`docs/decisions/open-questions.md`](decisions/open-questions.md)

---

## 1. M5b スコープ境界

### M5b に含めるもの
1. **AI 入力契約（`AiDecisionContext` / `M5b-01`）**:
   - `PlayerObservation`（`M5a` / `F6` MBT 互換維持のため無変更）＋自軍生存部隊の行動詳細 `ownUnits`（`mp`, `actedThisTurn`, `hasMovedThisTurn`, `visitedThisTurn`, `stationedAtTurnStart`, `newlyRecruited`）＋地形・特徴を持たない静的位相グラフ `AiBoardTopology`＋公開 `config`＋同一手番内の通行不能未探索マス記憶 `blockedUnexploredTiles` のみを `decideAiCommand(context, profile)` へ渡す。
   - `src/core/ai.ts` は `EngineState`・`MapGraph` をインポート・参照しない。
2. **決定論ヒューリスティック AI と手番実行器（`M5b-02` / `M5b-03`）**:
   - `src/core/ai.ts`: 3 プロファイル（`balanced`・`aggressive`・`science`）の決定論スコアリングとタイブレーク。即時勝利（首都陥落・中世科学勝利・敵部隊撃破）、首都防衛、有利戦闘（近接/長距離・地形/施設補正考慮）、未探索/遺跡/資源探索、施設建設、徴兵、技術解禁（`Combat`/`Navigation`/`Domestic`/`Medieval`）、追加研究を評価して `AiDecision { command, score, reason }` を返す。
   - `src/core/ai-runner.ts`: `buildAiDecisionContext(state, viewer, blockedUnexploredTiles)`、`stepAiPlayer(state, options)`、`runAiTurn(state, options)`、`simulateAiMatch(config)`。最大 64 ステップ/手番上限、未探索 `ImpassableTerrain` 記録・再試行（`Navigation` 解禁時リセット）、安全フォールバック `EndPlayerTurn` を実装。
3. **Web UI 対戦モード・自動進行・思考秘匿・用語集（`M5b-04`）**:
   - `#match-mode`（`human-vs-human` 既定 / `human-vs-ai` / `ai-vs-human` / `ai-vs-ai`）、`#ai-profile`（`balanced` 既定 / `aggressive` / `science`）、`#ai-auto`（既定 ON、約 250ms 間隔）、`#ai-step`、`#ai-run-turn`、`#ai-status`。
   - `human-vs-ai` / `ai-vs-human` で `viewMode === "active"` の間は AI 手番中も人間視点へ固定し、相手の霧情報・秘密経済・思考理由 `decision.reason` を遮断。
   - `docs/glossary.md` に M5b 用語節を追加。
4. **TDD 検証と Codex 独立監査（`M5b-05`）**:
   - 情報非干渉（`fast-check`）・合法手・停止性・4×5 / 7×7 全 9 組合せ完走・純粋性・Web TDD・実 Chrome 3 ビューポート・Codex Pass 1（Sol）+ Pass 2（Luna）→ 指摘解消 → 統合再監査 `APPROVE`。

### M5b に含めないもの（対象外）
- 形式仕様 `.qnt`（既存 18 本）の改変
- 強化学習 / LLM ベース AI、ネットワーク対戦
- `P2-UI-LAYOUT`（スマホ幅 UI 配置改善）、本番アート、BGM/SE

---

## 2. タスク分解
- **Step 1（完了目標）**: `M5b` Step 0 文書化（`decision-log.md` §11、`docs/m5b-ai-plan.md`）
- **Step 2（`M5b-T01` / Opus 5.5）**: `src/core/ai.ts`, `src/core/ai-runner.ts`, `src/core/engine.ts` 再エクスポート、TDD 単体・`fast-check` 非干渉・全 9 組合せ完走・純粋性テスト
- **Step 3（`M5b-T02` / Sonnet 5.5）**: Web UI AI 対戦モード・タイマー制御・思考非公開・`docs/glossary.md` 更新、TDD 単体＆実 Chrome 3 ビューポート検証
- **Step 4（`M5b-A01` / Codex Sol + Luna）**: Pass 1・Pass 2・必要時修正 `M5b-T02-fix1`・統合再監査 **`APPROVE`**
- **Step 5**: 最終 `check:toolchain`・Vite HTTP 200 確認・引き継ぎ
