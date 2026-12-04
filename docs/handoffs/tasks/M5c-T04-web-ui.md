# タスク定義書: M5c-T04 — Web UI 遺跡報酬選択パネル・秘匿・ログ・用語集・実 Chrome 検証（TDD 厳守）

- **親ベースライン**: `m5c` `M5c-T03` 完了コミット（`7d47a47`）
- **担当**: Claude Code（Sonnet 5.5 / `--model sonnet`）
- **主参照資料**:
  - `docs/m5c-ruins-choice-plan.md`・`docs/decisions/decision-log.md`（§12 `M5c-01`〜`M5c-06`）
  - `src/core/engine.ts`（`chooseRuinsReward`, `PendingRuinsChoice`, `RuinsRewardOption`, `PlayerObservation`）
  - `index.html`, `src/web/{controller,board,messages,focus,main}.ts`
  - `docs/glossary.md`, `tests/unit/web-m5a-fog.test.ts`, `tests/unit/web-m5b-ai.test.ts`, `tests/unit/web-boundary.test.ts`

---

## 0. 絶対に守る制約
1. **変更許可範囲**:
   - `index.html`
   - `src/web/controller.ts`, `src/web/board.ts`, `src/web/messages.ts`, `src/web/focus.ts`, `src/web/main.ts`
   - `docs/glossary.md`
   - `tests/unit/web-*.test.ts`（新規 `tests/unit/web-m5c-ruins-choice.test.ts`＋既存 `web-m5a-fog.test.ts` / `web-boundary.test.ts` / `web-focus.test.ts` 必要時整合）
   - `docs/handoffs/tasks/M5c-T04-report.md`
2. **変更禁止範囲**:
   - `formal/` 配下全 20 本の `.qnt`、`src/core/`、`tests/mbt/` は一切変更しない。
   - `P2-UI-LAYOUT`（スマホ幅の既存 PoC 配置・スクロール戻し等の大改修）は変更しない。
   - `index.html` のインライン SVG favicon と 390×844 タッチ 1 タップ選択・移動を維持する。
   - `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。
3. **TDD（Red → Green → Refactor）厳守**:
   - 先に `tests/unit/web-m5c-ruins-choice.test.ts` を書いて Red を確認してから本体実装に入ること。
4. **生状態の禁止（`rawStateBanTest` 拡張）**:
   - `src/web/board.ts`・`src/web/main.ts`・`src/web/messages.ts` は `game.pendingRuinsChoices` / `state.pendingRuinsChoices` を絶対に参照せず、`PlayerObservation`（`observation.phase`, `observation.pendingRuinsChoice`）のみを参照すること。`tests/unit/web-m5a-fog.test.ts` の `rawStateBanTest` の禁止リストに `"game.pendingRuinsChoices"` と `"state.pendingRuinsChoices"` を追加して検証する。
5. **非バッククォート原則・日本語コミット**:
   - コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 実装仕様

### 1-1. HTML・UI パネル・フォーカス管理（`index.html` / `src/web/focus.ts` / `src/web/main.ts`）
1. **`index.html` に `#ruins-choice-panel` を追加**:
   - 配置: `#turn-title`（「手番操作・選択部隊・アクション」）のアクション群近く（通常は `hidden` 属性、選択対象があるときのみ表示）。
   - 要素構造:
     - `<div id="ruins-choice-panel" role="region" aria-labelledby="ruins-choice-title" hidden>`
     - タイトル `<h3 id="ruins-choice-title">遺跡の探索報酬を選択</h3>`
     - どの部隊がどの遺跡マスで探索したかの案内文（例: `#ruins-choice-prompt`）
     - 候補ボタンリスト `#ruins-choice-options`（`<div class="actions" role="group">` 等で候補カード・効果内容 `資金 +N` / `科学 +N` / `回復 +N` と「選択」操作を含む `<button type="button" data-choice-index="0">` を描画）
2. **`src/web/focus.ts` & `src/web/main.ts` フォーカス整合**:
   - 遺跡選択完了後（`#ruins-choice-panel` が非表示に戻った後）や、`RuinsRewardChoice` に入って `#end-turn` が無効化された直後に、フォーカスが `BODY` へ落ちないよう `pickFocusFallback`（例: 選択突入時は最初の候補ボタンまたは `#ruins-choice-panel` / 完了時は `#board` または `#end-turn` 相当の妥当ターゲット）と整合させる。

