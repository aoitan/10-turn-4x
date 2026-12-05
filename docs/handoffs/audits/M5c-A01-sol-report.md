# M5c-A01 独立品質監査 Pass 1（GPT-6.2 Sol）

- **判定 REQUEST_CHANGES。Blocker 0、Major 1、Minor 1、Question 1。**
- 実施日 2026-12-05。対象は作業開始時の HEAD 4aad246099e07aa4aa3ead3966d81920a5f3ffd5。監査ブリーフが指す実装の最終コミットはその親 2b6f0bf。
- 一次実測はリポジトリ外で git archive HEAD を展開して実施した。コアと Chrome には今回作成した監査スクリプトを使い、形式照合には対象コミットの F7 テストを使った。

## 指摘

**Blocker**　0 件。

### Major SOL-01 — 人間対 AI の途中で AI 側の視点にすると、報酬の候補と効果が読める

監査ブリーフ B.2 は human-vs-ai の AI 手番中の秘匿を要求する。M5c-T04 §1-2 は人間側への視点固定を前提とし、例外に God・決着後・霧 OFF を挙げる。一方、M5b-04 の固定条件は #view-mode === "active" で、M5b の用語集は A/B/God の明示視点を認めている。監査では、既定の人間視点での合格と、通常の画面操作で選べる B 視点での露出をそれぞれ確認した。

