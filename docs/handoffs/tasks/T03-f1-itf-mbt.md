# 実装タスク指示書 T03：F1 の ITF リプレイ照合（モデルベーステスト）

- **マイルストーン**: M2
- **担当モデル**: Claude Code (Opus 5.5)
- **作業ディレクトリ**: /Users/aoitan/workspace/100apps/10-turn-4x
- **参照すべきファイル**:
  - `docs/initial-implementation-plan.md`（§3.1, §6.1, §6.2, §6.4）
  - `formal/core_types.qnt` / `formal/f1_slot_movement.qnt` / `formal/witnesses/f1_witnesses.qnt`
  - `src/core/{types,ruleset,map-graph,events,victory,validation,resolver,engine}.ts`
  - `tests/mbt/itf-parser.ts` / `tests/mbt/itf-smoke.test.ts`
  - `docs/handoffs/tasks/T01-report.md`（§9 T03向け申し送り）
  - `docs/handoffs/tasks/T02-report.md`（§4 T03向け申し送り）

## 1. 厳守ルール

- **TDD（失敗テスト先行）**: `state-projection.ts`、`replay-runner.ts`、`f1-conformance.test.ts` ごとに失敗テスト（Red）を先にコミットしてから実装（Green）へ進む。
- **Git コミット規約**: 日本語コミットメッセージ、**バッククォート禁止**、追加したテストケースをコミットメッセージに列挙すること。
- **隠蔽・丸めの厳禁**: `projectEngineStateToModel` で差異を丸めたり無視したりしないこと。エンジン内部専用の `context` と `nextSeq` 以外の全ゲーム状態（`turn`, `phase`, `slot`, `status`, `winner`, `units`, `tiles`, `plots`, `actedThisTurn`）および枠解決時のイベント要約（`SlotStepSummary` vs `lastStepEvents`）を厳密比較すること。
- **既存テスト保全**: `tests/mbt/itf-smoke.test.ts` および T00〜T02 の全テストを壊さないこと。

## 2. 作業内容

1. **50本以上の F1 ITF トレース生成と `pretest` / `mbt:fresh` 整備（`package.json`）**:
   - `./scripts/quint run formal/f1_slot_movement.qnt --mbt --seed=20261125 --max-samples=1000 --max-steps=12 --n-traces=50 --out-itf=artifacts/f1-traces/trace_{seq}.itf.json`（および可能なら `f1_board_2x4` のトレース群も別ディレクトリ `artifacts/f1-2x4-traces/` へ生成。合計所要時間が 1〜2 秒以内なら `pretest` に組み込み、クリーン状態での `npm test` でも常に 50本以上を再生検証できるようする）。
   - `npm run mbt:fresh` スクリプトを追加し、新規トレース生成＋`vitest run tests/mbt/f1-conformance.test.ts` を一括実行できるようにする。
   - **Witness 反例 ITF の扱い**: `artifacts/witnesses/*.itf.json`（全12本）を再生検証する。さらに `.gitignore` 対象の `artifacts/` が無いクリーン環境で `npm test` を走らせても Witness 12本の再生テストが空振りしないよう、T01で検証済みの12本を `tests/mbt/fixtures/witnesses/` に固定フィクスチャとして配置し、`artifacts/witnesses/` が存在する場合は両方の全件が一致することを検証する（かつ `artifacts/witnesses/*.itf.json` とフィクスチャの SHA-256 または内容一致を確認）。

2. **`tests/mbt/itf-parser.ts` の必要最小限の拡張（必要時のみ）**:
   - `f1_slot_movement` の `vars`（`f1_slot_movement::f1_machine::turn` や `f1_witnesses_2x4::f1_machine::turn` 等、`::` 区切りの末尾変数名での解決）を安全に扱うヘルパーを用意する（T01 §9 #7 準拠）。

3. **`tests/mbt/state-projection.ts`**:
   - TS エンジンの `EngineState`（および直前ステップの `GameEvent[]` のうちの `SlotResolvedEvent` 要約）を、F1 ITF の正規化表現 `CanonicalModelState` および `CanonicalSlotSummary` に射影する関数を実装する：
     - `turn`, `phase`, `slot`, `status`, `winner`
     - `units`: 全4部隊 `A0, A1, B0, B1` の `{ owner, pos, hp }`（消滅時は `pos: -1, hp: 0`）
     - `tiles`: 全タイルの `{ owner, traffic, hasRoad }`
     - `plots`: `{ A: SlotCommand[], B: SlotCommand[] }`（解決済み枠が `NoCommand` に戻る挙動含む）
     - `actedThisTurn`: 正規化ソート済み配列（F1 の集合と比較）
     - 枠解決ステップでは `SlotStepSummary`（`slot`, `lastCommands`, `skippedCommands`, `sameDestConflicts`, `headOnConflicts`, `mutualKills`, `meleeCount`, `dependentMovesSucceeded`, `dependentMovesFailedToMelee`, `d11BlockedCount`, `d13SecondCombatOccurred`, `settledMoves`）もすべて比較する。
   - **T02b 申し送り事項への明示対応**:
     - Apalache Witness（`W-03`, `W-11`, `W-D13`）の `skippedCommands` に混入する実在しないダミー部隊 `{ unit: "None", reason: ... }` は、Apalache が `NoCommand` を処理する際の既知のアーティファクトである。`UNIT_IDS` に含まれない `"None"` だけをフィルタし（かつどのトレースで何件除外したかメタ情報に記録し）、実在部隊 `A0, A1, B0, B1` に関する `skippedCommands` の不一致は**絶対に無視しない**こと。

