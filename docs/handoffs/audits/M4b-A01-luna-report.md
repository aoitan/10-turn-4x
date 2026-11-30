# M4b-A01 独立監査レポート — Pass 2（GPT-6 Luna）

- 監査対象: `git archive HEAD` の隔離コピー
- 監査時 HEAD: `3b4fa394b081d80dd0fa491a2132ae80272e8f1c`（監査指示書コミット）
- 実装対象コミット: `f75299e`（監査 HEAD の親）
- 判定: **Pass 2 の対象項目は PASS。指摘 0 件。**

## 実施と実測

リポジトリ外の一時ディレクトリ `/tmp/m4b-a01-luna.Wv9MdF/repo` に `git archive HEAD` を展開し、全確認コマンドを隔離コピー内で実行した。Git 管理外で archive に含まれないプロジェクトツール `.tools/java` と `.tools/quint` のみ同コピーへ配置し、`npm ci` 後に検証した。隔離コピーは終了時の cleanup trap で削除済みであり、当該コピーを参照する検証プロセスも残っていない。

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | 終了コード 0 |
| `npm run quint:check` | 終了コード 0 |
| `npm test` | 終了コード 0（pretest を含む） |
| `npm run mbt:fresh` | 終了コード 0 |
| `npm run mbt:f4:fresh` | 終了コード 0 |
| `npm run mbt:f5:fresh` | 終了コード 0 |
| `npm run build` | 終了コード 0 |

`tests/regressions/itf/` は `.gitkeep` のみだった。`formal/` 以下の `.qnt` は16本で、すべての SHA-256 が `docs/handoffs/reports/m4b-verification.md` の記録値と一致し、不一致は0件だった。M1〜M4a の14本は同報告の M4a 値とも一致する旨が記録され、F5 の2本は同報告で M4b 新規として記録されている。

## 仕様・文言・設定の照合

- `src/core/types.ts` の `COMMAND_REJECTION_REASONS` は28件。`docs/glossary.md` に28件すべてのコード名があり、`tests/unit/web-m4b-messages.test.ts` は28件すべての日本語文言の掲載も照合する。テストはパスした。
- `src/core/events.ts` の `GAME_EVENT_KINDS` は20件。用語集に20件すべてのコード名があり、同テストで件数と掲載を照合する。テストはパスした。
- 撃破原因は `MeleeFirstStrike`、`MeleeCounter`、`RangedFirstStrike`、`RangedCounter` の4件。用語集に4原因が列挙され、メッセージテストは4種類の文言が互いに異なることを検証する。
- `VpBreakdown` は8つの得点項目（接続・飛地・資金・撃破・施設・科学・遺跡・技術）と合計値を定義する。テストは全項目表示と技術点表示を検証する。
- 用語集の M4b 用語・技術名・長距離関連語・拒否理由・イベントコードの掲載テストは成功。用語集本文に旧節の表記 `M4b 以降（未実装）` はない。過去の M4a 監査・タスク文書にある「拒否理由20種」は当時の履歴記述であり、現行用語集の件数とは別である。
- `RuleConfig` の M4b 追加キーは17件。`DEFAULT_RULE_CONFIG` は技術有効化、技術コスト、伝播遅延、施設加算、追加研究、長距離攻撃、技術VPの17規定値を持ち、resolver テストで値を照合する。`M4A_RULE_CONFIG` と `M3_RULE_CONFIG` は M4b 効果のスイッチ（技術・戦闘技術要件・内政加算・ファンブル率・技術VP）を無効値に保つテストがある。M3/M4a と既定値間の他キー同値もテスト対象で、`npm test` は成功した。

## コア境界とスコープ

- `src/core/` を検索し、DOM (`document` / `window`)、IO (`fetch` / storage / process)、時刻 (`Date`) の参照、`src/web` への import は見つからなかった。`Math.random` の文字列は `src/core/rng.ts` の「使用しない」というコメントだけにあり、実行コードの利用はない。コアの依存はコア内モジュールに閉じている。
- M4b 対象外の霧、AI、BGM、SE は実装として混入していない。`docs/glossary.md` は対象外と明記し、`docs/decisions/open-questions.md` は AI・BGM・SE を後続扱いとしている。`P2-UI-LAYOUT` も open questions の合意どおり後回しである。

## 作業ツリー

監査開始時点で `docs/handoffs/audits/M4b-A01-sol-report.md` が未追跡だった。内容は変更していない。この Pass 2 で追加したファイルは本レポートのみで、他の既存変更は行っていない。
