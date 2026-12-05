# M7b-A01 統合再監査指示書（Pass 1 + Pass 2）

- 対象ブランチ / コミット基準: `v0.7-m7a-approved..HEAD`（`M7b-fix1` コミット含む）
- 監査担当: Codex Sol（`gpt-6.2-sol`）
- 出力先: `docs/handoffs/audits/M7b-A01-audit-report.md`（この1ファイルのみ新規作成・更新し、他のソースやドキュメントは変更しないこと）

## 0. 厳守すべき隔離・非破壊ルール

1. **既存プロセス・ワークツリー非接触**:
   - ワークスペース上の Vite 開発サーバ（PID `73394` / port `5173`）を停止・再起動・干渉しないこと。
   - 隣接ワークツリー `../10-turn-4x-balance-research` に対して読み書きや git 操作を行わないこと。
   - ワークスペース側のファイル変更（追跡ファイル・未追跡ファイル・`node_modules/.vite`・`TMPDIR`）を起こさないこと。
2. **検証実行の完全隔離（初回コマンドから実施）**:
   - `stat -f '%i|%m|%z' node_modules/.vite`（または同等の inode/mtime/size 計測）および `TMPDIR` 配下の `SANY*` 件数を **実行前・実行後** で記録し、`node_modules/.vite` 不変・`SANY*` 増分 `+0` を確認すること。
   - `/tmp/m7b-audit-<rand>` を作成し、`git archive HEAD | tar -x -C /tmp/m7b-audit-<rand>` で追跡ファイルのみを展開して検証作業ディレクトリにすること。
   - 依存参照のためにワークスペースの `node_modules` を `/tmp/m7b-audit-<rand>/node_modules` へシンボリックリンクしてよいが、Vitest / Vite / Node がワークスペースの `node_modules/.vite` に書き込まないよう、`--configLoader runner` と隔離済みキャッシュディレクトリ設定（または一時 `vitest.config.ts` / `cacheDir` 指定）を使用し、ビルド・型チェック・テスト・一時成果物はすべて `/tmp/m7b-audit-<rand>` 内で完結させること。
   - 終了前に `/tmp/m7b-audit-<rand>` を必ず削除すること。

## 1. Pass 1（Sol 指摘 6 件）の修正検証

[M7b-A01-sol-report.md](M7b-A01-sol-report.md) の全 6 件および [M7b-fix1-report.md](../tasks/M7b-fix1-report.md) 記載の修正を、コード読解と実実行プローブの両面から検証すること。

1. **Major 1 (`scripts/balance-research/lib/cell.ts`)**:
   - `track: true` 経路で `createInitialState` へ `spec.preset`（第3引数）が渡されていること。
   - 隔離コピー内で `JOBS=2 node scripts/balance-research/midboard-sweep.ts 1` および `JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1` が exit 0 で完走すること（実験盤面 `grid5x5_hex`, `grid6x6_hex`, `grid7x7_hex` を含む）。
2. **Major 2 (`src/sim/report.ts`)**:
   - `--variants <json>` で `group: "baseline"` と `group: "sol"` の両方を定義した場合、`activeGroups` から `"baseline"` が除外されず、比較表が両方出力されること。
3. **Major 3 (`src/sim/sweep.ts`, `src/sim/cli.ts`, `src/sim/report.ts`)**:
   - `--variants <json>` 内で既存組み込み ID（例: `econ-treasury-48`）と同名のカスタムバリアントを定義した場合でも、再現コマンド生成時に組み込み ID 一致だけで `--variants` 出力を省略せず、`--variants <実パス> --variant econ-treasury-48` を出力してカスタム設定を再実行できること（実コマンドプローブで確認）。
4. **Minor 4 (`src/sim/report.ts`)**:
   - `fogEnabled: false` を含む掃引結果で、全条件 `fogEnabled=true` 前提の固定文言や矛盾する「該当しない」文言が出ず、`fogOffCount` に応じた注記になること。また `baseline` 行がない情報前提の比較表では「先頭行が基準」と誤記せず `baseline 行なし` を明示すること。
5. **Minor 5 (`src/core/ruleset.ts`, `tests/unit/core-round-end-flags.test.ts`)**:
   - `createRuleConfig` / `RuleConfig` の JSDoc に `roundEndVictory` / `roundEndCapitalFall` の `undefined` 時は省略扱い（デフォルトフォールバック）で、明示的非 boolean 値（数値・文字列・null・オブジェクト・配列・bigint 等）は `RangeError` を送出することが明文化され、テストで検証されていること。
6. **Minor 6 (`scripts/balance-research/boards-symmetry.ts`, `scripts/balance-research/README.md`)**:
   - `node scripts/balance-research/boards-symmetry.ts` の標準出力先頭が `情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）` であり、`README.md` と一致していること。

## 2. Pass 2（Luna 不変条件・境界・件数整合）の検証

