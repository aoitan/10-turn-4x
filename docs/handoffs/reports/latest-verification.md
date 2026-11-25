# 形式検証レポート（自動生成）

`node scripts/run-quint-suite.mjs` の出力です。手で編集しません。

- 開始日時: 2026-11-25T04:01:41.204Z
- 総合結果: **PASS**（13/13）

## バージョン

| ツール | 値 |
|---|---|
| Node.js | v24.19.0 |
| Quint | 0.34.0 |
| Java（.tools） | 21.0.13.1 |
| Apalache | 0.62.4 (build 7954daf) |
| TLC（Apalache同梱） | 表示値 2026.11.25.040216（実行ごとに変わる時刻形式のため、ビルド版の特定には使えない） |

## モデルの設定

- formal/toolchain-smoke.qnt（SHA-256: 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b）
- formal/poc_minimal.qnt（SHA-256: 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49）
  - 盤面のノード（NODES）: Set(0, 1, 2)
  - 部隊（UNIT_IDS）: Set("P1", "P2")
  - 初期HPの候補（INITIAL_HPS）: Set(2, 4)
  - 攻撃力（ATK）: 2

## 検査結果

「違反」が期待の行は、反例が見つかることが正しい結果です。所要時間の全体はJVM起動などを含む実測、ツールはQuintの表示値です。

| ID | モデル | 種類 | 対象 | 期待 | 結果 | 判定 | 終了コード | 全体(ms) | ツール(ms) | 指定max-steps | 検査した最大ステップ | TLC generated | TLC distinct | TLC深さ | TLC残り | テスト | 補足 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| smoke-typecheck | formal/toolchain-smoke.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 174 | — | — | — | — | — | — | — | — | — |
| smoke-apalache | formal/toolchain-smoke.qnt | apalache | bounded | 成功 | 成功 | OK | 0 | 3694 | 3081 | 8 | 8 | — | — | — | — | — | — |
| smoke-tlc | formal/toolchain-smoke.qnt | tlc | bounded | 成功 | 成功 | OK | 0 | 3342 | 258 | — | — | 5 | 4 | 4 | 0 | — | — |
| poc-typecheck | formal/poc_minimal.qnt | typecheck | 型・effect | 成功 | 成功 | OK | 0 | 379 | — | — | — | — | — | — | — | — | — |
| poc-test | formal/poc_minimal.qnt | test | runテスト | 成功 | 成功 | OK | 0 | 420 | — | — | — | — | — | — | — | 8成功/0失敗 | — |
| poc-run-mbt | formal/poc_minimal.qnt | run | ITF生成（--mbt） | 成功 | 成功 | OK | 0 | 362 | 13 | 5 | 5 | — | — | — | — | — | ITF 6状態、全状態にmbt情報あり |
| poc-apalache-stacking | formal/poc_minimal.qnt | apalache | invNoStacking | 成功 | 成功 | OK | 0 | 4774 | 3936 | 5 | 5 | — | — | — | — | — | — |
| poc-tlc-stacking | formal/poc_minimal.qnt | tlc | invNoStacking | 成功 | 成功 | OK | 0 | 3661 | 272 | — | — | 57 | 23 | 3 | 0 | — | — |
| poc-apalache-witness | formal/poc_minimal.qnt | apalache | witnessNoConflictYet | 違反 | 違反 | OK | 1 | 4496 | 3620 | 5 | 1 | — | — | — | — | — | 反例ITF 2状態、最終状態で競合あり |
| poc-tlc-witness | formal/poc_minimal.qnt | tlc | witnessNoConflictYet | 違反 | 違反 | OK | 1 | 3639 | 286 | — | — | 8 | 8 | 2 | 6 | — | 反例発見時点で打ち切り（状態数は途中の値） |
| poc-tlc-settled | formal/poc_minimal.qnt | tlc | eventuallySettled | 成功 | 成功 | OK | 0 | 3692 | 318 | — | — | 57 | 23 | 3 | 0 | — | — |
| poc-tlc-settled-broken | formal/poc_minimal.qnt | tlc | eventuallySettledBroken（stepBroken） | 違反 | 違反 | OK | 1 | 3673 | 300 | — | — | 84 | 32 | 3 | 0 | — | 反例あり |
| poc-tlc-settled-unfair | formal/poc_minimal.qnt | tlc | eventuallySettledWithoutFairness | 違反 | 違反 | OK | 1 | 3666 | 287 | — | — | 57 | 23 | 3 | 0 | — | 反例あり |

## 実行コマンド

- smoke-typecheck: `./scripts/quint typecheck formal/toolchain-smoke.qnt`
- smoke-apalache: `./scripts/quint verify formal/toolchain-smoke.qnt --backend=apalache --max-steps=8 --invariant=bounded`
- smoke-tlc: `./scripts/quint verify formal/toolchain-smoke.qnt --backend=tlc --tlc-config=formal/tlc.json --invariant=bounded`
- poc-typecheck: `./scripts/quint typecheck formal/poc_minimal.qnt`
- poc-test: `./scripts/quint test formal/poc_minimal.qnt`
- poc-run-mbt: `./scripts/quint run formal/poc_minimal.qnt --mbt --seed=1 --max-samples=10 --max-steps=5 --out-itf=artifacts/poc.itf.json`
- poc-apalache-stacking: `./scripts/quint verify formal/poc_minimal.qnt --backend=apalache --max-steps=5 --invariant=invNoStacking`
- poc-tlc-stacking: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --invariant=invNoStacking`
- poc-apalache-witness: `./scripts/quint verify formal/poc_minimal.qnt --backend=apalache --max-steps=5 --invariant=witnessNoConflictYet --out-itf=artifacts/poc-witness.itf.json`
- poc-tlc-witness: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --invariant=witnessNoConflictYet`
- poc-tlc-settled: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant --temporal=eventuallySettled`
- poc-tlc-settled-broken: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant --step=stepBroken --temporal=eventuallySettledBroken`
- poc-tlc-settled-unfair: `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant --temporal=eventuallySettledWithoutFairness`

## 制約・未検証範囲

- ゲームターン数・1ターンの行動枠数・必要Quintステップ数 T×(S+2): poc_minimal にターンとPlotTurn/EndTurnがないため該当なし。1ステップ=1行動枠の解決。実際の--max-stepsは検査結果の表を参照。
- Apalacheは指定max-stepsまでの有界検査。TLCは各モデルの到達可能状態を網羅するが、時相性質の違反と不変条件の違反では反例発見時点で止まる。
- TLCは --max-steps を使わず、反例ITFも出力しない。反例ITFはApalacheで生成する。quintはTLCに -deadlock を渡すため、デッドロックは検査していない。
- poc_minimal は中央マスへの前進と同着だけを扱う。近接攻撃、すれ違い（辺の逆向き）、2マス移動、空くマスへの進入、領有、通行回数、道路、補給、経済、首都陥落、行動枠の予約、ターン進行は未検証（T01以降）。
- 初期HP2は競合後の部隊に相当する検証用の設定で、正本の初期値ではない。
- eventuallySettled は step 全体の弱公平性を前提とする。プレイヤーが実際に前進を選ぶことの保証ではない。時相性質はTLCだけで検査した。
- toolchain-smoke は導入確認用のカウンタで、ゲームのルールを表さない。
- TypeScriptの型検査・Vitest・fast-checkはこのスイートに含めない（npm run typecheck と npm test で確認する）。
