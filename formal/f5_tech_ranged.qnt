// M4b F5: 3系統＋中世の技術ツリー（UnlockTech・行動枠0・科学即時消費）・技術伝播（世界初解禁から2ターン後の手番開始時、中世は対象外）・
// 追加研究（行動枠1＋資金、通常／半減ファンブルの非決定選択）・科学勝利（中世の解禁で即時決着）・長距離攻撃と防衛施設の長距離反撃・
// 戦闘技術による防衛施設の建設解禁と首都の自動防衛・航海技術による海マス進入と航路化・内政技術による施設の安定生産 +1・技術 VP を、
// F4（交互逐次ターン・移動・近接・撃破進入・道路・補給接続・7地形・地形バフ・施設3種・徴兵と不発・行動枠拡張・科学基礎・近接クリティカル・
// 拡張 VP）に統合したモデル（docs/decisions/decision-log.md §9 の M4b-01〜M4b-06、docs/m4b-tech-ranged-plan.md）。
//
// 既存の M1〜M4a の .qnt（f0〜f4・poc・toolchain-smoke）は import しない。部隊・タイルの型は F4 と同じだが、観測項目に技術（techs・
// techFirstUnlockedTurn）が増え、盤面（山と航海可能な海を持つ BOARD_2X6_F5）と規則が変わるため、このファイルで独立に定義する
// （F4 以前のハッシュは不変）。
//
// 1 Quintステップ = 1つの操作（StepMove / MeleeAttack / RangedAttack / BuildFacility / Recruit / UnlockTech / AdditionalResearch /
// EndPlayerTurn / 決着後の stayFinished）。観測18項目は M4b の TS コアの EngineState と1対1に対応させる（M4b-T03 の MBT で全項目を比べる）。
// quint run --mbt の mbt::actionTaken は操作の種別、mbt::nondetPicks はその引数（部隊 id・行き先 dst・攻撃先 target・クリティカル crit・
// 施設 kind・技術 tech・ファンブル fumble）を一意に記録する（手番終了の精算・伝播と徴兵の出現マスは決定的）。
//
// ADR-M3-01 と同じく、F5 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない。Apalache は型検査と TLA+ 変換だけに使い、
// 全状態網羅・負例・Witness は TLC（tlc2.TLC、scripts/formal-checks.mjs 経由で直列）で行う。
// F4 と同じく遷移前の写し（pre*）は要約に持たない。遷移の正しさは、生の前後状態（観測18項目の写し）だけを比べる時相性質
// propF5Transitions で検査する。近接・長距離の先制ダメージ式と反撃だけは、要約に残す攻撃前の最小限の値（攻撃側の部隊・防衛側の HP・
// 目標の防衛施設）から不変条件 P5-08 が独立に計算し直す（致死反撃の攻撃側消滅は P5-08 と propF5Transitions の両方で検査する）。
//
// EndPlayerTurn の解決順序（F4 の①〜⑧に M4b を加えたもの）:
//   ① 領有確定＋先着ボーナス（地形基礎のみ C-03）＋遺跡の初回探索＋防衛施設の占領破壊（海・山は領有しない）
//   → ② 両勢力の補給接続の再計算（中立の航路・道路は通れる）→ ③ 首都陥落（決着ならここで終了）
//   → ④ 安定生産（施設込み。内政技術があれば経済・科学施設に +domesticFacilityBonus）→ ⑤ 接続自国領での自動回復
//   → ⑥ 経済勝利 → ⑦ B 手番かつ turn >= MAX_TURNS なら正式 VP 決着（技術数 × vpPerTech を含む）
//   → ⑧ 未決着なら手番交代（次の勢力の行動枠上限を固定 D-05、B の後は turn + 1 と収穫済みの解除、次の勢力の newlyRecruited 解除、
//      次の勢力の手番開始の技術伝播: 先行3系統のうち未解禁で、世界初解禁ターン T0 があり、次の手番のターン >= T0 + 2 のもの。
//      戦闘技術が伝播し、その勢力の首都が自領かつ防衛施設がなければ防衛施設を自動付与する。中世技術は伝播しない）。
//
// モジュール:
//   f5_types            型・定数・盤面 BOARD_2X6_F5・設定（F5_MODEL_CONFIG・F5_M4B_DEFAULT_CONFIG）
//   f5_rules            状態を持たない規則（移動・海進入・戦闘ダメージ・長距離の射程・補給・BFS・閉包・徴兵・精算・伝播・VP）
//   f5_machine          状態機械・不変条件 P5-01〜P5-11・時相性質 propF5Transitions と P5-12・負例専用の壊れた遷移
//   f5_mbt              3ターン・全6部隊・全操作（MBT・シミュレーション・規則の run テスト。TLC 全探索はしない）
//   f5_ranged_combat    2ターン・A1/B1・戦闘技術（長距離・防衛反撃・山越し・致死反撃・防衛施設の建設解禁）（TLC 全探索）
//   f5_tech_spread      3ターン・操作なし・全4技術と追加研究（解禁・伝播・ファンブル・中世の科学勝利）（TLC 全探索）
//   f5_domestic         2ターン・A0/A1・内政技術（経済・科学施設の +1）（TLC 全探索）
//   f5_navigation       2ターン・A0/A1・航海技術（海進入・航路化）（TLC 全探索）
//   f5_medieval_victory 2ターン・操作なし・全4技術と追加研究（先行2系統 → 中世の即時科学勝利）（TLC 全探索）
//   f5_ten_turns        10ターン・部隊の操作なし・戦闘技術の解禁と伝播・要約なし・通行回数の頭打ち（TLC 全探索と weakFair 時相）
//   Witness は formal/witnesses/f5_witnesses.qnt（TRACK_HISTORY = true）が同じ機械を使う。

module f5_types {
  type PlayerId = str
  type UnitId = str
  type TileId = int
  // 技術 ID（M4b-01。TS の TechId と同じ文字列 "Combat" | "Navigation" | "Domestic" | "Medieval"）。
  type TechId = str

  type Terrain = Land | Sea | Mountain
  // 陸マスの地形（海・山のマスは Plain を置く。規則は陸マスにだけ地形を参照する）。
  type Feature = Plain | Forest | Hill | Resource | Ruins
  type Owner = None | Some(PlayerId)

  type Phase = PlayerTurn | GameOver
  type GameStatus = Playing | Finished
  type Winner = NoWinner | WinnerA | WinnerB | Draw
  // 決着の理由（TS の VictoryReason と1対1: NoReason = "None"、DrawResult = "Draw"、ScienceVictory を M4b で追加）。
  type VictoryReason = NoReason | CapitalFall | EconomicVictory | VpVictory | ScienceVictory | DrawResult

  type FacilityKind = NoFacility | EconomicFacility | ScienceFacility | DefenseFacility
  type RecruitOutcome = NoRecruit | RecruitPlaced | RecruitMisfired
  type ActionKind =
    | NoAction | StepMoveAction | MeleeAttackAction | RangedAttackAction | BuildFacilityAction | RecruitAction | UnlockTechAction
    | AdditionalResearchAction | EndPlayerTurnAction | StayFinishedAction

  // 部隊（F4 と同じ項目）。mp・actedThisTurn・hasMovedThisTurn・visitedThisTurn は手番中だけ意味を持ち、手番外と消滅後は最小値にそろえる。
  type F5Unit = {
    owner: PlayerId,
    pos: TileId,
    hp: int,
    mp: int,
    actedThisTurn: bool,
    hasMovedThisTurn: bool,
    visitedThisTurn: Set[TileId],
    stationedAtTurnStart: TileId,
    newlyRecruited: bool,
    deployed: bool,
  }

  // マス（F4 と同じ項目）。海マスの traffic / hasRoad は通行回数と航路（M4b-02 の航路化）を表す。
  type F5Tile = {
    owner: Owner,
    traffic: int,
    hasRoad: bool,
    harvestedThisTurn: bool,
    ruinsExplored: bool,
    economicFacility: bool,
    scienceFacility: bool,
    defenseFacility: bool,
  }

  // edges は無向辺を1方向だけ書く。
  type HexGraph = { tiles: Set[TileId], edges: Set[(TileId, TileId)], terrain: TileId -> Terrain, feature: TileId -> Feature }

  type F5Board = {
    rows: int,
    cols: int,
    graph: HexGraph,
    capitals: PlayerId -> TileId,
    territory: TileId -> Owner,
    placement: UnitId -> TileId,
  }

  // RuleConfig 相当（2倍整数スケール）。F4 の項目に M4b の技術・長距離の項目を加える（TS の RuleConfig との対応は
  // docs/handoffs/tasks/M4b-T01-report.md の換算表）。
  type F5Config = {
    slotsPerTurn: int,
    slotThresholds: Set[int],
    initialTreasury: int,
    initialScience: int,
    connectedIncome: int,
    enclaveIncome: int,
    firstArrivalIncome: int,
    healAmount: int,
    capitalScience: int,
    forestReduce: int,
    hillBonus: int,
    defenseReduce: int,
    critBonus: int,
    resFirstT: int,
    resConnT: int,
    resEncT: int,
    resFirstS: int,
    resConnS: int,
    resEncS: int,
    ruinsT: int,
    ruinsS: int,
    ecoCost: int,
    sciCost: int,
    defCost: int,
    ecoConn: int,
    ecoEnc: int,
    sciConn: int,
    sciEnc: int,
    recruitCost: int,
    misfireT: int,
    misfireS: int,
    vpConnected: int,
    vpEnclave: int,
    vpTreasury: int,
    vpDefeat: int,
    vpFacility: int,
    vpScience: int,
    vpRuins: int,
    economicTiles: int,
    economicTreasury: int,
    // ===== M4b =====
    techEnabled: bool,
    defenseRequiresCombatTech: bool,
    rangedRequiresCombatTech: bool,
    // 確認用「海へ進入可」トグル（true なら航海技術なしで海へ進入できる。既定 false）。
    seaPassable: bool,
    combatTechCost: int,
    navigationTechCost: int,
    domesticTechCost: int,
    medievalTechCost: int,
    medievalRequiredTechs: int,
    techSpreadDelayTurns: int,
    domesticFacilityBonus: int,
    additionalResearchCost: int,
    additionalResearchSuccessScience: int,
    additionalResearchFumbleScience: int,
    rangedAttackPower: int,
    rangedCounterPower: int,
    vpPerTech: int,
  }

