# M7b-fix1: M7b-A01 監査指摘修正（追跡スクリプト修正・カスタム条件比較表/再現・文言・テスト基準整理）

## 目的

[`M7b-A01-sol-report.md`](../audits/M7b-A01-sol-report.md)（Major 3・Minor 3）および [`M7b-A01-luna-report.md`](../audits/M7b-A01-luna-report.md)（隔離コピー内 `1,875` vs 作業ツリー `1,883` の差異整理）を一括解消する。

## 厳守制約

- `formal/` 全 20 本の `.qnt`・`src/core/types.ts`・`src/core/map-graph.ts`・`src/web/` 6 ファイル・`index.html`・`tests/mbt/` は **一切変更しない**。
- `tests/regressions/itf/` は `.gitkeep` のみ維持する。
- `../10-turn-4x-balance-research` worktree・既存 Vite（PID `73394` / port `5173`）には触れない。
- 日本語コミット（コミットメッセージにバッククォートは使わない）。

---

## 修正内容（TDD Red → Green）

### 1. Major 1: 実験盤面 + `track: true` で研究スクリプトが落ちる不具合（`scripts/balance-research/lib/cell.ts`）

- `scripts/balance-research/lib/cell.ts:80` の `createInitialState(spec.board, ...)` に第 3 引数 **`preset`**（59 行で `getSimBoardPreset(spec.board)` 済みの値）を渡す：
  ```ts
  let s = createInitialState(spec.board as BoardId, createVariantConfig(spec.overrides, true, seed), preset)
  ```
- テスト / スモーク：`JOBS=2 node scripts/balance-research/midboard-sweep.ts 1` および `JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1` がともに exit 0 で完走することを確認する。

### 2. Major 2: `group: "baseline"` のカスタム条件が比較表から欠落する不具合（`src/sim/report.ts`）

- `src/sim/report.ts` の `activeGroups(suite)`（55–61 行）で `g !== "baseline"` を外し、`present`（`v.id !== "baseline"` な条件のグループ集合）に `"baseline"` が含まれる場合は比較表グループに含める：
  ```ts
  function activeGroups(suite: BalanceSweepSuite): string[] {
    const present = new Set(suite.variants.filter((v) => v.id !== "baseline").map((v) => v.group))
    const known = SWEEP_GROUP_IDS.filter((g) => present.has(g))
    const custom = [...present].filter((g) => !(SWEEP_GROUP_IDS as readonly string[]).includes(g))
    const groups = [...known, ...custom]
    return groups.length > 0 ? groups : ["baseline"]
  }
  ```
  - 既定の掃引（`--group all` 等）では `"baseline"` の `v.id !== "baseline"` 条件はないため従来と同一。
  - `--variants` で `{ id: "econ-treasury-48", group: "baseline", ... }` と `{ id: "sol-other", group: "sol", ... }` を同時指定した場合は、`["baseline", "sol"]` の両方が比較表に出る。

### 3. Major 3: 組み込みと同じ ID のカスタム条件の再現コマンドが誤る不具合（`src/sim/sweep.ts`, `src/sim/report.ts`, `src/sim/cli.ts`）

- `BalanceSweepOptions`・`BalanceSweepSuite` に `readonly variantsPath?: string` を追加し、`runBalanceSweep` は `variantsPath: options.variantsPath`（および `options.variants !== undefined` 時に `group: CUSTOM_GROUP_ID`）をそのまま保持する。
- `cli.ts` は `--variants` 指定時の `variantsPath` を `options` に渡す。
- `src/sim/report.ts` の `replayBlock(replay, suite)` では、出所判定を ID 一致のみに頼らず、`suite.group === CUSTOM_GROUP_ID || suite.variantsPath !== undefined || !BALANCE_SWEEP_VARIANTS.some((v) => v.id === replay.variantId)` をカスタム由来とみなす（ただし組み込み先頭行 `replay.variantId === "baseline"` は `--variants` 側に含まれない予約 ID なので除外する）：
  ```ts
  const isCustomVariant =
    replay.variantId !== "baseline" &&
    (suite.group === CUSTOM_GROUP_ID || suite.variantsPath !== undefined || !BALANCE_SWEEP_VARIANTS.some((v) => v.id === replay.variantId))
  const variantsArg = isCustomVariant ? [`--variants ${suite.variantsPath ?? "<variants.json>"}`] : []
  ```
  Wait: テストでは programmatic に `runBalanceSweep({ variants: [...] })`（`variantsPath` なし）を呼ぶこともあるので、`suite.variantsPath ?? "<variants.json>"` ならプログラム呼び出しは `<variants.json>`、CLI `--variants path` 実行時は実際の指定パスがそのまま再現コマンドに入る！

