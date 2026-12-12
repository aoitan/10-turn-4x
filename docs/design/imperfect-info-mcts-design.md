# 10ターン4X 限定情報MCTS 調査・設計案

作成日: 2026-12-10  
ステータス: 設計調査（実装前の論点・比較・段階計画の整理。コード・ルール・形式仕様への変更なし）  
前提: 既存の完全情報 MCTS（[`src/sim/mcts.ts`](../../src/sim/mcts.ts), `infoRegime = "full_info_ignores_fog"`）は探索実験用の比較基準としてそのまま維持する。

---

## 1. 現行システムにおける状態・観測・情報漏洩の分析

### 1.1 完全状態（`EngineState`）と観測状態（`AiDecisionContext` / `PlayerObservation`）の差分

[`src/core/validation.ts`](../../src/core/validation.ts) の `EngineState`（全情報）と、[`src/core/observation.ts`](../../src/core/observation.ts) の `projectObservation(state, viewer)`・[`src/core/ai-runner.ts`](../../src/core/ai-runner.ts) の `buildAiDecisionContext` が提供する限定情報との差分を下表に示す。

| カテゴリ | `EngineState`（完全情報 / 現行 MCTS 参照） | `PlayerObservation` / `AiDecisionContext`（プレイヤー・観測 AI 参照） | 差分・秘匿の規則 |
|---|---|---|---|
| **地形・特徴・資源種別** | `board.graph`（全マスの地形・特徴）＋ `config.resourceVariants` | `Visible` / `Explored`: 静的地形・特徴あり。<br>**`Unexplored`**: `terrain=null, feature=null, capitalOf=null, snapshot=null` | 未探索マスの地形・特徴・資源配置は秘匿（ただし固定プリセット盤面なら「どの固定マップか」自体は公開）。 |
| **マスの可変状態** | `tiles[t]` の最新の `owner`, `traffic`, `hasRoad`, `harvestedThisTurn`, `ruinsExplored`, `facilities` | `Visible`: 最新。<br>`Explored`: **最後に視界内だった時点の古いスナップショット**（再暗転）。<br>`Unexplored`: `null`。 | 探索済みでも視界外になった後の敵の移動・施設建設・領有変更・通行回数は観測できない。 |
| **部隊一覧・状態** | `units` の全生存部隊の `pos`, `hp`, `mp`, `actedThisTurn`, `hasMovedThisTurn`, `visitedThisTurn`, `stationedAtTurnStart`, `newlyRecruited` | 自軍: `ownUnits` で詳細すべて取得可。<br>敵軍: `unitSightTiles`（= `visibleTiles`＋その隣接1マス）上の生存部隊のみ `pos, hp` を取得可。視界外では `newlyRecruited` も `null`。 | 1歩外リング外の敵部隊は**存在自体が不可視**。見える敵でも現在 `mp`/`actedThisTurn`/`visitedThisTurn`/`stationedAtTurnStart` は不可視。 |
| **経済・資源・接続** | `treasury`, `science`, `connectedTiles`, `exploredRuinsCount`, `economicConnectedCounts` すべて両者保持 | 自軍: `shown=true` で全項目取得可。<br>**相手**: `shown=false`（すべて `null` / 空配列）。 | 相手の所持資金（およびそこから決まる**相手の行動枠数**）、科学蓄積量、接続領土数、自力接続達成数はすべて秘匿。 |
| **手番枠・遺跡キュー・ロックイン** | `remainingSlots`, `maxSlotsThisTurn`, `pendingRuinsChoices[]`, `roundEndLockedEconA`, `tileFirstOwner` | 相手手番中は `remainingSlots=null`。<br>`pendingRuinsChoices` 相手手番時は `null`（`phase` も `PlayerTurn` へ正規化）。<br>B視点進行中は `roundEndLockedEconA=null`。`tileFirstOwner` 自体は観測射影に含めない。 | 相手の残り行動枠、遺跡選択中か否か・候補内容、A の経済勝利ロックイン済みか否かが秘匿される。 |
| **内部乱数状態・連番** | `rngState`（Mulberry32 状態）, `nextSeq`, `nextUnitSeq` | **観測射影に一切含まれない**。 | クリティカル・ファンブル・遺跡抽選結果の将来乱数種が秘匿される。 |
| **公開情報** | `turn`, `activePlayer`, `status`, `techs`, `techFirstUnlockedTurn`, `defeatedEnemyCount`, `board.capitals`, `neighbors` | 同左が公開。 | 技術取得状況・初解禁ターン・撃破数・首都座標・隣接グラフは霧ありでも公開情報。 |

