# 独立品質監査指示書：M5b-A01（決定論ヒューリスティック AI 対戦・観測射影専用入力）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: M5b 完了状態（`M5b-T01`〜`M5b-T02`、最新コミット `625537e`）
- **参照すべき正本・仕様資料**:
  - [`docs/m5b-ai-plan.md`](../../m5b-ai-plan.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§11 `M5b-01`〜`M5b-06`）
  - [`docs/decisions/open-questions.md`](../../decisions/open-questions.md)（`P2-UI-LAYOUT` の保留合意）
  - [`docs/glossary.md`](../../glossary.md)
  - [`docs/handoffs/tasks/M5b-T01-report.md`](../tasks/M5b-T01-report.md) / [`M5b-T02-report.md`](../tasks/M5b-T02-report.md)
- **監査体制と出力**:
  1. **Pass 1（GPT-6.2 Sol）**: `docs/handoffs/audits/M5b-A01-sol-report.md` — 隔離コピー（`git archive HEAD`）、全 18 本 `.qnt` SHA-256、AI 入力契約（`AiDecisionContext`）の境界・非干渉・決定論・全 36 局 10 ターン以内決着・未探索 `ImpassableTerrain` 回避と `EndPlayerTurn` フォールバック停止性の独立実測、**実ヘッドレス Chrome 3 ビューポート（`1440×1000`, `1280×720`, `390×844` タッチ含む）** での `human-vs-ai` 霧 ON 非公開維持・`ai-vs-ai` 完走・タイマー多重発火なし・390 タッチ 1 タップ選択/移動維持・SVG `getBBox()` 重なり/はみ出し 0・404/console エラー 0。
  2. **Pass 2（GPT-6 Luna）**: `docs/handoffs/audits/M5b-A01-luna-report.md` — `src/core/ai.ts` の `EngineState` / `MapGraph` / `validation` / `resolver` / `Math.random` / DOM / IO 非依存と純粋性、`PlayerObservation` 契約無変更確認、`M3_RULE_CONFIG` / `M4A_RULE_CONFIG` / `M4B_RULE_CONFIG` 後方互換、用語集・UI 文言整合、M5b 範囲外（学習 AI / `P2-UI-LAYOUT` / 本番素材 / BGM・SE / 既存 18 本 `.qnt` 無改変）境界、隔離コピー上の全 8 コマンド（`typecheck`, `quint:check`, `npm test`, `mbt:fresh`, `mbt:f4:fresh`, `mbt:f5:fresh`, `mbt:f6:fresh`, `build`）終了コード 0、`tests/regressions/itf/` が `.gitkeep` のみ確認。
  3. **統合判定（GPT-6.2 Sol）**: `docs/handoffs/audits/M5b-A01-audit-report.md` — Pass 1 と Pass 2 を統合し、`APPROVE` または `REQUEST_CHANGES`（`Blocker / Major / Minor / Question` 分類）を確定する。

---

## 0. 独立品質監査の厳守ルール
1. **一次実測に基づく判断**: `git archive HEAD` でリポジトリ外の隔離コピーを作って検証を実行し、完了後は一時ディレクトリと今回起動した背景プロセス（Chrome / Vite / Java 等）をすべて削除すること（作業前から稼働しているプロセスには触れない）。
2. **元リポジトリ無変更**: 担当する監査報告書ファイル以外の追跡・未追跡ファイルを残さず、`tests/regressions/itf/` を `.gitkeep` のみに保つ。
3. **直列実行・プロセス衛生**: Quint / Apalache / TLC は 1 本ずつ直列で起動し、OS `TMPDIR` の `SANY*` 件数が増えていないか確認する。
4. **全 18 本 `.qnt` 不変**: M1〜M4b 16 本および M5a `F6` 2 本の SHA-256 が従来値と完全一致すること。

---

## 1. 監査観点

### A. TS コア決定論 AI・非干渉境界・停止性（主に Pass 1 / Sol）
1. **入力型境界と非干渉（`M5b-01` / `M5b-05`）**:
   - `AiBoardTopology` に `terrain` や `landFeatures` が含まれないこと、`buildAiDecisionContext` が `Unexplored` の属性・探索済みの最新変化・観測外敵部隊・相手経済を一切含まないこと。
   - 隔離コピー上の独立スクリプトで、視界外タイルの地形/特徴/施設、観測外敵部隊、視界外新兵フラグ、相手資金/科学/接続/遺跡を書き換えた複数組で `buildAiDecisionContext` と `decideAiCommand` がバイト完全一致することを実測する。
2. **決定論・プロファイル差・戦術判断（`M5b-03`）**:
   - 同一入力に対し `decideAiCommand` / `rankAiCandidates` が常に完全一致すること。
   - `balanced` / `aggressive` / `science` の 3 プロファイルで意図的な差が出ること。
   - `Medieval` 即時科学勝利、首都防衛、有利撃破、未探索開拓、行動枠 0 の移動済み 2 歩目・技術解禁が適切に選ばれること。
3. **停止性と未探索 `ImpassableTerrain` 回復（`M5b-02`）**:
   - 隣接 `Unexplored` マスが山または未解禁海で `ImpassableTerrain` になったとき `blockedUnexploredTiles` に記録して次候補を選び、`Navigation` 解禁で記憶がクリアされること。
   - 不正候補を返す差し替え関数や長期連打でも `MAX_AI_STEPS_PER_TURN = 64` または `EndPlayerTurn` フォールバックにより確実に手番が終端すること。
   - `grid4x5_hex`・`grid7x7_hex`（霧 ON/OFF）× 3×3 プロファイル全 36 局が 10 ターン以内に例外なく完走すること。

### B. 実ブラウザ（Headless Chrome）3 ビューポート DOM・AI 対局・タッチ検証（主に Pass 1 / Sol）
隔離コピーで Vite を一時ポート起動し、実 Chrome 3 サイズ（`1440×1000`, `1280×720`, `390×844`）で以下を実測する:
1. **通常表示・390 タッチ保護**:
   - 既定 `human-vs-human` で自動タイマーが勝手に走らないこと。
   - 390×844 タッチ入力で初期カーソル `#5` から `#10` 1 タップ選択→`#11` 1 タップ移動が引き続き成立すること。
   - SVG `getBBox()` で重なり 0・ヘクス外はみ出し 0・404 / `console.error` / `pageerror` 0、インライン SVG favicon 維持。
2. **`human-vs-ai` / `ai-vs-human` 対局と秘匿維持（`M5b-04`）**:
   - 人間（勢力 A）の手番終了後、AI（勢力 B）が自動進行または `#ai-step` / `#ai-run-turn` で手番を完遂して A の手番へ戻ること。
   - その進行中・帰還後の A 視点で、AI 側の視界情報・相手経済・秘匿イベントログ・`decision.reason` の内部思考文言が画面上のどこ（`#ai-status`・ログ・HUD・盤面・詳細・状況）にも表示されないこと（`God` 視点で理由・全経済が見える対照確認）。
   - AI 手番中は人間操作ボタンが無効であり、モード・プロファイル連打や切替後も多重タイマーが起きないこと。
   - `#ai-step` / `#ai-run-turn` 実行後にボタンが無効化されてもフォーカスが `BODY` へ落ちないこと。
3. **`ai-vs-ai` 観戦対局完走**:
   - 霧 ON で決着まで自動完走し、決着後はタイマー停止・AI ボタン無効・全マス/全経済/VP/過去全ログ/AI 判断理由の全公開となること。

### C. 純粋性・後方互換・用語集・スコープ・全コマンド再実行（主に Pass 2 / Luna + Sol 統合）
1. **`src/core/ai.ts` 非依存と純粋性**:
   - `EngineState`・`MapGraph`・`validation`・`resolver`・`map-graph`・`Math.random`・`crypto`・`Date`・DOM・IO・`src/web` 依存が一切ないこと。
   - `src/core/observation.ts` の `PlayerObservation` 型契約、`M3_RULE_CONFIG` / `M4A_RULE_CONFIG` / `M4B_RULE_CONFIG` 後方互換（`fogEnabled: false`）、`DEFAULT_RULE_CONFIG.fogEnabled === true` が維持されていること。
2. **用語集・境界・既存コマンド再実行**:
   - `docs/glossary.md` と UI 文言が整合し、学習 AI・`P2-UI-LAYOUT`・本番素材・BGM/SE が未混入であること。
   - 隔離コピーで全 8 コマンド（`npm run typecheck`, `npm run quint:check`, `npm test`, `npm run mbt:fresh`, `npm run mbt:f4:fresh`, `npm run mbt:f5:fresh`, `npm run mbt:f6:fresh`, `npm run build`）が終了コード 0 であり、`tests/regressions/itf/` が `.gitkeep` のみであること。

---

## 2. 判定基準
- **`APPROVE`**: Blocker 0 件 **かつ** Major 0 件 **かつ** Minor 0 件 **かつ** 未解決 Question 0 件。
- **`REQUEST_CHANGES`**: Blocker / Major / 未解決 Minor / 要仕様確認 Question がある場合（再現手順・ファイル行・最小修正案を記載）。
