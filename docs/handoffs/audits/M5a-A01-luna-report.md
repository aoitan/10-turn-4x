# M5a-A01 Pass 2 品質監査（GPT-6 Luna）

**Pass 2 は未解決の Question 1 件。Blocker / 新規 Major / Minor は 0 件。** 独立監査の対象はブリーフ §C、特に観測射影・イベント可視性・拒否文言・用語集・後方互換・スコープ境界・隔離コピーでの実コマンドである。Pass 1 の既報 S01〜S04 は再判定せず、ソース上の存続と「それ以外」の追加漏洩候補だけを確認した。既報の S01 / S03 / S04 は現行 HEAD でも該当コードが残る。

## 対象と方法

- 実施日: 2026-12-04（JST）。
- 指定どおり `git archive HEAD` でリポジトリ外の隔離コピーを作成。対象 HEAD は `d01d564060c5da8b5a6cda02013952faef22fbca`（Pass 1 報告追加後）。履歴は実装基準 `096228790421e60997d406f246365a34e0a0e58f` → ブリーフ追加 `e3dffefa4b54c425706c89cc0cd5c922470a92ac` → Pass 1 報告追加 `d01d564060c5da8b5a6cda02013952faef22fbca`。実行・生成物は隔離コピー内に限った。
- 既存の `node_modules`、`.tools`、`artifacts/`、`.npm-cache` をコピーして依存・ツールを固定し、追加インストールは行わず、各指定コマンドを直列実行した。環境は Node v24.19.0 / npm 12.0.2。
- 監査はコード・仕様の一次確認と指定コマンドの実測。Pass 2 範囲外である実 Chrome / タッチ操作の再実行は行っていない。

## 観点Cの実測

### 観測射影・イベント・拒否文言

- `src/core/events.ts` の全20 `GameEvent.kind` と `src/core/observation.ts` の全フィルタ分岐、`src/web/messages.ts` の全イベント整形を照合した。一次ソースを読み取る小さな静的照合でも、イベント20種に対するフィルタ分岐・文言の欠落は各0件だった。
- 拒否理由は `REJECTION_TEXT: Record<CommandRejectionReason, string>` と網羅的 switch / `assertNever` によって文言を定義している。全28理由に文言があり、`formatCommandRejection` が詳細を括弧で添える。拒否ログは `visibleTo: [activePlayer]` として記録され、別勢力の固定視点には出ない。成功イベントログも記録時に閲覧者別に評価し、表示時に現在の視点で再フィルタされる。
- 観測射影の視界・凍結スナップショット・経済 / 行動枠 / VP の公開制御、技術・技術伝播予定・撃破数を公開する例外は M5a-05 の決定どおり。新たな視界外情報経路は静的確認では見つからなかった。
- 既報との重複確認: [S01](M5a-A01-sol-report.md) の `newlyRecruited` は現在も視界外敵の射影に入る（`observation.ts:302`）。[S03](M5a-A01-sol-report.md) の自軍戦闘イベントは可視となり、メッセージが地形・防衛補正を記す（`observation.ts:379`, `messages.ts:279`）。[S04](M5a-A01-sol-report.md) の決着前に作られたログは保存時の `visibleTo` が維持され、決着後の A/B 視点で過去ログを全公開しない（`controller.ts:407`）。これらは Pass 1 既報であり、新しい指摘として重複計上しない。
- Pass 1 の S02（タッチ操作）は本 Pass の実測対象外であり、Pass 2 で再現確認していない。

### 用語集・UI 文言

