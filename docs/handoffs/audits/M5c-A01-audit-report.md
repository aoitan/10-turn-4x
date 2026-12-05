# M5c-A01 独立品質監査 統合再監査報告書

**最終判定 APPROVE**  
**残件数 Blocker 0 / Major 0 / Minor 0 / Question 0**

実施日は 2026-12-05（JST）。隔離した監査対象は HEAD `28559b2756264a08bcaf8b424bc16dcf4c997e10`。是正コミット `cb9aca3500bf65729f0969d899d634cd1d868ceb` から HEAD までの差分は再監査ブリーフの追加のみ。Pass 1 の SOL-01・SOL-02・SOL-03 と Pass 2 の LUNA-01 はすべて解消を確認した。 [再監査ブリーフ](M5c-A01-reaudit1-brief.md) · [Pass 1 Sol](M5c-A01-sol-report.md) · [Pass 2 Luna](M5c-A01-luna-report.md) · [是正報告](../tasks/M5c-fix1-report.md)

## 指摘ごとの再監査

| 指摘 | 結果 | 一次実測 |
| --- | --- | --- |
| Major SOL-01 | 解消 | 霧 ON の `human-vs-ai` で B が実際にマス35の選択待ちに入った。既定 `active` と明示 A では提示・探索・思考理由の表示がすべて0件。明示 B・God は観戦用のログを表示し、全4視点で候補選択・手番終了・盤面操作によるゲーム状態の変化は0件。A への手番帰還後も秘匿を維持した。 |
| Minor SOL-02 | 解消 | `scoreRuinsRewardOption` と `decideAiCommand` を直接呼び、継承名付きの低得点候補が有限で、資金 +10 の候補が1位を維持した。 |
| Minor LUNA-01 | 解消 | 5種の未知タグを個別・同時に与えても、3プロファイルでタグなしと同じスコア。既知の `science` タグは science プロファイルで +1。 |
| Question SOL-03 | 解消 | 人間手番の God で盤面を操作し、報酬を選択して B へ手番交代。AI 手番の God ではログを閲覧でき、盤面・手番終了・報酬選択によるゲーム状態の変化は0件。 |

### SOL-01・SOL-03 の視点境界

