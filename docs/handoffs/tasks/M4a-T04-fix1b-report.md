# M4a-T04-fix1b 実施レポート（監査 Pass 1 UI 指摘 S01・S02・S04）

## 変更概要

| 指摘 | 対応 |
| --- | --- |
| S01 | index.html の outline:none を撤去し、focus-visible で紫の太い破線枠を表示。main.ts で boardEl の focusin を監視し、Tab で入ったマスへ cursorTile を同期して再描画後に同じマスへ DOM フォーカスを戻す。クリック由来のフォーカス（pointerdown〜click）は同期せず、クリック対象要素の差し替えを避ける。Esc 後も cursorTile は保持し、次の focusin で再同期する。 |
| S02 | CELL を 120 から 160 に拡大し、全行を 12 単位（名前行のみ 11）・行間 18 に再配置。カーソル/歩/攻/募の印は専用の1行に集約。部隊記号は文字と分離。SVG に min-width（viewBox幅×0.9 px）を付け、#board を overflow:auto にして max-height を撤廃。#tile-detail（14px）を盤面直下に追加し describeTileDetail で render 毎に更新。 |
| S04 | runButtonAction を追加。ボタン操作後に操作元が disabled になる場合、pickFocusFallback の優先順（他の施設ボタン→徴兵→手番終了→カーソルマス→最初からやり直す）でフォーカスを移し、BODY に落とさない。選択解除と手番終了はカーソルマス優先。 |

実装ファイル: index.html, src/web/board.ts, src/web/controller.ts（setCursorTile / describeTileDetail）, src/web/focus.ts（cursorTileForFocusIn / pickFocusFallback）, src/web/main.ts。

## 追加テスト一覧

tests/unit/web-board.test.ts
- strictRowGapTest（全部入りマスの文字ボックス fontSize×1.35 で非重複・最小フォント 11 以上）
- allTilesNoOverlapTest（7×7 全49マス × 4状態で非重複・六角形内包）
- seaUnitNoOverlapTest（航路ありの海マス＋部隊）
- minWidthTest（最小表示幅と 10px 以上の文字）
- 既存 noOverlapNoOverflowTest / allTilesFitTest も厳格ボックス（高さ 1.35 倍、隙間余裕）に強化

tests/unit/web-controller.test.ts
- setCursorTileTest / focusedEnterTest / tileDetailBasicTest / tileDetailVariantsTest

tests/unit/web-focus.test.ts
- focusSyncCursorTest / focusEnterActsOnFocusedTest / focusSameTileNoRenderTest / focusPointerSkipTest / escapeKeepsCursorThenTabResyncTest
- focusFallbackBuildTest / focusFallbackRecruitTest / focusFallbackDeselectTest / focusFallbackNeverBodyTest / focusFallbackStateTest

## 検証結果

- 変更範囲: formal/, src/core/, M1〜M3 の .qnt, M4a-T04-fix1a-report.md, m4a-verification.md は未変更（git status で確認）。
- npm run typecheck: exit 0
- npm test: 47 ファイル / 1493 テスト全 PASS（初回に formal-jvm-tmpdir の Apalache 起動テストが並列負荷で 5 秒タイムアウトしたが、単独実行と再実行で PASS。本修正とは無関係）
- npm run build: exit 0
- tests/regressions/itf/: .gitkeep のみ

## 制約・次回確認

- 環境に jsdom がなく、依存追加も避けたため、「DOM テスト」はフェイク DOM（再描画で要素が差し替わりフォーカスを失う挙動を模擬）で main.ts と同じ純粋関数を通して検証した。実ブラウザでの Tab 移動の見た目、クリックが focusin 同期に邪魔されないこと、ボタン無効化後の activeElement は未確認。次回、実ブラウザで確認する。
- 盤面が大きくなった（7×7 で約 1200 単位幅）ため、デスクトップの 3fr 列でも横スクロールが出る場合がある。
