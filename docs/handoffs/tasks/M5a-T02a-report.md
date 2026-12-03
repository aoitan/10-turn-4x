# M5a-T02a 完了報告：TS コア observation.ts・fogEnabled 設定・Engine 統合

- 実施日: 2026-12-03
- 担当: Claude Code（Opus 5.5）
- ブランチ: main（push はしていない）
- 結果: **完了**。
- 終了コード 0 を確認したもの: npm run typecheck、npm test（vitest 60 ファイル・2006 件）、mbt:fresh（164 件）、mbt:f4:fresh（204 件）、mbt:f5:fresh（199 件）、npm run build。
- formal/ 配下の .qnt 18 本は変更していない（git diff --stat formal/ が空）。
- tests/regressions/itf/ は .gitkeep のみ。

## 1. TDD の経過

1. **Red**
   - src/core を変更する前に tests/unit/core-m5a-fog.test.ts（27 件）を書いて実行した。
   - 失敗を確認した。理由は「Cannot find module '../../src/core/observation.ts'」で、スイート全体が失敗した（0 件実行）。
2. **Green**
   - ruleset.ts（fogEnabled・M4B_RULE_CONFIG）、observation.ts（新規）、validation.ts（EngineState.fog）、resolver.ts（commitState で同期・凍結）、engine.ts（初期の霧・再エクスポート）を実装した。
   - 新規 27 件はすべて通過した。
3. **既存テストの後方互換**
   - npx vitest run の全体実行で 11 件が失敗した。原因は次の3つ。
     - 状態射影のキーの厳格検査が fog を知らない。
     - M4b テストが DEFAULT_RULE_CONFIG の値を固定していた。
     - 対称性テストの鏡映ヘルパーが fog を写していない。
   - §3 のとおり直して、全件通過を確認した。
   - 1回目の失敗実行で tests/regressions/itf/ に差分ファイルが出力された。今回の実行で作られたもの（22:00 以降の更新）だけであることを確かめてから削除した。
4. **Refactor**
   - projectObservation で God と全公開の判定を、記憶 memory の有無1つにまとめた。

## 2. 実装の要点

| ファイル | 内容 |
|---|---|
| src/core/ruleset.ts | RuleConfig.fogEnabled を追加し、BOOLEAN_KEYS で検証（真偽値以外は RangeError）。M4A・M3 は false、M4B_RULE_CONFIG（旧 DEFAULT の値＋ false）を新設、DEFAULT は M4B に true を重ねた値 |
| src/core/observation.ts | 新規。型（TILE_VISIBILITIES、TileVisibility、TileSnapshot、FogPlayerMemory、FogState、ObservationViewer、ObservedTile、ObservedUnit、ObservedEconomyView など、PlayerObservation）、snapshotOfTile、computeVisibleTiles、computeUnitSightTiles、createInitialFogState、syncFogState、projectObservation、isEventObservableBy、projectEventsForPlayer |
| src/core/validation.ts | EngineState に fog: FogState を追加 |
| src/core/resolver.ts | freezeState で fog を深く凍結する。commitState を新設し、8 種の resolve 関数のすべての確定点（科学勝利の即決着・手番終了・決着を含む 11 か所）で、遷移後の盤面・部隊・状態・設定から syncFogState を実行してから凍結する |
| src/core/engine.ts | createInitialState で createInitialFogState を設定する。observation.ts の公開型・関数を再エクスポートする |

視界の規則は formal/f6_hybrid_fog.qnt の visibleFromMaps と同じ。

- 対象となる部隊・マス
  - 領有する陸マスと、未移動の生存部隊の位置。この2つは隣接1マスまで含める。
  - 移動済みの部隊の visitedThisTurn。こちらはマス自身だけを含める。
- 決着後と霧なしでは、全マスを視界とする。
- 初期の探索済みは、視界と両首都の和とする。
- 同期では、視界内のマスのスナップショットを真の値で上書きし、視界外のマスは前の値を保つ。

## 3. 後方互換の固定

- tests/mbt/state-projection.ts・f4-state-projection.ts・f5-state-projection.ts
  - エンジン専用キーに fog を追加した。
  - state.config.fogEnabled が true の状態は、射影せずに例外を投げる（黙って無視しない）。
- tests/mbt/f5-model.ts の f5RuleConfig を M4B_RULE_CONFIG 基準にした。
  - f5-model.test.ts の f5DefaultConfigSourceTest は、M4B_RULE_CONFIG と F5_M4B_DEFAULT_CONFIG の1対1対応を確かめる。
  - F0 は M3 設定、F4 は M4A 設定を基準にしていて、もともと fogEnabled = false なので変更していない。
