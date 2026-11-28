# M3-T04-fix4 実施報告（M3-A01 再監査3 残存 Minor 1件 S04 の是正）

- 指示書: docs/handoffs/tasks/M3-T04-fix4.md
- 実施者: Claude Code（Sonnet 5.5）
- 結果: S04 の残存3点（P-02・P-09・P-11）を補記。検証はすべて exit 0。

## 1. S04 の補記

- 修正: scripts/run-m3-quint-suite.mjs の「制約・未検証の範囲」（P-02・P-09・P-11 の3行）。
- 照合した一次情報: formal/f0_mvp_integrated.qnt の invF0_P02_SlotsAndMp、invF0_P09_VictoryAndVp、invF0_P11_FinishedFrozen の実式。
- 補記内容:
  - P-02: 手番外・決着後に加え、死亡部隊（not(isAlive(u))、手番側の部隊を含む）でも MP が 0、actedThisTurn と hasMovedThisTurn が偽、visitedThisTurn が空になる条件が有効。
  - P-09: 進行中は首都未陥落（status == Playing implies capW == NoWinner）が有効。
  - P-11: 決着時の整合に加え、進行中（else 節）の frozen == Set() かつ phase == PlayerTurn が有効。
- P-03・P-04・P-06・P-07・P-08 と末尾段落は変更していない。
- m3-verification.md は手編集せず、スイート再実行で自動再生成した。

## 2. 検証結果

| 項目 | 結果 |
|---|---|
| node scripts/run-m3-quint-suite.mjs（直列、別ログ出力） | 50/50 件が期待どおり（exit 0） |
| formal 配下12本の SHA-256 | m3-verification.md と完全一致（12本とも1件ずつ） |
| formal・src の差分 | なし |
| npm run typecheck && quint:check && test && mbt:fresh && build | exit 0 |
| tests/regressions/itf/ | .gitkeep のみ |

## 3. 変更しなかったもの

- formal 配下、src 配下、v0.2-m2-approved、v0.3-m2-approved、docs/spec/game-design-v0.2.md。