  pure val INITIAL_HP = 4
  pure val ATK = 2
  pure val MOVE_LIMIT = 2
  pure val ROAD_THRESHOLD = 2
  pure val PLAYERS: Set[PlayerId] = Set("A", "B")
  // 1陣営3体（初期2体＋徴兵の予備1体、F4 と同じ）。
  pure val UNIT_IDS: Set[UnitId] = Set("A0", "A1", "A2", "B0", "B1", "B2")
  pure val MAX_UNITS_PER_PLAYER = 3
  pure val OFF_BOARD: TileId = -1
  pure val NO_UNIT: UnitId = "-"
  pure val NO_TRAFFIC_CAP = 0
  // 技術（M4b-01）。先行3系統（伝播の対象）と中世技術。
  pure val TECH_IDS: Set[TechId] = Set("Combat", "Navigation", "Domestic", "Medieval")
  pure val EARLY_TECHS: Set[TechId] = Set("Combat", "Navigation", "Domestic")
  pure val NO_TECH: TechId = "-"
  // 世界初解禁ターンが未設定（ターンは 1 から数える）。
  pure val NO_TURN = 0

  pure def playerOf(id: UnitId): PlayerId = if (Set("A0", "A1", "A2").contains(id)) "A" else "B"
  pure def opponent(p: PlayerId): PlayerId = if (p == "A") "B" else "A"
  pure def winnerOf(p: PlayerId): Winner = if (p == "A") WinnerA else WinnerB

  pure def tileOf(b: F5Board, r: int, c: int): TileId = r * b.cols + c

  // odd-r（奇数行が右へ半マスずれる）の6近傍。辺の一覧の検算用。
  pure def oddRNeighbors(b: F5Board, t: TileId): Set[TileId] = {
    val r = t / b.cols
    val c = t % b.cols
    val offsets =
      if (r % 2 == 0) Set((-1, -1), (-1, 0), (0, -1), (0, 1), (1, -1), (1, 0))
      else Set((-1, 0), (-1, 1), (0, -1), (0, 1), (1, 0), (1, 1))
    offsets
      .filter(((dr, dc)) => and { 0 <= r + dr, r + dr < b.rows, 0 <= c + dc, c + dc < b.cols })
      .map(((dr, dc)) => tileOf(b, r + dr, c + dc))
  }

  pure def isAdjacent(g: HexGraph, a: TileId, b: TileId): bool = g.edges.contains((a, b)) or g.edges.contains((b, a))
  pure def neighbors(g: HexGraph, t: TileId): Set[TileId] = g.tiles.filter(other => isAdjacent(g, t, other))
  // 陸マス（領有・施設・生産・徴兵・回復の対象）。
  pure def isPassable(g: HexGraph, t: TileId): bool = g.tiles.exists(tile => tile == t and g.terrain.get(tile) == Land)
  pure def isSeaTile(g: HexGraph, t: TileId): bool = g.tiles.exists(tile => tile == t and g.terrain.get(tile) == Sea)
  pure def isMountainTile(g: HexGraph, t: TileId): bool = g.tiles.exists(tile => tile == t and g.terrain.get(tile) == Mountain)

  // 2×6 の odd-r ヘクス盤面（M4b 形式モデル用。辺は BOARD_2X6_F4 と同じ）。180 度回転 t -> 11 - t で地形ごと自己同型。
  //   行0:  0A首都(資源)  1A(丘)  2山  3遺跡  4森  5海
  //   行1:     6海  7森  8遺跡  9山  10B(丘)  11B首都(資源)
  // 陸の道は 0-1-7-8-3-4-10-11 の一本（山 2・9 が中央をふさぐ）。山越し距離2: 1↔3（共通の隣接は山 2 だけ）と 10↔8（山 9 だけ）。
  // 丘 1・10 の部隊は手番開始から丘にいれば +1 で 3・8 を山越しに撃てる。海 6 は 0・1・7、海 5 は 4・10・11 に接する（航海技術で進入・航路化）。
  // A 首都 0 の陸の隣接は 1 だけなので、A0・A1 が 0・1 にいると徴兵の候補が全部埋まる（不発 D-09、F4 と同じ）。
  pure val BOARD_2X6_F5: F5Board = {
    rows: 2,
    cols: 6,
    graph: {
      tiles: 0.to(11),
      edges: Set(
        (0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (6, 7), (7, 8), (8, 9), (9, 10), (10, 11),
        (0, 6), (1, 6), (1, 7), (2, 7), (2, 8), (3, 8), (3, 9), (4, 9), (4, 10), (5, 10), (5, 11)
      ),
      terrain: Map(
        0 -> Land, 1 -> Land, 2 -> Mountain, 3 -> Land, 4 -> Land, 5 -> Sea,
        6 -> Sea, 7 -> Land, 8 -> Land, 9 -> Mountain, 10 -> Land, 11 -> Land
      ),
      feature: Map(
        0 -> Resource, 1 -> Hill, 2 -> Plain, 3 -> Ruins, 4 -> Forest, 5 -> Plain,
        6 -> Plain, 7 -> Forest, 8 -> Ruins, 9 -> Plain, 10 -> Hill, 11 -> Resource
      ),
    },
    capitals: Map("A" -> 0, "B" -> 11),
    territory: Map(
      0 -> Some("A"), 1 -> Some("A"), 2 -> None, 3 -> None, 4 -> None, 5 -> None,
      6 -> None, 7 -> None, 8 -> None, 9 -> None, 10 -> Some("B"), 11 -> Some("B")
    ),
    placement: Map("A0" -> 0, "A1" -> 1, "B0" -> 11, "B1" -> 10),
  }

  // M4b の既定値（docs/m4b-tech-ranged-plan.md §2 と M4a の DEFAULT_RULE_CONFIG）。形式モデルの検査には使わず、換算表と run テストの基準にする。
  pure val F5_M4B_DEFAULT_CONFIG: F5Config = {
    slotsPerTurn: 3, slotThresholds: Set(12, 24), initialTreasury: 0, initialScience: 0,
    connectedIncome: 2, enclaveIncome: 1, firstArrivalIncome: 1, healAmount: 1,
    capitalScience: 1, forestReduce: 1, hillBonus: 1, defenseReduce: 1, critBonus: 1,
    resFirstT: 1, resConnT: 2, resEncT: 1, resFirstS: 1, resConnS: 2, resEncS: 1, ruinsT: 4, ruinsS: 4,
    ecoCost: 6, sciCost: 6, defCost: 6, ecoConn: 2, ecoEnc: 1, sciConn: 2, sciEnc: 1,
    recruitCost: 8, misfireT: 2, misfireS: 2,
    vpConnected: 4, vpEnclave: 2, vpTreasury: 1, vpDefeat: 4, vpFacility: 3, vpScience: 1, vpRuins: 3,
    economicTiles: 8, economicTreasury: 36,
    techEnabled: true, defenseRequiresCombatTech: true, rangedRequiresCombatTech: true, seaPassable: false,
    combatTechCost: 6, navigationTechCost: 6, domesticTechCost: 6, medievalTechCost: 10, medievalRequiredTechs: 2,
    techSpreadDelayTurns: 2, domesticFacilityBonus: 1,
    additionalResearchCost: 4, additionalResearchSuccessScience: 4, additionalResearchFumbleScience: 2,
    rangedAttackPower: 2, rangedCounterPower: 2, vpPerTech: 5,
  }

  // 形式モデルの検査用の設定。M4b の既定値から、TLC の状態数と Witness の長さを抑えるために次だけを縮める（単価・配点・閾値の個数・
  // 比率・前提数・遅延ターン・追加研究の通常:半減 = 2:1・長距離の威力は既定値のまま）:
  //   F4_MODEL_CONFIG と同じ縮小（initialTreasury 0 → 4、施設3種 6 → 4、徴兵 8 → 4、行動枠の閾値 {12, 24} → {6, 12}、経済勝利 8/36 → 5/20）、
  //   initialScience 0 → 3（初手で先行技術1つに届く）、技術コスト 先行3系統 6 → 3・中世 10 → 5（6:10 = 3:5 の比を保つ）。
  pure val F5_MODEL_CONFIG: F5Config = {
    ...F5_M4B_DEFAULT_CONFIG,
    initialTreasury: 4, ecoCost: 4, sciCost: 4, defCost: 4, recruitCost: 4, slotThresholds: Set(6, 12),
    economicTiles: 5, economicTreasury: 20,
    initialScience: 3, combatTechCost: 3, navigationTechCost: 3, domesticTechCost: 3, medievalTechCost: 5,
  }
}

module f5_rules {
  import f5_types.*

  type VpRecord = {
    connectedTiles: int,
    enclaveTiles: int,
    treasury: int,
    defeatedEnemies: int,
    facilities: int,
    science: int,
    ruins: int,
    techs: int,
    total: int,
  }
  type VpState = NoVp | VpOf(PlayerId -> VpRecord)

  pure def isAlive(u: F5Unit): bool = u.hp > 0
  pure def isAt(u: F5Unit, t: TileId): bool = u.isAlive() and u.pos == t
  pure def isOccupied(us: UnitId -> F5Unit, t: TileId): bool = UNIT_IDS.exists(id => isAt(us.get(id), t))
  pure def isEnemyAt(us: UnitId -> F5Unit, p: PlayerId, id: UnitId, t: TileId): bool = us.get(id).owner != p and isAt(us.get(id), t)
  pure def hasEnemyAt(us: UnitId -> F5Unit, p: PlayerId, t: TileId): bool = UNIT_IDS.exists(id => isEnemyAt(us, p, id, t))

  // 消滅した部隊（盤上に出たことは残す）。
  pure def removed(u: F5Unit): F5Unit = {
    ...u, pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set(),
    stationedAtTurnStart: OFF_BOARD, newlyRecruited: false,
  }
  pure def isRemoved(u: F5Unit): bool =
    and { u.hp == 0, u.pos == OFF_BOARD, u.stationedAtTurnStart == OFF_BOARD, not(u.newlyRecruited), u.mp == 0, not(u.actedThisTurn) }

  pure def restUnit(u: F5Unit): F5Unit =
    if (u.isAlive()) { ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set() } else u