- M4b ユニットテスト3本で、DEFAULT_RULE_CONFIG の値を固定していた箇所を M4B_RULE_CONFIG へ移した。DEFAULT = M4B＋霧ありの検査を足した。
- tests/unit/helpers/core-mirror.ts
  - mirrorState で fog も写すようにした（勢力の入れ替え、マスの鏡映、スナップショットの owner の入れ替え）。
  - withoutHarvest で、スナップショットの収穫済みも外すようにした。
  - core-t02c-property.test.ts の重複していた鏡映ヘルパーを、この共有ヘルパーに置き換えた。これにより、対称性の性質テストが霧の対称性も検査するようになった。
- web 側（controller など）は DEFAULT（霧あり）のままで、全テストが通った。
  - 霧は規則に影響しない。UI はまだ観測射影を使っていない。

## 4. タスク定義書から意図して変えた点（情報漏洩ゼロの原則を優先）

タスク定義書のイベントの個別規則の一部は、同じ節の「原則」（秘匿経済の数値や視界外のマス変化を推論できないこと）と食い違っていた。原則を優先して、次のように実装した。

1. **相手の UnitStepped**
   - 移動先 to が観測側の visibleTiles に入るときだけ見える。
   - 1歩外の環（unitSight の中で visible の外）への移動は、newTraffic から未探索マスの通行量が漏れるので見せない。部隊そのものは観測射影の units に出る。
   - 「from か to が unitSight 内なら見える」とすると、視界外への移動先 to も漏れる。
2. **相手の FacilityBuilt・UnitRecruited・RuinsExplored・TechUnlocked**
   - newTreasury・newScience・cost を持つので、相手視点では false にした。
   - 結果は観測射影から分かる。施設はスナップショット、新部隊は units、技術は techs に出る。
3. **相手の TechSpread**
   - 原則は公開する。
   - ただし capitalDefenseGranted が true で、相手首都が視界外のときは隠す。視界外の首都に防衛施設が付いたことが漏れるため。
4. **PlayerObservation の remainingSlots・maxSlotsThisTurn**
   - 霧ありの進行中、相手手番の値は null にした。
   - 行動枠は手番開始時の資金の閾値から決まるので、相手の資金帯が漏れるため。
5. **決着した操作のイベント**
   - afterState.status === "Finished" の操作のイベントはすべて見せる。決着時点で全状態を公開するため。
   - それより前の操作のイベントは、各操作の前後の状態で判定する。

M5a-T02b 以降（UI・AI）で異論があれば、この節を見直す。

## 5. 追加・更新したテスト

- tests/unit/core-m5a-fog.test.ts（新規 27 件）: fogConfigPresetTest、fogConfigValidationTest、initialVisibilityTest、unexploredHidesEverythingTest、initialFogStateTest、initialEnemyUnitsHiddenTest、passDoesNotRevealNeighborsTest、endTurnRevealsArrivalNeighborsTest、oneStepStopVsTwoStepPassTest、redarkKeepsStaleSnapshotTest、capitalSnapshotStaleTest、syncFogMonotoneTest、enemyOnUnexploredSeenTest、unitSightIsNeighborhoodTest、rangedTargetsWithinSightTest、economyHiddenWhilePlayingTest、scienceVictoryRevealsAllTest、capitalFallRevealsAllTest、enemyTurnSlotsHiddenTest、hiddenEnemyMoveFilteredTest、visibleEnemyMoveShownTest、economyEventsHiddenTest、noFogShowsAllEventsTest、noLeakInShownEventsTest、noFogAllVisibleTest、godViewTest、fogFrozenAfterResolveTest
- tests/mbt/state-projection.test.ts
  - fogEnabledRejectTest（新規）
  - engineKeysTest（更新: fog をエンジン専用キーに追加）
- tests/mbt/f4-model.test.ts: f4FogEnabledRejectTest（新規）
- tests/mbt/f5-model.test.ts
  - f5FogEnabledRejectTest（新規）
  - f5DefaultConfigSourceTest（更新: M4B_RULE_CONFIG 基準）
- tests/unit/core-m4b-resolver.test.ts: 「M4b 以外のキーは M4B と M4A で同値」（更新）
- tests/unit/core-m4b-ruleset-propagation.test.ts: 「M4B_RULE_CONFIG の M4b 追加キー 17 個をすべて個別に確かめている」（更新）
- tests/unit/core-m4b-types-map-ruleset.test.ts: 「M4B_RULE_CONFIG は M4a に M4b の6切替を重ねた値」（更新: DEFAULT = M4B＋霧ありの検査を追加）
- tests/unit/core-t02c-property.test.ts・core-m3c-property.test.ts の対称性テスト（共有の鏡映ヘルパーで fog も比べるように更新）

## 6. 次回確認すること

- M5a-T03 で、F6 の MBT 照合（fog と projectObservation を F6 の explored・snapshots・observation と突き合わせる）を行い、TS 実装と形式モデルの一致を確かめる。
- 本タスクの一致の根拠は、規則を写したことと単体テストだけ。
- §4 のイベントフィルタの判断が、UI のログ表示で不足しないかを M5a-T02b で確かめる。
