# タスク定義書: M4b-T04 — Web UI（技術パネル・追加研究・長距離「射」・HUD・文言・用語集）

- **親ベースライン**: `M4b-T03`（`d499058`）
- **担当**: Claude Code（Sonnet 5.5 / `--model sonnet`）
- **主参照資料**:
  - `docs/m4b-tech-ranged-plan.md`
  - `docs/decisions/decision-log.md`（§9 `M4b-01`〜`M4b-07`）
  - `docs/decisions/open-questions.md`（`P2-UI-LAYOUT` のスコープ除外明記）
  - `docs/handoffs/tasks/M4b-T03-report.md`
  - `src/core/engine.ts`, `src/core/ruleset.ts`, `src/core/events.ts`, `src/core/types.ts`

---

## 0. 絶対に守る制約
1. **TDD（Red → Green → Refactor）**: Web コントローラ／盤面 SVG／文言／フォーカス／操作テストを先に追加（または拡張）して失敗を確認してから、`src/web/*`・`index.html`・`docs/glossary.md` を実装すること。
2. **形式モデル・コアの不変性**:
   - `formal/` 配下 16 本の `.qnt` および `src/core/` は原則変更しない（UI は `src/core/engine.ts` と純粋ヘルパーの公開面だけを読む・呼ぶ。UI 側でゲーム規則を再実装しない）。
   - `src/core` が `src/web` に依存しないこと（`core-purity.test.ts`）。
3. **スコープ除外の厳守（`P2-UI-LAYOUT`）**:
   - スマホ実機確認で指摘された既存 PoC レイアウト問題（手番終了・徴兵ボタンの距離、タップ時の左上へのスクロール戻り、徴兵不発ボタンのラベル表現変更）は本番レイアウト工程送りであり、**M4b では改修しない**。
4. **3 Boolean フラグ・既定 M4b ルールの整合**:
   - `DEFAULT_RULE_CONFIG` は M4b 既定（`Combat` 未解禁なら防衛施設ボタン無効など）。既存 `M4a` 互換テスト（`web-controller.test.ts` 等）の前提を壊さない。
5. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 機能要件と対象ファイル

### 1-1. `src/web/controller.ts`（純粋 UI 状態遷移）
1. **技術解禁・追加研究アクション**:
   - `unlockTechForActivePlayer(state: AppState, tech: TechId): AppState`
     - 通常時はエンジン `unlockTech(state.game, tech)` を呼び、結果（`TechUnlocked`、さらに `"Medieval"` なら `GameEnded(ScienceVictory)`）とログ・`lastRejection`・選択状態整合（決着なら `selectedUnitId: null`, `recruiting: false`）を更新する。
     - `uncheckedMode` でもエンジンへそのまま渡して `TechDisabled` / `TechAlreadyUnlocked` / `TechPrerequisiteNotMet` / `InsufficientScience` の拒否文言を確認できるようにする。
   - `triggerAdditionalResearch(state: AppState): AppState`
     - `additionalResearch(state.game)` を呼び、`AdditionalResearchCompleted`（通常 `+4` / ファンブル `+2`）および拒否理由（`TechDisabled` / `NoActionSlot` / `InsufficientTreasury`）をログと `lastRejection` へ反映する。
2. **長距離攻撃の選択・候補・実行**:
   - `clickOrActivateTile(state, tileId)`:
     - 自軍部隊を選択中に敵占有マスをクリック/Enter/Space したとき、通常モード（`!state.uncheckedMode`）では:
       - `getAvailableAttacks(game, selectedId).includes(tileId)` なら `attackUnit`（近接）
       - `getAvailableRangedTargets(game, selectedId).includes(tileId)` なら `rangedAttackUnit`（長距離）
       - どちらにも該当しなければ `UiHint`（例: `NotReachable` または長距離/近接不可理由）
     - `uncheckedMode` 時は:
       - 距離 1 なら `attackUnit`、距離 2（または盤面上で射程2判定にかけたい距離2/3の敵など）に対して適切に `rangedAttackUnit` を呼ぶか、既存 UI テストが求める拒否テスト経路（戦闘未解禁・移動後射撃・距離外）も確認できる操作経路を用意する（例: 長距離テストや無制限モードの操作方法、あるいは距離 !== 1 かつ選択部隊が `Combat` 未解禁/移動後の敵クリックで `rangedAttackUnit` を試せるようにするか、専用操作/明示コマンドで `RangedTechRequired` / `MovedBeforeRangedAttack` / `NotInRangedRange` を確認できる設計をテスト付きで整理する）。
     - `rangedAttackUnit` 成功時は行動済み（`mp = 0`）になるため `keepSelection` により選択が外れ、`cursorTile` を保ち（または `clickOrActivateTile` の規約通り `tileId` へ移動）、ログへ `RangedCombatResolved` 等が記録される。