  pure def startUnit(u: F5Unit): F5Unit =
    if (u.isAlive()) {
      ...u, mp: MOVE_LIMIT, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set(u.pos),
      stationedAtTurnStart: u.pos, newlyRecruited: false,
    } else u

  pure def capTraffic(n: int, cap: int): int = if (cap > NO_TRAFFIC_CAP and n > cap) cap else n

  // 実際の進入だけが通行回数を +1 する（#7）。海マスも同じ（累計2回で航路、M4b-02）。
  pure def enteredF5(ts: TileId -> F5Tile, t: TileId, cap: int): TileId -> F5Tile = {
    val n = capTraffic(ts.get(t).traffic + 1, cap)
    ts.set(t, { ...ts.get(t), traffic: n, hasRoad: n >= ROAD_THRESHOLD })
  }

  // 勢力が進入できるマス: 陸、または航海技術を解禁済み（確認用トグル seaPassable なら技術なしでも）の海。山は不可。
  pure def canEnter(cfg: F5Config, g: HexGraph, owned: Set[TechId], t: TileId): bool =
    isPassable(g, t) or and { isSeaTile(g, t), cfg.seaPassable or owned.contains("Navigation") }

  pure def canCommand(us: UnitId -> F5Unit, active: PlayerId, remaining: int, id: UnitId): bool = and {
    us.get(id).owner == active,
    us.get(id).isAlive(),
    us.get(id).mp >= 1,
    us.get(id).actedThisTurn or remaining >= 1,
  }

  pure def slotsAfter(us: UnitId -> F5Unit, remaining: int, id: UnitId): int =
    if (us.get(id).actedThisTurn) remaining else remaining - 1

  // 歩く前（D-08・M4b-05）: 未行動・未移動・移動力満タン。
  pure def isReady(u: F5Unit): bool = and { u.isAlive(), not(u.actedThisTurn), not(u.hasMovedThisTurn), u.mp == MOVE_LIMIT }

  pure def canStepMove(
    cfg: F5Config, g: HexGraph, owned: Set[TechId], us: UnitId -> F5Unit, active: PlayerId, remaining: int, id: UnitId, dst: TileId
  ): bool = and {
    canCommand(us, active, remaining, id),
    isAdjacent(g, us.get(id).pos, dst),
    canEnter(cfg, g, owned, dst),
    not(isOccupied(us, dst)),
    not(us.get(id).visitedThisTurn.contains(dst)),
  }

  pure def movedUnit(u: F5Unit, dst: TileId): F5Unit = {
    ...u, pos: dst, mp: u.mp - 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: u.visitedThisTurn.union(Set(dst)),
  }

  // 近接攻撃: 撃破時に攻撃側が目標へ進入するので、目標マスへ進入できること（海の目標は航海技術、M4b-02 の海戦）。
  pure def canMeleeAttack(
    cfg: F5Config, g: HexGraph, owned: Set[TechId], us: UnitId -> F5Unit, active: PlayerId, remaining: int, id: UnitId, target: TileId
  ): bool = and {
    canCommand(us, active, remaining, id),
    isAdjacent(g, us.get(id).pos, target),
    hasEnemyAt(us, active, target),
    canEnter(cfg, g, owned, target),
  }

  // 長距離攻撃の射程（M4b-05）: グラフ最短距離ちょうど 2（山越し・海越し可）。adj は全マス（陸・海・山）の隣接表。
  pure def atRange2(adj: TileId -> Set[TileId], a: TileId, b: TileId): bool =
    and { a != b, not(adj.get(a).contains(b)), adj.get(a).exists(m => adj.get(m).contains(b)) }
  // 山越し: 距離2で、間の共通の隣接マスがすべて山。
  pure def overMountainOnly(g: HexGraph, adj: TileId -> Set[TileId], a: TileId, b: TileId): bool = {
    val mids = adj.get(a).intersect(adj.get(b))
    and { atRange2(adj, a, b), mids != Set(), mids.forall(m => isMountainTile(g, m)) }
  }

  pure def hillApplies(g: HexGraph, a: F5Unit): bool = g.feature.get(a.pos) == Hill and a.pos == a.stationedAtTurnStart
  pure def forestApplies(g: HexGraph, target: TileId): bool = g.feature.get(target) == Forest

  // 近接の先制（M4a-02・M4a-03・M4a-04）: ATK ＋ 丘 ＋ クリティカル − 森 − 防衛施設、最低 1。反撃は常に ATK。
  pure def firstStrikeDamage(cfg: F5Config, g: HexGraph, a: F5Unit, target: TileId, targetDefense: bool, crit: bool): int = {
    val raw = ATK + (if (hillApplies(g, a)) cfg.hillBonus else 0) + (if (crit) cfg.critBonus else 0)
      - (if (forestApplies(g, target)) cfg.forestReduce else 0) - (if (targetDefense) cfg.defenseReduce else 0)
    if (raw < 1) 1 else raw
  }

  // 長距離の先制（M4b-05）: rangedAttackPower ＋ 丘（手番開始時から） − 目標の森 − 目標の防衛施設、最低 1。クリティカルなし。
  pure def rangedDamage(cfg: F5Config, g: HexGraph, a: F5Unit, target: TileId, targetDefense: bool): int = {
    val raw = cfg.rangedAttackPower + (if (hillApplies(g, a)) cfg.hillBonus else 0)
      - (if (forestApplies(g, target)) cfg.forestReduce else 0) - (if (targetDefense) cfg.defenseReduce else 0)
    if (raw < 1) 1 else raw
  }

  // 防衛施設の長距離反撃（M4b-05）: rangedCounterPower − 攻撃側のマスの森 − 攻撃側のマスの防衛施設、最低 1。クリティカルなし。
  pure def rangedCounterDamage(cfg: F5Config, g: HexGraph, attackerDefense: bool, attackerPos: TileId): int = {
    val raw = cfg.rangedCounterPower - (if (forestApplies(g, attackerPos)) cfg.forestReduce else 0)
      - (if (attackerDefense) cfg.defenseReduce else 0)
    if (raw < 1) 1 else raw
  }

  pure def bonusSlots(cfg: F5Config, tr: int): int = cfg.slotThresholds.filter(th => tr >= th).size()
  pure def slotsFor(cfg: F5Config, tr: int): int = cfg.slotsPerTurn + bonusSlots(cfg, tr)

  pure def hasFacility(tl: F5Tile, k: FacilityKind): bool = match k {
    | EconomicFacility => tl.economicFacility
    | ScienceFacility => tl.scienceFacility
    | DefenseFacility => tl.defenseFacility
    | NoFacility => false
  }
  pure def withFacility(tl: F5Tile, k: FacilityKind): F5Tile = match k {
    | EconomicFacility => { ...tl, economicFacility: true }
    | ScienceFacility => { ...tl, scienceFacility: true }
    | DefenseFacility => { ...tl, defenseFacility: true }
    | NoFacility => tl
  }
  pure def facilityCost(cfg: F5Config, k: FacilityKind): int = match k {
    | EconomicFacility => cfg.ecoCost
    | ScienceFacility => cfg.sciCost
    | DefenseFacility => cfg.defCost
    | NoFacility => 0
  }
  pure def facilityCount(tl: F5Tile): int =
    (if (tl.economicFacility) 1 else 0) + (if (tl.scienceFacility) 1 else 0) + (if (tl.defenseFacility) 1 else 0)
  pure val FACILITY_KINDS: Set[FacilityKind] = Set(EconomicFacility, ScienceFacility, DefenseFacility)

  // 技術のコストと前提（M4b-01）。
  pure def techCost(cfg: F5Config, tech: TechId): int =
    if (tech == "Combat") cfg.combatTechCost
    else if (tech == "Navigation") cfg.navigationTechCost
    else if (tech == "Domestic") cfg.domesticTechCost
    else cfg.medievalTechCost
  pure def prereqCount(owned: Set[TechId]): int = owned.intersect(EARLY_TECHS).size()

  // 技術伝播（M4b-03）: 次の手番の勢力 q が未解禁で、世界初解禁ターンがあり、次の手番のターン nextTurn >= T0 + delay の先行技術。
  pure def spreadOf(cfg: F5Config, owned: Set[TechId], first: TechId -> int, nextTurn: int, delay: int): Set[TechId] =
    if (not(cfg.techEnabled)) Set()
    else EARLY_TECHS.filter(t => and { not(owned.contains(t)), first.get(t) != NO_TURN, nextTurn >= first.get(t) + delay })

  // 先着（M3-02・M4a-07・C-03）: 地形の基礎産出だけ。
  pure def firstTreasuryOf(cfg: F5Config, g: HexGraph, t: TileId): int =
    cfg.firstArrivalIncome + (if (g.feature.get(t) == Resource) cfg.resFirstT else 0)
  pure def firstScienceOf(cfg: F5Config, g: HexGraph, t: TileId): int = if (g.feature.get(t) == Resource) cfg.resFirstS else 0

  // 安定生産（M4a-04・M4a-07・M4b-02）: 内政技術があれば経済・科学施設の産出に domesticFacilityBonus を足す（接続・飛び地とも）。
  pure def stableTreasuryOf(cfg: F5Config, g: HexGraph, tl: F5Tile, t: TileId, conn: bool, domestic: bool): int =
    (if (conn) cfg.connectedIncome else cfg.enclaveIncome)
      + (if (g.feature.get(t) == Resource) { if (conn) cfg.resConnT else cfg.resEncT } else 0)
      + (if (tl.economicFacility) { (if (conn) cfg.ecoConn else cfg.ecoEnc) + (if (domestic) cfg.domesticFacilityBonus else 0) } else 0)
  pure def stableScienceOf(cfg: F5Config, g: HexGraph, tl: F5Tile, t: TileId, conn: bool, isCapital: bool, domestic: bool): int =
    (if (isCapital and conn) cfg.capitalScience else 0)
      + (if (g.feature.get(t) == Resource) { if (conn) cfg.resConnS else cfg.resEncS } else 0)
      + (if (tl.scienceFacility) { (if (conn) cfg.sciConn else cfg.sciEnc) + (if (domestic) cfg.domesticFacilityBonus else 0) } else 0)

  pure def adjacencyOf(g: HexGraph): TileId -> Set[TileId] = g.tiles.mapBy(t => neighbors(g, t))

