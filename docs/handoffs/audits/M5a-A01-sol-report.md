# M5a-A01 Pass 1 品質監査（GPT-6.2 Sol）

**Pass 1 の判定は REQUEST_CHANGES。** 未探索マスの敵部隊から徴兵直後の状態が分かる。視界外の敵に対する射撃ログが防衛施設を明示する。390×844 のタッチ入力では、カーソルのないマスへの初回タップで選択・移動が実行されない。決着後の履歴公開にも用語集との不一致がある。統合判定は Pass 2 と照合して別途行う。

- 実施日 2026-12-04（JST）。対象は `git archive HEAD` の `e3dffefa4b54c425706c89cc0cd5c922470a92ac`。ブリーフの実装基準 `096228790421e60997d406f246365a34e0a0e58f` との差分はブリーフの追加だけ。
- リポジトリ外の一時コピーで、既設のロック済み依存と `.tools` をコピーして実行した。macOS arm64、Node 24.19.0、npm 12.0.2、Quint 0.34.0、Temurin 21.0.13.1、Apalache 0.62.4、TLC 2026.12.03.175112、Vitest 5.1.1、Vite 8.3.8、Google Chrome 158.0.8127.89。
- 判定根拠は [監査ブリーフ](M5a-A01-audit-brief.md)、[計画](../../m5a-hybrid-fog-plan.md)、[決定ログ §10](../../decisions/decision-log.md)、[F6 原本](../../../formal/f6_hybrid_fog.qnt)、[Witness 原本](../../../formal/witnesses/f6_witnesses.qnt)、TS 実行結果、実 Chrome DOM。既存検証レポートはハッシュの照合先として使用した。

## 指摘

### S01 · Major · 1 歩外の未探索マスで敵部隊の徴兵直後フラグが見える