### 1.2 プレイヤーが時系列で取得可能な観測履歴

ゲームの進行に伴って、手番主体 $p$ は以下を時系列履歴 $H_t^p$ として取得・蓄積できる。

1. **自軍の過去の行動列**: 自分が実行した全 `UnitCommand` / `EndPlayerTurn`、および試行して `ImpassableTerrain` 等で拒否された移動先の事実（`blockedUnexploredTiles` に相当）。
2. **観測イベント履歴**: [`src/core/observation.ts`](../../src/core/observation.ts) の `isEventObservableBy(ev, p, before, after)` と `projectEventForViewer(ev, p, before, after)` を通した `GameEvent[]`（視界内への敵進入、視界内の戦闘・施設破壊・領有変化、自軍と関連戦闘、公開イベントである技術解禁・技術伝播・ターン経過・決着）。ただし相手の経済値（資金・科学・コスト・報酬）を含むイベント（施設建設・徴兵・追加研究・先着収入・安定生産・遺跡選択）は相手手番中イベントごと遮断され、**後日の再観測時の状態差分**としてのみ観測される。
3. **観測スナップショット時系列**: 各操作後に更新される `PlayerObservation`（探索済みマスの推移、視界内外で目撃した敵ユニット位置・HP の履歴、公開 `techs` の変化タイミング）。

### 1.3 現行 MCTS（[`src/sim/mcts.ts`](../../src/sim/mcts.ts)）における情報漏洩箇所

現行 MCTS（`decideMctsCommand(state: EngineState, options)`）は次の 5 箇所で**真の `EngineState` を直接参照しており、そのままでは限定情報対戦へ使えない**。

1. **探索木のルート状態（L212）**: 真の `state: EngineState` をそのままルートに置き、霧外の敵ユニット位置・HP・未探索地形・相手資金を完全に見抜いた状態で木を展開している。
2. **合法手列挙（L202, L220 `enumerateLegalCommands(node.state)`）**: 敵首都や未探索マス先の通行可否が**事前検証器 `validateStepMove` により確定**してしまい、未探索の山・海に踏み込む試行錯誤（霧に隠された通行不能マスへの衝突コストや `blockedUnexploredTiles` 発生）が存在しない。
3. **ノード状態と戦術評価（L87–113 `commandPriority`, L37–58 `evaluateTerminalForA`）**: 評価関数が真の `state.tiles`, `state.units`, `state.treasury`, `state.science`, `state.vpBreakdown` を参照して「敵の経済勝利・科学勝利までの正確距離」や「見えているはずのない敵主力」を計算している。
4. **内部乱数 `state.rngState` の決定論的先読み（L145, L223 `applyAiCommand`）**: `applyAiCommand` が真の `state.rngState` をそのまま進めるため、探索内で「次にクリティカルが出るか」「追加研究がファンブルするか」「どの遺跡3候補が出るか」まで**予知して分岐・評価**できてしまう（完全情報ゲームにおける物理乱数シード漏洩）。
5. **ロールアウト内での視界外敵方策の非現実的強さ（L123–149 `rollout`）**: ロールアウト中の敵行動も `state` 全体の `enumerateLegalCommands` と敵首都 BFS に頼り、敵自身が持つべき霧の制約を無視して最適攻撃してくる。

---

## 2. 限定情報 MCTS の既存研究と本ゲームへの関連知見

