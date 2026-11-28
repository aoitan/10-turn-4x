# タスク指示書 M3-T04-fix1: M3-A01 監査指摘修正（S01〜S06）

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 作成元: オーケストレーター
- 参照監査レポート:
  - `docs/handoffs/audits/M3-A01-sol-report.md`（`REQUEST_CHANGES`: Blocker 0 / Major 3 / Minor 2 / Question 1）
  - `docs/handoffs/audits/M3-A01-luna-report.md`（`PASS`: Blocker 0 / Major 0 / Minor 0 / Question 0）

## 担当とモデル割り当て（厳守）

- **Part A（Claude Code: `Opus 5.5`）**: `M3-A01-S01`, `M3-A01-S02`, `M3-A01-S03`, `S04`（`run-m3-quint-suite.mjs` 生成表・注記修正）, `S06`（`f2_witnesses.qnt` 奪還パターン run テスト補強）, 統合形式スイート `node scripts/run-m3-quint-suite.mjs` 完走（`m3-verification.md` 更新・F0 フィクスチャ同期）, 5 コマンド確認, 日本語コミット
- **Part B（Claude Code: `Sonnet 5.5`）**: `S05`（`docs/glossary.md` F3/F0/TS 引き分け理由対応表）, `S06` 仕様明記（`docs/decisions/decision-log.md`, `docs/m3-supply-economy-plan.md`）, `docs/handoffs/tasks/M3-T04-fix1-report.md` 作成, SHA-256 照合 & 5 コマンド確認, 日本語コミット

---

## 開発ルール（厳守）

