# M3-T01a 完了報告：F2_road_supply 形式モデルと厳格 ITF デコーダ共通化

- 実施日: 2026-11-28
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。`npm run typecheck && npm run quint:check && npm test` は終了コード0（vitest 28ファイル・667件）。`node scripts/run-f2-checks.mjs` は **9/9 件が期待どおり**（TLC 全探索2・TLC 負例3・Witness 4）。
- `ADR-M3-01`（改定後）に従い、F2 の Apalache 有界 SMT 検査は実施していない。Apalache は Quint の型検査（Snowcat）と Witness 用の TLA+ 変換にだけ使った。

## 1. 実施内容

1. 作業ツリーにあった既存コード（`formal/f2_road_supply.qnt`・`formal/witnesses/f2_witnesses.qnt`・`scripts/itf-strict.mjs`・`scripts/f2-supply-witness.mjs`・`scripts/run-f2-checks.mjs`・`scripts/tlc-trace-to-itf.mjs` の F2 変換・`package.json`・単体テスト3本）を引き継いだ。
2. `scripts/run-f2-checks.mjs` から `f2-apalache-land` / `f2-apalache-sea` を外した。冒頭とチェック一覧に理由のコメント（-Xmx8G でも OOM・15分超、ADR-M3-01 改定）を残した。あわせて Apalache 用の不変条件一覧、`parseApalacheDepth`、`apalache` 種別を削除した。port 8822 は、Witness の TLA+ 変換を行う `quint compile` だけが使う。開始前に残っている Apalache サーバーを止める処理（`stopStaleApalache`）はそのまま残した。
3. `scripts/run-f2-checks.mjs` の1本あたりのタイムアウトを1時間から3時間に延ばした。sea の TLC 全探索が P-05 を2本とも検査すると2時間26分かかるためである（§3）。
4. `formal/f2_road_supply.qnt` と `formal/witnesses/f2_witnesses.qnt` のコメントを ADR 改定後の分担に合わせて直した（Witness の違反を見つけるのは TLC、`invP05_SupplyClosureNoPowerset` は TLC 全探索で検査）。コメント以外は変更していない。
5. 改定前の Apalache 実測ログは `artifacts/m3-suite/adr-m3-01-evidence/` に移して残した（`artifacts/` は Git 管理外）。

## 2. 検証結果（`node scripts/run-f2-checks.mjs`、2026-11-28 06:35〜09:04、直列）

| ID | 種別 | 期待 | 結果 | exit | 所要 | 生成 / distinct / 深さ |
|---|---|---|---|---|---|---|
| f2-tlc-land | TLC 全探索（2×4・海不可・3ターン） | pass | OK | 0 | 264.6 秒 | 504,979 / 240,322 / 27（待ち0） |
| f2-tlc-sea | TLC 全探索（3×3・海解禁・3ターン） | pass | OK | 0 | 8,800.1 秒（2時間26分40秒） | 7,362,281 / 3,035,673 / 30（待ち0） |
| f2-tlc-neg-reset-road-p04 | 負例 `stepResetRoadOnCapture` → `invP04_RoadMatchesEntryHistory` | violation | OK | 1 | 4.9 秒 | 25 / 25 / 5 |
| f2-tlc-neg-ignore-blockade-p05 | 負例 `stepIgnoreEnemyBlockade` → `invP05_SupplyMatchesClosure` | violation | OK | 1 | 5.0 秒 | 48 / 46 / 6 |
| f2-tlc-neg-capture-sea-p10 | 負例 `stepCaptureSeaTile` → `invP10_SeaUnownedAndRoutes` | violation | OK | 1 | 5.0 秒 | 57 / 49 / 6 |
| f2-witness-W2-01 | Witness（land） | violation | OK | 12 | 5.7 秒（うち TLA+ 変換 5.0 秒） | 2,809 / 2,340 / 10 |
| f2-witness-W2-02 | Witness（land） | violation | OK | 12 | 0.4 秒（変換は W2-01 と共有） | 48 / 46 / 6 |
| f2-witness-W2-03 | Witness（land） | violation | OK | 12 | 0.6 秒（変換は W2-01 と共有） | 1,055 / 926 / 8 |
| f2-witness-W2-04 | Witness（sea） | violation | OK | 12 | 6.1 秒（うち TLA+ 変換 5.3 秒） | 4,437 / 3,592 / 10 |

