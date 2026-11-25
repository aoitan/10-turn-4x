# 実装タスク指示書 T04：ルール確認版ブラウザ盤面・理由の文言・仮アート・用語集

- **マイルストーン**: M2
- **担当モデル**: Claude Code (Sonnet 5.5)
- **作業ディレクトリ**: /Users/aoitan/workspace/100apps/10-turn-4x
- **参照すべきファイル**:
  - `docs/spec/game-design-v0.2.md`（読取専用）
  - `docs/initial-implementation-plan.md`（§2.0, §3.1, §3.3）
  - `src/core/{types,ruleset,map-graph,events,victory,validation,engine}.ts`
  - `docs/handoffs/tasks/T02-report.md`（§5 T04向け申し送り）
  - `docs/handoffs/tasks/T03-report.md`（§8 T04向け申し送り）

## 1. 厳守ルール

1. **M2 スコープ厳守（範囲外機能の混入厳禁）**:
   - 含めるもの：§3.3 の完成条件1〜5（5種の固定盤面切替、両軍2枠予約と理由つき拒否、1枠ずつ解決と事実ベースの短い理由文言、色＋形/記号の仮アート、作業後メモ枠）。
   - 含めないもの：**BGM、SE、アート本制作、世界観/古代風の味付け文章、AI、霧、補給接続の有無/経済効果、先着収入、安定生産、VP計算、施設建設、徴兵、追加研究、技術伝播**。
2. **厳密な依存境界**:
   - `src/core/` には一切手を入れない（または必要最小限の公開型exportのみだが原則無変更で完結させる）。`src/web/` は `src/core/` の公開API（`createInitialState`, `submitTurnPlots`, `resolveNextSlot`, `endTurn`, `getBoardPreset`, `DEFAULT_RULE_CONFIG`, `countTerritory` 等）だけを呼び出すこと。
   - `src/core/` が `src/web/` に依存していないことはテストで継続保証する。
3. **文言・用語ルール（§2.0 #16・#17）**:
   - 用語は正本 v0.2 と `docs/glossary.md` に厳密に従うこと。
   - 文体は「事実だけを短く書く」。古代風の装飾表現を入れない。
   - イベント文言・拒否理由文言・失効理由文言はすべて `src/web/messages.ts` に集約し、他ファイルに文言ロジックを散らさない。
4. **TDD・Git コミット規約**:
   - `messages.ts`、状態遷移コントローラ／入力補助（純粋ロジック部分）などは失敗テスト先行（Red→Green）で進める。
   - コミットメッセージは日本語、**バッククォート禁止**、追加テストケース列挙。

## 2. 成果物

1. `docs/glossary.md`（1枚の画面用語集）
   - 正本 v0.2（`docs/spec/game-design-v0.2.md`）に一致する簡潔な用語集：勢力（A・B）、部隊（統合ユニット）、HP、攻撃力、行動枠、同時プロット（予約）、開拓・領有、占領、通行回数、道路、同着競合、正面すれ違い（位置交換・同じ辺の逆向き通行）、近接戦闘、押し戻し、相打ち、予約の失効（D-02）、首都陥落、同時陥落（引き分け）、時間切れ（D-12）。
   - M3以降の用語（補給・飛び地・先着ボーナス・施設・VP・霧など）は「M2ルール確認版では未実装」と注記するか含めず、用語ブレを防ぐ。
2. `package.json` と `index.html`
   - `package.json` の `scripts` に `"dev": "vite"`、`"build": "vite build"` を追加。
   - 過剰なフレームワーク（React/Vue/Redux等）は導入せず、素の TypeScript + DOM/SVG + Vite で構築する。
3. `src/web/messages.ts`
   - `formatEventMessage(event: GameEvent, summary?: SlotStepSummary): string`：`GAME_EVENT_KINDS` 全12種すべてを網羅（TypeScript の網羅チェック `assertNever` 必須）。
     - `CommandSkipped`: 誰・どの部隊・どの経路・どの `SkipReason` で失効したか（6種すべて：`NotOwnUnit`, `UnitDead`, `AlreadyActed`, `InvalidPath`, `FriendAtDestination`, `EnemyOnWaypoint`）。
     - `ConflictResolved`: 同着競合 vs 正面すれ違い（`SameDestination` / `HeadOn`）、4通りの結果（`BothPushedBack`: 双方押し戻し・通行不変、`SoleSurvivorEntered`: 勝者進入、`SoleSurvivorBlockedByD11`: 行き先に第三部隊が残り勝者は出発元残留（D-11）、`MutualKill`: 相打ち・領有と通行不変）、与えたダメージ。
     - `MeleeResolved`: 攻撃側・防衛側・マス・先制ダメージ・反撃の有無とダメージ・撃破進入または元マス復帰、`isSecondCombatD13` が true の場合は第1戦闘後の残HPへの第2戦闘（D-13）である事実を明記。
     - `MoveResolved`: `Uncontested`（無競合進入）と `DependentVacated`（敵が空けたマスへ進入 #3）、出発元→経路→到着先。
     - `TrafficIncremented` / `RoadBuilt` / `TileClaimed`（開拓か占領かを区別）/ `UnitDefeated` / `CapitalCaptured` / `SlotResolved` / `TurnEnded`（次ターンか時間切れか）/ `GameFinished`（`WinnerA`, `WinnerB`, `Draw`, `TimeUp`＋領土数 A/B 表示、D-12 で時間切れは勝敗を出さない）。
   - `formatPlotRejection(rejection: PlayerPlotRejection): string`：`PLOT_REJECTION_REASONS` 全11種すべてを網羅（`assertNever` 必須）。
   - `formatSkipReason(reason: SkipReason): string`：6種網羅（`assertNever` 必須）。
   - `formatGameStatusSummary(state: EngineState): string`：現在ターン・フェーズ・枠・決着状態・領土数。