  // M3-04 / C-01: 勢力 p の補給が通れるマス（敵の生存部隊がいない、かつ自領か中立の道路・航路）。
  pure def supplyPassable(ts: TileId -> F5Tile, us: UnitId -> F5Unit, p: PlayerId, t: TileId): bool = and {
    not(hasEnemyAt(us, p, t)),
    or { ts.get(t).owner == Some(p), and { ts.get(t).owner == None, ts.get(t).hasRoad } },
  }

  pure def bfsBy(adj: TileId -> Set[TileId], n: int, cap: TileId, pass: Set[TileId]): Set[TileId] = {
    val start = if (pass.contains(cap)) Set(cap) else Set()
    range(1, n).foldl(start, (reach, _) => reach.union(pass.filter(u => reach.exists(t => adj.get(t).contains(u)))))
  }

  pure def connectedOf(
    g: HexGraph, adj: TileId -> Set[TileId], caps: PlayerId -> TileId, ts: TileId -> F5Tile, us: UnitId -> F5Unit
  ): PlayerId -> Set[TileId] =
    PLAYERS.mapBy(p => bfsBy(adj, g.tiles.size(), caps.get(p), g.tiles.filter(t => supplyPassable(ts, us, p, t)))
      .filter(t => ts.get(t).owner == Some(p)))

  // P5-05 の独立な基準: 通れるマスの上の隣接関係の推移閉包（Warshall 法）。
  pure def closureByWarshall(tiles: Set[TileId], adj: TileId -> Set[TileId], pass: Set[TileId], cap: TileId): Set[TileId] = {
    val pairs = tuples(pass, pass)
    val rel0 = pairs.filter(((a, b)) => a == b or adj.get(a).contains(b))
    val rel = tiles.fold(rel0, (r, k) => r.union(pairs.filter(((i, j)) => r.contains((i, k)) and r.contains((k, j)))))
    pass.filter(t => rel.contains((cap, t)))
  }

  pure def minOf(s: Set[int]): int = s.fold(1000000, (m, x) => if (x < m) x else m)
  pure def sumOver(s: Set[TileId], f: TileId => int): int = s.fold(0, (acc, t) => acc + f(t))

  // 徴兵の出現候補（D-09 / M4a-05）。
  pure def recruitCandidates(
    g: HexGraph, caps: PlayerId -> TileId, ts: TileId -> F5Tile, us: UnitId -> F5Unit, conn: PlayerId -> Set[TileId], p: PlayerId
  ): Set[TileId] = {
    val cap = caps.get(p)
    g.tiles.filter(t => and {
      isPassable(g, t),
      ts.get(t).owner == Some(p),
      or { t == cap, and { isAdjacent(g, cap, t), conn.get(p).contains(t) } },
      not(isOccupied(us, t)),
    })
  }

  pure def recruitTileOf(caps: PlayerId -> TileId, p: PlayerId, cands: Set[TileId]): TileId =
    if (cands.contains(caps.get(p))) caps.get(p) else minOf(cands)

  pure def reserveOf(us: UnitId -> F5Unit, p: PlayerId): Set[UnitId] = UNIT_IDS.filter(id => playerOf(id) == p and not(us.get(id).deployed))

  pure def ownedLandOf(lands: Set[TileId], ts: TileId -> F5Tile, p: PlayerId): Set[TileId] = lands.filter(t => ts.get(t).owner == Some(p))
  pure def facilitiesOf(lands: Set[TileId], ts: TileId -> F5Tile, p: PlayerId): int = sumOver(ownedLandOf(lands, ts, p), t => facilityCount(ts.get(t)))

  // 10T VP（M4a-07・M4b-06）: 接続×4＋飛地×2＋資金×1＋撃破×4＋施設数×3＋科学×1＋遺跡探索×3＋解禁技術数×5。
  pure def vpRecordOf(
    cfg: F5Config, lands: Set[TileId], ts: TileId -> F5Tile, conn: PlayerId -> Set[TileId], tr: PlayerId -> int,
    sc: PlayerId -> int, ru: PlayerId -> int, df: PlayerId -> int, tc: PlayerId -> Set[TechId], p: PlayerId
  ): VpRecord = {
    val c = conn.get(p).size()
    val e = ownedLandOf(lands, ts, p).size() - c
    val r = {
      connectedTiles: cfg.vpConnected * c,
      enclaveTiles: cfg.vpEnclave * e,
      treasury: cfg.vpTreasury * tr.get(p),
      defeatedEnemies: cfg.vpDefeat * df.get(p),
      facilities: cfg.vpFacility * facilitiesOf(lands, ts, p),
      science: cfg.vpScience * sc.get(p),
      ruins: cfg.vpRuins * ru.get(p),
      techs: cfg.vpPerTech * tc.get(p).size(),
      total: 0,
    }
    { ...r, total: r.connectedTiles + r.enclaveTiles + r.treasury + r.defeatedEnemies + r.facilities + r.science + r.ruins + r.techs }
  }

  pure val ZERO_VP: VpRecord = {
    connectedTiles: 0, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, facilities: 0, science: 0, ruins: 0, techs: 0, total: 0,
  }

  pure def vpWinnerOf(vp: PlayerId -> VpRecord, conn: PlayerId -> Set[TileId], tr: PlayerId -> int): Winner = {
    val va = vp.get("A").total
    val vb = vp.get("B").total
    val ca = conn.get("A").size()
    val cb = conn.get("B").size()
    if (va > vb) WinnerA else if (vb > va) WinnerB
    else if (ca > cb) WinnerA else if (cb > ca) WinnerB
    else if (tr.get("A") > tr.get("B")) WinnerA else if (tr.get("B") > tr.get("A")) WinnerB
    else Draw
  }

  pure def capitalOutcome(b: F5Board, ts: TileId -> F5Tile): Winner = {
    val aFell = ts.get(b.capitals.get("A")).owner == Some("B")
    val bFell = ts.get(b.capitals.get("B")).owner == Some("A")
    if (aFell and bFell) Draw else if (bFell) WinnerA else if (aFell) WinnerB else NoWinner
  }

  pure def initialF5Tiles(b: F5Board): TileId -> F5Tile =
    b.graph.tiles.mapBy(t => {
      owner: b.territory.get(t), traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false,
      economicFacility: false, scienceFacility: false, defenseFacility: false,
    })

  pure def initialF5Units(b: F5Board): UnitId -> F5Unit = UNIT_IDS.mapBy(id =>
    if (b.placement.keys().contains(id)) {
      val u = {
        owner: playerOf(id), pos: b.placement.get(id), hp: INITIAL_HP, mp: 0, actedThisTurn: false, hasMovedThisTurn: false,
        visitedThisTurn: Set(), stationedAtTurnStart: b.placement.get(id), newlyRecruited: false, deployed: true,
      }
      if (playerOf(id) == "A") startUnit(u) else u
    } else {
      owner: playerOf(id), pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false,
      visitedThisTurn: Set(), stationedAtTurnStart: OFF_BOARD, newlyRecruited: false, deployed: false,
    })
}

module f5_machine {
  import f5_types.*
  import f5_rules.*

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
  // true なら Witness 用の履歴（history）を残す。false なら固定値（TLC 全探索用）。
  const TRACK_HISTORY: bool
  const TRAFFIC_CAP: int
  // true なら近接の先制でクリティカルの有無を非決定に選ぶ（M4a-02）。
  const ALLOW_CRIT: bool
  // true なら追加研究の通常（success）とファンブル（半減 fumble）を非決定に選ぶ（M4b-04。確率は TS の決定論 PRNG が担う）。
  const ALLOW_FUMBLE: bool
  const CFG: F5Config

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

  // 観測18項目のすべて（P5-11 の凍結と、時相性質 propF5Transitions の前後比較に使う）。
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

  // Witness 用の履歴（規則の判定には使わない）。
  type F5History = {
    // 戦闘技術の解禁で首都に防衛施設が自動付与された勢力。
    unlockGrant: Set[PlayerId],
    // 山越し（共通の隣接がすべて山）の長距離攻撃を、首都の自動防衛を得た後に行った勢力。
    mountainShot: Set[PlayerId],
    // 防衛施設のある目標への長距離攻撃で、目標が生き残り、攻撃側が長距離反撃を受けた。
    counterExchange: bool,
    // 追加研究の通常成功とファンブル。
    researchNormal: bool,
    researchFumble: bool,
    // 戦闘技術がないために、防衛施設の建設（歩く前の部隊が首都以外の自国陸マスにいて資金と行動枠がある）を拒否された状態を通った勢力。
    blockedDefense: Set[PlayerId],
    // 戦闘技術がないために、長距離攻撃（歩く前の部隊の距離2に敵がいて行動枠がある）を拒否された状態を通った勢力。
    blockedRanged: Set[PlayerId],
    // 拒否の後に、首都以外へ防衛施設を建設した勢力・長距離攻撃をした勢力。
    defenseAfterBlock: Set[PlayerId],
    rangedAfterBlock: Set[PlayerId],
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
  var history: F5History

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
  pure val EMPTY_HISTORY: F5History = {
    unlockGrant: Set(), mountainShot: Set(), counterExchange: false, researchNormal: false, researchFumble: false,
    blockedDefense: Set(), blockedRanged: Set(), defenseAfterBlock: Set(), rangedAfterBlock: Set(),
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
  def hist(h: F5History): F5History = if (TRACK_HISTORY) h else EMPTY_HISTORY

  // ---- Witness の履歴: 現在の状態（操作の前）で戦闘技術がないための拒否が起きているか ----
  def blockedDefenseNow(p: PlayerId): bool = and {
    status == Playing, activePlayer == p, CFG.defenseRequiresCombatTech, not(techs.get(p).contains("Combat")), remainingSlots >= 1,
    treasury.get(p) >= CFG.defCost,
    PLOTTABLE.exists(id => and {
      units.get(id).owner == p, isReady(units.get(id)), LANDS.contains(units.get(id).pos), units.get(id).pos != BOARD.capitals.get(p),
      tiles.get(units.get(id).pos).owner == Some(p), not(tiles.get(units.get(id).pos).defenseFacility),
    }),
  }
  def blockedRangedNow(p: PlayerId): bool = and {
    status == Playing, activePlayer == p, CFG.rangedRequiresCombatTech, not(techs.get(p).contains("Combat")), remainingSlots >= 1,
    PLOTTABLE.exists(id => and {
      units.get(id).owner == p, isReady(units.get(id)),
      G.tiles.exists(t => and { atRange2(ADJ, units.get(id).pos, t), hasEnemyAt(units, p, t) }),
    }),
  }
  // 操作の前の状態での拒否を履歴に加える（TRACK_HISTORY = false なら使われない）。
  def history0: F5History =
    if (TRACK_HISTORY) {
      ...history,
      blockedDefense: if (blockedDefenseNow(activePlayer)) history.blockedDefense.union(Set(activePlayer)) else history.blockedDefense,
      blockedRanged: if (blockedRangedNow(activePlayer)) history.blockedRanged.union(Set(activePlayer)) else history.blockedRanged,
    } else EMPTY_HISTORY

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
      history' = EMPTY_HISTORY,
    }
  }

