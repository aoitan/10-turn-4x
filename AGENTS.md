# 10ターン4X の作業ルール

## 担当

| 工程 | 担当 |
| --- | --- |
| オーケストレーション・設計・計画 | Antigravity の Gemini 4 Neon |
| 実装・監査指摘の修正 | Claude Opus 5.5 / Claude Sonnet 5.5 |
| 独立監査・再監査 | Codex の GPT-6.2 Sol / GPT-6 Luna |

Antigravity で依頼を受けた Neon は、モデル指定が省略されてもこの分担で委譲し、送信後に担当とタスクを進捗に記録する。CLI で進められない場合は、該当アプリで担当モデルの新規セッションを開く。それもできない場合は、止まった工程、理由、担当モデル、貼り付け用の依頼文を報告する。

## 設計と実装

- Neon は仕様・決定ログ・作業計画を確認し、作業範囲、制約、完了条件、成果物、参照ファイルを `$task_prompt` にまとめる。計画が固まったらリポジトリルートで `agy --model "$implementation_model" -p "$task_prompt"` を実行する。モデル ID は `agy models` で確認し、`claude-opus-5-5-medium` または `claude-sonnet-5-5-medium` を指定する。重要な設計判断は Neon に戻す。
- Neon は出力と実際の差分を確認し、リポジトリ全体の必須チェックを実行して結果と未確認項目を記録する。権限で操作が保留された場合、CLI が終了コード 0 を返すこともある。[Antigravity CLI のヘッドレス実行](https://antigravity.google/docs/cli/headless/)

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
- ユーザーから直接頼まれた作業は、依頼を受けた環境で進める。重要な設計判断だけユーザーに確認する。

## 独立監査と再監査

- 監査依頼または監査ゲートがある場合、Neon はブリーフの各パスを `codex exec -C "$audit_dir" -s read-only -m "$audit_model" "$audit_prompt"` で別セッションに振る。`$audit_dir` は対象リビジョンの作業ディレクトリ、`$audit_model` はブリーフ指定の `gpt-6.2-sol` または `gpt-6-luna`。`$audit_prompt` には対象コミット、ブリーフのパス、担当範囲、参照仕様、合否基準、必須チェック、報告先を入れる。
- 監査担当はコードと検証結果を独立に確認し、所見、根拠、未確認項目、判定を返す。Neon が受け取った本文を `docs/handoffs/audits/` の指定先に保存する。書き込みが必要な検証には、対象リビジョンの隔離ディレクトリで `-s workspace-write` を使い、書き込みを検証成果物と報告書に限定する。製品コードの修正は実装担当が行う。
- Neon が監査結果を確認して判定を取りまとめる。Blocker または Major が残る場合は実装担当に差し戻し、修正したリビジョンで再監査する。承認の記録には必須項目の確認結果と Blocker・Major が各0件であることを含める。指定された監査を実行できない場合は、未実施の範囲と理由を報告する。
- 個別の監査対象と受け入れ条件は該当する作業計画・監査ブリーフを参照する。M14 の監査ゲートは [M14 ロードマップ §5](docs/m14-extension-roadmap.md#5-独立監査計画) に記載されている。
