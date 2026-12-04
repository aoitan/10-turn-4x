# 独立品質監査指示書：M5c-A01（遺跡の選択式報酬フレームワーク・F7）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: M5c 完了状態（`M5c-T01`〜`M5c-T04`、最新コミット `2b6f0bf`）
- **参照すべき正本・仕様資料**:
  - [`docs/m5c-ruins-choice-plan.md`](../../m5c-ruins-choice-plan.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§12 `M5c-01`〜`M5c-06`）
  - [`docs/decisions/open-questions.md`](../../decisions/open-questions.md)
  - [`docs/glossary.md`](../../glossary.md)
  - [`docs/handoffs/tasks/M5c-T01-report.md`](../tasks/M5c-T01-report.md) / [`M5c-T02-report.md`](../tasks/M5c-T02-report.md) / [`M5c-T03-report.md`](../tasks/M5c-T03-report.md) / [`M5c-T04-report.md`](../tasks/M5c-T04-report.md)
- **監査体制と出力**:
  1. **Pass 1（GPT-6.2 Sol）**: `docs/handoffs/audits/M5c-A01-sol-report.md` — 隔離コピー（`git archive HEAD` に `node_modules`・`.tools` を参照可能にした作業コピー）、既存 18 本 `.qnt` SHA-256 不変確認、TS コアの状態遷移（行動枠 0・複数遺跡 `sortedUnitIds` 順キュー・②〜⑧保留と最後選択での完遂）・`pool.length <= count` 時の `rngState` 不消費・霧 ON 進行中の観測非干渉性（相手観測の `phase` 正規化含む）・AI フック `scoreRuinsRewardOption` と停止性・F7 ITF-MBT（Witness `W7-01`〜`W7-05` ＋ 19 種専用ミュータント全殺傷）の独立実測、**実ヘッドレス Chrome 3 ビューポート（`1440×1000`, `1280×720`, `390×844` タッチ含む）** での `#ruins-choice-panel` 表示/操作ロック/選択完了・相手視点と AI 手番中の秘匿維持・390 タッチ 1 タップ選択/移動維持・SVG `getBBox()` 重なり/はみ出し 0・404/console エラー 0。
  2. **Pass 2（GPT-6 Luna）**: `docs/handoffs/audits/M5c-A01-luna-report.md` — `formal/f7_ruins_choice.qnt`・`formal/witnesses/f7_witnesses.qnt` の網羅性・`ADR-M5c-01` と P5-05/P5-09 保留の妥当性・負例 8 本と `propF7Transitions` 検出整合、`src/core/ruins.ts` と `src/core/ai.ts` の純粋性・非チート維持、`src/web/board.ts`/`main.ts`/`messages.ts` の生 `pendingRuinsChoices` 禁止遵守、`M3`/`M4A`/`M4B`/`M5A` 後方互換（`ruinsChoiceEnabled: false`）、用語集整合、M5c スコープ外（3 択化・国家特性・数値設計・`P2-UI-LAYOUT`・本番アート・BGM/SE）非混入確認、隔離コピー上での `typecheck`, `formal:typecheck:f7`, `formal:test:f7`, `quint:check`, `npm test`, `mbt:f6:fresh`, `mbt:f7:fresh`, `build`（必要に応じて `quint:verify:m5c` の確認、および OS `TMPDIR` `SANY*` 残存数 +0・`tests/regressions/itf/` が `.gitkeep` のみ）確認。
  3. **統合判定（GPT-6.2 Sol）**: `docs/handoffs/audits/M5c-A01-audit-report.md` — Pass 1 と Pass 2 を統合し、`APPROVE` または `REQUEST_CHANGES`（`Blocker / Major / Minor / Question` 分類）を確定する。

---

## 0. 独立品質監査の厳守ルール
1. **一次実測に基づく判断**: `git archive HEAD` でリポジトリ外の隔離コピーを作って検証を実行し、完了後は一時ディレクトリと**今回自分で起動した**背景プロセス（Chrome / Vite / Java 等）をすべて削除すること（作業前から稼働している既存の Vite や他プロセスには触れない）。
2. **元リポジトリ無変更**: 担当する監査報告書ファイル以外の追跡・未追跡ファイルを残さず、`tests/regressions/itf/` を `.gitkeep` のみに保つ。
3. **直列実行・プロセス衛生**: Quint / Apalache / TLC は 1 本ずつ直列で起動（ポート 8822 競合を避ける）し、OS `TMPDIR` の `SANY*` 件数が増えていないか確認する。
4. **既存 18 本 `.qnt` 不変**: M1〜M4b 16 本および M5a `F6` 2 本の SHA-256 が `docs/handoffs/reports/m5a-verification.md` の値と完全一致すること。

---

## 1. 監査観点

### A. TS コア状態遷移・RNG・観測非干渉・AI フック（主に Pass 1 / Sol）
1. **選択式報酬の遷移と行動枠 0（`M5c-01`）**:
   - `EndPlayerTurn` 内の ① 領有確定（`captureStations`）で未探索遺跡を初回領有したときだけ `RuinsRewardChoice` へ入り、② 補給再計算・③ 首都陥落・④〜⑧ が保留されること。
   - `remainingSlots === 0` でも選択可能で、選択時に行動枠が消費されないこと。
   - `RuinsRewardChoice` 中は通常操作と `EndPlayerTurn` が `WrongPhase`、不正インデックスが `InvalidRuinsChoice` で拒否されること。
   - 同ターン 2 遺跡踏破時に `sortedUnitIds` 昇順キューで順次選択され、最後の 1 件適用時に ②〜⑧（首都陥落・経済勝利・ターン末 VP・手番交代）が完遂すること。
   - 既探索遺跡の再領有では再提示・二重報酬が起きないこと。
2. **候補生成・RNG 不消費・バランス不変（`M5c-02`）**:
   - 今回候補 1 種（`classic_ruins_cache`）のとき `drawRuinsCandidates` および対局を通じて `rngState` を 1 ビットも消費せず、`M5A_RULE_CONFIG`（即時報酬）と最終経済/科学/VP が同値であること。
   - `pool.length > count` のときのみ Mulberry32 で重複なく決定論抽出されること。
3. **霧秘匿・観測非干渉・決着時全公開（`M5c-03`）**:
   - 霧 ON・進行中の相手側 `PlayerObservation` で `phase === "PlayerTurn"`・`pendingRuinsChoice === null` となり、相手ログに `RuinsRewardOffered` / `RuinsExplored` が漏れないこと。
   - 決着時（`status === "Finished"`）は全過去ログと状態が全公開されること。
4. **AI フックと停止性（`M5c-04`）**:
   - `scoreRuinsRewardOption` がプロファイル別重み・確定的タイブレークで候補を選び、`runAiTurn` / `simulateAiMatch` が 4×5・7×7 全組合せで停滞・無限ループなく完走すること。

### B. F7 ITF-MBT 照合＋実ブラウザ 3 ビューポート（主に Pass 1 / Sol）
1. **MBT 照合とミュータント検査**:
   - `tests/mbt/f7-conformance.test.ts`（Witness `W7-01`〜`W7-05` ＋ `--mbt` ＋ 19 種ミュータント全殺傷）が隔離コピー上で独立パスすること。
2. **実ヘッドレス Chrome 3 ビューポート（`1440×1000`, `1280×720`, `390×844`）**:
   - 遺跡踏破後の手番終了で `#ruins-choice-panel` が表示され、通常ボタン（`#end-turn`, 建設, 徴兵, 技術, 追加研究）および盤面クリックが止まり、候補押下で報酬適用・手番交代すること（フォーカスが `BODY` へ落ちないこと）。
   - `human-vs-ai` の AI 手番中や非手番視点で `#ruins-choice-panel`・候補内容・秘匿ログが一切露出しないこと。
   - `390×844` タッチ 1 タップ選択/移動が維持され、SVG `getBBox()` 重なり 0・はみ出し 0・404 / `console.error` / `pageerror` 0、インライン SVG favicon 維持。

### C. 形式モデル F7・純粋性・後方互換・スコープ・全コマンド再実行（主に Pass 2 / Luna + Sol 統合）
1. **`F7` 形式モデルと `ADR-M5c-01` 妥当性**:
   - `formal/f7_ruins_choice.qnt`・`formal/witnesses/f7_witnesses.qnt` で `P7-01`〜`P7-04`、負例 8 件（P7 不変条件単独＆時相単独検出）、Witness 5 本の整合性。選択フェーズ中のみ P5-05 / P5-09 を保留して完了時に再検証する構成に抜け穴がないか。
2. **純粋性・生状態禁止・後方互換・スコープ境界**:
   - `src/core/ruins.ts`・`src/core/ai.ts` の純粋性と非チート（`EngineState`/`MapGraph` 等非依存）、`src/web/{board,main,messages}.ts` の生状態禁止（`pendingRuinsChoices` 含む）。
   - `M3`/`M4A`/`M4B`/`M5A` の後方互換（`ruinsChoiceEnabled: false`）、`docs/glossary.md` との整合、範囲外機能（3 択化・国家特性・数値再設計・`P2-UI-LAYOUT`・本番アート・BGM/SE）の非混入。
3. **全検証コマンド**:
   - `typecheck`, `formal:typecheck:f7`, `formal:test:f7`, `quint:check`, `npm run mbt:f6:fresh`, `npm run mbt:f7:fresh`, `npm test`, `npm run build` の全終了コード 0、`tests/regressions/itf/` が `.gitkeep` のみ。

---

## 2. 判定基準
- **`APPROVE`**: Blocker 0 件 **かつ** Major 0 件 **かつ** Minor 0 件 **かつ** 未解決 Question 0 件。
- **`REQUEST_CHANGES`**: Blocker / Major / 未解決 Minor / 要仕様確認 Question がある場合（再現手順・ファイル行・最小修正案を記載）。