- 根拠は [M5a-03](../../decisions/decision-log.md#L186) の位置・HP のみという境界。[T02a タスク](../tasks/M5a-T02a-core-observation-fog.md#L48) は `ObservedUnit` にフラグを定義しているが、同タスクの検査項目 [103 行](../tasks/M5a-T02a-core-observation-fog.md#L103) でも未探索マス上の敵の開示を位置・HP に限定している。F6 の [`F6ObservedUnit`](../../../formal/f6_hybrid_fog.qnt#L59) は `seen / pos / hp`。
- 再現は 4×5 で A1 を #8 に置き、B に資金を与え、A が手番終了。B が #19 に実際に徴兵し、B2（HP 4）を出す。霧 ON の A 視点で #19 は `Unexplored` のまま、SVG に「新・行動済」、詳細に「今ターン徴兵」が出る。3 ビューポートで再現し、A のイベント・ログには徴兵が出なかった。TS で B2 の位置・HP を固定して `newlyRecruited` だけ反転すると A の観測 JSON が変わった。
- [観測射影](../../../src/core/observation.ts#L297) が生のフラグを返し、[マーカー](../../../src/web/board.ts#L236) と [詳細](../../../src/web/controller.ts#L335) が表示する。[MBT の照合](../../../tests/mbt/f6-state-projection.ts#L215) はフラグが内部状態と同じことを確認してから比較結果を `seen / pos / hp` に正規化するため、この開示境界を検出しない。
- 最小修正は霧 ON・進行中・視界外の敵ユニットのフラグを射影で伏せ、マーカーと詳細をその射影に揃えること。位置・HP が同じ対で TS 観測と Chrome DOM の一致を回帰検査する。

### S02 · Major · 390×844 のタッチ入力で選択・移動の初回タップが消える

- 通常の `/`、4×5、霧 ON、開始時カーソル #5 で再現。タッチ入力を有効にした実 Chrome で #10 を一度タップするとカーソルだけ #10 へ移り、A1 は未選択。再タップで選択される。#11 も一度目は A1 が #10 に残り、再タップで #11 へ移る。同じ盤でマウスクリックとキーボードの Enter は一度で操作できる。
- タッチ時の実イベント順は `pointerup → touchend → mousedown → focusin → mouseup` で `click` が届かない。[`pointerUp`](../../../src/web/focus.ts#L128) がマイクロタスクで抑止を解除した後、[`focusin`](../../../src/web/main.ts#L250) が SVG を作り直す。[P2-UI-LAYOUT](../../decisions/open-questions.md#L48) で保留したものは操作メニューの距離、スクロール戻り、徴兵ボタンの表記。今回は選択・移動が発火しないため判定対象とした。
- 最小修正はタッチ由来の互換マウスイベントで `focusin` が来ても、クリック決定まで盤面を差し替えないこと。盤外リリース・キャンセル・キーボードフォーカスも引き続き処理し、390 幅の実 Chromium タッチ入力で 1 タップずつ検査する。

### S03 · Major · 視界外への射撃ログが敵の防衛施設を明示する

- 4×5 の A0@#5 に戦闘技術を与え、1 歩外の未探索 #2 に B1 を配置。標的の平地・施設なしと、森・防衛施設ありの両ケースで事前の A 観測 JSON は同じ。実 Chrome の両ケースで `射(?)` を確認した後に発射すると、前者は「先制ダメージ2」「反撃なし」、後者は「先制ダメージ1（防衛施設-1）」「長距離反撃ダメージ2」。3 サイズで再現した。
- [イベントフィルタ](../../../src/core/observation.ts#L378) は自軍の交戦イベントをそのまま通し、[ログ整形](../../../src/web/messages.ts#L279) が視界外の補正内訳を明示する。[T04 報告の残る制約](../tasks/M5a-T04-report.md#2-情報漏洩ゼロの担保) に記載済みの制約で、今回の Chrome 実測でも確認した。攻撃の結果自体からの推測に加えて、施設名がテキストで確定する。
- 最小修正は交戦結果の HP・成否を保持しつつ、視界外の補正の名称と数値を閲覧者別投影で伏せること。反撃そのものを公開する扱いは仕様で確定する。

### S04 · Minor · 決着後も A/B 視点から過去の秘匿ログを読めない

- 4×5 の B 手番で相手首都 #14 に経済施設を建てた後、A が中世を解禁して科学勝利。1440×1000 の A 視点で 20 マス、両経済、VP 内訳の全公開は確認できたが、過去の B の経済施設建設ログは出なかった。God に切り替えると表示された。
- [用語集](../../glossary.md#L289) は決着後にどの視点でも全ログを読めるとする。[実装](../../../src/web/controller.ts#L407) は決着後も各項目の作成時の `visibleTo` を適用する。最小修正は `Finished` を `visibleLog` の全件返却条件に加え、決着前に作られた相手の秘匿ログを含む回帰テストを置くこと。

## 形式モデル・F6・Witness・MBT

`formal/` の全 18 本を SHA-256 で測定し、元の作業ツリー、`HEAD` の blob、[M5a の照合表](../reports/m5a-verification.md) とすべて一致した。既存 16 本は `492dbe3` の blob と [M4b の照合表](../reports/m4b-verification.md) にも一致した。

| ファイル | 実測 SHA-256 | 検証レポートの照合先 |
|---|---|---|
| `formal/f0_mvp_integrated.qnt` | `e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1` | M4b・M5a |
| `formal/f1_turn_movement.qnt` | `3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132` | M4b・M5a |
| `formal/f1_turn_types.qnt` | `2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c` | M4b・M5a |
| `formal/f1_turn_types_tests.qnt` | `cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c` | M4b・M5a |
| `formal/f2_road_supply.qnt` | `8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db` | M4b・M5a |
| `formal/f3_economy_turn.qnt` | `eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e` | M4b・M5a |
| `formal/f4_domestic_combat.qnt` | `cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836` | M4b・M5a |
| `formal/f5_tech_ranged.qnt` | `7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe` | M4b・M5a |
| `formal/f6_hybrid_fog.qnt` | `9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f` | M5a |
| `formal/poc_minimal.qnt` | `10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49` | M4b・M5a |
| `formal/toolchain-smoke.qnt` | `6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b` | M4b・M5a |
| `formal/witnesses/f0_witnesses.qnt` | `9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008` | M4b・M5a |
| `formal/witnesses/f1_turn_witnesses.qnt` | `ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c` | M4b・M5a |
| `formal/witnesses/f2_witnesses.qnt` | `484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a` | M4b・M5a |
| `formal/witnesses/f3_witnesses.qnt` | `cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb` | M4b・M5a |
| `formal/witnesses/f4_witnesses.qnt` | `0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff` | M4b・M5a |
| `formal/witnesses/f5_witnesses.qnt` | `dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95` | M4b・M5a |
| `formal/witnesses/f6_witnesses.qnt` | `76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909` | M5a |

| コマンド | 実測結果 |
|---|---|
| `npm run formal:typecheck:f6` | 終了 0。F6 本体と Witness の 2 本 |
| `npm run formal:test:f6` | 終了 0。14 main、30 run テスト。Witness の対照を含む |
| `npm run formal:simulate:f6` | 終了 0。`f6_mbt`、seed 1、20 サンプル・最大 50 ステップ、`allInvariants` 違反 0。出力 ITF は 51 状態 |
| `node scripts/run-m5a-quint-suite.mjs f6-tlc- f6-witness-` | 終了 0。21/21 件が期待どおり（全探索6、意図的違反9、Witness6）。14 分 5 秒 |
| `npm run mbt:f6:fresh` | 終了 0。Vitest 196/196 件合格。固定・新規と補完・Witness を再生、27/27 種の注入ミュータントを検出 |

ブリーフの性質名は原本の main・run テストに対応づけた。基本視界・1 歩外・科学勝利・VP 決着は `f6_mbt` の `visibilityRulesTest` / `initialFogTest` / `unitSightTest` / `finishRevealTest` / `turnLimitRevealTest`。再暗転・射程・経済・徴兵不発・霧なしは `f6_fog_redark` / `f6_fog_ranged` / `f6_fog_economy` / `f6_fog_misfire` / `f6_no_fog` とそれぞれの run テスト・TLC。TLC の正例は `allInvariants` と `propF6Transitions` を対象とし、負例は各不変条件または時相性質を独立に検査した。

| TLC ケース | 終了コード | 生成 / distinct / 深さ / 残り |
|---|---:|---|
| `fog-move` | 0 | 2947 / 2119 / 14 / 0 |
| `fog-redark` | 0 | 78236 / 56219 / 20 / 0 |
| `fog-ranged` | 0 | 38209 / 23596 / 16 / 0 |
| `fog-economy` | 0 | 10006 / 4401 / 13 / 0 |
| `fog-misfire` | 0 | 744 / 481 / 22 / 0 |
| `no-fog` | 0 | 38209 / 23596 / 16 / 0 |
| `neg-pass-reveals-p04` | 12 | 2 / 2 / 2 / 0 |
| `neg-pass-reveals-temporal` | 13 | 2 / 2 / 2 / 0 |
| `neg-leaks-snapshot-temporal` | 13 | 11 / 10 / 4 / 0 |
| `neg-leaks-hidden-unit-p05` | 12 | 2 / 2 / 2 / 0 |
| `neg-leaks-hidden-unit-temporal` | 13 | 2 / 2 / 2 / 0 |
| `neg-leaks-economy-p06` | 12 | 2 / 2 / 2 / 0 |
| `neg-leaks-economy-temporal` | 13 | 2 / 2 / 2 / 0 |
| `neg-stays-hidden-p08` | 12 | 237 / 217 / 9 / 121 |
| `neg-stays-hidden-temporal` | 13 | 254 / 234 / 9 / 132 |

Witness は否定述語の反例（TLC 終了 12）を独立チェッカーで検証し、ITF へ変換した。次表の状態数は初期状態を含む。

| Witness | 確認事象 | 状態数 | 生成 ITF の SHA-256 |
|---|---|---:|---|
| W6-01 | 通過中の非公開と手番終了時の周囲公開 | 4 | `caab8a1b0244db20816bd07a51e64dc7d5510276fa2c650d38d5ddcf5ec3e141` |
| W6-02 | 再暗転、敵の占領を伏せた記憶、再視認時の更新 | 13 | `8292a08c104e50117f7bb647693ec514e82f90c7120814dfcd8b813fcafa5c46` |
| W6-03 | 未探索上の1歩外敵、長距離攻撃との整合、離脱 | 8 | `aaaeaf4733be0c8cb0ddae7d6ad2812a9ac59b31b5647451d23baea045873482` |
| W6-04 | 追加研究・技術解禁時の F6 観測の不変 | 3 | `b58243e072a8ed70790fd4f2af9e037fd65d70d3a9dedc962694f0b97288857b` |
| W6-05 | 科学勝利時の全公開 | 8 | `e89345dfad9800f855affe6830e2c75cfae28e24441482f0ed630655b51915a8` |
| W6-06 | 霧 OFF の進行中の全公開 | 2 | `d119bcaa53a0ed7a71c50767e2f9371ed5da6a87d569b45a834cbfd5aba23491` |

再生成した ITF は元の固定フィクスチャと 6/6 本が SHA-256 一致した。全件で再生と独立チェッカーの検査に合格した。

MBT は固定 seed 20261203、新規 seed 1982008507、補完 seed 20261204。下表は追加確認で各 ITF を再生して得た実数。必須事象は 26/26。ミュータントは27種すべて、想定した差分を含む不一致で停止し、既存 Vitest で回帰 ITF と差分 JSON の出力も確認した。

| トレース集合 | 本数 | 比較状態数 | 遷移数 |
|---|---:|---:|---:|
| 固定 | 50 | 2550 | 2500 |
| 新規 | 50 | 2550 | 2500 |
| 補完（台本4・探索30・霧なし10） | 44 | 2244 | 2200 |
| 固定 Witness | 6 | 38 | 32 |
| 再生成 Witness | 6 | 38 | 32 |

ADR-M5a-01 の複合経路は [補完モデルの compositeStep](../../../tests/mbt/models/f6_fog_mbt.qnt#L119) の実トレースを再生した。T1 の A は徴兵不発→通常の追加研究→戦闘→航海、B は徴兵不発→ファンブルの追加研究→戦闘→内政。同一手番内の各イベントについて相手側の非公開フィールドに差がなく、T2 の A の中世解禁で科学勝利・全公開となった。F6 の正規化観測は同一だった。TS の公開項目 `techs`・`techFirstUnlockedTurn` は解禁時に仕様どおり更新された。W6-04 の対象は追加研究・解禁時に F6 観測が不変であること。

TLC の全探索は目的別の有限インスタンス。複合経路は台本付き MBT とシミュレーションで確認した。27 種の結果は注入した変異に対するもので、S01〜S04 はその検査集合の外にある。

## TypeScript コアの独立検査

隔離コピーに一時スクリプトを置き、Node で公開エンジン入口を呼んだ。以下の比較は全件通過した。既存の M5a コア・性質・Web 単体テストも別に実行し、4 ファイル 76 件が合格した。

| 境界 | 独立実測 |
|---|---|
| 初期視界と通過 | 7×7 の両陣営について、自領陸と未移動生存部隊の集合を隣接展開した期待値に一致。双方から相手首都を初期に探索済みとして観測。A1 の #2→#8→#7 で #7 が `Visible`、#14 が `Unexplored`、手番終了で #14 が `Visible` |
| 再暗転 | #14 の記憶と施設配列が凍結されていることを確認。退去・領有解除で再暗転させ、B 領有・防衛施設・通行3・道路へ真状態を改変しても記憶と A の全観測 JSON が同一。A1 が #7 に再接近すると #14 が最新状態に更新 |
| 敵視認 | A の視界から 1 歩外の #0 に置いた B1 の位置・HP は観測され、地形は `null`。2 歩以上外の #14 と HP 0 では B1 は不在。Combat 解禁済み・歩行前の A1 から #0 への実射撃が成立。徴兵直後フラグの開示は S01 |
| 経済・非干渉 | B 手番に資金・科学・接続・遺跡数・残り枠・最大枠を直接変更した対で A の JSON はバイト同一。実際の B の #45 建設・追加研究・B1 の #44→#43 でも各手の前後で同一、A への射影イベント 0 件。God 観測と、A の視界内 #3 に通行変更を加えた正対照では差が出た |
| 公開境界 | 進行中は相手経済が `shown:false`、資金・科学・遺跡数は `null`、接続配列は空、VP と相手手番の両行動枠は `null`。科学勝利とターン上限の決着時、霧 OFF の進行中は A/B とも全49マス・両経済・生存部隊・行動枠・VP フィールドが内部状態に一致。霧 OFF の進行中の VP フィールドは内部状態に従い `null` |

## 実ヘッドレス Chrome

Vite をループバックで起動し、ローカルの Google Chrome 実バイナリを CDP（Puppeteer Core 26.0.0）で操作した。通常の `/` で初期表示、盤面選択、視点と霧の切替、キーボードとタッチを確認した。位置・資金・技術を固定する場面だけ、一時 HTML と `main.ts` のコピー末尾に状態設定用の入口を足した。アプリの描画・操作ハンドラ・エンジンは元のものを使用した。

`document.fonts.ready` 後に SVG 全 `text`・部隊マーカーへ `getBBox()` を適用。ボックス全対（別マスの組も含む）の交差と、各ボックスの四隅の六角形内包を SVG 座標で判定した。誤差許容は 0.08 SVG 単位。背景と装飾枠は内容物とは別に確認し、各サイズで選択外枠が意図どおり外側へ出る場面が 4 件あった。11 場面は、4×5 初期・部隊選択・B 視点・God・霧 OFF、7×7 の霧 ON・God、近接・射撃の未知プレビュー、首都の秘匿建設後、未探索上の敵新兵。

| ビューポート | 場面 | text / 部隊マーカー | 重なり / 六角形外 | 404 / console.error / pageerror / requestfailed |
|---|---:|---:|---:|---:|
| 1440×1000 | 11 | 738 / 33 | 0 / 0 | 0 / 0 / 0 / 0 |
| 1280×720 | 11 | 738 / 33 | 0 / 0 | 0 / 0 / 0 / 0 |
| 390×844 | 11 | 738 / 33 | 0 / 0 | 0 / 0 / 0 / 0 |

- 4×5 初期は未探索12・記憶1・視界内7。未探索は `#44403c` と「?」、B 首都は `#efe3e3` と「記憶」。B 視点では A の経済が「?」、残り行動枠は「非公開」。God と霧 OFF では全マス・両経済が見えた。favicon はインライン SVG を確認。
- 未探索上の B1 に `data-unit-seen` と HP を表示し、「攻(?)」「射(?)」に数値予測・反撃・地形・施設属性がないことを確認。非手番視点では操作ボタン11個が無効、行動ハイライト・拒否理由・相手拒否ログは非表示。閲覧カーソルは動かせた。
- B が #14 に経済施設を建てる前後で、A 視点のカーソルを #14 に合わせて比較。盤面 SVG、詳細、HUD、状況、ログ、選択・操作パネルの `outerHTML` は各サイズで 16,646 バイト完全一致。B の視点では建設結果を確認した。
- Enter で選択・矢印でカーソル移動・Esc で解除・次の Tab で盤面に再フォーカス。建設ボタンの無効化時には徴兵ボタンに退避した。390 幅でページ全体の横オーバーフローは 0（幅390 / scrollWidth390）。盤面は内部スクロール（332 / 852、7×7 は332 / 1140）。タッチ操作の欠陥は S02。実機操作は今回の検査範囲外。

## 一時ファイルとプロセス

- OS の `TMPDIR` 直下の `SANY*` は全指定コマンドの前 1124 件、後 1124 件。ファイル名集合の差は追加 0・削除 0。TLC スイート単独も 1124→1124 件。既存のファイルは維持した。
- Quint・Apalache・TLC を直列実行。全21件の TLC ログで Apalache JVM の不在確認後の TLC 起動を確認。監査開始前から存在した Maestro の Java は監査と独立しており稼働を継続。
- 一時スクリプト、隔離コピー、依存のコピー、検査ログ、ブラウザプロファイルを削除。監査起動の Chrome・Vite・Java が終了し、Vite のポート 43827 および Apalache のポート 8822 に監査由来の待受がないことを確認。
- `tests/regressions/itf/` は隔離コピーの検証後と元リポジトリの作業完了時の双方で `.gitkeep` のみ。元リポジトリの追跡ファイル・ステージに差分はなく、未追跡はこの報告書1本。
