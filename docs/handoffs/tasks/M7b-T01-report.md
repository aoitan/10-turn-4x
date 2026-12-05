# M7b-T01 報告: バランス研究ワークツリーの取り込みと実験基盤整理

- 指示書: [`M7b-T01-research-import.md`](M7b-T01-research-import.md)
- 判断: `docs/decisions/decision-log.md` §16（`M7b-01`〜`M7b-04`）、計画: `docs/balance-research-plan.md`
- 結果: 取り込み完了。`npm run typecheck`・`npm run build`・`npx vitest run tests/unit`（65 ファイル・**1883 件**）がすべて成功。

## 1. TDD の経過

| 段階 | 内容 | 結果 |
|---|---|---|
| Red | `tests/unit/core-round-end-flags.test.ts`（20 件）と `tests/unit/sim-m7b-research-import.test.ts`（33 件）を、実装前に作成して実行 | 2 ファイルとも失敗。前者は 15 件失敗・5 件成功（既定動作の確認は元から成功）、後者は `src/sim/experimental-boards.ts` が無く読み込み自体が失敗 |
| Green | コアのフラグ → 実験盤面 → `src/sim/` 拡張 → スクリプト取り込みの順に実装 | 2 ファイルとも成功（20 件・33 件）。全ユニット 1883 件が成功 |

Green の途中で直したテストの誤り 1 件: 「同時達成は VP の高い側が勝つ」の A 側の科学を 100 にしていたため、中世解禁後も科学 90 が残って VP が B の資金 100 に迫り、B の勝ちにならなかった。A の科学を中世コスト 10 ちょうどにして、「科学を消費する A は VP で劣る」という想定の状況にした（実装側は変えていない）。

## 2. 変更点

### 2.1 コア（実験フラグ）

- `src/core/ruleset.ts`: `roundEndVictory`・`roundEndCapitalFall` を `RuleConfig` の `ruinsCandidateCount` の後（末尾側）に追加。`M4A_RULE_CONFIG` で `false`（`M4B`・`M5A`・`DEFAULT` は継承、`M3_RULE_CONFIG` も `M4A` 由来で `false`）。`BOOLEAN_KEYS` に登録し、非 boolean は `RangeError`。
- `src/core/resolver.ts`: `resolveUnlockTech` の中世即時決着を `!config.roundEndVictory` のときだけにし、`evaluateRoundEndVictory` を追加。`finalizeEndPlayerTurn` の ③（`roundEndCapitalFall` かつ A 手番なら首都陥落判定をスキップ）と ⑥（`roundEndVictory` なら B 手番終了時だけ科学・経済をまとめて判定、同時達成は VP、同点は Draw）を worktree どおり実装。
- worktree 側の差分を `diff -u` / `patch` で適用した。手で書き直していない。

### 2.2 実験盤面（`src/sim/experimental-boards.ts`・新規）

- `EXPERIMENTAL_BOARD_IDS`・`ExperimentalBoardId`・`SimBoardId`・`SIM_BOARD_IDS`（`Object.freeze`）・`EXPERIMENTAL_BOARD_PRESETS`・`getSimBoardPreset`（と補助の `isExperimentalBoardId`）を export。
- 5×5・6×6・10×10 の地形・特徴・初期配置は worktree の `map-graph.ts` から転記。`ownersFrom`・`reflection`・`verticalMirror`・`preset` はこのファイル内のローカル関数。`buildHexGrid`・`getBoardPreset` と `BoardPreset` 型は `../core/map-graph.ts` から import。
- `BoardPreset.boardId` の型は本番 `BoardId` のため、実験盤面の ID は `as unknown as BoardId` で持たせた（`types.ts` を変えない制約による。実行時の値は実験盤面 ID）。
- `BOARD_IDS`（4 盤面）・`BOARD_PRESETS` は無変更。`enum`・parameter property は使っていない。

### 2.3 `src/sim/` 拡張

| ファイル | 変更 |
|---|---|
| `types.ts` | `SimMatchResult`・`ExtractedReplay` の `boardId` を `SimBoardId` に。`RuleSweepVariant.group` を `string` に広げ、`CUSTOM_GROUP_ID = "custom"` を追加 |
| `actions.ts` | `replayMatchCommands(boardId, config, commands, transformInitialState?)`。`createInitialState(boardId as BoardId, config, getSimBoardPreset(boardId))` |
| `policies.ts` | `PlaySimMatchOptions.transformInitialState?`。同様に `getSimBoardPreset` で初期状態を作り、直後に加工を適用 |
| `sweep.ts` | `BalanceSweepOptions.variants?`・`BalanceSweepSuite.group` に `"custom"`。純粋関数 `parseSweepVariants` を追加（下記）。既存 10 条件の `--group`・`--variant` の選択ロジック（`selectVariants`）は無変更 |
| `report.ts` | 比較表のグループを「既定グループ → カスタムグループ（出現順）」にし、任意のグループ名でも全行を表に出す。カスタム条件の再現コマンドは `--variants <variants.json>` 付きにする。3 箇所の `infoRegime`・`fogEnabled` 明記はそのまま |
| `cli.ts` | `--variants <json-path>`、`--board` を `SIM_BOARD_IDS` で検証。`--variant` は全引数を読んだ後に検証（`--variants` の中の ID も指定可） |

`parseSweepVariants`（`sweep.ts`、Node IO なし）の検査項目:

