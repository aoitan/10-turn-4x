# M3-T04-fix2 完了報告

指示書: [M3-T04-fix2.md](M3-T04-fix2.md)。M3-A01 再監査1の4件（R01・R02・S04・S05）を是正した。

## 修正内容

| ID | 内容 | 変更ファイル |
|---|---|---|
| M3-A01-R01 | Tab で DOM フォーカスしたマスを Enter / Space・矢印 / WASD / QEZC の起点にした。フォーカスがなければ従来どおり cursorTile 起点（Esc 仕様を維持）。`focusedTileIdOf` を追加し、`applyBoardKey` に第4引数 `focusedTileId` を追加 | src/web/focus.ts, controller.ts, main.ts |
| M3-A01-R02 | 手番終了で首都陥落が成立する状態では「回復+1」と aria-label の回復予定を出さない。`evaluateCapitalFall` を使い、領有確定後の首都状態で判定（resolver の ①→③ と一致） | src/web/board.ts |
| S04 | TRACK_SNAPSHOT = false で無効になる範囲を P-02・P-09・P-11 ごとに実式どおり書き直し、propF0Transitions が代替する対象・しない対象を明記 | scripts/run-m3-quint-suite.mjs |
| S05 | F3 は首都陥落の機構を持つ（両首都陥落は Draw、通常の単一勢力 EndPlayerTurn からは到達しない）と訂正。W3-06 は WinnerA / VpVictory も許容し、純粋な VP 引き分けは tenTurnsVpDrawTest / w06Test と明記。Enter / Space の説明も更新 | docs/glossary.md, docs/m3-supply-economy-plan.md |

## 追加テスト（Red を先に確認してから実装）

- tests/unit/web-controller.test.ts
  - focusActivateTest
  - focusMoveTest
  - focusNullTest
  - focusedTileIdTest
- tests/unit/web-board.test.ts
  - capitalFallNoHealTest

Red 時の失敗は focusActivateTest・focusMoveTest・focusedTileIdTest・capitalFallNoHealTest の4件（focusNullTest は従来動作の回帰確認で最初から通る）。

## 検証結果

- node scripts/run-m3-quint-suite.mjs: 50/50 件が期待どおり（直列実行、m3-verification.md を自動更新）
- 12本の .qnt の SHA-256 は実行前後で一致し、formal 配下は無変更
- npm run typecheck / quint:check / test（1061 件）/ mbt:fresh（164 件）/ build: すべて exit 0
- tests/regressions/itf/ は .gitkeep のみ

## 制約・次回確認

- jsdom がないため、handleKeyDown 自体の実 DOM 統合テストは行っていない。DOM 依存部分を `focusedTileIdOf`（最小の型）と `applyBoardKey` に分離して単体で確かめた。実ブラウザでの Tab → Enter の目視確認は未実施。
