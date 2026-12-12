# M13-A01 独立品質・情報境界監査ブリーフ

## 対象と基準
- **対象**: `src/sim/` に新規実装・統合された Stage 0 限定情報 MCTS（Structured Determinization + SO-ISMCTS）、4 プロファイル直交評価、関連テストおよび比較実験スクリプト一式。
- **比較基準**: 既存の完全情報 MCTS（`src/sim/mcts.ts`）、ヒューリスティック AI（`src/core/ai.ts`, `balanced`/`aggressive`/`science`/`economic`）、形式仕様（`formal/`）・コアエンジン（`src/core/`）・Web UI（`src/web/`, `index.html`）に不測の改変や回帰がないこと。
- **参照設計・仕様**:
  - `docs/design/imperfect-info-mcts-design.md`
  - `docs/handoffs/audits/M13-A00-prereview-sol.md`
  - `docs/handoffs/tasks/M13-T01-ismcts-core-opus.md`
  - `docs/handoffs/tasks/M13-T02-ismcts-integration-sonnet.md`

---

## 厳守手順（Read-Only 監査）
1. リポジトリ内のコード・設定・ファイルは **一切変更しない** こと（追加プローブが必要な場合は OS 一時ディレクトリまたはインラインスクリプトのみで行い、終了前に残骸を残さない）。
2. 指定出力先（`docs/handoffs/audits/M13-A01-sol-report.md`）のみ出力し、実装者の報告を鵜呑みにせず実コード・テスト・CLI 実行を直接検証すること。
3. 判定 Verdict（`APPROVE` / `REQUEST_CHANGES`）と重大度別カウント（`Blocker` / `Major` / `Minor`）を明記し、各指摘にはファイルパス・行番号・再現条件・具体的修正方針を記載すること。

---

## 重点監査観点（7項目）

1. **計画・設計・A00 是正要求との整合性**
   - `docs/design/imperfect-info-mcts-design.md`・`M13-A00`・`M13-T01`・`M13-T02` の要件が実装と食い違っていないか。
   - 対象外ファイル（`src/core/`、`formal/`、`tests/regressions/itf/`、`src/web/`、`index.html`）へ M13 起因の変更が混入していないか（※既存の未コミット「経済志向ヒューリスティック AI (`src/core/ai.ts`, `src/web/messages.ts`, `index.html`, `tests/unit/core-*`, `tests/unit/web-*`)」は先行タスク成果物のため区分して確認）。

2. **限定情報アルゴリズム（SO-ISMCTS）の妥当性**
   - 情報集合木（判断ノード・手の枝・観測結果トークン）が真の未知状態ではなく観測集合で分岐しているか。
   - `availabilityCount`（Cowling et al. 2012）の更新が、根および木内部のすべての訪問ノードで「その決定論化において観測上選択可能だった既存子枝すべてに +1、新規展開枝は 1」となっているか。
   - 複数行動手番の価値管理（A 視点 `[0, 1]` 統一、逆伝播時の符号不反転、選択時のみ B 視点 `1 - mean` 解釈）。
   - 未探索マスへの `StepMove` / `MeleeAttack` が `ImpassableTerrain` で拒否されたとき、仮想状態・行動枠・`rngState` を据え置いて同手番内でブロック記憶を更新し再選択しているか、受理・拒否の双方が期待値に入るか。
   - ロールアウト・木内部の候補列挙と優先順位付けが両陣営とも仮想世界の観測射影のみを使い、未探索資源・霧外敵を透視していないか。
   - `objectives.ts` の 4 プロファイル直交化が、全情報 MCTS（`mcts.ts`）の `balanced` 後方互換を保ちつつ、A/B 入れ替え対称性・ゼロ和評価として妥当か。

3. **情報漏洩経路の網羅的探索（反例発見を最優先）**
   - `sanitizeAiDecisionContext` および入口関数（`sampleDeterminizedState`, `enumerateObservationLegalCommands`, `decideImperfectMctsCommand`）に生 `config.rngSeed`・未探索 `config.resourceVariants`・`useBoardDefaultResourceVariants`・`boardId` 経由のプリセット取得が漏れる経路がないか。
   - `policies.ts` の `pendingRuinsQueue`・`scoutFirstStep`・`blockedUnexploredTiles`・A/B 独立 RNG ストリームの扱いに、真状態や相手非公開情報が間接漏洩する経路がないか。
   - `sampleDeterminizedState` の各項目（`Explored` 再暗転と現所有反転、見えない敵部隊配置と補給遮断/接続、敵の霧 `fog[other]` 初期化、資源バリエーション値域、`tileFirstOwner`、`scoutFirstStepUnitId`、`roundEndLockedEconA`）に矛盾・逆転・透視・フォールバック崩れがないか。
   - 行動の合法性・成否判定（例えば接続資源割引や満杯徴兵・遺跡キュー）を通じて未観測情報が漏れないか。

4. **`assertObservationConsistency` と決定論化サンプルの妥当性**
   - 初期・中盤・再暗転・`first_step_once`（視界重複・近接撃破進入）・`RuinsRewardChoice`（1件/2件以上）・`economicExcludeCapturedTiles`・霧なし等の局面で一貫性が保たれるか。
   - 整合チェックが検査し損ねているフィールドや条件はないか。

5. **テストの十分性と偽陽性・偽陰性の検証（`tests/unit/sim-ismcts.test.ts`, `tests/unit/sim-m7a.test.ts`）**
   - 改変不変テストが、もし実装に意図的な漏洩を混ぜたら確実に検知できる（偽陰性でない）か。
   - 複数遺跡キュー、`first_step_once` 近接撃破進入、未探索隣接山マスを含むケースなど、重要な境界条件のテストが十分か。
   - `npm run typecheck`、`npx vitest run tests/unit/sim-m7a.test.ts tests/unit/sim-ismcts.test.ts` が通るか、境界テスト（Node 24 ネイティブ互換・純粋モジュール制約）に漏れはないか。

6. **既存 AI・シミュレータへの回帰有無**
   - `mcts.ts` のデフォルト動作（`profile`・`timeBudgetMs` 未指定）の完全一致。
   - `npm run sim:balance` の既定出力互換（`--ismcts-games 0`）。
   - `policies.ts` で A/B 独立乱数ストリームを導入したことによる影響が適切に評価・整合しているか。

7. **並列処理・乱数再現性・比較実験スクリプトの公平性（`scripts/balance-research/compare-ai-*`, `lib/cell.ts`）**
   - `JOBS=1` と `JOBS=2`（または `N`）で同一条件を実行したとき決定論的に一致するか。
   - イテレーション揃え比較と実行時間揃え比較が公平に分離されているか、計測値（`ms/decision`, `nodes/decision`, `sims/decision`, `applyCalls`, `terrainRetries`）の集計や比較ロジックにバグ・歪みがないか。
   - `lib/cell.ts` の変更が既存の他研究スクリプトを壊していないか。
