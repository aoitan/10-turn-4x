# 10ターン4X の作業ルール

## 担当

| 工程 | 担当 |
| --- | --- |
| オーケストレーション・要件定義・仕様・計画・ドキュメント | Antigravity の Gemini 4 Neon（Orchestrator (Neon) 含む） |
| 実装・監査指摘の修正 | Claude Code の Claude Opus 5.5（設計・コア・形式検証・AI・バランス） / Claude Sonnet 5.5（島定義・UI・テスト・局所修正） |
| 独立監査・再監査 | Codex の GPT-6.2 Sol（本監査・形式・統合） / GPT-6 Luna（局所・再監査） |

- Antigravity で依頼を受けた親エージェント（`/goal` や Plan/Execute の実行側を含む）は、モデル指定が省略されてもこの分担で委譲し、送信後に担当とタスクを進捗に記録する。
- 要件定義・仕様書・計画・進捗・ドキュメントの執筆、および委譲結果の軽微な手直しや整合取りは Neon 側で直接編集してよい。まとまった機能実装・コード変更・監査指摘の本体修正は直接書かず、必ず実装担当（Claude Code）へ委譲する。
- Plan/Execute モードで計画を実行側へ渡す場合は、実行側が直接実装する手順ではなく、`claude -p` への委譲・差分確認・必須チェック・`codex exec` による独立監査を実行する手順を計画に書く。
- `claude` や `codex` の呼び出しは外部通信・認証を伴うため、サンドボックス外実行（`BypassSandbox: true`）を使う。CLI で進められない場合は、該当アプリで担当モデルの新規セッションを開く。それもできない場合は、`/goal` 中であっても自力実装へフォールバックせず、止まった工程、理由、担当モデル、貼り付け用の依頼文を報告する。

## 設計と実装

- Neon は仕様・決定ログ・作業計画を確認し、作業範囲、制約、完了条件、成果物、参照ファイルを `$task_prompt` にまとめる。計画が固まったらリポジトリルートで `claude -p --model opus "$task_prompt"`（設計・コア・形式検証・AI・バランス）または `claude -p --model sonnet "$task_prompt"`（島定義・UI・テスト・局所修正）を実行して委譲する。重要な設計判断は Neon に戻す。
- Neon は出力と実際の差分を `git status`・`git diff` で確認し、必要なら軽微な整合修正を行ったうえで、リポジトリ全体の必須チェックを実行して結果と未確認項目を記録する。

## 正本

- ルールの意図は [`docs/spec/current-rules.md`](docs/spec/current-rules.md)、決めた理由は `docs/decisions/decision-log.md`、現行の数値は `src/core/ruleset.ts` の `DEFAULT_RULE_CONFIG` と `src/core/islands/` を正とする。
- Quint は仕様の検査と TS の照合に使う。縮小した数値を含むので、ゲームの値として引用しない。検証済みの範囲は `docs/spec/v3-traceability.md` で確認する。
- Quint と TS が食い違ったら仕様で判定する。仕様で決まらなければユーザーに聞き、決定を decision-log に残してから直す。
- F0〜F8 の `.qnt` は変更しない。新しい規則は F9 か新しいモデルで検証する。凍結対象の一覧は [M14 ロードマップ §3](docs/m14-extension-roadmap.md#3-後続実装エージェント向けハンドオフガイド) にある。

## 変更と完了条件

コードの変更は共通で `npm run typecheck`・`npm run build`・`npm test` を通す。CI も同じ3つを実行する。TLC・Apalache による網羅検査（`quint:verify:*`）は CI に含まれない。

| 変えるもの | 追加で必要なこと |
| --- | --- |
| ルールの挙動（`src/core/`） | `current-rules.md` と TS を揃え、対応する `quint:verify:*` と `mbt:*:fresh` を通す。既存モデルの範囲外なら検証方法を先に決める |
| 効果・島 | [島の制作ガイド](docs/guides/creating-a-new-island.md) に従う。F9 は `quint:verify:f9`・`mbt:f9:fresh`・`formal:mutation:f9` を別途実行する |
| AI（`src/core/ai.ts`・`src/sim/`） | 霧で隠れた情報を判断に使わない。例外は研究用の全情報 MCTS だけ |
| 数値バランス | `npm run sim:balance` か [`scripts/balance-research/`](scripts/balance-research/README.md) で測る。霧を守る AI と全情報 MCTS の結果を混ぜず、情報前提・シード・局数を添えて残す |
| 画像 | `asset-request` スキルを使う |

- `quint:verify:all` は全スイートを直列に実行するので1時間以上かかる。普段は変更に対応するスイートだけを選ぶ（例: `npm run quint:verify:all -- m8a f9`）。形式検証のスイートは同時に実行しない。
- 実行しなかった検証は、理由とともに報告する。
- Claude Code や Codex でユーザーから直接頼まれた作業は、Neon の計画を待たずに進めてよい（Antigravity で受けた作業の委譲ルールは解除しない）。重要な設計判断だけユーザーに確認する。

## 独立監査と再監査

- コード変更を伴う実装タスク（`/goal` 含む）、監査依頼、または作業計画の監査ゲートがある場合、Neon は実装から独立した Codex セッションへ `codex exec -C "$audit_dir" -s read-only -m "$audit_model" "$audit_prompt"` で監査を振る。`$audit_dir` は対象リビジョンの作業ディレクトリ、`$audit_model` は本監査・形式・統合なら `gpt-6.2-sol`、局所・再監査なら `gpt-6-luna`（ブリーフがある場合はその指定に従う）。`$audit_prompt` には対象コミットまたは差分範囲、担当範囲、参照仕様、合否基準、必須チェック、報告先（ブリーフがある場合はそのパス）を入れる。ブリーフが無い通常実装でも、Neon が対象差分・観点・参照仕様をまとめて最低1パス独立監査を通す。
- 監査担当はコードと検証結果を独立に確認し、所見、根拠、未確認項目、判定を返す。Neon が受け取った本文を `docs/handoffs/audits/` の指定先に保存する。書き込みが必要な検証には、対象リビジョンの隔離ディレクトリで `-s workspace-write` を使い、書き込みを検証成果物と報告書に限定する。監査指摘の本体修正は実装担当が行う。
- Neon が監査結果を確認して判定を取りまとめる。Blocker または Major が残る場合は実装担当に差し戻し、修正したリビジョンで再監査する。承認の記録には必須項目の確認結果と Blocker・Major が各0件であることを含める。指定された監査を実行できない場合は、未実施の範囲と理由を報告する。
- 個別の監査対象と受け入れ条件は該当する作業計画・監査ブリーフを参照する。M14 の監査ゲートは [M14 ロードマップ §5](docs/m14-extension-roadmap.md#5-独立監査計画) に記載されている。
