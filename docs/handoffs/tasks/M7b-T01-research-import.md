# M7b-T01: バランス研究ワークツリー取り込みと実験基盤整理（TDD）

## 目的

[`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §16（`M7b-01`〜`M7b-04`）および [`docs/balance-research-plan.md`](../../balance-research-plan.md) に基づき、`../10-turn-4x-balance-research` worktree にある実験用基盤・並列研究スクリプトを、既存の本番ルール・形式モデル・ユニットテストを一切壊さずにリポジトリへ取り込む。

## 厳守制約（重要）

1. **`../10-turn-4x-balance-research` worktree は読み取り専用として扱い、ファイル変更・削除・git 操作を一切行わない。**
2. **変更禁止領域**：
   - `formal/` 全 20 本の `.qnt`
   - `src/core/types.ts`（`BOARD_IDS` 4 盤面固定を絶対維持）
   - `src/core/map-graph.ts`（`BOARD_PRESETS` 4 盤面固定を絶対維持）
   - `src/web/` 6 ファイル・`index.html`
   - `tests/mbt/`
   - `tests/regressions/itf/`（`.gitkeep` のみ）
3. **既存既定値の完全不変**：`M3_RULE_CONFIG`・`M4A_RULE_CONFIG`・`M4B_RULE_CONFIG`・`M5A_RULE_CONFIG`・`DEFAULT_RULE_CONFIG` の挙動は一切変えない（新設フラグ `roundEndVictory`・`roundEndCapitalFall` はともに既定 `false`）。既存の `core-*`・`web-*` 全ユニットテストが 1 件も落ちないこと。
4. **`src/sim/` の純粋性・Node 24 互換**：
   - `src/sim/` は `src/web/`・`Math.random`・`Date.now`・`new Date`・DOM に依存しない。
   - Node IO は `src/sim/cli.ts` のみ。`experimental-boards.ts` も純粋 TS とし、`enum` や parameter property を使わない。
5. **既存のバックグラウンド Vite サーバ（PID `73394` / port `5173`）には絶対に触れない。**
6. **日本語コミット（コミットメッセージにバッククォートを使わない）。**

---

## 取り込み内容

### 1. 実験用ラウンド末判定フラグ（`src/core/ruleset.ts`, `src/core/resolver.ts`）

worktree 側 `src/core/ruleset.ts`・`src/core/resolver.ts` の該当差分を取り込む：
- **`src/core/ruleset.ts`**:
  - `RuleConfig` の `ruinsCandidateCount` の後に追記（`BOOLEAN_KEYS` にも追加し、`createRuleConfig` で非 boolean を `RangeError` で拒否、`M4A_RULE_CONFIG` で `false` 既定）：
    - `readonly roundEndVictory: boolean`
    - `readonly roundEndCapitalFall: boolean`
  - 注意：`core-m4a-ruleset-propagation.test.ts`（`vpPerDefeat..techEnabled`）と `core-m4b-ruleset-propagation.test.ts`（`techEnabled..fogEnabled`）の範囲に影響しないよう、末尾（`ruinsCandidateCount` の後ろ）に追加すること。
- **`src/core/resolver.ts`**:
  - `resolveUnlockTech` で `if (tech === "Medieval" && !config.roundEndVictory)` とし、`roundEndVictory === true` のときは中世解禁で即時決着せず手番末のラウンド末判定へ委ねる。
  - `evaluateRoundEndVictory(state, settled)` を追加し、`finalizeEndPlayerTurn` の ③（`config.roundEndCapitalFall && activePlayer === "A"` なら首都陥落判定をスキップ）・⑥（`config.roundEndVictory` が真なら A 手番ではスキップし、B 手番終了時だけ `evaluateRoundEndVictory` で科学・経済をまとめて判定、同時達成は VP 総計比較、同点 Draw）を worktree どおり実装する。

### 2. 実験用 3 盤面の分離モジュール（`src/sim/experimental-boards.ts` 新規）

- worktree 側 `src/core/map-graph.ts` にある `G10_TERRAIN_TOP` / `GRID10X10_HEX`、`GRID5X5_HEX`、`G6_TERRAIN_TOP` / `GRID6X6_HEX`（および必要なローカル補助関数：`buildHexGrid`, `verticalMirror`, `reflection`, `ownersFrom`, `preset` 相当）を `src/core/map-graph.ts` からはコピーし、**`src/core/` ではなく `src/sim/experimental-boards.ts` に配置する**（`BOARD_PRESETS`, `buildHexGrid`, `isMirrorSymmetric` は `../core/map-graph.ts` から import する）。
- 以下を export する：
  - `export const EXPERIMENTAL_BOARD_IDS = ["grid5x5_hex", "grid6x6_hex", "grid10x10_hex"] as const`
  - `export type ExperimentalBoardId = (typeof EXPERIMENTAL_BOARD_IDS)[number]`
  - `export type SimBoardId = BoardId | ExperimentalBoardId`
  - `export const SIM_BOARD_IDS: readonly SimBoardId[] = Object.freeze([...BOARD_IDS, ...EXPERIMENTAL_BOARD_IDS])`
  - `export const EXPERIMENTAL_BOARD_PRESETS: Readonly<Record<ExperimentalBoardId, BoardPreset>>`
  - `export function getSimBoardPreset(boardId: SimBoardId): BoardPreset`（`EXPERIMENTAL_BOARD_IDS` なら `EXPERIMENTAL_BOARD_PRESETS`、それ以外は `getBoardPreset(boardId)` を返す）。
- 本番 `BOARD_IDS`（4 盤面）は一切増やさない。

### 3. `src/sim/` 拡張（`types.ts`, `actions.ts`, `policies.ts`, `sweep.ts`, `report.ts`, `cli.ts`）

1. **`SimBoardId` 対応**：`SimMatchResult`, `ExtractedReplay`, `BalanceSweepOptions`, `BalanceSweepSuite`, `PlaySimMatchOptions`, `replayMatchCommands` の盤面型を `SimBoardId` に拡張し、初期状態生成を `createInitialState(boardId as BoardId, config, getSimBoardPreset(boardId))` へ差し替える。これにより `npm run sim:balance -- --board grid6x6_hex` 等がそのまま動く。
2. **`transformInitialState`（`src/sim/policies.ts`, `src/sim/actions.ts`）**：
   - `PlaySimMatchOptions` に `readonly transformInitialState?: (state: EngineState) => EngineState` を追加し、`createInitialState` 直後に適用する。
   - `replayMatchCommands(boardId, config, commands, transformInitialState?)` にも同オプショナル引数を追加し、文明ボーナス等の初期状態加工局を完全にリプレイ検証できるようにする。
3. **`--variants <json-path>`（`src/sim/sweep.ts`, `src/sim/cli.ts`, `src/sim/report.ts`）**：
   - JSON ファイルでカスタム掃引条件配列（`{ id, label, description?, group?, fogEnabled?, configOverrides }[]`）を受け取り、`npm run sim:balance -- --variants <path>` で比較実行できるようにする。
   - もし `--variants` 指定 JSON が不正（ファイル不在、非配列、`id`/`label`/`configOverrides` 不備、`createRuleConfig` で弾かれる不正ルール値）なら分かりやすいエラーメッセージ＋終了コード `2` で即終了する。
   - `report.ts` の比較表セクションは、カスタム条件グループ（例 `"custom"` や任意グループ名）が渡された場合も漏れなく全行を比較表とリプレイへ出力し、**3 箇所の `infoRegime`・`fogEnabled` 明記ルール**を完全維持する。
   - 注意：`group`・`variantId`・`variants` を `BalanceSweepOptions` で整理し、既存 10 バリアントの `--group` 挙動と既存 45 件の `sim-m7a.test.ts` を壊さないこと。

### 4. `scripts/balance-research/` の取り込みと `infoRegime` 補正

- worktree の `scripts/balance-research/` 一式（10 本の `.ts` スクリプト、`lib/` 3 ファイル、`README.md`、`results/` 配下の全レポート・ログ）をリポジトリの `scripts/balance-research/` へコピーする。
- **参照修正（最小限）**：
  - `scripts/balance-research/lib/cell.ts`：`BOARD_PRESETS` ではなく `../../src/sim/experimental-boards.ts` の `getSimBoardPreset` を使うように変更する。
  - `scripts/balance-research/boards-symmetry.ts`：`../../src/sim/experimental-boards.ts` の `getSimBoardPreset` と `../../src/core/map-graph.ts` の `isMirrorSymmetric` を使うように変更する。
- **情報前提表記の補正**：
  - `scripts/balance-research/README.md` の「AI はすべて霧ありで〜」という記述を修正し、`noisy` スクリプトは **観測のみ（霧あり遵守・`observation_only_fog_on`）**、`civ-mcts.ts` は **全情報 MCTS（霧無視・ルール上 `fogEnabled=true` だが AI 探索時は霧を無視する `full_info_ignores_fog`）** であることを明記する。
  - `scripts/balance-research/civ-mcts.ts` のコンソールヘッダに `情報前提: 全情報 MCTS（霧無視・EngineState 直接探索） / fogEnabled=true` を明記する。
  - 他スクリプト（`round-end-capital.ts`, `midboard-sweep.ts` 等）にも結果見出しや注記に `観測のみ（霧あり遵守・fogEnabled=true）` が分かる一言があるか確認・必要に応じて添える（既存の測定済み数値ロジック・シード順は変えない）。
- `tsconfig.json` で `scripts/balance-research` は `include` 対象外（`scripts/**/*.mjs` のみ対象）だが、`npm run typecheck` に加え、`node scripts/balance-research/boards-symmetry.ts` 等が Node 24 でエラーなく動くこと。

---

## TDD 手順・スモーク検証・報告

1. **Red**：先に以下 2 本のテストファイルを作成し、未実装状態で Red を確認する：
   - `tests/unit/core-round-end-flags.test.ts`:
     - `DEFAULT_RULE_CONFIG` / `M4A_RULE_CONFIG` / `M4B_RULE_CONFIG` / `M5A_RULE_CONFIG` で `roundEndVictory === false`・`roundEndCapitalFall === false`。
     - `createRuleConfig({ roundEndVictory: "yes" as any })` 等が `RangeError`。
     - `roundEndVictory: true` で A が `Medieval` 解禁または経済達成しても A 手番末では終わらず、B 手番終了時にまとめて判定（単独達成は即勝利、同ラウンド同時達成は VP 高い側が勝利・同点 Draw）。
     - `roundEndCapitalFall: true` で A が B 首都を占領しても B に 1 手番残り、B が奪還すれば続行、奪還できなければ B 手番末で WinnerA (`CapitalFall`)。
   - `tests/unit/sim-m7b-research-import.test.ts`:
     - `BOARD_IDS` が 4 要素固定、`BOARD_PRESETS` に実験盤面が混ざらないこと。
     - `EXPERIMENTAL_BOARD_IDS` 3 盤面（`5×5`, `6×6`, `10×10`）の対称性（`isMirrorSymmetric === true`）と初期状態生成・合法手進行。
     - `grid6x6_hex` + `roundEndVictory: true` + `transformInitialState` での `playSimMatch` および `replayMatchCommands` 完全一致。
     - カスタム `variants`（`runBalanceSweep` および `--variants` JSON）で `formatBalanceSweepMarkdown` が生成でき、`infoRegime` と `fogEnabled` の 3 箇所明記が保たれること。
     - `src/sim/` 全体（`experimental-boards.ts` 含む）に `src/web` / `Math.random` / DOM / `enum` 等が混入していないこと。
2. **Green**：上記 1〜4 を実装し、`tests/unit/core-round-end-flags.test.ts`・`tests/unit/sim-m7b-research-import.test.ts`・全既存 `tests/unit` テストを通過させる。
3. **用語集**：`docs/glossary.md` に `## 研究基盤・実験盤面（M7b）` 節を追記する。
4. **スモーク実行検証**：
   - `node scripts/balance-research/boards-symmetry.ts`
   - `JOBS=2 node scripts/balance-research/round-end-capital.ts 4 victory`
   - 一時 JSON ファイルで `--variants` を渡した `npm run sim:balance -- --board grid6x6_hex --variants <tmp.json> --mcts-games 1 --noisy-games 2 --iterations 20`（実行後 `<tmp.json>` は必ず削除し作業ツリーを汚さない）
5. **検証・報告・コミット**：
   - `npm run typecheck && npm run build && npx vitest run tests/unit`（**全ユニットテスト**・1800 件超）が exit 0。
   - `git diff --name-only v0.7-m7a-approved..HEAD` に `formal/`・`src/core/types.ts`・`src/core/map-graph.ts`・`src/web/`・`index.html`・`tests/mbt/` が含まれないこと、`tests/regressions/itf/` が `.gitkeep` のみであること。
   - `docs/handoffs/tasks/M7b-T01-report.md` を作成し、すべて日本語（バッククォートなしコミットメッセージ）でコミットする。