正本の M5c-06 と用語集は、M5b-04 の既定人間固定視点と明示視点を引き継いでいる。M5c-06 (4) が指定するとおり、T04 §1-2 と文言が食い違う場合は M5c-06 を適用した。 `effectiveViewer`・`isReadOnlyView`・`visibleAiStatus` と下記の結果が一致した。 [決定ログ §11–12](../../decisions/decision-log.md#L207) · [用語集](../../glossary.md#L335) · [コントローラ](../../../src/web/controller.ts#L174)

7×7・霧 ON・`human-vs-ai` で A の初手を終了し、`advanceAiStep` を5回呼ぶと B の `RuinsRewardChoice`（マス35）に到達した。さらに1回で `ChooseRuinsReward` が実行され、A の `PlayerTurn` へ移った。以下は直接呼び出しで数えた提示・探索・思考理由の件数で、実 Chrome の DOM でも一致した。

| 視点 | B の選択待ちで観測する phase | 待機中の提示 / 探索 / 理由 | A 帰還後の提示 / 探索 / 理由 |
| --- | --- | ---: | ---: |
| 既定 `active`（観測者 A） | `PlayerTurn` | 0 / 0 / 0 | 0 / 0 / 0 |
| 明示 A | `PlayerTurn` | 0 / 0 / 0 | 0 / 0 / 0 |
| 明示 B | `RuinsRewardChoice` | 1 / 0 / 1 | 1 / 1 / 1 |
| 明示 God | `RuinsRewardChoice` | 1 / 0 / 1 | 1 / 1 / 1 |

B の待機中は全4視点で `availableActions` が `inRuinsChoice: false`・`pendingRuinsChoice: null`、`visibleRuinsChoice` が `null`。 `chooseRuinsRewardAction`・`endCurrentTurn`・`clickOrActivateTile` は同じゲーム状態を保持した。DOM ではパネル非表示、候補0件、手番終了と通常行動ボタン計10個が無効だった。マス35と手番終了への入力で部隊位置・選択部隊・手番・ログの変化は0件。A の帰還後は `active`・明示 A・God で手番終了が有効に戻った。 [境界の回帰テスト](../../../tests/unit/web-m5c-ruins-choice.test.ts#L344) · [God の回帰テスト](../../../tests/unit/web-m5c-ruins-choice.test.ts#L225)

### SOL-02・LUNA-01 のタグ加点

上記の実際の待機状態から B の AI 入力を作り、資金 +1 の候補に `toString`、`constructor`、`__proto__`、`valueOf`、`hasOwnProperty` を個別および一括で与えた。3プロファイル × 6パターンの全18ケースで、スコアの差は +0、有限判定は true、選択は `choiceIndex: 1`。 `Object.hasOwn(w.tags, tag)` が評価表の自前キーだけを加点することと一致した。 [実装](../../../src/core/ai.ts#L640) · [タグの回帰テスト](../../../tests/unit/core-m5c-ruins-choice.test.ts#L478)

| プロファイル | 資金 +1（タグなし） | 資金 +1（各未知タグ・一括） | 資金 +10 | 1位 |
| --- | ---: | ---: | ---: | ---: |
| balanced | 1 | 1 | 16 | 1番 |
| aggressive | 1.4 | 1.4 | 26 | 1番 |
| science | 0.6 | 0.6 | 8 | 1番 |

修正前 `95df76b` の評価関数も隔離先で同じ入力から直接呼び出した。比較用に候補 ID を `a-low`・`z-high` とすると、balanced で5種すべての資金 +1 候補が `NaN` になり、ID 順の比較で0番を選択した。同じ入力を修正後に渡すと、5種すべてでスコア1、選択1番になった。

`ai.ts` の差分はタグの加点とコメント。 `EngineState`・`MapGraph`・解決器・検証器への参照や、DOM・I/O・時刻・乱数への依存の追加は0件。再帰的に凍結した入力で直接評価と意思決定を実行でき、同じ入力を再評価した結果は全18ケースで一致した。 `core-purity.test.ts` は25/25件通過。

## 実 Chrome 回帰

Google Chrome 158.0.8127.108 を専用プロファイルでヘッドレス起動し、隔離 Vite 8.3.8 に接続した。マウスとタッチは CDP から送信した。390×844 は DPR 2・タッチ1点・`pointer: coarse` のエミュレーション。

- 人間同士・霧 ON の God で、A1 を 2→1→7 と操作し、手番終了で「古代の遺物（資金 +4・科学 +4）」1件を表示。候補の高さは44 CSS px、通常行動10ボタンは無効。選択待ちでマス21を押しても部隊位置・選択部隊・手番・ログを保持した。明示 B のパネル・候補・報酬ログは0件。God で候補を押すとマス7が探索済みになり、B へ交代してフォーカスは盤面の SVG `g` に移った。
- 人間 A 対 AI B は自動進行 OFF でマス35の提示が出るまで5回進め、停止中に4視点を切り替えた。選択後の A への帰還まで、上の視点別件数を3サイズで再現。自動進行 ON の追試でも、既定の `active` で T1 A → T1 B → T2 A の間にパネル・候補・遺跡ログ・思考理由の露出は0件。帰還後に God へ切り替えると提示・探索・理由を各1件確認した。
- 盤面のテキスト・部隊マーカーの `getBBox()` を各サイズ13場面で実測し、全矩形対の交差と六角形・SVG `viewBox` からのはみ出しを0.1 SVG 単位の許容誤差で検査した。favicon は各サイズともインライン SVG。

| ビューポート | 測定矩形数 | 重なり / はみ出し | 404 / console.error / pageerror |
| --- | ---: | ---: | ---: |
| 1440×1000 マウス | 1,600 | 0 / 0 | 0 / 0 / 0 |
| 1280×720 マウス | 1,600 | 0 / 0 | 0 / 0 / 0 |
| 390×844 タッチ | 1,600 | 0 / 0 | 0 / 0 / 0 |

Chrome プロセスの標準エラーには macOS の表示リンク初期化の診断が出た。上表はページに対して CDP の Network・Runtime・Log で観測した件数。

## コマンドと完全性検証

| コマンド | 終了コード | 実測結果 |
| --- | ---: | --- |
| `npm run typecheck` | 0 | TypeScript の型検査完了 |
| `npm run formal:typecheck:f7` | 0 | F7 本体と Witness の2ファイル |
| `npm run formal:test:f7` | 0 | 10モジュール、28件通過 |
| `npm run mbt:f7:fresh` | 0 | 1ファイル・192件。固定50本（seed 20261205）、補完55本（seed 20261206）、fresh 50本（seed 1380019796）。W7-01〜05 の照合と19種のミュータント検出を含む。 |
| `npm test` | 0 | pretest の ITF 再生成を含め、75ファイル・2,628件通過。 |
| `npm run build -- --configLoader runner` | 0 | Vite 8.3.8、24モジュール変換、dist 生成 |
| 名前指定の Vitest | 0 | `aiScoreRuinsOptionPrototypeTagsTest`・`m5cAiPendingChoiceViewBoundaryTest`・`m5cGodCanChooseTest` の3/3件通過 |

是正報告の 2,671 件と今回の 2,628 件の差は43件。元チェックアウトの Git 管理外にある生成 Witness の本数は V3/F0/F4/F5/F6/F7 の順に 8/8/8/8/6/5 で合計43本。各テストの登録条件を確認し、これらの成果物が存在する場合にだけ追加のケースが登録されることを確認した。今回の `git archive HEAD` では、収録済みの固定 Witness と `pretest` が生成するトレースを照合した。 [V3 の登録条件](../../../tests/unit/f1-turn-witness.test.ts#L529) · [F7 の登録条件](../../../tests/mbt/f7-conformance.test.ts#L113)

Python `hashlib.sha256` で M1〜M5a の既存 `.qnt` 18本を隔離コピーと元チェックアウトの双方から再計算し、SHA-256 表の値と18/18本が64桁完全一致。不一致0件。 [M5a の SHA-256 基準表](../reports/m5a-verification.md#L20)

## 隔離と後片付け

- `git archive HEAD` をリポジトリ外の一時ディレクトリへ展開し、`node_modules` と `.tools` を元チェックアウトへシンボリックリンクした。Vite/Vitest の `cacheDir` と `VITEST_FS_MODULE_CACHE_PATH` を一時ディレクトリ内に指定し、Vitest の結果キャッシュは無効。Vitest と Vite は `--configLoader runner` または同等の API 設定を使った。設定と npm スクリプトの変更は隔離コピー内のみ。 `TMPDIR`・`TMP`・`TEMP` と Java の `java.io.tmpdir` も同じ隔離先に指定した。
- MBT の初回起動は Vitest に到達する前のトレース生成中に取り消し、隔離コピーの npm スクリプトに `--configLoader runner` を明示して最初から実行した。初期に生成された、監査用 cwd に帰属する npm ログは隔離先に回収し、その後の npm キャッシュも隔離先に指定した。
- 監査用 Chrome・Vite・Java の残存なし。既存 Vite（PID 73394、5173）の PID・起動時刻・待受を前後で確認した。元の `node_modules` 内の Vite/Vitest キャッシュはパス・inode・サイズ・更新時刻・状態変更時刻の差分0。隔離一時ディレクトリを削除した。OS の `TMPDIR` 直下の `SANY*` は実行前後とも 1,131件、パスの増加0・減少0。元チェックアウトと隔離コピーの `tests/regressions/itf/` は `.gitkeep` のみ。作業開始時は clean、報告書1ファイルを追加し、コミットは作成していない。