  // 手番中の操作の共通部分。領有・手番・ターン・決着・遺跡の探索数は変えない。
  action commitInTurn(
    us: UnitId -> F5Unit, ts: TileId -> F5Tile, conn: PlayerId -> Set[TileId], slots: int, tr: PlayerId -> int,
    sc: PlayerId -> int, df: PlayerId -> int, tc: PlayerId -> Set[TechId], first: TechId -> int, s: F5Summary, h: F5History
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
    history' = hist(h),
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
        techFirstUnlockedTurn, { ...blankSummary(StepMoveAction, activePlayer), unit: id, fromTile: units.get(id).pos, toTile: dst },
        history0)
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
      }, history0)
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
        val h0 = history0
        commitInTurn(us, tiles, conn, slotsAfter(units, remainingSlots, id), treasury, science, df, techs, techFirstUnlockedTurn, {
          ...blankSummary(RangedAttackAction, p), unit: id, fromTile: u.pos, toTile: target, dealt: dealt, taken: counter,
          killed: killed, preAttacker: u, preDefenderHp: defHp, preTargetDefense: tDef,
        }, {
          ...h0,
          mountainShot:
            if (h0.unlockGrant.contains(p) and overMountainOnly(G, ADJ, u.pos, target)) h0.mountainShot.union(Set(p)) else h0.mountainShot,
          counterExchange: h0.counterExchange or and { tDef, not(killed), counter >= 1, dealt >= 1 },
          rangedAfterBlock: if (h0.blockedRanged.contains(p)) h0.rangedAfterBlock.union(Set(p)) else h0.rangedAfterBlock,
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
        val h0 = history0
        commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id),
          treasury.set(p, treasury.get(p) - facilityCost(CFG, kind)), science, defeatedEnemyCount, techs, techFirstUnlockedTurn,
          { ...blankSummary(BuildFacilityAction, p), unit: id, fromTile: t, toTile: t, facility: kind }, {
            ...h0,
            defenseAfterBlock:
              if (and { kind == DefenseFacility, t != BOARD.capitals.get(p), h0.blockedDefense.contains(p) }) h0.defenseAfterBlock.union(Set(p))
              else h0.defenseAfterBlock,
          })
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
    techFirstUnlockedTurn, { ...blankSummary(RecruitAction, p), recruit: RecruitMisfired }, history0)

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
        defeatedEnemyCount, techs, techFirstUnlockedTurn, { ...blankSummary(RecruitAction, p), unit: rid, toTile: t, recruit: RecruitPlaced },
        history0)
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
  action finishScience(p: PlayerId, ts: TileId -> F5Tile, sc: PlayerId -> int, tc: PlayerId -> Set[TechId], first: TechId -> int, s: F5Summary, h: F5History): bool = {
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
      history' = hist(h),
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
    val h0 = history0
    val h = { ...h0, unlockGrant: if (grant) h0.unlockGrant.union(Set(p)) else h0.unlockGrant }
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
      if (tech == "Medieval" and not(noVictory)) finishScience(p, ts, sc, tc, first, s, h)
      else commitInTurn(units, ts, connectedTiles, remainingSlots, treasury, sc, defeatedEnemyCount, tc, first, s, h),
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
    val h0 = history0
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
        { ...blankSummary(AdditionalResearchAction, p), fumble: fumble, dealt: gain },
        { ...h0, researchNormal: h0.researchNormal or not(fumble), researchFumble: h0.researchFumble or fumble }),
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
        history' = history0,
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
  }

  action stayFinished = stayWith(false)

  action step = any { StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // ===== 負例専用の壊れた遷移（検査が空虚でないことを TLC で確かめる） =====

  // 前提不足の中世解禁（M4b-01 違反）→ P5-06。
  action UnlockMedievalNoPrereq = {
    nondet tech = UNLOCKABLE.oneOf()
    unlockFlags(tech, true, false)
  }
  action stepMedievalNoPrereq = any { StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockMedievalNoPrereq, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 中世で決着しない（M4b-02・M4b-06 違反）→ P5-06。
  action UnlockMedievalNoVictory = {
    nondet tech = UNLOCKABLE.oneOf()
    unlockFlags(tech, false, true)
  }
  action stepMedievalNoVictory = any { StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockMedievalNoVictory, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 早すぎる伝播（世界初解禁から1ターン後、M4b-03 違反）→ propF5Transitions。
  action stepSpreadEarly = any { StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch, endWith(true, false), stayFinished }

  // 戦闘技術なしの長距離攻撃（M4b-05 違反）→ P5-07・propF5Transitions。
  action RangedNoTech = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    rangedFlags(id, target, true, false, false, false, false)
  }
  action stepRangedNoTech = any { StepMove, MeleeAttack, RangedNoTech, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 移動後の長距離攻撃（M4b-05 違反）→ P5-07。
  action RangedAfterMove = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    rangedFlags(id, target, false, true, false, false, false)
  }
  action stepRangedAfterMove = any { StepMove, MeleeAttack, RangedAfterMove, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 距離2以外への長距離攻撃（距離1・3、M4b-05 違反）→ P5-07。
  action RangedAnyRange = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    rangedFlags(id, target, false, false, true, false, false)
  }
  action stepRangedAnyRange = any { StepMove, MeleeAttack, RangedAnyRange, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 防衛施設のない目標からの長距離反撃（M4b-05 違反）→ P5-08。
  action RangedCounterAlways = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    rangedFlags(id, target, false, false, false, true, false)
  }
  action stepRangedCounterAlways = any { StepMove, MeleeAttack, RangedCounterAlways, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 致死の長距離反撃の生存（攻撃側が HP1 で残る、M4a-A01-S03 の長距離版）→ P5-08・propF5Transitions。
  action RangedSurviveLethal = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    rangedFlags(id, target, false, false, false, false, true)
  }
  action stepRangedSurviveLethal = any { StepMove, MeleeAttack, RangedSurviveLethal, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 致死の近接反撃の生存（M4a-A01-S03）→ P5-08・propF5Transitions。
  action MeleeSurviveLethal = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    nondet crit = critChoices.oneOf()
    meleeFlags(id, target, crit, true)
  }
  action stepMeleeSurviveLethal = any { StepMove, MeleeSurviveLethal, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 戦闘技術なしの防衛施設建設（M4b-02 違反）→ P5-07・propF5Transitions。
  action BuildDefenseNoTech = {
    nondet id = PLOTTABLE.oneOf()
    nondet kind = FACILITY_KINDS.oneOf()
    buildFlags(id, kind, false, true)
  }
  action stepDefenseNoTech = any { StepMove, MeleeAttack, RangedAttack, BuildDefenseNoTech, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 航海技術なしの海進入（M4b-02 違反）→ P5-10。
  action StepMoveAnySea = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = G.tiles.oneOf()
    stepMoveFlags(id, dst, true)
  }
  action stepSeaNoNavigation = any { StepMoveAnySea, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayFinished }

  // 決着後状態変更 → P5-11。
  action stepThawFinished = any { StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, stayWith(true) }

  // 10T 停留（D-12 違反）→ 時相 P5-12。
  action stepStallAtLimit = any { StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch, endWith(false, true), stayFinished }

  // ===== 不変条件 P5-01〜P5-11 =====
  // 遷移前後の比較は時相性質 propF5Transitions に置く。不変条件は1状態の整合と、要約（TRACK_SNAPSHOT = true のとき）の整合を見る。

  val la = lastAction
  val afterEnd = TRACK_SNAPSHOT and la.kind == EndPlayerTurnAction
  pure def stableOf(s: F5Summary): Set[TileId] = s.stableConnected.union(s.stableEnclave)

  def meetsEconomic(p: PlayerId): bool =
    connectedTiles.get(p).size() >= CFG.economicTiles and treasury.get(p) >= CFG.economicTreasury
  val maxSlotsBound: int = CFG.slotsPerTurn + CFG.slotThresholds.size()
  // 部隊が居てよいマス（陸と海。海は航海技術の勢力だけ、P5-10）。
  val UNIT_TILES: Set[TileId] = LANDS.union(SEAS)

  // P5-01: 1マスに生存部隊は高々1体。
  val invF5_P01_NoStacking = UNIT_IDS.forall(a => UNIT_IDS.forall(b =>
    (a != b and isAlive(units.get(a)) and isAlive(units.get(b))) implies units.get(a).pos != units.get(b).pos))

  // P5-02: 行動枠（D-05 の上限の範囲）・移動力・手番中だけの項目・徴兵した部隊の行動不可（D-09）。F4 の P4-02 と同じ。
  val invF5_P02_SlotsAndMp = and {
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
  val invF5_P03_UnitsAndOwnership = and {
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
  val invF5_P04_RoadConsistency = tiles.keys().forall(t => and {
    tiles.get(t).traffic >= 0,
    tiles.get(t).hasRoad == (tiles.get(t).traffic >= ROAD_THRESHOLD),
  })

  def p05Pass(p: PlayerId, t: TileId): bool = and {
    UNIT_IDS.forall(id => isAt(units.get(id), t) implies units.get(id).owner == p),
    or { tiles.get(t).owner == Some(p), and { tiles.get(t).owner == None, tiles.get(t).hasRoad } },
  }

  // P5-05: 補給接続は、BFS と独立な推移閉包（Warshall 法）で首都から届く自領とちょうど一致する（航路・中立道路を通る）。
  val invF5_P05_SupplyClosure = PLAYERS.forall(p =>
    connectedTiles.get(p) == closureByWarshall(G.tiles, ADJ, G.tiles.filter(t => p05Pass(p, t)), BOARD.capitals.get(p))
      .filter(t => tiles.get(t).owner == Some(p)))

  // P5-06: 技術状態の整合（M4b-01〜M4b-03）。
  //   解禁済みは4技術の部分集合で、世界初解禁ターンは「どちらかの勢力が解禁済み」とちょうど一致し、1..turn の範囲。技術が無効なら何も解禁しない。
  //   中世を解禁した勢力は先行2系統以上を持ち、ScienceVictory でその勢力の勝ち（凍結）。中世は高々1勢力（伝播しない）。
  //   伝播の期限: 進行中は、手番の勢力が、世界初解禁から遅延ターン以上経った先行技術をすべて持つ（手番開始の伝播）。
  //   解禁の要約: 解禁した技術はその勢力の解禁済みで、首都の自動付与は戦闘技術のときだけ。
  val invF5_P06_TechState = and {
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
  val invF5_P07_FacilitiesAndRanged = and {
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
  val invF5_P08_HpAndCombat = and {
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
  val invF5_P09_VictoryAndVp = {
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
  val invF5_P10_TerrainAndNavigation = and {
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
  val invF5_P11_FinishedFrozen = and {
    if (status == Finished) and { frozen == Set(currentSnapshot), phase == GameOver, remainingSlots == 0 }
    else and { frozen == Set(), phase == PlayerTurn },
    1 <= turn,
    turn <= MAX_TURNS,
    (status == Playing) iff (winner == NoWinner),
    (status == Playing) iff (victoryReason == NoReason),
  }

  val allInvariants = and {
    invF5_P01_NoStacking, invF5_P02_SlotsAndMp, invF5_P03_UnitsAndOwnership, invF5_P04_RoadConsistency,
    invF5_P05_SupplyClosure, invF5_P06_TechState, invF5_P07_FacilitiesAndRanged, invF5_P08_HpAndCombat,
    invF5_P09_VictoryAndVp, invF5_P10_TerrainAndNavigation, invF5_P11_FinishedFrozen,
  }

  // ===== 時相性質（TLC。要約 lastAction・history を使わず、観測18項目の前後の写しだけで判定する） =====

  val vars = (
    turn, activePlayer, phase, remainingSlots, maxSlotsThisTurn, status, winner, victoryReason, units, tiles, treasury, science,
    exploredRuinsCount, connectedTiles, defeatedEnemyCount, vpBreakdown, techs, techFirstUnlockedTurn, lastAction, frozen, history,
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

  // 1つの遷移の検査（propF5Transitions の本体）。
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

  temporal propF5Transitions = always(transitionOk(K, currentSnapshot,
    next(turn), next(activePlayer), next(phase), next(remainingSlots), next(maxSlotsThisTurn), next(status), next(winner),
    next(victoryReason), next(units), next(tiles), next(treasury), next(science), next(exploredRuinsCount), next(connectedTiles),
    next(defeatedEnemyCount), next(vpBreakdown), next(techs), next(techFirstUnlockedTurn), next(hpMap), next(posMap),
    next(deployedMap), next(freshMap), next(ownerMap), next(trafficMap), next(harvestMap), next(ruinsMap), next(ecoMap),
    next(sciMap), next(defMap), next(facMap)).orKeep(vars))

  // P5-12: 公平性（weakFair）のもとで、必ず決着する。
  temporal propF5_P12_EventuallyFinished = step.weakFair(vars).implies(eventually(status == Finished))
  // 負例専用: 停留する step でも同じ性質を主張する（TLC が違反を見つけることが期待結果）。
  temporal propF5_P12_EventuallyFinishedStall = stepStallAtLimit.weakFair(vars).implies(eventually(status == Finished))
}

// MBT・シミュレーション用（TLC の全探索はしない）: 2×6・3ターン・全6部隊・全操作（徴兵・全4技術・追加研究・会心・ファンブル）・要約あり・頭打ちなし。
// quint run --mbt のトレース生成（formal:simulate:f5・M4b-T03）と、規則の run テストの大半はこのインスタンスで行う。
module f5_mbt {
  import f5_types.*
  import f5_rules.*
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true,
    ALLOW_FUMBLE = true, CFG = F5_MODEL_CONFIG,
  ).*

  def ownerOf(t: TileId): Owner = tiles.get(t).owner
  def hpOf(id: UnitId): int = units.get(id).hp
  def posOf(id: UnitId): TileId = units.get(id).pos

  // 盤面: 隣接表が odd-r の6近傍と一致し、180 度回転で辺・地形が保たれる。山越しの距離2（1↔3、10↔8）と陸の一本道。
  run boardTest = all {
    assert(BOARD_2X6_F5.graph.tiles.forall(t => neighbors(BOARD_2X6_F5.graph, t) == oddRNeighbors(BOARD_2X6_F5, t))),
    assert(BOARD_2X6_F5.graph.edges.forall(((a, b)) => isAdjacent(BOARD_2X6_F5.graph, 11 - a, 11 - b))),
    assert(BOARD_2X6_F5.graph.tiles.forall(t => and {
      BOARD_2X6_F5.graph.feature.get(t) == BOARD_2X6_F5.graph.feature.get(11 - t),
      BOARD_2X6_F5.graph.terrain.get(t) == BOARD_2X6_F5.graph.terrain.get(11 - t),
    })),
    assert(LANDS.map(t => BOARD_2X6_F5.graph.feature.get(t)) == Set(Forest, Hill, Resource, Ruins)),
    assert(MOUNTAINS == Set(2, 9)),
    assert(SEAS == Set(5, 6)),
    assert(overMountainOnly(G, ADJ, 1, 3)),
    assert(overMountainOnly(G, ADJ, 10, 8)),
    assert(not(overMountainOnly(G, ADJ, 1, 8))),
    assert(G.tiles.filter(t => atRange2(ADJ, 1, t)) == Set(3, 8)),
    assert(G.tiles.filter(t => atRange2(ADJ, 10, t)) == Set(3, 8)),
    assert(G.tiles.filter(t => atRange2(ADJ, 0, t)) == Set(2, 7)),
    assert(not(atRange2(ADJ, 1, 7))),
    assert(not(atRange2(ADJ, 1, 4))),
    assert(bfsBy(ADJ, 12, 0, Set(0, 1, 7, 8)) == Set(0, 1, 7, 8)),
    assert(closureByWarshall(0.to(11), ADJ, Set(0, 1, 7, 8), 0) == Set(0, 1, 7, 8)),
    assert(bfsBy(ADJ, 12, 0, Set(0, 3)) == Set(0)),
  }

  // 規則の単体: 長距離のダメージ式（最低1・会心なし）・反撃・技術コスト・伝播・内政の施設 +1。
  run rulesTest = {
    val g = BOARD_2X6_F5.graph
    val onHill = { ...BLANK_UNIT, pos: 1, stationedAtTurnStart: 1, hp: 4 }
    val movedOntoHill = { ...onHill, stationedAtTurnStart: 0 }
    val plainTile = initialF5Tiles(BOARD_2X6_F5).get(1)
    all {
      assert(rangedDamage(F5_MODEL_CONFIG, g, onHill, 3, false) == 3),
      assert(rangedDamage(F5_MODEL_CONFIG, g, movedOntoHill, 3, false) == 2),
      assert(rangedDamage(F5_MODEL_CONFIG, g, movedOntoHill, 7, false) == 1),
      assert(rangedDamage(F5_MODEL_CONFIG, g, movedOntoHill, 7, true) == 1),
      assert(rangedDamage(F5_MODEL_CONFIG, g, onHill, 7, true) == 1),
      assert(rangedDamage(F5_MODEL_CONFIG, g, onHill, 3, true) == 2),
      assert(rangedCounterDamage(F5_MODEL_CONFIG, g, false, 3) == 2),
      assert(rangedCounterDamage(F5_MODEL_CONFIG, g, false, 7) == 1),
      assert(rangedCounterDamage(F5_MODEL_CONFIG, g, true, 7) == 1),
      assert(rangedCounterDamage(F5_MODEL_CONFIG, g, true, 1) == 1),
      assert(techCost(F5_MODEL_CONFIG, "Combat") == 3),
      assert(techCost(F5_MODEL_CONFIG, "Medieval") == 5),
      assert(techCost(F5_M4B_DEFAULT_CONFIG, "Navigation") == 6),
      assert(techCost(F5_M4B_DEFAULT_CONFIG, "Medieval") == 10),
      assert(prereqCount(Set("Combat", "Medieval")) == 1),
      assert(spreadOf(F5_MODEL_CONFIG, Set(), Map("Combat" -> 1, "Navigation" -> 0, "Domestic" -> 2, "Medieval" -> 2), 3, 2) == Set("Combat")),
      assert(spreadOf(F5_MODEL_CONFIG, Set(), Map("Combat" -> 1, "Navigation" -> 0, "Domestic" -> 2, "Medieval" -> 1), 4, 2) == Set("Combat", "Domestic")),
      assert(spreadOf(F5_MODEL_CONFIG, Set("Combat"), Map("Combat" -> 1, "Navigation" -> 0, "Domestic" -> 0, "Medieval" -> 0), 9, 2) == Set()),
      assert(spreadOf({ ...F5_MODEL_CONFIG, techEnabled: false }, Set(), Map("Combat" -> 1, "Navigation" -> 1, "Domestic" -> 1, "Medieval" -> 1), 9, 2) == Set()),
      assert(stableTreasuryOf(F5_MODEL_CONFIG, g, { ...plainTile, economicFacility: true }, 1, true, true) == 5),
      assert(stableTreasuryOf(F5_MODEL_CONFIG, g, { ...plainTile, economicFacility: true }, 1, false, true) == 3),
      assert(stableTreasuryOf(F5_MODEL_CONFIG, g, plainTile, 1, true, true) == 2),
      assert(stableScienceOf(F5_MODEL_CONFIG, g, { ...plainTile, scienceFacility: true }, 1, true, false, true) == 3),
      assert(stableScienceOf(F5_MODEL_CONFIG, g, { ...plainTile, scienceFacility: true }, 1, false, false, true) == 2),
      assert(stableScienceOf(F5_MODEL_CONFIG, g, plainTile, 0, true, true, false) == 3),
      assert(canEnter(F5_MODEL_CONFIG, g, Set(), 6) == false),
      assert(canEnter(F5_MODEL_CONFIG, g, Set("Navigation"), 6)),
      assert(canEnter({ ...F5_MODEL_CONFIG, seaPassable: true }, g, Set(), 6)),
      assert(canEnter(F5_MODEL_CONFIG, g, Set("Navigation"), 2) == false),
    }
  }

  run initialTest = init.expect(and {
    connectedTiles == Map("A" -> Set(0, 1), "B" -> Set(10, 11)),
    treasury == Map("A" -> 4, "B" -> 4), science == Map("A" -> 3, "B" -> 3), maxSlotsThisTurn == 3, remainingSlots == 3,
    techs == Map("A" -> Set(), "B" -> Set()), techFirstUnlockedTurn.keys() == TECH_IDS, units.get("A1").mp == MOVE_LIMIT,
    units.get("B1").mp == 0, not(units.get("A2").deployed), allInvariants,
  })

  // 戦闘技術の解禁: 行動枠0・科学 −3・首都 0 に防衛施設（費用0）・世界初解禁ターン 1。
  run unlockCombatTest =
    init.then(unlockWith("Combat")).expect(and {
      techs.get("A") == Set("Combat"), science.get("A") == 0, remainingSlots == 3, treasury.get("A") == 4,
      tiles.get(0).defenseFacility, techFirstUnlockedTurn.get("Combat") == 1, lastAction.capitalDefenseGranted, allInvariants,
    })
  run unlockTwiceFailsTest = init.then(unlockWith("Combat")).then(unlockWith("Combat").fail())
  run unlockNoScienceFailsTest = init.then(unlockWith("Combat")).then(unlockWith("Domestic").fail())
  // 中世は先行2系統が前提（1系統では解禁できない）。
  run medievalPrereqFailsTest =
    init.then(researchWith(false)).then(unlockWith("Combat")).expect(science.get("A") == 4).then(unlockWith("Medieval").fail())

  // 防衛施設の建設は戦闘技術が要る（M4b-02）。経済施設は不要。
  run defenseNeedsCombatTest = init.then(buildWith("A1", DefenseFacility).fail())
  run defenseAfterCombatTest =
    init.then(unlockWith("Combat")).then(buildWith("A1", DefenseFacility))
      .expect(and { tiles.get(1).defenseFacility, treasury.get("A") == 0, remainingSlots == 2, allInvariants })

  // 追加研究: 行動枠1・資金4・科学 +4（通常）／ +2（ファンブル）。行動枠の上限は変わらない。
  run researchTest =
    init.then(researchWith(false)).expect(and {
      treasury.get("A") == 0, science.get("A") == 7, remainingSlots == 2, maxSlotsThisTurn == 3, allInvariants,
    }).then(researchWith(false).fail())
  run researchFumbleTest = init.then(researchWith(true)).expect(and { science.get("A") == 5, allInvariants })

  // 先行2系統 → 中世で即時に科学勝利（T2）。
  run medievalVictoryTest =
    init.then(researchWith(false)).then(unlockWith("Combat")).then(unlockWith("Navigation")).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(researchWith(false)).then(unlockWith("Medieval"))
      .expect(and {
        status == Finished, phase == GameOver, winner == WinnerA, victoryReason == ScienceVictory, turn == 2, remainingSlots == 0,
        techs.get("A") == Set("Combat", "Navigation", "Medieval"), not(techs.get("B").contains("Medieval")),
        vpBreakdown != NoVp, allInvariants,
      })
      .then(stayFinished).expect(allInvariants)

  // 長距離: A は T1 に戦闘技術を解禁、B1 が 10→4→3。T2 に丘 1 の A1 が山越しに 3 を撃つ（+1 で 3）。進入なし・通行回数は不変。
  run rangedTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3))
      .expect(and {
        hpOf("B1") == 1, posOf("A1") == 1, units.get("A1").mp == 0, units.get("A1").actedThisTurn, tiles.get(3).traffic == 1,
        lastAction.dealt == 3, lastAction.taken == 0, allInvariants,
      })
  run rangedNoTechFailsTest =
    init.then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn).then(rangedAttackWith("A1", 3).fail())
  run rangedAfterMoveFailsTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 7)).then(rangedAttackWith("A1", 3).fail())
  run rangedAdjacentFailsTest =
    init.then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn).then(unlockWith("Combat")).then(rangedAttackWith("B1", 8).fail())

  // 長距離反撃: A は T1 に戦闘技術＋1 に防衛施設。T2 の B は戦闘技術を解禁し、3 の B1 が 1 の A1 を撃つ（先制1・反撃2）。
  run rangedCounterTest =
    init.then(unlockWith("Combat")).then(buildWith("A1", DefenseFacility)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(unlockWith("Combat")).then(rangedAttackWith("B1", 1))
      .expect(and { hpOf("A1") == 3, hpOf("B1") == 2, lastAction.dealt == 1, lastAction.taken == 2, allInvariants })

  // 致死の長距離反撃: 上に続けて T2 の A1 が B1 を撃てる設定（T1 に A1 は防衛施設を建てたので、T2 に丘から 3 を撃つ）。
  run lethalRangedCounterTest =
    init.then(unlockWith("Combat")).then(buildWith("A1", DefenseFacility)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).expect(hpOf("B1") == 1).then(EndPlayerTurn)
      .then(unlockWith("Combat")).then(rangedAttackWith("B1", 1))
      .expect(and {
        hpOf("A1") == 3, hpOf("B1") == 0, posOf("B1") == OFF_BOARD, units.get("B1").stationedAtTurnStart == OFF_BOARD,
        defeatedEnemyCount.get("A") == 1, allInvariants,
      })
  // 負例: 同じ経路で致死反撃なのに攻撃側が HP1 で残る壊れた遷移は P5-08 が拒否する。
  run lethalRangedCounterSurvivesIsRejectedTest =
    init.then(unlockWith("Combat")).then(buildWith("A1", DefenseFacility)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).then(EndPlayerTurn)
      .then(unlockWith("Combat")).then(rangedFlags("B1", 1, false, false, false, false, true))
      .expect(and { hpOf("B1") == 1, posOf("B1") == 3, defeatedEnemyCount.get("A") == 0, not(invF5_P08_HpAndCombat) })
  // 負例: 防衛施設のない目標から反撃させる壊れた遷移は P5-08 が拒否する。
  run counterWithoutDefenseIsRejectedTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedFlags("A1", 3, false, false, false, true, false))
      .expect(and { hpOf("A1") == 2, not(invF5_P08_HpAndCombat) })
  // 負例: 戦闘技術なしの長距離・移動後の長距離・距離1の長距離は P5-07 が拒否する。
  run rangedNoTechIsRejectedTest =
    init.then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedFlags("A1", 3, true, false, false, false, false)).expect(not(invF5_P07_FacilitiesAndRanged))
  run rangedAfterMoveIsRejectedTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 7)).then(rangedFlags("A1", 3, false, true, false, false, false)).expect(not(invF5_P07_FacilitiesAndRanged))
  run rangedAdjacentIsRejectedTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(posOf("A1") == 8)
      .then(rangedFlags("A1", 3, false, false, true, false, false)).expect(not(invF5_P07_FacilitiesAndRanged))
  run defenseNoTechIsRejectedTest =
    init.then(buildFlags("A1", DefenseFacility, false, true)).expect(and { tiles.get(1).defenseFacility, not(invF5_P07_FacilitiesAndRanged) })

  // 航海: 解禁前は海へ入れず、解禁後は入れる。累計2回の通行で航路（hasRoad）になる。
  run navigationTest =
    init.then(stepMoveWith("A0", 6).fail())
  run seaRouteTest =
    init.then(unlockWith("Navigation")).then(stepMoveWith("A0", 6)).then(stepMoveWith("A0", 7)).then(stepMoveWith("A1", 0))
      .then(stepMoveWith("A1", 6))
      .expect(and { tiles.get(6).traffic == 2, tiles.get(6).hasRoad, tiles.get(6).owner == None, posOf("A1") == 6, allInvariants })
      .then(EndPlayerTurn).expect(and { ownerOf(6) == None, ownerOf(7) == Some("A"), allInvariants })
  run seaNoNavigationIsRejectedTest =
    init.then(stepMoveFlags("A0", 6, true)).expect(and { posOf("A0") == 6, not(invF5_P10_TerrainAndNavigation) })

  // 内政: 経済施設の安定生産 +1（接続 2+1）、科学施設 +1。先着は地形基礎のまま。
  run domesticTest =
    init.then(buildWith("A1", EconomicFacility)).then(unlockWith("Domestic")).then(EndPlayerTurn)
      .expect(and { treasury.get("A") == 0 + 4 + 2 + 2 + 1, science.get("A") == 3, allInvariants })
      .then(EndPlayerTurn).then(buildWith("A0", ScienceFacility)).then(EndPlayerTurn)
      .expect(and { treasury.get("A") == 5 + 4 + 5, science.get("A") == 3 + 3 + 2 + 1, allInvariants })

  // 伝播: A が T1 に戦闘技術を解禁 → B の T3 の手番開始で B に伝播し、B の首都 11 に防衛施設が付く。T2 の B にはまだ伝播しない。
  run spreadTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).expect(techs.get("B") == Set())
      .then(EndPlayerTurn).then(EndPlayerTurn).expect(and { activePlayer == "B", turn == 2, techs.get("B") == Set() })
      .then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and {
        activePlayer == "B", turn == 3, techs.get("B") == Set("Combat"), tiles.get(11).defenseFacility,
        lastAction.spread == Set("Combat"), lastAction.capitalDefenseGranted, allInvariants,
      })
  // 負例: 早すぎる伝播（T2 の B）は P5-06 では見えない（多すぎる伝播は時相 propF5Transitions が拒否する。TLC 負例で確認）。
  run spreadEarlyReachesTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(EndPlayerTurn).then(endWith(true, false))
      .expect(and { activePlayer == "B", turn == 2, techs.get("B") == Set("Combat"), invF5_P06_TechState })

  // 中世の負例: 前提なしの解禁と、決着しない解禁は P5-06 が拒否する。
  run medievalNoPrereqIsRejectedTest =
    init.then(researchWith(false)).then(unlockFlags("Medieval", true, false)).expect(not(invF5_P06_TechState))
  run medievalNoVictoryIsRejectedTest =
    init.then(researchWith(false)).then(unlockWith("Combat")).then(unlockWith("Navigation")).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(researchWith(false)).then(unlockFlags("Medieval", false, true)).expect(and { status == Playing, not(invF5_P06_TechState) })

  // 近接の致死反撃（F4 と同じ規則）: T2 に A1 が 7（森）から 3 の B1 を撃つ（2）。B1 が 8 へ寄り、森の A1 を攻撃（1）→ 反撃2 で B1 が消滅。
  run lethalMeleeCounterTest =
    init.then(unlockWith("Combat")).then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).expect(hpOf("B1") == 2).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 8)).then(meleeAttackWith("B1", 7, false))
      .expect(and { hpOf("A1") == 3, hpOf("B1") == 0, posOf("B1") == OFF_BOARD, defeatedEnemyCount.get("A") == 1, allInvariants })
  run lethalMeleeCounterSurvivesIsRejectedTest =
    init.then(unlockWith("Combat")).then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 8)).then(meleeFlags("B1", 7, false, true))
      .expect(and { hpOf("B1") == 1, not(invF5_P08_HpAndCombat) })

  // 3ターン目の B 手番末で正式 VP 決着（何もしない）。両者同じで Draw。
  run turnLimitDrawTest =
    init.then(6.reps(_ => EndPlayerTurn))
      .expect(and {
        status == Finished, winner == Draw, victoryReason == DrawResult, turn == 3, treasury == Map("A" -> 22, "B" -> 22),
        science == Map("A" -> 12, "B" -> 12), maxSlotsThisTurn == 0, allInvariants,
      })
      .then(stayFinished).expect(allInvariants)
  run thawIsRejectedTest = init.then(6.reps(_ => EndPlayerTurn)).then(stayWith(true)).expect(not(invF5_P11_FinishedFrozen))
}

