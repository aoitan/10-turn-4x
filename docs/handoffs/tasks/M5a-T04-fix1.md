# タスク定義書: M5a-T04-fix1 — M5a-A01 指摘（S01〜S04・Q01）一括修正（TDD 厳守）

- **親ベースライン**: `607be23`（`M5a-A01` Pass 1 Sol / Pass 2 Luna 報告書コミット済み）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - [`docs/handoffs/audits/M5a-A01-sol-report.md`](../audits/M5a-A01-sol-report.md)（`S01`〜`S04`）
  - [`docs/handoffs/audits/M5a-A01-luna-report.md`](../audits/M5a-A01-luna-report.md)（`Q01`）
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§10 `M5a-01`〜`M5a-06`）
  - [`docs/glossary.md`](../../glossary.md)

---

## 0. 絶対に守る制約
1. **形式モデル不変**: `formal/` 配下全 18 本の `.qnt`（`formal/*.qnt`, `formal/witnesses/*.qnt`）は一切変更しない。
2. **スコープ維持**: `P2-UI-LAYOUT`（スマホ幅での手番終了/徴兵メニュー配置・スクロール戻し・不発表記）、`M5b`（AI）、本番素材、BGM/SE は変更・混入しない。`index.html` のインライン SVG favicon を維持する。
3. **TDD（Red → Green → Refactor）**: 各指摘（`S01`〜`S04`）について先に失敗する回帰テストを追加・実行して Red を確認してから本体を修正し、Green にすること。
4. **回帰フォルダ・非バッククォート原則**: `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 修正項目（`S01`〜`S04` ＋ `Q01`）

### `S01`（Major）: 視界外敵ユニットの `newlyRecruited` 秘匿
- **箇所**:
  - [`src/core/observation.ts`](../../../src/core/observation.ts): `ObservedUnit.newlyRecruited` の型を `boolean | null` に変更し、`projectObservation` 内で `isPublic || u.owner === viewer || visible.has(u.pos) ? u.newlyRecruited : null` とする（霧 ON・進行中・視界外 `Unexplored`/`Explored` の敵ユニットでは `null` として徴兵直後フラグを漏らさない）。`src/core/engine.ts` の再エクスポート互換を維持する。
  - [`src/web/board.ts`](../../../src/web/board.ts): `unit.newlyRecruited === true` のときのみ「新・行動済」や該当属性/表示を出す（`board.ts:236`, `399`, `415` 等で `=== true` を明示）。
  - [`src/web/controller.ts`](../../../src/web/controller.ts): `describeTileDetail`（`L335` 付近）で `seenUnit.newlyRecruited === true ? "、今ターン徴兵" : ""` のみ表示する。
  - [`tests/mbt/f6-state-projection.ts`](../../../tests/mbt/f6-state-projection.ts): `L218` 付近の検査で、視界外（`obs.tiles[String(u.pos)]?.visibility !== "Visible"` かつ `u.owner !== viewer` かつ進行中・霧 ON）は `u.newlyRecruited === null` であることを必須アサートし、それ以外は `u.newlyRecruited === real.newlyRecruited` をアサートする。`tests/unit/core-m5a-fog.test.ts`・`tests/mbt/f6-model.test.ts`・`tests/mbt/helpers/f6-engine-mutations.ts` があれば整合させる。
- **回帰テスト**:
  - `tests/unit/core-m5a-fog.test.ts`: 霧 ON・進行中に 1 歩外（`Unexplored`/`Explored`）へ敵が徴兵した新兵（位置・HP 同一）について `newlyRecruited` が `null` になり、真値の `newlyRecruited` を反転しても `projectObservation` が完全一致すること。
  - `tests/unit/web-m5a-fog.test.ts`: 未探索・1 歩外の敵新兵で SVG に「新・行動済」が出ず、タイル詳細にも「今ターン徴兵」が出ないこと。

### `S02`（Major）: 390×844 タッチ入力で非カーソルマスへの初回タップが消える問題
- **箇所**:
  - [`src/web/focus.ts`](../../../src/web/focus.ts) & [`src/web/main.ts`](../../../src/web/main.ts):
    - 実 Chrome タッチ入力時のイベント順 `pointerdown → pointerup → touchend → mousedown → focusin → mouseup → click` で、`pointerup` のマイクロタスク解除が `mousedown` / `focusin` より先に走ってしまい、`focusin` が盤面 SVG を差し替えて `click` が発火しなくなる問題を解消する。
    - `boardEl.addEventListener("mousedown", () => pointerGuard.pointerDown())` を追加し、互換 `mousedown` でも `focusin` 前に確実に抑止を再有効化する。
    - `pointerGuard.pointerUp(...)` は、`pointerType === "touch"` または `"pen"` の場合は `setTimeout(fn, 500)` 相当の短時間マクロタスクフォールバック（マウス等の `mouse` は従来どおり `queueMicrotask`）で解除スケジュールし、`click`・`keydown`・`pointercancel`・`blur` では従来どおり即時解除する（`PointerFocusGuard` の公開シグネチャ互換に配慮し、第 2 引数省略可能または `pointerType` 引数を追加）。
- **回帰テスト**:
  - `tests/unit/web-focus.test.ts`: タッチ順序（`pointerdown(touch) → pointerup(touch) → mousedown → focusin → click`）で `focusin` が抑止され初回タップが消えないこと、盤外リリース（フォールバックタイマーで解除）・キャンセル・キーボード操作復帰・マウス順序が従来どおり動作することをテストする。
  - **実 Chrome（390×844・タッチ有効化）実測確認**: 初期カーソル `#5` の状態から、1 回のタッチタップで `#10` を選択し、続く 1 回のタッチタップで `#11` へ移動できること（2 回タップ不要）。

