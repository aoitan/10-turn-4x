// M5a F6: ハイブリッド霧（3段階の可視性 Unexplored / Explored / Visible と再暗転スナップショット）・プレイヤー別観測射影
// PlayerObservation・情報漏洩ゼロ（観測の非干渉性）を、F5（技術ツリー・長距離攻撃・航海・内政を含む M4b のコア規則）に重ねたモデル
// （docs/decisions/decision-log.md §10 の M5a-01〜M5a-06、docs/decisions/open-questions.md の D-10、docs/m5a-hybrid-fog-plan.md）。
//
// コアの型・盤面・規則（f5_types・f5_rules）は formal/f5_tech_ranged.qnt から import する（F5 のファイルは変更しない。M1〜M4b の
// 16 本の .qnt の SHA-256 は不変）。状態機械 f6_machine は F5 の f5_machine と同じ遷移（観測18項目）に、霧の1次変数
// explored・snapshots・observation を加えたもの。Quint の action は遷移後の変数を読めないので、各操作は遷移後の盤面・部隊の値を
// 霧の同期（fogSync）へ渡し、同じステップの中で霧を作り直す（F5 の機械を import せず、遷移を写して霧の割り当てを足した）。
//
// 霧の規則（M5a-02〜M5a-05）:
//   visibleTiles(p): 霧なし（FOG_ENABLED = false）か決着後は全マス。進行中かつ霧ありなら次の和集合:
//     ① p が領有する陸マスとその隣接1マス ② p の生存部隊のうち、この手番に未移動（hasMovedThisTurn = false）の部隊の位置とその隣接1マス
//     ③ p の生存部隊のうち、この手番に移動済みの部隊の通過マス visitedThisTurn 自身だけ（通過中は周囲1マスを開かない）。
//     手番終了（領有確定＋部隊の hasMovedThisTurn = false 戻し）の後の同期で、到着マスの周囲1マスが開く。
//   unitSightTiles(p) = visibleTiles(p) とその隣接1マス（1歩外）。この上の敵の生存部隊だけ位置・HP を観測できる
//     （未探索マスの上の1歩外の敵も、タイルの情報は伏せたまま部隊だけ見える）。歩く前の部隊の距離2は必ずこの中にある。
//   初期探索（M5a-04）: 開始時に両首都と初期 visibleTiles を explored に入れ、初期スナップショットを持つ。相手首都は Explored
//     （相手首都を起点とした1歩外の敵の視認はしない）。
//   syncFog: 毎操作の後と手番終了の後に、visibleTiles(p) を explored(p) へ加え、visibleTiles(p) のマスのスナップショットを真の値で
//     上書きする。visibleTiles(p) の外の探索済みマスは前のスナップショットを保つ（再暗転）。
//   observe(p): マスごとに Visible は真の値、Explored は snapshots(p) の値、Unexplored は HIDDEN_TILE。部隊は自軍の生存部隊と
//     unitSightTiles(p) 上の敵の生存部隊だけ。霧ありの進行中は相手の treasury・science・connectedTiles・exploredRuinsCount・
//     vpBreakdown を秘匿（HIDDEN_ECONOMY・NoVp）。決着（Finished）の瞬間に全マス Visible・両勢力の経済と VP・全部隊を公開する。
//
// 1 Quintステップ = 1つの操作（F5 と同じ）。性質:
//   P6-01 視界整合 / P6-02 スナップショット整合 / P6-04 通過非周囲公開 / P6-05 1歩外の敵視認と距離2の長距離攻撃の整合 /
//   P6-06 秘匿 / P6-07 コア規則（F5 の P5-01〜P5-11 を写したもの）/ P6-08 決着後の全公開 は不変条件（allInvariants）。
//   P6-03 探索単調性・スナップショットの非漏洩（再暗転マスは再視認まで変わらない）・観測の非干渉（p の視界と1歩外の外での変化と
//   相手の経済の変化で、進行中の observe(p) が変わらない）・決着後の霧の凍結と、F5 の遷移規則（transitionOk）は時相性質 propF6Transitions。
//   時相性質は要約・履歴を使わず、遷移後の値を写像（posMap・movedMap・obsVisMap など）で受け取り、視界を独立に計算し直して比べる。
//   負例（FOG_BUG）の5種は、どれも propF6Transitions 単独で検出できるようにしてある（M4b-A01 S02 の教訓）。
//
// ADR-M3-01 と同じく、F6 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない。全状態網羅・負例・Witness は TLC
// （scripts/formal-checks.mjs 経由で直列）で行う。
//
// モジュール:
//   f6_types            霧の型（Visibility・F6Observation など）・HIDDEN_*・視界と観測射影の純粋関数・F6_MODEL_CONFIG
//   f6_machine          状態機械（F5 の遷移＋霧の同期）・不変条件 P6-01〜P6-08・時相性質 propF6Transitions
//   f6_mbt              3ターン・全6部隊・全操作（MBT・シミュレーション・規則の run テスト。TLC 全探索はしない）
//   f6_fog_move         2ターン・A1/B1・移動と近接（通過非周囲公開・手番終了の周囲公開・1歩外の敵視認）（TLC 全探索）
//   f6_fog_redark       3ターン・A1/B1・移動と近接（再暗転・敵の占領を伏せたスナップショット・再接近での更新）（TLC 全探索）
//   f6_fog_ranged       2ターン・A1/B1・戦闘技術（長距離攻撃と1歩外の視認、視界外の首都の自動防衛の秘匿）（TLC 全探索）
//   f6_fog_economy      2ターン・部隊の操作なし・全4技術・追加研究・徴兵（不発）（経済の秘匿・科学勝利での全公開）（TLC 全探索）
//   f6_no_fog           2ターン・A1/B1・戦闘技術・霧なし（FOG_ENABLED = false の境界）（TLC 全探索）
//   f6_neg_*            負例専用（FOG_BUG を1つずつ入れた機械。step の別名 stepFog* を TLC の --step に渡す）
//   Witness は formal/witnesses/f6_witnesses.qnt（TRACK_HISTORY = true）が同じ機械を使う。

module f6_types {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"

  // 3段階の可視性（M5a-02）。
  type Visibility = Unexplored | Explored | Visible
  // スナップショット（TileSnapshot: owner・traffic・hasRoad・harvestedThisTurn・ruinsExplored・3施設）。F5 のマスと同じ項目。
  type F6TileSnapshot = F5Tile
  // 観測射影の1マス。Unexplored の tile は HIDDEN_TILE（観測では参照されない）。
  type F6ObservedTile = { visibility: Visibility, tile: F6TileSnapshot }
  // 観測射影の1部隊（勢力は ID から決まる）。見えない部隊は HIDDEN_UNIT。
  type F6ObservedUnit = { seen: bool, pos: TileId, hp: int }
  // 観測射影の1勢力の経済。秘匿なら HIDDEN_ECONOMY。
  type F6EconomyView = { shown: bool, treasury: int, science: int, connectedTiles: Set[TileId], exploredRuinsCount: int }
  // 勢力 p の観測射影 PlayerObservation（M5b の AI が参照してよい唯一の情報）。techs・techFirstUnlockedTurn・defeatedEnemyCount・
  // ターン・手番は公開情報なのでここには写さない（M5a-05）。
  type F6Observation = {
    tiles: TileId -> F6ObservedTile,
    units: UnitId -> F6ObservedUnit,
    economy: PlayerId -> F6EconomyView,
    vp: VpState,
  }
  // 負例専用の壊れた霧（NoBug が正しい霧）。
  //   PassRevealsNeighbors: 移動中の部隊も今のマスの周囲1マスを開けてしまう。LeaksSnapshot: 探索済みマスのスナップショットを
  //   視界外でも真の値で上書きしてしまう。LeaksHiddenUnit: 1歩外より遠い敵の部隊を観測に載せる。LeaksEconomy: 進行中に相手の
  //   経済を観測に載せる。StaysHiddenAfterFinish: 決着しても霧のまま（全公開しない）。
  type FogBug = NoBug | PassRevealsNeighbors | LeaksSnapshot | LeaksHiddenUnit | LeaksEconomy | StaysHiddenAfterFinish

  // 1回の同期で作る霧の値（視界・探索済み・スナップショット・観測）。
  type F6FogStep = {
    vis: PlayerId -> Set[TileId],
    ex: PlayerId -> Set[TileId],
    sn: PlayerId -> (TileId -> F6TileSnapshot),
    ob: PlayerId -> F6Observation,
  }

  // Witness 用の霧の履歴（規則の判定には使わない。観測者の勢力ごと）。
  type F6History = {
    // W6-01: 移動で新しく Visible になった通過マスの周囲で、まだ探索されていないマス（通過中は開かない）。
    passHidden: PlayerId -> Set[TileId],
    // W6-01: その勢力の手番終了で、passHidden のマスが初めて探索済みになった。
    endRevealed: Set[PlayerId],
    // W6-02: Visible から外れた（再暗転した）マス・再暗転中に真の値とスナップショットが食い違った（敵の変化を伏せた）マス・
    //        その食い違ったマスが再び Visible になった（最新へ更新された）勢力。
    darkened: PlayerId -> Set[TileId],
    stale: PlayerId -> Set[TileId],
    refreshed: Set[PlayerId],
    // W6-03: 未探索マスの上の敵部隊を見た・見ていた敵部隊が生きたまま見えなくなった・見えている敵部隊を長距離攻撃した勢力。
    seenOnUnexplored: Set[PlayerId],
    lostSight: Set[PlayerId],
    rangedSeen: Set[PlayerId],
    // W6-04: 相手の追加研究・技術の解禁の間、相手の経済が秘匿されたまま観測が変わらなかった勢力。
    researchHidden: Set[PlayerId],
    unlockHidden: Set[PlayerId],
  }

  pure val HIDDEN_TILE: F6TileSnapshot = {
    owner: None, traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false,
    economicFacility: false, scienceFacility: false, defenseFacility: false,
  }
  pure val HIDDEN_UNIT: F6ObservedUnit = { seen: false, pos: OFF_BOARD, hp: 0 }
  pure val HIDDEN_ECONOMY: F6EconomyView = { shown: false, treasury: 0, science: 0, connectedTiles: Set(), exploredRuinsCount: 0 }
  pure val NO_TILES_BY_PLAYER: PlayerId -> Set[TileId] = PLAYERS.mapBy(p => Set())
  pure val EMPTY_F6_HISTORY: F6History = {
    passHidden: NO_TILES_BY_PLAYER, endRevealed: Set(), darkened: NO_TILES_BY_PLAYER, stale: NO_TILES_BY_PLAYER, refreshed: Set(),
    seenOnUnexplored: Set(), lostSight: Set(), rangedSeen: Set(), researchHidden: Set(), unlockHidden: Set(),
  }

  // 形式モデルの検査用の設定。コアは F5_MODEL_CONFIG と同じ（霧の有無は機械の定数 FOG_ENABLED、既定 true = DEFAULT_RULE_CONFIG.fogEnabled）。
  pure val F6_MODEL_CONFIG: F5Config = F5_MODEL_CONFIG

  // マスの集合とその隣接1マス。
  pure def neighborhoodOf(g: HexGraph, ts: Set[TileId]): Set[TileId] = ts.union(g.tiles.filter(n => ts.exists(t => isAdjacent(g, t, n))))

  // 視界の本体（M5a-03）。部隊・マスの値を写像で受け取るので、時相性質の遷移後の値（next(posMap) など）にもそのまま使える。
  //   pos は生存部隊の位置（消滅した部隊は OFF_BOARD）。public（決着後）か霧なしなら全マス。
  //   passReveals = true は負例専用（移動済みの部隊も今のマスの周囲1マスを開ける）。
  pure def visibleFromMaps(
    g: HexGraph, lands: Set[TileId], owner: TileId -> Owner, pos: UnitId -> TileId, moved: UnitId -> bool,
    visited: UnitId -> Set[TileId], finished: bool, fogEnabled: bool, passReveals: bool, p: PlayerId
  ): Set[TileId] =
    if (finished or not(fogEnabled)) g.tiles
    else {
      val alive = UNIT_IDS.filter(id => playerOf(id) == p and pos.get(id) != OFF_BOARD)
      val around = lands.filter(t => owner.get(t) == Some(p)).union(alive.filter(id => passReveals or not(moved.get(id))).map(id => pos.get(id)))
      neighborhoodOf(g, around).union(alive.filter(id => moved.get(id)).map(id => visited.get(id)).flatten())
    }

  pure def unitPosMap(us: UnitId -> F5Unit): UnitId -> TileId = UNIT_IDS.mapBy(id => if (isAlive(us.get(id))) us.get(id).pos else OFF_BOARD)

  // visibleTiles(state, p)（M5a-03）。
  pure def visibleTilesOf(
    g: HexGraph, lands: Set[TileId], ts: TileId -> F5Tile, us: UnitId -> F5Unit, st: GameStatus, p: PlayerId, fogEnabled: bool
  ): Set[TileId] =
    visibleFromMaps(g, lands, ts.keys().mapBy(t => ts.get(t).owner), unitPosMap(us), UNIT_IDS.mapBy(id => us.get(id).hasMovedThisTurn),
      UNIT_IDS.mapBy(id => us.get(id).visitedThisTurn), st == Finished, fogEnabled, false, p)

  // unitSightTiles(state, p) = visibleTiles(p) とその隣接1マス（1歩外）。
  pure def unitSightOf(g: HexGraph, vis: Set[TileId]): Set[TileId] = neighborhoodOf(g, vis)

  // 勢力 q の経済の公開値。
  pure def economyOf(
    tr: PlayerId -> int, sc: PlayerId -> int, conn: PlayerId -> Set[TileId], ru: PlayerId -> int, q: PlayerId
  ): F6EconomyView =
    { shown: true, treasury: tr.get(q), science: sc.get(q), connectedTiles: conn.get(q), exploredRuinsCount: ru.get(q) }

  // 観測射影 observe(p)（M5a-05）。public は「霧なしか決着後」。leakUnits・leakEconomy は負例専用。
  pure def observationOf(
    g: HexGraph, ts: TileId -> F5Tile, us: UnitId -> F5Unit, vis: Set[TileId], ex: Set[TileId], sn: TileId -> F6TileSnapshot,
    p: PlayerId, public: bool, leakUnits: bool, leakEconomy: bool, tr: PlayerId -> int, sc: PlayerId -> int,
    conn: PlayerId -> Set[TileId], ru: PlayerId -> int, vp: VpState
  ): F6Observation = {
    val sight = unitSightOf(g, vis)
    {
      tiles: g.tiles.mapBy(t =>
        if (vis.contains(t)) { visibility: Visible, tile: ts.get(t) }
        else if (ex.contains(t)) { visibility: Explored, tile: sn.get(t) }
        else { visibility: Unexplored, tile: HIDDEN_TILE }),
      units: UNIT_IDS.mapBy(id => {
        val u = us.get(id)
        if (and { isAlive(u), or { u.owner == p, public, leakUnits, sight.contains(u.pos) } }) { seen: true, pos: u.pos, hp: u.hp }
        else HIDDEN_UNIT
      }),
      economy: PLAYERS.mapBy(q => if (q == p or public or leakEconomy) economyOf(tr, sc, conn, ru, q) else HIDDEN_ECONOMY),
      vp: if (public) vp else NoVp,
    }
  }
}

module f6_machine {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*

  const BOARD: F5Board
  const MAX_TURNS: int
  // 操作できる部隊（移動・近接・長距離・建設に効く）。
  const PLOTTABLE: Set[UnitId]
  // 徴兵できる勢力。
  const RECRUITERS: Set[PlayerId]
  // UnlockTech を行える勢力と、行える技術（縮約・Witness では絞る。伝播は UNLOCKERS に関係なく規則どおり起きる）。
  const UNLOCKERS: Set[PlayerId]
  const UNLOCKABLE: Set[TechId]
  // AdditionalResearch を行える勢力。
  const RESEARCHERS: Set[PlayerId]
  // true なら lastAction に操作と精算の詳細を残す。false なら種別と手番の勢力だけ（状態数の抑制）。
  const TRACK_SNAPSHOT: bool
  // true なら Witness 用の霧の履歴（history、F6History）を残す。false なら固定値（TLC 全探索用）。
  const TRACK_HISTORY: bool
  const TRAFFIC_CAP: int
  // true なら近接の先制でクリティカルの有無を非決定に選ぶ（M4a-02）。
  const ALLOW_CRIT: bool
  // true なら追加研究の通常（success）とファンブル（半減 fumble）を非決定に選ぶ（M4b-04。確率は TS の決定論 PRNG が担う）。
  const ALLOW_FUMBLE: bool
  const CFG: F5Config
  // 霧の有効・無効（RuleConfig.fogEnabled、M5a-06）。false なら全マス Visible・秘匿なし（W6-06 の比較インスタンス）。
  const FOG_ENABLED: bool
  // 負例専用の壊れた霧（NoBug 以外は検査が空虚でないことを TLC で確かめる負例モジュールだけが使う）。
  const FOG_BUG: FogBug

