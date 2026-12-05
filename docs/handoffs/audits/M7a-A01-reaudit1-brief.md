# M7a-A01 統合再監査ブリーフ（Re-audit 1: Codex Sol）

## 対象と基準

- **作業ブランチ**: `m7a`
- **比較基準タグ**: `v0.6-m6b-approved`（`45d74d8`）
- **前回監査報告書・修正**:
  - Pass 1（Sol）: `docs/handoffs/audits/M7a-A01-sol-report.md`（Major 1・Minor 1）
  - Pass 2（Luna）: `docs/handoffs/audits/M7a-A01-luna-report.md`（APPROVE 0/0/0/0）
  - 修正指示・報告: `docs/handoffs/tasks/M7a-fix1.md`、`docs/handoffs/tasks/M7a-fix1-report.md`
  - 実測レポート: `docs/reports/M7a-balance-sweep.md`

## 厳守手順（最初の 1 コマンド目から隔離）

1. **最初のコマンドから** 隔離コピー（`git archive HEAD` で一時ディレクトリへ展開）内でのみ typecheck / vitest / build / `sim:balance` / プローブを実行すること。
2. Vite / Vitest が元リポジトリの `node_modules/.vite` を書き換えないよう、隔離コピー内の `vite.config.ts` / `vitest.config.ts` の `cacheDir` を隔離コピー内パスに設定し、`--configLoader runner` を使うこと。
3. 監査の開始前・終了後に元リポジトリ `node_modules/.vite` の存在・`stat`（inode / mtime / size）を記録し、差分ゼロを証明すること。
4. 既存のバックグラウンド Vite（PID `73394` / port `5173`）には絶対に触れない。
5. 終了時に作成した一時ディレクトリをすべて削除し、OS `TMPDIR` の `SANY*` 件数差分が `+0` であることを確認する。
6. **出力先 `docs/handoffs/audits/M7a-A01-audit-report.md` 以外の作業ツリーファイルは一切変更しない。**

## 監査項目

### 1. Pass 1 Sol 指摘の解消確認
- **Major 1（長期局強制終了の完走保証）**:
  - `src/sim/policies.ts` の通常ループと強制終了ループの分離、残りターン数＋保留遺跡キュー数に基づく予算計算、および未決着時例外送出を確認する。
  - 隔離コピー内で以下の実プローブを実行し、すべて `status === "Finished"`・`winner !== "NoWinner"`・`vpA + vpB > 0`（または仕様どおりの決着）かつ `replayMatchCommands` 完全一致を検証する：
    1. `Sol` 指摘の再現条件（`grid7x7_hex`, `maxTurns: 100`, `economicVictoryTiles: 1000`, `initialHp: 10000`, `techEnabled: false`, `maxTotalSteps: 320`）。
    2. `maxTurns: 30` 上記同系条件。
    3. **遺跡報酬選択（`RuinsRewardChoice`）中に `maxTotalSteps` 上限へ到達する局面** を実際に作り、強制終了で候補選択とターン進行を最後まで完走して `Finished` になること。
- **Minor 1（省略徴兵の短縮表記）**:
  - `src/sim/actions.ts` の `formatCommandShort({ kind: "Recruit" })` が `"徴兵(配置先自動)"` であり、`docs/reports/M7a-balance-sweep.md` 内に `"満杯不発"` の誤記が 0 件であること。
  - `policies.ts` の `recruitMisfireCount` が `RecruitMisfired` イベントと一致し、自動配置成功時は増加せず不発時のみ増加すること。

### 2. 再生成された `docs/reports/M7a-balance-sweep.md` とシミュレーション健全性の統合確認
- 隔離コピー内で `npm run sim:balance -- --out .audit/full.md` を実行し、所要時間行以外の全表・全リプレイ（`情報前提 (infoRegime)`・`fogEnabled` 3 箇所明記・全リプレイ再現）が `docs/reports/M7a-balance-sweep.md` と一致すること。
- Pass 2 Luna の不変条件統合確認：
  - `git diff --name-only v0.6-m6b-approved..HEAD` に `formal/`・`src/core/`・`src/web/`・`index.html`・`tests/mbt/` の差分が 0 件。
  - `formal/*.qnt`・`formal/witnesses/*.qnt` 全 20 本の SHA-256 が基準タグと一致。
  - `src/web/` 6 ファイル固定、`tests/regressions/itf/` が `.gitkeep` のみ。
  - 隔離コピー内で `npm run typecheck`、`npx --no-install vitest run tests/unit --configLoader runner`（全ユニットテスト、63 ファイル以上）、`npm run build -- --configLoader runner` がすべて exit 0。
  - OS `TMPDIR` `SANY*` 差分 `+0`、一時ディレクトリ残存 `0`。

## 出力

- `docs/handoffs/audits/M7a-A01-audit-report.md` のみを日本語で新規作成し、Major 1・Minor 1 の解消判定、プローブ結果、Pass 2 不変条件、後片付け証跡、総合 Verdict（`APPROVE` / `REQUEST_CHANGES`）および Blocker/Major/Minor/Question 件数を記載する。