4. `src/web/board.ts`
   - SVG（または SVG + DOM）による盤面描画。`MapGraph.layoutMeta` を使用し、以下の5盤面すべてが重なりなく見やすく表示されること：
     - `linear7`（7マスの一列）
     - `grid2x4_square4`（2×4 正方形4近傍）
     - `grid2x4_hex`（2×4 ヘクス）
     - `grid3x3_square4`（3×3 正方形4近傍）
     - `grid3x3_hex`（3×3 ヘクス）
   - **色＋形/記号の仮アート（色覚多様性・仮アート要件 §2.0 #18）**:
     - マス地形：陸・海（`〜` 波アイコン）・山（`▲` 山アイコン）・首都（`★` 首都アイコン）
     - 領有：背景色だけでなくラベル/記号（例：`[A]` / `[B]` / `・`、ハッチや枠線種別）で判別可能
     - 道路と通行回数：各陸マスに通行回数（例：`通1`）、道路化時は道路記号（`道` / 太線アイコン）
     - 部隊：勢力ごとに形と色を分離（例：A=青＋丸形バッジ `●A0 HP4`、B=赤＋菱形/四角バッジ `◆B0 HP4`）
     - 予約経路：プロット中の経路を矢印線と枠番号（`1`, `2`）で可視化（A・Bで色＋線種/位置をずらし重なっても読めるように）
   - マスクリックイベントのコールバックを受け取れるようにし、選択中部隊・予約可能隣接マス（1〜2歩）のハイライトを表示すること。
5. `src/web/plot-input.ts`
   - 1人で両軍（A と B）の 2枠（枠1・枠2）を予約入力・編集する UI 状態管理：
     - 盤面上の自軍部隊クリック → 1歩目マスクリック →（任意で2歩目マスクリック）または「待機（NoCommand）」設定、枠のクリア。
     - UI 入力時でも意図的に不正な予約（例：同じ部隊を枠1と枠2の両方に割り当て、海/山、往復、非隣接など）を試して `submitTurnPlots` の理由つき拒否を実地確認できるよう、入力補助と「直前チェックの拒否メッセージ表示」およびテスト用/確認用の任意経路指定または重複割当テスト操作（例：同じ部隊を枠2でも選べるようにし、確定時にエンジンの理由つき拒否を確認できる）を持たせること。
6. `src/web/main.ts`
   - 画面構成：
     - 上部：盤面切替セレクタ（5盤面）＋「最初からやり直す」ボタン＋ターン/フェーズ/領土数/決着表示。
     - 左/中央：SVG盤面 ＋ 凡例（色＋形/記号対応表、用語集リンクまたは簡易凡例）。
     - 右：両軍2枠予約パネル（A枠1・A枠2、B枠1・B枠2）＋「予約確定」「第1枠を解決」「第2枠を解決」「ターン終了」ボタン＋拒否理由表示エリア。決着後は操作無効化（P-11/D-12）。
     - 下：解決ログ（各枠の結果と理由文言が時系列で読める）＋ **作業後メモ枠**（§3.3 完成条件5：「作ったもの／ペインと場面／試した改善／結果または次回確認」のテキスト入力欄と Markdown まとめコピー機能）。
7. **単体テスト（`tests/unit/messages.test.ts` 等）**:
   - `GAME_EVENT_KINDS` 全12種、`SKIP_REASONS` 全6種、`PLOT_REJECTION_REASONS` 全11種、`CONFLICT_OUTCOMES` 全4種、`DEFEAT_CAUSES` 全3種、`Winner` 全種に対する網羅テスト（全ケースで空文字にならず、部隊ID・マス・理由語句が含まれる）。
   - ブラウザUI用コントローラ/入力ロジック（`plot-input.ts` の純粋状態遷移ヘルパー等）の単体テスト（盤面切替、両軍予約確定、拒否理由反映、1枠ずつ解決→10ターン時間切れ/首都陥落でのロック）。
   - `tests/unit/core-purity.test.ts`（または新規境界テスト）が `src/core/` から `src/web/` への依存ゼロを引き続き検証していること。
8. `docs/handoffs/tasks/T04-report.md`
   - 変更ファイル一覧、追加テスト一覧、ブラウザ画面で実装した5盤面・仮アート記号一覧、受け入れ条件確認結果、A01監査への引き継ぎ事項。

## 3. 受け入れ条件

1. `npm run typecheck` が終了コード 0
2. `npm test` が全PASS（`tests/unit/messages.test.ts`、境界テスト、既存T00〜T03全テスト）
3. `npm run build`（`vite build`）が終了コード 0 でビルド成功すること
4. §3.3 完成条件1〜5 がすべて UI コードと単体テストで確認されていること
5. `src/core/` が `src/web/` や DOM に一切依存せず、M3以降の機能・BGM・SE が含まれていないこと
6. `docs/handoffs/tasks/T04-report.md` が作成され、作業ツリーがクリーンであること