- TLC 全探索2本は `invP04_RoadMatchesEntryHistory`・`invP05_SupplyMatchesClosure`（冪集合カット条件）・`invP05_SupplyClosureNoPowerset`（距離 witness）・`invP10_SeaUnownedAndRoutes`・`invUnitsConsistent` の5本を同時に検査した。どちらも待ち行列0で、全到達状態を網羅している。
- Witness の exit=12 は、tlc2.TLC が不変条件違反（=事象が起きるトレース）を見つけたときの終了コードである。
- 生ログは `artifacts/m3-suite/<ID>.log`、集計は `artifacts/m3-suite/summary.json` にある。

### Witness 4本（TLC `-dumpTrace json` → `convertF2TlcTraceToItf` で厳格 ITF → `checkSupplyWitness` で独立に確認）

| Witness | 盤面 | 状態数 | 操作列 |
|---|---|---|---|
| W2-01 中立陸マス通過による共有道路化と接続 | BOARD_2X4_HEX | 9 | A1 2→1 / 手番終了(A) / B1 5→6 / B1 6→2 / 手番終了(B) / A0 3→6 / A0 6→5 / 手番終了(A) |
| W2-02 敵部隊進入による遮断・飛び地化 | BOARD_2X4_HEX | 5 | A0 3→6 / A1 2→1 / 手番終了(A) / B1 5→2 |
| W2-03 飛び地の奪還・再接続 | BOARD_2X4_HEX | 8 | A0 3→6 / A1 2→1 / 手番終了(A) / B1 5→2 / 手番終了(B) / A0 6→5 / 手番終了(A) |
| W2-04 海の航路化・中立維持・航路経由の接続 | BOARD_3X3_HEX | 9 | A0 2→1 / A0 1→4 / 手番終了(A) / B1 3→1 / 手番終了(B) / A0 4→3 / 手番終了(A) / B1 1→4 |

ITF の SHA-256 は次のとおり（`artifacts/m3-witnesses/`）。

```
040e3a4cc55f0ce4b10c9b1eda24f01fdfc24c1a0cf778d91b0a155ecf865bd3  W2-01.itf.json
24e5b58a8c04d5a2235c6b76157175cd1bd00961b12c672913a6d01dcf8683c0  W2-02.itf.json
6e7d67b8fe81e7f3659b93aedc3b95a769428d97c1c291f32a3e192c5513e432  W2-03.itf.json
410b7f7740e64637845dbedefd9affae1ec8f8cca737199d0894811aa2233af5  W2-04.itf.json
```

独立チェッカーは補助変数（`actualEntries`・`prevTiles`・`prevConnected`・`cutTiles`）を読まない。状態0が初期状態と一致することと、連続する状態の差が規則（移動・手番終了・決着後の無変化）で説明できることを確かめたうえで、事象の成立を判定する。生成済み ITF 4本は `tests/unit/f2-supply-witness.test.ts` の「生成済みの ITF」でも再確認した（6件通過）。

### リポジトリ全体のチェック（2026-11-28 06:30 と、F2 スイート完了後の再実行。どちらも終了コード0）

- `npm run typecheck`: 通過
- `npm run quint:check`: 通過（`formal:typecheck:f2`・`formal:test:f2`（land 12件・sea 7件・Witness 述語 land 10件・sea 3件）・`formal:simulate:f2`（land / sea 各20サンプル×24ステップ、`allInvariants` 違反なし）を含む）
- `npm test`: 28ファイル・667件通過（`tests/unit/f1-turn-witness.test.ts` は変更なしで通過）

## 3. ADR-M3-01 の根拠となる実測値

| 対象 | 設定 | 結果 |
|---|---|---|
| Apalache `f2_road_supply_land`（冪集合カット版 P-05 を含む） | 4GB | 352秒で OOM（改定前の記録、ADR 本文による） |
| Apalache `f2_road_supply_land`（距離 witness 版のみ、`--max-steps=2`） | `JVM_ARGS=-Xmx8G` | 698.3秒（04:59:00〜05:10:32）で `Ran out of heap memory (max JVM memory: 8589934592)`。State 1 の不変条件チェックまでで止まった（ログは `artifacts/m3-suite/adr-m3-01-evidence/f2-apalache-land.log`） |
| Apalache `f2_road_supply_sea`（同上） | `JVM_ARGS=-Xmx8G` | 残っているログは、修正前の 70.3 秒の入力エラー（`Expected a constant integer expression`、range の上限）である。修正後に 15 分超停滞した実行のログは残っていない（ADR 本文の記録による） |
| TLC `f2_road_supply_land`（5不変条件） | 既定 | 264.6秒・240,322 distinct（今回） |
| TLC `f2_road_supply_sea`（5不変条件） | 既定 | 8,800.1秒・3,035,673 distinct（今回） |