- 配列であること、1 件以上あること。
- 各要素がオブジェクトであること。
- `id`: 空でない文字列、重複なし、`baseline` は予約。
- `label`: 空でない文字列。
- `configOverrides`: オブジェクトで、`DEFAULT_RULE_CONFIG` にある既知キーだけで、`createRuleConfig` を通ること。
- 省略可の `description`・`group`・`fogEnabled` は型検査し、省略時は `""`・`"custom"`・`true`。

CLI は、ファイル不在・JSON 構文エラー・内容不正のいずれも、理由を stderr に出して終了コード 2。

### 2.4 `scripts/balance-research/`

- worktree の 31 ファイル（`.ts` 10 本・`lib/` 3 本・`README.md`・`results/` 17 本）をコピーした。
- 参照修正は最小限: `lib/cell.ts` と `boards-symmetry.ts` を `getSimBoardPreset`（`isMirrorSymmetric` は `src/core/map-graph.ts`）に変更。
- 情報前提の補正: `noisy` 群の 8 本は、結果の先頭に `観測のみ（霧あり遵守・fogEnabled=true / observation_only_fog_on）` の 1 行を出力。`civ-mcts.ts` は `全情報 MCTS（霧無視・EngineState 直接探索） / fogEnabled=true（full_info_ignores_fog …）` を出力。測定ロジック・シード順は変えていない。
- `README.md`: 「AI はすべて霧ありで」の記述を、情報前提の表（`observation_only_fog_on` と `full_info_ignores_fog`）に置き換え。あわせて、試作ブランチ前提・「worktree の根から実行」・「単体テスト 7 件が落ちる」という取り込み後は成り立たない記述を、M7b の構成に合わせて書き換えた。
- `results/` 配下は変更していない（取り込み前の実測値のまま）。

### 2.5 用語集・テスト

- `docs/glossary.md` に `## 研究基盤・実験盤面（M7b）` を追記。
- 新規テスト 2 本（計 53 件）。`sim-m7b-research-import.test.ts` には、CLI を子プロセスで起動して `--variants` の正常系・異常系（終了コード 0 / 2）を確かめるテストも含む（一時 JSON はテスト内で作成・削除）。

## 3. スモーク実行

| コマンド | 結果 |
|---|---|
| `node scripts/balance-research/boards-symmetry.ts` | exit 0。5 盤面（4×5・5×5・6×6・7×7・10×10）すべて `symmetric= true`、首都間距離 5/6/8/10/14 |
| `JOBS=2 node scripts/balance-research/round-end-capital.ts 4 victory` | exit 0。32 条件 × 4 局が完走し、情報前提の 1 行が出力される |
| `npm run sim:balance -- --board grid6x6_hex --variants <tmp.json> --mcts-games 1 --noisy-games 2 --iterations 20` | exit 0。比較表・差分表・注目リプレイの全てにカスタム条件が出力され、情報前提と `fogEnabled=true` が併記される。`<tmp.json>` は `mktemp -d` 配下に置き、実行後にディレクトリごと削除（リポジトリ内には作っていない） |

## 4. 検証

| 項目 | 結果 |
|---|---|
| `npm run typecheck` | 成功 |
| `npm run build` | 成功（`dist/` は git 管理外） |
| `npx vitest run tests/unit` | 65 ファイル・1883 件すべて成功（既存の `core-*`・`web-*`・`sim-m7a` 45 件を含む。落ちたものなし） |
| 変更禁止領域 | `git diff --name-only v0.7-m7a-approved`（作業ツリー込み）に `formal/`・`src/core/types.ts`・`src/core/map-graph.ts`・`src/web/`・`index.html`・`tests/mbt/` は含まれない。未追跡ファイルにも該当なし |
| `tests/regressions/itf/` | `.gitkeep` のみ |
| 既存プリセットの既定値 | `DEFAULT`・`M5A`・`M4B`・`M4A`・`M3` の 5 つすべてで両フラグが `false`（`core-round-end-flags.test.ts`） |

コミット後の `git diff --name-only v0.7-m7a-approved..HEAD` でも同じ確認をする（コミット直後に実行し、結果は最終報告に記す）。

## 5. 注意点・未実施

- **`results/` の再実行はしていない。** コピーした結果ファイルは取り込み前の実測値で、新しいコードで同じ数値になるかは未確認。スモークは完走確認までで、数値の突き合わせは行っていない。
- **worktree への操作**: ファイルの変更・削除は一切していない（`diff` と `cp` の読み取りのみ）。ただし作業の初めに、差分の確認のため `git -C ../10-turn-4x-balance-research` で `log`・`status`・`diff` を実行した。いずれも読み取り専用のコマンドだが、指示書の「git 操作を一切行わない」を厳密に読むと、この数回は該当する。それ以降は `git` を使わず `diff` / `cp` / `patch`（取り込み先のみ）だけにした。
- Vite サーバ（PID `73394` / port `5173`）には触れていない。
- 取り込みの判断で、指示書に細目が無かった点: `parseSweepVariants` で `baseline` を予約 ID にした（基準は掃引側が先頭に足すため）。未知のルール値キーは `createRuleConfig` が黙って受け入れるため、`parseSweepVariants` 側で別に拒否している。
- `docs/balance-research-plan.md` §5（結果の記録）は「Q1 着手前」のまま。ルール数値の変更・研究の実行は本タスクの範囲外。