### `S03`（Major）: 視界外への攻撃ログが森・防衛施設・丘などの補正内訳を明示する問題
- **箇所**:
  - [`src/core/observation.ts`](../../../src/core/observation.ts):
    - 閲覧者向けイベント射影関数 `projectEventForViewer(event, viewer, beforeState, afterState)` をエクスポート（`src/core/engine.ts` からも再エクスポート）し、`projectEventsForPlayer` がフィルタ後にこれを適用して返すようにする。
    - `viewer === "God" || afterState.status === "Finished" || (!beforeState.config.fogEnabled && !afterState.config.fogEnabled)` のときは `event` を無変更で返す。
    - 霧 ON・進行中の `A` / `B` 視点で `MeleeCombatResolved` / `RangedCombatResolved` の場合:
      - `targetTile` が操作前後（`beforeState` / `afterState`）のどちらでも `viewer` の `visibleTiles` に含まれないとき、`forestReduction: 0, defenseReduction: 0` にマスクする。
      - `fromTile`（近接は `beforeState.units[event.attackerId]?.pos`、長距離は `event.fromTile`）が操作前後のどちらでも `viewer` の `visibleTiles` に含まれないとき、`hillBonus: 0`（長距離はさらに `attackerForestReduction: 0, attackerDefenseReduction: 0`）にマスクする。
      - 戦闘自体が発生した事実（与ダメ・反撃ダメ・撃破・進入）は戦闘結果として保持する。
  - [`src/web/controller.ts`](../../../src/web/controller.ts):
    - `LogEntry` に全公開・`God`・決着後用の完全文言 `text` に加え、`textByViewer?: Readonly<Partial<Record<PlayerId, string>>>`（各勢力について `projectEventForViewer(event, p, before, after)` から `formatEventMessage(...)` で生成）を保持する。
    - `visibleLog` または表示用ヘルパ `logEntryTextForViewer(entry, viewer, status)` で、進行中の `A`/`B` 視点は `textByViewer[viewer] ?? entry.text` を返し、決着後・`God` は完全文言 `entry.text` を返す（`main.ts` やテストからも一貫利用）。
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§10 `M5a-05` に追記）および [`docs/glossary.md`](../../glossary.md): 視界外マスとの戦闘ログは与ダメ・撃破・反撃有無の戦闘結果を記しつつ視界外の地形・防衛施設補正内訳を進行中マスクし、決着後に完全文言へ全公開する旨を明記する。
- **回帰テスト**:
  - `tests/unit/core-m5a-fog.test.ts`: 視界外（`Unexplored` / `Explored`）の平地 vs 森＋防衛施設に対する `RangedCombatResolved`・`MeleeCombatResolved` で `projectEventForViewer` / `projectEventsForPlayer` が `forestReduction: 0, defenseReduction: 0` を返し、`God` や決着後は真の補正値を返すこと。
  - `tests/unit/web-m5a-fog.test.ts`: 視界外（1 歩外）への射撃・近接後のログ文言に「防衛施設-」「森-」「丘+」が出ないこと、決着後・`God` では完全ログが出ることを検証する（実 Chrome でも再現確認）。

### `S04`（Minor）: 決着後も A/B 視点から過去の秘匿ログを読めない問題
- **箇所**:
  - [`src/web/controller.ts`](../../../src/web/controller.ts): `visibleLog(app)` で `app.game.status === "Finished" || viewer === "God"` のときは過去の秘匿 `visibleTo` で絞らず全ログエントリを完全文言で返す。
- **回帰テスト**:
  - `tests/unit/web-m5a-fog.test.ts`: 進行中に相手勢力が建設等で生じた秘匿ログが進行中の自視点には出ず、決着（`ScienceVictory` 等）後は A・B どちらの視点でも過去ログ全件（完全文言）が読めること。

### `Q01`（Pass 2 Question）: 未探索隣接マスへの移動試行拒否シグナルの明文化
- **箇所**:
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§10 `M5a-05`）および [`docs/glossary.md`](../../glossary.md): 隣接 `Unexplored` マスへの `StepMove` 試行が通行不能地形（山岳または航海未解禁の海）により `ImpassableTerrain` で拒否されるのは、操作妥当性検査の性質として仕様上受容する例外であり（詳細地形名や非視認敵 ID は出さない）、一方で進行中の非手番視点には拒否理由・ログを出さない方針を明文化する。

---

## 2. 検証要件・報告
1. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（18 本無変更）
2. `npm run typecheck`
3. `npm run quint:check`
4. `npm test`
5. `npm run mbt:fresh`
6. `npm run mbt:f4:fresh`
7. `npm run mbt:f5:fresh`
8. `npm run mbt:f6:fresh`
9. `npm run build`
10. **実ヘッドレス Chrome 検証（3 ビューポート: `1440×1000`, `1280×720`, `390×844`）**:
    - `S01`（未探索敵新兵の `newlyRecruited` 非表示）、`S02`（390×844 タッチ入力で `#10` 1 タップ選択→`#11` 1 タップ移動）、`S03`（視界外射撃ログで `防衛施設-` 等非表示）、`S04`（決着後 A/B 視点で過去秘匿ログ全公開）のすべてを実 Chrome で解消確認。
    - 3 ビューポートとも SVG `getBBox()` 重なり 0・はみ出し 0・404 / `console.error` / `pageerror` 0。Vite・Chrome・一時ファイルをすべて終了・削除。
11. `tests/regressions/itf/` が `.gitkeep` のみであることを確認。
12. `docs/handoffs/tasks/M5a-T04-fix1-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