**ADR 本文との差（要確認）**: ADR-M3-01 の根拠欄には「land 28秒・sea 7分16秒」と書かれている。distinct 状態数は今回と一致しているが、所要時間は land が約9倍、sea が約20倍かかった。ADR の値は、距離 witness 版 `invP05_SupplyClosureNoPowerset` と、Apalache 向けの `bfsBy` 書き換え（g.tiles 全体での量化）を入れる前の実行（03:46・03:54）で測ったものだと考えられる。今回は TLC で P-05 を2本とも検査したので、評価コストが増えた。ADR 本文の数値の更新は、プライマリエージェントの判断に委ねる（本タスクでは decision-log を変更していない）。

## 4. 追加・更新したテスト

- `tests/unit/itf-strict.test.ts`（新規、13件）: 厳格 ITF プリミティブ（isPlainObject・exactObject・itfInt・itfStr・itfBool・itfUnit・itfTagged・itfEnum・itfOwner・itfSet・itfMap・variable・mapValues・expectKeys）
- `tests/unit/f2-supply-witness.test.ts`（新規、38件）: Witness 一覧、遷移の分類、正例、補助変数の偽装への不感性、負例（よく似ているが事象が起きない）10件、偽造（規則で説明できない状態列）12件、生成済み ITF の再確認
- `tests/unit/f2-tlc-trace-to-itf.test.ts`（新規、5件）: F2 の TLC JSON トレースから厳格 ITF への変換と、拒否するケース
- `formal/f2_road_supply.qnt` の run テスト（land 12件・sea 7件）
- `formal/witnesses/f2_witnesses.qnt` の Witness 述語の run テスト（land 10件・sea 3件、正例と負例）
- 既存の `tests/unit/f1-turn-witness.test.ts` は変更しておらず、`scripts/itf-strict.mjs` への抽出後もそのまま通過した

## 5. 変更ファイル

| ファイル | 変更 | SHA-256 |
|---|---|---|
| formal/f2_road_supply.qnt | 新規 | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db |
| formal/witnesses/f2_witnesses.qnt | 新規 | 8aac797ca7974b88c95eb592f2935e62e3d8a5ca3c80fcd2a145fbb8c17035fa |
| scripts/itf-strict.mjs | 新規（f1-turn-witness.mjs から抽出） | 70dff17f8976fef5a1596538f8dc04d305ae9115e0996fe225199a096eb74719 |
| scripts/f2-supply-witness.mjs | 新規 | 0ddfc44176a10cbf078d692ee3d4f040569597f04c608da063573b5e14f7ed7b |
| scripts/run-f2-checks.mjs | 新規（Apalache 検査を外した） | e4a6302586a1f3989599f3c398656817f19565d9c24cb4174071a647e2f9b121 |
| scripts/tlc-trace-to-itf.mjs | 更新（convertF2TlcTraceToItf を追加） | 9e7dea7a9203fd46c2a9d8b22b5cc8cccb8e0fde2906976980c1cab63b471460 |
| scripts/f1-turn-witness.mjs | 更新（itf-strict.mjs を使う） | d5728285711f8df6b38f2a4253977a139acd9488d6b602608361f84620a06ffb |
| package.json | 更新（formal:typecheck:f2・formal:test:f2・formal:simulate:f2 を quint:check に連結、quint:verify:f2） | — |
| tests/unit/itf-strict.test.ts・f2-supply-witness.test.ts・f2-tlc-trace-to-itf.test.ts | 新規 | — |

## 6. 次回への申し送り（未実施の改善案）

- **sea の TLC が2時間半かかる**: `bfsBy`・`isSupplyComponentByDistance`・`distanceWitness` は、Apalache 向けに定数集合 `g.tiles` 全体で量化する形になっている。ADR 改定で F2 は Apalache 有界検査の対象外になったので、量化を `reach`・`pass` の上で行う TLC 向けの形へ戻せば速くなる見込みがある（`reach.union(pass.filter(u => reach.exists(t => isAdjacent(g, t, u))))` など）。作業用のコピーで書き換えたところ、F2 の run テスト（land・sea・Witness 述語）はすべて通った。ただし TLC の所要時間は測っていない。検証結果とコミット対象を対応させるため、本コミットには入れていない。
- `quint verify` 経由の TLC は進捗を標準出力にまとめて返すので、2時間を超える実行の途中経過が見えない。長時間の検査は、ランナーのログを逐次書き出す形にすると状況が分かりやすい。
- 作業中のペイン: ハーネスのバックグラウンド実行には1時間の上限があり、1回目の sea 全探索（約56分経過時点）が停止された。nohup で切り離して再実行した。
