# M5b-T01 完了報告：TS コア決定論ヒューリスティック AI と非チート検証

- 実施日: 2026-12-04
- 担当: Claude Code（Opus 5.5）
- ブランチ: main（push はしていない）
- 親ベースライン: a2d390d（タスク定義書）。作業中に 0abcf08（CI 追加、別作業）が先に入っている
- 結果: **完了**
  - TDD で進めた。先に tests/unit/core-m5b-ai.test.ts・tests/unit/core-m5b-ai-property.test.ts・tests/unit/core-purity.test.ts の追加分を書いた。
  - Red は「AI_PROFILES is not iterable」と「ai.ts がない」の2件で確認した。そのあと本体を実装して Green にし、整理した。
  - formal/ 配下 18 本の .qnt は変えていない。shasum -a 256 の値は、作業前（HEAD の内容）と作業後で 18 本とも一致した。
  - src/core/observation.ts（PlayerObservation・projectObservation）は変えていない。
  - tests/regressions/itf/ は .gitkeep のみ。
  - 終了コード 0 を確認したもの: npm run typecheck、npm test（pretest を含む。vitest 67 ファイル・2323 件）、npm run build。

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| src/core/ai.ts | 新規。AI の型（AI_PROFILES、AiProfile、AiCommand、AiOwnUnitDetail、AiBoardTopology、AiDecisionContext、AiDecision）を定義した。ほかに、公開トポロジ補助の createAiBoardTopology・tilesAtTopologyDistanceTwo、候補の列挙と評価を行う rankAiCandidates、decideAiCommand を置いた。import は observation.ts（型のみ）・ruleset.ts・types.ts だけ |
| src/core/ai-runner.ts | 新規。MAX_AI_STEPS_PER_TURN（64）、buildTopology、buildAiDecisionContext、stepAiPlayer、runAiTurn、simulateAiMatch |
| src/core/engine.ts | M5b の公開型・関数を再エクスポートした（既存の関数は変えていない） |
| tests/unit/core-m5b-ai.test.ts | 新規。単体・境界・プロファイル差・ランナー・全 36 対局の完走 |
| tests/unit/core-m5b-ai-property.test.ts | 新規。fast-check による情報非干渉と、合法性・停止性 |
| tests/unit/core-purity.test.ts | ai.ts・ai-runner.ts の禁止 API の検査と、ai.ts の非チート import の検査を追加した |

## 2. AI の設計

### 入力（非チート）

- AI に渡すのは AiDecisionContext だけ。中身は次のとおり。
  - 観測射影
  - 自軍の生存部隊の手番中の詳細
  - 位相グラフ（tileIds、neighborsByTile、capitals のみ。地形・特徴は持たない）
  - 公開設定 config
  - 通行不能だった未探索マスの記憶 blockedUnexploredTiles
- ai.ts は EngineState・MapGraph を参照しない。validation・resolver・map-graph・engine・ai-runner も import しない。これは単体テストと純粋性テストでソースを走査して確かめている。
- マスの地形・特徴・施設・領有は、観測射影の tiles から読む。Unexplored のマスは地形を不明として扱う。
  - 進入候補には残す。開拓の価値を付ける。
  - 首都までの距離の計算では通れるものとみなす。

### 候補と評価

- 合法性の事前判定は、validation.ts と同じ条件を観測だけで写したもの。
  - canCommand: 徴兵直後でない、移動力 1 以上、行動済みか行動枠 1 以上。
  - 歩く前の行動（建設・長距離）: 未行動・未移動・移動力満タン・行動枠 1 以上。
  - 技術: 行動枠不要。Medieval は先行系統数の前提あり。
  - 追加研究・徴兵: 行動枠と資金。
- 即時勝利は固定の大きな点にした。プロファイルによらず最優先になる。
  - Medieval の解禁: 100000
  - 敵首都の部隊を撃破して進入、または空いた敵首都へ進入: 50000
- 近接・長距離の評価は観測から見積もる。
  - 丘の加算（攻撃元の観測の特徴と、手番開始位置かどうか）を入れる。
  - 標的マスの森・防衛施設の軽減を入れる（観測スナップショットから。不明なら 0）。
  - 撃破できるか、反撃で自滅するかを見積もる。自滅するだけの攻撃は候補にしない。
- 移動の評価は次の合計。
  - 加点: 未探索の開拓、領土拡大・敵領の奪取、資源・未探索遺跡、敵首都への距離の短縮
  - 首都防衛: 自首都の 2 歩以内に観測できる敵がいるときは、首都を空けない、首都へ戻る
  - 減点: 隣接する敵の反撃による危険
  - 行動枠: 未行動の部隊なら枠を消費する減点、移動済みの部隊の 2 歩目は無料の加点