  // 直近の1ステップの要約（検査用）。攻撃の preAttacker・preDefenderHp・preTargetDefense は攻撃前の値の写し（P5-08 の独立な計算用）。
  type F5Summary = {
    kind: ActionKind,
    player: PlayerId,
    unit: UnitId,
    fromTile: TileId,
    toTile: TileId,
    facility: FacilityKind,
    recruit: RecruitOutcome,
    tech: TechId,
    crit: bool,
    fumble: bool,
    dealt: int,
    taken: int,
    killed: bool,
    preAttacker: F5Unit,
    preDefenderHp: int,
    preTargetDefense: bool,
    captured: Set[TileId],
    firstArrival: Set[TileId],
    stableConnected: Set[TileId],
    stableEnclave: Set[TileId],
    healed: Set[UnitId],
    ruinsExplored: Set[TileId],
    defenseDestroyed: Set[TileId],
    spread: Set[TechId],
    capitalDefenseGranted: bool,
  }

  // 観測18項目のすべて（P5-11 の凍結と、時相性質 propF6Transitions の前後比較に使う）。
  type F5Snapshot = {
    turn: int,
    activePlayer: PlayerId,
    phase: Phase,
    remainingSlots: int,
    maxSlotsThisTurn: int,
    status: GameStatus,
    winner: Winner,
    victoryReason: VictoryReason,
    units: UnitId -> F5Unit,
    tiles: TileId -> F5Tile,
    treasury: PlayerId -> int,
    science: PlayerId -> int,
    exploredRuinsCount: PlayerId -> int,
    connectedTiles: PlayerId -> Set[TileId],
    defeatedEnemyCount: PlayerId -> int,
    vpBreakdown: VpState,
    techs: PlayerId -> Set[TechId],
    techFirstUnlockedTurn: TechId -> int,
  }

  // 規則を前後状態の比較で検査するときに使う定数の束（時相性質の pure def へ引数で渡す）。
  type F5Static = {
    cfg: F5Config,
    g: HexGraph,
    adj: TileId -> Set[TileId],
    caps: PlayerId -> TileId,
    lands: Set[TileId],
    maxTurns: int,
    plottable: Set[UnitId],
    recruiters: Set[PlayerId],
    unlockers: Set[PlayerId],
    unlockable: Set[TechId],
    researchers: Set[PlayerId],
    allowCrit: bool,
    allowFumble: bool,
    trafficCap: int,
  }

  // ===== 観測項目（M4b の TS EngineState と1対1） =====
  var turn: int
  var activePlayer: PlayerId
  var phase: Phase
  var remainingSlots: int
  var maxSlotsThisTurn: int
  var status: GameStatus
  var winner: Winner
  var victoryReason: VictoryReason
  var units: UnitId -> F5Unit
  var tiles: TileId -> F5Tile
  var treasury: PlayerId -> int
  var science: PlayerId -> int
  var exploredRuinsCount: PlayerId -> int
  var connectedTiles: PlayerId -> Set[TileId]
  var defeatedEnemyCount: PlayerId -> int
  var vpBreakdown: VpState
  var techs: PlayerId -> Set[TechId]
  var techFirstUnlockedTurn: TechId -> int

  // ===== 検査用の補助変数（規則の判定には使わない） =====
  var lastAction: F5Summary
  var frozen: Set[F5Snapshot]
  var history: F6History

  // ===== 霧（M5a-02〜M5a-05。観測項目に加える1次変数） =====
  // 勢力ごとの探索済みマス（Visible ∪ 再暗転 Explored）。減らない（P6-03）。
  var explored: PlayerId -> Set[TileId]
  // 勢力ごとの探索済みマスのスナップショット（キーは explored とちょうど一致。Unexplored のマスは持たない）。
  var snapshots: PlayerId -> (TileId -> F6TileSnapshot)
  // 勢力ごとの観測射影 PlayerObservation（AI・UI が参照してよい唯一の情報）。
  var observation: PlayerId -> F6Observation

  val G: HexGraph = BOARD.graph
  val ADJ: TileId -> Set[TileId] = adjacencyOf(BOARD.graph)
  val LANDS: Set[TileId] = BOARD.graph.tiles.filter(t => isPassable(BOARD.graph, t))
  val SEAS: Set[TileId] = BOARD.graph.tiles.filter(t => isSeaTile(BOARD.graph, t))
  val MOUNTAINS: Set[TileId] = BOARD.graph.tiles.filter(t => isMountainTile(BOARD.graph, t))
  val K: F5Static = {
    cfg: CFG, g: BOARD.graph, adj: adjacencyOf(BOARD.graph), caps: BOARD.capitals,
    lands: BOARD.graph.tiles.filter(t => isPassable(BOARD.graph, t)), maxTurns: MAX_TURNS, plottable: PLOTTABLE,
    recruiters: RECRUITERS, unlockers: UNLOCKERS, unlockable: UNLOCKABLE, researchers: RESEARCHERS, allowCrit: ALLOW_CRIT,
    allowFumble: ALLOW_FUMBLE, trafficCap: TRAFFIC_CAP,
  }

  pure val ZERO_BY_PLAYER: PlayerId -> int = PLAYERS.mapBy(p => 0)
  pure val EMPTY_TECHS: PlayerId -> Set[TechId] = PLAYERS.mapBy(p => Set())
  pure val NO_FIRST_UNLOCK: TechId -> int = TECH_IDS.mapBy(t => NO_TURN)
  pure val BLANK_UNIT: F5Unit = {
    owner: "A", pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set(),
    stationedAtTurnStart: OFF_BOARD, newlyRecruited: false, deployed: false,
  }

  def connOf(ts: TileId -> F5Tile, us: UnitId -> F5Unit): PlayerId -> Set[TileId] = connectedOf(G, ADJ, BOARD.capitals, ts, us)

  pure def blankSummary(kind: ActionKind, player: PlayerId): F5Summary = {
    kind: kind, player: player, unit: NO_UNIT, fromTile: OFF_BOARD, toTile: OFF_BOARD, facility: NoFacility, recruit: NoRecruit,
    tech: NO_TECH, crit: false, fumble: false, dealt: 0, taken: 0, killed: false, preAttacker: BLANK_UNIT, preDefenderHp: 0,
    preTargetDefense: false, captured: Set(), firstArrival: Set(), stableConnected: Set(), stableEnclave: Set(), healed: Set(),
    ruinsExplored: Set(), defenseDestroyed: Set(), spread: Set(), capitalDefenseGranted: false,
  }

  def rec(s: F5Summary): F5Summary = if (TRACK_SNAPSHOT) s else blankSummary(s.kind, s.player)
  def critChoices: Set[bool] = if (ALLOW_CRIT) Set(false, true) else Set(false)
  def fumbleChoices: Set[bool] = if (ALLOW_FUMBLE) Set(false, true) else Set(false)

  def snapshotOf(
    t: int, a: PlayerId, ph: Phase, slots: int, maxSlots: int, st: GameStatus, w: Winner, r: VictoryReason, us: UnitId -> F5Unit,
    ts: TileId -> F5Tile, tr: PlayerId -> int, sc: PlayerId -> int, ru: PlayerId -> int, conn: PlayerId -> Set[TileId],
    df: PlayerId -> int, vp: VpState, tc: PlayerId -> Set[TechId], first: TechId -> int
  ): F5Snapshot = {
    turn: t, activePlayer: a, phase: ph, remainingSlots: slots, maxSlotsThisTurn: maxSlots, status: st, winner: w, victoryReason: r,
    units: us, tiles: ts, treasury: tr, science: sc, exploredRuinsCount: ru, connectedTiles: conn, defeatedEnemyCount: df,
    vpBreakdown: vp, techs: tc, techFirstUnlockedTurn: first,
  }

  val currentSnapshot: F5Snapshot = snapshotOf(
    turn, activePlayer, phase, remainingSlots, maxSlotsThisTurn, status, winner, victoryReason, units, tiles, treasury, science,
    exploredRuinsCount, connectedTiles, defeatedEnemyCount, vpBreakdown, techs, techFirstUnlockedTurn,
  )

  // ===== 霧の同期（M5a-03 の syncFog・M5a-04 の初期探索） =====

  def fogBugIs(b: FogBug): bool = FOG_BUG == b
  // 決着後の全公開（StaysHiddenAfterFinish は負例専用で、決着しても公開しない）。
  def finishedPublic(st: GameStatus): bool = st == Finished and not(fogBugIs(StaysHiddenAfterFinish))
  // 両首都（M5a-04）。
  val CAPITALS: Set[TileId] = PLAYERS.map(p => BOARD.capitals.get(p))

  // 遷移後の盤面 ts・部隊 us・状態 st と、同期前の探索済み baseEx・スナップショット baseSn から、霧の値を作る。
  // inStep = false（初期状態）では観測の漏れ（LeaksHiddenUnit・LeaksEconomy）を入れない。負例は「壊れたステップ」なので
  // 初期状態は正しく、TLC の反例は深さ2以上になる（初期状態での違反は TLC が状態数の行を出さず、スイートが統計を読めない）。
  def fogStepOf(
    us: UnitId -> F5Unit, ts: TileId -> F5Tile, st: GameStatus, tr: PlayerId -> int, sc: PlayerId -> int, ru: PlayerId -> int,
    conn: PlayerId -> Set[TileId], vp: VpState, baseEx: PlayerId -> Set[TileId], baseSn: PlayerId -> (TileId -> F6TileSnapshot),
    inStep: bool
  ): F6FogStep = {
    val vis = PLAYERS.mapBy(p => visibleFromMaps(G, LANDS, ts.keys().mapBy(t => ts.get(t).owner), unitPosMap(us),
      UNIT_IDS.mapBy(id => us.get(id).hasMovedThisTurn), UNIT_IDS.mapBy(id => us.get(id).visitedThisTurn), finishedPublic(st),
      FOG_ENABLED, fogBugIs(PassRevealsNeighbors), p))
    val ex = PLAYERS.mapBy(p => baseEx.get(p).union(vis.get(p)))
    val sn = PLAYERS.mapBy(p => ex.get(p).mapBy(t =>
      if (fogBugIs(LeaksSnapshot) or vis.get(p).contains(t)) ts.get(t) else baseSn.get(p).get(t)))
    val public = not(FOG_ENABLED) or finishedPublic(st)
    {
      vis: vis,
      ex: ex,
      sn: sn,
      ob: PLAYERS.mapBy(p => observationOf(G, ts, us, vis.get(p), ex.get(p), sn.get(p), p, public, inStep and fogBugIs(LeaksHiddenUnit),
        inStep and fogBugIs(LeaksEconomy), tr, sc, conn, ru, vp)),
    }
  }

  // 初期状態の霧: 両首都を探索済みの起点（初期スナップショット）にして同期する。
  action fogInit(us: UnitId -> F5Unit, ts: TileId -> F5Tile, tr0: int, sc0: int, conn: PlayerId -> Set[TileId]): bool = {
    val f = fogStepOf(us, ts, Playing, PLAYERS.mapBy(p => tr0), PLAYERS.mapBy(p => sc0), ZERO_BY_PLAYER, conn, NoVp,
      PLAYERS.mapBy(p => CAPITALS), PLAYERS.mapBy(p => CAPITALS.mapBy(t => ts.get(t))), false)
    all {
      explored' = f.ex,
      snapshots' = f.sn,
      observation' = f.ob,
      history' = EMPTY_F6_HISTORY,
    }
  }

  // 現在の観測で Visible のマス（Witness の履歴用）。
  def obsVisibleNow(p: PlayerId): Set[TileId] = G.tiles.filter(t => observation.get(p).tiles.get(t).visibility == Visible)
  // 勢力 r の観測が、相手の経済を秘匿したまま変わらなかった（Witness の履歴用）。
  def hiddenAcross(f: F6FogStep, r: PlayerId): bool =
    and { FOG_ENABLED, f.ob.get(r).economy.get(opponent(r)) == HIDDEN_ECONOMY, f.ob.get(r) == observation.get(r) }

  // Witness 用の霧の履歴の更新（s は操作の要約、us・ts は遷移後、f は同期した霧）。
  def fogHistoryOf(s: F5Summary, us: UnitId -> F5Unit, ts: TileId -> F5Tile, f: F6FogStep): F6History = {
    val h = history
    val p = s.player
    val q = opponent(p)
    val newPass =
      if (and { s.kind == StepMoveAction, not(obsVisibleNow(p).contains(s.toTile)), f.vis.get(p).contains(s.toTile) })
        neighbors(G, s.toTile).exclude(f.ex.get(p))
      else Set()
    val darkened = PLAYERS.mapBy(r => h.darkened.get(r).union(obsVisibleNow(r).exclude(f.vis.get(r))))
    val stale = PLAYERS.mapBy(r => h.stale.get(r).union(darkened.get(r).filter(t =>
      and { not(f.vis.get(r).contains(t)), f.sn.get(r).get(t) != ts.get(t) })))
    {
      passHidden: h.passHidden.set(p, h.passHidden.get(p).union(newPass)),
      endRevealed:
        if (and { s.kind == EndPlayerTurnAction, h.passHidden.get(p).intersect(f.ex.get(p).exclude(explored.get(p))) != Set() })
          h.endRevealed.union(Set(p))
        else h.endRevealed,
      darkened: darkened,
      stale: stale,
      refreshed: h.refreshed.union(PLAYERS.filter(r =>
        h.stale.get(r).exists(t => and { not(obsVisibleNow(r).contains(t)), f.vis.get(r).contains(t) }))),
      seenOnUnexplored: h.seenOnUnexplored.union(PLAYERS.filter(r => UNIT_IDS.exists(id => and {
        playerOf(id) != r, f.ob.get(r).units.get(id).seen, f.ob.get(r).tiles.get(us.get(id).pos).visibility == Unexplored,
      }))),
      lostSight: h.lostSight.union(PLAYERS.filter(r => UNIT_IDS.exists(id => and {
        playerOf(id) != r, observation.get(r).units.get(id).seen, isAlive(us.get(id)), not(f.ob.get(r).units.get(id).seen),
      }))),
      rangedSeen:
        if (and { s.kind == RangedAttackAction, UNIT_IDS.exists(id => and { isEnemyAt(units, p, id, s.toTile), observation.get(p).units.get(id).seen }) })
          h.rangedSeen.union(Set(p))
        else h.rangedSeen,
      researchHidden: if (and { s.kind == AdditionalResearchAction, hiddenAcross(f, q) }) h.researchHidden.union(Set(q)) else h.researchHidden,
      unlockHidden: if (and { s.kind == UnlockTechAction, hiddenAcross(f, q) }) h.unlockHidden.union(Set(q)) else h.unlockHidden,
    }
  }

  // 毎操作・手番終了・決着の後の同期（syncFog）。visibleTiles(p) を explored(p) へ加え、そのマスのスナップショットを真の値で
  // 上書きし、視界外の探索済みマスは前のスナップショットを保つ（再暗転）。観測射影も作り直す。
  action fogSync(
    us: UnitId -> F5Unit, ts: TileId -> F5Tile, st: GameStatus, tr: PlayerId -> int, sc: PlayerId -> int, ru: PlayerId -> int,
    conn: PlayerId -> Set[TileId], vp: VpState, s: F5Summary
  ): bool = {
    val f = fogStepOf(us, ts, st, tr, sc, ru, conn, vp, explored, snapshots, true)
    all {
      explored' = f.ex,
      snapshots' = f.sn,
      observation' = f.ob,
      history' = if (TRACK_HISTORY) fogHistoryOf(s, us, ts, f) else EMPTY_F6_HISTORY,
    }
  }

  action init = {
    val us = initialF5Units(BOARD)
    val ts = initialF5Tiles(BOARD)
    val slots = slotsFor(CFG, CFG.initialTreasury)
    nondet conn = Set(connOf(ts, us)).oneOf()
    all {
      turn' = 1,
      activePlayer' = "A",
      phase' = PlayerTurn,
      remainingSlots' = slots,
      maxSlotsThisTurn' = slots,
      status' = Playing,
      winner' = NoWinner,
      victoryReason' = NoReason,
      units' = us,
      tiles' = ts,
      treasury' = PLAYERS.mapBy(p => CFG.initialTreasury),
      science' = PLAYERS.mapBy(p => CFG.initialScience),
      exploredRuinsCount' = ZERO_BY_PLAYER,
      connectedTiles' = conn,
      defeatedEnemyCount' = ZERO_BY_PLAYER,
      vpBreakdown' = NoVp,
      techs' = EMPTY_TECHS,
      techFirstUnlockedTurn' = NO_FIRST_UNLOCK,
      lastAction' = rec(blankSummary(NoAction, "A")),
      frozen' = Set(),
      // 両首都の初期公開（M5a-04）: 両首都を探索済みの起点にし、初期視界と合わせて同期する（相手首都は Explored のまま）。
      fogInit(us, ts, CFG.initialTreasury, CFG.initialScience, conn),
    }
  }

  // 手番中の操作の共通部分。領有・手番・ターン・決着・遺跡の探索数は変えない。
  action commitInTurn(
    us: UnitId -> F5Unit, ts: TileId -> F5Tile, conn: PlayerId -> Set[TileId], slots: int, tr: PlayerId -> int,
    sc: PlayerId -> int, df: PlayerId -> int, tc: PlayerId -> Set[TechId], first: TechId -> int, s: F5Summary
  ): bool = all {
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = phase,
    remainingSlots' = slots,
    maxSlotsThisTurn' = maxSlotsThisTurn,
    status' = status,
    winner' = winner,
    victoryReason' = victoryReason,
    units' = us,
    tiles' = ts,
    treasury' = tr,
    science' = sc,
    exploredRuinsCount' = exploredRuinsCount,
    connectedTiles' = conn,
    defeatedEnemyCount' = df,
    vpBreakdown' = vpBreakdown,
    techs' = tc,
    techFirstUnlockedTurn' = first,
    lastAction' = rec(s),
    frozen' = frozen,
    // 毎操作の後の霧の同期（M5a-03 の syncFog）。
    fogSync(us, ts, status, tr, sc, exploredRuinsCount, conn, vpBreakdown, s),
  }

