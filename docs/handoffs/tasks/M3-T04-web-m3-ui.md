# タスク指示書 M3-T04: ルール確認版 Web UI の M3 拡張（補給・経済・VP・7×7ヘクス・用語集）

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当モデル: **Claude Code（Sonnet 5.5）**
- 前提: `M3-T02a/b/c` および `M3-T03` が `main` にコミット済みであること。
- 参照設計・契約:
  - `docs/m3-supply-economy-plan.md`
  - `docs/decisions/decision-log.md` §7（`M3-01`〜`M3-06`）
  - `src/core/{types,ruleset,events,supply,economy,victory,map-graph,engine}.ts`
  - `src/web/{board,keyboard,focus,controller,main,messages}.ts`, `index.html`, `docs/glossary.md`

---

## 開発規約（厳守）

1. **TDD 順守**: 失敗テスト先行（Red）→ 最小実装（Green）→ リファクタ。
2. **日本語コミット規約**: 日本語メッセージ、**バッククォート（`）禁止**、追加・更新したテスト列挙。
3. **純粋境界・M3 スコープ厳守**:
   - `src/core/` が UI に依存しないこと（変更せず呼ぶだけ、または純粋参照のみ）。
   - M4+ 機能（施設建設 UI・徴兵 UI・研究/技術ツリー・森/丘地形バフ・クリティカル・長距離・霧・AI・BGM/SE）を一切入れないこと。

---

## 作業内容

### 1. 7×7 ヘクス盤面対応と色非依存の M3 盤面表示（`src/web/board.ts`, `index.html`）
- **盤面切替**: 盤面選択肢に `"grid7x7_hex"`（7×7 内海・半島型ヘクス）を追加し、`grid2x4_hex`・`grid3x3_hex`・`grid4x5_hex`・`grid7x7_hex` の全 4 盤面がレスポンシブ SVG `viewBox` で見切れなく表示されること。
- **M3 ルール用仮アート（色のみに頼らず記号・文字・線種でも区別）**:
  - 接続自領 vs 飛び地自領の区別（例：自領タイルに接続なら `接続` / 実線強調、飛び地なら `飛地` / 破線や記号 `◇` 等で一目で分かり、`aria-label` にも含める）。
  - 今ターン収穫済み（`harvestedThisTurn === true`）表示（例：`済` / `★` などの記号・注記で、先着や安定生産済みか・まだ未収穫かが分かるようにする）。
  - 道路／航路（`hasRoad === true`）は既存どおり陸なら `道`、海なら `航路`（または明確な視覚＋テキスト表示）として区別できること。
  - 手番末自動回復予定表示（選択部隊または自軍負傷部隊が `connectedTiles` 上にあり手番末に `+healAmount` 回復予定なら分かりやすく示す）。
  - 既存の `role="button"`, `tabindex`, `aria-label`, 部隊形/記号 `[A]`/`[B]`, `●`/`◆` を維持。

### 2. 経済・補給・VP・経済勝利パネルとコントローラ更新（`src/web/controller.ts`, `src/web/main.ts`, `index.html`）
- **状態表示パネル**:
  - A 軍・B 軍それぞれについて：
    - **所持資金**（`treasury.A`, `treasury.B`）
    - **接続領土数 / 飛び地数**（`connectedTiles` と `countConnectedAndEnclave`）
    - **経済勝利進捗**（例：`接続 X / 8・資金 Y / 36`）
    - **撃破数**（`defeatedEnemyCount`）
    - **現在の見込み VP および内訳**（`computeVpBreakdown` を用いて、接続・飛地・資金・撃破・合計 VP をリアルタイム／決着時に表示）
- **キーボード操作維持**:
  - `grid7x7_hex`（49 マス、7行×7列 odd-r）を含めて、矢印キー・WASD・QEZC・`Enter`/`Space`・`Esc`（選択解除＆DOMフォーカス解放 `blur()`）が正しく動作すること。
  - `Finished` 後の操作ロック維持。
- **検証ルール設定オプション（任意）**:
  - 既存 UI の海進入（`seaPassable`）設定等がある場合、海解禁での航路・海非領有・航路接続も盤面上でそのまま確認できること。

### 3. メッセージ・用語集網羅（`src/web/messages.ts`, `docs/glossary.md`）
- `src/web/messages.ts`:
  - M3 新イベント（`FirstArrivalIncomeGranted`, `StableProductionCollected`, `UnitAutoHealed`）の事実ベースの簡潔な日本語文言を `assertNever` 網羅で実装。
  - `GameEnded` の勝利理由（`CapitalFall`, `EconomicVictory`, `VpVictory`, `Draw`）と `vpBreakdown`（接続/飛地/資金/撃破/合計およびタイブレーク結果）が明確に読める文言を生成。
- `docs/glossary.md`:
  - M3 用語（接続・飛び地・航路・先着ボーナス・安定生産・収穫済み `harvestedThisTurn`・自動回復・領土/経済勝利・10ターン正式 VP 決着・撃破数・`grid7x7_hex` 鏡映対称）と M3 用画面記号の凡例を追記し、M4+ との境界注記を維持する。

### 4. Web 単体テスト・全体確認・完了報告
- `tests/unit/messages.test.ts`：新イベント3種・`EconomicVictory`/`VpVictory`/`Draw`・VP 内訳文言テスト追加。
- `tests/unit/web-board.test.ts`：`grid7x7_hex` SVG 描画・接続/飛地・収穫済み・航路の記号＆`aria-label` テスト追加。
- `tests/unit/web-keyboard.test.ts`：`grid7x7_hex`（49マス odd-r）の矢印/WASD/QEZC カーソル移動テスト追加。
- `tests/unit/web-controller.test.ts` & `tests/unit/web-focus.test.ts` & `tests/unit/web-boundary.test.ts`：M3 状態表示（資金・接続/飛地・VP・経済勝利進捗）、7×7 操作、Esc フォーカス解放、M3 スコープ境界（M4+ 禁止）を維持。
- `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0 となることを確認。
- `tests/regressions/itf/` にゴミを残さず、`docs/handoffs/tasks/M3-T04-report.md` を作成し、日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。
