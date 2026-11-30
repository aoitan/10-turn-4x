# M4b-T04-fix1 完了報告

- 対象: docs/handoffs/tasks/M4b-T04-fix1.md（監査 M4b-A01 Pass 1 の Minor S01・Minor S02）
- 親ベースライン: 4b3c610（タスク定義書）／ 監査対象 bbc6b02
- 担当: Claude Code（Opus 5.5）
- 結果: Minor 2件とも是正済み。必須コマンド8種はすべて終了コード 0。M4b スイートは 35/35 PASS。

## 是正一覧

| # | 指摘 | 修正箇所 | 追加・更新したテスト |
|---|---|---|---|
| 1 | Minor S01: 初回ロードで /favicon.ico が404になる | index.html の head に link rel="icon" type="image/svg+xml" を1行追加。href は外部参照を持たないインライン SVG の Data URI（青い六角形に「4X」の文字）で、ローカルだけで完結する | tests/unit/web-boundary.test.ts: m4bFaviconTest（追加） |
| 2 | Minor S02: 時相性質 propF5Transitions を単独で検査すると、航海技術なしの海進入を検出できない | formal/f5_tech_ranged.qnt の inTurnOk に引数 aPos: UnitId -> TileId を追加し、transitionOk から渡す。検査を1つ追加: b.units.get(id).deployed、isAlive(b.units.get(id))、aPos.get(id) != OFF_BOARD、aPos.get(id) != b.units.get(id).pos を満たす部隊は canEnter(k.cfg, k.g, b.techs.get(p), aPos.get(id)) を満たすこと。Quint の temporal effect 制限があるので、位置は aUnits のレコード項目ではなく aPos から読む。コメントに項目5を追記した。scripts/m4b-checks.mjs の M4B_CHECKS に f5-tlc-neg-sea-no-navigation-temporal を追加（f5_navigation・stepSeaNoNavigation・不変条件なし・時相 propF5Transitions・違反を期待）。合計35項目 | tests/unit/f5-tech-ranged-witness.test.ts: suiteSeaTemporalTest（追加）、suiteCountTest（追加。35項目 = TLC 正例6・負例21・Witness 8）、inTurnCanEnterTest（追加） |

既存の suiteListTest・suiteNegativeTest は下限と包含で判定しているので、変更せずに通った。

## TDD の記録

### S01

1. Red: m4bFaviconTest を追加し、index.html に rel="icon" がないため失敗した（1 failed）。
2. 初版のテストは SVG の xmlns 宣言に含まれる http:// まで禁じていた。xmlns は名前空間の識別子で、ブラウザーはそこから取得しない。そこで判定を次の4点に絞った: href 先頭に http(s):// や // がない、Data URI が data:image/svg+xml, で始まる、デコード後に href=・url(・image 要素・script 要素がない、/favicon.ico への言及がない。修正後もテストは Red のままだった。
3. Green: index.html に link を追加し、web-boundary.test.ts の34件がすべて通った。

### S02

1. Red（単体）: suiteSeaTemporalTest・suiteCountTest・inTurnCanEnterTest が失敗した（3 failed）。
2. M4B_CHECKS に f5-tlc-neg-sea-no-navigation-temporal を追加した。
3. Red（TLC）: モデルを修正する前に、node scripts/run-m4b-quint-suite.mjs f5-tlc-neg-sea-no-navigation-temporal を単独実行した。終了 0、生成 82,115・distinct 42,849・待ち 0・深さ 15、判定 NG（期待は violation、結果は pass）。監査 Sol レポートの値と一致し、検出漏れを再現できた。SANY* は前 1121・後 1121。
4. Green: inTurnOk を修正した。formal:typecheck:f5 は終了 0、単体テスト3件も通った。f5-tlc-neg-sea-no-navigation-temporal は終了 13（時相性質違反）で、生成 2・distinct 2・深さ 2 で反例を出した。正例 f5-tlc-navigation は終了 0 のまま、状態数（生成 32,614・distinct 18,702・深さ 15）も修正前と同じ。

## M4b 形式スイート（npm run quint:verify:m4b、直列）

- 35/35 件が期待どおり。終了コード 0。docs/handoffs/reports/m4b-verification.md を再生成した（総合 PASS、M4a までの .qnt のハッシュ不一致 0 件）。
- 実行前に、Apalache・TLC の JVM が残っていないことを確かめた。スイートは scripts/formal-checks.mjs の直列実行で、Apalache JVM の不在を確かめてから TLC を起動する。
- 正例6本の状態数は、修正前のレポート・監査値と完全に一致した。追加した検査はどの正当な遷移も除外しない。

| 構成 | 生成 | distinct | 深さ | 残り | 終了 |
|---|---|---|---|---|---|
| f5_ranged_combat | 40,611 | 24,971 | 16 | 0 | 0 |
| f5_tech_spread | 241,042 | 96,786 | 18 | 0 | 0 |
| f5_domestic | 7,546 | 4,403 | 15 | 0 | 0 |
| f5_navigation | 32,614 | 18,702 | 15 | 0 | 0 |
| f5_medieval_victory | 183,086 | 71,551 | 16 | 0 | 0 |
| f5_ten_turns | 459 | 410 | 24 | 0 | 0 |