4. **`tests/mbt/replay-runner.ts`**:
   - 2 種類の ITF トレースを再生できる `replayItfTrace(trace, options)` を実装する：
     1. **`--mbt` トレース**（`mbt::actionTaken` / `mbt::nondetPicks` 付き）:
        - `init` -> `createInitialState`
        - `PlotTurn` -> `mbt::nondetPicks` の `a1, a2, b1, b2` から `submitTurnPlots`（または `submitPlotsUnchecked`）
        - `ResolveSlot` -> `resolveNextSlot`
        - `EndTurn` -> `endTurn`
        - `stayFinished` -> `submitTurnPlots`（`GameFinished` 拒否）＋ `resolveNextSlot`/`endTurn`（`GameFinishedError` 例外）＋ 状態不変を検証
     2. **Apalache Witness 反例 ITF**（`mbt` 情報なし）:
        - 初期状態 `state[0]` を構築し、`state[i-1] -> state[i]` の `phase` / `slot` / `turn` / `lastStepEvents.lastCommands` からどの遷移（`PlotTurn` / `ResolveSlot` / `EndTurn` / `stayFinished`）かを特定して再生する。`PlotTurn` のときは `state[i]` の `plots`（あるいは後続枠の `lastCommands`）から予約を再構成して `submitPlotsUnchecked` で投入する（Witness には意図的テストで不整合チェックも行うため、`plots` がそのまま読めるので `plots` を投入すればよい）。
        - `f1_witnesses`（`linear7`）と `f1_witnesses_2x4`（`grid2x4_square4`）の両盤面に対応すること（ITF 変数接頭辞 `f1_witnesses_2x4::` 等から自動判別またはオプション指定）。
   - **不一致時の自動保存（`tests/regressions/itf/`）**:
     - 不一致が発生した場合、失敗した元 ITF データ・失敗ステップ番号・期待状態/実状態・差分 JSON を `tests/regressions/itf/`（またはテスト時に指定された保存先ディレクトリ。デフォルトは `tests/regressions/itf/`）へ書き出すヘルパー `saveRegressionArtifact` を実装する。

5. **`tests/mbt/f1-conformance.test.ts`**:
   - F1 `linear7` の `--mbt` ITF 50本（＋ `f1_board_2x4` の `--mbt` ITF 20本以上）の全ステップ完全一致テスト（状態9項目＋枠要約が全ステップ一致、かつ50本の中で同着競合・すれ違い・近接・道路化・首都陥落・時間切れ等が発生していることのアサーションを含む）。
   - Witness 12本（`W-01a`, `W-01b`, `W-01c`, `W-02`, `W-03`, `W-08`, `W-08s`, `W-08h`, `W-09`, `W-11`, `W-D11`, `W-D13`）の全ステップ完全一致再生テスト。
   - **意図的ミューテーション検出テスト（テスト偽陰性防止）**:
     - エンジンまたは状態遷移を故意に壊したテスト用ミューテーション（例：通過マスを領有させる、同着ダメージを非対称にする、D-11 で勝者を無理やり進入させる、失敗移動で通行回数を加算する等）に対して `replayItfTrace` が確実に不一致を検出し、`saveRegressionArtifact` で差分JSON・ITFファイルが書き出されることをテストする（テスト内で一時ディレクトリまたは生成後にクリーンアップしてリポジトリを汚さないこと。`tests/regressions/itf/.gitkeep` だけ置いて実ごみは残さない）。

6. **完了報告**:
   - `docs/handoffs/tasks/T03-report.md` に、変更・追加ファイル、生成・再生した ITF トレース本数とステップ数、観測された重要事象の網羅統計、ミューテーション検出結果、および T04 への申し送りをまとめる。

## 3. 受け入れ条件

1. `npm run typecheck` が終了コード 0
2. `npm test` がクリーン状態（`rm -rf artifacts/f1-traces` 後）からでも全PASS（既存 370 テスト＋T03 新規テストすべて）
3. `npm run mbt:fresh` が終了コード 0 で F1 トレース50本以上を生成・全ステップ完全一致確認
4. Witness 12本すべての全ステップ再生が一致すること
5. 意図的ミューテーションで不一致検出および回帰 ITF/差分保存がテストで証明されていること
6. `docs/handoffs/tasks/T03-report.md` が作成され、作業ツリーがクリーンであること