3. **`availableActions(state)` の拡張**:
   - 各技術 `TECH_IDS`（`Combat`, `Navigation`, `Domestic`, `Medieval`）の状態サマリ（例: `techs`: `unlocked` / `cost` / `canUnlock` / `prereqMet` / `firstUnlockedTurn` / `spreadTurn`（世界初解禁あり＆未解禁＆伝播可能なら `firstUnlockedTurn + config.techSpreadDelayTurns`） / `spreadTurnsRemaining`）を返す。
   - `canAdditionalResearch: boolean`（通常時は `validateAdditionalResearch(game).ok`、`uncheckedMode` 時は `playing`）を返す。
4. **`buildEconomyHud(game)` の拡張**:
   - 各勢力の `EconomyHudRow` に `unlockedTechs: readonly TechId[]`（解禁済み技術一覧・数）を含める。
   - 既存の `vpBreakdown` には T02b で `techs` が含まれているため、`HUD` に技術数・技術一覧・`技術VP` を表示できるよう整える。
5. **盤面の見出し・説明文 (`describeTileDetail` など)**:
   - 海マス上に部隊がいる場合や航路化された海マス、選択中部隊が長距離攻撃可能か（目標マス詳細または選択情報）を明確に表示する。

### 1-2. `src/web/board.ts`（SVG 盤面・HUD・凡例）
1. **`BoardView` に `rangedTargets: readonly TileId[]` 追加**:
   - `buildBoardView` で `getAvailableRangedTargets(game, selectedUnitId)` を格納する。
2. **長距離攻撃ターゲットの表示（「射」マーカー + 予測ダメージ）**:
   - `canRanged`（`view.rangedTargets.includes(id)`）のマスへ色だけに頼らない専用の枠線・記号（例: `射(${predictedRanged})` や破線/二重枠の射撃色 `#7c3aed` 等＋文字「射」）を描画する。
   - 予測長距離ダメージ式（表示補助）: `Math.max(1, config.rangedAttackPower + hillBonus - forestReduction - defenseReduction)`（クリティカル無し・防衛施設がある場合は反撃有無も視覚/ツールチップ/詳細に出せると望ましいが、SVG ラベル長はコンパクトに保ち、他テキストと重ならないこと）。
   - **SVG 非重複保証**:
     - `cy - 37`（`cx - 40` カーソル / `cx` 募 / `cx + 38` 歩・攻・射）や、**海マス上に敵部隊が乗っている場合**（`〜` / `航路 通:n` とユニットバッジ `id`・`HP`・`[射]` マーカーが重ならないか！）を重点点検し、海上の部隊や施設バッジと重ならない配置にすること。
3. **`renderEconomyHudHtml(hud)` / `renderLegendHtml()` / `describeSelection()`**:
   - HUD カードに「解禁技術（例: `戦闘・航海 (2)` または `なし`）」「VP内訳（技術含む8項目）」を表示。
   - 凡例に「技術・追加研究・長距離 `射(n)`・防衛施設長距離反撃・海進入/航路・科学勝利」を追加。
   - 選択部隊説明に「歩行前なら長距離射程 `射` を狙える（戦闘技術解禁時）」を分かりやすく表示。

### 1-3. `index.html` ・ `src/web/main.ts` ・ `src/web/focus.ts`
1. **`index.html`・UI パネル追加**:
   - 見出し・説明文を M4b 対応へ更新（タイトルや `#unchecked` 説明の `28種の拒否理由` 等）。
   - 技術ツリー＆追加研究パネルを追加（4 技術ボタン: 戦闘 `Combat` / 航海 `Navigation` / 内政 `Domestic` / 中世 `Medieval`、それぞれコスト・取得済/伝播予定ターン表示、および `追加研究` ボタン）。
