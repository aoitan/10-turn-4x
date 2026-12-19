## M14-A1 第3回再監査 · `m14` / `88b9695`

**Blocker 0 / Major 1 / Minor 1**

| 項目 | 判定 | 確認結果 |
|---|---|---|
| M14-A1-M1 可視イベント射影 | 解消 | 両APIは可視イベントだけの `readonly GameEvent[]` を返す。森2段階と平地1段階＋秘匿紋章の双方で、配列は3件、`seq` は `[0, 1, 2]`、JSONはバイト一致。コントローラーのカーソル対応、直近イベントとログの一致、相手向け文言の除去も確認した。 |
| M14-A1-M1 F6検査 | 一部解消 | `sightAfter` 内の部隊ごとに最終HPと合計回復量を照合し、`sourceKind` の残存と部隊ID順の違反を検出する。前回の改変3件と既存変異28件はすべて検出した。公開イベントに対する回復の位置に残件がある。 |
| M14-A1-M3 盤面到達性 | 解消維持 | 孤立盤面の拒否、海路で接続した盤面の受理、到達可能な陸マス数が不足する盤面の拒否を再確認した。 |
| M14-A1-M4 決定化 | 解消 | `Plain`・`Forest` 通行不能の再現は seed 1〜30すべてで `consistent: true`。合成入力で通行可能な陸特徴がなく航海可能な場合、タイル7は30/30で `Sea`。`Plain` が通行可能なケースは旧版と生成結果・乱数状態が30/30で一致した。 |
| F9 トレース | 確認済み | `f9_turnend` は1シード160本。保存済みトレースは全480本中320本が `f9_turnend`。`.qnt` と `f9-conformance.test.ts` に変更はない。 |

1. **Major · M14-A1-M1** — 回復2件を部隊ID順のまま `TurnAdvanced` の後ろへ移し、`seq` を振り直すと `f6EventLeaks` は `[]` を返す。通常イベント同士と回復同士の順序は検査するが、両者の相対位置を照合していない。期待する可視列で回復が占める位置も検査する必要がある。 [f6-replay-runner.ts:426](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f6-replay-runner.ts:426) · [f6-replay-runner.ts:536](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f6-replay-runner.ts:536)
2. **Minor** — コミット間の `git diff --check` が追加された末尾空行を検出した。 [core-m14-effects.test.ts:758](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-m14-effects.test.ts:758)

**独立確認**では `tsc --noEmit`、F6既存トレース100/100、F7固定Witness 5/5、凍結 `.qnt` 24本の `ae66c0d` とのSHA-256一致を確認した。ビルド、Vitest 3,459件、F9型検査・形式テスト12件、fresh MBT 2回とも37/37、F9変異18/18と基準11/11はオーケストレーターの実行結果を参照した。

Verdict: CHANGES_REQUIRED