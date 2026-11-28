# 独立監査指示書：M4a-A01（M4a 7地形・施設3種・徴兵・行動枠・科学基礎・決定論RNG）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: M4a 完了状態（`M4a-T01`〜`M4a-T04`、最新コミット `432653c` まで）
- **参照すべき正本・仕様資料**:
  - [`docs/m4a-domestic-terrain-plan.md`](../../m4a-domestic-terrain-plan.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§6〜§8 `M4a-01`〜`M4a-09`、`ADR-M4a-01`）
  - [`docs/decisions/open-questions.md`](../../decisions/open-questions.md)
  - [`docs/glossary.md`](../../glossary.md)
  - [`docs/handoffs/reports/m4a-verification.md`](../reports/m4a-verification.md)（参考対象。必ず生ログと形式モデル原本で裏取りすること）
- **監査体制と出力**:
  1. **Pass 1（GPT-6.2 Sol）**: `docs/handoffs/audits/M4a-A01-sol-report.md` — 形式モデル F4 / Witness / TS コア / 破壊テスト / ミューテーション / **実ヘッドレス Chrome DOM 検証** を中心とした論理・動作監査。
  2. **Pass 2（GPT-6 Luna）**: `docs/handoffs/audits/M4a-A01-luna-report.md` — 網羅エッジケース、20種拒否理由・16種イベント、用語集・決定ログ整合、`src/core` 純粋性（`Math.random`・IO 排除）、M4b 範囲外機能の混入防止チェック。
  3. **統合判定（GPT-6.2 Sol）**: `docs/handoffs/audits/M4a-A01-audit-report.md` — Pass 1・Pass 2 を統合し、`APPROVE` または `REQUEST_CHANGES`（Blocker / Major / Minor / Question 分類）を確定する。

---

## 0. 独立監査の厳守ルール

1. **実装報告（`M4a-T01-report.md`〜`M4a-T04-report.md`）を鵜呑みにしない**。必ず形式モデル `.qnt`、生ログ、TS ソース、自身でのコマンド再実行、実ブラウザ Chrome 操作という一次情報から裏付けること。
2. リポジトリ外に `git archive HEAD` で隔離コピーを作成して検証・破壊テストを行い、完了後は一時ディレクトリと背景プロセス（Chrome / Java / Node）をすべて削除し、リポジトリの差分を監査報告書のみにすること。
3. Quint / Apalache / TLC を実行する場合は **必ず直列（Apalache サーバー終了・JVM 不在確認後に TLC を起動）** にすること。
4. `tests/regressions/itf/` には `.gitkeep` 以外のファイルを残さないこと。

---

## 1. 監査観点（Pass 1: Sol / Pass 2: Luna）

### A. 形式モデル・プロセス衛生・モデル-実装照合（主に Pass 1 / Sol）
1. **既存 M1〜M3 モデルの無改変**: `formal/` の M1〜M3 `.qnt` 12本の SHA-256 が `docs/handoffs/reports/m3-verification.md` と完全一致すること。
2. **F4 形式モデルと `ADR-M4a-01` の妥当性**: `formal/f4_domestic_combat.qnt`・`formal/witnesses/f4_witnesses.qnt`・`m4a-verification.md`（22/22 PASS）および生ログ `artifacts/m4a-suite/*.log`（Apalache JVM 不在後に TLC 起動しているか）・Witness 8本（`W4-01`〜`W4-08`）の実際のトレースを直接点検すること。`f4_main` / `f4_two_turns` / `f4_recruit` / `f4_ten_turns` と `f4_mbt`・`f4_combat_mbt` の設計・制約表記に虚偽や抜け穴がないか。
3. **TS コア状態機械・純粋 RNG・独立破壊テスト**:
   - `src/core/{types,ruleset,rng,events,map-graph,supply,validation,economy,victory,resolver,engine}.ts` の境界チェック：
     - `D-08`（歩く前・自国陸マス・同種1基上限・即時費用控除・手番中資金即時利用）、`C-03`（先着は地形基礎のみ）、防衛施設最低ダメ1＆占領破壊 vs 経済/科学存続
     - `D-09`（首都優先/隣接接続昇順・`newlyRecruited` 次T解除・配置時通行回数不変・満杯不発時のコスト不消費＋小ボーナス・複数体追加 `A2, A3...`）
     - `D-05`（手番開始時所持金による枠拡張・手番中不変）
     - `D-07`①（`Hill` は `stationedAtTurnStart` 一致時先制 `+1`、`Forest` は被攻撃側 `-1`、反撃不変）、`Ruins` 高々1回探索
     - `rng.ts`（Mulberry32、シード決定論、会心先制のみ・反撃なし、`critRatePercent = 0` 無効化）
     - `grid7x7_hex` 7地形上下鏡映対称性、`M3_RULE_CONFIG` 後方互換（M3 `F0` MBT 無傷）
   - TS コアまたは MBT に独自のミューテーションや逆例テストを当てて偽陰性がないか確認すること。

### B. 実ブラウザ（Headless Chrome）DOM 操作・視認性・機能検証（主に Pass 1 / Sol）
Vite 本番ビルドを localhost で起動し、実際の Chrome（Chrome DevTools Protocol 等）で操作して確認すること：
1. **7×7 ヘクス盤面の視認性**: 全7地形（平・森・丘・資源・遺跡・山・海）および施設バッジ・領有・接続/飛地・ユニット表示に文字の重なりや判読不能がないか。
2. **M4a UI 操作一式**:
   - 施設3種（`経済`/`科学`/`防衛`）の建設、不可時の disabled / 無制限モードでの拒否理由表示
   - 徴兵（候補1マス即配置、候補2マス以上の選択待ち→決定、満杯時の不発小ボーナスとログ/HUD 反映）
   - **`海へ進入可（航路テスト）` チェックボックス**: ON で海へ移動でき、2回通行で「航路」になり、海を挟んだ対岸領土が接続し、かつ海自体は領有・生産されないこと
   - 7項目 VP 内訳と状況 HUD（資金・科学・行動枠 残り/上限・施設数・遺跡探索数・シード）の一致
3. **キーボード・フォーカス操作**:
   - `Tab` で移したフォーカス先での `Enter`/`Space`・矢印/WASD/QEZC・`Esc` の動作
   - **注目点**: `M4a-T04-report.md` §6 で報告された「建設ボタンを押すとボタンが無効になってフォーカスが外れる場合がある」挙動が実際のキーボード操作に重大な支障（操作不能・迷子・不整合）を与えないか実地評価すること。

### C. エッジケース網羅・規約・コマンド検証（主に Pass 2 / Luna + Sol）
1. **20種拒否理由・16種イベント・UI 境界**:
   - `COMMAND_REJECTION_REASONS` 20種・`GAME_EVENT_KINDS` 16種がすべて画面・メッセージ・用語集で一致しているか。
   - M4b 送り項目（技術ツリー・技術伝播・追加研究・科学勝利・長距離攻撃・霧・AI・BGM/SE）が誤って混入していないか。
   - `src/core/` に `Math.random`・DOM・IO・時刻依存がないこと。
2. **必須コマンド再実行（隔離コピー上）**:
   - `npm run typecheck`
   - `npm run quint:check`
   - `npm test`（`tests/unit/` + `tests/mbt/`）
   - `npm run mbt:fresh`
   - `npm run mbt:f4:fresh`
   - `npm run build`
   - 14本の `.qnt` SHA-256 照合、`tests/regressions/itf/` に `.gitkeep` 以外がないこと。

---

## 2. 判定基準

- **`APPROVE`**: Blocker 0件 **かつ** Major 0件 **かつ** Minor 0件（または合理的理由に基づく ADR 受容済み）。
- **`REQUEST_CHANGES`**: Blocker / Major / 未解決 Minor がある場合（再現手順と最小修正要件を明記）。