- 負例21本は期待どおり、すべて違反を検出した（終了 12 が11本、終了 13 が10本）。f5-tlc-neg-sea-no-navigation-p10 は終了 12、新しく加えた f5-tlc-neg-sea-no-navigation-temporal は終了 13。既存の負例の状態数は前回と少し違う。workers 8 の並列 BFS では、反例が見つかる時点が実行ごとに変わるため。
- Witness W5-01〜W5-08 は8本とも違反（終了 12）で、すべて「固定フィクスチャと同一」だった。tests/mbt/fixtures/m4b-witnesses の差分は 0。
- OS の TMPDIR の SANY*: スイート前 1121・後 1121・新規 0。

## SHA-256

修正の前後に、formal/ の .qnt 16本を shasum -a 256 で測った。変わったのは formal/f5_tech_ranged.qnt だけで、M1〜M4a の14本と formal/witnesses/f5_witnesses.qnt はバイト単位で同じ。

| ファイル | SHA-256 | 状態 |
|---|---|---|
| formal/f0_mvp_integrated.qnt | e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1 | 不変 |
| formal/f1_turn_movement.qnt | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 | 不変 |
| formal/f1_turn_types.qnt | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c | 不変 |
| formal/f1_turn_types_tests.qnt | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c | 不変 |
| formal/f2_road_supply.qnt | 8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db | 不変 |
| formal/f3_economy_turn.qnt | eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e | 不変 |
| formal/f4_domestic_combat.qnt | cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836 | 不変 |
| formal/f5_tech_ranged.qnt | 7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe | 更新（旧 05af944e69a24106fa0ae646c3b88f1917e3d57442adb5842ba1204adfae3728） |
| formal/poc_minimal.qnt | 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49 | 不変 |
| formal/toolchain-smoke.qnt | 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b | 不変 |
| formal/witnesses/f0_witnesses.qnt | 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008 | 不変 |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | 不変 |
| formal/witnesses/f2_witnesses.qnt | 484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a | 不変 |
| formal/witnesses/f3_witnesses.qnt | cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb | 不変 |
| formal/witnesses/f4_witnesses.qnt | 0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff | 不変 |
| formal/witnesses/f5_witnesses.qnt | dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95 | 不変 |

tests/mbt/f5-model.test.ts・f5-conformance.test.ts は formal/f5_tech_ranged.qnt の定数を読む。今回はモデル定数を変えていないので、どちらも通った。補完モデル tests/mbt/models/f5_ranged_mbt.qnt は変更していない。

## 実 Chrome headless での再測定（S01）

- 手順: npm run build のあと、vite preview --host 127.0.0.1 を起動した。Google Chrome 158.0.8127.89 を --headless=new と新規プロファイル（一時 user-data-dir）で起動し、CDP で計測した。ビューポートごとに新しいブラウザーコンテキストを作り、キャッシュを無効にして初回ロードを測った。
- 結果（1440×1000・1280×720・390×844 の3つとも同じ）:
  - CDP Log.entryAdded の error・warning: 0件
  - console.error・warning: 0件、実行時例外: 0件
  - HTTP 4xx・5xx の応答: 0件、favicon へのリクエスト: 0件
  - 盤面のマス: 20。各マスの子要素（ラベル・記号・バッジ）が自マスの六角形の外接矩形からはみ出した数: 0。ページの横はみ出し: なし
  - 隣のマスの子要素どうしで外接矩形が重なった組が4つあった（マス5の多角形と、マス10・11のラベル）。どれも六角形の角で外接矩形が交差しているだけだった。重なった範囲の453点を elementsFromPoint・isPointInFill で調べると、実際に重なって描かれた点は 0。
  - 盤面コンテナ（#board）は SVG 幅 852px を横スクロールで表示する。これは既存の設計どおりで（監査の記録も「盤面コンテナ内で横スクロール」）、今回の差分は head の link 1行だけなので描画には影響しない。
- 参考: サーバーに /favicon.ico を直接 GET すると、今も404を返す。ブラウザーは head の rel="icon" を使うので、このリクエストを送らない。
- 後始末: Chrome・vite preview のプロセスを終了し、測定スクリプト・一時プロファイルの一時ディレクトリを削除した。終了後にプロセスが残っていないこと、SANY* が 1121 件のまま増えていないことを確かめた。

## コマンド結果（すべて直列に実行）

| コマンド | 終了コード | 補足 |
|---|---|---|
| npm run typecheck | 0 | |
| npm run quint:check | 0 | |
| npm run quint:verify:m4b | 0 | 35/35 PASS、SANY* 新規 0 |
| npm test | 0 | 58ファイル・1918テスト成功 |
| npm run mbt:fresh | 0 | 164テスト成功 |
| npm run mbt:f4:fresh | 0 | 204テスト成功 |
| npm run mbt:f5:fresh | 0 | 199テスト成功 |
| npm run build | 0 | |

## その他の確認

- tests/regressions/itf/ には .gitkeep だけがある。
- OS の TMPDIR の SANY*: 作業開始時 1121、作業終了時 1121（新規 0）。
- 変更したファイル: index.html、formal/f5_tech_ranged.qnt、scripts/m4b-checks.mjs、tests/unit/web-boundary.test.ts、tests/unit/f5-tech-ranged-witness.test.ts、docs/handoffs/reports/m4b-verification.md（スイートが再生成）、本報告書。

## 範囲外・残る制約

- 新しい検査は inTurnOk（手番内のステップ）だけが対象。手番の切り替わり・決着の遷移（endOk・scienceFinishOk）は、もともと部隊の位置を変えない。
- 監査の範囲外とされた事項は変わらない: 全部隊・全操作を含む10ターンの全探索、TLC と TS の全到達状態の等価性、実機スマホ・他ブラウザーでの測定。
