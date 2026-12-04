# M5b-A01 独立品質監査 Pass 1（GPT-6.2 Sol）

**判定 `REQUEST_CHANGES`**  
Blocker 0件 / Major 1件 / Minor 1件 / Question 0件。

TS コアは全36局が10ターン以内に完走した。Chrome は全3サイズで対局が完走し、既定の人間視点で秘匿を維持した。自動観戦中の再暗転した海マスで SVG ラベルが重なるため、ブリーフの重なり0件条件を満たさない。また、コアランナーに不正な判断関数を渡すと、既知の通行不能マスが未探索マスの記憶に入る。

2026-12-04 JST。実装対象は `625537ed460da68dda5d563fdd4d629973a76cf4`。検証は `git archive HEAD` で展開した `f73b0cb23e7152649f5a8618a20761a54d6326e9` を使用した。両コミット間の差分は監査ブリーフ1ファイル。判定対象は [監査ブリーフ](M5b-A01-audit-brief.md) の Pass 1 で、参照仕様は [M5b 計画](../../m5b-ai-plan.md)、[決定ログ §11](../../decisions/decision-log.md#L198)、[用語集](../../glossary.md)、[T01 報告](../tasks/M5b-T01-report.md)、[T02 報告](../tasks/M5b-T02-report.md)。タッチは Chrome のエミュレーション。スマホ実機でのレイアウト評価は保留済みの [P2-UI-LAYOUT](../../decisions/open-questions.md) の範囲。

## 指摘

### S01 · Major — 自動観戦中に再暗転した海マスの記号と「記憶」が重なる

- 再現手順。4×5、霧 ON、手番視点、バランス、自動進行 ON で `ai-vs-ai` を開始。ターン6の B 手番終了からターン7の A 手番へ移った直後の `#4`（海、`Explored`）で、「〜」と「記憶」の `getBBox()` が交差する。3サイズとも観戦の62〜68手目に同じ1組が残った。1440×1000 の新規ページでも、モード切替だけで再現した。
- 新規ページの実測値は SVG 座標で、「〜」の `(x, y, w, h) = (743.565, 101.832, 18.469, 23.308)`、「記憶」は `(741.718, 94.601, 22.163, 13.319)`。交差幅18.469、高さ6.088。両者ともヘクス内に収まる。静的な初期・移動後・決着後の撮り方ではこの場面を通らない。
- 影響。既定設定の観戦で、海の記号と探索済みを示すラベルの表示領域が干渉する。最小修正案は、再暗転した海の記号と「記憶」に別の行を割り当て、航路表示も含む各組み合わせで `getBBox()` を再測定すること。 [海の記号](../../../src/web/board.ts#L359) / [再暗転ラベル](../../../src/web/board.ts#L381)

### S02 · Minor — 既知の山も `blockedUnexploredTiles` に入り、不正候補を再試行する

- 再現手順。カスタム盤面で霧 OFF、A0 を `#0`、隣接する山を `#1` に置く。`stepAiPlayer(s, { decide })` に、1回目は `StepMove(A0, #1)`、2回目は `EndPlayerTurn` を返す判断関数を渡す。
- 実測。対象は `Visible`。最初の拒否は `ImpassableTerrain`。関数へ渡った記憶は `[] → [1]`、戻り値の記憶も `[1]`。手番は B に渡ったが `fallback: false` だった。M5b-01/02 はこの再試行用記憶を隣接する未探索マスに限定する。標準 AI の36局では既知の地形拒否やフォールバックは生じていない。
- 最小修正案。拒否されたコマンドの対象を、試行直前の `AiDecisionContext.observation.tiles` で確認し、`Unexplored` の場合だけ記憶して再試行する。既知の対象での同じ拒否は `fallbackEnd` へ進める。 [再試行条件](../../../src/core/ai-runner.ts#L155) / [決定ログ §11](../../decisions/decision-log.md#L198)

## 形式モデルと一時領域

隔離コピーで Node 24.19.0 と `npm ci` を使用。Quint 0.34.0、Temurin 21、Apalache 0.62.4 の実行資産は、既設ツールを隔離コピーから参照した。Python の `hashlib.sha256` で `formal/**/*.qnt` のファイル集合とバイト列を照合した。M1〜M4b の16本は [M4b 検証報告](../reports/m4b-verification.md) と [M5a 検証報告](../reports/m5a-verification.md) の両方、新規 F6 の2本は M5a 検証報告と一致した。合計18本、不一致・過不足0本。

| パス | SHA-256 実測値 | 一致した記録 |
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

- `npm run formal:typecheck:f6` は2本とも終了コード0。形式検査は直列に実施した。`f6-tlc-fog-move` は Apalache で TLA+ に変換し、サーバー停止と JVM 不在を確認してから TLC を起動した。終了コード0、生成2,947、異なる状態2,119、待ち0、深さ14。
- 補助の Apalache スモークで、共有ランナーの `verifyApalache` 経由では Quint が2回とも追加のサーバーを起動し、8822の bind 競合で終了コード1。2回の起動時刻に対応する空の `SANY*` が OS の `TMPDIR` 直下に1件ずつ増えた。追加サーバーを起動済みサーバーと重ねずに測るため、再実行は通常の `npm run formal:apalache` を単独で起動し、ランチャーの `mktemp` をこの監査の一時領域へ向けた。終了コード0、`NoError`。共有ランナーとロックファイルは M5b 着手前から同一で、この補助経路の失敗は M5b の指摘件数に含めていない。 [共有ランナー](../../../scripts/formal-jvm.mjs#L326)
- OS の `TMPDIR` 直下の `SANY*` は着手前 **1,129件**、補助試行後 **1,131件**、今回分の空ディレクトリ2件を `rmdir` した後 **1,129件**。最後は件数とソート済み全パスが着手前と一致した。
- `npm run typecheck` と `npm run build` は終了コード0。Pass 2 の全8コマンドの結果は本報告の対象外。

## TS コア独立実測

| 観点 | 結果 |
|---|---|
| 入力型境界 | TypeScript の型等価アサーションと負の型検査が終了コード0。`AiBoardTopology` のキーは `boardId`, `tileIds`, `neighborsByTile`, `capitals` の4個。両判断 API の第1引数は `AiDecisionContext`。Context のキーは `player`, `observation`, `ownUnits`, `topology`, `config`, `blockedUnexploredTiles` の6個。 `EngineState` の直渡し、`MapGraph` の topology 代入、`terrain` / `landFeatures` の読み出しはコンパイル時に拒否された。 |
| 非干渉 | 2盤面 × A/B × 18組の72状態ペア。未探索の地形・特徴、視界外の施設・領有・通行・道路・遺跡、視認圏外の敵のHP/生存、視界外徴兵フラグ、相手の資金・科学・接続・遺跡などを書き換えた。Context 72/72、全プロファイルの decisions 216/216 が JSON バイト完全一致。変更対象には探索済み72マス分、未探索1,836マス分、視認圏外の敵144部隊分を含む。再暗転マスの静的な地形・特徴は仕様どおり固定し、最新の動的値を差し替えた。 |
| 正対照と1歩外 | 自資金変更で4/4の Context が変化。視界内の弱い敵を遠方へ退避させると、近接撃破の選択が変化した。4×5の `#2` に置いた1歩外の B0 は位置・HP が観測され、`newlyRecruited: null`。真偽を反転しても Context と3プロファイルの判断は一致した。 |
| 決定論 | 36局の全2,147手で、各 Context の JSON を復元した独立入力に対する `rankAiCandidates` 全順序と `decideAiCommand` が元入力とバイト一致。呼び出し前後の入力 JSON も一致。 |
| 3プロファイル | 7×7、霧 OFF、初期局面でA資金12。balanced は A0 に経済施設建設（30点）、aggressive は徴兵（39.2点）、science は A0 に科学施設建設（44点）。 |
| 戦術 | 行動枠0で3プロファイルとも `Medieval` を選び、適用で即時科学勝利。丘の A0 が隣の HP2 の B1（`#31`）を近接で撃破。分岐盤面で敵をA首都から2マスに置くと、首都守備 A0 の移動2候補（脅威なしでは各13点）が落ち、A1 が首都近傍の敵を撃破。行動枠0で `Combat` 解禁が適用できることも確認した。 |
| 未探索と2歩目 | 7×7で A1 を `#8` に1歩進め、行動枠を0にした局面では先に未探索 `#15` を選択。通行不能の拒否を受けて A1 が `#16` へ2歩目を進め、行動枠は0のまま。分岐盤面で `#3` を未探索の山・未解禁海にした場合は、いずれも `ImpassableTerrain` 1回、記憶 `[3]`、別候補 `#4` へ移動。`Navigation` 解禁で `[3] → []`、次の手で海の `#3` に進入。 |
| 停止性 | 存在しない A987 の移動を返すと `NotOwnUnit` 1回から `EndPlayerTurn`、選択関数1回で B。300回連続呼び出しでは20回のフォールバック後に10ターンで決着し、残り280回は状態同一・判断関数未起動。別の140マス・68自軍部隊の合成局面で合法な移動を供給し、既定上限64手を実際に踏ませたところ、64回の判断で打ち切り、`forcedEnd: true` で B に交代した。既知マスへの不正入力の扱いは S02。 |

### 全36局の内訳

各セルは「決着ターン / 勝者 / 決着理由 / 適用手数」。`科学` = `ScienceVictory`、`経済` = `EconomicVictory`、`首都` = `CapitalFall`。行は A、列は B のプロファイル。各手の適用を公開コマンドで再実行し、状態一致を確認した。独立ループの終局状態と手数は `simulateAiMatch` と36/36で一致。成功適用2,147手、未探索通行不能の再試行40件、フォールバック0件、通常局の1手番最多10手。

| 盤面・霧 | A | B balanced | B aggressive | B science |
|---|---|---|---|---|
| `grid4x5_hex` / ON | balanced | 7 / B / 科学 / 72 | 9 / A / 科学 / 85 | 7 / B / 科学 / 62 |
| `grid4x5_hex` / ON | aggressive | 5 / A / 首都 / 40 | 10 / A / 経済 / 101 | 8 / A / 経済 / 77 |
| `grid4x5_hex` / ON | science | 6 / A / 科学 / 47 | 6 / A / 科学 / 52 | 5 / A / 科学 / 40 |
| `grid4x5_hex` / OFF | balanced | 7 / B / 科学 / 64 | 10 / A / 科学 / 100 | 6 / B / 科学 / 48 |
| `grid4x5_hex` / OFF | aggressive | 9 / A / 経済 / 83 | 9 / A / 経済 / 83 | 7 / A / 経済 / 63 |
| `grid4x5_hex` / OFF | science | 6 / A / 科学 / 44 | 8 / A / 科学 / 72 | 5 / B / 科学 / 41 |
| `grid7x7_hex` / ON | balanced | 7 / B / 科学 / 78 | 6 / B / 経済 / 74 | 4 / B / 科学 / 43 |
| `grid7x7_hex` / ON | aggressive | 6 / A / 経済 / 68 | 6 / A / 経済 / 73 | 4 / B / 科学 / 46 |
| `grid7x7_hex` / ON | science | 4 / A / 科学 / 36 | 4 / A / 科学 / 39 | 4 / A / 科学 / 40 |
| `grid7x7_hex` / OFF | balanced | 7 / A / 科学 / 66 | 6 / B / 経済 / 76 | 4 / B / 科学 / 42 |
| `grid7x7_hex` / OFF | aggressive | 4 / A / 経済 / 42 | 6 / A / 経済 / 76 | 5 / A / 経済 / 57 |
| `grid7x7_hex` / OFF | science | 4 / A / 科学 / 36 | 4 / A / 科学 / 41 | 4 / A / 科学 / 40 |

## 実ヘッドレス Chrome

Google Chrome 158.0.8127.108、Playwright Core 1.65.2。隔離コピーの Vite 8.3.8 をループバックの一時ポートに起動し、各ビューポートで別ページを使用した。ネイティブの250msタイマーに計測を加え、予約、キャンセル、発火、同時保留数を記録した。

| ビューポート | #5 → #10 選択 → #11 移動 | 混合対局・観戦の発火 | 最大同時保留 / 決着後 | SVG 重なり / はみ出し | HTTP 404 / console.error / pageerror / requestfailed |
|---|---|---|---|---|---|
| 1440×1000 | 各1クリックで成功 | 8 / 72 | 1 / 0 | 7 / 0 | 0 / 0 / 0 / 0 |
| 1280×720 | 各1クリックで成功 | 8 / 72 | 1 / 0 | 7 / 0 | 0 / 0 / 0 / 0 |
| 390×844 | タッチエミュレーションで各1タップ成功 | 8 / 72 | 1 / 0 | 7 / 0 | 0 / 0 / 0 / 0 |

- **既定表示と操作**。3ページとも `human-vs-human` で600ms待機中にAIタイマー予約0件。SVG データURIの favicon を確認。初期カーソルは `#5`。各入力後に `#10` の選択属性、`#11` の A1 の占有表示と移動力1を確認した。
- **秘匿とフォーカス**。霧 ON、`active` の `human-vs-ai` で A が手番終了。B の手番中も B の経済カードを遮断し、手番終了・建設3種・徴兵・技術4種・追加研究・選択解除を無効化した。自動 OFF で560ms状態同一を確認。B の初手後、God では B0 の `#14 → #8` 移動ログ、`#8` の B0、両勢力の経済、評価13の判断理由を確認した。A 側の状態・AI欄・盤面・詳細・経済・技術・ログ・選択・ヒント・拒否欄には当該理由が出ず、移動ログと `#8` の B0 も出なかった。God から A 固定視点へ戻すと表示は切替前と一致した。手動 `#ai-step` を手番交代まで繰り返した場合も、別のB手番で `#ai-run-turn` を実行した場合も、Aへ戻ると無効化された操作ボタンから `#end-turn` にフォーカスが移った。
- **自動進行と切替**。`ai-vs-human` の A 手番中にプロファイル変更と3モード切替を18周連続で実行。B の人間手番まで自動進行し、逆構成への切替後は A の人間手番まで自動進行。全8発火直後で視点側の経済だけが公開され、霧と理由の秘匿を維持した。全行程は各ページで予約134、キャンセル54、発火80、同時保留最大1。人間手番と決着後の保留は0。
- **決着時の公開**。4×5、霧 ON、バランス同士の観戦は3ページとも72発火でターン7、Bの科学勝利。決着後620msで発火増分0、AI操作2ボタン無効、全20マス `Visible`、A/B経済・VP・「中世を解禁して即時の科学勝利（評価100000）」を表示。ログ132件は `God` への切替前後で同一で、Node 上のコントローラ再生で取得した非フィルタログ全行とも順序・文言が一致した。
- **SVG 測定**。フォント読込後、全テキストと部隊マーカー（Aの円とBの菱形）の `getBBox()` を SVG 座標で計測。異なるマス間を含めて全矩形対の交差を調べ、各矩形の四隅を対応するヘクスの辺で内包判定した。許容誤差は0.08 SVG単位。背景と装飾枠は測定外。各サイズで、初期・選択・移動後・B手番中God・A帰還・決着・7×7初期・7×7 Godの8場面では両指標0。自動タイマー発火直後の80場面、計5,047矩形/サイズに広げると、S01 が7場面/サイズで再現した。計21組の交差は同じマス・同じラベル対。はみ出しは全測定で0。

## 後片付け

監査用 Vite、Chrome、Java を終了し、隔離コピー、ブラウザプロファイル、監査スクリプト、出力ログを含む今回の一時領域を削除した。既存の開発用 Vite は起動したまま。元リポジトリと隔離コピーの `tests/regressions/itf/` は `.gitkeep` のみ。元リポジトリの追跡・未追跡の変更はこの報告書1ファイルのみ。コミットなし。
