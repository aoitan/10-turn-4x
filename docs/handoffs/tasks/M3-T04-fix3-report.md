# M3-T04-fix3 実施報告（M3-A01 再監査2 残存 Minor 2件の是正）

- 指示書: docs/handoffs/tasks/M3-T04-fix3.md
- 実施者: Claude Code（Sonnet 5.5）
- 結果: S04・S05 を是正。検証はすべて exit 0。

## 1. S04（f0_mvp_ten_turns の写しなし説明）

- 修正: scripts/run-m3-quint-suite.mjs の「制約・未検証の範囲」。P-03・P-04・P-06・P-07・P-08 の箇条書きを個別に書き直し、末尾の propF0Transitions の説明段落も改めた。
- 照合した一次情報: formal/f0_mvp_integrated.qnt の各不変条件と propF0Transitions の式。
- 各項目の記載（有効な部分／無効になる部分／propF0Transitions の照合範囲）:
  - P-03: afterStay の tiles == la.preTiles が無効になる部分に入ることを明記。la.captured は参照しないと明記。
  - P-04: 通行増分・道路維持・la.roadBuilt が無効。道路・通行回数の操作ごとの変化は照合範囲外。
  - P-06: A 手番末と決着した B 手番末の両方が harvestAfterEnd、未決着の B 手番末が noHarvest であることを明記。
  - P-07: 手番末の増分は次状態の補給接続で区分した endIncome。endFirst は手番前の所有者が手番側と異なる未収穫陸マス、endStable は ownersAfterEnd 基準で endFirst を除いた集合（首都陥落時は空集合）と明記。
  - P-08: 手番内の HP 非増加だけを照合。手番末の回復対象・回復量は範囲外。
  - P-02・P-09・P-11 の説明は変更していない。
- m3-verification.md は手編集せず、スイート再実行で自動再生成した。

## 2. S05（W3-06 保存 ITF の記述）

- 確認: artifacts/m3-witnesses/W3-06.itf.json の states[20] は winner = Draw、victoryReason = VpVictory（turn 10、資金 A20・B20、21状態）。再生成版（スイート実行）も T10 Finished/Draw/VpVictory、資金 A20・B20。ITF ファイル自体は git 差分なし。
- 修正: docs/glossary.md（決着節の表）と docs/m3-supply-economy-plan.md（3.1 補足）。
  - w06 は Finished・VpVictory・上限ターンだけを要求し、Draw と勝者ありの双方を許容する。
  - 保存版・再生成版は Draw / VpVictory。ただし ITF は探索が返した経路で、将来の再生成で同じ勝者になるとは限らない。
  - Draw / VpVictory は tenTurnsVpDrawTest と w06Test、WinnerA / VpVictory の別経路は tenTurnsVpWinTest と w06WinTest で確かめる（各テストの存在を formal 配下で確認済み）。
- glossary.md の引き分け理由の対応表（131〜137行付近）は、W3-06 を10T 完全同点としており、新しい記述と矛盾しないため変更していない。

## 3. 検証結果

| 項目 | 結果 |
|---|---|
| node scripts/run-m3-quint-suite.mjs（直列） | 50/50 件が期待どおり（所要 24.5分） |
| formal 配下12本の SHA-256 | m3-verification.md と完全一致（差分0） |
| W3-06 states[20] | Draw / VpVictory |
| npm run typecheck && quint:check && test && mbt:fresh && build | exit 0 |
| tests/regressions/itf/ | .gitkeep のみ |

## 4. 変更しなかったもの

- formal 配下、src 配下、v0.2-m2-approved、v0.3-m2-approved、docs/spec/game-design-v0.2.md。

## 5. 補足（手順上の注意）

- 初回のスイート実行は、実行環境のバックグラウンド上限10分で打ち切られた。残った一時ディレクトリを削除し、上限のない独立プロセスで最初から直列に再実行した。報告の数値は再実行分のものである。
