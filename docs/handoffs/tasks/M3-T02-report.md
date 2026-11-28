# M3-T02 完了報告（T02a + T02b + T02c）

- 対象: 純粋コア `src/core/` の M3 化（補給・経済・自動回復・経済勝利・10T VP 決着・7×7 ヘクス）
- 担当: T02a・T02c = Sonnet 5.5 / T02b = Opus 5.5
- 結果: M3-T02 を完了。5コマンドはすべて exit 0。

## 1. 構成

### M3-T02a（`4ce7916`）型・設定・盤面・補給
- `types.ts`: `grid7x7_hex`、`TileState.harvestedThisTurn`、`VictoryReason` に `EconomicVictory` / `VpVictory`、`VpBreakdown`
- `ruleset.ts`: M3 の11パラメータ（既定値は計画 §2 の表どおり）と範囲検査
- `events.ts`: `FirstArrivalIncomeGranted` / `StableProductionCollected` / `UnitAutoHealed`、`GameEnded` に任意の接続数・国庫・VP内訳
- `map-graph.ts`: odd-r 7行で厳密な上下鏡映 `(r,c)->(6-r,c)` の `grid7x7_hex`（49マス、山4・海7・陸38）
- `supply.ts`: 首都からの BFS による接続領土・飛び地の算出（敵領・敵部隊で遮断、海は非領有）

### M3-T02b（`fb0a1e1`）経済・勝敗・解決パイプライン
- `economy.ts`: 先着ボーナス、安定生産（接続/飛び地）、接続自領での自動回復、収穫済み解除
- `victory.ts`: 首都陥落、経済勝利（同時は Draw）、VP 内訳、10T VP 決着（VP → 接続領土数 → 資金 → Draw）
- `resolver.ts`: `EndPlayerTurn` を M3-05 の8段階に再構成。移動・撃破のたびに補給を再計算し、撃破数を数える
- `EngineState` に `treasury` / `connectedTiles` / `defeatedEnemyCount` / `vpBreakdown`

### M3-T02c（本コミット）テストと検証
- 追加は `tests/` 配下のみ。`src/` は変更なし。

## 2. T02c の追加テスト

| ファイル | 件数 | 内容 |
|---|---:|---|
| `tests/unit/core-m3c-ruleset-propagation.test.ts` | 19 | M3 の11パラメータを既定と違う値にしたときの伝播（国庫・収入・回復・経済勝利の閾値・VP 4係数）。既定値の表も固定 |
| `tests/unit/core-m3c-rules.test.ts` | 26 | `grid7x7_hex` 上の実践: 半島 17 経由の接続と収入、敵部隊による遮断と退去での再接続、`seaPassable=true` の海航路化（24 の通行2回→31 へ上陸）と海の非領有・非生産・非回復、同ターン奪取の収入0（対照つき）、首都陥落時の生産・回復抑止、経済勝利の境界（36/35・接続8/7）、同時達成 Draw、10T VP と3段タイブレークと完全同点 |
| `tests/unit/core-m3c-property.test.ts` | 21 | fast-check。全4盤面 × 各120試行で P-01〜P-10（既存の状態・遷移検査＋独立実装の補給閉包 P-05、通行/道路の単調性 P-04、同ターン収入重複なし P-06、国庫＝初期＋台帳 P-07、海・山の非領有 P-10）、P-12（途中から手番終了を続ければ必ず Finished、既定10Tは20回目で決着）、P-11（決着後の全操作拒否・同一参照・凍結）。M3 事象への到達性の確認。対称3盤面（7×7 上下鏡映を含む）での勢力入れ替え可換性 |
| `tests/unit/helpers/core-mirror.ts` | - | 鏡映・勢力入れ替えの補助（property から利用） |
| `tests/unit/core-purity.test.ts` | +1 | `supply.ts` / `economy.ts` などが走査対象に入っていることを明示。既存の全ファイル走査で両者とも DOM・IO・時刻・乱数なしを確認済み |

- 合計 +67 件（794 → 861）。
- 検出力の確認: `economy.ts` の接続/飛び地の取り違え、回復量の加算ミス、`victory.ts` の資金タイブレーク欠落、`supply.ts` の道路条件の欠落を一時的に入れ、いずれも新規テストが失敗することを確認して元に戻した。

## 3. 5コマンドの結果

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run quint:check` | exit 0 |
| `npm test` | exit 0（35ファイル・861件） |
| `npm run mbt:fresh` | exit 0（142件） |
| `npm run build` | exit 0 |

`tests/regressions/itf/` は `.gitkeep` のみ。

## 4. 残る事項
- 形式モデルの `F0`・MBT 統合は M3-T03、Web UI は M3-T04。
- property の `P-xx` はコード側の検査と対応づけたもの。形式モデルとの全状態照合は M3-T03 で行う。
