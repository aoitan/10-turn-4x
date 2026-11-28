# M4a-T04-fix2a 実施レポート（S05 F4探索範囲コメント整合 ＋ formal-jvm-tmpdir 安定化 ＋ 形式検証再生成）

## 変更概要

| 対象 | 対応 |
| --- | --- |
| M4a-A01-S05（formal/f4_domestic_combat.qnt 483 行目） | f4_machine の PLOTTABLE コメントを「10T の縮約 f4_ten_turns では空集合 Set()、f4_two_turns・f4_recruit・Witness では一部だけ」に訂正（実装 f4_ten_turns の PLOTTABLE = Set() と一致）。 |
| M4a-A01-S05（formal/f4_domestic_combat.qnt 1625〜1629 行目） | f4_main コメントの 1T 網羅列挙から「異種重ね置き」を削除。移動前建設は 1 部隊 1 手番 1 回のため、同一マスへの異種重ね置きと占領時の防衛施設破壊は 1T で完結せず、W4-02・W4-03 と複数ターンの検査（f4_two_turns など）で確認する旨を 2 行追記。 |
| tests/unit/formal-jvm-tmpdir.test.ts | apalacheServerUsesSessionTmpTest の第 3 引数にタイムアウト 15_000 を設定。 |
| docs/handoffs/reports/m4a-verification.md | node scripts/run-m4a-quint-suite.mjs による自動再生成（手編集なし）。 |

formal/f4_domestic_combat.qnt の差分はコメント行だけで、ロジック・型・不変条件・時相性質・インスタンス値は変えていない（git diff で確認）。M1〜M3 の 12 本の .qnt と src/ は変更していない。

## 追加・更新テスト一覧

- tests/unit/formal-jvm-tmpdir.test.ts: apalacheServerUsesSessionTmpTest（タイムアウトを 5000ms から 15000ms に変更。検査内容は変更なし）
- 追加テストなし

## 検証結果（直列実行）

1. OS の TMPDIR（/var/folders/sr/gyjtnpgs6lb8wc87qsm0jzp00000gn/T）の SANY* 件数: スイート実行前 1118 件、実行後 1118 件。一覧の差分で新しく増えたものは 0 件。全チェック実行後も 1118 件。
2. node scripts/run-m4a-quint-suite.mjs: exit 0、「23/23 件が期待どおり」（実時間 5 分 14 秒）。docs/handoffs/reports/m4a-verification.md が自動更新された（26 行置換）。
   - m4a-verification.md の SHA-256: 更新前 18f20a67caeb93be2d8e2d9d3f2e88dcf8f8977d5b857999c1574a77c99eab47、更新後 affd84f4201e8c4a118cbacf8227112e0abd1a83f3a43c21cdf5a4215daa5f42
3. shasum -a 256 formal/*.qnt formal/witnesses/*.qnt: M1〜M3 の 12 本は m3-verification.md と一致、全 14 本は新しい m4a-verification.md と一致。
   - formal/f4_domestic_combat.qnt（更新後）: cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836
   - formal/witnesses/f4_witnesses.qnt（変更なし）: 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff
4. npm run typecheck && npm run quint:check && npm test && npm run mbt:f4:fresh && npm run build: 2 回目の実行で exit 0。
   - quint:check: 26 グループ、合計 252 passing
   - npm test: 47 ファイル、1493 テストすべて PASS
   - mbt:f4:fresh: 1 ファイル、204 テストすべて PASS
   - build: 成功
5. ls -la tests/regressions/itf/: .gitkeep だけ。

## 未解決：apalacheServerUsesSessionTmpTest がまれに失敗する原因

1 回目の一括実行では、npm test の apalacheServerUsesSessionTmpTest が 15000ms でタイムアウトした（1 件失敗・1492 件 PASS）。その後 npx vitest run を 3 回続けて実行するとすべて PASS し、一括実行の 2 回目も exit 0 だった。

原因（再現で確認済み）: 偽の java は、準備完了の行を出した後に sleep 60 & と trap を設置する。準備完了の行を受けた直後、trap の設置前に SIGTERM が届くと、bash は既定の動作で終了する。しかし、孤児になった sleep 60 が標準出力のパイプを持ち続けるため、close イベントが約 60 秒後まで来ない。同じ構成の最小スクリプトを、準備完了の行の直後に SIGTERM で止める実験では、exit は 301ms、close は 60307ms だった。

このため、タイムアウトを延ばしても並列負荷の高い場面では失敗が残る（15000ms ちょうどで失敗したのはこの競合による）。指示書の範囲（タイムアウト値の変更）を超えるため、今回は修正していない。次の修正候補は、偽の java 内で trap を準備完了の行より前に設置するか、sleep の標準出力・標準エラーを /dev/null に向けること（テストのフィクスチャだけの変更）。この判断はプライマリエージェントに戻す。