- [用語集 §M5a](../../glossary.md#戦場の霧観測射影視点切替) の `Unexplored / Explored / Visible`、記憶スナップショット、1歩外視認、`攻(?) / 射(?)`、秘匿経済、読み取り専用視点は実装の用語・公開境界と整合する。
- [決定ログ M5a-05](../../decisions/decision-log.md#L187) は技術・伝播予定・撃破数を公開と明記し、実装もそのとおり。M5a-06 と [M4B_RULE_CONFIG の用語](../../glossary.md#L288) の対応も一致する。
- 決着後の「どの視点でも全ログを読める」という用語集 [L289](../../glossary.md#L289) と実装との差、1歩外部隊で位置・HPのみとする用語集 [L272](../../glossary.md#L272) に対する追加フラグ、視界外戦闘ログの補正表示はそれぞれ既報 S04 / S01 / S03 に限られた。追加の用語・表示不整合は見つからなかった。

### 純粋性・後方互換・スコープ境界

- `src/core/` を `Math.random`、DOM、IO、時刻、タイマー、src/web への逆依存で検索した。該当語は `rng.ts` の説明コメントにある `Math.random` のみで、実行コード上の該当はなかった。
- `M3_RULE_CONFIG` は `M4A_RULE_CONFIG` を基に従来値を上書きし、`M3_RULE_CONFIG.fogEnabled === false`。M4A / M4B も false、`DEFAULT_RULE_CONFIG` は M4B を基に true。実装と M5a-06 の仕様が一致する。
- `src/` に AI 対戦実装はなく、M5b は設計境界への言及だけ。P2-UI-LAYOUT の本番レイアウト改修もなし。本番素材ファイル、および音声（BGM/SE）ファイルは追跡ファイルに見つからず、M5a の画面は従来の図形描画とインライン favicon の範囲にある。

## 隔離コピーでの指定コマンド

すべて隔離コピーで順番に実行し、終了コード 0 を確認した。

| コマンド | 終了コード | 結果 |
|---|---:|---|
| `npm run typecheck` | 0 | 成功 |
| `npm run quint:check` | 0 | 型検査・テスト・シミュレーション一式が成功 |
| `npm run formal:tlc` | 0 | toolchain smoke TLC、5 states generated / 4 distinct / queue 0 |
| `npm test` | 0 | 65 files / 2,218 tests passed（pretestの形式シミュレーション・trace生成を含む） |
| `npm run mbt:fresh` | 0 | 164 tests passed |
| `npm run mbt:f4:fresh` | 0 | 204 tests passed |
| `npm run mbt:f5:fresh` | 0 | 199 tests passed |
| `npm run mbt:f6:fresh` | 0 | 196 tests passed |
| `npm run build` | 0 | Vite build成功（21 modules） |

`tests/regressions/itf/` は `.gitkeep` のみ。隔離コピーと生成物を削除し、監査に起因するプロセスが残っていないことを確認した。監査前の元リポジトリは clean、監査中に指定ファイル以外の変更はない。

## 指摘（Blocker / Major / Minor / Question）

### Blocker

なし。

### Major

新規指摘なし。Pass 1 の S01・S03・S04 は上記のとおりソース上で存続しており、Pass 2 が解消済みとは判定しない。

### Minor

なし。

### Question

**Q01 · 未探索タイルへの移動拒否が与える情報の扱いを、正式に受容するか。**

- [M5a-T04 報告 §2](../tasks/M5a-T04-report.md#L35) は、未探索の隣接マスへの移動試行で、通行不能なら拒否・ヒントが出る制約を明記する。拒否文言は「進入できない地形」であり、詳細な地形名ではないが、試行したプレイヤーに当該マスの通行可否を伝える。
- [M5a-05](../../decisions/decision-log.md#L187) と [計画の P6-06](../../m5a-hybrid-fog-plan.md#L54) は視界外状態の非干渉・漏洩ゼロを掲げる一方、決定ログにこの拒否シグナルを許す例外の合意は見当たらない。T04報告上の既知制約だけでは、仕様上の受容を確認できない。
- 次の判断: この通行可否情報をゲーム上許容する例外として明記するか、拒否・ヒント経路を変えて視界外試行で結果が分からないようにするかを決める。したがって「情報漏洩ゼロ」の包括的達成は、この判断が済むまで未確定とする。

## 後片付け

- 隔離コピー `/tmp/m5a-a01-luna.mIQOXy` を削除済み。
- 監査中に開始した背景プロセスは残っていない。
- 元リポジトリは監査前 clean。保存対象はこの Pass 2 報告書のみ。commit は行っていない。