### 1-2. コントローラ・状態遷移・操作ロック・秘匿（`src/web/controller.ts`）
1. **公開操作 `chooseRuinsRewardAction(app: AppState, choiceIndex: number): AppState`**:
   - AI 手番ガード / 観戦読み取り専用ガード（`isReadOnlyView(app)` または `!canHumanChooseRuinsReward(app)`）:
     - `isAiTurn(app)` の間や、`God` 視点・相手視点固定中（`effectiveViewer(app) !== app.game.activePlayer` かつ進行中）は操作を受け付けず hint 等で止める。
     - `uncheckedMode === true` のときは不正 `choiceIndex` 等をエンジンへ渡して `InvalidRuinsChoice` / `WrongPhase` 拒否文言を確認可能にしてよい。
   - 正常時は `chooseRuinsReward(app.game, choiceIndex)` を呼び出し、イベントログを既存コマンドと**同一の `isEventObservableBy` ＋ `projectEventForViewer` ルール**で追記し、`selectedUnitId` / `recruiting` / `lastRejection` / `hint` / ターン終了に伴う `aiBlockedUnexplored`（手番が相手へ移ったら `[]` クリア）を整合更新する。
2. **選択フェーズ中のアクション可否（`availableActions`）**:
   - `observation = visibleObservation(app)` を基準にする（または手番操作可否として `app.game.phase === "RuinsRewardChoice"` かつ人手操作時）：
     - 通常盤面操作（移動・近接攻撃・長距離攻撃）、`endTurn`、`buildEconomic/Science/Defense`、`recruit`、`tech-*`、`additionalResearch` は無効（`false`、ただし `uncheckedMode` 時は拒否テスト用に残しても可・既定は disabled）にし誤操作を防ぐ。
     - 新規公開フィールド例:
       - `inRuinsChoice: boolean`（`observation.phase === "RuinsRewardChoice" && observation.pendingRuinsChoice !== null && !isReadOnlyView(app) && !isAiTurn(app)`）
       - `pendingRuinsChoice: PendingRuinsChoice | null`（**必ず `observation.pendingRuinsChoice` を使うこと！相手視点や霧 ON AI 手番では `null` になり一切漏れない**）
   - `human-vs-ai` / `ai-vs-human` で AI 手番中に AI が `RuinsRewardChoice` に入った場合:
     - `effectiveViewer` は人間側に固定されているため `observation.phase === "PlayerTurn"`・`observation.pendingRuinsChoice === null` となり、人間画面には `#ruins-choice-panel` も候補内容も通知も一切出ない。
     - 決着後（`status === "Finished"`）や `God` 視点や霧 OFF ではログ上で提示候補・選択報酬が確認できる。
   - `human-vs-ai` で**人間側**が手番終了し遺跡を踏んだ場合:
     - `activePlayer` は人間のまま `phase === "RuinsRewardChoice"` になるため `isAiTurn(app)` は `false`、人間の `#ruins-choice-panel` が表示される。
     - 最後の候補を選ぶと手番終了 ②〜⑧ が完了して `activePlayer` が AI 側へ移り、`aiAutoPlay` が ON なら通常どおり AI 手番タイマーが動き出す。

### 1-3. ログ・メッセージ表示・用語集（`src/web/messages.ts` / `docs/glossary.md`）
1. **`src/web/messages.ts`**:
   - `RuinsRewardOffered`: 仮文言を人間が読んで分かりやすい日本語（誰のどの部隊が遺跡を見つけたか・提示候補一覧の名前と効果内訳）に整える。
   - `RuinsExplored`: `rewardId` / 選択報酬の内容がログで自然に表示されるよう整える（既存の M4a/M5a/M4b テストとの互換性を壊さない範囲）。
   - UI 用フォーマット補助関数（例: 候補カードラベル＋効果文 `資金 +4・科学 +4` 等、および `InvalidRuinsChoice` の簡潔日本語文言）。