- 手番終了は常にスコア 0 の候補として入る。スコア 0 以下の行動は候補に入れないので、無駄打ちや損害だけの手より手番終了を選ぶ。
- タイブレークは確定的な全順序にした。
  - スコア降順。同値なら、コマンド種別（UnlockTech → MeleeAttack → RangedAttack → StepMove → BuildFacility → Recruit → AdditionalResearch → EndPlayerTurn）の順。
  - 種別も同じなら、部隊添字 → マス → 施設 → 技術の昇順。
  - 乱数は使わない。

### プロファイル

重みの表で差を付けた。代表局面（7×7、資金 12）での選択は、テスト aiProfileDifferenceTest で確かめている。

| プロファイル | 重く見るもの | 代表局面での手 |
|---|---|---|
| balanced | 経済施設・領土拡大。首都防衛はやや重め | 首都で経済施設を建設 |
| aggressive | 戦闘・前進・徴兵 | 徴兵（資金がなければ敵首都へ前進） |
| science | 技術解禁・科学施設・追加研究・資源/遺跡 | 首都で科学施設を建設 |

### ランナー

- stepAiPlayer の流れは次のとおり。
  - 決着後と PlayerTurn 以外では何もしない（advanced: false）。
  - 判断した手を applyCommand / endPlayerTurn で適用する。
  - 移動または近接攻撃が ImpassableTerrain で拒否されたら、そのマスを blockedUnexploredTiles に記録し、選び直す（マス数＋1 回まで）。
  - Navigation の解禁に成功したら記憶を空にする。
  - それ以外の拒否では endPlayerTurn へフォールバックする（fallback: true）。
- runAiTurn は、手番の交代・決着・上限 64 手まで反復する。上限に達して手番が残っていれば endPlayerTurn で締める（forcedEnd: true）。手番が替わると記憶を捨てる。
- simulateAiMatch は、決着か maxTotalSteps まで 1 手ずつ進める。1 手番の上限による強制終了も 1 手に数える。返す値は、最終状態・手数・全イベント・全判断・全拒否・フォールバック回数。

### タスク定義からの追加・解釈（レビューで確認してほしい点）

1. rankAiCandidates を公開した。全候補をスコアと確定順で並べて返す。タイブレークの全順序をテストで確かめるために使う。decideAiCommand はその先頭を返す。
2. stepAiPlayer の結果に rejections（拒否された手と理由）と fallback を足した。オプションに decide（判断関数の差し替え、テスト用）を足した。予期しない拒否からのフォールバックは decide の差し替えで検証している。
3. ImpassableTerrain の記憶を、近接攻撃にも広げた。未探索マスの敵を、航海なしで撃破して海へ進入しようとした場合に備えるため。移動と同じ扱いにした。
4. 「該当手番でない場合」について、stepAiPlayer は常に手番の勢力として打つので、何もしないのは決着後と PlayerTurn 以外だけにした。相手手番のコンテキストを decideAiCommand に渡すと手番終了を返す（aiNotMyTurnTest）。
5. 徴兵の targetTile は常に省略した（エンジンが首都優先で配置する）。観測上の候補がなければ不発扱いの低い点（3）にした。不発は資金・科学のボーナスで、費用はかからない。RuleConfig に maxUnitsPerPlayer はないので、部隊数の上限は見ていない。
6. engine.ts が ai-runner.ts を再エクスポートし、ai-runner.ts が engine.ts の applyCommand・createInitialState を使うので、循環 import になる。どちらもモジュールの評価時には相手の関数を呼ばないため、ESM で問題なく動く。typecheck・vitest・vite build で確認した。

## 3. 検証結果

