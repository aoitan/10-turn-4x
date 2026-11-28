# M3-A01 独立監査レポート（Pass 2 / GPT-6 Luna）

## 判定

**PASS — Pass 2（項目5〜10）**。Blocker 0 / Major 0 / Minor 0 / Question 0。

指定された一次ソースと実装を照合し、項目5〜10で是正必須の不一致は見つからなかった。既存の `M3-A01-sol-report.md` は参照・変更していない。

## 項目別結果

### 5. RuleConfig 全19パラメータ

`src/core/ruleset.ts` は既存8項目とM3追加11項目を `RuleConfig`、`DEFAULT_RULE_CONFIG`、値域検証に含め、既定値の上書き結果を凍結する。コア実装では初期資金、道路閾値、移動・攻撃・行動枠、収入、回復、経済勝利条件、VP係数、撃破位置を設定経由で参照している。検索した範囲で規則値を別のロジック箇所へ直書きした伝播漏れはない。専用の設定伝播テストを含む対象テストも通過した。

### 6. コア純粋境界と7×7鏡映対称性

`src/core/` の実装にDOM/Web API、時刻、乱数、IO、Web層への依存は見つからなかった。`tests/unit/core-purity.test.ts` のソース走査を実行し、12件すべて通過した。

`grid7x7_hex` はodd-r 7行で `(r,c) → (6-r,c)` を用いる。地形、49マスの辺、首都（3/45）、初期領有、部隊配置は鏡映一致する。`isMirrorSymmetric` と既存テストは写像の全単射・辺・地形・首都・領有・部隊を検査し、別テストは陸38マスの到達性と片側回廊を塞いだ場合の代替到達路を検査する。鏡映写像がグラフ自己同型であることから、到達可能性も保存される。

### 7. M3スコープ

`docs/m3-supply-economy-plan.md` と `decision-log.md` §7 のM3境界を照合した。`src/core/`、`src/web/`、`index.html`、`package.json` の実装に、M4+の施設建設、徴兵、追加研究・技術伝播、地形戦闘バフ、クリティカル、長距離攻撃、初期3枠・資金ボーナス、霧、AI、BGM/SEの機能は見つからなかった。計画・仕様文書に将来機能が記載されていることは実装混入とは扱っていない。

### 8. Web UI・キーボード

DOM生成ソースと対応するDOM出力テストを確認した。4盤面すべてが固定width/heightなしの`viewBox` SVGを使い、CSSは幅100%・高さauto、900px以下で1列に切り替える。7×7は49マスを`role="button"`、`tabindex="0"`、`aria-label`付きで出力する。色以外に文字・記号・線種で接続/飛び地、収穫済み、道路/航路、回復予定を表す。両勢力の所持資金、接続/飛び地数、経済勝利進捗、撃破数、VP内訳もHUDに出る。

矢印/WASD/QEZC、Enter/Space、Escを入力処理に実装している。Escは選択を解除し、盤面タイルにフォーカスがあれば`blur()`で解放する。Esc後の再描画でフォーカスを戻さず、次のカーソル操作で盤面へ戻す。Finished後は操作をロックする。7×7を含む描画・HUD・キー・Esc・ロックのDOM/状態テストを実行して通過した。Chrome等での手動操作は今回行っていない。

### 9. 文言・用語集

`src/web/messages.ts` はGameEvent、VictoryReason、Winner、CommandRejectionReason、UIヒント、システムメッセージのswitchを`assertNever`で網羅する。拒否文言マップも`Record<CommandRejectionReason, string>`で全14理由を要求する。M3イベント3種、`EconomicVictory`/`VpVictory`/`Draw`、VP内訳は`docs/glossary.md`の用語・画面表記と一致している。messagesテストを含む対象テストは通過した。

### 10. 検証レポート整合性

`docs/handoffs/reports/m3-verification.md` の `formal/` 以下全12個の`.qnt` SHA-256を現在のファイルと照合し、すべて一致した。レポートは50/50 PASSと検査直列実行を記録し、ステップ換算表を備える。また `f0_mvp_main` の2T制約、`f0_mvp_ten_turns` のA0限定と未検査の遷移前後不変条件、F2 P-05のTLC検査が冪集合カット版であること、および距離witness版は過去検証であることを明示しており、制約を隠していない。`tests/regressions/itf/` は `.gitkeep` のみ。

## 検証ログ

- 実行: `vitest run tests/unit/web-board.test.ts tests/unit/web-focus.test.ts tests/unit/core-m3a-map-supply.test.ts tests/unit/core-m3c-ruleset-propagation.test.ts tests/unit/messages.test.ts` — 5ファイル、120 tests PASS。
- 実行: `vitest run tests/unit/core-purity.test.ts` — 1ファイル、12 tests PASS。
- 実行: `vitest run tests/unit/web-keyboard.test.ts tests/unit/web-controller.test.ts` — 2ファイル、72 tests PASS。
- 合計: 8ファイル、204 tests PASS。
- `formal/` 以下`.qnt` 12ファイルのSHA-256照合 — 12/12一致。
- `tests/regressions/itf/` — `.gitkeep`のみ。
- Apalache/TLCは起動していない。ポーリングループも使用していない。

## 未検証範囲

Chrome等での実ブラウザ操作、端末ごとの実表示・人手による操作確認、全体のtypecheck/build、50件の形式検証スイート再実行は今回のPass 2では実施していない。DOM生成と対象ユニットテストによる確認、および保存済み検証レポートの一次ソース照合に範囲を限定した。