// ===== TLC 全探索のインスタンス（目的別に分けて、それぞれ10分以内に全到達状態を網羅する。ADR-M4a-01 と同じ方針） =====

// 2ターン・A1/B1・戦闘技術だけ（両勢力が解禁可）・徴兵と追加研究なし・会心あり。長距離（山越し・丘の +1・森・防衛）・防衛施設の長距離反撃・
// 致死の長距離反撃と近接反撃・戦闘技術による防衛施設の建設解禁と首都の自動防衛・2T の VP 決着を網羅する。
module f5_ranged_combat {
  import f5_types.*
  import f5_rules.*
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = PLAYERS,
    UNLOCKABLE = Set("Combat"), RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP,
    ALLOW_CRIT = true, ALLOW_FUMBLE = false, CFG = F5_MODEL_CONFIG,
  ).*

  run lethalRangedCounterTest =
    init.then(unlockWith("Combat")).then(buildWith("A1", DefenseFacility)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).then(EndPlayerTurn)
      .then(unlockWith("Combat")).then(rangedAttackWith("B1", 1))
      .expect(and { units.get("B1").hp == 0, defeatedEnemyCount.get("A") == 1, allInvariants })
  run turnLimitTest = init.then(4.reps(_ => EndPlayerTurn)).expect(and { status == Finished, turn == 2, allInvariants })
}