- 再現は 7×7・霧 ON・バランス・人間 A vs AI B。AI 自動進行を外し、A が初手を終了する。「AI 1手進める」を 5 回押すと B がマス35の報酬選択待ちになる。「B視点」を選ぶと、パネルは非表示のまま #log に B の提示、候補「古代の遺物」と資金・科学の効果が出る。もう一手進めると #ai-status に「遺跡報酬 classic_ruins_cache を選ぶ（資金 +4・科学 +4）（評価8）」が出る。3/3 ビューポートで再現。「手番視点」に戻すと B の提示・探索ログと選択理由は隠れる。
- 対象箇所は [視点セレクタ](../../../index.html#L82)、[effectiveViewer](../../../src/web/controller.ts#L174)、[visibleLog](../../../src/web/controller.ts#L550)、[visibleAiStatus](../../../src/web/controller.ts#L630)。受入条件は [監査ブリーフ B.2](M5c-A01-audit-brief.md)、[M5c-T04 §1-2](../tasks/M5c-T04-web-ui.md#L47)。既存の視点方針は [M5b-04](../../decisions/decision-log.md#L207)、[用語集](../../glossary.md#L316)。
- 最小修正案は、秘匿を適用するプレイ画面で AI 側への通常の A/B 視点切替を無効化し、画面の表示判定にも同じガードを使うこと。A/B 明示視点を観戦用として残す判断なら、例外を M5c の受入条件と用語集に明記する。どちらの場合も、AI が実際に選択待ちに入るテストで境界を固定する。

### Minor SOL-02 — 拡張用の報酬タグで AI のスコアが NaN になり、高得点候補を選べない

RuinsRewardOption.tags は任意の文字列配列。w.tags[tag] が通常のオブジェクトの継承プロパティを読むため、toString、constructor、__proto__ で再現した。手番側の選択観測に 0 番の資金 +1 と 1 番の資金 +10 を渡し、前者だけにタグを付けると、balanced で 0 番の通常スコア 1 が NaN になった。1 番のスコアは 16 のまま、decideAiCommand は 0 番を選んだ。今回の既定プールの economy・science では発生しない。

- 最小修正案は、評価表の自前プロパティだけを加点し、上記のタグを付けてもスコアと候補順位を保つことを確認すること。[候補型](../../../src/core/types.ts#L104)、[タグ加算](../../../src/core/ai.ts#L640)、[候補比較](../../../src/core/ai.ts#L652)

### Question SOL-03 — 人間手番の God 視点は閲覧専用か、選択を代行できるか

M5c-T04 §1-2 は God からの操作を止めると読める一方、§1-4 は人間手番中に God でもパネルを表示する。T04 の実装報告は God からの選択を許す解釈を記録している。7×7・人間同士で A がマス7を踏み、選択待ちで God に切り替えて候補を押すと、3/3 ビューポートで報酬が適用され B に交代した。閲覧専用とする場合は表示と操作を個別にガードする。[M5c-T04 §1-2](../tasks/M5c-T04-web-ui.md#L47)、[T04 実装報告](../tasks/M5c-T04-report.md#L25)、[操作ガード](../../../src/web/controller.ts#L182)、[選択操作](../../../src/web/controller.ts#L743)

## 既存 18 本の SHA-256

隔離コピーの各ファイルを Python hashlib.sha256 で再計算し、m5a-verification.md の SHA-256 表と 64 桁完全一致を照合した。重複なしの 18 本すべて一致し、formal/ 配下の残りは新規 F7 2 本だった。[比較に使った SHA-256 表](../reports/m5a-verification.md#L24)

| ファイル | 実測 SHA-256 |
|---|---|
| `formal/f0_mvp_integrated.qnt` | `e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1` |
| `formal/f1_turn_movement.qnt` | `3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132` |
| `formal/f1_turn_types.qnt` | `2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c` |
| `formal/f1_turn_types_tests.qnt` | `cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c` |
| `formal/f2_road_supply.qnt` | `8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db` |
| `formal/f3_economy_turn.qnt` | `eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e` |
| `formal/f4_domestic_combat.qnt` | `cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836` |
| `formal/f5_tech_ranged.qnt` | `7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe` |
| `formal/f6_hybrid_fog.qnt` | `9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f` |
| `formal/poc_minimal.qnt` | `10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49` |
| `formal/toolchain-smoke.qnt` | `6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b` |
| `formal/witnesses/f0_witnesses.qnt` | `9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008` |
| `formal/witnesses/f1_turn_witnesses.qnt` | `ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c` |
| `formal/witnesses/f2_witnesses.qnt` | `484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a` |
| `formal/witnesses/f3_witnesses.qnt` | `cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb` |
| `formal/witnesses/f4_witnesses.qnt` | `0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff` |
| `formal/witnesses/f5_witnesses.qnt` | `dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95` |
| `formal/witnesses/f6_witnesses.qnt` | `76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909` |

## 独立 TS コア検証

Node.js v24.19.0 で製品のコマンド・観測射影・AI API を直接呼んだ。既存テストのフィクスチャや期待値生成関数を使わず、通常の移動と監査用に組んだ状態で検証した。

| 観点 | 実測 |
|---|---|
| M5c-01 行動枠と排他 | 残り 0 の A で EndPlayerTurn。領有を反映して RuinsRewardChoice に入った。移動・近接・遠隔・建設・徴兵・技術・追加研究・手番終了を WrongPhase で拒否。候補 -1、1、0.5、NaN、Infinity は InvalidRuinsChoice。拒否は入力状態を保持。 |
| M5c-01 キューと続行 | マス番号で降順となる A0@21 → A1@7 で部隊 ID 順を確認。1 件目では RuinsExplored のみ、A のまま行動枠 0、補給と回復を保留。最後は RuinsExplored → StableProductionCollected → UnitAutoHealed → PlayerTurnEnded → TurnAdvanced。首都の A2 は HP 2→3、A の探索数は 0→1→2。保留を空にして B に交代した。B が探索済みマス7を再領有しても提示・再報酬は 0 件。 |
| M5c-01 首都・補給・経済・VP | 首都と遺跡を同時に領有した状態では、最後の選択まで Playing、その後 CapitalFall/WinnerA。首都陥落の分岐では生産・回復 0 件。経済勝利の別試行は道路閾値 1、接続 4 マス／国庫 11 を勝利条件とし、A1 を 2→1→7。選択後に接続 [2,3,9]→[2,3,7,9]、国庫 1→11 で EconomicVictory。最終ターンの B の選択後に VP 33 対 33 で決着。未決着の B の選択後は T1→T2、収穫済み解除、TechSpread による A の戦闘技術取得まで確認。 |
| M5c-02 抽選と RNG | 既定候補 classic_ruins_cache 1 種を、シード 0、1、20261129、4294967295 と候補数 1・3 で試し、候補と rngState を保持。4 種から 2 種を引くときは、nextRngUint32 2 回と残り候補への剰余を使って計算した期待値に、候補順・次状態とも一致。候補の重複は 0 件。 |
| M5c-02 M5A 同値 | A1 を 2→1→7、B1 を 44→43→35 と動かす台本で選択式と M5A_RULE_CONFIG を比較。10 ターン・20 手番末すべてで国庫、科学、探索数、盤面、決着情報、RNG が一致。研究なしでは全操作で RNG 20261129、最終 VP は A/B とも 105。追加研究 1 回ありでも RNG 変化は両方式とも研究時の 20261129→1851826942 のみ。国庫 70/74、科学 18/14、VP 内訳は項目ごとに一致。 |
| M5c-03 霧と決着 | 進行中の B は phase="PlayerTurn"・pendingRuinsChoice=null。A と God は先頭候補を観測した。A の候補 ID と報酬効果を差し替えたとき、B の観測、AI 入力、3 プロファイルの決定の JSON がバイト一致。進行中の A/B は自勢力の提示・探索のみ各 2 件。決着後は A/B/God で過去のイベント 73 件と 49 マスの投影が一致した。 |
| M5c-04 評価と停止 | 資金 +4 と科学 +3 のスコアは balanced 4/3、aggressive 5.6/1.5、science 2.4/4.8。同点候補 [z,a,a] は 3 プロファイルとも 1 番。行動枠 0 の二遺跡で runAiTurn は EndPlayerTurn → ChooseRuinsReward(0) → ChooseRuinsReward(0) から B へ交代。異常な候補 999 と手数上限 0 の別試行でも 0 番へフォールバックして完遂した。 |

### AI 対局の全組合せ

各組を 2 回実行し、イベント列と AI の決定列が一致した。全 18 組で 1500 手の上限内に決着し、決着時の保留キューは 0。通常試行のフォールバックは 0 回。4×5 の遺跡提示は 0 件、7×7 は全組で提示と探索が同数だった。

| A / B | 4×5 手数 | 7×7 手数 | 7×7 提示・探索の各件数 |
|---|---:|---:|---:|
| balanced / balanced | 72 | 80 | 2 |
| balanced / aggressive | 85 | 77 | 3 |
| balanced / science | 62 | 45 | 2 |
| aggressive / balanced | 40 | 71 | 3 |
| aggressive / aggressive | 101 | 76 | 3 |
| aggressive / science | 77 | 49 | 3 |
| science / balanced | 47 | 38 | 2 |
| science / aggressive | 52 | 42 | 3 |
| science / science | 40 | 42 | 2 |

## F7 ITF-MBT

隔離コピーで以下を直列実行。Vitest は **1 ファイル・192/192 件、終了 0**（54.56 秒）。固定 f7_mbt 50 本（seed 20261205）、新規 50 本（seed 983282516）、選択フェーズ補完 55 本（seed 20261206）は各 51 状態。収録済み W7-01〜W7-05 を全ステップ照合し、専用ミュータント 19/19 が想定の差分で検出された。

~~~sh
node scripts/generate-f7-traces.mjs --fresh
F7_FRESH=1 ./node_modules/.bin/vitest run tests/mbt/f7-conformance.test.ts --cache=false --reporter=verbose
~~~

| Witness | 状態数 | 照合した事象 |
|---|---:|---|
| W7-01 | 7 | 行動枠 0 で提示と選択 |
| W7-02 | 12 | 2 件キューを順に完了して経済勝利 |
| W7-03 | 4 | 相手観測で選択フェーズを正規化 |
| W7-04 | 7 | 最後の選択後に首都陥落 |
| W7-05 | 4 | 選択機能 OFF で従来の即時適用 |

検出したミュータントは leaksPhaseToOpponent、leaksPendingChoiceToOpponent、hidesChoiceFromActivePlayer、activePhaseMaskedAsPlayerTurn、noFogHidesPhase、pendingTileShowsQueueTail、consumesSlotOnChoice、rejectsZeroSlotChoice、allowsEndTurnInChoice、allowsStepMoveInChoice、immediateRewardInsteadOfChoice、noChoiceConfigStillEntersPhase、doubleRuinsReward、wrongMultiQueueOrder、earlyTurnEndBeforeQueueEmpty、recaptureOffersRuinsAgain、choiceIgnoresRewardTreasury、eventsLeakRuinsOffered、finishHidesChoiceOrRuinsLog。

追加で node scripts/run-m5c-quint-suite.mjs f7-witness-W7- を実行し、各 Apalache 変換と TLC を直列で起動。5/5 件の Witness が期待どおり検出され、TLC の終了コードは各 12（指定した不変条件の違反）。合計 167.761 秒。生成 ITF は archive に含まれる固定版と 5/5 本でバイト一致した。生成版を含む再照合は OS 一時領域と VITEST_FS_MODULE_CACHE_PATH を隔離先に指定し、--configLoader runner を付けて **197/197 件、終了 0**（61.05s）。

## 実ヘッドレス Chrome

Google Chrome 158.0.8127.108 を一時プロファイルで起動し、Vite 8.3.8 を隔離コピーの 127.0.0.1:46381 で起動した。CDP で入力を送信し、DOM を計測した。390×844 は DPR 2、最大タッチポイント 1、pointer: coarse。選択・移動・遺跡進入で touchStart/touchEnd を各 1 組ずつ送信し、A1 の位置が 2→1→7 と変わることを確認した。スマートフォン実機でのタッチは検査範囲外。

| ビューポート | 候補表示・操作ロック・選択完了 | 相手視点／既定の人間視点で AI の報酬 | AI 側を明示する B 視点 | SVG 重なり／はみ出し | 404／console.error／pageerror |
|---|---|---|---|---:|---:|
| 1440×1000 | PASS | 秘匿 | ログ露出 | 0 / 0 | 0 / 0 / 0 |
| 1280×720 | PASS | 秘匿 | ログ露出 | 0 / 0 | 0 / 0 / 0 |
| 390×844 タッチ | PASS | 秘匿 | ログ露出 | 0 / 0 | 0 / 0 / 0 |

- 霧 ON、人間同士で A1 がマス7にいる状態から手番終了。パネルは「古代の遺物（資金 +4・科学 +4）」1 件、ボタン高 44 CSS px。手番終了・建設 3 種・徴兵・技術 4 種・追加研究の 10 ボタンはすべて disabled。盤面入力で部隊位置・ログ・手番は変わらなかった。相手 B 視点ではパネル非表示、案内は空、候補 DOM と報酬ログは 0 件。候補を押すとマス7が探索済みとなり、ログに報酬 ID が出て B へ交代。フォーカスは候補ボタンから盤面の SVG g へ移った。決着後は A/B 両視点で提示・探索を再表示し、パネルは閉じた。
- 人間 A vs AI B の自動進行中、各サイズとも B 手番の DOM 更新を MutationObserver で 6 回観測。人間 A の画面でパネル・候補・報酬ログ・選択理由の露出は 0 件。AI はマス35の提示と探索を経て T2 の A に交代し、God のログで両イベントの発生を確かめた。自動進行を止めた試行でも、B の選択待ちを確かめて既定人間視点の非露出を確認した。B の明示視点の結果は SOL-01。
- getBBox() はマス内のテキストと部隊マーカーを対象とし、マスをまたぐものを含む全矩形対の交差と、各矩形の四隅がマスの六角形と SVG viewBox に収まることを検査した。許容誤差は 0.1 SVG 単位。各サイズの追試 7 場面で 856 矩形、初回 6 場面で 686 矩形。リソース読み込み失敗とブラウザの error ログも 0 件。全サイズで link[rel=icon] が image/svg+xml のインライン data: SVG だった。

## 作業境界と後片付け

- 作業前は Git の作業ツリーがクリーン。コミットは行っていない。元リポジトリと隔離コピーの tests/regressions/itf/ は .gitkeep のみ。OS の TMPDIR にある SANY* は前後とも 1131 件で、パス集合の増減は 0 件。
- Chrome は監査用プロファイルのプロセスを終了し、監査用 Vite のポート 46381 は待受なし。監査用 Java の残存なし。既存 Vite は PID 73394、作業前と同じプロセスのままポート 5173 で待受を継続した。隔離ディレクトリ、監査スクリプト、トレースおよび途中でタイムアウトした監査用 Vitest の OS 一時ディレクトリ 2 件は削除した。
- 隔離手順の逸脱があった。初回の Vite がシンボリックリンク経由で元リポジトリの Git 無視対象キャッシュ node_modules/.vite/deps を再生成し、初回の Vitest は .vite-temp を使用した。初回と途中の Vitest が共有の .vitest-cache に作成したファイルは、隔離パスを含むメタデータで所有を確認した 75 件を除去した。Vite の既存キャッシュは事前コピーがなく、再生成された状態が残る。Vite と Vitest の最終実測はそれぞれキャッシュ先を隔離した。