  def canAct(id: UnitId): bool = and { status == Playing, phase == PlayerTurn, PLOTTABLE.contains(id) }

  // 1歩の移動。海マスへは航海技術（または seaPassable）がある勢力だけが進入できる（M4b-02、P5-10）。
  // anySea = true は負例専用（航海技術なしでも海へ進入させてしまう）。
  action stepMoveFlags(id: UnitId, dst: TileId, anySea: bool): bool = all {
    canAct(id),
    canStepMove(CFG, G, if (anySea) TECH_IDS else techs.get(activePlayer), units, activePlayer, remainingSlots, id, dst),
    {
      nondet us = Set(units.set(id, movedUnit(units.get(id), dst))).oneOf()
      nondet ts = Set(enteredF5(tiles, dst, TRAFFIC_CAP)).oneOf()
      nondet conn = Set(connOf(ts, us)).oneOf()
      commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id), treasury, science, defeatedEnemyCount, techs,
        techFirstUnlockedTurn, { ...blankSummary(StepMoveAction, activePlayer), unit: id, fromTile: units.get(id).pos, toTile: dst })
    },
  }

  action stepMoveWith(id: UnitId, dst: TileId): bool = stepMoveFlags(id, dst, false)

  action StepMove = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = G.tiles.oneOf()
    stepMoveWith(id, dst)
  }

  // 近接攻撃（F4 と同じ。目標が海なら航海技術が要る）。surviveLethalCounter = true は負例専用（致死反撃でも攻撃側を HP1 で残す）。
  action meleeFlags(id: UnitId, target: TileId, crit: bool, surviveLethalCounter: bool): bool = all {
    canAct(id),
    canMeleeAttack(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, target),
    critChoices.contains(crit),
    {
      nondet a = Set(units.get(id)).oneOf()
      nondet defHp = Set(UNIT_IDS.fold(0, (acc, d) => if (isEnemyAt(units, a.owner, d, target)) units.get(d).hp else acc)).oneOf()
      nondet dealt = Set(firstStrikeDamage(CFG, G, a, target, tiles.get(target).defenseFacility, crit)).oneOf()
      val killed = defHp <= dealt
      val attackerDies = not(killed) and a.hp <= ATK and not(surviveLethalCounter)
      nondet us = Set(UNIT_IDS.mapBy(d =>
        if (d == id) {
          if (killed) {
            ...a, pos: target, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: a.visitedThisTurn.union(Set(target)),
          }
          else if (attackerDies) removed(a)
          else { ...a, hp: if (a.hp - ATK < 1) 1 else a.hp - ATK, mp: 0, actedThisTurn: true }
        }
        else if (isEnemyAt(units, a.owner, d, target)) {
          if (killed) removed(units.get(d)) else { ...units.get(d), hp: defHp - dealt }
        }
        else units.get(d))).oneOf()
      nondet ts = Set(if (killed) enteredF5(tiles, target, TRAFFIC_CAP) else tiles).oneOf()
      nondet conn = Set(connOf(ts, us)).oneOf()
      val df =
        if (killed) defeatedEnemyCount.set(a.owner, defeatedEnemyCount.get(a.owner) + 1)
        else if (attackerDies) defeatedEnemyCount.set(opponent(a.owner), defeatedEnemyCount.get(opponent(a.owner)) + 1)
        else defeatedEnemyCount
      commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id), treasury, science, df, techs, techFirstUnlockedTurn, {
        ...blankSummary(MeleeAttackAction, activePlayer), unit: id, fromTile: a.pos, toTile: target, crit: crit, dealt: dealt,
        taken: if (killed) 0 else ATK, killed: killed, preAttacker: a, preDefenderHp: defHp,
        preTargetDefense: tiles.get(target).defenseFacility,
      })
    },
  }

  action meleeAttackWith(id: UnitId, target: TileId, crit: bool): bool = meleeFlags(id, target, crit, false)

  action MeleeAttack = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    nondet crit = critChoices.oneOf()
    meleeAttackWith(id, target, crit)
  }

  // 長距離攻撃（M4b-05 / M4a-08）: 戦闘技術（rangedRequiresCombatTech）・歩く前・行動枠1・グラフ距離ちょうど2・敵の生存部隊がいるマス。
  // 先制 = max(1, 2 ＋ 丘 − 森 − 防衛施設)、クリティカルなし。撃破しても進入せず、通行回数も増えない。目標が生き残り、目標マスに
  // 防衛施設があるときだけ長距離反撃 max(1, 2 − 攻撃側の森 − 攻撃側の防衛施設)。反撃で HP が尽きた攻撃側は消滅する。
  // 負例専用のフラグ: noTech（技術なしで撃てる）、afterMove（移動・行動後でも撃てる）、anyRange（距離に関係なく撃てる）、
  // counterAlways（防衛施設がなくても反撃する）、surviveLethal（致死の長距離反撃でも攻撃側を HP1 で残す）。
  action rangedFlags(
    id: UnitId, target: TileId, noTech: bool, afterMove: bool, anyRange: bool, counterAlways: bool, surviveLethal: bool
  ): bool = {
    val u = units.get(id)
    val p = activePlayer
    all {
      canAct(id),
      u.owner == p,
      isAlive(u),
      if (afterMove) canCommand(units, p, remainingSlots, id) else and { isReady(u), remainingSlots >= 1 },
      noTech or not(CFG.rangedRequiresCombatTech) or techs.get(p).contains("Combat"),
      if (anyRange) target != u.pos else atRange2(ADJ, u.pos, target),
      hasEnemyAt(units, p, target),
      {
        nondet defHp = Set(UNIT_IDS.fold(0, (acc, d) => if (isEnemyAt(units, p, d, target)) units.get(d).hp else acc)).oneOf()
        val tDef = tiles.get(target).defenseFacility
        nondet dealt = Set(rangedDamage(CFG, G, u, target, tDef)).oneOf()
        val killed = defHp <= dealt
        val counterOn = not(killed) and (tDef or counterAlways)
        val counter = if (counterOn) rangedCounterDamage(CFG, G, tiles.get(u.pos).defenseFacility, u.pos) else 0
        val attackerDies = counterOn and u.hp <= counter and not(surviveLethal)
        nondet us = Set(UNIT_IDS.mapBy(d =>
          if (d == id) {
            if (attackerDies) removed(u)
            else { ...u, hp: if (u.hp - counter < 1) 1 else u.hp - counter, mp: 0, actedThisTurn: true }
          }
          else if (isEnemyAt(units, p, d, target)) {
            if (killed) removed(units.get(d)) else { ...units.get(d), hp: defHp - dealt }
          }
          else units.get(d))).oneOf()
        nondet conn = Set(connOf(tiles, us)).oneOf()
        val df =
          if (killed) defeatedEnemyCount.set(p, defeatedEnemyCount.get(p) + 1)
          else if (attackerDies) defeatedEnemyCount.set(opponent(p), defeatedEnemyCount.get(opponent(p)) + 1)
          else defeatedEnemyCount
        commitInTurn(us, tiles, conn, slotsAfter(units, remainingSlots, id), treasury, science, df, techs, techFirstUnlockedTurn, {
          ...blankSummary(RangedAttackAction, p), unit: id, fromTile: u.pos, toTile: target, dealt: dealt, taken: counter,
          killed: killed, preAttacker: u, preDefenderHp: defHp, preTargetDefense: tDef,
        })
      },
    }
  }

  action rangedAttackWith(id: UnitId, target: TileId): bool = rangedFlags(id, target, false, false, false, false, false)

  action RangedAttack = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    rangedAttackWith(id, target)
  }

  // 施設の建設（D-08 / M4a-04）。防衛施設は戦闘技術が要る（defenseRequiresCombatTech、M4b-02）。
  // afterMove = true は負例専用（移動した部隊にも建設させる）。defenseNoTech = true は負例専用（戦闘技術なしで防衛施設を建てる）。
  action buildFlags(id: UnitId, kind: FacilityKind, afterMove: bool, defenseNoTech: bool): bool = {
    val u = units.get(id)
    val t = u.pos
    val p = activePlayer
    all {
      canAct(id),
      kind != NoFacility,
      u.owner == p,
      isAlive(u),
      if (afterMove) and { u.mp >= 1, u.actedThisTurn or remainingSlots >= 1 } else and { isReady(u), remainingSlots >= 1 },
      kind != DefenseFacility or defenseNoTech or not(CFG.defenseRequiresCombatTech) or techs.get(p).contains("Combat"),
      LANDS.contains(t),
      tiles.get(t).owner == Some(p),
      not(hasFacility(tiles.get(t), kind)),
      treasury.get(p) >= facilityCost(CFG, kind),
      {
        nondet us = Set(units.set(id, { ...u, mp: 0, actedThisTurn: true })).oneOf()
        nondet ts = Set(tiles.set(t, withFacility(tiles.get(t), kind))).oneOf()
        nondet conn = Set(connOf(ts, us)).oneOf()
        commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id),
          treasury.set(p, treasury.get(p) - facilityCost(CFG, kind)), science, defeatedEnemyCount, techs, techFirstUnlockedTurn,
          { ...blankSummary(BuildFacilityAction, p), unit: id, fromTile: t, toTile: t, facility: kind })
      },
    }
  }

  action buildWith(id: UnitId, kind: FacilityKind): bool = buildFlags(id, kind, false, false)

  action BuildFacility = {
    nondet id = PLOTTABLE.oneOf()
    nondet kind = FACILITY_KINDS.oneOf()
    buildWith(id, kind)
  }

  // 徴兵（F4 と同じ）。
  action misfireWith(p: PlayerId): bool = commitInTurn(units, tiles, connectedTiles, remainingSlots - 1,
    treasury.set(p, treasury.get(p) + CFG.misfireT), science.set(p, science.get(p) + CFG.misfireS), defeatedEnemyCount, techs,
    techFirstUnlockedTurn, { ...blankSummary(RecruitAction, p), recruit: RecruitMisfired })

  action placeRecruitWith(p: PlayerId, cands: Set[TileId], reserve: Set[UnitId]): bool = all {
    reserve != Set(),
    {
      nondet rid = reserve.oneOf()
      val t = recruitTileOf(BOARD.capitals, p, cands)
      val fresh = {
        owner: p, pos: t, hp: INITIAL_HP, mp: 0, actedThisTurn: true, hasMovedThisTurn: false, visitedThisTurn: Set(t),
        stationedAtTurnStart: t, newlyRecruited: true, deployed: true,
      }
      nondet us = Set(units.set(rid, fresh)).oneOf()
      nondet conn = Set(connOf(tiles, us)).oneOf()
      commitInTurn(us, tiles, conn, remainingSlots - 1, treasury.set(p, treasury.get(p) - CFG.recruitCost), science,
        defeatedEnemyCount, techs, techFirstUnlockedTurn, { ...blankSummary(RecruitAction, p), unit: rid, toTile: t, recruit: RecruitPlaced })
    },
  }

  action recruitAct = {
    val p = activePlayer
    all {
      status == Playing,
      phase == PlayerTurn,
      RECRUITERS.contains(p),
      remainingSlots >= 1,
      treasury.get(p) >= CFG.recruitCost,
      {
        nondet cands = Set(recruitCandidates(G, BOARD.capitals, tiles, units, connectedTiles, p)).oneOf()
        nondet reserve = Set(reserveOf(units, p)).oneOf()
        if (cands == Set()) misfireWith(p) else placeRecruitWith(p, cands, reserve)
      },
    }
  }
  action Recruit = recruitAct

  // 中世技術の解禁による即時の科学勝利（M4b-02・M4b-06）。全部隊を手番外にし、拡張 VP を記録して凍結する。
  action finishScience(p: PlayerId, ts: TileId -> F5Tile, sc: PlayerId -> int, tc: PlayerId -> Set[TechId], first: TechId -> int, s: F5Summary): bool = {
    val finalUnits = UNIT_IDS.mapBy(id => restUnit(units.get(id)))
    val vp = VpOf(PLAYERS.mapBy(r => vpRecordOf(CFG, LANDS, ts, connectedTiles, treasury, sc, exploredRuinsCount, defeatedEnemyCount, tc, r)))
    val w = winnerOf(p)
    all {
      turn' = turn,
      activePlayer' = activePlayer,
      phase' = GameOver,
      remainingSlots' = 0,
      maxSlotsThisTurn' = 0,
      status' = Finished,
      winner' = w,
      victoryReason' = ScienceVictory,
      units' = finalUnits,
      tiles' = ts,
      treasury' = treasury,
      science' = sc,
      exploredRuinsCount' = exploredRuinsCount,
      connectedTiles' = connectedTiles,
      defeatedEnemyCount' = defeatedEnemyCount,
      vpBreakdown' = vp,
      techs' = tc,
      techFirstUnlockedTurn' = first,
      lastAction' = rec(s),
      frozen' = Set(snapshotOf(turn, activePlayer, GameOver, 0, 0, Finished, w, ScienceVictory, finalUnits, ts, treasury, sc,
        exploredRuinsCount, connectedTiles, defeatedEnemyCount, vp, tc, first)),
      // 決着の瞬間に全マス Visible・全経済・VP・全部隊を公開する（M5a-05）。
      fogSync(finalUnits, ts, Finished, treasury, sc, exploredRuinsCount, connectedTiles, vp, s),
    }
  }

  // 技術の解禁（M4b-01・M4b-02）: 行動枠0・科学の即時消費・自軍で未解禁。中世は先行3系統のうち medievalRequiredTechs 以上が前提。
  // 世界初解禁ターンが未設定なら今のターンを記録する。戦闘技術は首都が自領かつ防衛施設なしなら防衛施設を費用0・行動枠0で自動付与。
  // 中世は即時に ScienceVictory で決着する。ignorePrereq・noVictory は負例専用（前提なしの中世解禁・中世で決着しない）。
  action unlockFlags(tech: TechId, ignorePrereq: bool, noVictory: bool): bool = {
    val p = activePlayer
    val owned = techs.get(p)
    val cost = techCost(CFG, tech)
    val tc = techs.set(p, owned.union(Set(tech)))
    val first = if (techFirstUnlockedTurn.get(tech) == NO_TURN) techFirstUnlockedTurn.set(tech, turn) else techFirstUnlockedTurn
    val sc = science.set(p, science.get(p) - cost)
    val cap = BOARD.capitals.get(p)
    val grant = and { tech == "Combat", tiles.get(cap).owner == Some(p), not(tiles.get(cap).defenseFacility) }
    val ts = if (grant) tiles.set(cap, { ...tiles.get(cap), defenseFacility: true }) else tiles
    val s = { ...blankSummary(UnlockTechAction, p), tech: tech, capitalDefenseGranted: grant }
    all {
      status == Playing,
      phase == PlayerTurn,
      CFG.techEnabled,
      UNLOCKERS.contains(p),
      UNLOCKABLE.contains(tech),
      TECH_IDS.contains(tech),
      not(owned.contains(tech)),
      science.get(p) >= cost,
      ignorePrereq or tech != "Medieval" or prereqCount(owned) >= CFG.medievalRequiredTechs,
      if (tech == "Medieval" and not(noVictory)) finishScience(p, ts, sc, tc, first, s)
      else commitInTurn(units, ts, connectedTiles, remainingSlots, treasury, sc, defeatedEnemyCount, tc, first, s),
    }
  }

  action unlockWith(tech: TechId): bool = unlockFlags(tech, false, false)

  action UnlockTech = {
    nondet tech = UNLOCKABLE.oneOf()
    unlockWith(tech)
  }

  // 追加研究（M4b-04）: 行動枠1＋資金 additionalResearchCost。通常は科学 +success、ファンブルは +fumble（半減）。上限 maxSlotsThisTurn は変えない。
  action researchWith(fumble: bool): bool = {
    val p = activePlayer
    val gain = if (fumble) CFG.additionalResearchFumbleScience else CFG.additionalResearchSuccessScience
    all {
      status == Playing,
      phase == PlayerTurn,
      CFG.techEnabled,
      RESEARCHERS.contains(p),
      fumbleChoices.contains(fumble),
      remainingSlots >= 1,
      treasury.get(p) >= CFG.additionalResearchCost,
      commitInTurn(units, tiles, connectedTiles, remainingSlots - 1, treasury.set(p, treasury.get(p) - CFG.additionalResearchCost),
        science.set(p, science.get(p) + gain), defeatedEnemyCount, techs, techFirstUnlockedTurn,
        { ...blankSummary(AdditionalResearchAction, p), fumble: fumble, dealt: gain }),
    }
  }

  action AdditionalResearch = {
    nondet fumble = fumbleChoices.oneOf()
    researchWith(fumble)
  }

  // 手番終了（①〜⑧、ファイル冒頭）。spreadEarly・stallAtLimit は負例専用。
  //   spreadEarly: 世界初解禁から1ターン後に伝播させる（M4b-03 違反）。stallAtLimit: 10T の B 手番末で終了も手番交代もしない（D-12 違反）。
  action endWith(spreadEarly: bool, stallAtLimit: bool): bool = {
    val p = activePlayer
    val q = opponent(p)
    // ① 領有確定＋先着ボーナス＋遺跡の初回探索＋防衛施設の占領破壊（陸マスだけ）
    nondet stationed = Set(LANDS.filter(t => UNIT_IDS.exists(id => units.get(id).owner == p and isAt(units.get(id), t)))).oneOf()
    nondet capturedTiles = Set(stationed.filter(t => tiles.get(t).owner != Some(p))).oneOf()
    nondet firstTiles = Set(capturedTiles.filter(t => not(tiles.get(t).harvestedThisTurn))).oneOf()
    nondet ruinsTiles = Set(capturedTiles.filter(t => G.feature.get(t) == Ruins and not(tiles.get(t).ruinsExplored))).oneOf()
    nondet destroyed = Set(capturedTiles.filter(t => tiles.get(t).defenseFacility and tiles.get(t).owner == Some(q))).oneOf()
    nondet ts1 = Set(tiles.keys().mapBy(t =>
      if (capturedTiles.contains(t)) {
        ...tiles.get(t), owner: Some(p), harvestedThisTurn: tiles.get(t).harvestedThisTurn or firstTiles.contains(t),
        ruinsExplored: tiles.get(t).ruinsExplored or ruinsTiles.contains(t),
        defenseFacility: tiles.get(t).defenseFacility and not(destroyed.contains(t)),
      }
      else tiles.get(t))).oneOf()
    val firstT = sumOver(firstTiles, t => firstTreasuryOf(CFG, G, t)) + CFG.ruinsT * ruinsTiles.size()
    val firstS = sumOver(firstTiles, t => firstScienceOf(CFG, G, t)) + CFG.ruinsS * ruinsTiles.size()
    val ru = exploredRuinsCount.set(p, exploredRuinsCount.get(p) + ruinsTiles.size())
    // ② 両勢力の補給接続の再計算
    nondet conn = Set(connOf(ts1, units)).oneOf()
    // ③ 首都陥落
    nondet capWin = Set(capitalOutcome(BOARD, ts1)).oneOf()
    val capFell = capWin != NoWinner
    // ④ 安定生産（内政技術の施設 +1 を含む。③で決着したら行わない）
    val domestic = techs.get(p).contains("Domestic")
    nondet stableTiles = Set(
      if (capFell) Set() else LANDS.filter(t => ts1.get(t).owner == Some(p) and not(ts1.get(t).harvestedThisTurn))).oneOf()
    nondet stableConn = Set(stableTiles.intersect(conn.get(p))).oneOf()
    nondet stableEnc = Set(stableTiles.exclude(stableConn)).oneOf()
    val cap = BOARD.capitals.get(p)
    nondet tr = Set(treasury.set(p, treasury.get(p) + firstT
      + sumOver(stableTiles, t => stableTreasuryOf(CFG, G, ts1.get(t), t, stableConn.contains(t), domestic)))).oneOf()
    nondet sc = Set(science.set(p, science.get(p) + firstS
      + sumOver(stableTiles, t => stableScienceOf(CFG, G, ts1.get(t), t, stableConn.contains(t), t == cap, domestic)))).oneOf()
    nondet ts2 = Set(ts1.keys().mapBy(t => if (stableTiles.contains(t)) { ...ts1.get(t), harvestedThisTurn: true } else ts1.get(t))).oneOf()
    // ⑤ 自動回復（③で決着したら行わない）
    nondet healed = Set(
      if (capFell) Set()
      else UNIT_IDS.filter(id => and {
        units.get(id).owner == p, isAlive(units.get(id)), units.get(id).hp < INITIAL_HP, conn.get(p).contains(units.get(id).pos),
      })).oneOf()
    nondet us5 = Set(UNIT_IDS.mapBy(id =>
      if (healed.contains(id)) {
        val h = units.get(id).hp + CFG.healAmount
        { ...units.get(id), hp: if (h > INITIAL_HP) INITIAL_HP else h }
      }
      else units.get(id))).oneOf()
    // ⑥ 経済勝利
    val ecoA = conn.get("A").size() >= CFG.economicTiles and tr.get("A") >= CFG.economicTreasury
    val ecoB = conn.get("B").size() >= CFG.economicTiles and tr.get("B") >= CFG.economicTreasury
    nondet ecoWin = Set(if (capFell) NoWinner else if (ecoA and ecoB) Draw else if (ecoA) WinnerA else if (ecoB) WinnerB else NoWinner).oneOf()
    // ⑦ 10T の正式 VP 決着（技術 VP を含む）
    val atLimit = p == "B" and turn >= MAX_TURNS
    val vpDecided = not(capFell) and ecoWin == NoWinner and atLimit and not(stallAtLimit)
    val isOver = capFell or ecoWin != NoWinner or vpDecided
    val stalled = not(isOver) and atLimit and stallAtLimit
    nondet vp = Set(if (isOver) PLAYERS.mapBy(r => vpRecordOf(CFG, LANDS, ts2, conn, tr, sc, ru, defeatedEnemyCount, techs, r))
      else PLAYERS.mapBy(r => ZERO_VP)).oneOf()
    nondet w = Set(
      if (capFell) capWin else if (ecoWin != NoWinner) ecoWin else if (vpDecided) vpWinnerOf(vp, conn, tr) else NoWinner).oneOf()
    val reason =
      if (w == Draw) DrawResult else if (capFell) CapitalFall else if (ecoWin != NoWinner) EconomicVictory
      else if (vpDecided) VpVictory else NoReason
    // ⑧ 手番交代＋次の勢力の手番開始の技術伝播（戦闘技術なら首都の自動防衛）
    val newTurn = not(isOver) and p == "B"
    val finalTurn = if (newTurn) turn + 1 else turn
    nondet spread = Set(
      if (isOver) Set()
      else spreadOf(CFG, techs.get(q), techFirstUnlockedTurn, finalTurn, CFG.techSpreadDelayTurns - (if (spreadEarly) 1 else 0))).oneOf()
    val qCap = BOARD.capitals.get(q)
    val spreadGrant = and { spread.contains("Combat"), ts2.get(qCap).owner == Some(q), not(ts2.get(qCap).defenseFacility) }
    nondet finalTiles = Set(ts2.keys().mapBy(t => {
      val base = if (newTurn) { ...ts2.get(t), harvestedThisTurn: false } else ts2.get(t)
      if (spreadGrant and t == qCap) { ...base, defenseFacility: true } else base
    })).oneOf()
    nondet finalUnits = Set(
      if (isOver) UNIT_IDS.mapBy(id => restUnit(us5.get(id)))
      else UNIT_IDS.mapBy(id => if (us5.get(id).owner == q) startUnit(us5.get(id)) else restUnit(us5.get(id)))).oneOf()
    val finalTechs = if (isOver) techs else techs.set(q, techs.get(q).union(spread))
    val finalActive = if (isOver) p else q
    val finalPhase = if (isOver) GameOver else PlayerTurn
    val nextSlots = slotsFor(CFG, tr.get(q))
    val finalSlots = if (isOver) 0 else nextSlots
    val finalStatus = if (isOver) Finished else Playing
    val finalVp = if (isOver) VpOf(vp) else NoVp
    all {
      status == Playing,
      phase == PlayerTurn,
      if (stalled) all {
        turn' = turn, activePlayer' = activePlayer, phase' = phase, remainingSlots' = remainingSlots,
        maxSlotsThisTurn' = maxSlotsThisTurn, status' = status, winner' = winner, victoryReason' = victoryReason, units' = units,
        tiles' = tiles, treasury' = treasury, science' = science, exploredRuinsCount' = exploredRuinsCount,
        connectedTiles' = connectedTiles, defeatedEnemyCount' = defeatedEnemyCount, vpBreakdown' = vpBreakdown, techs' = techs,
        techFirstUnlockedTurn' = techFirstUnlockedTurn, lastAction' = lastAction, frozen' = frozen, history' = history,
        explored' = explored, snapshots' = snapshots, observation' = observation,
      } else all {
        turn' = finalTurn,
        activePlayer' = finalActive,
        phase' = finalPhase,
        remainingSlots' = finalSlots,
        maxSlotsThisTurn' = finalSlots,
        status' = finalStatus,
        winner' = w,
        victoryReason' = reason,
        units' = finalUnits,
        tiles' = finalTiles,
        treasury' = tr,
        science' = sc,
        exploredRuinsCount' = ru,
        connectedTiles' = conn,
        defeatedEnemyCount' = defeatedEnemyCount,
        vpBreakdown' = finalVp,
        techs' = finalTechs,
        techFirstUnlockedTurn' = techFirstUnlockedTurn,
        lastAction' = rec({
          ...blankSummary(EndPlayerTurnAction, p), captured: capturedTiles, firstArrival: firstTiles, stableConnected: stableConn,
          stableEnclave: stableEnc, healed: healed, ruinsExplored: ruinsTiles, defenseDestroyed: destroyed, spread: spread,
          capitalDefenseGranted: spreadGrant,
        }),
        frozen' =
          if (isOver) Set(snapshotOf(finalTurn, finalActive, finalPhase, finalSlots, finalSlots, finalStatus, w, reason, finalUnits,
            finalTiles, tr, sc, ru, conn, defeatedEnemyCount, finalVp, finalTechs, techFirstUnlockedTurn))
          else frozen,
        // 手番終了（領有確定＋部隊の hasMovedThisTurn = false 戻し後）の同期: 到着マスの周囲1マスがここで開く（M5a-03）。決着なら全公開。
        fogSync(finalUnits, finalTiles, finalStatus, tr, sc, ru, conn, finalVp, {
          ...blankSummary(EndPlayerTurnAction, p), captured: capturedTiles,
        }),
      },
    }
  }

  action EndPlayerTurn = endWith(false, false)

  // 決着後は観測項目を何も変えない（P5-11）。thaw は負例専用（資金を書き換えてしまう）。
  action stayWith(thaw: bool): bool = all {
    status == Finished,
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = phase,
    remainingSlots' = remainingSlots,
    maxSlotsThisTurn' = maxSlotsThisTurn,
    status' = status,
    winner' = winner,
    victoryReason' = victoryReason,
    units' = units,
    tiles' = tiles,
    treasury' = if (thaw) PLAYERS.mapBy(p => treasury.get(p) + 1) else treasury,
    science' = science,
    exploredRuinsCount' = exploredRuinsCount,
    connectedTiles' = connectedTiles,
    defeatedEnemyCount' = defeatedEnemyCount,
    vpBreakdown' = vpBreakdown,
    techs' = techs,
    techFirstUnlockedTurn' = techFirstUnlockedTurn,
    lastAction' = rec(blankSummary(StayFinishedAction, activePlayer)),
    frozen' = frozen,
    history' = history,
    // 決着後は霧も観測も変えない（P6-08）。
    explored' = explored,
    snapshots' = snapshots,
    observation' = observation,
  }

  action stayFinished = stayWith(false)

  action step = any { StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // ===== コア規則の不変条件（F5 の P5-01〜P5-11 を写したもの。P6-07 の部品） =====
  // 遷移前後の比較は時相性質 propF6Transitions に置く。不変条件は1状態の整合と、要約（TRACK_SNAPSHOT = true のとき）の整合を見る。

  val la = lastAction
  val afterEnd = TRACK_SNAPSHOT and la.kind == EndPlayerTurnAction
  pure def stableOf(s: F5Summary): Set[TileId] = s.stableConnected.union(s.stableEnclave)

  def meetsEconomic(p: PlayerId): bool =
    connectedTiles.get(p).size() >= CFG.economicTiles and treasury.get(p) >= CFG.economicTreasury
  val maxSlotsBound: int = CFG.slotsPerTurn + CFG.slotThresholds.size()
  // 部隊が居てよいマス（陸と海。海は航海技術の勢力だけ、P5-10）。
  val UNIT_TILES: Set[TileId] = LANDS.union(SEAS)

  // P5-01: 1マスに生存部隊は高々1体。
  val invF6Core_P01_NoStacking = UNIT_IDS.forall(a => UNIT_IDS.forall(b =>
    (a != b and isAlive(units.get(a)) and isAlive(units.get(b))) implies units.get(a).pos != units.get(b).pos))

  // P5-02: 行動枠（D-05 の上限の範囲）・移動力・手番中だけの項目・徴兵した部隊の行動不可（D-09）。F4 の P4-02 と同じ。
  val invF6Core_P02_SlotsAndMp = and {
    0 <= remainingSlots,
    remainingSlots <= maxSlotsThisTurn,
    status == Playing implies and { CFG.slotsPerTurn <= maxSlotsThisTurn, maxSlotsThisTurn <= maxSlotsBound },
    status == Finished implies maxSlotsThisTurn == 0,
    UNIT_IDS.forall(id => 0 <= units.get(id).mp and units.get(id).mp <= MOVE_LIMIT),
    UNIT_IDS.filter(id => units.get(id).owner == activePlayer and units.get(id).actedThisTurn).size() <= maxSlotsThisTurn - remainingSlots,
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      and {
        (status == Finished or u.owner != activePlayer or not(isAlive(u))) implies and {
          u.mp == 0, not(u.actedThisTurn), not(u.hasMovedThisTurn), u.visitedThisTurn == Set(),
        },
        u.hasMovedThisTurn implies u.actedThisTurn,
        u.newlyRecruited implies and { isAlive(u), u.deployed, not(u.hasMovedThisTurn) },
        (status == Playing and u.owner == activePlayer and u.newlyRecruited) implies and { u.mp == 0, u.actedThisTurn },
        (status == Playing and u.newlyRecruited and u.owner != activePlayer) implies u.pos == u.stationedAtTurnStart,
        (status == Playing and u.owner == activePlayer and isAlive(u)) implies and {
          u.actedThisTurn iff u.mp < MOVE_LIMIT,
          u.visitedThisTurn.contains(u.pos),
          u.visitedThisTurn.contains(u.stationedAtTurnStart),
          u.hasMovedThisTurn iff u.pos != u.stationedAtTurnStart,
          u.visitedThisTurn.size() + u.mp <= 1 + MOVE_LIMIT,
        },
      }
    }),
  }

  // P5-03: 部隊の整合。生存部隊は陸か海にいる。移動していない陸の生存部隊は自領にいる（領有は手番終了でだけ変わる。海は領有しない）。
  val invF6Core_P03_UnitsAndOwnership = and {
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      and {
        u.owner == playerOf(id),
        isAlive(u) iff u.pos != OFF_BOARD,
        isAlive(u) implies and { u.deployed, UNIT_TILES.contains(u.pos), UNIT_TILES.contains(u.stationedAtTurnStart) },
        not(isAlive(u)) implies and { u.stationedAtTurnStart == OFF_BOARD, not(u.newlyRecruited) },
        not(u.deployed) implies and { u.hp == 0, not(BOARD.placement.keys().contains(id)) },
      }
    }),
    PLAYERS.forall(p => UNIT_IDS.filter(id => playerOf(id) == p and units.get(id).deployed).size() <= MAX_UNITS_PER_PLAYER),
    status == Playing implies UNIT_IDS.forall(id => {
      val u = units.get(id)
      (isAlive(u) and not(u.hasMovedThisTurn) and LANDS.contains(u.pos)) implies tiles.get(u.pos).owner == Some(u.owner)
    }),
    afterEnd implies la.captured.forall(t => and { LANDS.contains(t), tiles.get(t).owner == Some(la.player) }),
  }

  // P5-04: 道路・航路は通行回数が閾値に達したマスとちょうど一致する。
  val invF6Core_P04_RoadConsistency = tiles.keys().forall(t => and {
    tiles.get(t).traffic >= 0,
    tiles.get(t).hasRoad == (tiles.get(t).traffic >= ROAD_THRESHOLD),
  })

  def p05Pass(p: PlayerId, t: TileId): bool = and {
    UNIT_IDS.forall(id => isAt(units.get(id), t) implies units.get(id).owner == p),
    or { tiles.get(t).owner == Some(p), and { tiles.get(t).owner == None, tiles.get(t).hasRoad } },
  }

  // P5-05: 補給接続は、BFS と独立な推移閉包（Warshall 法）で首都から届く自領とちょうど一致する（航路・中立道路を通る）。
  val invF6Core_P05_SupplyClosure = PLAYERS.forall(p =>
    connectedTiles.get(p) == closureByWarshall(G.tiles, ADJ, G.tiles.filter(t => p05Pass(p, t)), BOARD.capitals.get(p))
      .filter(t => tiles.get(t).owner == Some(p)))

  // P5-06: 技術状態の整合（M4b-01〜M4b-03）。
  //   解禁済みは4技術の部分集合で、世界初解禁ターンは「どちらかの勢力が解禁済み」とちょうど一致し、1..turn の範囲。技術が無効なら何も解禁しない。
  //   中世を解禁した勢力は先行2系統以上を持ち、ScienceVictory でその勢力の勝ち（凍結）。中世は高々1勢力（伝播しない）。
  //   伝播の期限: 進行中は、手番の勢力が、世界初解禁から遅延ターン以上経った先行技術をすべて持つ（手番開始の伝播）。
  //   解禁の要約: 解禁した技術はその勢力の解禁済みで、首都の自動付与は戦闘技術のときだけ。
  val invF6Core_P06_TechState = and {
    PLAYERS.forall(p => techs.get(p).subseteq(TECH_IDS)),
    techFirstUnlockedTurn.keys() == TECH_IDS,
    TECH_IDS.forall(t => (techFirstUnlockedTurn.get(t) != NO_TURN) iff PLAYERS.exists(p => techs.get(p).contains(t))),
    TECH_IDS.forall(t => techFirstUnlockedTurn.get(t) != NO_TURN implies and { 1 <= techFirstUnlockedTurn.get(t), techFirstUnlockedTurn.get(t) <= turn }),
    not(CFG.techEnabled) implies PLAYERS.forall(p => techs.get(p) == Set()),
    PLAYERS.forall(p => techs.get(p).contains("Medieval") implies and {
      prereqCount(techs.get(p)) >= CFG.medievalRequiredTechs,
      status == Finished,
      victoryReason == ScienceVictory,
      winner == winnerOf(p),
      not(techs.get(opponent(p)).contains("Medieval")),
    }),
    (status == Playing and CFG.techEnabled) implies EARLY_TECHS.forall(t =>
      (techFirstUnlockedTurn.get(t) != NO_TURN and turn >= techFirstUnlockedTurn.get(t) + CFG.techSpreadDelayTurns)
        implies techs.get(activePlayer).contains(t)),
    (TRACK_SNAPSHOT and la.kind == UnlockTechAction) implies and {
      techs.get(la.player).contains(la.tech),
      la.capitalDefenseGranted implies and { la.tech == "Combat", tiles.get(BOARD.capitals.get(la.player)).defenseFacility },
    },
    afterEnd implies and {
      la.spread.subseteq(EARLY_TECHS),
      status == Playing implies la.spread.subseteq(techs.get(activePlayer)),
      la.capitalDefenseGranted implies and { la.spread.contains("Combat"), tiles.get(BOARD.capitals.get(activePlayer)).defenseFacility },
    },
  }

  // P5-07: 施設と長距離攻撃の制約（D-08・M4a-04・M4b-02・M4b-05）。
  //   施設は領有された陸マスだけ。防衛施設のあるマスの所有者は戦闘技術を持つ（defenseRequiresCombatTech）。戦闘技術を持ち首都を領有して
  //   いれば首都に防衛施設がある（自動付与）。建設の要約は「歩く前の部隊が自国陸マスに建てた」ことと一致する（F4 の P4-07）。
  //   長距離の要約: 攻撃前の部隊は歩く前（未行動・未移動・移動力満タン）で、戦闘技術を持ち、目標はグラフ距離ちょうど2、クリティカルなし、
  //   攻撃側は進入しない（生存なら元のマスで移動力0・行動済み・訪問マスも変わらない）、撃破なら目標マスは空く。
  val invF6Core_P07_FacilitiesAndRanged = and {
    tiles.keys().forall(t => facilityCount(tiles.get(t)) > 0 implies and { LANDS.contains(t), tiles.get(t).owner != None }),
    CFG.defenseRequiresCombatTech implies LANDS.forall(t => tiles.get(t).defenseFacility implies
      PLAYERS.exists(p => and { tiles.get(t).owner == Some(p), techs.get(p).contains("Combat") })),
    PLAYERS.forall(p => (techs.get(p).contains("Combat") and tiles.get(BOARD.capitals.get(p)).owner == Some(p))
      implies tiles.get(BOARD.capitals.get(p)).defenseFacility),
    (TRACK_SNAPSHOT and la.kind == BuildFacilityAction) implies {
      val u = units.get(la.unit)
      and {
        la.facility != NoFacility,
        u.owner == la.player,
        isAlive(u),
        u.pos == la.toTile,
        not(u.hasMovedThisTurn),
        u.pos == u.stationedAtTurnStart,
        u.visitedThisTurn == Set(u.pos),
        u.mp == 0,
        u.actedThisTurn,
        hasFacility(tiles.get(la.toTile), la.facility),
        tiles.get(la.toTile).owner == Some(la.player),
        (la.facility == DefenseFacility and CFG.defenseRequiresCombatTech) implies techs.get(la.player).contains("Combat"),
      }
    },
    (TRACK_SNAPSHOT and la.kind == RangedAttackAction) implies {
      val a = la.preAttacker
      val u = units.get(la.unit)
      and {
        a.owner == la.player,
        isAlive(a),
        not(a.actedThisTurn),
        not(a.hasMovedThisTurn),
        a.mp == MOVE_LIMIT,
        CFG.rangedRequiresCombatTech implies techs.get(la.player).contains("Combat"),
        atRange2(ADJ, a.pos, la.toTile),
        la.fromTile == a.pos,
        not(la.crit),
        isAlive(u) implies and { u.pos == a.pos, u.mp == 0, u.actedThisTurn, not(u.hasMovedThisTurn), u.visitedThisTurn == a.visitedThisTurn },
        la.killed implies not(isOccupied(units, la.toTile)),
      }
    },
  }

  // P5-08: HP の範囲と自動回復、近接・長距離の先制ダメージ式と反撃（M4a-02・M4a-03・M4a-04・M4b-05）。要約に残した攻撃前の値から
  // 独立に計算し直して比べる。近接: 先制 = max(1, ATK ＋ 丘 ＋ 会心 − 森 − 防衛)、生存なら反撃 ATK。長距離: 先制 = max(1, 2 ＋ 丘 − 森 − 防衛)、
  // 会心なし、生存かつ目標に防衛施設があるときだけ反撃 max(1, 2 − 攻撃側の森 − 攻撃側の防衛施設)。どちらも反撃で攻撃前 HP が尽きる
  // 攻撃側は HP0・盤外・stationedAtTurnStart も盤外・newlyRecruited なしの消滅状態になる（M4a-A01-S03）。
  val invF6Core_P08_HpAndCombat = and {
    UNIT_IDS.forall(id => and { 0 <= units.get(id).hp, units.get(id).hp <= INITIAL_HP }),
    (TRACK_SNAPSHOT and la.kind == MeleeAttackAction) implies {
      val a = la.preAttacker
      val raw = ATK + (if (a.pos == a.stationedAtTurnStart and G.feature.get(a.pos) == Hill) CFG.hillBonus else 0)
        + (if (la.crit) CFG.critBonus else 0) - (if (G.feature.get(la.toTile) == Forest) CFG.forestReduce else 0)
        - (if (la.preTargetDefense) CFG.defenseReduce else 0)
      val want = if (raw < 1) 1 else raw
      and {
        ALLOW_CRIT or not(la.crit),
        la.dealt == want,
        la.killed iff la.preDefenderHp <= want,
        la.taken == (if (la.killed) 0 else ATK),
        la.killed implies units.get(la.unit).pos == la.toTile,
        not(la.killed) implies UNIT_IDS.exists(d => and {
          units.get(d).owner != la.player, isAt(units.get(d), la.toTile), units.get(d).hp == la.preDefenderHp - want,
        }),
        (not(la.killed) and a.hp > ATK) implies units.get(la.unit).hp == a.hp - ATK,
        (not(la.killed) and a.hp <= ATK) implies isRemoved(units.get(la.unit)),
      }
    },
    (TRACK_SNAPSHOT and la.kind == RangedAttackAction) implies {
      val a = la.preAttacker
      val raw = CFG.rangedAttackPower + (if (a.pos == a.stationedAtTurnStart and G.feature.get(a.pos) == Hill) CFG.hillBonus else 0)
        - (if (G.feature.get(la.toTile) == Forest) CFG.forestReduce else 0) - (if (la.preTargetDefense) CFG.defenseReduce else 0)
      val want = if (raw < 1) 1 else raw
      val counterOn = not(la.killed) and la.preTargetDefense
      // 攻撃側のマスの防衛施設は長距離攻撃では変わらないので、今の状態から読む。
      val craw = CFG.rangedCounterPower - (if (G.feature.get(a.pos) == Forest) CFG.forestReduce else 0)
        - (if (tiles.get(a.pos).defenseFacility) CFG.defenseReduce else 0)
      val c = if (craw < 1) 1 else craw
      and {
        not(la.crit),
        la.dealt == want,
        la.killed iff la.preDefenderHp <= want,
        la.taken == (if (counterOn) c else 0),
        not(la.killed) implies UNIT_IDS.exists(d => and {
          units.get(d).owner != la.player, isAt(units.get(d), la.toTile), units.get(d).hp == la.preDefenderHp - want,
        }),
        not(counterOn) implies units.get(la.unit).hp == a.hp,
        (counterOn and a.hp > c) implies and { units.get(la.unit).hp == a.hp - c, units.get(la.unit).pos == a.pos },
        (counterOn and a.hp <= c) implies isRemoved(units.get(la.unit)),
      }
    },
    afterEnd implies la.healed.forall(id => and {
      units.get(id).owner == la.player, isAlive(units.get(id)), connectedTiles.get(la.player).contains(units.get(id).pos),
    }),
  }

  def vpNow: PlayerId -> VpRecord =
    PLAYERS.mapBy(r => vpRecordOf(CFG, LANDS, tiles, connectedTiles, treasury, science, exploredRuinsCount, defeatedEnemyCount, techs, r))

  // P5-09: 決着の理由と勝者・拡張 VP 内訳（技術 VP を含む）・撃破数の整合（首都陥落・経済勝利・科学勝利・10T VP / Draw）。
  val invF6Core_P09_VictoryAndVp = {
    val capW = capitalOutcome(BOARD, tiles)
    val ecoA = meetsEconomic("A")
    val ecoB = meetsEconomic("B")
    val ecoW = if (ecoA and ecoB) Draw else if (ecoA) WinnerA else if (ecoB) WinnerB else NoWinner
    val sciW = if (techs.get("A").contains("Medieval")) WinnerA else if (techs.get("B").contains("Medieval")) WinnerB else NoWinner
    and {
      PLAYERS.forall(p => defeatedEnemyCount.get(p) ==
        UNIT_IDS.filter(id => playerOf(id) != p and units.get(id).deployed and not(isAlive(units.get(id)))).size()),
      (status == Playing) iff (vpBreakdown == NoVp),
      status == Finished implies vpBreakdown == VpOf(vpNow),
      (winner == Draw) iff (victoryReason == DrawResult),
      status == Playing implies and { capW == NoWinner, sciW == NoWinner },
      (afterEnd and status == Playing) implies ecoW == NoWinner,
      (victoryReason == ScienceVictory) iff (sciW != NoWinner),
      status == Finished implies and {
        capW != NoWinner implies winner == capW,
        victoryReason == CapitalFall implies capW == winner,
        victoryReason == EconomicVictory implies and { capW == NoWinner, ecoW == winner },
        victoryReason == ScienceVictory implies and { capW == NoWinner, sciW == winner },
        victoryReason == VpVictory implies and {
          capW == NoWinner, ecoW == NoWinner, turn == MAX_TURNS, activePlayer == "B", vpWinnerOf(vpNow, connectedTiles, treasury) == winner,
        },
        victoryReason == DrawResult implies or {
          capW == Draw,
          and { capW == NoWinner, ecoW == Draw },
          and { capW == NoWinner, ecoW == NoWinner, turn == MAX_TURNS, activePlayer == "B", vpWinnerOf(vpNow, connectedTiles, treasury) == Draw },
        },
      },
    }
  }

  // P5-10: 地形（7地形＋航海）。山は非占有・中立・通行0・道路なし・未収穫・施設なし。海は中立・未収穫・施設なし・遺跡なしで、
  // 海にいる部隊の勢力は航海技術を持つ（seaPassable = false のとき。M4b-02）。海の通行回数と航路は道路と同じ閾値（P5-04）。
  // 遺跡の探索済みは遺跡マスだけで、両勢力の探索数の合計と一致する（F4 の P4-10）。
  val invF6Core_P10_TerrainAndNavigation = and {
    MOUNTAINS.forall(t => and {
      tiles.get(t).owner == None, tiles.get(t).traffic == 0, not(tiles.get(t).hasRoad), not(tiles.get(t).harvestedThisTurn),
      facilityCount(tiles.get(t)) == 0, not(tiles.get(t).ruinsExplored), UNIT_IDS.forall(id => not(isAt(units.get(id), t))),
    }),
    SEAS.forall(t => and {
      tiles.get(t).owner == None, not(tiles.get(t).harvestedThisTurn), facilityCount(tiles.get(t)) == 0, not(tiles.get(t).ruinsExplored),
      UNIT_IDS.forall(id => isAt(units.get(id), t) implies (CFG.seaPassable or techs.get(units.get(id).owner).contains("Navigation"))),
    }),
    G.tiles.forall(t => tiles.get(t).ruinsExplored implies and { G.feature.get(t) == Ruins, tiles.get(t).owner != None }),
    exploredRuinsCount.get("A") + exploredRuinsCount.get("B") == G.tiles.filter(t => tiles.get(t).ruinsExplored).size(),
    PLAYERS.forall(p => and { exploredRuinsCount.get(p) >= 0, science.get(p) >= 0, treasury.get(p) >= 0 }),
    afterEnd implies la.ruinsExplored.forall(t => and { G.feature.get(t) == Ruins, la.captured.contains(t), tiles.get(t).ruinsExplored }),
  }

  // P5-11: 決着後は GameOver・残り枠0で、決着時の写しと観測18項目がすべて一致する。ターンは 1..MAX_TURNS、進行中と決着の整合。
  val invF6Core_P11_FinishedFrozen = and {
    if (status == Finished) and { frozen == Set(currentSnapshot), phase == GameOver, remainingSlots == 0 }
    else and { frozen == Set(), phase == PlayerTurn },
    1 <= turn,
    turn <= MAX_TURNS,
    (status == Playing) iff (winner == NoWinner),
    (status == Playing) iff (victoryReason == NoReason),
  }

  // P6-07: コア規則の整合（F5 の P5-01〜P5-11 をそのまま写したもの。霧は観測だけで、コアの遷移は F5 と同じ）。
  val invF6_P07_CoreRules = and {
    invF6Core_P01_NoStacking, invF6Core_P02_SlotsAndMp, invF6Core_P03_UnitsAndOwnership, invF6Core_P04_RoadConsistency,
    invF6Core_P05_SupplyClosure, invF6Core_P06_TechState, invF6Core_P07_FacilitiesAndRanged, invF6Core_P08_HpAndCombat,
    invF6Core_P09_VictoryAndVp, invF6Core_P10_TerrainAndNavigation, invF6Core_P11_FinishedFrozen,
  }

  // ===== 霧の不変条件 P6-01〜P6-08（P6-03 探索単調性と非干渉は時相性質 propF6Transitions） =====
  // visibleTiles・unitSightTiles は今の状態から正しい規則（FOG_BUG に依らない）で計算し直し、霧の変数・観測と比べる。

  def visNow(p: PlayerId): Set[TileId] = visibleTilesOf(G, LANDS, tiles, units, status, p, FOG_ENABLED)
  def sightNow(p: PlayerId): Set[TileId] = unitSightOf(G, visNow(p))
  def obsVis(p: PlayerId, t: TileId): Visibility = observation.get(p).tiles.get(t).visibility
  val publicNow: bool = not(FOG_ENABLED) or status == Finished

  // P6-01: 視界整合。visible ⊆ explored、両首都は常に explored、観測の可視性は visibleTiles と explored から決まる3段階と一致、
  // 決着後は全マスが explored（かつ P6-08 で全マス Visible）。
  val invF6_P01_Visibility = PLAYERS.forall(p => and {
    observation.get(p).tiles.keys() == G.tiles,
    explored.get(p).subseteq(G.tiles),
    CAPITALS.subseteq(explored.get(p)),
    visNow(p).subseteq(explored.get(p)),
    G.tiles.forall(t => obsVis(p, t) == (if (visNow(p).contains(t)) Visible else if (explored.get(p).contains(t)) Explored else Unexplored)),
    status == Finished implies explored.get(p) == G.tiles,
  })

  // P6-02: スナップショット整合。スナップショットのキーは explored とちょうど一致（Unexplored のマスは持たない）、Visible のマスの
  // スナップショットは真の値と常に一致、観測のマスは Visible なら真の値・Explored ならスナップショット・Unexplored なら HIDDEN_TILE。
  val invF6_P02_Snapshots = PLAYERS.forall(p => and {
    snapshots.get(p).keys() == explored.get(p),
    visNow(p).forall(t => snapshots.get(p).get(t) == tiles.get(t)),
    G.tiles.forall(t => observation.get(p).tiles.get(t).tile ==
      (if (visNow(p).contains(t)) tiles.get(t) else if (explored.get(p).contains(t)) snapshots.get(p).get(t) else HIDDEN_TILE)),
  })

  // P6-04: 通過非周囲公開（視界の規則を、視界の関数を使わずに書き直したもの）。
  //   開く: 自領と未移動の部隊の位置の周囲1マス・移動済みの部隊の通過マスは Visible。手番終了で部隊が未移動に戻るので、到着マスの
  //   周囲1マスは手番終了の後に Visible になる。
  //   開かない: 霧ありの進行中、移動済みの部隊の今のマスの隣接マスは、ほかの視界源（自領・未移動の部隊の周囲・通過マス）になければ Visible ではない。
  val invF6_P04_PassNoReveal = PLAYERS.forall(p => {
    val mine = UNIT_IDS.filter(id => and { units.get(id).owner == p, isAlive(units.get(id)) })
    val moved = mine.filter(id => units.get(id).hasMovedThisTurn)
    val around = neighborhoodOf(G, LANDS.filter(t => tiles.get(t).owner == Some(p))
      .union(mine.filter(id => not(units.get(id).hasMovedThisTurn)).map(id => units.get(id).pos)))
    val sources = around.union(moved.map(id => units.get(id).visitedThisTurn).flatten())
    and {
      sources.forall(t => obsVis(p, t) == Visible),
      (FOG_ENABLED and status == Playing) implies moved.forall(id =>
        neighbors(G, units.get(id).pos).forall(n => not(sources.contains(n)) implies obsVis(p, n) != Visible)),
    }
  })

  // P6-05: 1歩外の敵視認と長距離攻撃の整合。観測の部隊は、自軍の生存部隊と unitSightTiles 上の敵の生存部隊ちょうど（位置・HP は真の値）、
  // それ以外は HIDDEN_UNIT。歩く前（この手番で未移動）の自軍部隊から距離2の敵の生存部隊は必ず観測に入る（長距離攻撃の対象は見える）。
  val invF6_P05_UnitSight = PLAYERS.forall(p => and {
    observation.get(p).units.keys() == UNIT_IDS,
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      observation.get(p).units.get(id) ==
        (if (and { isAlive(u), u.owner == p or sightNow(p).contains(u.pos) }) { seen: true, pos: u.pos, hp: u.hp } else HIDDEN_UNIT)
    }),
    UNIT_IDS.forall(a => UNIT_IDS.forall(d => and {
      units.get(a).owner == p, isAlive(units.get(a)), not(units.get(a).hasMovedThisTurn),
      units.get(d).owner != p, isAlive(units.get(d)), atRange2(ADJ, units.get(a).pos, units.get(d).pos),
    } implies observation.get(p).units.get(d).seen)),
  })

  // P6-06: 秘匿（M5a-05）。霧ありの進行中、相手の treasury・science・connectedTiles・exploredRuinsCount は HIDDEN_ECONOMY、VP は NoVp。
  // 自分の経済は常に真の値。霧なしか決着後は両勢力の経済と vpBreakdown をそのまま公開する。
  val invF6_P06_Secrecy = PLAYERS.forall(p => and {
    observation.get(p).economy.keys() == PLAYERS,
    PLAYERS.forall(q => observation.get(p).economy.get(q) ==
      (if (q == p or publicNow) economyOf(treasury, science, connectedTiles, exploredRuinsCount, q) else HIDDEN_ECONOMY)),
    observation.get(p).vp == (if (publicNow) vpBreakdown else NoVp),
  })

  // P6-08: 決着後の全公開（M5a-05）。全マスが explored かつ Visible（真の値）、両勢力の経済と VP、全生存部隊が観測に入る。
  // 決着後に霧が変わらない（凍結）ことは propF6Transitions が検査する。
  val invF6_P08_FinishedReveal = status == Finished implies PLAYERS.forall(p => and {
    explored.get(p) == G.tiles,
    G.tiles.forall(t => observation.get(p).tiles.get(t) == { visibility: Visible, tile: tiles.get(t) }),
    PLAYERS.forall(q => observation.get(p).economy.get(q).shown),
    observation.get(p).vp == vpBreakdown,
    UNIT_IDS.forall(id => isAlive(units.get(id)) implies observation.get(p).units.get(id).seen),
  })

  val allInvariants = and {
    invF6_P01_Visibility, invF6_P02_Snapshots, invF6_P04_PassNoReveal, invF6_P05_UnitSight, invF6_P06_Secrecy,
    invF6_P07_CoreRules, invF6_P08_FinishedReveal,
  }

  // ===== 時相性質（TLC。要約 lastAction・history を使わず、観測18項目の前後の写しだけで判定する） =====

  val vars = (
    turn, activePlayer, phase, remainingSlots, maxSlotsThisTurn, status, winner, victoryReason, units, tiles, treasury, science,
    exploredRuinsCount, connectedTiles, defeatedEnemyCount, vpBreakdown, techs, techFirstUnlockedTurn, lastAction, frozen, history,
    explored, snapshots, observation,
  )

  // ---- 前後の値だけを引数に取る検査 ----
  // Quint の effect 検査は、next(…) の値（Temporal）に対するレコードの項目参照やレコード・タプルの組み立てを許さない。
  // そこで遷移後の値は、観測項目そのもの（比較は == だけ）と、項目を取り出した写像（hp・位置・施設など、F4 と同じ書き方）で受け取り、
  // 遷移前は観測18項目の写し b（F5Snapshot）で受け取る。期待する部隊・タイルの値は b から組み立てて == で比べる。

  val hpMap: UnitId -> int = UNIT_IDS.mapBy(id => units.get(id).hp)
  val posMap: UnitId -> TileId = UNIT_IDS.mapBy(id => if (isAlive(units.get(id))) units.get(id).pos else OFF_BOARD)
  val deployedMap: UnitId -> bool = UNIT_IDS.mapBy(id => units.get(id).deployed)
  val freshMap: UnitId -> bool = UNIT_IDS.mapBy(id => units.get(id).newlyRecruited)
  val ownerMap: TileId -> Owner = tiles.keys().mapBy(t => tiles.get(t).owner)
  val trafficMap: TileId -> int = tiles.keys().mapBy(t => tiles.get(t).traffic)
  val harvestMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).harvestedThisTurn)
  val ruinsMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).ruinsExplored)
  val ecoMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).economicFacility)
  val sciMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).scienceFacility)
  val defMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).defenseFacility)
  val facMap: TileId -> int = tiles.keys().mapBy(t => facilityCount(tiles.get(t)))

  pure def snapPosOf(s: F5Snapshot, id: UnitId): TileId = if (isAlive(s.units.get(id))) s.units.get(id).pos else OFF_BOARD
  pure def ownerMapOf(s: F5Snapshot): TileId -> Owner = s.tiles.keys().mapBy(t => s.tiles.get(t).owner)
  pure def trafficMapOf(s: F5Snapshot): TileId -> int = s.tiles.keys().mapBy(t => s.tiles.get(t).traffic)
  pure def addedFacilityCost(cfg: F5Config, b: F5Tile, ecoA: bool, sciA: bool, defA: bool): int =
    (if (ecoA and not(b.economicFacility)) cfg.ecoCost else 0)
      + (if (sciA and not(b.scienceFacility)) cfg.sciCost else 0)
      + (if (defA and not(b.defenseFacility)) cfg.defCost else 0)

  // 1回の戦闘（攻撃側 id → 防衛側 d）の結果が規則どおりか。近接（隣接・会心の有無）と長距離（距離2・歩く前・戦闘技術）の両方を試す。
  // 致死反撃（近接は ATK、長距離は防衛施設の反撃）なら攻撃側は消滅していなければならない（M4a-A01-S03 の長距離版を含む）。
  pure def attackResultOk(
    k: F5Static, b: F5Snapshot, aUnits: UnitId -> F5Unit, aTraffic: TileId -> int, p: PlayerId, id: UnitId, d: UnitId
  ): bool = {
    val u = b.units.get(id)
    val v = b.units.get(d)
    val t = v.pos
    val tDef = b.tiles.get(t).defenseFacility
    val others = UNIT_IDS.forall(x => (x != id and x != d) implies aUnits.get(x) == b.units.get(x))
    val trafficB = trafficMapOf(b)
    val melee = and {
      isAdjacent(k.g, u.pos, t), u.mp >= 1, canEnter(k.cfg, k.g, b.techs.get(p), t),
      (if (k.allowCrit) Set(false, true) else Set(false)).exists(crit => {
        val dealt = firstStrikeDamage(k.cfg, k.g, u, t, tDef, crit)
        if (v.hp <= dealt) and {
          aUnits.get(d) == removed(v),
          aUnits.get(id) == {
            ...u, pos: t, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: u.visitedThisTurn.union(Set(t)),
          },
          aTraffic == trafficB.set(t, capTraffic(b.tiles.get(t).traffic + 1, k.trafficCap)),
        }
        else and {
          aUnits.get(d) == { ...v, hp: v.hp - dealt },
          aTraffic == trafficB,
          aUnits.get(id) == (if (u.hp <= ATK) removed(u) else { ...u, hp: u.hp - ATK, mp: 0, actedThisTurn: true }),
        }
      }),
    }
    val ranged = and {
      atRange2(k.adj, u.pos, t), isReady(u), not(k.cfg.rangedRequiresCombatTech) or b.techs.get(p).contains("Combat"),
      aTraffic == trafficB,
      {
        val dealt = rangedDamage(k.cfg, k.g, u, t, tDef)
        val c = rangedCounterDamage(k.cfg, k.g, b.tiles.get(u.pos).defenseFacility, u.pos)
        if (v.hp <= dealt) and { aUnits.get(d) == removed(v), aUnits.get(id) == { ...u, mp: 0, actedThisTurn: true } }
        else and {
          aUnits.get(d) == { ...v, hp: v.hp - dealt },
          aUnits.get(id) ==
            (if (not(tDef)) { ...u, mp: 0, actedThisTurn: true }
            else if (u.hp <= c) removed(u)
            else { ...u, hp: u.hp - c, mp: 0, actedThisTurn: true }),
        }
      },
    }
    and { others, melee or ranged }
  }

  // 手番中のステップの戦闘の検査: 相手の部隊の HP が減る（撃破を含む）のは1体だけで、その戦闘を説明する手番側の攻撃部隊がいる。
  // 戦闘がなければ、相手の部隊は変わらず、手番側の生存部隊の HP も変わらない（反撃なしに HP が減ったり消滅したりしない）。
  pure def combatOk(
    k: F5Static, b: F5Snapshot, aUnits: UnitId -> F5Unit, aHp: UnitId -> int, aTraffic: TileId -> int, p: PlayerId
  ): bool = {
    // 攻撃を受けた相手の部隊（集合の要素は UNIT_IDS から取り、遷移後の値は条件にだけ使う。Quint の effect 検査のため）。
    val hitCount = UNIT_IDS.filter(d => and { playerOf(d) != p, isAlive(b.units.get(d)), aHp.get(d) < b.units.get(d).hp }).size()
    if (hitCount == 0) and {
      UNIT_IDS.forall(d => playerOf(d) != p implies aUnits.get(d) == b.units.get(d)),
      UNIT_IDS.forall(id => (playerOf(id) == p and isAlive(b.units.get(id))) implies aHp.get(id) == b.units.get(id).hp),
    }
    else and {
      hitCount == 1,
      UNIT_IDS.forall(d => and { playerOf(d) != p, isAlive(b.units.get(d)), aHp.get(d) < b.units.get(d).hp } implies
        k.plottable.exists(id => and {
          playerOf(id) == p, isAlive(b.units.get(id)), aUnits.get(id) != b.units.get(id),
          attackResultOk(k, b, aUnits, aTraffic, p, id, d),
        })),
    }
  }

  // 手番中のステップ（領有・手番・ターンが変わらない）の検査。
  //   1. 領有・収穫済み・遺跡・探索数・行動枠の上限（D-05）は変わらない。施設は減らない。盤上の部隊の HP は増えない。戦闘は combatOk。
  //   2. 技術: 相手の解禁は変わらず、手番の勢力が増やすのは高々1つ（中世はここでは増えない＝解禁なら即決着）。世界初解禁ターンは
  //      新しく解禁した技術が未設定なら今のターン。解禁のステップは行動枠も資金も部隊も変えず、科学がその技術のコストだけ減り、
  //      戦闘技術で首都が自領かつ防衛施設なしなら首都にだけ防衛施設が増える（費用0・行動枠0）。
  //   3. 部隊が変わらず行動枠だけ1減るステップは、徴兵の不発（候補なし・資金と科学の小ボーナス）か追加研究（資金 −コスト、
  //      科学 +通常か +ファンブル）のどちらか。
  //   4. それ以外: 施設が増えるのは1マス1カテゴリで、歩く前の部隊がいる自国陸マス（防衛施設は戦闘技術が要る）、費用は即時。
  //      徴兵は1体・首都優先・移動力0・行動済み・newlyRecruited。資金は建設・徴兵の費用だけ減り、科学は変わらない。相手の資金・科学は変わらない。
  //   5. 進入（M4b-A01-S02）: 盤上にいた生存部隊が手番内で位置を変えて盤上に残るなら、行き先は手番の勢力が進入できるマス（canEnter）。
  //      通常移動と近接撃破進入のどちらにも成り立つ。Quint の effect 検査のため、位置は aUnits のレコード項目ではなく aPos から読む。
  pure def inTurnOk(
    k: F5Static, b: F5Snapshot, aSlots: int, aMaxSlots: int, aUnits: UnitId -> F5Unit, aTiles: TileId -> F5Tile,
    aTr: PlayerId -> int, aSc: PlayerId -> int, aRu: PlayerId -> int, aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int,
    aHp: UnitId -> int, aDep: UnitId -> bool, aOwner: TileId -> Owner, aTraffic: TileId -> int, aHarvest: TileId -> bool,
    aRuinsMap: TileId -> bool, aEco: TileId -> bool, aSci: TileId -> bool, aDef: TileId -> bool, aFac: TileId -> int,
    aPos: UnitId -> TileId
  ): bool = {
    val p = b.activePlayer
    val q = opponent(p)
    val cap = k.caps.get(p)
    val gained = aTechs.get(p).exclude(b.techs.get(p))
    val unlockCost = gained.fold(0, (acc, t) => acc + techCost(k.cfg, t))
    val grantOk = and { gained.contains("Combat"), b.tiles.get(cap).owner == Some(p), not(b.tiles.get(cap).defenseFacility) }
    // 施設が増えたマス・新しく盤上に出た部隊（要素は b のキーから取る。Quint の effect 検査のため）。
    val tileIds = b.tiles.keys()
    val built = tileIds.filter(t => aFac.get(t) > facilityCount(b.tiles.get(t)))
    val fresh = UNIT_IDS.filter(id => aDep.get(id) and not(b.units.get(id).deployed))
    val unitsSame = aUnits == b.units
    val quiet = and { unitsSame, aSlots == b.remainingSlots - 1, gained == Set(), built == Set() }
    val ready = k.lands.filter(t => k.plottable.exists(id => and {
      b.units.get(id).owner == p, isAt(b.units.get(id), t), isReady(b.units.get(id)),
    }))
    val free = recruitCandidates(k.g, k.caps, b.tiles, b.units, b.connectedTiles, p)
    val misfireOk = and {
      k.recruiters.contains(p), free == Set(), b.treasury.get(p) >= k.cfg.recruitCost,
      aTr.get(p) == b.treasury.get(p) + k.cfg.misfireT, aSc.get(p) == b.science.get(p) + k.cfg.misfireS,
    }
    val researchOk = and {
      k.cfg.techEnabled, k.researchers.contains(p), b.treasury.get(p) >= k.cfg.additionalResearchCost,
      aTr.get(p) == b.treasury.get(p) - k.cfg.additionalResearchCost,
      or {
        aSc.get(p) == b.science.get(p) + k.cfg.additionalResearchSuccessScience,
        and { k.allowFumble, aSc.get(p) == b.science.get(p) + k.cfg.additionalResearchFumbleScience },
      },
    }
    and {
      aOwner == ownerMapOf(b),
      b.tiles.keys().forall(t => and {
        aHarvest.get(t) == b.tiles.get(t).harvestedThisTurn, aRuinsMap.get(t) == b.tiles.get(t).ruinsExplored,
        b.tiles.get(t).economicFacility implies aEco.get(t),
        b.tiles.get(t).scienceFacility implies aSci.get(t),
        b.tiles.get(t).defenseFacility implies aDef.get(t),
      }),
      aRu == b.exploredRuinsCount,
      aMaxSlots == b.maxSlotsThisTurn,
      UNIT_IDS.forall(id => b.units.get(id).deployed implies aHp.get(id) <= b.units.get(id).hp),
      combatOk(k, b, aUnits, aHp, aTraffic, p),
      UNIT_IDS.forall(id => and {
        b.units.get(id).deployed, isAlive(b.units.get(id)), aPos.get(id) != OFF_BOARD, aPos.get(id) != b.units.get(id).pos,
      } implies canEnter(k.cfg, k.g, b.techs.get(p), aPos.get(id))),
      aTechs.get(q) == b.techs.get(q),
      b.techs.get(p).subseteq(aTechs.get(p)),
      gained.size() <= 1,
      gained.forall(t => and { k.cfg.techEnabled, k.unlockers.contains(p), k.unlockable.contains(t), t != "Medieval" }),
      aFirst == TECH_IDS.mapBy(t =>
        if (gained.contains(t) and b.techFirstUnlockedTurn.get(t) == NO_TURN) b.turn else b.techFirstUnlockedTurn.get(t)),
      aTr.get(q) == b.treasury.get(q),
      aSc.get(q) == b.science.get(q),
      if (gained != Set()) and {
        unitsSame,
        aSlots == b.remainingSlots,
        aTr == b.treasury,
        b.science.get(p) >= unlockCost,
        aSc.get(p) == b.science.get(p) - unlockCost,
        built == (if (grantOk) Set(cap) else Set()),
        grantOk implies aTiles.get(cap) == { ...b.tiles.get(cap), defenseFacility: true },
      }
      else if (quiet) or { misfireOk, researchOk }
      else and {
        built.size() <= 1,
        tileIds.forall(t => (aFac.get(t) > facilityCount(b.tiles.get(t))) implies and {
          ready.contains(t), b.tiles.get(t).owner == Some(p), aFac.get(t) == facilityCount(b.tiles.get(t)) + 1,
          aSlots == b.remainingSlots - 1,
          (aDef.get(t) and not(b.tiles.get(t).defenseFacility) and k.cfg.defenseRequiresCombatTech) implies b.techs.get(p).contains("Combat"),
        }),
        fresh.size() <= 1,
        UNIT_IDS.forall(id => (aDep.get(id) and not(b.units.get(id).deployed)) implies and {
          k.recruiters.contains(p), playerOf(id) == p, free != Set(), aSlots == b.remainingSlots - 1,
          {
            val t = if (free.contains(cap)) cap else minOf(free)
            aUnits.get(id) == {
              owner: p, pos: t, hp: INITIAL_HP, mp: 0, actedThisTurn: true, hasMovedThisTurn: false, visitedThisTurn: Set(t),
              stationedAtTurnStart: t, newlyRecruited: true, deployed: true,
            }
          },
        }),
        aTr.get(p) == b.treasury.get(p)
          - sumOver(tileIds, t => addedFacilityCost(k.cfg, b.tiles.get(t), aEco.get(t), aSci.get(t), aDef.get(t)))
          - (if (fresh != Set()) k.cfg.recruitCost else 0),
        aSc.get(p) == b.science.get(p),
      },
    }
  }

  // 中世技術の解禁による即時決着（M4b-02・M4b-06）: 前提2系統以上・科学をコストだけ消費・ScienceVictory でその勢力の勝ち。
  // 盤面（タイル・部隊の位置と HP）・資金・ターン・手番は変わらない。
  pure def scienceFinishOk(
    k: F5Static, b: F5Snapshot, aTurn: int, aActive: PlayerId, aWinner: Winner, aReason: VictoryReason, aTiles: TileId -> F5Tile,
    aTr: PlayerId -> int, aSc: PlayerId -> int, aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int, aHp: UnitId -> int,
    aPos: UnitId -> TileId
  ): bool = {
    val p = b.activePlayer
    and {
      aTechs == b.techs.set(p, b.techs.get(p).union(Set("Medieval"))),
      not(b.techs.get(p).contains("Medieval")),
      k.cfg.techEnabled, k.unlockers.contains(p), k.unlockable.contains("Medieval"),
      prereqCount(b.techs.get(p)) >= k.cfg.medievalRequiredTechs,
      b.science.get(p) >= k.cfg.medievalTechCost,
      aSc == b.science.set(p, b.science.get(p) - k.cfg.medievalTechCost),
      aTr == b.treasury,
      aTiles == b.tiles,
      aTurn == b.turn,
      aActive == p,
      aWinner == winnerOf(p),
      aReason == ScienceVictory,
      UNIT_IDS.forall(id => and { aPos.get(id) == snapPosOf(b, id), aHp.get(id) == b.units.get(id).hp }),
      aFirst == (if (b.techFirstUnlockedTurn.get("Medieval") == NO_TURN) b.techFirstUnlockedTurn.set("Medieval", b.turn) else b.techFirstUnlockedTurn),
    }
  }

  // 手番の切り替わり・決着（中世以外）の検査: 生の前状態から精算・伝播を計算し直して比べる。
  //   領有: 手番の勢力の生存部隊がいた陸マスだけが手番の勢力の領有になる。相手から奪ったマスの防衛施設だけが破壊される。
  //   遺跡は新規領有かつ未探索のときだけ1回。資金・科学の増分は、先着（地形基礎）・遺跡・安定生産（施設込み、内政技術なら施設 +1、
  //   接続／飛び地の単価区分）と厳密に一致し、相手は変わらない。収穫済みは同じターンなら精算のマスが加わり、ターンが進むと全解除。
  //   決着しなければ、次の勢力の行動枠の上限と残り枠はその勢力の所持金から計算した値で、newlyRecruited は解除される。
  //   技術: 決着しなければ、次の勢力に伝播するのは先行技術のうち未解禁・世界初解禁ありで、次の手番のターン >= T0 + 遅延のものちょうど。
  //   戦闘技術が伝播し首都が自領かつ防衛施設なしなら首都に防衛施設が付く。決着するなら技術は変わらない。世界初解禁ターンは変わらない。
  pure def endOk(
    k: F5Static, b: F5Snapshot, aTurn: int, aActive: PlayerId, aStatus: GameStatus, aReason: VictoryReason, aSlots: int,
    aMaxSlots: int, aTr: PlayerId -> int, aSc: PlayerId -> int, aRu: PlayerId -> int, aConn: PlayerId -> Set[TileId],
    aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int, aFresh: UnitId -> bool, aOwner: TileId -> Owner,
    aTraffic: TileId -> int, aHarvest: TileId -> bool, aRuinsMap: TileId -> bool, aEco: TileId -> bool, aSci: TileId -> bool,
    aDef: TileId -> bool
  ): bool = {
    val p = b.activePlayer
    val q = opponent(p)
    val stationed = k.lands.filter(t => UNIT_IDS.exists(id => b.units.get(id).owner == p and snapPosOf(b, id) == t))
    val captured = stationed.filter(t => b.tiles.get(t).owner != Some(p))
    val ownersAfter = ownerMapOf(b).keys().mapBy(t => if (stationed.contains(t)) Some(p) else b.tiles.get(t).owner)
    val first = captured.filter(t => not(b.tiles.get(t).harvestedThisTurn))
    val ruins = captured.filter(t => and { k.g.feature.get(t) == Ruins, not(b.tiles.get(t).ruinsExplored) })
    val destroyed = captured.filter(t => and { b.tiles.get(t).defenseFacility, b.tiles.get(t).owner == Some(q) })
    val capFalls = PLAYERS.exists(r => ownersAfter.get(k.caps.get(r)) == Some(opponent(r)))
    val stable =
      if (capFalls) Set()
      else k.lands.filter(t => and { ownersAfter.get(t) == Some(p), not(b.tiles.get(t).harvestedThisTurn), not(first.contains(t)) })
    val bonus = if (b.techs.get(p).contains("Domestic")) k.cfg.domesticFacilityBonus else 0
    val connAfter = aConn.get(p)
    val trIncome =
      sumOver(first, t => k.cfg.firstArrivalIncome + (if (k.g.feature.get(t) == Resource) k.cfg.resFirstT else 0))
        + k.cfg.ruinsT * ruins.size()
        + sumOver(stable, t => {
          val c = connAfter.contains(t)
          (if (c) k.cfg.connectedIncome else k.cfg.enclaveIncome)
            + (if (k.g.feature.get(t) == Resource) { if (c) k.cfg.resConnT else k.cfg.resEncT } else 0)
            + (if (b.tiles.get(t).economicFacility) { (if (c) k.cfg.ecoConn else k.cfg.ecoEnc) + bonus } else 0)
        })
    val scIncome =
      sumOver(first, t => if (k.g.feature.get(t) == Resource) k.cfg.resFirstS else 0)
        + k.cfg.ruinsS * ruins.size()
        + sumOver(stable, t => {
          val c = connAfter.contains(t)
          (if (c and t == k.caps.get(p)) k.cfg.capitalScience else 0)
            + (if (k.g.feature.get(t) == Resource) { if (c) k.cfg.resConnS else k.cfg.resEncS } else 0)
            + (if (b.tiles.get(t).scienceFacility) { (if (c) k.cfg.sciConn else k.cfg.sciEnc) + bonus } else 0)
        })
    val playing = aStatus == Playing
    val nextTurn = if (playing and p == "B") b.turn + 1 else b.turn
    val spread = if (playing) spreadOf(k.cfg, b.techs.get(q), b.techFirstUnlockedTurn, nextTurn, k.cfg.techSpreadDelayTurns) else Set()
    val qCap = k.caps.get(q)
    val spreadGrant = and { spread.contains("Combat"), ownersAfter.get(qCap) == Some(q), not(b.tiles.get(qCap).defenseFacility) }
    and {
      aOwner == ownersAfter,
      b.tiles.keys().forall(t => and {
        aDef.get(t) == ((b.tiles.get(t).defenseFacility and not(destroyed.contains(t))) or (spreadGrant and t == qCap)),
        aEco.get(t) == b.tiles.get(t).economicFacility,
        aSci.get(t) == b.tiles.get(t).scienceFacility,
        aRuinsMap.get(t) == (b.tiles.get(t).ruinsExplored or ruins.contains(t)),
        aTraffic.get(t) == b.tiles.get(t).traffic,
        aHarvest.get(t) == (if (aTurn == b.turn) (b.tiles.get(t).harvestedThisTurn or first.contains(t) or stable.contains(t)) else false),
      }),
      aRu == b.exploredRuinsCount.set(p, b.exploredRuinsCount.get(p) + ruins.size()),
      aTr == b.treasury.set(p, b.treasury.get(p) + trIncome),
      aSc == b.science.set(p, b.science.get(p) + scIncome),
      aFirst == b.techFirstUnlockedTurn,
      aTechs == (if (playing) b.techs.set(q, b.techs.get(q).union(spread)) else b.techs),
      aReason != ScienceVictory,
      playing implies and {
        aActive == q,
        aTurn == nextTurn,
        aMaxSlots == slotsFor(k.cfg, aTr.get(q)),
        aSlots == aMaxSlots,
        UNIT_IDS.forall(id => playerOf(id) == q implies not(aFresh.get(id))),
      },
    }
  }

  // 1つの遷移の検査（propF6Transitions の本体）。
  //   1. 同じ手番の中のステップは inTurnOk。2. 進行中から決着へ、技術が増えるなら中世の科学勝利（scienceFinishOk）。
  //   3. それ以外の手番の切り替わり・決着は endOk。4. 10T（MAX_TURNS）の B 手番は手番交代せず決着して終わる。
  //   5. 決着後は観測18項目を何も変えない（P5-11）。
  pure def transitionOk(
    k: F5Static, b: F5Snapshot, aTurn: int, aActive: PlayerId, aPhase: Phase, aSlots: int, aMaxSlots: int, aStatus: GameStatus,
    aWinner: Winner, aReason: VictoryReason, aUnits: UnitId -> F5Unit, aTiles: TileId -> F5Tile, aTr: PlayerId -> int,
    aSc: PlayerId -> int, aRu: PlayerId -> int, aConn: PlayerId -> Set[TileId], aDf: PlayerId -> int, aVp: VpState,
    aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int, aHp: UnitId -> int, aPos: UnitId -> TileId, aDep: UnitId -> bool,
    aFresh: UnitId -> bool, aOwner: TileId -> Owner, aTraffic: TileId -> int, aHarvest: TileId -> bool, aRuinsMap: TileId -> bool,
    aEco: TileId -> bool, aSci: TileId -> bool, aDef: TileId -> bool, aFac: TileId -> int
  ): bool = {
    val inTurn = and { b.status == Playing, aStatus == Playing, aTurn == b.turn, aActive == b.activePlayer }
    and {
      inTurn implies inTurnOk(k, b, aSlots, aMaxSlots, aUnits, aTiles, aTr, aSc, aRu, aTechs, aFirst, aHp, aDep, aOwner, aTraffic,
        aHarvest, aRuinsMap, aEco, aSci, aDef, aFac, aPos),
      (b.status == Playing and not(inTurn)) implies
        (if (aStatus == Finished and aTechs != b.techs)
          scienceFinishOk(k, b, aTurn, aActive, aWinner, aReason, aTiles, aTr, aSc, aTechs, aFirst, aHp, aPos)
        else
          endOk(k, b, aTurn, aActive, aStatus, aReason, aSlots, aMaxSlots, aTr, aSc, aRu, aConn, aTechs, aFirst, aFresh, aOwner,
            aTraffic, aHarvest, aRuinsMap, aEco, aSci, aDef)),
      (b.status == Playing and b.activePlayer == "B" and b.turn >= k.maxTurns) implies aActive == "B",
      b.status == Finished implies and {
        aTurn == b.turn, aActive == b.activePlayer, aPhase == b.phase, aSlots == b.remainingSlots, aMaxSlots == b.maxSlotsThisTurn,
        aStatus == b.status, aWinner == b.winner, aReason == b.victoryReason, aUnits == b.units, aTiles == b.tiles,
        aTr == b.treasury, aSc == b.science, aRu == b.exploredRuinsCount, aConn == b.connectedTiles, aDf == b.defeatedEnemyCount,
        aVp == b.vpBreakdown, aTechs == b.techs, aFirst == b.techFirstUnlockedTurn,
      },
    }
  }

  // ===== 霧の時相性質（遷移後の値は写像で受け取り、視界を計算し直して比べる。要約・履歴は使わない） =====

  val movedMap: UnitId -> bool = UNIT_IDS.mapBy(id => units.get(id).hasMovedThisTurn)
  val visitedMap: UnitId -> Set[TileId] = UNIT_IDS.mapBy(id => units.get(id).visitedThisTurn)
  val obsVisMap: PlayerId -> (TileId -> Visibility) = PLAYERS.mapBy(p => G.tiles.mapBy(t => observation.get(p).tiles.get(t).visibility))
  val obsSeenMap: PlayerId -> (UnitId -> bool) = PLAYERS.mapBy(p => UNIT_IDS.mapBy(id => observation.get(p).units.get(id).seen))
  val obsPosMap: PlayerId -> (UnitId -> TileId) = PLAYERS.mapBy(p => UNIT_IDS.mapBy(id => observation.get(p).units.get(id).pos))
  val obsHpMap: PlayerId -> (UnitId -> int) = PLAYERS.mapBy(p => UNIT_IDS.mapBy(id => observation.get(p).units.get(id).hp))
  val obsShownMap: PlayerId -> (PlayerId -> bool) = PLAYERS.mapBy(p => PLAYERS.mapBy(q => observation.get(p).economy.get(q).shown))

  // 1つの遷移の霧の検査（propF6Transitions の霧の部分）。b は遷移前の観測18項目、bEx・bSn・bOb は遷移前の霧。
  //   1. P6-03 探索単調性: explored は減らず、遷移後の explored はちょうど「遷移前の explored ∪ 遷移後の visibleTiles」。
  //   2. スナップショット: キーは explored と一致し、遷移後の Visible のマスは真の値、遷移後に Visible でない探索済みマスは
  //      遷移前のスナップショットのまま（再暗転マスは再視認まで変わらない＝視界外の敵の占領・建設を漏らさない）。
  //   3. 観測の可視性・部隊・経済の公開は、遷移後の値から計算し直した visibleTiles・unitSightTiles・決着と一致する。
  //   4. 非干渉（P6-06）: 進行中のまま、p の visibleTiles とその上のマス、p の部隊と p から見える（遷移の前か後に unitSightTiles 上の）部隊、
  //      p の経済（霧なしなら相手の経済も）、p の explored が変わらなければ、observe(p) は1ビットも変わらない
  //      （視界外・1歩外の外での敵の移動・占領・建設・徴兵と、相手の経済・研究・解禁は observe(p) に漏れない）。
  //   5. P6-08 決着後は霧・観測を変えない。
  pure def fogTransitionOk(
    k: F5Static, fog: bool, b: F5Snapshot, bEx: PlayerId -> Set[TileId], bSn: PlayerId -> (TileId -> F6TileSnapshot),
    bOb: PlayerId -> F6Observation, aStatus: GameStatus, aTiles: TileId -> F5Tile, aTr: PlayerId -> int, aSc: PlayerId -> int,
    aRu: PlayerId -> int, aConn: PlayerId -> Set[TileId], aPos: UnitId -> TileId, aHp: UnitId -> int, aMoved: UnitId -> bool,
    aVisited: UnitId -> Set[TileId], aOwner: TileId -> Owner, aEx: PlayerId -> Set[TileId],
    aSn: PlayerId -> (TileId -> F6TileSnapshot), aOb: PlayerId -> F6Observation, aObsVis: PlayerId -> (TileId -> Visibility),
    aObsSeen: PlayerId -> (UnitId -> bool), aObsPos: PlayerId -> (UnitId -> TileId), aObsHp: PlayerId -> (UnitId -> int),
    aObsShown: PlayerId -> (PlayerId -> bool)
  ): bool = {
    val aFinished = aStatus == Finished
    PLAYERS.forall(p => {
      val bVis = visibleTilesOf(k.g, k.lands, b.tiles, b.units, b.status, p, fog)
      val aVis = visibleFromMaps(k.g, k.lands, aOwner, aPos, aMoved, aVisited, aFinished, fog, false, p)
      val bSight = unitSightOf(k.g, bVis)
      val aSight = unitSightOf(k.g, aVis)
      val viewSame = and {
        b.status == Playing,
        aStatus == Playing,
        aVis == bVis,
        aVis.forall(t => aTiles.get(t) == b.tiles.get(t)),
        UNIT_IDS.forall(id => (playerOf(id) == p or bSight.contains(snapPosOf(b, id)) or aSight.contains(aPos.get(id))) implies
          and { aPos.get(id) == snapPosOf(b, id), aHp.get(id) == b.units.get(id).hp }),
        PLAYERS.forall(q => (q == p or not(fog)) implies and {
          aTr.get(q) == b.treasury.get(q), aSc.get(q) == b.science.get(q), aRu.get(q) == b.exploredRuinsCount.get(q),
          aConn.get(q) == b.connectedTiles.get(q),
        }),
        aEx.get(p) == bEx.get(p),
      }
      and {
        bEx.get(p).subseteq(aEx.get(p)),
        aEx.get(p) == bEx.get(p).union(aVis),
        aSn.get(p).keys() == aEx.get(p),
        aVis.forall(t => aSn.get(p).get(t) == aTiles.get(t)),
        bEx.get(p).exclude(aVis).forall(t => aSn.get(p).get(t) == bSn.get(p).get(t)),
        k.g.tiles.forall(t => aObsVis.get(p).get(t) ==
          (if (aVis.contains(t)) Visible else if (aEx.get(p).contains(t)) Explored else Unexplored)),
        UNIT_IDS.forall(id => {
          val see = and { aPos.get(id) != OFF_BOARD, playerOf(id) == p or aSight.contains(aPos.get(id)) }
          and {
            aObsSeen.get(p).get(id) == see,
            see implies and { aObsPos.get(p).get(id) == aPos.get(id), aObsHp.get(p).get(id) == aHp.get(id) },
          }
        }),
        PLAYERS.forall(q => aObsShown.get(p).get(q) == (q == p or not(fog) or aFinished)),
        viewSame implies aOb.get(p) == bOb.get(p),
        b.status == Finished implies and { aEx.get(p) == bEx.get(p), aSn.get(p) == bSn.get(p), aOb.get(p) == bOb.get(p) },
      }
    })
  }

  // F5 の遷移規則（transitionOk）と霧の検査（fogTransitionOk）を、生の前後状態だけで判定する。
  temporal propF6Transitions = always(orKeep(and {
    transitionOk(K, currentSnapshot,
      next(turn), next(activePlayer), next(phase), next(remainingSlots), next(maxSlotsThisTurn), next(status), next(winner),
      next(victoryReason), next(units), next(tiles), next(treasury), next(science), next(exploredRuinsCount), next(connectedTiles),
      next(defeatedEnemyCount), next(vpBreakdown), next(techs), next(techFirstUnlockedTurn), next(hpMap), next(posMap),
      next(deployedMap), next(freshMap), next(ownerMap), next(trafficMap), next(harvestMap), next(ruinsMap), next(ecoMap),
      next(sciMap), next(defMap), next(facMap)),
    fogTransitionOk(K, FOG_ENABLED, currentSnapshot, explored, snapshots, observation, next(status), next(tiles), next(treasury),
      next(science), next(exploredRuinsCount), next(connectedTiles), next(posMap), next(hpMap), next(movedMap), next(visitedMap),
      next(ownerMap), next(explored), next(snapshots), next(observation), next(obsVisMap), next(obsSeenMap), next(obsPosMap),
      next(obsHpMap), next(obsShownMap)),
  }, vars))
}

