## M14-A1 第4回再監査 · `m14` / `64a9a9c`

- **M14-A1-M1 解消。** `f6EventLeaks` は、部隊ごとの可視な最終回復の元添字を昇順で `healOrigIndices` に格納し、`kept` の相手回復枠に `healOrigIndices[healCursor++]` を割り当てる。Nodeで直接確認し、回復2件を部隊ID順のまま `TurnAdvanced` の後ろ、または先行する可視イベントの前へ移して `seq` を振り直すと、いずれも順序違反を検出した。間に `PlayerTurnEnded` がある回復枠を保ち、`sortedUnitIds` 順に回復を入れ替えた列は指摘0件だった。 [f6-replay-runner.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f6-replay-runner.ts:421) · [f6-model.test.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f6-model.test.ts:390)
- **F6 回帰なし。** 保存済みMBTトレース144本とWitness 12本を全ステップ照合し、不一致0件。既存変異28件すべてを期待どおりの根拠で検出した。
- **末尾空行の指摘は解消。** 末尾の空行が削除され、`git diff --check` は `88b9695..64a9a9c` と `1e253d5..64a9a9c` の両方で指摘0件だった。 [core-m14-effects.test.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-m14-effects.test.ts:757)

オーケストレーターの同一HEADでの確認では、型検査・ビルド成功、Vitest 104ファイル／3,460件通過、F9 fresh MBT 480トレースで37/37通過。本監査は読み取り専用で実施した。

**Blocker 0 / Major 0 / Minor 0**

Verdict: APPROVE