2. **`docs/glossary.md`**:
   - M5c の用語節を追加する（遺跡の選択式報酬フレームワーク、`RuinsRewardChoice` フェーズ、行動枠 0・手番内即時選択、複数遺跡の部隊 ID 順キュー、`RuinsRewardOffered`、候補 1 枠・乱数非消費、`phase` の相手側正規化秘匿、決着後全公開、`M5A_RULE_CONFIG`、`scoreRuinsRewardOption`、形式モデル `F7`）。

### 1-4. 境界テスト整合・新規 Web TDD テスト
1. **`tests/unit/web-boundary.test.ts`**:
   - 従来の「28 種の拒否理由」等の表記・境界記述があれば 29 種 / M5c 範囲（遺跡選択式報酬フレームワークは実装対象、3 択化・国家特性・数値調整・P2-UI-LAYOUT・本番アート・BGM/SE は範囲外）へ整合確認。
2. **`tests/unit/web-m5a-fog.test.ts`**:
   - `rawStateBanTest` に `"game.pendingRuinsChoices"` と `"state.pendingRuinsChoices"` を追加。
3. **新規 `tests/unit/web-m5c-ruins-choice.test.ts`（TDD 先行作成）**:
   - `index.html` に `#ruins-choice-panel`, `#ruins-choice-options` があり、インライン SVG favicon を維持していること
   - 人間対局で未探索遺跡を踏んで手番終了すると `#ruins-choice-panel` が表示され、通常ボタン（`#end-turn`, `#build-*`, `#recruit`, `#tech-*`, `#additional-research`）が無効化されること
   - 候補クリック（`chooseRuinsRewardAction(app, 0)`）で報酬適用・パネル非表示・手番完了（2 遺跡同時なら 1 件目選択後に次候補へ切り替わり 2 件目で手番交代）になること
   - 行動枠 0 で遺跡踏破した場合も `#ruins-choice-panel` から問題なく選択・完遂できること
   - **霧 ON・非漏洩検査**:
     - `human-vs-human` で手番側選択中に `God` または手番視点でのみ `#ruins-choice-panel` が出、非手番視点（`A` が選択中に `viewMode: "B"`）では非表示・`pendingRuinsChoice: null`・`RuinsRewardOffered` / `RuinsExplored` が `visibleLog` に一切含まれないこと
     - `human-vs-ai` / `ai-vs-human` で AI 側が遺跡踏破・選択するとき、人間画面に `#ruins-choice-panel` も候補もログも一切漏れないこと
     - `human-vs-ai` で**人間側**が遺跡踏破・手番終了したときは人間画面に `#ruins-choice-panel` が表示され、選択完了後に AI 手番（B）へ移ること
   - **決着後全公開**: 決着後は `RuinsRewardOffered` / `RuinsExplored`（報酬名・効果）が A/B 両視点ログで全表示されること
   - `docs/glossary.md` に M5c 用語節が存在すること

---

## 2. 検証要件・報告
1. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（全 20 本無変更）
2. `git diff --name-only 7d47a47..HEAD` で `src/core/`・`formal/`・`tests/mbt/` 無変更を確認
3. `npm run typecheck`
4. `npx vitest run tests/unit/web-*.test.ts tests/unit/messages.test.ts` および `npm test`（全体パス）
5. `npm run build`
6. **実ヘッドレス Chrome 検証（3 ビューポート: `1440×1000`, `1280×720`, `390×844`）**:
   - Vite dev サーバを起動し、実際に遺跡を踏破して手番終了 → `#ruins-choice-panel` 表示・通常ボタン無効化 → 選択ボタンクリックで報酬獲得・手番交代が全 3 ビューポートで動作すること
   - `human-vs-ai` 対戦でエラーなく進行・秘匿が保たれること
   - 390×844 タッチ入力で 1 タップ選択→1 タップ移動が引き続き動作すること
   - 全 3 ビューポートで SVG `getBBox()` 重なり 0・はみ出し 0・404 / `console.error` / `pageerror` 0。終了後 Chrome / Vite / 一時ファイルを完全削除すること。
7. `tests/regressions/itf/` が `.gitkeep` のみ確認。
8. `docs/handoffs/tasks/M5c-T04-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
