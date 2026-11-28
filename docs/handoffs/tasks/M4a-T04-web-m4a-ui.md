# タスク指示書：M4a-T04（M4a Web UI 拡張・海進入トグル・用語集・単体テスト）

- **担当実装役**: Claude Code（**Sonnet 5.5**）
- **根拠**: [`docs/m4a-domestic-terrain-plan.md`](../../m4a-domestic-terrain-plan.md)、[`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §8（`M4a-01`〜`M4a-09`）
- **対象ファイル**: `index.html`, `src/web/{board,controller,main,messages}.ts`, `docs/glossary.md`, `tests/unit/{web-board,web-controller,web-boundary,messages}.test.ts`
- **報告先**: [`docs/handoffs/tasks/M4a-T04-report.md`](M4a-T04-report.md)

---

## 0. 厳守事項（TDD・UI境界・キーボード/フォーカス・後方互換）

1. **`src/core/` および `formal/` 配下は変更しないこと**。画面側は `src/core/` の公開 API と凍結状態だけを参照し、規則ロジックを再実装しない。
2. **既存のキーボード／DOM フォーカス仕様（`M3-A01-R01`・`V3-06`・`Esc`）を維持すること**（`Tab` でフォーカスしたタイルに対する `Enter` / `Space`・矢印 / WASD / QEZC、および `Esc` で盤面フォーカス解放・`applyBoardKey` の動作を壊さない）。
3. **既存要素 ID（`board-select`, `restart`, `status`, `turn-label`, `board`, `economy-hud`, `selection`, `hint`, `rejection`, `end-turn`, `deselect`, `unchecked`, `key-guide`, `legend`, `log`, `memo-fields`, `memo-copy`, `memo-status`, `memo-output`）はすべて保持する**こと。
4. **TDD（Red → Green）を厳守**し、新規 UI/文言テストで失敗を確かめてから実装すること。
5. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止、追加テスト列挙。

---

## 1. 実装要件

### 1) `src/web/controller.ts`

- **`AppState` 拡張**:
  - `readonly seaPassable: boolean`（既定 `false`）
  - `readonly recruiting: boolean`（複数徴兵候補マス選択中フラグ、既定 `false`）
  - `configForState(seaPassable: boolean): RuleConfig`：`seaPassable ? createRuleConfig({ seaPassable: true }) : DEFAULT_RULE_CONFIG`（M4a 既定値を保持したまま `seaPassable` だけ切り替える）。
  - `createAppState(boardId = "grid4x5_hex", seaPassable = false)`、`selectBoard`、`restartGame` が `seaPassable` を引き継ぐこと（既存テストで `M3_RULE_CONFIG` を渡したい場合は任意の `config` 引数を持たせても可）。
- **海進入トグル**:
  - `toggleSeaPassable(state: AppState): AppState`：`seaPassable` を反転し、現在の `boardId` を新しい設定で初期化し直す（`uncheckedMode` 維持、ログに `SeaModeChanged` 等のシステム記録を残す）。
- **施設建設（`D-08`）**:
  - `buildFacilityForSelection(state: AppState, facility: FacilityType): AppState`
    - `uncheckedMode === false`: 選択中部隊がいないときはヒント（`SelectOwnUnit`）、いるときは `canBuildFacility` で事前チェック（不可なら拒否理由または案内を出し、可能なら `buildFacility` を実行し `selectedUnitId` を `keepSelection` で更新）。
    - `uncheckedMode === true`: 選択中部隊（いなければカーソル上の部隊や先頭部隊）で `buildFacility` をそのままエンジンへ渡し、`MovedBeforeBuild`・`NotOwnedLandForBuild`・`FacilityAlreadyBuilt`・`InsufficientTreasury`・`NewlyRecruited` の拒否文言を確認できるようにする。
- **徴兵（`D-09`）**:
  - `triggerRecruit(state: AppState): AppState`
    - 候補なし・または `uncheckedMode` で候補外指定テストしたいとき・候補が1マスだけのときは即 `recruitUnit(game, candidates[0])`（候補なし時は不発 `RecruitMisfired`、資金/枠不足なら適切に案内または拒否）。
    - 候補が 2 マス以上あるとき：`state.recruiting` を `true` にして候補マスをクリック／Enter で選べる状態にする（`recruiting === true` のときにもう一度 `triggerRecruit` を押したら先頭候補へ即配置、`Esc` または他操作で `recruiting = false` に解除）。
    - `clickOrActivateTile` は `state.recruiting === true` のとき、クリック/Enter 先が候補マス（または `uncheckedMode`）なら `recruitUnit(game, tileId)` を実行し `recruiting: false` に戻すこと。
- **動的ユニット対応**:
  - `firstUnitTile` を `UNIT_IDS` ではなく `sortedUnitIds(game.units)` ベースに変更する（`A0`・`A1` 撃破後も `A2` 等にフォーカスできる）。
- **`availableActions(state)`**:
  - 既存 `{ endTurn, deselect, canControlBoard }` に加え、`canBuild: Record<FacilityType, boolean>`, `canRecruit: boolean`, `recruitCandidates: readonly TileId[]`, `recruitMisfireReady: boolean` を返す（ボタンの活性状態と注記に使う）。
- **`EconomyHud` / `EconomyHudRow`**:
  - `science: number`, `facilities: number`, `exploredRuins: number`, `maxSlotsThisTurn: number`, `remainingSlots: number`, `rngSeed: number` 等の表示用情報を添える（すべて `game` から読むだけ）。

### 2) `src/web/board.ts`

- **7地形と施設・動的ユニットの描画（7×7 でも文字が重ならず読めるレイアウト）**:
  - 7地形の色分け＋記号ラベル（色だけに頼らない）：
    - `Plain`：記号なし（陸標準色）、`Forest`：`♣森`、`Hill`：`△丘`、`Resource`：`◆資源`、`Ruins`：`☆遺跡`（探索済みは `遺跡済`）、`Mountain`：`▲山`、`Sea`：`海 〜`
  - 施設表示：`tile.facilities` に応じて `経`・`科`・`防` バッジ（例：`[経・防]`）を重なりなく描画する。
  - 徴兵候補強調：`app.recruiting` かつ徴兵候補マスのとき、枠強調＋ `募` ラベルを表示。
  - 動的ユニット：全生存部隊（`A2`, `B2`... 含む）を描画し、`unit.newlyRecruited` のときは `新`（または `新・行動済`）を明示する。
  - `data-*` 属性・`aria-label` に `feature`・`facilities`・`ruinsExplored`・`newlyRecruited`・予想ダメージ情報を含める（既存 `aria-label`・`data-*` テスト互換を壊さない）。
  - `canAttack` タイルには予測先制ダメージ範囲（例：`攻(${normalDamage})`、会心設定ありなら選択説明に会心率も表示）を出し、M3 既定テストと整合する形にすること。
  - `LEGEND_ENTRIES` に 7地形・施設3種・徴兵新部隊・海トグル時の航路説明を追加する。
- **経済 HUD HTML（`renderEconomyHudHtml`）**:
  - 勢力ごとに 所持資金・科学・接続/飛び地・施設数・遺跡探索数・撃破数・経済勝利進捗・拡張 VP 内訳（`接続・飛地・資金・撃破・施設・科学・遺跡`）を表示する。

### 3) `src/web/messages.ts`・`index.html`・`src/web/main.ts`

- **`messages.ts`**:
  - `formatVpBreakdown` に `施設・科学・遺跡` を反映する（既存テストで M3 互換値 0 のときの見え方も確認し整合）。
  - `formatGameStatusSummary` に `行動枠${state.remainingSlots}/${state.maxSlotsThisTurn}`・`科学 A:${...} B:${...}` 等の簡潔な要約を出す（または状態上限を明記）。
  - `formatEventMessage`：`MeleeCombatResolved` で `isCritical`（`会心`）・`hillBonus`・`forestReduction`・`defenseReduction` を非ゼロ時に追記；`FirstArrivalIncomeGranted` と `StableProductionCollected` で `scienceAmount > 0` 時に科学増分を追記。
  - `SystemMessage` に `SeaModeChanged`（海進入 ON/OFF のログ文言）を追加、`UiHint` に建設/徴兵候補案内のヒントを追加。
  - `COMMAND_REJECTION_REASONS` 20種・`GAME_EVENT_KINDS` 16種すべてに短い日本語文言を揃える。
- **`index.html` & `src/web/main.ts`**:
  - ヘッダーに `<label><input type="checkbox" id="sea-passable" /> 海へ進入可（航路テスト）</label>` を追加して `toggleSeaPassable` に配線する（チェック状態で再起動、航路が試せる）。
  - アクション領域に `#build-economic`（`経済施設(6)` 等、config コスト連携可）・`#build-science`・`#build-defense`・`#recruit`（`徴兵(8)` / 候補あり/不発表示）ボタンを追加して配線する（決着済みは disabled、通常モードで不可のときは条件に従い制御、無制限テストモードでは押下可）。
  - `select` 初期選択または解説は `SELECTABLE_BOARDS` 全体を選べるままにしつつ、M4a の主確認盤面である 7×7 等へすぐ切り替えられること。

### 4) `docs/glossary.md`・テスト

- `docs/glossary.md` を M4a 完全版に更新する：
  - 7地形（平地・森・丘・資源・遺跡）・施設3種（`D-08`）・徴兵と不発（`D-09`）・行動枠拡張（`D-05`）・科学・決定論シード RNG 会心・拡張 VP・海進入テストトグル・全20種の拒否理由・全16種のイベント種別・画面記号を整理。
  - 「M4 以降（未実装）」節を「M4b 以降（未実装）」へ更新し、今回実装済み項目を外すこと。
- `tests/unit/web-board.test.ts`, `tests/unit/web-controller.test.ts`, `tests/unit/messages.test.ts`, `tests/unit/web-boundary.test.ts` に TDD で徹底した単体テストを追加する（`web-boundary.test.ts` の M4a 型参照チェックも適切に整理）。

---

## 2. 完了条件・検証コマンド

1. `npm run typecheck && npm test && npm run build`（すべて exit 0）
2. `formal/*.qnt` と `src/core/*.ts` に変更がないこと
3. `tests/regressions/itf/` が `.gitkeep` のみであること
4. [`docs/handoffs/tasks/M4a-T04-report.md`](M4a-T04-report.md) を作成し、日本語（バッククォート禁止・追加テスト列挙）でコミットすること
