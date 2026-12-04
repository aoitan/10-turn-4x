# M5b-A01 統合再監査報告書

**最終判定 `APPROVE` — Blocker 0件 / Major 0件 / Minor 0件 / 未解決 Question 0件。**

2026-12-04（JST）。実装対象は `M5b-T02-fix1` の `0f0f4c1a09edd466fdc342f29d140a2b6ff3734b`。作業開始時の `HEAD` は `d0e78b0d71cdb9ca9ebac4ac83b5420e389cf605` で、実装対象との差分は再監査ブリーフ1ファイル。再監査の実測はリポジトリ外の一時ディレクトリに `git archive HEAD` を展開して行った。 [再監査ブリーフ](M5b-A01-reaudit1-brief.md) · [当初の監査ブリーフ](M5b-A01-audit-brief.md) · [修正報告](../tasks/M5b-T02-fix1-report.md)

## Pass 1・Pass 2 の統合

| 監査 | 元の判定・証拠 | 統合結果 |
|---|---|---|
| Pass 1 | `REQUEST_CHANGES`。再暗転した海のラベル重なり（Major S01）と既知の通行不能マスの再試行（Minor S02）。入力境界・非干渉・決定論・停止性は検証済み。 | S01・S02を新しい隔離コピーで再検証し、解消。実 Chrome 3サイズと36局のコア対局も再実測した。 |
| Pass 2 | Blocker / Major / Minor / Question 各0件。AI の純粋性、後方互換、用語、スコープ、8コマンドを確認。 | AI 本体・観測契約・ルール設定への後続差分がないことを確認し、8コマンドを再実行した。 |

