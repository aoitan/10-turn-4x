# V3-T02 完了報告：v0.3 ヘクス逐次ターン制 TS 純粋エンジン（T02a〜T02c）

- 実施日: 2026-11-27
- ブランチ: `main`（push はしていない）
- 担当: T02a = Claude Code Sonnet 5.5（`7a835d2`）、T02b = Claude Code Opus 5.5（`d1fed16`）、T02c = Claude Code Sonnet 5.5（本コミット）
- 結果: **完了**。次の3つがすべて終了コード0。
  - `npx vitest run tests/unit/core-*.test.ts tests/unit/f1-turn-witness.test.ts tests/unit/quint-output.test.ts` → 10ファイル・**204テスト PASS**（`todo` 0件）
  - 一時 tsconfig（`src/core` と上記テスト・使用ヘルパーだけを対象、`strict`）での `tsc --noEmit` → エラー0（確認後に一時ファイルは削除）
  - `npm run quint:check` → 違反なし
- 触っていないもの: `formal/**`、`scripts/**`、`src/web/**`、`tests/mbt/**`、`tests/unit/p08-boundary.test.ts`、`src/core/**`（T02c では変更なし）。
  全体の `vitest` は MBT が regression ITF を書き出すため流していない。

## 1. T02a〜T02c の成果

| 段階 | 内容 |
| --- | --- |
| T02a | 型・`RuleConfig`・ヘクス盤面3種（`grid2x4_hex` / `grid3x3_hex` / `grid4x5_hex`）・イベント・勝敗判定。正方形ビルダーは削除 |
| T02b | 検証（`validateStepMove` / `validateMeleeAttack` / `validateEndPlayerTurn`、`getAvailable*`）、解決（`resolver.ts`）、ファサード（`engine.ts`）。拒否は例外でなく `{ ok: false, reason }` で返す |
| T02c | 規則シナリオ・`RuleConfig` 伝播・fast-check property の追加（下記） |

T02b 時点で v0.2 の同時プロット用コアテスト（`core-engine` / `core-permutation` / `core-replay` / `core-resolver-*` / `core-validation` ほか）は削除済み。

## 2. T02c で追加したテスト

### `tests/unit/core-t02c-ruleset-propagation.test.ts`（23）
- `initialHp`：全部隊に反映／HP=攻撃力で1撃撃破／HP6で3回当てないと倒れない
- `attackPower`：1（1ダメージ同士）／4（先制撃破・反撃なし）／反撃で攻撃側が倒れる
- `slotsPerTurn`：初期・手番開始に反映／1（2部隊目は `NoActionSlot`、行動済みは続行可）／3
- `moveLimit`：初期・手番開始に反映／1（2歩目も攻撃も `NoMovementPoints`）／3（4×5 盤で3歩、4歩目なし）／既定2との対比
- `maxTurns`：1・3・12 での時間切れ時点
- `roadThreshold`：1／既定2（`RoadBuilt` は道路化の瞬間だけ）／3
- `seaPassable`：既定で拒否／true で海へ進入・通行回数加算／true でも山は不可

### `tests/unit/core-t02c-rules.test.ts`（30）
- V3-05：通過非領有・手番末のみ領有・撃破進入マスも手番末まで不変・手番外は不変
- #5：空の敵首都を通過しても陥落せず、停まれば陥落（`moveLimit=1`）
- V3-Q1：別部隊切替後の再選択2歩目が枠を使わない／枠0で未行動部隊は `NoActionSlot`／攻撃も枠1つ
- V3-Q2：不発の攻撃で1歩目のマスに残留（通行+1／相手マス+0）／反撃で倒れても1歩目の通行は残る／移動なし攻撃は通行に数えない
- V3-Q3：往復禁止・候補から除外・別手番では戻れる・撃破進入マスも訪問扱い
- V3-07/D-06：両首都陥落の引き分けと以後のロック／B 側の勝利／首都陥落は時間切れに優先
- V3-08：手番中固定・相手手番中は維持・次の自手番開始で更新・消滅は -1
- V3-09：開始 false／移動で true／不発の攻撃は false／撃破進入で true／訪問長との一致
- D-12/P-11：時間切れ決着・領土数・以後の全操作拒否（状態は入力と同一）・最終滞在マスの領有・手番中状態の初期化

