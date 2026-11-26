# T04-fix3 完了報告：A01-reaudit2 残指摘 R2-01 の修正

- 実施日: 2026-11-26
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **R2-01 を修正**。最終確認コマンドはすべて終了コード0。`formal/**/*.qnt`・`src/**`・`docs/handoffs/audits/**`・`docs/handoffs/reports/latest-verification.md`・`tests/mbt/fixtures/witnesses/*.itf.json` は変更していない（形式検証スイートは再実行していない）

## 1. 修正内容

`scripts/f1-witness.mjs` の `actualEntries` で、命令の一次根拠を直前状態の予約 `prev.plots[player][prev.nextSlot - 1]` にした。さらに解決後の要約 `curr.commands[player]`（`lastCommands`）とも完全に一致することを必須にした。一致の条件は次の4つ。

- `command !== null`
- `plotCmd !== null`
- 部隊が一致する
- 経路が長さも全要素も一致する

判定は補助関数 `sameCommand` で行う。どちらかが欠けていたり食い違っていたりすれば、実進入として数えない。位置・生存・行き先の既存の判定はそのまま残した。

## 2. 変更ファイル

| ファイル | 変更 |
|---|---|
| `scripts/f1-witness.mjs` | `sameCommand` を追加。`actualEntries` が直前の `plots` と `lastCommands` の両方の一致を求める |
| `tests/unit/f1-witness.test.ts` | R2-01 の回帰テストを追加。W-02 の合成テストで `prev.plots` を正しく組むよう整備 |

## 3. 追加テスト（`tests/unit/f1-witness.test.ts` の W-02 ブロック）

| テスト | 内容 |
|---|---|
| `plotRemovedFixtureTest` | 固定 `W-02.itf.json` の index 1（T1枠1直前）で `plots.A[0]` だけを `NoCommand` にした負例を拒否する（A01-reaudit2 の再現ケース） |
| `plotRemovedSecondSlotFixtureTest` | 固定反例の index 2（枠2直前）で `plots.A[1]` を `NoCommand` にした負例を拒否する |
| `plotRemovedSecondSlotSceneTest` | 合成の場面で、枠2直前に予約がない（`NoCommand`）負例を拒否する |
| `plotMismatchFixtureTest` ×3 | 固定反例の枠1直前の `plots` が `lastCommands` と食い違う負例（経路が違う／部隊が違う／経路の長さが違う）を拒否する |
| `plotMismatchSceneTest` ×2 | 合成の場面で、枠2直前の `plots` と `lastCommands` が食い違う負例（経路が違う／部隊が違う）を拒否する |

### 既存の合成テストの整備

修正前の合成テストは、どの状態でも `plots` が空（`NoCommand`）だった。修正後のチェッカーでは、正例の `twoEntriesTest` が根拠のない進入として拒否されてしまう。そこで次のように整備した。

- `plotted`・`resolved` に、残りの予約を渡す引数 `plots` を追加した
- 枠1直前は `A: [Move(A1,[3]), Move(A0,[2])]`、枠1を解決した後は `A: [NoCommand, Move(A0,[2])]` とした
- 負例（`oneEntryTest`・`sameUnitTest`・`differentPlayersTest`・`differentTurnsTest`・`wrongDestinationTest`・`uncommandedTest`・`preSlotCopyIgnoredTest`・`forgedPushbackSceneTest`）にも、`lastCommands` と一致する予約を置いた。予約の不一致ではなく、それぞれが本来確かめる理由で拒否されるようにするためである

整備後の既存テストは、修正前のチェッカーでもすべて通った（下記 Red 実行の 69 passed）。

## 4. 実行ログ

### Red（修正前、テストだけを追加した状態）

```
npx vitest run tests/unit/f1-witness.test.ts
 × plotRemovedFixtureTest …（R2-01）
 × plotRemovedSecondSlotFixtureTest …（R2-01）
 × plotRemovedSecondSlotSceneTest …（R2-01）
 × plotMismatchFixtureTest … 経路が違う（固定反例）
 × plotMismatchFixtureTest … 部隊が違う（固定反例）
 × plotMismatchFixtureTest … 経路の長さが違う（固定反例）
 × plotMismatchSceneTest … 経路が違う
 × plotMismatchSceneTest … 部隊が違う
 Tests  8 failed | 69 passed (77)
```

### Green（修正後）

```
npx vitest run tests/unit/f1-witness.test.ts
 Tests  77 passed (77)
```

### 最終確認

`npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` → 終了コード 0

- `npm test`: Test Files 31 passed、Tests 1002 passed
- `npm run mbt:fresh`: Tests 273 passed
- `npm run build`: built 成功
