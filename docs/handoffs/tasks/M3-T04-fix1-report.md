# M3-T04-fix1 完了報告（M3-A01 監査指摘 S01〜S06）

- 参照: `docs/handoffs/tasks/M3-T04-fix1.md`、`docs/handoffs/audits/M3-A01-sol-report.md`
- Part A: コミット `b2eb310`（Opus 5.5）。Part B: 本コミット（Sonnet 5.5）
- 範囲: M3 のみ。M4+ の要素は入れていない

## 実測結果

| 項目 | 結果 |
|---|---|
| 統合形式スイート（`docs/handoffs/reports/m3-verification.md`） | 総合 PASS **50/50**（検査所要 24.3 分、直列） |
| `formal/` 以下の全 `.qnt` の SHA-256 | 12 件すべてがレポート記載値と実ファイルで一致（Part B 開始時に再計算） |
| `S02` 3 変異（`artifacts/m3-suite/s02-mutations/summary.json`） | 6/6 が期待どおり（下表） |
| `tests/regressions/itf/` | `.gitkeep` のみ |

### S02 3 変異の拒否結果

| 変異 | 検査 | 期待 | 結果（exit） |
|---|---|---|---|
| M1 F0 主設定: 精算後に安定生産マスの `harvestedThisTurn` を落とす | `invF0_P06_FirstArrivalOnce` | 違反 | 拒否（12） |
| M1 同上 | `propF0Transitions` | 違反 | 拒否（13） |
| M2 F3 主設定: B 手番末で `treasury'` と `turnStartTreasury'` に `+1` を誤加算 | 既存の不変条件のみ | 通過（旧来の穴の再現） | 通過（0） |
| M2 同上 | `propP11P12_Transitions` | 違反 | 拒否（13） |
| M3 F0 10T 縮約: `endWith(not(TRACK_SNAPSHOT), false)` で二重取り | 不変条件のみ | 通過（旧来の穴の再現） | 通過（0） |
| M3 同上 | `propF0Transitions` | 違反 | 拒否（13） |

M2・M3 の「不変条件のみ」が通過するのは、監査が示した穴を再現するための期待値。穴を塞いだ遷移性質で 3 変異とも拒否された。

## 指摘ごとの修正

### S01（Major）Apalache 終了待機と TLC の直列分離（Part A）
- `quint verify --backend=tlc` を廃止。自前起動の Apalache サーバーで `quint compile --target=tlaplus` を実行し、SIGTERM 後に close まで待機、Apalache JVM の不在を確認してから `tlc2.TLC` を直接起動する順序に統一。
- 新規 `scripts/formal-jvm.mjs`（JVM セッション）、`scripts/formal-checks.mjs`（検査実行・直列ランナー）、`scripts/m3-checks.mjs`（検査一覧）。`run-m3-quint-suite.mjs`・`run-f2-checks.mjs`・`run-f3-checks.mjs` が共有。
- テスト: `tests/unit/m3-quint-suite.test.ts`（tlcConfigTest, quintCompileArgsTest, tlcJavaArgsTest, processFilterTest, compileThenTlcOrderTest, leftoverApalacheTest, leftoverNotGoneTest, tlcViolationTest, witnessSharedCompileTest, witnessDuplicateTlcJsonTest, apalacheServerOutputTest, apalacheCheckTest, stopWaitsForCloseTest, execStdoutFileTest, startFailsTest, m3ChecksTest, m3TemporalChecksTest）

### S02（Major）P-06 / P-07 の穴（Part A）
- F0 主設定: `invF0_P06` で同ターン内の手番終了後に先着・安定生産マスの収穫済みを要求し、ターン進行時は全解除を要求。
- F0 10T 縮約: `propF0Transitions` が生の前後状態から精算を再計算し、資金差分と収穫記録を照合。
- F3: `propP11P12_Transitions` が同様に精算を再計算し、B 手番末のリセット前の資金差分を照合。
- 検証: `scripts/m3-s02-mutations.mjs`（上表）。

### S03（Major）生 JSON の重複キー拒否（Part A）
- `scripts/itf-strict.mjs` に `parseStrictJson` / `parseStrictItfJson` を追加。F1/F2/F3/F0 の Witness チェッカー、TLC JSON 変換、各ランナー、`tests/mbt/itf-parser.ts`・`replay-runner.ts` の読み込み入口を切り替え。
- テスト: `tests/unit/itf-strict.test.ts`（strictJsonAcceptTest, strictJsonTopLevelDuplicateTest, strictJsonStateTurnDuplicateTest, strictJsonNestedDuplicateTest, strictJsonEscapedDuplicateTest, strictJsonStringValueTest, strictJsonSyntaxErrorTest, strictItfJsonTest）、各 `*-witness.test.ts`（rawTextAcceptTest, rawDuplicateTurnTest）、各 `*tlc-trace-to-itf.test.ts`（tlcTextAcceptTest, tlcTextDuplicateTurnTest）、`tests/mbt/itf-parser.test.ts`（itfTextAcceptTest, itfTextDuplicateTurnTest）

### S04（Minor）自動生成レポートの表記（Part A）
- `run-m3-quint-suite.mjs` の出力: 10T 縮約で無効な不変条件と `propF0Transitions` の代用範囲を明記、換算表の「同上」を具体化、F2 sea の部隊数を 4 に訂正。

### S05（Minor）引き分け理由の対応表（Part B、文書のみ）
- `docs/glossary.md` 決着節に用語行と対応表を追加。F3 縮約は `winner = Draw` の理由に `EconomicVictory`（`W3-05`）／`VpVictory`（`W3-06`）を保持し、F0 は `DrawResult`、TS・画面は `Draw` を返す。
- `docs/m3-supply-economy-plan.md` §3.1 に要約と参照を追記。

### S06（Question）W2-03 の範囲（Part A テスト、Part B 仕様明記）
- Part A: `formal/witnesses/f2_witnesses.qnt` に `w03ReclaimBlockerTest`（遮断マス自体の奪還）を追加。
- Part B: `docs/decisions/decision-log.md` §7 に `M3-08` を追加し、`docs/m3-supply-economy-plan.md` §3.1 にも明記。`W2-03` は元の遮断マスの奪還と別ルートの新規領有の双方を合法な再接続として含む（`w03Test` と `w03ReclaimBlockerTest` が対応）。

## 5 コマンド結果

`npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build`: Part B 時点で全体が exit 0（typecheck・quint:check・npm test・mbt:fresh・build すべて成功）。`tests/regressions/itf/` は `.gitkeep` のみ。