2. **`src/web/focus.ts` & `src/web/main.ts`（フォーカス制御）**:
   - `FocusTargetId` に技術解禁ボタン4種と追加研究ボタンを追加し、解禁または追加研究実行でボタンが無効化されたときに `BODY` へフォーカスが落ちないよう `pickFocusFallback` で決定論的に次要素へ移す。
   - `setApp` / 盤面のフォーカス維持・`scrollIntoView`・ポインタフォーカスガードを既存仕様通り保つ。

### 1-4. `src/web/messages.ts` ・ `docs/glossary.md`
1. **`src/web/messages.ts` 完全仕上げ**:
   - **28 種**の `COMMAND_REJECTION_REASONS` すべてに明快な短文があること。
   - **20 種**の `GAME_EVENT_KINDS` すべてに事実ベースの正確な短文があること:
     - `RangedCombatResolved`: 射撃元・標的マス・先制ダメージ・補正（丘/森/防衛）・長距離反撃ダメージ（または反撃なし）・撃破/生存・進入なし。
     - `TechUnlocked`: 勢力・日本語技術名（戦闘 / 航海 / 内政 / 中世）・コスト・残科学・首都防衛施設自動付与時はその旨。
     - `TechSpread`: 勢力・日本語技術名・初解禁ターン・首都防衛施設自動付与時はその旨。
     - `AdditionalResearchCompleted`: 勢力・コスト・獲得科学・ファンブル（失敗・半減）かどうか・所持資金・科学。
     - `UnitDefeated`: `RangedFirstStrike` / `RangedCounter` 含む4原因。
     - `GameEnded`: `ScienceVictory`（「科学勝利」）・`VpBreakdown` に `技術` を出力・状態要約。
   - `formatVpBreakdown` / `formatVpBreakdownFull` に `技術`（`techs`）を含める。
2. **`docs/glossary.md` 更新**:
   - M4b セクション（3系統＋中世技術・行動枠0・科学コスト・伝播+2T・追加研究ファンブル・長距離攻撃＆防衛施設長距離反撃・科学勝利・技術VP・拒否理由28種一覧・イベント20種一覧・`射(n)` 記号）を最新化する。

### 1-5. 単体テスト（TDD 先行・全緑）および SVG 実描画検証
- `tests/unit/web-messages.test.ts`（または既存文言テスト）: 28拒否理由・20イベント・M4b 技術名・科学勝利・VP 内訳・`docs/glossary.md` 網羅アサートをテスト先行で追加。
- `tests/unit/web-board.test.ts`: 長距離「射」SVG マーカー（山越し・海上含む）・海マス上の部隊描画・技術 HUD・VP 技術項目・凡例を検証。
- `tests/unit/web-controller.test.ts`: 技術解禁（行動枠0・首都自動防衛・中世科学勝利凍結）・伝播表示・追加研究・長距離ターゲットクリック/キー実行・拒否テスト・フォーカスフォールバックを検証（既存の M4a 互換 3 テストは壊さない）。
- `tests/unit/web-focus.test.ts`: 新規技術/追加研究ボタンを含む `pickFocusFallback` を検証。
- **実ブラウザ（Vite + Chrome）または SVG 幾何検査**:
  - 可能であれば Vite を起動し Playwright / Chrome headless で 3 ビューポート（`1440×1000`・`1280×720`・`390×844`）にて SVG 内テキスト・図形（`getBBox()`）の重なり・はみ出しゼロ、コンソールエラーゼロを実測確認して `M4b-T04-report.md` に記録する（`P2-UI-LAYOUT` に該当するモバイル既存課題には触れない）。

---

## 2. 検証要件・成果物
1. TDD Red フェーズの確認（テスト作成直後の失敗記録）
2. `npm run typecheck`
3. `npm test`
4. `npm run build`
5. `git diff --name-only formal/` が空、`tests/regressions/itf/` が `.gitkeep` のみ
6. `docs/handoffs/tasks/M4b-T04-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