### 4. Minor 4: 霧なし条件を含む掃引の説明と基準行表記の矛盾（`src/sim/report.ts`）

- `introSection(suite)`（91–94 行）で `observation_only_fog_off` の注記を固定文言にせず、`const fogOffCount = suite.variants.filter((v) => !v.fogEnabled).length` を用いて次のように動的生成する：
  - `fogOffCount === 0` → `（今回の掃引条件はすべて fogEnabled=true なので該当しない）`
  - `fogOffCount > 0` → `（今回は fogEnabled=false の ${fogOffCount} 条件に適用）`
- `tableSection(suite, regime, group)`（112–123 行）で「先頭行が基準。」を固定出力せず、`rows.some((r) => r.variant.id === "baseline")` を判定し、存在する場合のみ「先頭行が基準。」、存在しない場合（例：霧なし条件のみを含む `observation_only_fog_off` 表）は「（この情報前提には baseline 行なし）。」と出力する。

### 5. Minor 5: `createRuleConfig` の `undefined` 省略仕様の明文化（`src/core/ruleset.ts`, `tests/unit/core-round-end-flags.test.ts`）

- `src/core/ruleset.ts` の `createRuleConfig` JSDoc（341 行）に「`Partial<RuleConfig>` において値が `undefined` のキーは省略扱いとして既定値を継承し、それ以外の非 boolean・範囲外の値は `RangeError` で拒否する（`roundEndVictory` / `roundEndCapitalFall` も含む既存の全フラグ共通仕様）」を明記する。
- `tests/unit/core-round-end-flags.test.ts` で `{ roundEndVictory: undefined }` が既定 `false` を継承することと、`null` / `0` / `1` / `"yes"` / `{}` / `[]` 等の非 boolean が `RangeError` になることを明示テストする。

### 6. Minor 6: `boards-symmetry.ts` の情報前提明記と `README.md` 整合（`scripts/balance-research/boards-symmetry.ts`, `scripts/balance-research/README.md`）

- `scripts/balance-research/boards-symmetry.ts` の先頭出力として
  `console.log("情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）")`
  を出力する。
- `scripts/balance-research/README.md` のスクリプト表・冒頭にも `boards-symmetry.ts` は構造検査専用のため `情報前提: 該当なし` を先頭に出力する旨を明記する。

---

## TDD と検証

1. **Red**：先に `tests/unit/sim-m7b-research-import.test.ts` および `tests/unit/core-round-end-flags.test.ts` に以下を追加し、実装修正前に失敗（Red）を確認する：
   - カスタム `group: "baseline"` + 別グループ `"sol"` が両方比較表に出ること。
   - 組み込みと同じ `id: "econ-treasury-48"` を `--variants` で渡した際、再現コマンドに必ず `--variants` が付き、組み込みへ化けないこと。
   - `fogEnabled: false` のカスタム条件を含む（または混在させた）レポートで、「該当しない」「先頭行が基準」の矛盾文言が出ないこと。
   - `track: true` 相当で実験盤面 `grid5x5_hex` / `grid6x6_hex` の `runCell`（`midboard-sweep` で使う呼び出し）がエラーなく完了し、`track` 指標（`kills`, `nearFoeCapital`）を返すこと（`lib/cell.ts` から `runCell` をテストしてもよいし、`scripts/balance-research` から import してもよい）。
2. **Green**：上記 1〜6 を修正し、`vitest` で全通過（Green）を確認する。
3. **スモーク実行**：
   - `node scripts/balance-research/boards-symmetry.ts`（先頭に `情報前提: 該当なし` が出ること）
   - `JOBS=2 node scripts/balance-research/midboard-sweep.ts 1`（exit 0）
   - `JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1`（exit 0）
   - `--variants` に `id: "econ-treasury-48", group: "baseline", fogEnabled: false` を含む一時 JSON（完了後必ず削除）で `npm run sim:balance` が exit 0、比較表に `baseline` グループが出て、再現コマンドに `--variants` が付き、矛盾文言が出ないこと。
4. **全体検証**：
   - `npm run typecheck && npm run build && npx vitest run tests/unit` がすべて exit 0（`artifacts/v3-witnesses/` 有無による `f1-turn-witness.test.ts` 8 件の差を含め、全 65 ファイル通過件数を記録）。
   - `git diff --name-only v0.7-m7a-approved..HEAD` に禁止領域が含まれないこと、`tests/regressions/itf/` が `.gitkeep` のみであること。
   - `docs/handoffs/tasks/M7b-fix1-report.md` を作成し、日本語（バッククォートなしコミットメッセージ）でコミットする。