1. **TDD 順守**: 失敗テスト先行（Red）→ 最小実装（Green）→ リファクタ。
2. **日本語コミット規約**: 日本語メッセージ、**バッククォート（`）禁止**、追加・更新したテスト列挙。
3. **プロセス衛生・直列実行**: `Apalache` サーバーと `TLC` が同時に生きている状態を絶対に作らないこと。ポーリングループ（`while` / `until`）禁止。
4. **M3 スコープ厳守**: M4+ 要素を入れない。

---

## Part A: `S01` / `S02` / `S03` / `S04`（ランナー表記）の修正（担当: `Opus 5.5`）

### 1. `M3-A01-S01`（Major）: `scripts/run-m3-quint-suite.mjs` の Apalache 終了待機と TLC 直列分離
- `quint verify --backend=tlc` を使うと、Quint 0.34.0 の `verifyWithTlcBackend` が TLA+ 変換後に同一 CLI プロセス内で Apalache サーバー（port 8822）を起動したまま TLC を動かしてしまう。また `quint compile --target=tlaplus` 終了直後も子 JVM の終了完了前に戻ることがある。
- **修正要件**:
  1. `scripts/run-m3-quint-suite.mjs`（F1/F2/F3/F0 すべての TLC 通常探索・負例 TLC・Witness）において、`quint verify --backend=tlc` を使わず、`quint compile --target=tlaplus` → **Apalache JVM（`apalache.jar server`）へ SIGTERM 送信＆完全終了（プロセス消失）まで待機・確認** → `tlc2.TLC`（`JAVA_EXE`）を直接実行、の順序に統一すること（時相性質を含む設定は `.cfg` に `PROPERTY ...` と `FAIRNESS` / `SPECIFICATION` または TLA+ 出力の `q_spec` に合わせて適切に設定すること — 既存の `compileWitnessTla` 出力の TLA+ 構造を確認して `q_inv` / `q_temporalProps` / `q_spec` 等を正確に検証・負例検出し、従来と同一の distinct 状態数・違反検出を確認すること）。
  2. TLC 起動直前に Apalache JVM が存在しないことを毎回アサート（またはログへ明記）し、万一残っていれば待機・終了後にだけ TLC を起動すること。
  3. 同様に `scripts/run-f2-checks.mjs` と `scripts/run-f3-checks.mjs` にも同じ Apalache 終了待機ヘルパー（または共通化モジュール）を適用するか整合を取ること。
  4. この停止待機ロジックと負例・時相 TLC 直接設定を検証する単体テスト（例：`tests/unit/m3-quint-suite.test.ts`）を追加すること。

### 2. `M3-A01-S02`（Major）: `P-06` / `P-07` 形式性質の穴をすべて塞ぐ
`docs/handoffs/audits/M3-A01-sol-report.md` の `M3-A01-S02` が実証した 3 件の誤遷移をすべて `allInvariants` / `propF0Transitions` で拒否できるようにすること：
1. **F0 主設定（`formal/f0_mvp_integrated.qnt`）**：
   - `endWith` で `ts2 = ts1` にして安定生産マス（`stableConnected ∪ stableEnclave`）への `harvestedThisTurn = true` 更新を落とした場合でも現行 `P-06` が通ってしまう穴を塞ぐ。
   - **修正**: 精算を実行した直後（`EndTurn` 遷移かつ B 手番末の次ターンリセットで消える前の精算状態、またはリセット直前の台帳・収穫記録と照合できる補助記録、例えば `lastAction` に加え精算が発生したタイルの収穫確定不変条件・遷移条件）において、当該精算の `firstArrival ∪ stableConnected ∪ stableEnclave` の各マスが（リセット前の手番終了時点で）確実に `harvestedThisTurn == true` になっていること（および A 手番終了または決着 B 手番終了時は `tiles[t].harvestedThisTurn == true` が実状態にも残ること）を `invF0_P06_FirstArrivalOnce` / `invF0_P07_LedgerMatchesTreasury` または `propF0Transitions` で強制すること。
2. **F3 主設定（`formal/f3_economy_turn.qnt`）**：
   - 未決着 B 手番末の次ターン遷移で `treasury'` と `turnStartTreasury'` の両方に `+1` を誤加算しても、`turnIncomeLedger` と `firstArrivalCountThisTurn` がリセットされるため `invP07_LedgerMatchesTreasury` をすり抜けてしまう穴を塞ぐ。
   - **修正**: B 手番末のターン進行遷移でも、**直前ターンの精算結果（`lastSettlement` と前状態 `turnStartTreasury` または `prevTreasury`）と更新後 `treasury` の一致**（すなわち `treasury == preTreasury + lastSettlementTotal`、かつ次ターンの `turnStartTreasury' == treasury'` で余分な加算がゼロであること）を不変条件 `invP07_LedgerMatchesTreasury`（および `propP11P12_Transitions`）で厳格に検証すること。
3. **F0 10T 縮約（`TRACK_SNAPSHOT == false`, `propF0Transitions`）**：
   - 縮約モードで `EndPlayerTurn = endWith(false, false)` として同ターン再収穫や先着＋安定生産の二重取りをしても `allInvariants` と `propF0Transitions` が通ってしまう穴を塞ぐ。
   - **修正**: `propF0Transitions` の手番終了（`status == Playing` から次の状態への `activePlayer' != activePlayer or status' == Finished`）遷移において、補助変数スナップショット（`TRACK_SNAPSHOT`）に頼らず **生の前後状態（`tiles`, `units`, `treasury`, `tiles'`, `treasury'` 等）だけから**「前状態の未収穫自領・新規滞在陸マスから規則どおり計算される期待先着＋安定収入合計と `treasury' - treasury` の厳密一致」および「A 手番終了または決着時なら今回収入発生マスは `tiles'[t].harvestedThisTurn == true`、B 手番未決着終了なら全マス `false`」を検査すること！
4. **検証**: これら 3 件の破壊変異（`S02` 表の 3 ケース）を一時コピーまたは Quint テスト（またはスイート内負例追加）で検証し、3 件すべてが違反として拒否されることを実証すること（ランタイムに注意し、`propF0Transitions` が `f0_mvp_ten_turns` で 1 分以内に完走することを確認）。

### 3. `M3-A01-S03`（Major）: 生 JSON パース時の重複オブジェクトキー拒否
- `scripts/itf-strict.mjs` に、標準 `JSON.parse` の前に JSON テキスト自体を走査して同一 `{ ... }` オブジェクト内の重複メンバーキー（デコード後のキー文字列が同一、例：`"\u0061"` と `"a"` や `"…::turn"` が 2 回登場）を検出・拒否する `parseStrictJson(text, where)` を実装すること（文字列リテラルの中身、配列、エスケープシーケンスを正しく扱い、`JSON.parse` に渡す前または同時パースで確実に拒否すること）。
- 以下の **すべての生 JSON 読み込み入口** を `parseStrictJson`（および `tests/mbt/itf-parser.ts` 側にも同等関数または共有モジュール配置）へ切り替えること：
  - `scripts/f1-turn-witness.mjs`, `scripts/f2-supply-witness.mjs`, `scripts/f3-economy-witness.mjs`, `scripts/f0-mvp-witness.mjs`（文字列版 `parseStrictItfJson` または CLI 入口でも必ず使用し、テストからも直接呼べるようにする）
  - `scripts/run-m3-quint-suite.mjs`（TLC `-dumpTrace json` 読み込み、ITF 検証読み込み）
  - `scripts/tlc-trace-to-itf.mjs`（必要なら文字列入口提供）
  - `tests/mbt/replay-runner.ts`（`parseItfText`）および `tests/mbt/itf-parser.ts`
- **テスト追加（TDD: Red -> Green）**:
  - `tests/unit/itf-strict.test.ts`：重複キー拒否（トップレベル・状態0の `"…::turn"` 重複・ネスト内重複・エスケープ違い重複・かつ文字列値 `"{\"a\":1,\"a\":2}"` は受理する正常ケース）
  - `tests/unit/{f1-turn,f2-supply,f3-economy,f0-mvp}-witness.test.ts`：生 ITF 文字列中の重複オブジェクトキー拒否テスト
  - `tests/unit/{f2,f3,f0}-tlc-trace-to-itf.test.ts`：TLC JSON 文字列の重複オブジェクトキー拒否テスト
  - `tests/mbt/replay-runner.test.ts` / `f0-conformance.test.ts`：`parseItfText` が状態0の `"…::turn"` 重複キー入り JSON 文字列を拒否するテスト

### 4. `S04`（Minor）と `S06`（Question の一部：run テスト補強）
- `scripts/run-m3-quint-suite.mjs` の生成レポート部分を修正し、`S04` 指摘の 3 点（① `f0_mvp_ten_turns` で `TRACK_SNAPSHOT = false` 時に無効となる不変条件と `propF0Transitions` が代用する範囲の明記、② ステップ換算表の `F0 MBT` / `W0-01〜07` の「同上」を `1手番 1〜5・1T 2〜10` へ具体化、③ `F2 sea` の部隊数を `2 → 4` に訂正）を反映する。
- `formal/witnesses/f2_witnesses.qnt` に、元の遮断マス自体を奪還して再接続するパターンも `w03` が成立することを確認する `run` テスト（例：`w03ReclaimBlockerTest`）を追加する。

### Part A 完了手順（`Opus 5.5`）
1. すべての `.qnt` / ランナー変更確定後、`node scripts/run-m3-quint-suite.mjs` を最初から最後まで直列完走させ（Apalache JVM 終了待機後に TLC 起動を保証！）、`docs/handoffs/reports/m3-verification.md`（全項目 PASS・全 12 `.qnt` SHA-256）を実測更新すること。
2. 生成された Witness と `tests/mbt/fixtures/m3-witnesses/` 等の整合を確認（必要に応じパス依存テスト追従）。
3. `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0、`tests/regressions/itf/` が `.gitkeep` のみであることを確認。
4. 日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。

---

## Part B: `S05` / `S06` 文書整合と完了報告（担当: `Sonnet 5.5`）

前提: Part A が `main` にコミット済みであること。

1. **`S05（Minor）`**：`docs/glossary.md`（および必要に応じ `docs/m3-supply-economy-plan.md`）に、F3 縮約モデルでは `winner = Draw` 時に到達経路（`EconomicVictory` / `VpVictory`）を理由として保持する一方、統合モデル `F0` と TS 実装・画面用語集では引き分け専用の理由 `DrawResult` / `Draw` を返す対応表を明記する。
2. **`S06（Question 解消）`**：`docs/decisions/decision-log.md` §7 および `docs/m3-supply-economy-plan.md` に、`W2-03`（飛び地再接続）は「元の遮断マス自体の奪還」と「別ルートの新規領有による再接続」の双方を規則上の合法な再接続として包含することを明記する。
3. **`docs/handoffs/tasks/M3-T04-fix1-report.md` 作成**:
   - `S01`〜`S06` の全修正箇所、追加テスト、`S02` 3変異の拒否検証結果、全 12 `.qnt` の SHA-256 実測一致、5 コマンド結果を記録。
4. `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0、`tests/regressions/itf/` が `.gitkeep` のみであることを確認し、日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。