### `tests/unit/core-t02c-property.test.ts`（13）と `tests/unit/helpers/core-play.ts`
fast-check で「盤面3種 × `RuleConfig` 変更（`seaPassable` 含む） × ランダム合法手列（最大160手）」を各 200 回。
- P-01（重なり禁止・通行可マス）／P-02（行動枠・移動力の上限、行動済み数 ≦ 消費枠）／P-03（手番中の領有不変、手番末は滞在マスだけ）／P-06（訪問の重複なし・開始マス先頭）／P-07（不発の攻撃は進入せず通行不変、入力不変、seq 連番）／P-10（通行不可マスに状態なし）／P-11（決着後は全コマンドが `GameFinished`、状態同一）
- 追加で V3-Q1（枠消費）・V3-08・V3-09・道路と通行回数の整合・`maxTurns` 超過なし・合法手は必ず受理
- 探索が空虚でないこと（道路・撃破・手番交代・決着にすべて到達）
- layoutMeta 非依存性：辺と地形は同じで描画座標だけ差し替えた盤面で、状態・イベント列が一致（100回）＋座標を潰しても `neighbors` 不変
- 対称盤面（`grid2x4_hex` / `grid4x5_hex`）の可換性：勢力入れ替え＋`mirrorMap` で写してから実行した結果 = 結果を写したもの（step / attack / 手番終了。手番終了は `turn`・`nextSeq` を除外）

### ミュータント確認（実装を一時的に壊し、検出できることを確認して戻した）
| 破壊 | 結果 |
| --- | --- |
| 移動で領有を変える（P-03） | 6件失敗 |
| 行動枠を常に消費（V3-Q1） | 3件失敗 |
| 往復禁止を外す（P-06） | 4件失敗 |
| 不発の攻撃でも通行+1（P-07） | 4件失敗 |
| `stationedAtTurnStart` を更新しない（V3-08） | 4件失敗 |
| ロジックが `layoutMeta` を参照する | 1件失敗（layoutMeta 非依存性） |
| 領有時の通行可判定を外す | 検出されず。通行不可マスに部隊は居られないため**等価変異**で、検出不能が正しい |

実装は T02b で既に存在していたため、T02c の新規テストは追加時点で Green だった。Red からの確認はできていないので、上のミュータント確認で代替した。

## 3. 残課題・申し送り

1. **`seaPassable = true` の海の領有（解消済み）**：T02c で `captureStations`（`src/core/resolver.ts`）が `isPassable` を使っていたため `seaPassable = true` の海マスが手番末に領有される不備を検出し、`getTerrain(unit.pos) === "Land"` へ修正・`it.todo` を実テスト（Red → Green）へ昇格し、`tests/unit/helpers/core-play.ts` の P-03/P-10 チェックも「非陸マスは常に中立」へ強化した（204/204 PASS）。
2. `tests/unit/helpers/core-fixtures.ts`・`formal-source.ts`・`traffic-reach.ts` は v0.2 のヘルパーで、旧型を参照している。`tests/mbt/state-projection.test.ts` と `p08-boundary.test.ts` が使っているため V3-T03 まで残した。リポジトリ全体の `tsc` はこれらで失敗する。
3. T04（Web）が使う想定の入口は `engine.ts` の `stepUnit` / `attackUnit` / `endPlayerTurn` / `applyCommand` / `getAvailableMoves` / `getAvailableAttacks`。拒否理由は `COMMAND_REJECTION_REASONS`（14種）。