Pass 1 の非干渉72状態ペア、全3プロファイルでの判断216/216一致、各手の候補順・判断の決定性、64手上限の独立試行は既報の実測を採用した。再監査では `simulateAiMatch` を両盤面 × 霧のON/OFF × 3×3プロファイルで再実行。36/36局が4〜10ターンで決着し、2,147適用手、`ImpassableTerrain` の再試行40回、フォールバック0回だった。 [Pass 1](M5b-A01-sol-report.md) · [Pass 2](M5b-A01-luna-report.md) · [決定ログ §11](../../decisions/decision-log.md#L198) · [用語集](../../glossary.md)

## S01 — 再暗転した海のラベル重なり（解消）

盤面描画は海の「〜」を `cy - 19`、18px、「記憶」を `cy - 1`、航路を `cy + 17` に配置する。隔離コピーの Vite 8.3.8 をループバックの一時ポートで起動し、実 Google Chrome 158.0.8127.108 を新規プロファイルでヘッドレス実行した。Chrome DevTools Protocol でビューポートと入力を設定し、フォント読込後に測定した。 [盤面描画](../../../src/web/board.ts#L355)

盤面 SVG の全テキストと部隊マーカー（A の円・B の菱形）の `getBBox()` を SVG 座標で取得。マスをまたぐ組を含む全矩形対の交差と、各矩形の四隅が所属ヘクスの内側かを許容誤差0.08 SVG単位で判定した。測定対象はラベルと部隊マーカー。ブラウザ内の `MutationObserver` で観戦開始時の描画と自動進行72回の描画を取得し、描画とタイマー発火の対応を全件照合した。

| ビューポート | 4×5 `ai-vs-ai` 描画数 / 矩形数 | 再暗転した海 #4 | 合成描画数 / 矩形数 | 重なり / はみ出し | 404 / console.error / pageerror / requestfailed |
|---|---:|---:|---:|---:|---:|
| 1440×1000 | 73 / 4,666 | 7 | 19 / 1,156 | 0 / 0 | 0 / 0 / 0 / 0 |
| 1280×720 | 73 / 4,666 | 7 | 19 / 1,156 | 0 / 0 | 0 / 0 / 0 / 0 |
| 390×844 | 73 / 4,666 | 7 | 19 / 1,156 | 0 / 0 | 0 / 0 / 0 / 0 |

- **再現対局**。4×5、霧 ON、手番視点、バランス、自動進行 ON。全サイズともターン6 B→ターン7 A の交代後、62〜68手目の7描画で海 #4 が `Explored` になり、「〜」と「記憶」が同時に出た。この7描画も交差・はみ出し各0。72手目でターン7、B の科学勝利。
- **合成局面**。対局では再暗転した海 #4 に航路表示が同時に出る場面が0件だったため、実ブラウザで製品の描画モジュールを使用。海 #4 の `Explored` / `Visible` × 航路の有無 × B 部隊の有無 ×「歩」の有無の16場面に、山 #13 の `Explored` の2場面（敵部隊配置の有無）と、通常の移動候補算出で「歩」が表示される視界内の海・航路の1場面を加えた。海16場面の「歩」ありは表示の組合せを調べるため描画入力に指定した。海 #4 の `Explored`・航路・部隊・「歩」がそろう場面の縦範囲は「〜」87.942〜109.030、「記憶」112.601〜125.920、「航路 通:12」130.601〜143.920。
- **検出対照**。隔離コピーに置いた修正前 `625537e` の描画モジュールで同じ合成局面を描くと、3サイズとも #4 の「〜」と「記憶」の交差を検出した。交差幅19.995、高さ6.088 SVG単位。表の合成描画数・矩形数は修正版の測定値。
- **操作回帰**。既定 `human-vs-human` は800msの待機中も発火0。初期カーソル #5 から #10 で A1 選択、#11 で移動。デスクトップ2サイズで各1クリック、390×844で Chrome のタッチエミュレーションによる各1タップ。初期・選択後・移動後も重なり・はみ出し各0。インライン SVG favicon は全サイズで確認した。スマートフォン実機の操作性は保留範囲。 [P2-UI-LAYOUT](../../decisions/open-questions.md#L48)

監査ハーネスの初回は背景タブの待機と秘匿ラベル・タイマー件数の判定に誤りがあった。Chrome の背景タイマー抑制を解除し、未探索マスの見出しと「?」の両方を検査する形に直した。タイマーの連打試験は実際に発生する22件を照合した。新規プロファイルで全3サイズを再実行し、各22項目が合格した。観戦の250msは Chrome のネイティブタイマーを使用した。

## S02 — 既知の通行不能マスの再試行（解消）

手番ランナーは拒否された試行に渡した `AiDecisionContext.observation` を参照し、対象が `Unexplored` の `ImpassableTerrain` のときだけ記憶して選び直す。独立スクリプトで9マスの直線盤面を作り、A1 を #1→#2 へ通常移動させ、山または未解禁海の #3 へ歩く判断関数を注入した。注入関数は初回に `StepMove`、再呼び出しがあれば `EndPlayerTurn` を返す。試行時の実観測と入力された記憶を採取した。 [手番ランナー](../../../src/core/ai-runner.ts#L153)

| #3 の観測 | 地形 | 判断関数へ渡った記憶 | 拒否 / 戻り値の記憶 | 結果 |
|---|---|---|---|---|
| `Visible`（霧 OFF） | 山・海 | `[]`、1回 | 各 `ImpassableTerrain` 1回 / `[]` | `fallback: true`、`EndPlayerTurn` でBへ |
| `Explored`（霧 ON、既知） | 山・海 | `[]`、1回 | 各 `ImpassableTerrain` 1回 / `[]` | `fallback: true`、`EndPlayerTurn` でBへ |
| `Unexplored`（霧 ON、未探索） | 山・海 | `[] → [3]`、2回 | 各 `ImpassableTerrain` 1回 / `[3]` | `fallback: false`、再判断の `EndPlayerTurn` でBへ |

航海の対照では、記憶 `[3]` がある海マスの手前で `Navigation` を解禁し、返却記憶が `[]` に変わることを確認した。次の手で A1 は #2→#3 に移動し、拒否は0回だった。

## Web の秘匿・タイマー・決着時の公開

- 3サイズの `human-vs-ai` は霧 ON・手番視点で、A 手番終了後に B が自動で5手進み、ターン2のAへ戻った。B 開始時からA帰還までの6描画全てで、盤面の視界と部隊、ログ全文・順序がA向けの再生結果と一致。Bの経済は非公開で、直前判断の理由は AI 状態・ログ・経済・画面上部・盤面・詳細・選択/ヒント欄に出なかった。A帰還直後はAで読めるログが6件。God に切り替えると全16件、B側経済、全マス、直前判断理由を確認できた。AI 手番中は人間の行動ボタンが無効。手動の1手進行と手番完了は、ボタン無効化時に `#end-turn` へフォーカスが移った。
- 自動進行の同時予約は最大1件。プロファイルと対戦モードの連続切替を10周行い、再開始を挟んで人間同士に戻す試験では、予約22件、取消22件、発火0件。観戦の決着直後は保留0、800ms後も発火増分0でAI操作2ボタンは無効。
- 観戦の決着後は全20マス `Visible`、両勢力の経済・VP・最後のAI判断理由と評価100000が公開された。DOM の全131ログ行は God 切替前後と非フィルタのコントローラ再生で、順序・文言まで一致した。

## 形式モデル・観測契約・改変範囲

隔離コピーの `formal/**/*.qnt` 全18本を SHA-256 で測定し、元リポジトリの着手時、M5a 承認時 `84da6de`、M5b 実装時 `625537e`、修正時 `0f0f4c1`、実測対象 `HEAD` の各コミットと照合した。M5a および Pass 1 の記録と18/18本、M4bの記録と既存16/16本が一致。ファイル集合の過不足0、不一致0。 [M4b 検証](../reports/m4b-verification.md) · [M5a 検証](../reports/m5a-verification.md) · [Pass 1 ハッシュ記録](M5b-A01-sol-report.md#形式モデルと一時領域)

- `src/core/observation.ts` 全体の SHA-256 は `fc5c6f0d96d115bd247de7a6da807b355a0df9034d39353c9edd88089a925dd5`。M5a 承認時、M5b 実装時、隔離コピー、現 HEAD で一致し、`PlayerObservation` 契約を維持。
- `src/core/ai.ts` は M5b 実装時と同一。実行時依存は `ruleset.ts` と `types.ts`。状態本体・盤面グラフ・検証/解決器・乱数・時刻・DOM・IO への依存はない。旧ルール設定の霧 OFF と既定設定の霧 ON は維持されている。
- M5a 承認時からの差分を確認した。M5b のコードは決定論 AI と対戦UIの範囲で、学習 AI、本番素材、BGM/SE の追加は0件。`P2-UI-LAYOUT` の保留記録に差分はない。

<details>
<summary>18本の SHA-256 実測値</summary>

```text
e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1  formal/f0_mvp_integrated.qnt
3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132  formal/f1_turn_movement.qnt
2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c  formal/f1_turn_types.qnt
cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c  formal/f1_turn_types_tests.qnt
8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db  formal/f2_road_supply.qnt
eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e  formal/f3_economy_turn.qnt
cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836  formal/f4_domestic_combat.qnt
7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe  formal/f5_tech_ranged.qnt
9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f  formal/f6_hybrid_fog.qnt
10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49  formal/poc_minimal.qnt
6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b  formal/toolchain-smoke.qnt
9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008  formal/witnesses/f0_witnesses.qnt
ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c  formal/witnesses/f1_turn_witnesses.qnt
484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a  formal/witnesses/f2_witnesses.qnt
cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb  formal/witnesses/f3_witnesses.qnt
0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff  formal/witnesses/f4_witnesses.qnt
dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95  formal/witnesses/f5_witnesses.qnt
76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909  formal/witnesses/f6_witnesses.qnt
```

</details>

## 指定8コマンドの一次実測

Node v24.19.0、npm 12.0.2、Quint 0.34.0、Temurin 21.0.13.1。依存は隔離コピーで `npm ci`。最初の試行では隔離コピーから Java 21 を参照する設定が不足していたため、プロジェクトの既設 `.tools` に隔離コピー側からリンクし、8コマンドを先頭から直列で再実行した。直列ランナーの15分上限で F6 fresh が途中終了したため、残存プロセスがないことを確認し、F6 fresh と build を改めて順に実行した。以下は完走した各コマンドの実測。指定コマンドの範囲は型検査・テスト・シミュレーション・ビルド。

| コマンド | 終了コード | 経過秒（秒単位） | 結果 |
|---|---:|---:|---|
| `npm run typecheck` | 0 | 0 | TypeScript 型検査 |
| `npm run quint:check` | 0 | 264 | Quint 型検査・テスト・シミュレーション。各スクリプトを直列実行 |
| `npm test` | 0 | 310 | 68ファイル、2,318件合格。pretest のトレース生成を含む |
| `npm run mbt:fresh` | 0 | 26 | 1ファイル、156件合格。fresh トレースの適合試験（50本、`F0_SEED=1267323207`） |
| `npm run mbt:f4:fresh` | 0 | 131 | 1ファイル、196件合格。fresh トレースの適合試験（50本、`F4_SEED=247572622`） |
| `npm run mbt:f5:fresh` | 0 | 154 | 1ファイル、191件合格。fresh トレースの適合試験（50本、`F5_SEED=1597381899`） |
| `npm run mbt:f6:fresh` | 0 | 142 | 1ファイル、190件合格。fresh トレースの適合試験（50本、`F6_SEED=1421010897`） |
| `npm run build` | 0 | 0 | Vite ビルド、23モジュール |

テスト件数は新規アーカイブでの実測値。修正報告の `npm test` 2,356件との差38件は、元作業ツリーの `artifacts/` にある任意の生成 Witness（v3 8、F0 8、F4 8、F5 8、F6 6）の合計と一致する。クリーンなアーカイブでは固定 Witness と今回生成した必須トレースを実行した。今回の `npm test` は Pass 2 の2,312件に S01・S02の追加テスト6件を加えた2,318件。 [修正報告](../tasks/M5b-T02-fix1-report.md) · [Pass 2](M5b-A01-luna-report.md)

## OS 一時領域・後片付け

- OS の元の `TMPDIR` を着手前・全コマンド後・片付け後で照合。名前が `SANY*` のファイルとディレクトリは直下 1,129 → 1,129 → 1,129 件、再帰集計 1,135 → 1,135 → 1,135 件。ソート済み相対パスが全件一致し、追加・消失各0。再帰一覧の SHA-256 は `726eb76e55239b9bed0fc6cd8cf898a60a13d726d6323535f0486b9ade360433`（1パス1行、LF）。
- 監査 Vite とヘッドレス Chrome を終了し、プロセスID・プロセスグループ・隔離パスで残存を照合した。監査用の Java / Quint プロセスも残存0。作業前からの開発用 Vite の継続稼働を確認した。隔離コピー、Chrome プロファイル、検証スクリプト、ログを含む監査用一時ディレクトリと、プロファイルのリンクで対応を確認した OS 一時領域の Chrome ソケットディレクトリ2件を削除した。
- 隔離コピーの全コマンド終了後と元リポジトリの片付け後に `tests/regressions/itf/` が `.gitkeep` のみと確認した。着手時に元リポジトリの追跡・未追跡差分は0。完了時の差分はこの報告書1ファイルのみ。コミットは作成していない。
