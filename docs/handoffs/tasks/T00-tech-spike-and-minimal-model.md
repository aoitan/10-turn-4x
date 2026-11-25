# 実装タスク指示書 T00：技術検証の残り

- **マイルストーン**: M0
- **担当モデル**: Claude Code (Opus 5.5)
- **作業ディレクトリ**: /Users/aoitan/workspace/100apps/10-turn-4x
- **前提**: ゲーム本体は実装しない。Java 21・Quint・Apalache・TLC・Vitest・fast-checkは導入済み（`README.md`）
- **実行入口**: `npx quint` は使わず、`./scripts/quint` または `npm run quint --` を使う（システムのJava 17ではなく `.tools` のJava 21を使うため）

## 1. 厳守ルール

- 仕様正本（v0.2）の【決定】を変えない。
- 追加する依存は `typescript`、`@types/node`、`vite` だけ（`npm install --save-dev --save-exact typescript @types/node vite` でバージョン固定。`^` や `~` を付けない）。
- オーケストレーターが事前配置した読取専用スナップショット `docs/spec/game-design-v0.2.md` は改変・削除しないこと（Claude Code からの Google Docs 直接アクセスは不要）。
- TDD（失敗テスト先行→最小実装→リファクタ）。
- Git コミットメッセージは日本語で書き、バッククォートを含めないこと。また、追加したテストケースをコミットメッセージに列挙すること。
- Apalache と TLC は同一のローカル検査サーバー（port 8822）を使用するため、必ず順番に（直列で）実行すること。並列実行禁止。

## 2. 作業内容

1. `git init`。既存の `.gitignore` に `dist/` などを追加（`.tools/`、`artifacts/`、`_apalache-out/`、`.vitest/` は登録済みであることを維持）。
2. `docs/spec/game-design-v0.2.md` の保全・整合確認：オーケストレーターが Google Docs 正本から取得・事前配置した全文スナップショット（読取専用・正本URL・取得日明記）が改変・欠落なく配置されていることを確認する。
3. `docs/decisions/open-questions.md` と `docs/decisions/decision-log.md`：計画書 `docs/initial-implementation-plan.md` §2 を転記。§2.0（D-11・D-12・D-13 および `#4→#1`・`#3` 適用境界を含む）は決定済み事項として記録し、D-02・D-04・D-05・I-02・I-03 の暫定採用および M3 以降へ送った未確定論点と分けて記載する。
4. `tsconfig.json`（strict）、`vitest.config.ts` を作成。`package.json` に `typecheck`（`tsc --noEmit`）と `quint:check`（`formal:typecheck`、`formal:test`、`formal:simulate:poc` 等を含む高速チェック）スクリプトを追加する。
5. `formal/poc_minimal.qnt`：3ノード直線、2勢力・各1部隊、中央マスの同着。`invNoStacking`、`witnessNoConflictYet`（違反が期待）、runテスト2本以上、`weakFair` 付きの時相性質1本（および決着しないよう壊した比較用の定義またはテスト手段を用意し、受け入れ条件9を検証可能にする）。
6. `tests/mbt/itf-smoke.test.ts` とパーサー：`#bigint`・`#set`・`#map`・`#tup`・`{tag, value}`、`mbt::actionTaken`・`mbt::nondetPicks` を型安全に読む。境界値（負数・空集合・入れ子のmap・大きな整数）と fast-check 1本を含む。また、クリーン環境で `npm test` を単体実行しても `artifacts/poc.itf.json` 不在で落ちないよう、`package.json` の `pretest`（例：`formal:simulate:poc` を追加して `pretest` に組み込む）で自動生成する構成にする（既存の `formal:simulate` も維持し `tests/toolchain-smoke.test.ts` が壊れないようにする）。
7. `scripts/run-quint-suite.mjs`：バージョン（Node/Quint/Java/Apalache）、成否、所要時間(ms)、TLC状態数（generated/distinct）、`--max-steps`、制約・未検証範囲を `docs/handoffs/reports/latest-verification.md` にMarkdownで出力。値はツール出力からパースして取り、固定値を書かない。

## 3. 受け入れ条件

1. `npm run check:toolchain` が成功（既存の確認が壊れていない）
2. `npx tsc --noEmit` が終了コード 0
3. `./scripts/quint typecheck formal/poc_minimal.qnt` が終了コード 0
4. `./scripts/quint test formal/poc_minimal.qnt` が全PASS
5. `./scripts/quint run formal/poc_minimal.qnt --mbt --seed=1 --max-samples=10 --max-steps=5 --out-itf=artifacts/poc.itf.json` がITFを生成し、`mbt::actionTaken` を含む
6. `./scripts/quint verify formal/poc_minimal.qnt --backend=apalache --max-steps=5 --invariant=invNoStacking` がPASS
7. `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --invariant=invNoStacking` がPASSし、状態数を出力
8. `witnessNoConflictYet` が両バックエンドで違反になり（終了コード1）、**Apalacheで**反例ITF（例：`artifacts/poc-witness.itf.json`）を出力する
9. `weakFair` 付き時相性質がTLCでPASSし、決着しないよう壊した版では違反になる
10. クリーン状態（`rm -f artifacts/poc.itf.json` 後）での `npm test` が全PASS
11. `node scripts/run-quint-suite.mjs` が終了コード 0 でレポートを出力する

ApalacheとTLCは順番に実行する（同じ検査サーバーを使うため）。

## 4. 完了報告

`docs/handoffs/tasks/T00-report.md` に、変更ファイル、実測値、各条件の実行ログ抜粋、追加テスト、T01への申し送りを書く。
