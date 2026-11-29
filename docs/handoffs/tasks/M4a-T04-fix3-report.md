# M4a-T04-fix3 完了報告

## 変更
- `scripts/run-m4a-quint-suite.mjs`（2 箇所のみ）
  - ステップ換算表「部隊（操作できる）」列: f4_two_turns を 4→2、f4_recruit を 4→2、f4_ten_turns を 4→0 に修正（実 TLA+ の PLOTTABLE に整合）。他の行は維持。
  - 制約節の P4-08 対象列挙に f4_combat_mbt を追加（「f4_main・f4_two_turns・f4_recruit・f4_mbt・f4_combat_mbt と Witness」）。
- `docs/handoffs/reports/m4a-verification.md`: `node scripts/run-m4a-quint-suite.mjs` による自動再生成のみ（手編集なし）。上記 4 箇所の反映を確認。

## 検証結果
- `node scripts/run-m4a-quint-suite.mjs`（直列実行）: exit 0、23/23 件が期待どおり（総合 PASS、所要 約4.5分）
- TMPDIR 内 SANY* 件数: 実行前 1118 件 / 実行後 1118 件、一覧の diff なし（新規増加 0 件）
- `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`: 全 14 本が再生成後の m4a-verification.md と一致
  - M1〜M3 の 12 本は m3-verification.md とも一致（不変）
  - formal/f4_domestic_combat.qnt = cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836
- `npm run typecheck && npm run quint:check && npm test && npm run build`: すべて exit 0（47 ファイル / 1503 テスト全 PASS）
- `tests/regressions/itf/`: `.gitkeep` のみ
- 変更禁止対象（formal/、src/、index.html、tests/）は変更なし

## 備考
- 負例（violation 期待）の TLC generated / distinct / 待ち件数は前回生成から変動している（workers 8 の並列探索で反例到達までの件数が非決定的なため）。判定・終了コードは全件期待どおり。成功系 4 件と Witness 8 件の件数は前回と同一。