// MBT・シミュレーション用（TLC の全探索はしない）: 2×6・3ターン・全6部隊・全操作（徴兵・全4技術・追加研究・会心・ファンブル）・霧あり。
// quint run --mbt のトレース生成（formal:simulate:f6・M5a-T03）と、霧の規則の run テストの大半はこのインスタンスで行う。
module f6_mbt {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true,
    ALLOW_FUMBLE = true, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = NoBug,
  ).*

  def visOf(p: PlayerId, t: TileId): Visibility = observation.get(p).tiles.get(t).visibility
  def seenBy(p: PlayerId, id: UnitId): bool = observation.get(p).units.get(id).seen

  // 規則の単体: 初期の視界（A の領有 0・1 と部隊 A0@0・A1@1 → 0・1・2・6・7）と1歩外（3・8 を足す）。霧なしは全マス。
  run visibilityRulesTest = {
    val g = BOARD_2X6_F5.graph
    val us = initialF5Units(BOARD_2X6_F5)
    val ts = initialF5Tiles(BOARD_2X6_F5)
    val lands = g.tiles.filter(t => isPassable(g, t))
    all {
      assert(visibleTilesOf(g, lands, ts, us, Playing, "A", true) == Set(0, 1, 2, 6, 7)),
      assert(visibleTilesOf(g, lands, ts, us, Playing, "B", true) == Set(4, 5, 9, 10, 11)),
      assert(unitSightOf(g, Set(0, 1, 2, 6, 7)) == Set(0, 1, 2, 3, 6, 7, 8)),
      assert(visibleTilesOf(g, lands, ts, us, Playing, "A", false) == g.tiles),
      assert(visibleTilesOf(g, lands, ts, us, Finished, "A", true) == g.tiles),
      // A1 が 1→7→8 と移動中: 通過マス 1・7・8 自身だけが加わり、8 の周囲（3・9）は開かない。
      assert(visibleTilesOf(g, lands, ts,
        us.set("A1", { ...us.get("A1"), pos: 8, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: Set(1, 7, 8) }),
        Playing, "A", true) == Set(0, 1, 2, 6, 7, 8)),
      // 負例の規則（passReveals）は 8 の周囲まで開けてしまう。
      assert(visibleFromMaps(g, lands, ts.keys().mapBy(t => ts.get(t).owner), unitPosMap(us).set("A1", 8),
        UNIT_IDS.mapBy(id => id == "A1"), UNIT_IDS.mapBy(id => if (id == "A1") Set(1, 7, 8) else Set()), false, true, true, "A")
        == Set(0, 1, 2, 3, 6, 7, 8, 9)),
    }
  }

  // 初期の霧（M5a-04）: 両首都と初期視界が探索済み。相手首都 11 は Explored（初期スナップショット）、3 は Unexplored。
  // 1歩外の外の敵（B0@11・B1@10）は見えず、相手の経済は秘匿、自分の経済は公開。
  run initialFogTest = init.expect(and {
    explored == Map("A" -> Set(0, 1, 2, 6, 7, 11), "B" -> Set(0, 4, 5, 9, 10, 11)),
    visOf("A", 11) == Explored, visOf("A", 0) == Visible, visOf("A", 3) == Unexplored,
    observation.get("A").tiles.get(3).tile == HIDDEN_TILE,
    snapshots.get("A").get(11) == tiles.get(11),
    not(seenBy("A", "B0")), not(seenBy("A", "B1")), seenBy("A", "A1"),
    observation.get("A").economy.get("B") == HIDDEN_ECONOMY, observation.get("A").economy.get("A").shown,
    observation.get("A").vp == NoVp,
    allInvariants,
  })

  // 通過非周囲公開（R-FOG-01）: 1→7→8 の移動中、新しく晴れるのは 8 自身だけで 3・9 は Unexplored。手番終了で 8 の周囲が開く。
  run passThenEndTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8))
      .expect(and { visOf("A", 8) == Visible, visOf("A", 3) == Unexplored, visOf("A", 9) == Unexplored, allInvariants })
      .then(EndPlayerTurn)
      .expect(and { visOf("A", 3) == Visible, visOf("A", 9) == Visible, explored.get("A").contains(3), allInvariants })

  // 再暗転（D-10）: A が 8 を領有した後に手放し、B1 が 8 を占領する。A の 8 は Explored のまま旧所有者 A のスナップショットを保ち、
  // A1 が 7 に戻って手番を終えると最新（所有者 B）へ更新される。
  run redarkenTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 8)).then(EndPlayerTurn)
      .expect(and {
        tiles.get(8).owner == Some("B"), visOf("A", 8) == Explored, observation.get("A").tiles.get(8).tile.owner == Some("A"),
        seenBy("A", "B1"), allInvariants,
      })
      .then(stepMoveWith("A1", 7)).expect(and { visOf("A", 8) == Explored, allInvariants })
      .then(EndPlayerTurn)
      .expect(and { visOf("A", 8) == Visible, observation.get("A").tiles.get(8).tile.owner == Some("B"), allInvariants })

  // 1歩外の敵視認: B1 が 10→4→3 に来ると、A は未探索の 3 の上の B1 を見る（タイルは伏せたまま）。丘 1 の A1 は距離2の B1 を撃てる。
  // B1 が 4 へ離れると見えなくなる。
  run unitSightTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).expect(not(seenBy("A", "B1")))
      .then(stepMoveWith("B1", 3))
      .expect(and { seenBy("A", "B1"), visOf("A", 3) == Unexplored, observation.get("A").units.get("B1").pos == 3, allInvariants })
      .then(EndPlayerTurn).then(rangedAttackWith("A1", 3))
      .expect(and { observation.get("A").units.get("B1").hp == 1, allInvariants })
      .then(EndPlayerTurn).then(stepMoveWith("B1", 4))
      .expect(and { not(seenBy("A", "B1")), observation.get("A").units.get("B1") == HIDDEN_UNIT, allInvariants })

  // 経済の秘匿: B の追加研究と技術の解禁（首都 11 の自動防衛を含む）の間、A の観測は1ビットも変わらない。
  run economyHiddenTest = {
    init.then(EndPlayerTurn).expect(observation.get("A").economy.get("B") == HIDDEN_ECONOMY)
      .then(researchWith(false)).expect(and { treasury.get("B") == 0, observation.get("A").economy.get("B") == HIDDEN_ECONOMY, allInvariants })
      .then(unlockWith("Combat"))
      .expect(and { tiles.get(11).defenseFacility, not(observation.get("A").tiles.get(11).tile.defenseFacility), allInvariants })
  }

  // 決着時の全公開: A が先行2系統 → 中世で科学勝利。両勢力の全マスが Visible、両勢力の経済と VP・全部隊が観測に入る。
  run finishRevealTest =
    init.then(researchWith(false)).then(unlockWith("Combat")).then(unlockWith("Navigation")).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(researchWith(false)).then(unlockWith("Medieval"))
      .expect(and {
        status == Finished, victoryReason == ScienceVictory, PLAYERS.forall(p => G.tiles.forall(t => visOf(p, t) == Visible)),
        observation.get("A").economy.get("B").shown, observation.get("B").economy.get("A").shown, seenBy("A", "B0"),
        observation.get("A").vp == vpBreakdown, vpBreakdown != NoVp, allInvariants,
      })
      .then(stayFinished).expect(allInvariants)

  // 3T の正式 VP 決着（何もしない）でも全公開する。
  run turnLimitRevealTest =
    init.then(6.reps(_ => EndPlayerTurn))
      .expect(and { status == Finished, explored == PLAYERS.mapBy(p => G.tiles), allInvariants })
}

