# M4b-T02b 実装レポート（TS コア Rules / Resolver / Engine）

## 結果
| コマンド | 終了コード | 結果 |
|---|---:|---|
| `npm run typecheck` | 0 | エラーなし |
| `npm test`（pretest の Quint simulate・トレース生成を含む） | 0 | 50ファイル・1646テスト緑 |
| `npm run mbt:fresh` | 0 | F0 照合 164テスト緑 |
| `npm run mbt:f4:fresh` | 0 | F4 照合 204テスト緑 |
| `npm run build` | 0 | vite build 成功 |
| `git diff --name-only formal/` | — | 空（形式モデル 16 本は無変更） |
| `ls -A tests/regressions/itf/` | — | `.gitkeep` のみ |

## TDD の経緯
1. **Red**: `tests/unit/core-m4b-resolver.test.ts`（56件）を、実装に手を付ける前に作成・実行した。結果は **49 failed / 7 passed**。
   失敗の主因は `unlockTech` / `rangedAttackUnit` / `additionalResearch` / `validateRangedAttack` / `getAvailableRangedTargets` / `hasTech` が未定義（`TypeError: ... is not a function`）なこと、`DEFAULT_RULE_CONFIG` が M4a 値のままなこと、`techs` が未初期化なこと、`DefenseTechRequired` が未実装なこと。
   通った7件は、M4A/M3 プリセットの不変性、`seaPassable` の判定、空の海・山への近接で `NoEnemyAtTarget` を返す順序など、既存の挙動で満たせるものだった。
2. **Green**: `src/core/*` と `src/web/messages.ts` を実装し、新規56件が緑になった。その後の全体実行では、既存テストの 152 件が失敗した（M4b 既定化と `EngineState` 拡張の影響）。互換の切り分け（下記）を行って全件緑にした。
3. **Refactor**: 建設と長距離攻撃の「歩く前の部隊」の前提検査（`playing`→所有→生存→徴兵直後→行動枠→歩く前）を、`validation.ts` の `readyActorRejection(state, unitId, movedReason)` にまとめた。拒否理由と順序は変えていない（全テスト緑で確認）。

## 修正ファイル（実装）
- `events.ts`: `UnitDefeatedEvent.cause` に `RangedFirstStrike` と `RangedCounter` を追加した。
- `messages.ts`: `DEFEAT_CAUSE_TEXT` に「長距離先制」と「防衛施設の長距離反撃」を追加した。網羅性は `satisfies Record<UnitDefeatedEvent["cause"], string>` で型保証している。
- `ruleset.ts`: `DEFAULT_RULE_CONFIG` を、`M4A_RULE_CONFIG` に M4b の6つの切替（`techEnabled` / `defenseRequiresCombatTech` / `rangedRequiresCombatTech` = true、`domesticFacilityBonus` 1、`researchFumbleRatePercent` 15、`vpPerTech` 5）を重ねた凍結オブジェクトにした。他の M4b 値は M4A と同値で、計画書 §2 と一致する。M4A と M3 は変更していない。
- `validation.ts`:
  - `EngineState` に `techs` と `techFirstUnlockedTurn` を追加した。
  - ヘルパー `hasTech` と `canEnterSea` を追加した。
  - 移動と近接の判定を `isPassableFor(…, hasTech(owner, "Navigation"))` に変えた。近接は敵の確認の後に判定する。
  - 防衛施設を戦闘技術なしで建てようとすると `DefenseTechRequired` を返す。判定は `FacilityAlreadyBuilt` の後、`InsufficientTreasury` の前に置いた。
  - `validateRangedAttack`、`validateUnlockTech`（`TechPrerequisiteNotMet` は `InsufficientScience` より先）、`validateAdditionalResearch`、`getAvailableRangedTargets` を追加した。
- `economy.ts`: `stableTreasuryOf` / `stableScienceOf` / `collectStableProduction` に省略可能な引数 `hasDomesticTech = false` を追加した。陸マスの経済・科学施設に、接続・飛び地とも `domesticFacilityBonus` を加算する。先着収入は変えていない（C-03）。
  - 注: 指示書は `stableTreasuryOf(tile, terrain, isConnected, config, hasDomesticTech)` という引数順を例示していたが、既存の引数順（`tile, connected, config`）を保ち、末尾に引数を足す形で後方互換にした。
- `victory.ts`: `VpExtras.techs?` を追加し、`techs = 取得数 × vpPerTech` を `total` に合算する。中世も数える（M4b-07②）。
- `resolver.ts`:
  - `freezeState` で技術の2項目を凍結するようにした。
  - `grantCapitalDefenseIfEligible` を追加した。施設は `FACILITY_TYPES` の順に並べる。
  - `resolveRangedAttack` を追加した。会心なしで PRNG は進めない。撃破しても進入せず、通行回数と訪問は変えない。補給は再計算する。
  - `resolveUnlockTech` を追加した。中世は即時に `ScienceVictory` で決着し、`TechUnlocked`→`GameEnded` だけを出す（`PlayerTurnEnded` は出さない）。
  - `resolveAdditionalResearch` を追加した。
  - `resolveEndPlayerTurn` で、④に内政技術、③⑥⑦の VP に技術 VP、⑧に技術伝播を加えた。
- `engine.ts`:
  - 初期状態に `techs: {A:[],B:[]}` と、全技術を null にした `techFirstUnlockedTurn` を加えた。
  - `assertBoard` を `isPassableFor(pos, config, false)` に変えた。初期配置は技術なしなので、海には `seaPassable` のときだけ置ける。
  - `rangedAttackUnit` / `unlockTech` / `additionalResearch` を公開し、`applyCommand` の3ブランチをこれらに接続した。
  - 新しい検証関数と `hasTech` / `canEnterSea` も再エクスポートした。
  - `core.ts` / `index.ts` は存在しないため、公開面は `engine.ts` だけになる。