| 研究・手法 | 原典・代表的知見 | 本ゲーム（10ターン4X）への含意 |
|---|---|---|
| **Determinization / PIMC**（Perfect Information Monte Carlo） | Ginsberg (1999) *GIB*、Frank & Basin (1998) | 観測と整合する完全情報状態 $s_k$ を $K$ 個サンプリングし、それぞれで独立に完全情報 UCT-MCTS を解いて根の行動評価を集約する。実装は最も容易だが、**Strategy Fusion**（各決定論化世界で「自分は隠れ状態を知っている」前提で異なる未来手を打ち、現実には不可能な条件付き勝利を合算評価する）と **Non-locality** に陥りやすい。特に本ゲームの偵察・遺跡探索・待ち伏せ検証では過大評価が問題となる。 |
| **ISMCTS**（Information Set MCTS: SO-ISMCTS / MO-ISMCTS） | Cowling, Powley, Whitehouse (2012) *Information Set Monte Carlo Tree Search* | 決定論化（サンプリング）は毎イテレーションのルートで行うが、**探索木を1本だけ構築し、ノードを「状態」ではなく「情報集合（自分が観測できる行動・観測の履歴）」で表す**。ある決定論化 $d$ に整合する枝（`isCompatible(child, d)`）だけを選択・展開し統計を情報集合単位で共有する。これにより「根または木途中でどの決定論化にいても同一の情報集合では同一の方策に従う」制約が働き、Strategy Fusion を大幅に軽減できる。また複数人（MO-ISMCTS）では各プレイヤー固有の情報集合木を並列管理でき拡張性が高い。 |
| **POMCP**（Partially Observable Monte-Carlo Planning） | Silver & Veness (2010) *Monte-Carlo Planning in Large POMDPs* | 歴史木（行動 $a$ と**観測 $o$** の交互列をエッジ・ノードとする木）と各ノードの**信念粒子群（Particle Filter）**を持ち、1 回のシミュレーションで観測履歴を辿りながら信念を更新・計画する。情報獲得行動（「偵察して観測 $o_1$ なら A、$o_2$ なら B」という適応計画）の理論価値を正確に評価できる一方、本ゲームのように 1 手番 3〜8 回行動・観測空間（`visibleTiles` 変化や複数マス状態更新）が広大な環境では観測分岐が爆発し、**粒子枯渇（Particle Deprivation）**が起きやすい。 |
| **Belief State + Particle Filter Search** | Silver & Veness (2010)、ゲームAIにおける SMC 追跡 | 毎手番・毎行動の観測履歴 $H_t^p$ に整合する仮想世界（粒子 $w_1,\dots,w_N$）を重み付き集合として逐次維持し、未知状態の事前確率分布（事前地図分布・相手方策分布）をより忠実に再現する。 |
| **既存ヒューリスティックによる未知状態推定（過去再生仮説）** | 既報実験仮説ノート（[Terrarium: 短ホライズン4Xの霧とBelief State探索](file:///Users/aoitan/workspace/terrarium/inbox/2026-12-07-10-turn-4x-fog-belief-state-search.md)） | 10ターン4Xは最大 10 ターン・開始後数〜数十行動と短ホライズンであるため、既知初期条件＋自分の実行動履歴＋既存の決定論／ノイジー・ヒューリスティック（`balanced`/`aggressive`/`science`/`economic`）による相手行動シミュレーションを組み合わせ、観測矛盾粒子を棄却／重み減衰させて現在の整合世界群（Belief State）を構築できるという仮説。 |

---

## 3. 5 方式 × 7 評価軸による徹底比較

比較対象:
- **M1**: Determinization / PIMC（決定論化＋独立 MCTS アンサンブル）
- **M2**: ISMCTS（SO-ISMCTS / MO-ISMCTS）
- **M3**: POMCP（行動–観測木＋オンライン粒子フィルタ）
- **M4**: Belief-State 誘導探索（オフライン／手番内粒子フィルタ ＋ SO-ISMCTS / 期待値木探索）
- **M5**: 既存ヒューリスティック過去再生による未知状態推定（生成モデル単体／他方式のサンプラー部品）

| 評価軸 | M1: Determinization / PIMC | M2: ISMCTS (SO / MO) | M3: POMCP | M4: Belief-State + 粒子木探索 | M5: 既存ヒューリスティック推定（過去再生） |
|---|---|---|---|---|---|
| **1. 10ターン短ホライズンとの相性** | **○** 残ターン少なく計算が軽い。10ターン以内なら終局・近似終局に届きやすい。 | **◎** 10ターンでも1行動ごとの情報共有効率が高く、少ないイテレーション（40〜120回）で安定しやすい。 | **△** 10ターンでも1手番3〜8行動×観測多様性で観測分岐が爆発し、60〜200イテレーションでは木が浅くなる。 | **◎** 初期状態から現在まで最大2〜9ターン分の過去再生・整合粒子生成が短時間で現実的に回る。 | **◎（極めて好相性）** 長期4Xでは数百年分・数万通りの敵成長で破綻する「初期からの再生推定」が、10ターン制だからこそ現実的コストで成立する。 |
| **2. 多人数対戦（3勢力以上・Phase D）への適用性** | **○** 手番勢力ごとに独立木を回すだけなのでN勢力化が容易。 | **◎** MO-ISMCTS により各勢力別の情報集合木と多変数報酬ベクトル $\vec{V}\in[0,1]^N$ を素直に導入可能。 | **△** 本来は単一エージェント POMDP 用。対戦相手方策モデルの組込み＋N人ゲーム価値更新が必要で複雑化。 | **○** 粒子内に N 勢力分の隠れ状態を保持でき、各勢力へ既存ヒューリスティック方策を割り当てるだけ。 | **○** 2勢力でも3勢力以上でも同じ AI ランナーを回して過去再生できる（ただし矛盾組み合わせ増で粒子生存率は低下）。 |
| **3. 探索コストと並列化可能性** | **◎（完全並列）** 決定論化 $K$ 本を完全に並列化でき、`worker_threads` 基盤をそのまま活かせる。 | **○（ルート並列/葉並列）** 1本の木を共有する性質上、直列イテレーションが基本。ルート複数木並列やバッチ評価（仮想損失）で並列化可能。 | **×〜△** 観測空間が連続的・組み合わせ的だと各観測枝の試行回数が分散し、1手番に膨大な反復を要する。 | **○** 粒子フィルタの伝播・尤度フィルタリングは粒子単位で完全並列化可能。探索部は M1/M2 次第。 | **◎（並列生成可）** $M$ 本の過去再生シナリオ生成は完全に独立（embarrassingly parallel）。 |
| **4. 未知状態のサンプリング方法** | 観測制約（探索済み不変・視界内最新・未探索確率分布・敵資金上限範囲・`rngState` 再シード）を満たす構造化制約サンプリング、または M5 粒子の利用。 | M1 と同じルートサンプリング（各イテレーション先頭で1粒サンプリング）。木途中で再サンプリングしないのが標準。 | ルート信念粒子から1粒引き、木の遷移とともに `step(s,a)->(s',o)` で観測ノード下へ粒子を貯める。 | 各自軍行動・敵ターン経過のたびに既存粒子を遷移＋観測照合し、不足時は構造化再サンプリングで補充（Particle Rejuvenation）。 | 初期状態（既知または候補マップ）から自分の確定行動列を再現し、相手ターンは既存 `noisy-heuristic` のプロファイル混合（`balanced/aggressive/science/economic`）で走らせ、毎ステップ観測一致フィルタを通す。 |
| **5. Strategy Fusion 等の病理・情報価値** | **×（最大の弱点）** 別々の決定論化木が将来の隠れ状態（敵部隊配置・遺跡結果・山海）を知った前提で分岐するため、偵察前の無謀攻撃や「都合の良い前提」を融合して過大評価する。 | **◎（実用的耐性）** 情報集合木では同一情報集合ノードで同じ探索分岐（自分の合法手かつ相手視点でも区別されない挙動）を使うため、**未観測の情報に依存した条件分岐（Strategy Fusion）を抑止**できる。ただし素の SO-ISMCTS は相手の私的知識に応じた手番予測の過信が残るため、手番中の相手情報も考慮する MO-ISMCTS やロバスト選好が有効。 | **◎（理論上最適）** 観測 $o$ により枝が分かれるため「まず偵察して $o$ を見てから決める」**情報獲得価値（偵察文明や山/海手前の探索）**を理論的に正しく最大化できる。 | **○〜◎** M2（SO-ISMCTS）と組み合わせれば Strategy Fusion を抑えつつ整合的状態重み付けが可能。ただし情報獲得（偵察価値）は明示的観測分岐またはヒューリスティック事前報酬で補う必要がある。 | 単体ではサンプラーであり木探索の病理は M1/M2/M3 に依存。ただし**相手方策仮定にない手**（例: 人間特有の奇襲やMCTSの手）を相手が打つと粒子全滅（粒子退化）を起こすリスクがある。 |
| **6. 既存エンジン・MCTS 実装の再利用性** | **◎（非常に高い）** `applyAiCommand`, `enumerateLegalCommands`, `evaluateTerminalForA`, `projectObservation`, `mcts.ts` の大半を流用可。 | **○〜◎（高い）** `mcts.ts` のノード構造を `key = actionHistory / infoSetKey` ベース＋決定論化フィルタ `isCompatible` へ差し替えるだけで実装でき、`actions.ts`・`engine.ts` を流用できる。 | **△（中程度）** 連続・複合構造の `PlayerObservation` を観測トークンへ離散ハッシュ化する新規レイヤーが必要。`mcts.ts` の状態木は大幅に書き換え要。 | **○** `ai-runner.ts`・`policies.ts`（`noisy-heuristic`）・`projectObservation`・`isEventObservableBy` をそのまま転用して粒子更新器を作れる。 | **◎（極めて高い）** `src/core/ai.ts`（4プロファイル）・`src/sim/policies.ts`（`decideNoisyHeuristicCommand`）・`projectObservation` を無改変で呼び出すだけで実現できる。 |
| **7. 形式仕様 (`formal/`)・ゲームルールへの影響** | **ゼロ**（`src/sim/` 内完結。`EngineState` / ルール / F0–F8 は無改変）。 | **ゼロ**（同上。M5a 観測射影 API を読むだけ）。 | **ゼロ**（同上）。 | **ゼロ**（同上）。 | **ゼロ**（同上）。 |

### 比較総括
- **PIMC (M1)** は最軽量・並列容易だが、10ターン4Xの核心である「霧の推測・偵察価値・未探索マスのリスク」で **Strategy Fusion が顕著に効いてしまう**（たとえば「この未探索マスが平地で敵がいない決定論化では突撃、山なら回避」という不可能な未来予知が平均化され、真の不確実性リスクを過小評価する）。
- **POMCP (M3)** は理想的な情報価値を扱えるが、1手番内連続移動（最大3歩×複数ユニット＋建設/技術/遺跡選択）という高い分岐率と広大な観測空間により、実験可能な計算予算（40〜200 iterations/手）では**木がほとんど再訪問されず性能が出ない**懸念が強い。
- **SO-ISMCTS (M2) × ハイブリッド信念サンプラー（構造化制約サンプリング ＋ 短ホライズン履歴再生粒子 M4/M5）** の組合せが、**Strategy Fusion 抑制・10ターン制との相性・多人数拡張性（MO-ISMCTS）・既存コード再利用性**のすべての軸で最もバランスが優れる。

---

## 4. 最小実装案と段階的高度化ロードマップ

すべて `src/sim/` 配下に新規追加し、`src/sim/mcts.ts`（`full_info_ignores_fog`）および `src/core/*` / `formal/*` は変更しない設計とする。情報前提は `InfoRegime` に `"imperfect_info_fog_on"`（または分離モジュール側タグ）を新設し、既存の霧非漏洩・決定論ルールを適用する。

### 4.1 最小実装案（Stage 0: 構造化決定論化 ＋ SO-ISMCTS）
最小コストで正しく霧を遵守し、Strategy Fusion を抑えながら完全情報 MCTS・ヒューリスティック AI と定量比較できるベースライン。

1. **入力境界の厳格化**:
   - エントリーポイント `decideImperfectMctsCommand(context: AiDecisionContext, history: ObservationHistory, options)` は **`EngineState` を一切受け取らない**（`PlayerObservation`＋公開 `topology`＋`ownUnits`＋`config`＋`blockedUnexploredTiles` のみ）。
2. **観測整合な状態再構成（Structured Determinization）**:
   - 毎イテレーション先頭で、検索用乱数 `searchRng` を用いて観測 `context.observation` に100%整合する仮想 `EngineState`（決定論化世界 $s^{(i)}$）を 1 つ生成する：
     - **公開・視界内タイル**: `obs.tiles[t]` の値で固定。
     - **記憶済み (`Explored`) タイル**: 静的地形/特徴・過去スナップショットを下地に、その後経過ターン分のあり得る施設・所有を整合サンプリング（あるいはスナップショット＋現在敵視界整合調整）。
     - **未探索 (`Unexplored`) タイル**: `blockedUnexploredTiles` に含まれるマスは必ず進入不可（`Mountain` または非航海時の `Sea`）に固定。それ以外は盤面制約（総タイル特性分布事前分布または候補マップ事前情報、設計論点 A 参照）からサンプリング。
     - **敵部隊**: `obs.units` に載っている見えている敵は位置・HP 固定（`actedThisTurn` / `mp` はあり得る範囲でサンプリング）。`unitSightTiles` 外の**見えない敵部隊**は、公開情報 `defeatedEnemyCount`・経過ターン・敵接続領土推定からあり得る残存数と隠蔽可能座標（`!unitSightTiles.has(pos)`）へ配置。
     - **敵経済・その他**: ターン経過と目撃済み領土/施設/技術コスト消費から推定したあり得る範囲で `treasury[foe]`, `science[foe]`, `pendingRuinsChoices` をサンプリング。
     - **PRNG 隔離**: **`s^{(i)}.rngState` は必ず `searchRng` から毎イテレーション再シード**し、真の `state.rngState` によるクリティカル・遺跡結果の予知を物理的に遮断する。
   - **安全不変条件検査**: 生成した $s^{(i)}$ に対し `projectObservation(s^{(i)}, context.player)` を実行し、真の `context.observation`（少なくとも全タイル可視状態・既知地形・目撃ユニット・公開技術・自軍経済）と矛盾しないことをアサートする。
3. **SO-ISMCTS 探索ループ**:
   - 各木ノードは「プレイヤー $p$ 視点の情報集合識別子（アクション列キー＋当該時点での自軍視点の合法性）」を持つ単一の木とする。
   - 選択・展開時: 現在の決定論化 $s^{(i)}$ で**合法かつ互換な子ノード**のうち未展開手を展開（または互換子ノード集合に対して Cowling 式の UCB1 変種：`mean + c * sqrt(ln(availabilityCount(child)) / visitCount(child))` を適用）。※`availabilityCount` は「その子手が決定論化において選択可能だった回数」を数える重要な ISMCTS 補正。
   - 未探索マスへの踏み出しが $s^{(i)}$ 内で `ImpassableTerrain` で拒否された場合: 実際のエンジン／`stepAiPlayer` と同様に、探索内ではその枝を失敗として当該未探索マス失敗情報のみ記録（あるいは決定論化内の地形に応じて合法的に失敗扱いし、無制限な地形透視を防ぐ）。
   - ロールアウトとノード評価: `evaluateTerminalForA` そのままでは隠れた敵 VP に過度依存するため、探索中の内部評価では $s^{(i)}$ 上で勝敗予測しつつも、木構造自体は情報集合単位に集約する。なおロールアウト内で相手手番を回す際も、相手が `Unexplored` マスを透視して最適攻撃しないよう、相手のロールアウト手を `commandPriority`（観測制限版）または `decideAiCommand` 相当にするとより現実的になる。
   - 根の手選定: `visitCount` 最大の手を返す（タイブレークは確定 `commandKey` 昇順）。

### 4.2 段階的高度化案（Stage 1 → Stage 2）

- **Stage 1: 短ホライズン過去再生・粒子フィルタ Belief State（M4＋M5 の統合）**
  - 対戦開始から粒子群 $P = \{(s_m, w_m)\}_{m=1}^M$（例: $M = 32\text{〜}128$）を並列保持する。
  - **更新ステップ**: 自分の手番の各操作後および相手の手番終了後、各粒子に対して「自分の確定コマンドの適用」と「相手プロファイル混合（`balanced`/`aggressive`/`science`/`economic` の `noisy-heuristic`）による相手ターンの確率的シミュレーション」を実行する。
  - **観測整合フィルタ**: 現在の `PlayerObservation`（見えている地形・見えている敵位置/HP・`unitSightTiles` 内に他敵がいない事実・公開技術・撃破数）との一致判定を行い、矛盾粒子は棄却／重み減衰させる。
  - **退化対策（Degeneration Rescue）**: 生存粒子が閾値（例: $M/4$）を下回った場合、直近のスナップショット・生存粒子からの摂動（Structured Jittering）＋ Stage 0 の構造化制約サンプラーで粒子を補充し、粒子枯渇による探索不能を完全回避する。
  - Stage 0 の SO-ISMCTS はルートでこの重み付き粒子集合 $P$ から決定論化をサンプリングするだけでそのまま動く（**木のロジックを変えずに信念の精度だけを上げられる**）。

- **Stage 2: 情報獲得価値（限定 POMCP 枝）・多人数 MO-ISMCTS**
  - **選択的観測分岐**: 偵察文明（`scout`: `first_step_once`）の移動や未探索遺跡周辺など「行動直後に重要観測が分岐する手」に限り、行動後の観測要約トークン（例: `spottedEnemyNear`, `foundRuins`, `foundOre`, `blockedMountain`）で木ノードを細分化し、偵察して情報を見てから手を決める価値（Value of Information）を陽に評価する。
  - **MO-ISMCTS 化**: 相手も相手の観測集合に基づいて行動する複数木（Multi-Observer）へ拡張し、相手の視点で区別できない秘密（例: こちらの待機部隊）を相手が読んで最適化してしまう現象を抑え、同時に Phase D（3勢力以上）にも対応する。

---

## 5. 比較実験計画

完全情報 MCTS・限定情報 MCTS（Stage 0 / Stage 1）・ヒューリスティック AI（4プロファイル）を同一条件・無リーク基準で比較評価するための実験設計。

### 5.1 比較対象ポリシー群
1. `mcts-fullinfo`（基準上限: 霧無視 `full_info_ignores_fog`、現行 [`src/sim/mcts.ts`](../../src/sim/mcts.ts)）
2. `ismcts-struct`（Stage 0: 構造化制約サンプリング ＋ SO-ISMCTS、`imperfect_info_fog_on`）
3. `ismcts-belief`（Stage 1: ヒューリスティック過去再生粒子フィルタ ＋ SO-ISMCTS、`imperfect_info_fog_on`）
4. `heuristic` / `noisy-heuristic` × `{balanced, aggressive, science, economic}`（観測のみ `observation_only_fog_on`）

### 5.2 実験条件・計算予算統制
- **マップ・ルール**: `grid6x6_hex` + `DEFAULT_RULE_CONFIG`（`M10_RULE_CONFIG`, `fogEnabled: true`）、補足として `grid7x7_hex`。
- **計算予算の公平化（Equal Forward-Model Budget）**: `mcts-fullinfo` と限定情報 MCTS で、1 手あたり `iterations`（例: `40 / 80 / 160`）だけでなく **総 `applyCommand` 呼び出し回数・実時間（ms/手・ms/局）** を揃えた条件・上限比較を実施する。
- **シード分離・先後対称**: 探索調整用シード群と最終検証シード群を分離し、全ペアを**同一シード・先後席入替（A/B スワップ）**で最低 `N=100〜200` 局（95% Wilson 信頼区間幅を確認）回す。
- **文明横断テスト**: 全 5 文明、特に**偵察文明（`scout`: `first_step_once`）**と `none` の対比で「限定情報 MCTS が偵察の価値（`step1` で得た情報の活用）をどの程度活かせるか」を検証する。

### 5.3 評価指標・健全性ゲート
1. **勝率と対強さ序列**: 期待序列として `heuristic/noisy < ismcts-struct <= ismcts-belief <= mcts-fullinfo`（限定情報 MCTS が既存ヒューリスティックを統計的に上回り、全情報 MCTS との差をどれだけ詰められるか）を測定する。
2. **戦略分布とゲーム品質**: 3 勝利理由（`CapitalFall` / `ScienceVictory` / `EconomicVictory` / `VpVictory`）の比率、平均決着ターン、平均 VP 差。
3. **情報非漏洩検証（Tamper Check）**: 既存の `aiFogNonInterferenceM8FieldsTest` と同様に、**プレイヤーの観測射影に一致したまま霧外の敵位置・相手国庫・未探索地形・`rngState` を意図的に改変**した 2 状態で限定情報 MCTS の出力（および決定論的乱数種固定時の木探索）が **1 ビットも変化しないこと**を自動テストで確認する。
4. **粒子フィルタ診断（Stage 1）**: 粒子生存率、有効サンプルサイズ（ESS）、再サンプリング発生率、1 手あたり生成所要時間（ms）。
5. **Strategy Fusion 監査**: 偵察前突撃や未探索海/山への突入頻度、霧による不意打ち被弾率を比較し、PIMC 対比で SO-ISMCTS の無謀突撃減少を確認する。

---

## 6. 判断が必要な設計上の未決論点（選択肢と推奨）

実装フェーズに入る前に決定・合意すべき論点を以下に整理する（現時点では確定せず、選択肢と推奨理由を明記する）。

| 論点 | 選択肢 | トレードオフ・推奨理由 |
|---|---|---|
| **A. マップ静的構造の事前知識前提** | **A1**: 固定盤面（例: `grid6x6_hex`）の全体地形・資源分布を「対戦前から既知のマップ知識」とみなす（プレイヤーがルール/マップを覚えているのと同じ前提）。<br>**A2**: `Unexplored` マスの地形・資源・山/海自体を未知確率変数としてサンプリングする（ランダムマップ対応・初見プレイヤー模擬）。 | **推奨: 目的別併用（基本検証は A2、バランス固定マップ比較は A1 も計測）**。<br>理由: Phase D でランダムマップが予定されており、また霧の設計意図（未探索の山海・資源未知をどう探索するか）を忠実にテストするには **A2** が不可欠。一方、既知マップ上の純粋「敵ユニット・経済の読み合い」の強さを測る上では A1 との差も有益。まず Stage 0 サンプラーを引数で `mapPrior: "preset_known" | "tile_distribution"` に切り替えられる設計にしておくのが安全。 |
| **B. Stage 0 の探索木構造** | **B1**: PIMC（決定論化ごと独立 MCTS）<br>**B2**: SO-ISMCTS（単一情報集合木＋根決定論化サンプリング） | **推奨: B2（SO-ISMCTS）**。<br>理由: `src/sim/mcts.ts` の木ノードを情報集合キー＋`availabilityCount` 化する変更量は限定的で済みながら、10ターン4Xで致命的になりやすい **Strategy Fusion**（未探索の障害物や敵を都合よく仮定する融合）を構造的に抑えられるため。 |
| **C. 未知状態の生成方式（Belief 構築）** | **C1**: 現在観測のみからの構造化制約サンプリング（高速・初期コストゼロ）<br>**C2**: 既存ヒューリスティック過去再生による粒子フィルタ（時間一貫性が高い・粒子退化リスクあり）<br>**C3**: ハイブリッド（粒子フィルタ主軸＋退化時 C1 補充） | **推奨: Stage 0 で C1 を先行確立し、Stage 1 で C3（ハイブリッド）へ進める**。<br>理由: C2 単体は相手が別ポリシー（例: MCTS 相手）を打った際に全粒子棄却される恐れがあるため、まず壊れない C1 をベースライン＆フォールバック器として作るのが最も堅実。 |
| **D. 内部 PRNG (`rngState`) の扱い** | **D1**: 決定論化サンプリング時に探索側乱数で `rngState` を毎回再シードする。<br>**D2**: `rngState` も未知状態として引き継ぎ、ロールアウト中は確率抽選のままにする。 | **推奨: D1（必ず毎イテレーション再シード）**。<br>理由: 本ゲームのエンジンはクリティカルや研究ファンブルを決定論 `rngState` で解決するため、真の `state.rngState` はもとより、単一粒子内でも毎回同一 `rngState` を固定すると「この回だけ必中クリティカル」を学習してしまう。毎イテレーション再シードが公平かつ物理的に正しい。 |
| **E. 粒子再生に用いる相手方策モデル** | **E1**: 単一プロファイル（例: `balanced`）固定<br>**E2**: 4 プロファイル（`balanced`/`aggressive`/`science`/`economic`）の混合＋温度ノイズ（`noisy-heuristic`）<br>**E3**: 観測イベントからのオンライン方策ベイズ更新（相手の施設/攻撃傾向から相手型重みを更新） | **推奨: Stage 1 は E2（4 プロファイル混合＋温度ノイズ）、安定後に E3**。<br>理由: Task #1 で `economic` が追加され、軍事・科学・経済・均等の 4 典型戦略が揃ったため、単一モデルへの過学習を防ぎ幅広い人間・AI の動きを粒子でカバーできる。 |
| **F. 導入ターゲット範囲** | **F1**: オフライン探索・バランス検証基盤（`src/sim/` 専用）のみ<br>**F2**: Web ゲーム本体（`src/web/` Web Worker）の最強 COM 対戦用としても組み込む | **推奨: まず F1（`src/sim/` 専用）で性能・速度・勝率を確認し、有望なら Phase D で F2 へ昇格**。<br>理由: 現ブラウザ版（M12）は即時応答・決定論 UI 境界（`ai.ts` 非同期不要・低負荷）で完成しており、粒子フィルタ＋ISMCTS の 1 手数百 ms〜数秒計算はまずオフライン検証で費用対効果を見極めてから Web Worker 化すべき。 |