// ===== TLC 全探索のインスタンス（目的別に分けて、それぞれ数十秒〜数分で全到達状態を網羅する。ADR-M4a-01 と同じ方針） =====

// 2ターン・A1/B1・移動と近接だけ（技術・徴兵・追加研究なし・会心なし）。通過非周囲公開・手番終了での周囲公開・1歩外の敵視認・
// 近接の撃破進入（通過マスとして晴れる）・2T の VP 決着の全公開を網羅する。
module f6_fog_move {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = NoBug,
  ).*

  run turnLimitTest = init.then(4.reps(_ => EndPlayerTurn)).expect(and { status == Finished, allInvariants })
}

// 3ターン・A1/B1・移動と近接だけ。領有を奪われた自領の再暗転・視界外の敵の占領を伏せたスナップショット・再接近での更新（W6-02 の経路）を網羅する。
module f6_fog_redark {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = false, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = NoBug,
  ).*

  run turnLimitTest = init.then(6.reps(_ => EndPlayerTurn)).expect(and { status == Finished, allInvariants })
}

// 2ターン・A1/B1・戦闘技術だけ（両勢力が解禁可）・会心なし。長距離攻撃の対象（距離2）と1歩外の視認、視界外の首都の自動防衛
// （戦闘技術の解禁）が相手のスナップショットに漏れないこと、長距離反撃を網羅する。
module f6_fog_ranged {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = PLAYERS,
    UNLOCKABLE = Set("Combat"), RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP,
    ALLOW_CRIT = false, ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = NoBug,
  ).*

  run rangedVisibleTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).expect(and { units.get("B1").hp == 1, observation.get("A").units.get("B1").hp == 1, allInvariants })
}