// 3ターン・部隊の操作なし・全4技術（両勢力が解禁可）・A だけの追加研究（通常／ファンブル。両勢力にすると 6.7分・228万 distinct だった）。解禁・伝播（戦闘技術の首都自動防衛を含む）・
// 追加研究・中世の前提と即時の科学勝利・技術 VP を含む 3T の VP 決着を網羅する。
module f5_tech_spread {
  import f5_types.*
  import f5_rules.*
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = Set(), RECRUITERS = Set(), UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = Set("A"), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = true, CFG = F5_MODEL_CONFIG,
  ).*

  run spreadBothWaysTest =
    init.then(unlockWith("Navigation")).then(EndPlayerTurn).then(unlockWith("Domestic")).then(4.reps(_ => EndPlayerTurn))
      .expect(and { activePlayer == "B", turn == 3, techs.get("B") == Set("Domestic", "Navigation"), techs.get("A") == Set("Navigation", "Domestic"), allInvariants })
  // A が T1 に戦闘技術を解禁しても、B へ T3 に伝播するので技術 VP・首都の防衛施設 VP は並び、科学を使った A が負ける。
  run vpWithTechsTest =
    init.then(unlockWith("Combat")).then(6.reps(_ => EndPlayerTurn))
      .expect(and {
        status == Finished, winner == WinnerB, techs == Map("A" -> Set("Combat"), "B" -> Set("Combat")),
        vpBreakdown == VpOf(Map(
          "A" -> { connectedTiles: 8, enclaveTiles: 0, treasury: 22, defeatedEnemies: 0, facilities: 3, science: 9, ruins: 0, techs: 5, total: 47 },
          "B" -> { connectedTiles: 8, enclaveTiles: 0, treasury: 22, defeatedEnemies: 0, facilities: 3, science: 12, ruins: 0, techs: 5, total: 50 },
        )),
        allInvariants,
      })
}

