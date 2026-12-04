# M5b-T02-fix1 完了報告：M5b-A01 Pass 1 指摘（S01・S02）修正

- 実施日: 2026-12-04
- 担当: Claude Code（Opus 5.5）
- ブランチ: main（push はしていない）
- 親ベースライン: 4b2611e（タスク定義書）
- 結果: **完了**
  - TDD で進めた。S01・S02 の回帰テストを先に追加し、Red を確認してから本体を直して Green にした。
  - formal/ 配下 18 本の .qnt は変えていない。shasum -a 256 の値は作業前後で 18 本とも一致した。
  - src/core/observation.ts・tests/mbt/・P2-UI-LAYOUT は変えていない。変更は src/core/ai-runner.ts、src/web/board.ts と単体テスト 2 本だけ。
  - index.html は変えていない。インライン SVG favicon と、390×844 のタッチ 1 タップでの選択・移動を実ヘッドレス Chrome で確認した。
  - tests/regressions/itf/ は .gitkeep のみ。

## 1. 変えたもの

| ファイル | 内容 |
|---|---|
| src/web/board.ts | 海の記号「〜」を cy-4・20px から cy-19・18px へ移した（陸の2行目と同じ高さ）。海・山の「記憶」を cy-19 から cy-1 へ移した（陸の3行目と同じ高さ）。航路「航路 通:n」は cy+17 のまま。これで海は、表題 cy-54・行動マーク cy-37・記号 cy-19・記憶 cy-1・航路 cy+17・部隊 cy+31 以下の行に分かれる |
| src/core/ai-runner.ts | stepAiPlayer で、試行直前の判断コンテキストを保持する。ImpassableTerrain の再試行は、そのコンテキストの観測で対象マスが Unexplored のときだけにした。Visible・Explored のマスでの ImpassableTerrain は記憶に積まず、ただちに fallbackEnd（fallback: true）へ進む。未探索マスでの従来の記憶と再試行、Navigation 解禁時の記憶クリアは変えていない |
| tests/unit/core-m5b-ai.test.ts | S02 の回帰テスト 3 件と、補助関数 scriptedStepInto・exploreFor を追加 |
| tests/unit/web-m5a-fog.test.ts | S01 の回帰テスト 3 件を追加 |

## 2. TDD の経過

- Red（S02）: core-m5b-ai.test.ts に 3 件を追加して実行。aiKnownImpassableVisibleFallbackTest と aiKnownImpassableExploredFallbackTest の 2 件が失敗した（判断関数へ渡った記憶が [] から [3] に増え、再試行していた）。対照の aiUnexploredImpassableStillRetriesTest は修正前から合格（従来動作の固定が目的）。
- Red（S01）: web-m5a-fog.test.ts に 3 件を追加して実行。3 件とも y 座標の検証で失敗した（海の「〜」が cy-4、山・海の「記憶」が cy-19）。前提の可視性（Explored・Visible）の検証は通っており、失敗は意図した箇所だけ。
- Green: 上記の本体修正で 6 件とも合格。関連する web-board・web-m4b-board・web-m5b-ai・core-m5b-ai-property も合格。
- Refactor: 差分が小さく、追加の整理は不要と判断した。typecheck で、テスト補助関数が任意項目の blockedUnexploredTiles をそのまま展開していた型エラーを 1 件見つけ、空配列で補って直した。

## 3. 追加・更新したテスト名

### 追加: tests/unit/core-m5b-ai.test.ts（3件、M5b-T01: 手番実行ランナー）
- aiKnownImpassableVisibleFallbackTest: 霧なしで Visible の山へ歩く不正な手は、記憶に積まず再試行もせず、fallback: true で B へ手番を渡す
- aiKnownImpassableExploredFallbackTest: Explored の未解禁海・山へ歩く不正な手も同様（海・山の両方）
- aiUnexploredImpassableStillRetriesTest: 対照。Unexplored の海・山への同じ手は従来どおり [3] を記憶して 1 回だけ選び直し、fallback: false

### 追加: tests/unit/web-m5a-fog.test.ts（3件、再暗転した海・山の行配置）
- seaExploredRowsTest: Explored の海 #4 で、航路の有無と部隊の有無の全 4 通りについて、〜 は cy-19、記憶 は cy-1、航路 通: は cy+17 の別の行にあり、中央揃えの文字列どうしの縦の占有範囲が重ならない
- seaVisibleRowsTest: Visible の海も 〜 は cy-19 で、記憶 は出ず、航路 通: と重ならない
- mountainExploredRowsTest: Explored の山 #13 の 記憶 は cy-1 で、ほかの中央揃えの行と重ならない

既存テストの更新はない。

## 4. 検証結果