// 2ターン・部隊の操作なし・全4技術（両勢力が解禁可）・B の追加研究（ファンブルなし）。
// 相手の科学・技術の変化が観測に漏れないこと（秘匿・非干渉）と、中世の科学勝利・2T の VP 決着での全公開を網羅する。
// ADR-M5a-01: 徴兵・両勢力の追加研究まで入れた組合せは 12 分を超えても収束しなかったので、徴兵を f6_fog_misfire へ分け、
// 追加研究は B だけに絞る（複合の組合せは f6_mbt の quint run --mbt と M5a-T03 で担保する）。
module f6_fog_economy {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set(), RECRUITERS = Set(), UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = Set("B"), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = NoBug,
  ).*

  run researchHiddenTest =
    init.then(EndPlayerTurn).then(researchWith(false))
      .expect(and { lastAction.kind == AdditionalResearchAction, observation.get("A").economy.get("B") == HIDDEN_ECONOMY, allInvariants })
}

// 2ターン・部隊の操作なし・両勢力の徴兵（部隊が首都と隣接をふさぐので不発）・解禁と追加研究なし（ADR-M5a-01 で f6_fog_economy から分割）。
// 徴兵の不発で資金が動いても、相手の経済が観測に漏れないこと（秘匿）を全探索する。
module f6_fog_misfire {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set(), RECRUITERS = PLAYERS, UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = NoBug,
  ).*

  run misfireHiddenTest =
    init.then(EndPlayerTurn).then(Recruit)
      .expect(and { treasury.get("B") == 4 + 2, observation.get("A").economy.get("B") == HIDDEN_ECONOMY, allInvariants })
}