// 2ターン・A0/A1・内政技術だけ（A だけが解禁可）・追加研究なし。経済・科学施設の建設と、内政技術の安定生産 +1（接続・飛び地）を網羅する。
module f5_domestic {
  import f5_types.*
  import f5_rules.*
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A0", "A1"), RECRUITERS = Set(), UNLOCKERS = Set("A"),
    UNLOCKABLE = Set("Domestic"), RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP,
    ALLOW_CRIT = false, ALLOW_FUMBLE = false, CFG = F5_MODEL_CONFIG,
  ).*

  run domesticTest =
    init.then(buildWith("A1", EconomicFacility)).then(unlockWith("Domestic")).then(EndPlayerTurn)
      .expect(and { treasury.get("A") == 9, allInvariants })
}

// 2ターン・A0/A1・航海技術だけ（A だけが解禁可）。海マスへの進入（解禁前は不可）・通行回数・航路化・航路の補給接続を網羅する。
module f5_navigation {
  import f5_types.*
  import f5_rules.*
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A0", "A1"), RECRUITERS = Set(), UNLOCKERS = Set("A"),
    UNLOCKABLE = Set("Navigation"), RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP,
    ALLOW_CRIT = false, ALLOW_FUMBLE = false, CFG = F5_MODEL_CONFIG,
  ).*

  run seaRouteTest =
    init.then(unlockWith("Navigation")).then(stepMoveWith("A0", 6)).then(stepMoveWith("A0", 7)).then(stepMoveWith("A1", 0))
      .then(stepMoveWith("A1", 6)).expect(and { tiles.get(6).hasRoad, allInvariants })
  run seaBeforeNavigationFailsTest = init.then(stepMoveWith("A1", 6).fail())
}

// 2ターン・部隊の操作なし・全4技術と追加研究（両勢力）。先行2系統 → 中世の即時科学勝利と、中世の前提の負例を検査する。
module f5_medieval_victory {
  import f5_types.*
  import f5_rules.*
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set(), RECRUITERS = Set(), UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = true, CFG = F5_MODEL_CONFIG,
  ).*

  run medievalVictoryTest =
    init.then(researchWith(false)).then(unlockWith("Combat")).then(unlockWith("Navigation")).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(researchWith(true)).then(unlockWith("Medieval"))
      .expect(and { status == Finished, victoryReason == ScienceVictory, winner == WinnerA, allInvariants })
}

// 10ターン・正式 VP 決着の縮約（ADR-V3-M1-01 の Option A+B: 要約なし・通行回数を閾値で頭打ち）。部隊の操作・徴兵・追加研究はなく、
// 両勢力が戦闘技術だけを解禁できる（解禁しなくても 2T 後に伝播する）。10T の B 手番末の VP 決着（技術 VP・首都の自動防衛の施設 VP を含む）と、
// weakFair のもとで必ず決着すること（P5-12）、10T で終わらない停留の負例を時相で拒否することを確かめる。
// TRACK_SNAPSHOT = false のため、要約を使う不変条件の部分（P5-03・P5-06〜P5-08・P5-10 の afterEnd／解禁・建設・攻撃の要約の検査、
// P5-09 の (afterEnd and status == Playing) implies ecoW == NoWinner）はこのインスタンスでは常に真になる。
module f5_ten_turns {
  import f5_types.*
  import f5_rules.*
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 10, PLOTTABLE = Set(), RECRUITERS = Set(), UNLOCKERS = PLAYERS, UNLOCKABLE = Set("Combat"),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = false, TRACK_HISTORY = false, TRAFFIC_CAP = ROAD_THRESHOLD, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F5_MODEL_CONFIG,
  ).*

  run initialTest = init.expect(and { connectedTiles == Map("A" -> Set(0, 1), "B" -> Set(10, 11)), allInvariants })

  // 何もせずに10ターン → 両者同じで Draw（資金 4 + 6×10、科学 3 + 3×10）。
  run tenTurnsDrawTest =
    init.then(20.reps(_ => EndPlayerTurn))
      .expect(and {
        status == Finished, winner == Draw, victoryReason == DrawResult, turn == 10, treasury == Map("A" -> 64, "B" -> 64),
        science == Map("A" -> 33, "B" -> 33), allInvariants,
      })
  // A だけが T1 に戦闘技術を解禁 → B へ T3 に伝播。10T で両者とも技術1つ・首都の防衛施設1つ。A は科学 −3 で負ける。
  run tenTurnsSpreadTest =
    init.then(unlockWith("Combat")).then(20.reps(_ => EndPlayerTurn))
      .expect(and { status == Finished, winner == WinnerB, techs == Map("A" -> Set("Combat"), "B" -> Set("Combat")), allInvariants })
  run notBeforeBTest = init.then(19.reps(_ => EndPlayerTurn)).expect(and { status == Playing, turn == 10, activePlayer == "B", allInvariants })
  run unplottableTest = init.then(stepMoveWith("A1", 7).fail())
  run stallTest =
    init.then(19.reps(_ => EndPlayerTurn)).then(endWith(false, true))
      .expect(and { status == Playing, turn == 10, activePlayer == "B", allInvariants })
}