| 確認 | 結果 |
|---|---|
| shasum -a 256 formal/*.qnt formal/witnesses/*.qnt | 18 本とも作業前後で一致 |
| git status | 変更は src/core/ai-runner.ts、src/web/board.ts、tests/unit の 2 本だけ。formal・src/core/observation.ts・tests/mbt・index.html に差分なし |
| npm run typecheck | 終了 0（上記の型エラー修正後） |
| npm run quint:check | 終了 0 |
| npm test | 終了 0（pretest を含む）。68 ファイル・2356 件合格（従来 2350 件に 6 件を追加） |
| npm run mbt:fresh | 終了 0（164 件） |
| npm run mbt:f4:fresh | 終了 0（204 件） |
| npm run mbt:f5:fresh | 終了 0（199 件） |
| npm run mbt:f6:fresh | 終了 0（196 件） |
| npm run build | 終了 0 |
| tests/regressions/itf/ | .gitkeep のみ |

### 実ヘッドレス Chrome（Google Chrome、CDP 直接操作）
- 検証用の Vite をループバックの一時ポートで起動し、通常の / を開いた。3 ビューポート（1440×1000 / 1280×720 / 390×844）で各 30 項目、合計 90 項目すべて合格。
- 測定方法: フォント読込後、盤面 SVG の全テキストと部隊マーカー（A の円・B の菱形）を getBBox で測り、異なるマス間を含む全矩形の組で交差を、各矩形の四隅を所属ヘクスの辺で内包判定した。許容 0.08 SVG 単位。背景と装飾枠は対象外。
- S01 の再現条件（4×5、霧 ON、手番視点、バランス、自動進行 ON の ai-vs-ai）: 盤面の変化ごとに MutationObserver で全フレームを測定した。各ビューポートで決着（ターン 7、B の科学勝利）まで 73 フレーム・計 4,666 矩形、重なり 0・はみ出し 0。うち 7 フレームはターン 7 の再暗転した海 #4（〜＋記憶）の場面で、そこも 0。決着後はログが増えない。
- 7×7 の ai-vs-ai も同様に 79 フレーム・計 10,052 矩形で 0。
- 海の Explored と航路が重なる場面は、自動観戦の対局では現れなかった（各ビューポート 0 フレーム）。そこで、実ブラウザで描画モジュールを直接読み込み、合成した局面を同じページ・同じフォントで描いて測った。海 #4 の Explored・Visible × 航路あり・なし × 部隊あり・なし（カーソル付き）の 8 通り、海へ歩けるときの「歩」マーク付き、山 #13 の Explored × 部隊あり・なしの 2 通り、計 11 場面すべてで重なり 0・はみ出し 0。1440×1000 の実測では「〜」が y 88.63〜109.64、「記憶」が 111.88〜126.33、「航路 通:12」が 129.88〜144.33 で、行が分かれている。
- 測定の検出力の確認: 一時的に board.ts だけを修正前（HEAD）に戻して同じ測定を走らせると、3 ビューポートとも ai-vs-ai のターン 7 で「#4 〜 / #4 記憶」の交差（高さ 6.088、Sol 報告と同値）を検出し、合成場面でも海 Explored の 4 通りで同じ組が交差した（75/90）。確認後すぐに修正版へ戻し、内容がバイト一致することを確かめてから、最終状態でもう一度 90/90 合格を確認した。
- その他: 初期・移動後・決着後の静的場面も 0。インライン SVG favicon を維持。既定（人間 vs 人間）では 800ms 待ってもタイマーが走らない。390×844 はタッチエミュレーションで #10 を 1 回タップして A1 を選択、#11 を 1 回タップで移動できた（1440・1280 はマウスの 1 クリック）。
- human-vs-ai の非公開維持: 人間（A）が手番終了すると AI（B）が手番を完遂して A に戻った。その間の 26〜27 サンプル（ai-status・ログ・HUD・盤面・詳細・状況）に、God 視点で確認した直前の AI の理由は出なかった。AI 手番中の 6 フレームも重なり 0・はみ出し 0。
- 404・console.error・pageerror・requestfailed は全ビューポートで 0。
- 後片付け: 今回起動した検証用 Vite（一時ポート）、Chrome とそのプロファイル、スクリプト・ログ・shasum 控えを含む一時ファイルをすべて削除した。作業開始前から動いていた開発用 Vite（ポート 5173）は今回起動したものではないため触れていない。

## 5. 残る制約・確認事項

- 海の Explored と航路の組合せは、実際の自動観戦では出現せず、合成局面での実ブラウザ測定と単体テストで確認した。
- 行配置の単体テストは、文字の縦の占有範囲を「ベースラインから上 1em、下 0.25em」と保守的に見積もって判定している。実寸の確認は Chrome の getBBox に任せる。
- 海の記号の行（cy-19）は、行動マーク（cy-37、右寄せの「歩」「攻」「射」と左寄せの「カーソル」）と縦方向では近いが、横方向に分かれており、実測で交差しない。中央に出る「募」（徴兵候補）は陸だけに出るため、海とは重ならない。
- 実機端末でのタッチ確認はしていない（Chrome のエミュレーションによる）。
