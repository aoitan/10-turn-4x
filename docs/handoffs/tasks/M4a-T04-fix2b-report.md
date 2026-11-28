# M4a-T04-fix2b 完了報告

## 変更
- `src/web/focus.ts`: `PointerFocusGuard`（pointerdown で抑止、click / pointercancel / window blur / keydown で解除、pointerup はマイクロタスク後に解除し、その間の新しい pointerdown は解除しない）と、最小スクロール量を返す `computeScrollToReveal` を追加。
- `src/web/main.ts`: `pointerDriven` を `PointerFocusGuard` に置換し、window の pointerup / pointercancel / blur と `handleKeyDown` 入口で解除。`focusAndRevealTile` / `focusAndRevealButton` を追加し、handleKeyDown・runButtonAction・focusin・setApp の4箇所で使用。Esc の blur 仕様は維持。
- `tests/unit/formal-jvm-tmpdir.test.ts`: fakeJavaDir の偽 java を、READY 行より前に `trap 'exit 143' TERM`、末尾を `exec sleep 60 >/dev/null 2>&1` に変更。

## 追加・更新テスト
- web-focus.test.ts（追加）: pointerClickGuardTest / pointerOutsideReleaseTest / pointerCancelBlurKeyDownTest / pointerNewDownTest / computeScrollToReveal の6ケース（可視・左・右・上・下・負にならない）
- formal-jvm-tmpdir.test.ts（更新）: fakeJavaDir スクリプトのレース解消

## 検証結果
- formal-jvm-tmpdir.test.ts を5回連続実行: 全回 PASS（各約0.2〜0.4秒）
- npm run typecheck: exit 0
- npm test: 47ファイル / 1503テスト 全PASS
- npm run build: exit 0
- tests/regressions/itf/: `.gitkeep` のみ
- 禁止対象（formal/, scripts/, src/core/, M1〜M3 の .qnt, m4a-verification.md）は変更なし

## 未確認
- 実ブラウザ（1280×720 / 390×844）でのスクロール追従は未確認。単体テストは純粋関数のみ。
- pointerup のマイクロタスクは click より前に走る（click は別タスク）。focusin は pointerdown 直後に起きるため抑止は保たれる。