1. **禁止領域の非改変**:
   - `git diff --name-only v0.7-m7a-approved..HEAD` において、`formal/`、`src/core/types.ts`、`src/core/map-graph.ts`、`src/web/`、`index.html`、`tests/mbt/` に一切差分がないこと。
   - `formal/*.qnt` 全 20 ファイルの SHA-256 が `v0.7-m7a-approved` と完全一致すること。
   - `tests/regressions/itf/` が `.gitkeep` のみであること。
2. **純粋性・境界隔離**:
   - `src/sim/` に `src/web/` 依存がなく、純粋モジュールに `process.exit` / `fs` / 直接 `console.*` が混入していないこと（CLI・ローダ境界を除く）。
   - `M4A_RULE_CONFIG` および全派生プリセットで `roundEndVictory: false`, `roundEndCapitalFall: false` がデフォルト維持されていること。
3. **隔離ビルド・型チェック・全ユニットテスト件数整合**:
   - 隔離 `/tmp` コピー内で `npm run typecheck` および `npm run build` が exit 0 であること。
   - 隔離 `/tmp` コピー内で `npx --no-install vitest run tests/unit --configLoader runner --reporter=dot` が **Test Files 65 passed (65) / Tests 1887 passed (1887) / 0 failed** で通ること。
   - **件数差分の根拠確認**: ワークスペース実測値 `1895` 件との差 `-8` 件は、`tests/unit/f1-turn-witness.test.ts` が `.gitignore` 対象の `artifacts/v3-witnesses/*.itf.json`（8 ファイル）を動的にスキャンする仕様によるものであり、`git archive HEAD` の隔離コピーでは `f1-turn-witness.test.ts` 内の動的ケースが 0 件となるため `1895 - 8 = 1887` 件に一致することをコード確認（`tests/unit/f1-turn-witness.test.ts` の該当箇所）で裏付けること。

## 1b. 再監査第1回指摘（Major 1 + Minor 1）の追加検証

1. **Major 1 (`src/sim/report.ts`)**:
   - `--variants` パスおよび `--variant` ID に空白や特殊文字が含まれる場合でも再現コマンドがシェル引数として安全に引用され、`zsh -c` でそのまま再実行（`variants with space.json` および空白入り ID）して exit 0・元設定一致となること。回帰テストが `tests/unit/sim-m7b-research-import.test.ts` に存在すること。
2. **Minor 1 (`src/core/ruleset.ts`, `tests/unit/core-round-end-flags.test.ts`)**:
   - `roundEndVictory` / `roundEndCapitalFall`（および `createRuleConfig` の検証エラー全般）に対し `Object.create(null)`、`{ toString: null, valueOf: null }`、`1n`、`Symbol("flag")` を渡しても `TypeError` にならず必ず `RangeError` を送出すること。`RuleConfig` の両プロパティの JSDoc から `createRuleConfig` の省略・例外契約が参照できること。

## 1c. 再監査第2回〜第4回指摘（CommonMark コードスパン・制御文字単一行引用・文書全体構文保護）の追加検証

1. **CommonMark コードスパン生成・ANSI-C 単一行引用・表示エスケープ (`src/sim/report.ts`)**:
   - パス ``variants `tick`.json`` や ID ``custom `tick` id`` のようにバッククォートを含む場合でも、最長バッククォート列より長いフェンスと必要時の前後スペース付与により CommonMark 表示で文字欠損せず、復号テキストを `zsh -c` で実行して exit 0・元設定一致となること。
   - バッククォートおよび LF 改行を含むパス（例: ``"variants `tick`\nline.json"``）・ID（例: ``"custom `tick`\nid"``）でも、再現コマンド行が単一行の ANSI-C `$'...'` 引用で出力され、CommonMark 表示テキストから `zsh -c` および `sh -c` で exit 0・元設定一致で再実行できること。
   - ``"custom `tick`\n<!--\nid"``・``"label\n<!--\n|pipe"``・``"grp\n<!--"`` のような制御文字・HTML コメント開始列を含む ID／label／group でも、文書全体の CommonMark 描画で再現コマンドのインライン `<code>` が欠落せず、表示テキストから `zsh -c` / `sh -c` で再実行できること。各回帰テストが `tests/unit/sim-m7b-research-import.test.ts` に存在すること。

## 3. 出力形式

`docs/handoffs/audits/M7b-A01-audit-report.md` を日本語で作成し、冒頭に以下を明記すること。

- 判定: `APPROVE` または `REQUEST_CHANGES`
- 指摘件数: `Blocker: X / Major: Y / Minor: Z / Question: W`
- 検証環境・`node_modules/.vite` 前後 stat・`SANY*` 増分・隔離テスト結果・Pass 1（6件）および Pass 2（不変条件・1887/1895 件整合）の証跡一覧
