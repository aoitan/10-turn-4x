# M7b-fix1 実装報告

指示書: [M7b-fix1.md](M7b-fix1.md)。監査: [M7b-A01-sol-report.md](../audits/M7b-A01-sol-report.md)。

メモ: 依頼文にあった `doc/development_workflow.md` はリポジトリに存在しなかった。指示書の TDD（Red → Green）に従った。

## 変更ファイル

| 指摘 | ファイル | 内容 |
|---|---|---|
| Major 1 | scripts/balance-research/lib/cell.ts | track 時の createInitialState に preset を渡す |
| Major 2 | src/sim/report.ts | activeGroups から baseline 除外を撤廃 |
| Major 3 | src/sim/sweep.ts, src/sim/cli.ts, src/sim/report.ts | variantsPath を保持し、再現コマンドに実パスを出す。出所は ID 一致だけで判定しない |
| Minor 4 | src/sim/report.ts | 霧なし注記を fogOffCount で動的生成。baseline 行がない表は「baseline 行なし」と表示 |
| Minor 5 | src/core/ruleset.ts, tests/unit/core-round-end-flags.test.ts | undefined は省略扱いと JSDoc に明記し、非 boolean 6 種の RangeError を明示テスト |
| Minor 6 | scripts/balance-research/boards-symmetry.ts, README.md | 先頭に「情報前提: 該当なし」を出力・明記 |
| テスト | tests/unit/sim-m7b-research-import.test.ts | M7b-fix1 の 6 テストを追加 |

## Red（実装前）

`npx vitest run tests/unit/sim-m7b-research-import.test.ts tests/unit/core-round-end-flags.test.ts --reporter=dot`
→ `Tests  6 failed | 55 passed (61)`（Major 1・2・3、Minor 4、Minor 4/CLI、Minor 6 が失敗）。
Minor 5 の追加テストは、既存挙動（undefined は省略扱い）を明文化するものなので Red にならず通過した。

## Green（実装後）

同コマンド → `Tests  61 passed (61)`。

## スモーク

| コマンド | 結果 |
|---|---|
| node scripts/balance-research/boards-symmetry.ts | 先頭行「情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）」 |
| JOBS=2 node scripts/balance-research/midboard-sweep.ts 1 | exit 0 |
| JOBS=2 node scripts/balance-research/midboard-resource-science.ts 1 | exit 0 |
| npm run sim:balance -- --board grid6x6_hex --variants <一時JSON> --mcts-games 1 --noisy-games 4 --iterations 20 | exit 0 |

sim:balance の確認結果（一時 JSON は econ-treasury-48 / group baseline / fogEnabled false と sol-other / group sol）:

- 「## 比較表: baseline」「## 比較表: sol」の両方が出た。
- 再現コマンド: `npm run sim:balance -- --board grid6x6_hex --variants /tmp/m7bfix1/v.json --variant econ-treasury-48 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 20 --rollout-steps 48`
- 冒頭注記は「今回は fogEnabled=false の 1 条件に適用」。「該当しない」は出ず、observation_only_fog_off の表は「（この情報前提には baseline 行なし）。」と表示。

## 全体検証

| コマンド | 結果 |
|---|---|
| npm run typecheck | exit 0 |
| npm run build | exit 0（24 modules transformed） |
| npx vitest run tests/unit --reporter=dot | Test Files 65 passed (65) / Tests 1891 passed (1891) |

- artifacts/v3-witnesses/ は作業ツリーに存在する状態で実行した（上記 1891 件はその状態の件数。ディレクトリなしでの再計測はしていない）。
- git diff --name-only v0.7-m7a-approved..HEAD を formal/・src/web/・tests/mbt/・index.html・src/core/types.ts・src/core/map-graph.ts で絞ると 0 件。
- tests/regressions/itf/ は .gitkeep のみ。
- ../10-turn-4x-balance-research と Vite（PID 73394 / port 5173）には触れていない。

## 後片付け

作成した一時ファイル（/tmp/m7bfix1/、/tmp/m1.out、/tmp/m2.out）は削除済み。