- `controller.ts`: コメントだけを修正した（既定が M4b になったこと）。

## TechSpread のイベントの turn と順序
- `formal/f5_tech_ranged.qnt` の `endWith` ⑧は、手番交代と同じ1ステップの中で `spreadOf(…, finalTurn, delay)` を計算する。判定に使うのは**次の手番のターン** `nextTurn`（B の後は turn+1）で、条件は `nextTurn >= T0 + techSpreadDelayTurns`。モデルにはイベントの順序や turn の概念がなく、要約 `lastAction.spread` を持つだけ。
- TS 側では、判定は F5 と同じく `nextTurn` を使う。イベントは既存の `TurnAdvanced` と同じ `EventLog` に、`PlayerTurnEnded` → `TurnAdvanced` → `TechSpread`（`SPREADABLE_TECHS` 順）の順で積む。
  - したがって `TechSpread.turn` は `TurnAdvanced.turn` と同じく**終了した手番のターン**（log の turn）になる。
  - 例: B が T1 に戦闘技術を解禁した場合、B の T2 の手番終了で A の T3 へ交代し、`TurnAdvanced{turn:2, nextTurn:3}` → `TechSpread{turn:2, player:A}` の順に出る。
  - `TechSpread.seq` は `TurnAdvanced.seq + 1` になる。これらはテストで固定した。
- 収穫済みの解除（`resetHarvestedForNewTurn`）は伝播より先に行う。伝播で自動付与した防衛施設はその上に重ねるので、消えない（テストで固定）。

## 互換の切り分け（既存テスト・MBT）
- **F4 MBT**:
  - `tests/mbt/f4-model.ts` の `f4RuleConfig` を `M4A_RULE_CONFIG` 基準に変えた。
  - `tests/mbt/f4-model.test.ts` の `f4DefaultConfigSourceTest` は、比較先を `M4A_RULE_CONFIG` にした。
- **F0/F4 状態射影**:
  - `tests/mbt/state-projection.ts` と `tests/mbt/f4-state-projection.ts` で、`techs` / `techFirstUnlockedTurn` をエンジン専用の項目として許容した。
  - F0/F4 には技術がないため、空でなければ例外にする（黙って捨てない）。
  - `tests/mbt/state-projection.test.ts` の `engineKeysTest` のキー一覧も更新した。
- **M4a 単体テスト**:
  - `tests/unit/helpers/m4a-craft.ts` の `init7`（core-m4a-rules と core-m4a-ruleset-propagation が使う）を `M4A_RULE_CONFIG` 基準にした。
  - `tests/unit/core-m4a-resolver.test.ts` の `init` と、`tests/unit/core-m4a-property.test.ts` の設定生成（`m4aConfig`）も同様にした。
- **web-controller**:
  - `buildTest` / `buildRejectTest` / `canBuildTest` は、M4a 互換の盤（`m4aApp()`）で行うようにした。
  - `canBuildTest` には、M4b 既定では防衛施設のボタンが不活性になることを追加した。
- **T02a のテスト**: `core-m4b-types-map-ruleset.test.ts` の DEFAULT のテストを、M4b 有効化後の値に更新した。
- M3 系や T02 系の既存テスト（M3 プリセットを使うもの、または DEFAULT の上書きで M4b の影響を受けない局面のもの）は、無変更で緑。

## 追加・更新したテスト
- 追加: `tests/unit/core-m4b-resolver.test.ts`（56件。一覧はコミットメッセージに記載）
- 更新:
  - `tests/unit/core-m4b-types-map-ruleset.test.ts`: DEFAULT_RULE_CONFIG の M4b 値
  - `tests/unit/web-controller.test.ts`: buildTest / buildRejectTest / canBuildTest
  - `tests/mbt/state-projection.test.ts`: engineKeysTest
  - `tests/mbt/f4-model.test.ts`: f4DefaultConfigSourceTest
  - M4a の各テスト: 設定の基準を M4A に固定（テスト名は不変）

## M4b-T02c への引き継ぎ
- F5 MBT（`f5_tech_ranged.qnt` の `f5_mbt` / `f5_ten_turns` との照合）は未着手。射影には次が要る。
  - `techs`（集合）と `techFirstUnlockedTurn`（未解禁は `NO_TURN = 0`。TS は null）の写像。
  - F5 の部隊 ID 枠 `A0..A2/B0..B2` と `deployed`。
  - `lastAction` の `RangedAttackAction` / `UnlockTechAction` / `AdditionalResearchAction`、`spread`、`capitalDefenseGranted`。
- 追加研究のファンブルは、TS では PRNG（`rollPercent`）で決まる。F5 では `fumble` が非決定なので、照合では会心と同様に、1回ごとに `researchFumbleRatePercent` を 0 か 100 に差し替える必要がある。
- 長距離攻撃は TS で PRNG を進めない。F5 も rng を持たないので、射影上の差は出ない。
- 検証の順序について、F5 の `rangedFlags` は `isReady` と行動枠の判定を技術の判定より先に行う。TS も `MovedBeforeRangedAttack` → `RangedTechRequired` の順で、矛盾しない。
- Web の技術パネル、長距離攻撃の「射」表示、`TechSpread` などの文言の仕上げは T04 で行う。T02b では、拒否理由とイベントの暫定文言、および `DEFEAT_CAUSE_TEXT` の網羅だけを済ませた。
- テストが失敗すると `tests/regressions/itf/` に反例が出力される。失敗した後は、削除してから `.gitkeep` だけになっていることを確認すること。