// 2ターン・A1/B1・戦闘技術・霧なし（FOG_ENABLED = false、M4b 互換の比較インスタンス）。全マス Visible・秘匿なしの境界を網羅する。
module f6_no_fog {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = PLAYERS,
    UNLOCKABLE = Set("Combat"), RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP,
    ALLOW_CRIT = false, ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = false, FOG_BUG = NoBug,
  ).*

  run noFogTest = init.expect(and {
    PLAYERS.forall(p => G.tiles.forall(t => observation.get(p).tiles.get(t).visibility == Visible)),
    explored == PLAYERS.mapBy(p => G.tiles), observation.get("A").units.get("B0").seen, observation.get("A").economy.get("B").shown,
    allInvariants,
  })
}

// ===== 負例専用（FOG_BUG を1つずつ入れた機械。TLC は --step=stepFog… でこの別名を遷移関係にする） =====
// 設定はどれも f6_fog_move と同じ（2ターン・A1/B1・移動と近接）。

// 通過中に周囲1マスまで開けてしまう → invF6_P04（と P6-01）・propF6Transitions。
module f6_neg_pass_reveals {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = PassRevealsNeighbors,
  ).*

  action stepFogPassRevealsNeighbors = step

  run passRevealIsRejectedTest =
    init.then(stepMoveWith("A1", 7))
      .expect(and { observation.get("A").tiles.get(8).visibility == Visible, not(invF6_P04_PassNoReveal), not(invF6_P01_Visibility) })
}