| 項目 | 結果 |
|---|---|
| Red の確認 | M5b の 2 ファイルが AI_PROFILES is not iterable で失敗、純粋性テストの追加 2 件が ai.ts なしで失敗 |
| shasum -a 256 formal/*.qnt formal/witnesses/*.qnt | 18 本。HEAD の内容と作業前後で一致 |
| npm run typecheck | 終了コード 0 |
| npm test（pretest 含む） | 67 ファイル・2323 件すべて合格（3 回目の実行。下の注を参照） |
| npm run build | 成功（dist/assets/index-*.js 95.74 kB） |
| tests/regressions/itf/ | .gitkeep のみ |

注: formal-jvm-tmpdir.test.ts の apalacheServerUsesSessionTmpTest が、npm test の 1・2 回目で 15 秒タイムアウトした。

- 単独実行では 275ms で合格した。
- M5b のテストを除いた npm test でも合格した。
- 3 回目の npm test では全件合格した。
- M5b のテスト 2 ファイルは合計約 0.35 秒で、CPU 負荷は小さい。
- 偽の java スクリプトについての推測（確かめていない）: echo の直後、exec sleep 60 の前に SIGTERM が届くと、sleep が 60 秒残る競合がある。テストファイルが増えて実行順・並列の割り当てが変わり、これが表に出たと見ている。
- 今回のスコープ外なので変えていない。再発するなら、別タスクで偽 java の trap と exec の順序を見直すことを提案する。

### AI 対 AI の全 36 対局（参考、既定シード）

- 対象: 4×5・7×7 × 霧あり/なし × 3×3 プロファイル
- 全対局が 10 ターン以内に決着した。フォールバックは 0。拒否は霧ありの ImpassableTerrain だけ（対局あたり 0〜8 件）。
- science 側は ScienceVictory で勝つことが多い（7×7 では T4）。aggressive 同士・aggressive 対 balanced は EconomicVictory か CapitalFall で終わる。
- バランス調整は本タスクの範囲外。7×7 で T4 の科学勝利が早すぎないかは、M5b-T02 以降の観察対象として残す。

## 4. 追加・更新したテスト

追加（tests/unit/core-m5b-ai.test.ts）:

- 非チート: aiSourceNoCheatImportTest, aiTopologyHasNoTerrainTest, aiContextIsObservationOnlyTest, aiContextExcludesDeadOwnUnitsTest
- 決定論: aiDeterminismTest, aiDefaultProfileTest, aiNotMyTurnTest
- 戦術: aiMedievalVictoryTest, aiCapitalKillTest, aiEmptyCapitalTest, aiFavorableMeleeTest, aiAvoidSuicideMeleeTest, aiRangedAttackTest, aiNoRangedWithoutCombatTest, aiSecondStepWithoutSlotsTest, aiExploreUnexploredTest, aiTechContinueWithoutSlotsTest, aiNoSlotNoUnitActionTest, aiRecruitTest, aiFacilityTest, aiResearchTest, aiTieBreakTest
- プロファイル差: aiProfileDifferenceTest, aiAggressiveAdvanceTest
- ランナー: aiStepFinishedTest, aiStepAppliesDecisionTest, aiImpassableMountainRecoveryTest, aiImpassableSeaRecoveryTest, aiBlockedTilesSkippedTest, aiNavigationReleasesSeaTest, aiFallbackOnUnexpectedRejectionTest, aiRunTurnEndsTurnTest, aiRunTurnMaxStepsTest, aiRunTurnFinishedTest
- 対局: aiMatchCompletesTest（4×5・7×7 × 霧あり/なし × 3×3 プロファイルの 36 件）, aiMatchDeterminismTest, aiMatchMaxTotalStepsTest

追加（tests/unit/core-m5b-ai-property.test.ts、fast-check）:

- aiNonInterferenceTest: 視界外の情報を書き換えても、コンテキストと 3 プロファイルの判断がバイト一致する。書き換える情報は次のとおり。
  - 未探索マスの地形・特徴・施設・領有、探索済みで視界外のマスの可変状態
  - 1 歩外の外の敵部隊の HP・消滅・位置、視界外の敵新兵の newlyRecruited、敵部隊の手番中の項目
  - 相手の資金・科学・接続・遺跡・徴兵番号、PRNG、相手の霧記憶
- aiNonInterferenceBlockedTest: 通行不能の記憶を渡した場合も非干渉が保たれる。
- aiVisibleChangeControlTest: 正対照。視界内の敵の HP や自軍資金が変わると、コンテキストが変わる。HP 2 の敵なら撃破に向かい、HP 4 の敵なら自滅を避ける。
- aiMatchLegalityPropertyTest: ランダムな盤面 4 種・プロファイル・シード・霧・初期資金で AI 対局を行い、各手の後の状態不変条件・1 手番 64 手以内・拒否の種類・決着を確かめる。
- aiSimulateMatchPropertyTest: simulateAiMatch が決着し、決定論的であることを確かめる。

更新（tests/unit/core-purity.test.ts）:

- 「M5b の AI モジュール ai.ts・ai-runner.ts も走査対象に含まれ、全禁止 API がゼロ」を追加した。
- 「M5b の ai.ts は EngineState・MapGraph を参照せず、validation.ts・resolver.ts・map-graph.ts を import しない（非チート）」を追加した。
- 既存のファイル別 noForbiddenApiTest は、ai.ts・ai-runner.ts にも自動で適用される。

## 5. 実験記録（100apps）

- 作ったもの: 観測射影だけで打つ決定論 AI と、拒否から回復する手番ランナー。
- ペインと場面:
  - 盤面の隣接を手計算で見積もり、実際と違っていた（7×7 の 45 の隣接など）。
  - シナリオを書く前に、ノードのスクリプトで隣接表を出して確かめ直した。
- 試した改善:
  - タイブレークの検証のため、全候補の順位付け（rankAiCandidates）を公開した。
  - プロファイル差は「代表局面で 3 者が別の手」「種類の範疇」という性質としてテストに書いた。重みはそのテストに合わせて調整した（balanced の経済重み 1.4 → 1.5、部隊不足の加点 12 → 6）。
- 次回確認すること:
  - formal-jvm-tmpdir の 15 秒タイムアウトが再発するか。
  - 7×7 の科学勝利 T4 がゲームとして早すぎないか（M5b-T02 の Web 対戦で観察する）。
