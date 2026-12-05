# M7a-fix1: M7a-A01 監査指摘修正（長期局の強制終了完走・自動徴兵表記）

## 目的

[`M7a-A01-sol-report.md`](../audits/M7a-A01-sol-report.md) の指摘（Major 1 件・Minor 1 件）を TDD（Red → Green）で解消し、`docs/reports/M7a-balance-sweep.md` を最新出力で更新する。

## 厳守制約

- `formal/` 全 20 本の `.qnt`・`src/core/`・`src/web/`・`index.html`・`tests/mbt/` は **一切変更しない**。
- `tests/regressions/itf/` は `.gitkeep` のみ維持する。
- 既存 Vite（PID `73394` / port `5173`）には絶対に触れない。
- 日本語でコミットすること（コミットメッセージにバッククォートは使わない）。

## 修正内容

### 1. Major 1: 上限到達後の強制終了予算を残ターン数＋遺跡キューから計算し、必ず `Finished` で終える（`src/sim/policies.ts`）

- 現行：`while (state.status === "Playing" && commands.length < maxTotal + 64)` で強制終了枠を固定 64 手にしているため、`maxTurns: 100` 等の上限到達時に決着前にループを抜け、`Playing / NoWinner / vp=0` のまま引き分けに誤集計されていた。
- 修正：
  1. 通常探索ループを `while (state.status === "Playing" && commands.length < maxTotal)` に分離する。
  2. 通常ループ終了後にまだ `state.status === "Playing"` であれば、残り手番数と保留遺跡キュー数から有限かつ十分な強制終了予算を算出して完走ループを回す：
     ```ts
     const remainingTurns = Math.max(1, state.config.maxTurns - state.turn + 1)
     const closingBudget = remainingTurns * 2 + state.pendingRuinsChoices.length + 16
     const hardLimit = commands.length + Math.max(64, closingBudget)
     while (state.status === "Playing" && commands.length < hardLimit) {
       ...
     }
     ```
  3. もし `state.status !== "Finished"` のまま抜けた場合は例外を投げ、未決着局を引き分け集計に混ぜない。
  4. あわせて `record` では `applyAiCommand` / `stepAiPlayer` が返したイベントの `e.kind === "RecruitMisfired"` を数えて `recruitMisfireCount` を正確に計測し、不要な毎手 `enumerateLegalCommands` 呼び出しを省く（テストで `RecruitMisfired` の増加・自動配置時は増加しないことも確認する）。
  5. `out.decision === null` / `!out.advanced` の通常ループ早期脱出時も未決着のまま残らないよう強制終了ループへ引き継ぐ。

### 2. Minor 1: `targetTile` 省略徴兵の短縮表記を結果断定しない文言に改める（`src/sim/actions.ts`）

- `formatCommandShort(cmd)` の `case "Recruit":` を次のように変更する：
  ```ts
  case "Recruit":
    return cmd.targetTile === undefined ? "徴兵(配置先自動)" : `徴兵@${cmd.targetTile}`
  ```

### 3. TDD Red → Green（`tests/unit/sim-m7a.test.ts`）

まずテストに以下を追加して Red を確認する：
1. **長期局完走テスト（Major 1 再現）**：`Sol` 指摘と同一条件（`grid7x7_hex`, `maxTurns: 100, economicVictoryTiles: 1000, initialHp: 10000, techEnabled: false`, `maxTotalSteps: 320`）および `maxTurns: 30` 条件、`RuinsRewardChoice` 中に `maxTotalSteps` 到達する条件のすべてで、`playSimMatch` が `status === "Finished"`（`winner !== "NoWinner"`, `turns === config.maxTurns`, `vpA + vpB > 0` かつ `replayMatchCommands` が最終状態まで完全一致）を返すこと。
2. **自動徴兵表記テスト（Minor 1）**：`formatCommandShort({ kind: "Recruit" }) === "徴兵(配置先自動)"` であり、`"満杯不発"` と断定しないこと、および自動徴兵成功時に `recruitMisfireCount === 0` となること。

Red 確認後に `src/sim/policies.ts` と `src/sim/actions.ts` を修正して Green を確認する。

### 4. 実測レポート再生成と検証・コミット

1. `npm run sim:balance -- --out docs/reports/M7a-balance-sweep.md` を再実行し、保存済みレポートを更新する（`ruins-treasury-only` 等の自動徴兵リプレイ表記が `"徴兵(配置先自動)"` に直っていることを確認）。
2. `npm run typecheck && npm run build && npx vitest run tests/unit/sim-m7a.test.ts tests/unit/core-purity.test.ts tests/unit/web-boundary.test.ts` が全て exit 0。
3. `git diff --name-only v0.6-m6b-approved..HEAD` に禁止領域（`formal/`・`src/core/`・`src/web/`・`index.html`・`tests/mbt/`）がないこと、`tests/regressions/itf/` が `.gitkeep` のみであることを確認。
4. `docs/handoffs/tasks/M7a-fix1-report.md` を作成し、修正ファイル・テスト・再生成レポート・報告書を日本語（バッククォートなし）でコミットする。