// 再暗転マスのスナップショットが視界外の変化を即時に漏らす → 1状態の不変条件では見えない（漏れた値も「ありうる値」）。
// propF6Transitions（遷移前後のスナップショットの比較と観測の非干渉）だけが検出する。
module f6_neg_leaks_snapshot {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = LeaksSnapshot,
  ).*

  action stepFogLeaksSnapshot = step

  // A の手番終了で A 首都 0 が収穫済みになる。B から 0 は Explored（視界外）なのに、B のスナップショットへ漏れる。不変条件は通る。
  run snapshotLeakPassesInvariantsTest =
    init.then(EndPlayerTurn)
      .expect(and {
        tiles.get(0).harvestedThisTurn, observation.get("B").tiles.get(0).visibility == Explored,
        snapshots.get("B").get(0).harvestedThisTurn, allInvariants,
      })
}

// 1歩外より遠い未視認の敵を観測に載せる → invF6_P05・propF6Transitions。
module f6_neg_leaks_hidden_unit {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = LeaksHiddenUnit,
  ).*

  action stepFogLeaksHiddenUnit = step

  // 壊れたステップだけが漏らす（初期状態は正しい）。TLC の反例が深さ2になり、状態数の行が出る（初期状態での違反は統計行を出さない）。
  run hiddenUnitLeakIsRejectedTest =
    init.expect(and { not(observation.get("A").units.get("B0").seen), invF6_P05_UnitSight })
      .then(EndPlayerTurn).expect(and { observation.get("A").units.get("B0").seen, not(invF6_P05_UnitSight) })
}

// 進行中に相手の経済を観測に載せる → invF6_P06・propF6Transitions。
module f6_neg_leaks_economy {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = LeaksEconomy,
  ).*

  action stepFogLeaksEconomy = step

  // 壊れたステップだけが漏らす（初期状態は正しい。理由は f6_neg_leaks_hidden_unit と同じ）。
  run economyLeakIsRejectedTest =
    init.expect(and { not(observation.get("A").economy.get("B").shown), invF6_P06_Secrecy })
      .then(EndPlayerTurn).expect(and { observation.get("A").economy.get("B").shown, not(invF6_P06_Secrecy) })
}

// 決着しても霧を全公開しない → invF6_P08（と P6-01・P6-06）・propF6Transitions。
module f6_neg_stays_hidden {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f6_types.*
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = StaysHiddenAfterFinish,
  ).*

  action stepFogStaysHiddenAfterFinish = step

  run staysHiddenIsRejectedTest =
    init.then(4.reps(_ => EndPlayerTurn)).expect(and { status == Finished, not(invF6_P08_FinishedReveal) })
}
