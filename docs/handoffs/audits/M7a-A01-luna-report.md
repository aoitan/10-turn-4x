# M7a-A01 Pass 2 独立監査報告（Luna）

## Verdict: APPROVE

| Blocker | Major | Minor | Question |
|---:|---:|---:|---:|
| 0 | 0 | 0 | 0 |

指定された Pass 2 範囲を独立に確認した。Pass 1 の報告書は参照していない。

## 確認結果

### 禁止領域・不変条件

- `git diff --name-only v0.6-m6b-approved..HEAD` のうち、`formal/`、`src/core/`、`src/web/`、`index.html`、`tests/mbt/` に該当する差分は **0 件**。
- 比較基準タグにある `.qnt` は20本。全20本について SHA-256 が `v0.6-m6b-approved` と一致した。
- `src/web/` は基準タグと同じ6ファイル（`board.ts`、`controller.ts`、`focus.ts`、`keyboard.ts`、`main.ts`、`messages.ts`）。`tests/regressions/itf/` は `.gitkeep` のみ。

### 境界・純粋性・M7a-06

- `src/sim/` の `src/web/` import、`Math.random`、`Date.now`、`new Date` はいずれも **0 件**。
- DOM API 依存は **0 件**。`mcts.ts` にある `Node` は探索木の内部型名で、DOM の Node API ではない。
- `node:fs`、`node:path`、`process` 等の Node IO 依存は `src/sim/cli.ts` のみ。指定された純粋 TS 6ファイル（`types.ts`、`actions.ts`、`mcts.ts`、`policies.ts`、`sweep.ts`、`report.ts`）に `enum` と parameter property はない。
- Web UI に MCTS を搭載した差分、`DEFAULT_RULE_CONFIG` の変更、強化学習、IS-MCTS の混入は確認されなかった。`src/core/ruleset.ts`・`src/web/` に差分はない。
- decision-log §15、シミュレータ計画、glossary M7a 節は、情報前提3種、`fogEnabled` の明記、全情報 MCTS と観測のみ探索の境界、変更禁止領域、および M7a-06 の対象外機能について整合している。

### 隔離検証

- 初回の typecheck/test/build より前に `git archive HEAD` から OS `TMPDIR` 内へコピーを作成し、検証はそのコピー内でのみ実行した。コピー内の `vite.config.ts` と `vitest.config.ts` にコピー専用 `cacheDir` を設定し、build と Vitest は `--configLoader runner` を指定した。
- 隔離コピー内の結果：
  - `npm run typecheck` — exit 0
  - `npx --no-install vitest run tests/unit --configLoader runner` — exit 0、63 files / 1,820 tests passed（`core-purity.test.ts`、`web-boundary.test.ts` を含む）
  - `npm run build -- --configLoader runner` — exit 0
- 元リポジトリ `node_modules/.vite` の stat は検証前後で一致：inode `101535181`、mtime `1796454050`、size `128` bytes。元リポジトリの Vite キャッシュ変更は **0**。
- PID `73394` / port `5173` には接続・操作していない。
- 作成した隔離一時ディレクトリは削除済み。OS `TMPDIR` の `SANY*` 件数は開始時 `1134`、終了時 `1134`、差分 **+0**。

## 指摘

なし。
