// M4a F4: 7地形（平地・森・丘・資源・遺跡＋山・海）・森/丘の地形バフ・施設3種（経済・科学・防衛）・徴兵と満杯時不発・
// 行動枠拡張（初期枠＋手番開始時の所持金ボーナス D-05）・科学の基礎生産・近接クリティカル（非決定選択）・拡張 VP を、
// F0（交互逐次ターン・移動・近接・撃破進入・道路・補給接続・EndPlayerTurn の8段階・先着/安定生産・自動回復・経済勝利・10T VP）に
// 統合したモデル（docs/decisions/decision-log.md §8 の M4a-01〜M4a-07、docs/m4a-domestic-terrain-plan.md）。
//
// 既存の M1〜M3 の .qnt（f0〜f3・poc・toolchain-smoke）は import しない（部隊の型に newlyRecruited・deployed、タイルに施設・遺跡の
// 項目が要り、部隊の ID も A2・B2 が増えるため、型・盤面・規則をこのファイルで独立に定義する。M3 のハッシュは不変）。
//
// 1 Quintステップ = 1つの操作（StepMove / MeleeAttack / BuildFacility / Recruit / EndPlayerTurn / 決着後の stayFinished）。
// 観測16項目は M4a の TS コア（M4a-T02 の EngineState）の観測項目と1対1に対応させる（M4a-T03 の MBT で全項目を比べる）。
// quint run --mbt の mbt::actionTaken は操作の種別（StepMove・MeleeAttack・BuildFacility・Recruit・EndPlayerTurn・stayFinished）、
// mbt::nondetPicks はその引数（部隊 id・行き先 dst・攻撃先 target・クリティカル crit・施設 kind）を一意に記録する
// （手番終了の精算と徴兵の出現マスは決定的で、nondet は計算の一時値の単一要素集合だけ）。
//
// ADR-M3-01 と同じく、F4 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない。Apalache は型検査と TLA+ 変換だけに使い、
// 全状態網羅・負例・Witness は TLC（tlc2.TLC、scripts/formal-checks.mjs 経由で直列）で行う。
// 状態数の抑制のため、F0 と違って遷移前の写し（pre*）は要約に持たない。遷移の正しさは、生の前後状態だけを比べる時相性質
// propF4Transitions で検査する。近接の先制ダメージ式だけは、要約に残す攻撃前の最小限の値（攻撃側の部隊・防衛側の HP・目標の防衛施設）で
// 不変条件 P4-08 が独立に計算し直す。
//
// EndPlayerTurn の解決順序（M3-05 に M4a を加えたもの）:
//   ① 領有確定＋先着ボーナス（地形基礎産出のみ、施設分なし C-03）＋遺跡の初回探索（未探索なら1回だけ）＋防衛施設の占領破壊
//   → ② 両勢力の補給接続の再計算 → ③ 首都陥落（決着ならここで終了。生産・回復しない）
//   → ④ 安定生産（未収穫の自国陸マス。資金: 基礎・資源・経済施設、科学: 首都・資源・科学施設。接続／飛び地で単価区分）
//   → ⑤ 接続自国領での自動回復 → ⑥ 経済勝利（同時達成は Draw）→ ⑦ B 手番かつ turn >= MAX_TURNS なら正式 VP 決着
//   → ⑧ 未決着なら手番交代（次の勢力の行動枠上限を、その時点の所持金から maxSlotsThisTurn として固定する D-05。
//      B の後は turn + 1 と収穫済みの解除。次の勢力の部隊の newlyRecruited を解除する）。
//
// モジュール:
//   f4_types       型・定数・盤面 BOARD_2X6_F4・RuleConfig 相当の設定（F4_MODEL_CONFIG・F4_M4A_DEFAULT_CONFIG）
//   f4_rules       状態を持たない規則（移動・戦闘ダメージ・補給通過・BFS・独立な閉包・徴兵の候補・精算の単価・VP）
//   f4_machine     状態機械・不変条件 P4-01〜P4-12・時相性質 propF4Transitions・負例専用の壊れた遷移
//   f4_mbt         2×6・2ターン・全6部隊・クリティカルあり（MBT トレース生成・シミュレーション・規則の run テスト。TLC 全探索はしない）
//   f4_main        2×6・1ターン・全6部隊・徴兵・クリティカルあり（TLC 全探索）
//   f4_two_turns   2×6・2ターン・A1/B1・徴兵なし・クリティカルあり（TLC 全探索）
//   f4_recruit     2×6・2ターン・A1/A2・A だけ徴兵（TLC 全探索）
//   f4_ten_turns   2×6・10ターン・操作なし・要約なし・通行回数を閾値で頭打ち（TLC 全探索と weakFair 時相）
//   全探索を目的別に分ける理由は ADR-M4a-01（docs/handoffs/tasks/M4a-T01-report.md）。
//   Witness は formal/witnesses/f4_witnesses.qnt（TRACK_HISTORY = true）が同じ機械を使う。

module f4_types {
  type PlayerId = str
  type UnitId = str
  type TileId = int

  type Terrain = Land | Sea | Mountain
  // 陸マスの地形（M4a-01 の7地形のうち陸の5種。海・山のマスは Plain を置くが、規則は陸マスにだけ地形を参照する）。
  type Feature = Plain | Forest | Hill | Resource | Ruins
  type Owner = None | Some(PlayerId)

  type Phase = PlayerTurn | GameOver
  type GameStatus = Playing | Finished
  type Winner = NoWinner | WinnerA | WinnerB | Draw
  // 決着の理由（TS の VictoryReason と1対1: NoReason = "None"、DrawResult = "Draw"）。
  type VictoryReason = NoReason | CapitalFall | EconomicVictory | VpVictory | DrawResult

  type FacilityKind = NoFacility | EconomicFacility | ScienceFacility | DefenseFacility
  type RecruitOutcome = NoRecruit | RecruitPlaced | RecruitMisfired
  type ActionKind =
    | NoAction | StepMoveAction | MeleeAttackAction | BuildFacilityAction | RecruitAction | EndPlayerTurnAction | StayFinishedAction

  // 部隊。mp・actedThisTurn・hasMovedThisTurn・visitedThisTurn は手番中だけ意味を持ち、手番外と消滅後は最小値にそろえる。
  // stationedAtTurnStart は自手番の開始時の位置（V3-08、丘のバフ M4a-03）。newlyRecruited は徴兵した手番の行動不可（D-09、
  // 次の自手番の開始で解除）。deployed は盤上に出たことがある（予備の A2・B2 は徴兵まで false。撃破されても true のまま）。
  type F4Unit = {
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

  // マス。harvestedThisTurn は「このターン（A・B 共通）に先着ボーナスか安定生産を得た」（M3-02）。
  // ruinsExplored は遺跡の探索済み（M4a-07、一度 true になると戻らない）。施設は各カテゴリ1マス1基（M4a-04）。
  type F4Tile = {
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

  // placement は初期配置の部隊だけ。UNIT_IDS のうち placement にない部隊は徴兵の予備（deployed = false）。
  type F4Board = {
    rows: int,
    cols: int,
    graph: HexGraph,
    capitals: PlayerId -> TileId,
    territory: TileId -> Owner,
    placement: UnitId -> TileId,
  }

  // RuleConfig 相当（2倍整数スケール）。キーと TS の RuleConfig の対応は docs/handoffs/tasks/M4a-T01-report.md の換算表。
  type F4Config = {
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
  }

  // 決定 #8・#10・#11・V3-05 と道路の閾値（M3 と同じ）。
  pure val INITIAL_HP = 4
  pure val ATK = 2
  pure val MOVE_LIMIT = 2
  pure val ROAD_THRESHOLD = 2
  pure val PLAYERS: Set[PlayerId] = Set("A", "B")
  // 1陣営3体（初期2体＋徴兵の予備1体、MAX_UNITS_PER_PLAYER = 3）。
  pure val UNIT_IDS: Set[UnitId] = Set("A0", "A1", "A2", "B0", "B1", "B2")
  pure val MAX_UNITS_PER_PLAYER = 3
  pure val OFF_BOARD: TileId = -1
  pure val NO_UNIT: UnitId = "-"
  // 通行回数の上限なし（TRAFFIC_CAP にこの値を渡すと頭打ちしない）。
  pure val NO_TRAFFIC_CAP = 0

  pure def playerOf(id: UnitId): PlayerId = if (Set("A0", "A1", "A2").contains(id)) "A" else "B"
  pure def opponent(p: PlayerId): PlayerId = if (p == "A") "B" else "A"

  pure def tileOf(b: F4Board, r: int, c: int): TileId = r * b.cols + c

  // odd-r（奇数行が右へ半マスずれる）の6近傍。辺の一覧の検算用。
  pure def oddRNeighbors(b: F4Board, t: TileId): Set[TileId] = {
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
  // 海・山には進入できない（#12、P-10、V3-01）。
  pure def isPassable(g: HexGraph, t: TileId): bool = g.tiles.exists(tile => tile == t and g.terrain.get(tile) == Land)

  // 2×6 の odd-r ヘクス盤面（M4a 形式モデル用）。180 度回転 t -> 11 - t で地形ごと自己同型（A と B が厳密に同型）。
  //   行0:  0A首都(平地)  1A(資源)  2丘  3遺跡  4森  5海
  //   行1:     6海  7森  8遺跡  9丘  10B(資源)  11B首都(平地)
  // A 首都 0 の陸の隣接は 1 だけ（6 は海）なので、A0・A1 が 0・1 にいると徴兵の候補が全部埋まる（不発 D-09）。
  pure val BOARD_2X6_F4: F4Board = {
    rows: 2,
    cols: 6,
    graph: {
      tiles: 0.to(11),
      edges: Set(
        (0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (6, 7), (7, 8), (8, 9), (9, 10), (10, 11),
        (0, 6), (1, 6), (1, 7), (2, 7), (2, 8), (3, 8), (3, 9), (4, 9), (4, 10), (5, 10), (5, 11)
      ),
      terrain: Map(
        0 -> Land, 1 -> Land, 2 -> Land, 3 -> Land, 4 -> Land, 5 -> Sea,
        6 -> Sea, 7 -> Land, 8 -> Land, 9 -> Land, 10 -> Land, 11 -> Land
      ),
      feature: Map(
        0 -> Plain, 1 -> Resource, 2 -> Hill, 3 -> Ruins, 4 -> Forest, 5 -> Plain,
        6 -> Plain, 7 -> Forest, 8 -> Ruins, 9 -> Hill, 10 -> Resource, 11 -> Plain
      ),
    },
    capitals: Map("A" -> 0, "B" -> 11),
    territory: Map(
      0 -> Some("A"), 1 -> Some("A"), 2 -> None, 3 -> None, 4 -> None, 5 -> None,
      6 -> None, 7 -> None, 8 -> None, 9 -> None, 10 -> Some("B"), 11 -> Some("B")
    ),
    placement: Map("A0" -> 0, "A1" -> 1, "B0" -> 11, "B1" -> 10),
  }

  // M4a の既定値（docs/m4a-domestic-terrain-plan.md §2 の DEFAULT_RULE_CONFIG）。形式モデルの検査には使わず、換算表と単体テストの基準にする。
  pure val F4_M4A_DEFAULT_CONFIG: F4Config = {
    slotsPerTurn: 3, slotThresholds: Set(12, 24), initialTreasury: 0, initialScience: 0,
    connectedIncome: 2, enclaveIncome: 1, firstArrivalIncome: 1, healAmount: 1,
    capitalScience: 1, forestReduce: 1, hillBonus: 1, defenseReduce: 1, critBonus: 1,
    resFirstT: 1, resConnT: 2, resEncT: 1, resFirstS: 1, resConnS: 2, resEncS: 1, ruinsT: 4, ruinsS: 4,
    ecoCost: 6, sciCost: 6, defCost: 6, ecoConn: 2, ecoEnc: 1, sciConn: 2, sciEnc: 1,
    recruitCost: 8, misfireT: 2, misfireS: 2,
    vpConnected: 4, vpEnclave: 2, vpTreasury: 1, vpDefeat: 4, vpFacility: 3, vpScience: 1, vpRuins: 3,
    economicTiles: 8, economicTreasury: 36,
  }

  // 形式モデルの検査用の設定。M4a の既定値から、TLC の状態数と Witness の長さを抑えるために次だけを縮める（単価・配点は既定値のまま）:
  //   initialTreasury 0 → 4（初手から建設・徴兵・不発に届く）、施設3種 6 → 4、徴兵 8 → 4、行動枠の閾値 {12, 24} → {6, 12}、
  //   経済勝利 接続8・資金36 → 接続5・資金20（2×6 盤面で到達できる大きさ）。
  pure val F4_MODEL_CONFIG: F4Config = {
    ...F4_M4A_DEFAULT_CONFIG,
    initialTreasury: 4, ecoCost: 4, sciCost: 4, defCost: 4, recruitCost: 4, slotThresholds: Set(6, 12),
    economicTiles: 5, economicTreasury: 20,
  }
}

module f4_rules {
  import f4_types.*

  type VpRecord = {
    connectedTiles: int,
    enclaveTiles: int,
    treasury: int,
    defeatedEnemies: int,
    facilities: int,
    science: int,
    ruins: int,
    total: int,
  }
  type VpState = NoVp | VpOf(PlayerId -> VpRecord)

  pure def isAlive(u: F4Unit): bool = u.hp > 0
  pure def isAt(u: F4Unit, t: TileId): bool = u.isAlive() and u.pos == t
  pure def isOccupied(us: UnitId -> F4Unit, t: TileId): bool = UNIT_IDS.exists(id => isAt(us.get(id), t))
  pure def isEnemyAt(us: UnitId -> F4Unit, p: PlayerId, id: UnitId, t: TileId): bool = us.get(id).owner != p and isAt(us.get(id), t)
  pure def hasEnemyAt(us: UnitId -> F4Unit, p: PlayerId, t: TileId): bool = UNIT_IDS.exists(id => isEnemyAt(us, p, id, t))

  // 消滅した部隊（盤上に出たことは残す）。
  pure def removed(u: F4Unit): F4Unit = {
    ...u, pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set(),
    stationedAtTurnStart: OFF_BOARD, newlyRecruited: false,
  }

  // 手番外の部隊（手番中だけの項目を最小化する。newlyRecruited は次の自手番の開始まで残す）。
  pure def restUnit(u: F4Unit): F4Unit =
    if (u.isAlive()) { ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set() } else u

  // 自手番の開始（V3-08: stationedAtTurnStart をこの時点の位置にする。D-09: newlyRecruited を解除）。
  pure def startUnit(u: F4Unit): F4Unit =
    if (u.isAlive()) {
      ...u, mp: MOVE_LIMIT, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set(u.pos),
      stationedAtTurnStart: u.pos, newlyRecruited: false,
    } else u

  pure def capTraffic(n: int, cap: int): int = if (cap > NO_TRAFFIC_CAP and n > cap) cap else n

  // 実際の進入だけが通行回数を +1 する（#7）。徴兵の出現は進入ではない（通行回数は変えない）。
  pure def enteredF4(ts: TileId -> F4Tile, t: TileId, cap: int): TileId -> F4Tile = {
    val n = capTraffic(ts.get(t).traffic + 1, cap)
    ts.set(t, { ...ts.get(t), traffic: n, hasRoad: n >= ROAD_THRESHOLD })
  }

  // 手番の勢力の生存部隊で、移動力が残り、初めて行動するなら行動枠が残っている（V3-04・V3-Q1）。
  pure def canCommand(us: UnitId -> F4Unit, active: PlayerId, remaining: int, id: UnitId): bool = and {
    us.get(id).owner == active,
    us.get(id).isAlive(),
    us.get(id).mp >= 1,
    us.get(id).actedThisTurn or remaining >= 1,
  }

  pure def slotsAfter(us: UnitId -> F4Unit, remaining: int, id: UnitId): int =
    if (us.get(id).actedThisTurn) remaining else remaining - 1

  pure def canStepMove(g: HexGraph, us: UnitId -> F4Unit, active: PlayerId, remaining: int, id: UnitId, dst: TileId): bool = and {
    canCommand(us, active, remaining, id),
    isAdjacent(g, us.get(id).pos, dst),
    isPassable(g, dst),
    not(isOccupied(us, dst)),
    not(us.get(id).visitedThisTurn.contains(dst)),
  }

  pure def movedUnit(u: F4Unit, dst: TileId): F4Unit = {
    ...u, pos: dst, mp: u.mp - 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: u.visitedThisTurn.union(Set(dst)),
  }

  pure def canMeleeAttack(g: HexGraph, us: UnitId -> F4Unit, active: PlayerId, remaining: int, id: UnitId, target: TileId): bool = and {
    canCommand(us, active, remaining, id),
    isAdjacent(g, us.get(id).pos, target),
    hasEnemyAt(us, active, target),
  }

  // 丘のバフ（M4a-03）: 攻撃側が手番開始から同じ丘にいる（pos == stationedAtTurnStart）。
  pure def hillApplies(g: HexGraph, a: F4Unit): bool = g.feature.get(a.pos) == Hill and a.pos == a.stationedAtTurnStart
  // 森の軽減（M4a-03）: 防衛側がいる目標マスが森。
  pure def forestApplies(g: HexGraph, target: TileId): bool = g.feature.get(target) == Forest

  // 先制ダメージ（M4a-02・M4a-03・M4a-04）: ATK ＋ 丘 ＋ クリティカル − 森 − 防衛施設。最低 1 を保証する。反撃は常に ATK。
  pure def firstStrikeDamage(cfg: F4Config, g: HexGraph, a: F4Unit, target: TileId, targetDefense: bool, crit: bool): int = {
    val raw = ATK + (if (hillApplies(g, a)) cfg.hillBonus else 0) + (if (crit) cfg.critBonus else 0)
      - (if (forestApplies(g, target)) cfg.forestReduce else 0) - (if (targetDefense) cfg.defenseReduce else 0)
    if (raw < 1) 1 else raw
  }

  // 手番開始時の所持金による行動枠ボーナス（D-05）。
  pure def bonusSlots(cfg: F4Config, tr: int): int = cfg.slotThresholds.filter(th => tr >= th).size()
  pure def slotsFor(cfg: F4Config, tr: int): int = cfg.slotsPerTurn + bonusSlots(cfg, tr)

  pure def hasFacility(tl: F4Tile, k: FacilityKind): bool = match k {
    | EconomicFacility => tl.economicFacility
    | ScienceFacility => tl.scienceFacility
    | DefenseFacility => tl.defenseFacility
    | NoFacility => false
  }
  pure def withFacility(tl: F4Tile, k: FacilityKind): F4Tile = match k {
    | EconomicFacility => { ...tl, economicFacility: true }
    | ScienceFacility => { ...tl, scienceFacility: true }
    | DefenseFacility => { ...tl, defenseFacility: true }
    | NoFacility => tl
  }
  pure def facilityCost(cfg: F4Config, k: FacilityKind): int = match k {
    | EconomicFacility => cfg.ecoCost
    | ScienceFacility => cfg.sciCost
    | DefenseFacility => cfg.defCost
    | NoFacility => 0
  }
  pure def facilityCount(tl: F4Tile): int =
    (if (tl.economicFacility) 1 else 0) + (if (tl.scienceFacility) 1 else 0) + (if (tl.defenseFacility) 1 else 0)
  pure val FACILITY_KINDS: Set[FacilityKind] = Set(EconomicFacility, ScienceFacility, DefenseFacility)

  // 先着（M3-02・M4a-07・C-03）: 地形の基礎産出だけ（施設分を除く）。資源マスは資金・科学を加える。
  pure def firstTreasuryOf(cfg: F4Config, g: HexGraph, t: TileId): int =
    cfg.firstArrivalIncome + (if (g.feature.get(t) == Resource) cfg.resFirstT else 0)
  pure def firstScienceOf(cfg: F4Config, g: HexGraph, t: TileId): int = if (g.feature.get(t) == Resource) cfg.resFirstS else 0

  // 安定生産（M3-03・M4a-04・M4a-07）: 接続／飛び地で単価を分ける。首都の科学は接続中の自軍首都だけ。
  pure def stableTreasuryOf(cfg: F4Config, g: HexGraph, tl: F4Tile, t: TileId, conn: bool): int =
    (if (conn) cfg.connectedIncome else cfg.enclaveIncome)
      + (if (g.feature.get(t) == Resource) { if (conn) cfg.resConnT else cfg.resEncT } else 0)
      + (if (tl.economicFacility) { if (conn) cfg.ecoConn else cfg.ecoEnc } else 0)
  pure def stableScienceOf(cfg: F4Config, g: HexGraph, tl: F4Tile, t: TileId, conn: bool, isCapital: bool): int =
    (if (isCapital and conn) cfg.capitalScience else 0)
      + (if (g.feature.get(t) == Resource) { if (conn) cfg.resConnS else cfg.resEncS } else 0)
      + (if (tl.scienceFacility) { if (conn) cfg.sciConn else cfg.sciEnc } else 0)

  pure def adjacencyOf(g: HexGraph): TileId -> Set[TileId] = g.tiles.mapBy(t => neighbors(g, t))

  // M3-04 / C-01: 勢力 p の補給が通れるマス（敵の生存部隊がいない、かつ自領か中立の道路）。
  pure def supplyPassable(ts: TileId -> F4Tile, us: UnitId -> F4Unit, p: PlayerId, t: TileId): bool = and {
    not(hasEnemyAt(us, p, t)),
    or { ts.get(t).owner == Some(p), and { ts.get(t).owner == None, ts.get(t).hasRoad } },
  }

  // TLC 最速形の有界 BFS（F0 と同じ形）。
  pure def bfsBy(adj: TileId -> Set[TileId], n: int, cap: TileId, pass: Set[TileId]): Set[TileId] = {
    val start = if (pass.contains(cap)) Set(cap) else Set()
    range(1, n).foldl(start, (reach, _) => reach.union(pass.filter(u => reach.exists(t => adj.get(t).contains(u)))))
  }

  pure def connectedOf(
    g: HexGraph, adj: TileId -> Set[TileId], caps: PlayerId -> TileId, ts: TileId -> F4Tile, us: UnitId -> F4Unit
  ): PlayerId -> Set[TileId] =
    PLAYERS.mapBy(p => bfsBy(adj, g.tiles.size(), caps.get(p), g.tiles.filter(t => supplyPassable(ts, us, p, t)))
      .filter(t => ts.get(t).owner == Some(p)))

  // P4-05 の独立な基準: 通れるマスの上の隣接関係の推移閉包（Warshall 法）。
  pure def closureByWarshall(tiles: Set[TileId], adj: TileId -> Set[TileId], pass: Set[TileId], cap: TileId): Set[TileId] = {
    val pairs = tuples(pass, pass)
    val rel0 = pairs.filter(((a, b)) => a == b or adj.get(a).contains(b))
    val rel = tiles.fold(rel0, (r, k) => r.union(pairs.filter(((i, j)) => r.contains((i, k)) and r.contains((k, j)))))
    pass.filter(t => rel.contains((cap, t)))
  }

  pure def minOf(s: Set[int]): int = s.fold(1000000, (m, x) => if (x < m) x else m)
  pure def sumOver(s: Set[TileId], f: TileId => int): int = s.fold(0, (acc, t) => acc + f(t))

  // 徴兵の出現候補（D-09 / M4a-05）: 自軍首都と、自軍首都に隣接し補給接続している自国陸マスのうち、生存部隊がいないマス。
  pure def recruitCandidates(
    g: HexGraph, caps: PlayerId -> TileId, ts: TileId -> F4Tile, us: UnitId -> F4Unit, conn: PlayerId -> Set[TileId], p: PlayerId
  ): Set[TileId] = {
    val cap = caps.get(p)
    g.tiles.filter(t => and {
      isPassable(g, t),
      ts.get(t).owner == Some(p),
      or { t == cap, and { isAdjacent(g, cap, t), conn.get(p).contains(t) } },
      not(isOccupied(us, t)),
    })
  }

  // 出現マス: 首都が空いていれば首都、そうでなければタイル ID の最小。
  pure def recruitTileOf(caps: PlayerId -> TileId, p: PlayerId, cands: Set[TileId]): TileId =
    if (cands.contains(caps.get(p))) caps.get(p) else minOf(cands)

  // 徴兵の予備（盤上に出ていない部隊）。1陣営3体の ID 枠なので予備は高々1体（MAX_UNITS_PER_PLAYER = 3）。
  pure def reserveOf(us: UnitId -> F4Unit, p: PlayerId): Set[UnitId] = UNIT_IDS.filter(id => playerOf(id) == p and not(us.get(id).deployed))

  pure def ownedLandOf(lands: Set[TileId], ts: TileId -> F4Tile, p: PlayerId): Set[TileId] = lands.filter(t => ts.get(t).owner == Some(p))
  pure def facilitiesOf(lands: Set[TileId], ts: TileId -> F4Tile, p: PlayerId): int = sumOver(ownedLandOf(lands, ts, p), t => facilityCount(ts.get(t)))

  // 10T VP（M4a-07）: 接続×4＋飛地×2＋資金×1＋撃破×4＋施設数×3＋科学×1＋遺跡探索×3。
  pure def vpRecordOf(
    cfg: F4Config, lands: Set[TileId], ts: TileId -> F4Tile, conn: PlayerId -> Set[TileId], tr: PlayerId -> int,
    sc: PlayerId -> int, ru: PlayerId -> int, df: PlayerId -> int, p: PlayerId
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
      total: 0,
    }
    { ...r, total: r.connectedTiles + r.enclaveTiles + r.treasury + r.defeatedEnemies + r.facilities + r.science + r.ruins }
  }

  pure val ZERO_VP: VpRecord = { connectedTiles: 0, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, facilities: 0, science: 0, ruins: 0, total: 0 }

  // VP → 接続領土数 → 所持資金 → Draw（D-12、M4a-07 で同点基準は従来どおり）。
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

  pure def capitalOutcome(b: F4Board, ts: TileId -> F4Tile): Winner = {
    val aFell = ts.get(b.capitals.get("A")).owner == Some("B")
    val bFell = ts.get(b.capitals.get("B")).owner == Some("A")
    if (aFell and bFell) Draw else if (bFell) WinnerA else if (aFell) WinnerB else NoWinner
  }

  pure def initialF4Tiles(b: F4Board): TileId -> F4Tile =
    b.graph.tiles.mapBy(t => {
      owner: b.territory.get(t), traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false,
      economicFacility: false, scienceFacility: false, defenseFacility: false,
    })

  pure def initialF4Units(b: F4Board): UnitId -> F4Unit = UNIT_IDS.mapBy(id =>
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

module f4_machine {
  import f4_types.*
  import f4_rules.*

  const BOARD: F4Board
  const MAX_TURNS: int
  // 操作できる部隊（通常は UNIT_IDS。10T の縮約 f4_ten_turns では空集合 Set()、f4_two_turns・f4_recruit・Witness では一部だけ）。建設・移動・攻撃に効く。
  const PLOTTABLE: Set[UnitId]
  // 徴兵できる勢力（通常は PLAYERS。縮約・Witness では絞る）。
  const RECRUITERS: Set[PlayerId]
  // true なら lastAction に操作と精算の詳細（攻撃前の最小限の値を含む）を残す。false なら種別と手番の勢力だけ（状態数の抑制）。
  const TRACK_SNAPSHOT: bool
  // true なら Witness 用の履歴（history）を残す。false なら固定値（TLC 全探索用）。
  const TRACK_HISTORY: bool
  // 通行回数の頭打ち（NO_TRAFFIC_CAP なら頭打ちしない。TS と比べるインスタンスは必ず NO_TRAFFIC_CAP）。
  const TRAFFIC_CAP: int
  // true なら近接の先制でクリティカルの有無を非決定に選ぶ（M4a-02。確率は TS の決定論 PRNG が担い、モデルは両方を網羅する）。
  const ALLOW_CRIT: bool
  const CFG: F4Config

  // 直近の1ステップの要約（検査用）。攻撃の preAttacker・preDefenderHp・preTargetDefense は攻撃前の値の写し（P4-08 の独立な計算用）。
  type F4Summary = {
    kind: ActionKind,
    player: PlayerId,
    unit: UnitId,
    fromTile: TileId,
    toTile: TileId,
    facility: FacilityKind,
    recruit: RecruitOutcome,
    crit: bool,
    dealt: int,
    taken: int,
    killed: bool,
    preAttacker: F4Unit,
    preDefenderHp: int,
    preTargetDefense: bool,
    captured: Set[TileId],
    firstArrival: Set[TileId],
    stableConnected: Set[TileId],
    stableEnclave: Set[TileId],
    healed: Set[UnitId],
    ruinsExplored: Set[TileId],
    defenseDestroyed: Set[TileId],
  }

  // 決着後に変わってはならない観測項目のすべて（P4-11）。
  type F4Snapshot = {
    turn: int,
    activePlayer: PlayerId,
    phase: Phase,
    remainingSlots: int,
    maxSlotsThisTurn: int,
    status: GameStatus,
    winner: Winner,
    victoryReason: VictoryReason,
    units: UnitId -> F4Unit,
    tiles: TileId -> F4Tile,
    treasury: PlayerId -> int,
    science: PlayerId -> int,
    exploredRuinsCount: PlayerId -> int,
    connectedTiles: PlayerId -> Set[TileId],
    defeatedEnemyCount: PlayerId -> int,
    vpBreakdown: VpState,
  }

  // Witness 用の履歴（規則の判定には使わない）。
  type F4History = {
    // 丘のバフ（+1）が乗り、森・防衛・クリティカルのない先制（ダメージは ATK + 丘）。
    hillBonusAttack: bool,
    // 森の軽減（-1）が乗り、丘・防衛・クリティカルのない先制。
    forestReducedAttack: bool,
    // 防衛施設のある目標への先制で、軽減の合計が最低ダメージ 1 に切り上がった。
    defenseClampAttack: bool,
    // 徴兵で出現した部隊。
    recruited: Set[UnitId],
    // 徴兵で出現した部隊が、のちの自手番で行動した（移動・攻撃・建設）。
    recruitedActed: bool,
    // 不発ボーナスで手番中に行動枠の閾値を越えたときの、その手番の行動枠上限（越えていなければ 0）。
    crossSlots: PlayerId -> int,
    // 手番終了の先着か安定生産で、資源マスが科学を生んだ。
    resourceScience: bool,
    // 手番終了で、探索済みの遺跡を（その勢力が新しく）領有し、探索ボーナスが再発動しなかった。
    ruinsRecapturedNoBonus: bool,
  }

  // ===== 観測項目（M4a の TS EngineState と1対1） =====
  var turn: int
  var activePlayer: PlayerId
  var phase: Phase
  var remainingSlots: int
  var maxSlotsThisTurn: int
  var status: GameStatus
  var winner: Winner
  var victoryReason: VictoryReason
  var units: UnitId -> F4Unit
  var tiles: TileId -> F4Tile
  var treasury: PlayerId -> int
  var science: PlayerId -> int
  var exploredRuinsCount: PlayerId -> int
  var connectedTiles: PlayerId -> Set[TileId]
  var defeatedEnemyCount: PlayerId -> int
  var vpBreakdown: VpState

  // ===== 検査用の補助変数（規則の判定には使わない） =====
  var lastAction: F4Summary
  var frozen: Set[F4Snapshot]
  var history: F4History

  // 盤面の定数（TLC は起動時に1回だけ評価する）。
  val G: HexGraph = BOARD.graph
  val ADJ: TileId -> Set[TileId] = adjacencyOf(BOARD.graph)
  val LANDS: Set[TileId] = BOARD.graph.tiles.filter(t => isPassable(BOARD.graph, t))

  pure val ZERO_BY_PLAYER: PlayerId -> int = PLAYERS.mapBy(p => 0)
  pure val EMPTY_BY_PLAYER: PlayerId -> Set[TileId] = PLAYERS.mapBy(p => Set())
  pure val BLANK_UNIT: F4Unit = {
    owner: "A", pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set(),
    stationedAtTurnStart: OFF_BOARD, newlyRecruited: false, deployed: false,
  }
  pure val BLANK_UNITS: UnitId -> F4Unit = UNIT_IDS.mapBy(id => { ...BLANK_UNIT, owner: playerOf(id) })
  pure val EMPTY_HISTORY: F4History = {
    hillBonusAttack: false, forestReducedAttack: false, defenseClampAttack: false, recruited: Set(), recruitedActed: false,
    crossSlots: ZERO_BY_PLAYER, resourceScience: false, ruinsRecapturedNoBonus: false,
  }

  def connOf(ts: TileId -> F4Tile, us: UnitId -> F4Unit): PlayerId -> Set[TileId] = connectedOf(G, ADJ, BOARD.capitals, ts, us)

  pure def blankSummary(kind: ActionKind, player: PlayerId): F4Summary = {
    kind: kind, player: player, unit: NO_UNIT, fromTile: OFF_BOARD, toTile: OFF_BOARD, facility: NoFacility, recruit: NoRecruit,
    crit: false, dealt: 0, taken: 0, killed: false, preAttacker: BLANK_UNIT, preDefenderHp: 0, preTargetDefense: false,
    captured: Set(), firstArrival: Set(), stableConnected: Set(), stableEnclave: Set(), healed: Set(), ruinsExplored: Set(),
    defenseDestroyed: Set(),
  }

  // TRACK_SNAPSHOT = false なら種別と手番の勢力だけを残す。
  def rec(s: F4Summary): F4Summary = if (TRACK_SNAPSHOT) s else blankSummary(s.kind, s.player)

  def critChoices: Set[bool] = if (ALLOW_CRIT) Set(false, true) else Set(false)

  // 履歴の更新（TRACK_HISTORY = false なら固定値）。h は呼び出し側が組み立てた次の履歴。
  def hist(h: F4History): F4History = if (TRACK_HISTORY) h else EMPTY_HISTORY

  // 部隊 id の行動（移動・攻撃・建設）で「徴兵した部隊がのちの自手番で行動した」を記録する。
  def histActed(id: UnitId): F4History = { ...history, recruitedActed: history.recruitedActed or history.recruited.contains(id) }

  def snapshotOf(
    t: int, a: PlayerId, ph: Phase, slots: int, maxSlots: int, st: GameStatus, w: Winner, r: VictoryReason, us: UnitId -> F4Unit,
    ts: TileId -> F4Tile, tr: PlayerId -> int, sc: PlayerId -> int, ru: PlayerId -> int, conn: PlayerId -> Set[TileId],
    df: PlayerId -> int, vp: VpState
  ): F4Snapshot = {
    turn: t, activePlayer: a, phase: ph, remainingSlots: slots, maxSlotsThisTurn: maxSlots, status: st, winner: w, victoryReason: r,
    units: us, tiles: ts, treasury: tr, science: sc, exploredRuinsCount: ru, connectedTiles: conn, defeatedEnemyCount: df,
    vpBreakdown: vp,
  }

  val currentSnapshot: F4Snapshot = snapshotOf(
    turn, activePlayer, phase, remainingSlots, maxSlotsThisTurn, status, winner, victoryReason, units, tiles, treasury, science,
    exploredRuinsCount, connectedTiles, defeatedEnemyCount, vpBreakdown,
  )

  action init = {
    val us = initialF4Units(BOARD)
    val ts = initialF4Tiles(BOARD)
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
      lastAction' = rec(blankSummary(NoAction, "A")),
      frozen' = Set(),
      history' = EMPTY_HISTORY,
    }
  }

  // 手番中の操作の共通部分。領有・手番・ターン・決着・遺跡の探索数は変えない。
  action commitInTurn(
    us: UnitId -> F4Unit, ts: TileId -> F4Tile, conn: PlayerId -> Set[TileId], slots: int, maxSlots: int, tr: PlayerId -> int,
    sc: PlayerId -> int, df: PlayerId -> int, s: F4Summary, h: F4History
  ): bool = all {
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = phase,
    remainingSlots' = slots,
    maxSlotsThisTurn' = maxSlots,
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
    lastAction' = rec(s),
    frozen' = frozen,
    history' = hist(h),
  }

  def canAct(id: UnitId): bool = and { status == Playing, phase == PlayerTurn, PLOTTABLE.contains(id) }

  // 1歩の移動（F1）。到着マスの通行回数だけを +1 し、領有は変えない（V3-05）。補給接続は直後に再計算する（I-03）。
  action stepMoveWith(id: UnitId, dst: TileId): bool = all {
    canAct(id),
    canStepMove(G, units, activePlayer, remainingSlots, id, dst),
    {
      nondet us = Set(units.set(id, movedUnit(units.get(id), dst))).oneOf()
      nondet ts = Set(enteredF4(tiles, dst, TRAFFIC_CAP)).oneOf()
      nondet conn = Set(connOf(ts, us)).oneOf()
      commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id), maxSlotsThisTurn, treasury, science, defeatedEnemyCount,
        { ...blankSummary(StepMoveAction, activePlayer), unit: id, fromTile: units.get(id).pos, toTile: dst }, histActed(id))
    },
  }

  action StepMove = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = G.tiles.oneOf()
    stepMoveWith(id, dst)
  }

  // 近接攻撃（F1 #2・M4a-02・M4a-03・M4a-04）: 攻撃側が先制（丘・クリティカル・森・防衛施設を反映し最低 1）。防御側が生き残れば
  // 反撃 ATK（バフ・クリティカルなし）。撃破したときだけ攻撃側が進入する。撃破数は倒した側に数える。
  // critOnCounter = true は負例専用（反撃にもクリティカルを乗せてしまう、M4a-02 違反）。
  // surviveLethalCounter = true は負例専用（致死反撃でも攻撃側を消滅させず HP を下限1で残す、M4a-A01-S03）。
  action attackWithFlags(id: UnitId, target: TileId, crit: bool, critOnCounter: bool, surviveLethalCounter: bool): bool = all {
    canAct(id),
    canMeleeAttack(G, units, activePlayer, remainingSlots, id, target),
    critChoices.contains(crit),
    {
      nondet a = Set(units.get(id)).oneOf()
      nondet defHp = Set(UNIT_IDS.fold(0, (acc, d) => if (isEnemyAt(units, a.owner, d, target)) units.get(d).hp else acc)).oneOf()
      nondet dealt = Set(firstStrikeDamage(CFG, G, a, target, tiles.get(target).defenseFacility, crit)).oneOf()
      val counter = if (critOnCounter and crit) ATK + CFG.critBonus else ATK
      val killed = defHp <= dealt
      val attackerDies = not(killed) and a.hp <= counter and not(surviveLethalCounter)
      nondet us = Set(UNIT_IDS.mapBy(d =>
        if (d == id) {
          if (killed) {
            ...a, pos: target, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: a.visitedThisTurn.union(Set(target)),
          }
          else if (attackerDies) removed(a)
          else { ...a, hp: if (a.hp - counter < 1) 1 else a.hp - counter, mp: 0, actedThisTurn: true }
        }
        else if (isEnemyAt(units, a.owner, d, target)) {
          if (killed) removed(units.get(d)) else { ...units.get(d), hp: defHp - dealt }
        }
        else units.get(d))).oneOf()
      nondet ts = Set(if (killed) enteredF4(tiles, target, TRAFFIC_CAP) else tiles).oneOf()
      nondet conn = Set(connOf(ts, us)).oneOf()
      val df =
        if (killed) defeatedEnemyCount.set(a.owner, defeatedEnemyCount.get(a.owner) + 1)
        else if (attackerDies) defeatedEnemyCount.set(opponent(a.owner), defeatedEnemyCount.get(opponent(a.owner)) + 1)
        else defeatedEnemyCount
      val hill = hillApplies(G, a)
      val forest = forestApplies(G, target)
      val dfn = tiles.get(target).defenseFacility
      val raw = ATK + (if (hill) CFG.hillBonus else 0) + (if (crit) CFG.critBonus else 0)
        - (if (forest) CFG.forestReduce else 0) - (if (dfn) CFG.defenseReduce else 0)
      val h0 = histActed(id)
      commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id), maxSlotsThisTurn, treasury, science, df, {
        ...blankSummary(MeleeAttackAction, activePlayer), unit: id, fromTile: a.pos, toTile: target, crit: crit, dealt: dealt,
        taken: if (killed) 0 else counter, killed: killed, preAttacker: a, preDefenderHp: defHp, preTargetDefense: dfn,
      }, {
        ...h0,
        hillBonusAttack: h0.hillBonusAttack or and { hill, not(forest), not(dfn), not(crit) },
        forestReducedAttack: h0.forestReducedAttack or and { forest, not(hill), not(dfn), not(crit) },
        defenseClampAttack: h0.defenseClampAttack or and { dfn, raw < 1 },
      })
    },
  }

  action attackWith(id: UnitId, target: TileId, crit: bool, critOnCounter: bool): bool =
    attackWithFlags(id, target, crit, critOnCounter, false)

  action meleeAttackWith(id: UnitId, target: TileId, crit: bool): bool = attackWith(id, target, crit, false)

  action MeleeAttack = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    nondet crit = critChoices.oneOf()
    meleeAttackWith(id, target, crit)
  }

  // 施設の建設（D-08 / M4a-04）: 自勢力の生存部隊が滞在する自国陸マスで、歩く前（未行動・未移動・移動力満タン）かつ行動枠と資金があり、
  // 同カテゴリが未建設のときだけ。資金を即時に引き、部隊は行動済み・移動力0、行動枠 -1。補給接続は再計算する（I-03）。
  // afterMove = true は負例専用（移動した部隊にも建設させてしまう、D-08 違反。行動枠は他の操作と同じく初回だけ消費）。
  action buildFacilityWith(id: UnitId, kind: FacilityKind, afterMove: bool): bool = {
    val u = units.get(id)
    val t = u.pos
    all {
      canAct(id),
      kind != NoFacility,
      u.owner == activePlayer,
      isAlive(u),
      if (afterMove) and { u.mp >= 1, u.actedThisTurn or remainingSlots >= 1 }
      else and { not(u.actedThisTurn), not(u.hasMovedThisTurn), u.mp == MOVE_LIMIT, remainingSlots >= 1 },
      LANDS.contains(t),
      tiles.get(t).owner == Some(activePlayer),
      not(hasFacility(tiles.get(t), kind)),
      treasury.get(activePlayer) >= facilityCost(CFG, kind),
      {
        nondet us = Set(units.set(id, { ...u, mp: 0, actedThisTurn: true })).oneOf()
        nondet ts = Set(tiles.set(t, withFacility(tiles.get(t), kind))).oneOf()
        nondet conn = Set(connOf(ts, us)).oneOf()
        commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id), maxSlotsThisTurn,
          treasury.set(activePlayer, treasury.get(activePlayer) - facilityCost(CFG, kind)), science, defeatedEnemyCount,
          { ...blankSummary(BuildFacilityAction, activePlayer), unit: id, fromTile: t, toTile: t, facility: kind }, histActed(id))
      },
    }
  }

  action buildWith(id: UnitId, kind: FacilityKind): bool = buildFacilityWith(id, kind, false)

  action BuildFacility = {
    nondet id = PLOTTABLE.oneOf()
    nondet kind = FACILITY_KINDS.oneOf()
    buildWith(id, kind)
  }

  // 徴兵（D-09 / M4a-05）: 行動枠1と徴兵費が要る。候補（首都、首都に隣接する接続自国陸）に空きがあれば、首都優先・次いで最小 ID の
  // マスへ予備の部隊を newlyRecruited（移動力0・行動済み）で出し、徴兵費を引く。空きがなければ不発: 行動枠1だけを使い、徴兵費は
  // 引かず、資金と科学に小ボーナスを足す。行動枠の上限 maxSlotsThisTurn は手番中に変えない（D-05）。
  // 空きがあっても予備がない（1陣営3体の ID 枠を使い切った）ときは徴兵できない（モデルの有界化。TS の MBT 照合はこの範囲だけ）。
  // actsSameTurn = true は負例専用（新部隊に移動力を与えてしまう、D-09 違反）。
  // slotsFollowTreasury = true は負例専用（不発ボーナスで行動枠の上限を手番中に計算し直してしまう、D-05 違反）。
  action misfireWith(p: PlayerId, slotsFollowTreasury: bool): bool = {
    val tr = treasury.set(p, treasury.get(p) + CFG.misfireT)
    val crossed = slotsFor(CFG, tr.get(p)) > slotsFor(CFG, treasury.get(p))
    val maxSlots = if (slotsFollowTreasury) slotsFor(CFG, tr.get(p)) else maxSlotsThisTurn
    commitInTurn(units, tiles, connectedTiles, remainingSlots - 1 + maxSlots - maxSlotsThisTurn, maxSlots, tr,
      science.set(p, science.get(p) + CFG.misfireS), defeatedEnemyCount,
      { ...blankSummary(RecruitAction, p), recruit: RecruitMisfired },
      { ...history, crossSlots: if (crossed) history.crossSlots.set(p, maxSlotsThisTurn) else history.crossSlots })
  }

  action placeRecruitWith(p: PlayerId, cands: Set[TileId], reserve: Set[UnitId], actsSameTurn: bool): bool = all {
    reserve != Set(),
    {
      nondet rid = reserve.oneOf()
      val t = recruitTileOf(BOARD.capitals, p, cands)
      val fresh = {
        owner: p, pos: t, hp: INITIAL_HP, mp: if (actsSameTurn) MOVE_LIMIT else 0, actedThisTurn: not(actsSameTurn),
        hasMovedThisTurn: false, visitedThisTurn: Set(t), stationedAtTurnStart: t, newlyRecruited: true, deployed: true,
      }
      nondet us = Set(units.set(rid, fresh)).oneOf()
      nondet conn = Set(connOf(tiles, us)).oneOf()
      commitInTurn(us, tiles, conn, remainingSlots - 1, maxSlotsThisTurn, treasury.set(p, treasury.get(p) - CFG.recruitCost),
        science, defeatedEnemyCount,
        { ...blankSummary(RecruitAction, p), unit: rid, toTile: t, recruit: RecruitPlaced },
        { ...history, recruited: history.recruited.union(Set(rid)) })
    },
  }

  action recruitWith(actsSameTurn: bool, slotsFollowTreasury: bool): bool = {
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
        if (cands == Set()) misfireWith(p, slotsFollowTreasury) else placeRecruitWith(p, cands, reserve, actsSameTurn)
      },
    }
  }

  action recruitAct = recruitWith(false, false)
  action Recruit = recruitAct

  // 手番終了（①〜⑧、ファイル冒頭）。keepDefense・doubleRuins・stallAtLimit は負例専用。
  //   keepDefense: 占領しても防衛施設を壊さない（M4a-04 違反）。doubleRuins: 探索済みの遺跡でも探索ボーナスを再付与する（M4a-07 違反）。
  //   stallAtLimit: 10T の B 手番末で終了も手番交代もしない（D-12 違反）。
  action endWith(keepDefense: bool, doubleRuins: bool, stallAtLimit: bool): bool = {
    val p = activePlayer
    val q = opponent(p)
    // ① 領有確定＋先着ボーナス＋遺跡の初回探索＋防衛施設の占領破壊
    nondet stationed = Set(LANDS.filter(t => UNIT_IDS.exists(id => units.get(id).owner == p and isAt(units.get(id), t)))).oneOf()
    nondet capturedTiles = Set(stationed.filter(t => tiles.get(t).owner != Some(p))).oneOf()
    nondet firstTiles = Set(capturedTiles.filter(t => not(tiles.get(t).harvestedThisTurn))).oneOf()
    nondet ruinsTiles = Set(capturedTiles.filter(t => G.feature.get(t) == Ruins and (doubleRuins or not(tiles.get(t).ruinsExplored)))).oneOf()
    nondet destroyed = Set(if (keepDefense) Set() else capturedTiles.filter(t => tiles.get(t).defenseFacility and tiles.get(t).owner == Some(q))).oneOf()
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
    // ④ 安定生産（③で決着したら行わない）
    nondet stableTiles = Set(
      if (capFell) Set() else LANDS.filter(t => ts1.get(t).owner == Some(p) and not(ts1.get(t).harvestedThisTurn))).oneOf()
    nondet stableConn = Set(stableTiles.intersect(conn.get(p))).oneOf()
    nondet stableEnc = Set(stableTiles.exclude(stableConn)).oneOf()
    val cap = BOARD.capitals.get(p)
    nondet tr = Set(treasury.set(p, treasury.get(p) + firstT
      + sumOver(stableTiles, t => stableTreasuryOf(CFG, G, ts1.get(t), t, stableConn.contains(t))))).oneOf()
    nondet sc = Set(science.set(p, science.get(p) + firstS
      + sumOver(stableTiles, t => stableScienceOf(CFG, G, ts1.get(t), t, stableConn.contains(t), t == cap)))).oneOf()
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
    // ⑥ 経済勝利（両勢力、同時達成は Draw）
    val ecoA = conn.get("A").size() >= CFG.economicTiles and tr.get("A") >= CFG.economicTreasury
    val ecoB = conn.get("B").size() >= CFG.economicTiles and tr.get("B") >= CFG.economicTreasury
    nondet ecoWin = Set(if (capFell) NoWinner else if (ecoA and ecoB) Draw else if (ecoA) WinnerA else if (ecoB) WinnerB else NoWinner).oneOf()
    // ⑦ 10T の正式 VP 決着
    val atLimit = p == "B" and turn >= MAX_TURNS
    val vpDecided = not(capFell) and ecoWin == NoWinner and atLimit and not(stallAtLimit)
    val isOver = capFell or ecoWin != NoWinner or vpDecided
    val stalled = not(isOver) and atLimit and stallAtLimit
    nondet vp = Set(if (isOver) PLAYERS.mapBy(r => vpRecordOf(CFG, LANDS, ts2, conn, tr, sc, ru, defeatedEnemyCount, r))
      else PLAYERS.mapBy(r => ZERO_VP)).oneOf()
    nondet w = Set(
      if (capFell) capWin else if (ecoWin != NoWinner) ecoWin else if (vpDecided) vpWinnerOf(vp, conn, tr) else NoWinner).oneOf()
    val reason =
      if (w == Draw) DrawResult else if (capFell) CapitalFall else if (ecoWin != NoWinner) EconomicVictory
      else if (vpDecided) VpVictory else NoReason
    // ⑧ 手番交代（次の勢力の行動枠上限を固定。B の手番の後は turn + 1 と収穫済みの解除）
    val newTurn = not(isOver) and p == "B"
    nondet finalTiles = Set(if (newTurn) ts2.keys().mapBy(t => { ...ts2.get(t), harvestedThisTurn: false }) else ts2).oneOf()
    nondet finalUnits = Set(
      if (isOver) UNIT_IDS.mapBy(id => restUnit(us5.get(id)))
      else UNIT_IDS.mapBy(id => if (us5.get(id).owner == q) startUnit(us5.get(id)) else restUnit(us5.get(id)))).oneOf()
    val finalTurn = if (newTurn) turn + 1 else turn
    val finalActive = if (isOver) p else q
    val finalPhase = if (isOver) GameOver else PlayerTurn
    val nextSlots = slotsFor(CFG, tr.get(q))
    val finalSlots = if (isOver) 0 else nextSlots
    val finalMaxSlots = if (isOver) 0 else nextSlots
    val finalStatus = if (isOver) Finished else Playing
    val finalVp = if (isOver) VpOf(vp) else NoVp
    val stableAll = firstTiles.union(stableTiles)
    all {
      status == Playing,
      phase == PlayerTurn,
      if (stalled) all {
        turn' = turn, activePlayer' = activePlayer, phase' = phase, remainingSlots' = remainingSlots,
        maxSlotsThisTurn' = maxSlotsThisTurn, status' = status, winner' = winner, victoryReason' = victoryReason, units' = units,
        tiles' = tiles, treasury' = treasury, science' = science, exploredRuinsCount' = exploredRuinsCount,
        connectedTiles' = connectedTiles, defeatedEnemyCount' = defeatedEnemyCount, vpBreakdown' = vpBreakdown,
        lastAction' = lastAction, frozen' = frozen, history' = history,
      } else all {
        turn' = finalTurn,
        activePlayer' = finalActive,
        phase' = finalPhase,
        remainingSlots' = finalSlots,
        maxSlotsThisTurn' = finalMaxSlots,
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
        lastAction' = rec({
          ...blankSummary(EndPlayerTurnAction, p), captured: capturedTiles, firstArrival: firstTiles, stableConnected: stableConn,
          stableEnclave: stableEnc, healed: healed, ruinsExplored: ruinsTiles, defenseDestroyed: destroyed,
        }),
        frozen' =
          if (isOver) Set(snapshotOf(finalTurn, finalActive, finalPhase, finalSlots, finalMaxSlots, finalStatus, w, reason, finalUnits,
            finalTiles, tr, sc, ru, conn, defeatedEnemyCount, finalVp))
          else frozen,
        history' = hist({
          ...history,
          resourceScience: history.resourceScience or stableAll.exists(t => G.feature.get(t) == Resource),
          ruinsRecapturedNoBonus: history.ruinsRecapturedNoBonus
            or capturedTiles.exists(t => and { G.feature.get(t) == Ruins, tiles.get(t).ruinsExplored, not(ruinsTiles.contains(t)) }),
        }),
      },
    }
  }

  action EndPlayerTurn = endWith(false, false, false)

  // 決着後は観測項目を何も変えない（P4-11）。thaw は負例専用（資金を書き換えてしまう）。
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
    lastAction' = rec(blankSummary(StayFinishedAction, activePlayer)),
    frozen' = frozen,
    history' = history,
  }

  action stayFinished = stayWith(false)

  action step = any { StepMove, MeleeAttack, BuildFacility, Recruit, EndPlayerTurn, stayFinished }

  // ===== 負例専用の壊れた遷移（検査が空虚でないことを TLC で確かめる） =====

  // 移動後建設: 移動した部隊にも建設させる（D-08 違反）→ P4-07・propF4Transitions。
  action BuildAfterMove = {
    nondet id = PLOTTABLE.oneOf()
    nondet kind = FACILITY_KINDS.oneOf()
    buildFacilityWith(id, kind, true)
  }
  action stepBuildAfterMove = any { StepMove, MeleeAttack, BuildAfterMove, Recruit, EndPlayerTurn, stayFinished }

  // 防衛施設の残存: 占領しても防衛施設を壊さない（M4a-04 違反）→ propF4Transitions。
  action stepKeepDefenseOnCapture = any { StepMove, MeleeAttack, BuildFacility, Recruit, endWith(true, false, false), stayFinished }

  // 遺跡の二重探索: 探索済みの遺跡でも探索ボーナスを再付与する（M4a-07 違反）→ P4-10。
  action stepDoubleRuins = any { StepMove, MeleeAttack, BuildFacility, Recruit, endWith(false, true, false), stayFinished }

  // 徴兵の同T行動: 新部隊に移動力を与えて同じ手番に行動させる（D-09 違反）→ P4-02。
  action stepRecruitActsSameTurn = any { StepMove, MeleeAttack, BuildFacility, recruitWith(true, false), EndPlayerTurn, stayFinished }

  // 手番中の枠再計算: 不発ボーナスで行動枠の上限を手番中に増やす（D-05 違反）→ propF4Transitions。
  action stepSlotsFollowTreasury = any { StepMove, MeleeAttack, BuildFacility, recruitWith(false, true), EndPlayerTurn, stayFinished }

  // 反撃クリティカル: 反撃にもクリティカルを乗せる（M4a-02 違反）→ P4-08。
  action MeleeAttackCritCounter = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    nondet crit = critChoices.oneOf()
    attackWith(id, target, crit, true)
  }
  action stepCritOnCounter = any { StepMove, MeleeAttackCritCounter, BuildFacility, Recruit, EndPlayerTurn, stayFinished }

  // 致死反撃の生存: 反撃で HP が尽きる攻撃側を消滅させず、HP1 で攻撃元に残す（撃破数も増えない）→ P4-08・propF4Transitions。
  action MeleeAttackSurviveLethalCounter = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    nondet crit = critChoices.oneOf()
    attackWithFlags(id, target, crit, false, true)
  }
  action stepSurviveLethalCounter = any { StepMove, MeleeAttackSurviveLethalCounter, BuildFacility, Recruit, EndPlayerTurn, stayFinished }

  // 決着後状態変更: 決着後に資金を書き換える → P4-11。
  action stepThawFinished = any { StepMove, MeleeAttack, BuildFacility, Recruit, EndPlayerTurn, stayWith(true) }

  // 10T 停留: 10T の B 手番末で終了しない（D-12 違反）→ 時相 P4-12。
  action stepStallAtLimit = any { StepMove, MeleeAttack, BuildFacility, Recruit, endWith(false, false, true), stayFinished }

  // ===== 不変条件 P4-01〜P4-12 =====
  // 遷移前後の比較は時相性質 propF4Transitions に置く。不変条件は1状態の整合と、要約（TRACK_SNAPSHOT = true のとき）の整合を見る。

  val la = lastAction
  val afterEnd = TRACK_SNAPSHOT and la.kind == EndPlayerTurnAction
  pure def stableOf(s: F4Summary): Set[TileId] = s.stableConnected.union(s.stableEnclave)

  def capitalFallen(ts: TileId -> F4Tile): bool = capitalOutcome(BOARD, ts) != NoWinner
  def meetsEconomic(p: PlayerId): bool =
    connectedTiles.get(p).size() >= CFG.economicTiles and treasury.get(p) >= CFG.economicTreasury
  val maxSlotsBound: int = CFG.slotsPerTurn + CFG.slotThresholds.size()

  // P4-01: 1マスに生存部隊は高々1体。
  val invF4_P01_NoStacking = UNIT_IDS.forall(a => UNIT_IDS.forall(b =>
    (a != b and isAlive(units.get(a)) and isAlive(units.get(b))) implies units.get(a).pos != units.get(b).pos))

  // P4-02: 行動枠（D-05 の上限の範囲）・移動力・手番中だけの項目・徴兵した部隊の行動不可（D-09）。
  val invF4_P02_SlotsAndMp = and {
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
        // 徴兵した手番のうちは移動力0・行動済みで、移動・攻撃・建設できない（D-09）。
        (status == Playing and u.owner == activePlayer and u.newlyRecruited) implies and { u.mp == 0, u.actedThisTurn },
        // 相手の手番に入る時点で newlyRecruited が残るのは、直前の手番に徴兵した側の部隊だけ（次の自手番の開始で解除）。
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

  // P4-03: 部隊の整合。予備（未配置）は盤外、撃破された部隊も盤外、移動していない生存部隊は自領にいる（領有は手番終了でだけ変わる）。
  val invF4_P03_UnitsAndOwnership = and {
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      and {
        u.owner == playerOf(id),
        isAlive(u) iff u.pos != OFF_BOARD,
        isAlive(u) implies and { u.deployed, LANDS.contains(u.pos), LANDS.contains(u.stationedAtTurnStart) },
        not(isAlive(u)) implies and { u.stationedAtTurnStart == OFF_BOARD, not(u.newlyRecruited) },
        not(u.deployed) implies and { u.hp == 0, not(BOARD.placement.keys().contains(id)) },
      }
    }),
    PLAYERS.forall(p => UNIT_IDS.filter(id => playerOf(id) == p and units.get(id).deployed).size() <= MAX_UNITS_PER_PLAYER),
    status == Playing implies UNIT_IDS.forall(id => {
      val u = units.get(id)
      (isAlive(u) and not(u.hasMovedThisTurn)) implies tiles.get(u.pos).owner == Some(u.owner)
    }),
    afterEnd implies la.captured.forall(t => and { LANDS.contains(t), tiles.get(t).owner == Some(la.player) }),
  }

  // P4-04: 道路は通行回数が閾値に達したマスとちょうど一致する。
  val invF4_P04_RoadConsistency = tiles.keys().forall(t => and {
    tiles.get(t).traffic >= 0,
    tiles.get(t).hasRoad == (tiles.get(t).traffic >= ROAD_THRESHOLD),
  })

  def p05Pass(p: PlayerId, t: TileId): bool = and {
    UNIT_IDS.forall(id => isAt(units.get(id), t) implies units.get(id).owner == p),
    or { tiles.get(t).owner == Some(p), and { tiles.get(t).owner == None, tiles.get(t).hasRoad } },
  }

  // P4-05: 補給接続は、BFS と独立な推移閉包（Warshall 法）で首都から届く自領とちょうど一致する。
  val invF4_P05_SupplyClosure = PLAYERS.forall(p =>
    connectedTiles.get(p) == closureByWarshall(G.tiles, ADJ, G.tiles.filter(t => p05Pass(p, t)), BOARD.capitals.get(p))
      .filter(t => tiles.get(t).owner == Some(p)))

  // P4-06: 収穫済みの整合（M3-02・C-03）。A の手番中は収穫済みがない。収穫済みは領有された陸だけ。手番終了の要約では、
  // 先着は新規領有の部分集合で、先着と安定生産は重ならず、どちらも収穫済みになる（1T1回）。
  val invF4_P06_HarvestOnce = and {
    (status == Playing and activePlayer == "A") implies tiles.keys().forall(t => not(tiles.get(t).harvestedThisTurn)),
    tiles.keys().forall(t => tiles.get(t).harvestedThisTurn implies and { LANDS.contains(t), tiles.get(t).owner != None }),
    afterEnd implies and {
      la.firstArrival.subseteq(la.captured),
      la.firstArrival.intersect(stableOf(la)) == Set(),
      // 未決着の B の手番終了（ターンが進む）以外では、精算で収入を得たマスはすべて収穫済み。
      (status == Finished or activePlayer == "B") implies la.firstArrival.union(stableOf(la)).forall(t => tiles.get(t).harvestedThisTurn),
    },
  }

  // P4-07: 施設（D-08・M4a-04）。施設は領有された陸マスだけにあり、建設の要約は「歩く前の部隊が自国陸マスに建てた」ことと一致する
  // （移動後建設の禁止。建設直後の部隊は未移動・移動力0・行動済みで、そのマスに同カテゴリの施設がある）。
  val invF4_P07_Facilities = and {
    tiles.keys().forall(t => facilityCount(tiles.get(t)) > 0 implies and { LANDS.contains(t), tiles.get(t).owner != None }),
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
      }
    },
  }

  // P4-08: HP の範囲と自動回復、近接の先制ダメージ式（M4a-02・M4a-03・M4a-04）。要約に残した攻撃前の値から、
  // 先制 = max(1, ATK ＋ 丘 ＋ クリティカル − 森 − 防衛) と反撃 = ATK（クリティカル・バフなし）を独立に計算し直して比べる。
  // 反撃で攻撃前 HP が尽きる攻撃側は HP0・盤外・stationedAtTurnStart も盤外・newlyRecruited なしの消滅状態になる。
  val invF4_P08_HpAndCombat = and {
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
        la.dealt >= 1,
        la.killed iff la.preDefenderHp <= want,
        la.taken == (if (la.killed) 0 else ATK),
        la.killed implies units.get(la.unit).pos == la.toTile,
        not(la.killed) implies UNIT_IDS.exists(d => and {
          units.get(d).owner != la.player, isAt(units.get(d), la.toTile), units.get(d).hp == la.preDefenderHp - want,
        }),
        (not(la.killed) and a.hp > ATK) implies units.get(la.unit).hp == a.hp - ATK,
        // 致死反撃（M4a-A01-S03）: 先制で撃破できず攻撃前 HP が反撃以下なら、攻撃側は消滅する（撃破数の +1 は P4-09 が照合する）。
        (not(la.killed) and a.hp <= ATK) implies {
          val u = units.get(la.unit)
          and { u.hp == 0, u.pos == OFF_BOARD, u.stationedAtTurnStart == OFF_BOARD, not(u.newlyRecruited) }
        },
      }
    },
    afterEnd implies la.healed.forall(id => and {
      units.get(id).owner == la.player, isAlive(units.get(id)), connectedTiles.get(la.player).contains(units.get(id).pos),
    }),
  }

  def vpNow: PlayerId -> VpRecord =
    PLAYERS.mapBy(r => vpRecordOf(CFG, LANDS, tiles, connectedTiles, treasury, science, exploredRuinsCount, defeatedEnemyCount, r))

  // P4-09: 決着の理由と勝者・拡張 VP 内訳・撃破数の整合（M4a-07）。撃破数は、盤上に出たことがあり倒された相手の部隊の数。
  val invF4_P09_VictoryAndVp = {
    val capW = capitalOutcome(BOARD, tiles)
    val ecoA = meetsEconomic("A")
    val ecoB = meetsEconomic("B")
    val ecoW = if (ecoA and ecoB) Draw else if (ecoA) WinnerA else if (ecoB) WinnerB else NoWinner
    and {
      PLAYERS.forall(p => defeatedEnemyCount.get(p) ==
        UNIT_IDS.filter(id => playerOf(id) != p and units.get(id).deployed and not(isAlive(units.get(id)))).size()),
      (status == Playing) iff (vpBreakdown == NoVp),
      status == Finished implies vpBreakdown == VpOf(vpNow),
      (winner == Draw) iff (victoryReason == DrawResult),
      status == Playing implies capW == NoWinner,
      (afterEnd and status == Playing) implies ecoW == NoWinner,
      status == Finished implies and {
        capW != NoWinner implies winner == capW,
        victoryReason == CapitalFall implies capW == winner,
        victoryReason == EconomicVictory implies and { capW == NoWinner, ecoW == winner },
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

  // P4-10: 地形（7地形）。海・山は非占有・中立・通行0・道路なし・未収穫・施設なし・遺跡なし。遺跡の探索済みは遺跡マスだけで、
  // 一度探索された遺跡は誰かの領有（中立へ戻らない）。両勢力の探索数の合計は探索済みの遺跡マスの数とちょうど一致する（高々1回）。
  val invF4_P10_TerrainAndRuins = and {
    G.tiles.forall(t => not(LANDS.contains(t)) implies and {
      tiles.get(t).owner == None, tiles.get(t).traffic == 0, not(tiles.get(t).hasRoad), not(tiles.get(t).harvestedThisTurn),
      facilityCount(tiles.get(t)) == 0, not(tiles.get(t).ruinsExplored), UNIT_IDS.forall(id => not(isAt(units.get(id), t))),
    }),
    G.tiles.forall(t => tiles.get(t).ruinsExplored implies and { G.feature.get(t) == Ruins, tiles.get(t).owner != None }),
    exploredRuinsCount.get("A") + exploredRuinsCount.get("B") == G.tiles.filter(t => tiles.get(t).ruinsExplored).size(),
    PLAYERS.forall(p => and { exploredRuinsCount.get(p) >= 0, science.get(p) >= 0, treasury.get(p) >= 0 }),
    afterEnd implies la.ruinsExplored.forall(t => and { G.feature.get(t) == Ruins, la.captured.contains(t), tiles.get(t).ruinsExplored }),
  }

  // P4-11: 決着後は GameOver・残り枠0で、決着時の写しと観測16項目がすべて一致する。
  val invF4_P11_FinishedFrozen =
    if (status == Finished) and { frozen == Set(currentSnapshot), phase == GameOver, remainingSlots == 0 }
    else and { frozen == Set(), phase == PlayerTurn }

  // P4-12: ターンは 1..MAX_TURNS。進行中と決着の整合。
  val invF4_P12_TurnBounded = and {
    1 <= turn,
    turn <= MAX_TURNS,
    (status == Playing) iff (winner == NoWinner),
    (status == Playing) iff (victoryReason == NoReason),
  }

  val allInvariants = and {
    invF4_P01_NoStacking, invF4_P02_SlotsAndMp, invF4_P03_UnitsAndOwnership, invF4_P04_RoadConsistency,
    invF4_P05_SupplyClosure, invF4_P06_HarvestOnce, invF4_P07_Facilities, invF4_P08_HpAndCombat,
    invF4_P09_VictoryAndVp, invF4_P10_TerrainAndRuins, invF4_P11_FinishedFrozen, invF4_P12_TurnBounded,
  }

  // ===== 時相性質（TLC。要約 lastAction を使わず、遷移前後の観測項目だけで判定する） =====

  val vars = (
    turn, activePlayer, phase, remainingSlots, maxSlotsThisTurn, status, winner, victoryReason, units, tiles, treasury, science,
    exploredRuinsCount, connectedTiles, defeatedEnemyCount, vpBreakdown, lastAction, frozen, history,
  )

  val posMap: UnitId -> TileId = UNIT_IDS.mapBy(id => if (isAlive(units.get(id))) units.get(id).pos else OFF_BOARD)
  val ownerMap: TileId -> Owner = tiles.keys().mapBy(t => tiles.get(t).owner)
  val harvestMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).harvestedThisTurn)
  val ruinsMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).ruinsExplored)
  val ecoMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).economicFacility)
  val sciMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).scienceFacility)
  val defMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).defenseFacility)
  val deployedMap: UnitId -> bool = UNIT_IDS.mapBy(id => units.get(id).deployed)
  val hpMap: UnitId -> int = UNIT_IDS.mapBy(id => units.get(id).hp)
  val freshMap: UnitId -> bool = UNIT_IDS.mapBy(id => units.get(id).newlyRecruited)
  val mpMap: UnitId -> int = UNIT_IDS.mapBy(id => units.get(id).mp)
  val actedMap: UnitId -> bool = UNIT_IDS.mapBy(id => units.get(id).actedThisTurn)
  val aliveMap: UnitId -> bool = UNIT_IDS.mapBy(id => isAlive(units.get(id)))

  // ---- 手番終了の精算を、endWith とは別に生の前状態から計算する ----
  // 手番の勢力の生存部隊がいる陸マス。
  val endStationed: Set[TileId] = LANDS.filter(t => UNIT_IDS.exists(id => units.get(id).owner == activePlayer and posMap.get(id) == t))
  val endCaptured: Set[TileId] = endStationed.filter(t => tiles.get(t).owner != Some(activePlayer))
  val ownersAfterEnd: TileId -> Owner = ownerMap.keys().mapBy(t => if (endStationed.contains(t)) Some(activePlayer) else ownerMap.get(t))
  // 先着: 新規領有かつ未収穫（地形基礎産出のみ）。遺跡: 新規領有かつ未探索の遺跡。
  val endFirst: Set[TileId] = endCaptured.filter(t => not(tiles.get(t).harvestedThisTurn))
  val endRuins: Set[TileId] = endCaptured.filter(t => and { G.feature.get(t) == Ruins, not(tiles.get(t).ruinsExplored) })
  // 防衛施設の破壊: 相手の領有から手番の勢力の領有へ移るマスの防衛施設。
  val endDestroyed: Set[TileId] = endCaptured.filter(t => and { tiles.get(t).defenseFacility, tiles.get(t).owner == Some(opponent(activePlayer)) })
  val endCapitalFalls: bool = PLAYERS.exists(r => ownersAfterEnd.get(BOARD.capitals.get(r)) == Some(opponent(r)))
  val endStable: Set[TileId] =
    if (endCapitalFalls) Set()
    else LANDS.filter(t => and { ownersAfterEnd.get(t) == Some(activePlayer), not(tiles.get(t).harvestedThisTurn), not(endFirst.contains(t)) })
  // 精算後の施設（防衛だけが破壊され、経済・科学は占領側が引き継ぐ）。安定生産はこの施設で数える。
  def tileAfterEnd(t: TileId): F4Tile = { ...tiles.get(t), defenseFacility: tiles.get(t).defenseFacility and not(endDestroyed.contains(t)) }
  def endTreasuryIncome(connAfter: Set[TileId]): int =
    sumOver(endFirst, t => CFG.firstArrivalIncome + (if (G.feature.get(t) == Resource) CFG.resFirstT else 0))
      + CFG.ruinsT * endRuins.size()
      + sumOver(endStable, t => {
        val c = connAfter.contains(t)
        (if (c) CFG.connectedIncome else CFG.enclaveIncome)
          + (if (G.feature.get(t) == Resource) { if (c) CFG.resConnT else CFG.resEncT } else 0)
          + (if (tiles.get(t).economicFacility) { if (c) CFG.ecoConn else CFG.ecoEnc } else 0)
      })
  def endScienceIncome(connAfter: Set[TileId]): int =
    sumOver(endFirst, t => if (G.feature.get(t) == Resource) CFG.resFirstS else 0)
      + CFG.ruinsS * endRuins.size()
      + sumOver(endStable, t => {
        val c = connAfter.contains(t)
        (if (c and t == BOARD.capitals.get(activePlayer)) CFG.capitalScience else 0)
          + (if (G.feature.get(t) == Resource) { if (c) CFG.resConnS else CFG.resEncS } else 0)
          + (if (tiles.get(t).scienceFacility) { if (c) CFG.sciConn else CFG.sciEnc } else 0)
      })
  val harvestAfterEnd: TileId -> bool = harvestMap.keys().mapBy(t => harvestMap.get(t) or endFirst.contains(t) or endStable.contains(t))
  val noHarvest: TileId -> bool = harvestMap.keys().mapBy(t => false)

  // ---- 手番中のステップの分類（生の前後状態から） ----
  // 建設: 施設が1つ増えたマス（施設は手番中に減らない）。徴兵: 新しく盤上に出た部隊。不発: 部隊が何も変わらず行動枠だけが1つ減る。
  val facMap: TileId -> int = tiles.keys().mapBy(t => facilityCount(tiles.get(t)))
  pure def builtTilesOf(before: TileId -> int, after: TileId -> int): Set[TileId] = before.keys().filter(t => after.get(t) > before.get(t))
  pure def recruitedOf(before: UnitId -> bool, after: UnitId -> bool): Set[UnitId] = before.keys().filter(id => after.get(id) and not(before.get(id)))
  pure def addedCost(cfg: F4Config, eb: bool, ea: bool, sb: bool, sa: bool, db: bool, da: bool): int =
    (if (ea and not(eb)) cfg.ecoCost else 0) + (if (sa and not(sb)) cfg.sciCost else 0) + (if (da and not(db)) cfg.defCost else 0)
  // 歩く前（D-08）: 手番の勢力の生存部隊が、未行動・未移動・移動力満タンでいるマス。
  val readyTiles: Set[TileId] = LANDS.filter(t => UNIT_IDS.exists(id => and {
    units.get(id).owner == activePlayer, isAt(units.get(id), t), not(units.get(id).actedThisTurn), not(units.get(id).hasMovedThisTurn),
    units.get(id).mp == MOVE_LIMIT,
  }))
  val freeRecruitTiles: Set[TileId] = recruitCandidates(G, BOARD.capitals, tiles, units, connectedTiles, activePlayer)

  pure def keepsTrue(before: TileId -> bool, after: TileId -> bool): bool = before.keys().forall(t => before.get(t) implies after.get(t))
  pure def hpNonIncreasing(dep: UnitId -> bool, before: UnitId -> int, after: UnitId -> int): bool =
    dep.keys().forall(id => dep.get(id) implies after.get(id) <= before.get(id))
  // 手番の勢力の部隊が手番中のステップの前後とも生存しているなら、HP は変わらないか、反撃 ATK だけ減って1以上残る
  // （反撃で HP が尽きるなら消滅しなければならない。M4a-A01-S03）。
  pure def ownHpAfterCounterOk(
    p: PlayerId, atk: int, aliveB: UnitId -> bool, aliveA: UnitId -> bool, before: UnitId -> int, after: UnitId -> int
  ): bool =
    before.keys().forall(id => and { playerOf(id) == p, aliveB.get(id), aliveA.get(id) } implies or {
      after.get(id) == before.get(id),
      and { after.get(id) == before.get(id) - atk, after.get(id) >= 1 },
    })
  pure def noneFresh(q: PlayerId, after: UnitId -> bool): bool = after.keys().forall(id => playerOf(id) == q implies not(after.get(id)))

  // 手番中のステップの、施設・徴兵・不発・資金・科学の検査（下の 1. の後半）。前後の値をすべて引数で受け取る。
  pure def inTurnStepOk(
    cfg: F4Config, p: PlayerId, cap: TileId, ready: Set[TileId], free: Set[TileId], ownerB: TileId -> Owner,
    facB: TileId -> int, facA: TileId -> int, ecoB: TileId -> bool, ecoA: TileId -> bool, sciB: TileId -> bool, sciA: TileId -> bool,
    defB: TileId -> bool, defA: TileId -> bool, depB: UnitId -> bool, unitsUnchanged: bool, depA: UnitId -> bool,
    posA: UnitId -> TileId, mpA: UnitId -> int, actedA: UnitId -> bool, freshA: UnitId -> bool, hpA: UnitId -> int,
    slotsB: int, slotsA: int, trB: PlayerId -> int, trA: PlayerId -> int, scB: PlayerId -> int, scA: PlayerId -> int
  ): bool = {
    val built = facB.keys().filter(t => facA.get(t) > facB.get(t))
    val fresh = depB.keys().filter(id => depA.get(id) and not(depB.get(id)))
    val misfire = unitsUnchanged and slotsA == slotsB - 1
    val q = opponent(p)
    and {
      built.size() <= 1,
      built.forall(t => and { ready.contains(t), ownerB.get(t) == Some(p), facA.get(t) == facB.get(t) + 1, slotsA == slotsB - 1 }),
      fresh.size() <= 1,
      fresh.forall(id => and {
        playerOf(id) == p, free != Set(), slotsA == slotsB - 1,
        posA.get(id) == (if (free.contains(cap)) cap else minOf(free)),
        mpA.get(id) == 0, actedA.get(id), freshA.get(id), hpA.get(id) == INITIAL_HP,
      }),
      misfire implies and { free == Set(), trB.get(p) >= cfg.recruitCost },
      trA.get(p) == trB.get(p)
        - sumOver(built, t => addedCost(cfg, ecoB.get(t), ecoA.get(t), sciB.get(t), sciA.get(t), defB.get(t), defA.get(t)))
        - (if (fresh != Set()) cfg.recruitCost else 0) + (if (misfire) cfg.misfireT else 0),
      scA.get(p) == scB.get(p) + (if (misfire) cfg.misfireS else 0),
      trA.get(q) == trB.get(q),
      scA.get(q) == scB.get(q),
    }
  }

  //   1. 同じ手番の中のステップでは、領有・収穫済み・遺跡・探索数・行動枠の上限（D-05）が変わらず、盤上の部隊の HP は増えず、
  //      施設は減らない。手番の勢力の生存し続ける部隊の HP は不変か反撃 ATK だけ減って1以上（反撃で尽きれば消滅する）。施設が増えるのは1マス1カテゴリだけで、そのマスに歩く前の部隊がいて（D-08）自国陸マスであり、
  //      手番の勢力の資金がその施設の費用だけ即時に減る。徴兵は1体だけ、出現マスは候補のうち首都優先・次いで最小 ID、
  //      新部隊は移動力0・行動済み・newlyRecruited で、徴兵費だけ資金が減る。部隊が何も変わらず行動枠だけ減るステップは不発で、
  //      候補に空きがなく、資金と科学が小ボーナスだけ増える（徴兵費は消費しない）。それ以外の資金・科学は変わらず、相手の資金・科学も変わらない。
  //   2. 手番の切り替わり・決着では、手番の勢力の生存部隊がいた陸マスだけが手番の勢力の領有になる。相手から奪ったマスの防衛施設だけが
  //      破壊され、経済・科学の施設はそのまま残る。遺跡は新規領有かつ未探索のときだけ1回探索される。資金・科学の増分は、生の前状態から
  //      計算した精算（先着は地形基礎だけ・遺跡・安定生産は施設込み、接続／飛び地の単価区分）と厳密に一致し、相手は変わらない。
  //      収穫済みは F0 と同じ（同じターン内は精算のマスが加わり、ターンが進むと全解除）。決着しなければ次の勢力の行動枠の上限は
  //      その勢力の所持金から計算した値で、残り枠も同じ。次の勢力の部隊の newlyRecruited は解除される。
  //   3. 10T（MAX_TURNS）の B 手番は、手番交代せず決着して終わる。
  //   4. 決着後は観測16項目を何も変えない（P4-11）。
  temporal propF4Transitions = always(and {
    (status == Playing and next(status) == Playing and next(turn) == turn and next(activePlayer) == activePlayer)
      implies and {
        next(ownerMap) == ownerMap, next(harvestMap) == harvestMap, next(ruinsMap) == ruinsMap,
        next(exploredRuinsCount) == exploredRuinsCount, next(maxSlotsThisTurn) == maxSlotsThisTurn,
        hpNonIncreasing(deployedMap, hpMap, next(hpMap)),
        ownHpAfterCounterOk(activePlayer, ATK, aliveMap, next(aliveMap), hpMap, next(hpMap)),
        keepsTrue(ecoMap, next(ecoMap)), keepsTrue(sciMap, next(sciMap)), keepsTrue(defMap, next(defMap)),
        inTurnStepOk(CFG, activePlayer, BOARD.capitals.get(activePlayer), readyTiles, freeRecruitTiles, ownerMap,
          facMap, next(facMap), ecoMap, next(ecoMap), sciMap, next(sciMap), defMap, next(defMap),
          deployedMap, next(units) == units, next(deployedMap), next(posMap), next(mpMap), next(actedMap), next(freshMap), next(hpMap),
          remainingSlots, next(remainingSlots), treasury, next(treasury), science, next(science)),
      },
    (status == Playing and not(and { next(status) == Playing, next(turn) == turn, next(activePlayer) == activePlayer }))
      implies {
        val p = activePlayer
        and {
          next(ownerMap) == ownersAfterEnd,
          next(defMap) == defMap.keys().mapBy(t => defMap.get(t) and not(endDestroyed.contains(t))),
          next(ecoMap) == ecoMap,
          next(sciMap) == sciMap,
          next(ruinsMap) == ruinsMap.keys().mapBy(t => ruinsMap.get(t) or endRuins.contains(t)),
          next(exploredRuinsCount) == exploredRuinsCount.set(p, exploredRuinsCount.get(p) + endRuins.size()),
          next(treasury) == treasury.set(p, treasury.get(p) + endTreasuryIncome(next(connectedTiles).get(p))),
          next(science) == science.set(p, science.get(p) + endScienceIncome(next(connectedTiles).get(p))),
          next(harvestMap) == (if (next(turn) == turn) harvestAfterEnd else noHarvest),
          next(status) == Playing implies and {
            next(activePlayer) == opponent(p),
            next(maxSlotsThisTurn) == slotsFor(CFG, next(treasury).get(opponent(p))),
            next(remainingSlots) == next(maxSlotsThisTurn),
            noneFresh(opponent(p), next(freshMap)),
          },
        }
      },
    (status == Playing and activePlayer == "B" and turn >= MAX_TURNS) implies next(activePlayer) == "B",
    status == Finished implies and {
      next(turn) == turn, next(activePlayer) == activePlayer, next(phase) == phase, next(remainingSlots) == remainingSlots,
      next(maxSlotsThisTurn) == maxSlotsThisTurn, next(status) == status, next(winner) == winner,
      next(victoryReason) == victoryReason, next(units) == units, next(tiles) == tiles, next(treasury) == treasury,
      next(science) == science, next(exploredRuinsCount) == exploredRuinsCount, next(connectedTiles) == connectedTiles,
      next(defeatedEnemyCount) == defeatedEnemyCount, next(vpBreakdown) == vpBreakdown,
    },
  }.orKeep(vars))

  // P4-12: 公平性（weakFair）のもとで、必ず決着する。
  temporal propF4_P12_EventuallyFinished = step.weakFair(vars).implies(eventually(status == Finished))
  // 負例専用: 停留する step でも同じ性質を主張する（TLC が違反を見つけることが期待結果）。
  temporal propF4_P12_EventuallyFinishedStall = stepStallAtLimit.weakFair(vars).implies(eventually(status == Finished))
}

// MBT・シミュレーション用（TLC の全探索はしない）: 2×6・2ターン・全6部隊を操作・両勢力が徴兵・クリティカルあり・要約あり・頭打ちなし。
// quint run --mbt のトレース生成（formal:simulate:f4・M4a-T03）と、規則の run テストの大半はこのインスタンスで行う。
// 同じ設定の TLC 全探索は 4部隊・徴兵なしでも5分で 75万 distinct・待ち行列増加中と10分以内に収まらなかった（M4a-T01 実測、ADR-M4a-01）。
module f4_mbt {
  import f4_types.*
  import f4_rules.*
  import f4_machine(
    BOARD = BOARD_2X6_F4, MAX_TURNS = 2, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false,
    TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true, CFG = F4_MODEL_CONFIG,
  ).*

  def ownerOf(t: TileId): Owner = tiles.get(t).owner
  def hpOf(id: UnitId): int = units.get(id).hp
  def posOf(id: UnitId): TileId = units.get(id).pos

  // 盤面: 隣接表が odd-r の6近傍と一致し、180 度回転で辺・地形・陸海が保たれる。
  run boardTest = all {
    assert(BOARD_2X6_F4.graph.tiles.forall(t => neighbors(BOARD_2X6_F4.graph, t) == oddRNeighbors(BOARD_2X6_F4, t))),
    assert(BOARD_2X6_F4.graph.edges.forall(((a, b)) => isAdjacent(BOARD_2X6_F4.graph, 11 - a, 11 - b))),
    assert(BOARD_2X6_F4.graph.tiles.forall(t => and {
      BOARD_2X6_F4.graph.feature.get(t) == BOARD_2X6_F4.graph.feature.get(11 - t),
      BOARD_2X6_F4.graph.terrain.get(t) == BOARD_2X6_F4.graph.terrain.get(11 - t),
    })),
    assert(LANDS.map(t => BOARD_2X6_F4.graph.feature.get(t)) == Set(Plain, Forest, Hill, Resource, Ruins)),
    assert(bfsBy(ADJ, 12, 0, Set(0, 1, 7)) == Set(0, 1, 7)),
    assert(closureByWarshall(0.to(11), ADJ, Set(0, 1, 7), 0) == Set(0, 1, 7)),
    assert(bfsBy(ADJ, 12, 0, Set(0, 2, 3)) == Set(0)),
    assert(closureByWarshall(0.to(11), ADJ, Set(0, 2, 3), 0) == Set(0)),
  }

  // 規則の単体: ダメージ式（最低1）・行動枠ボーナス・精算の単価。
  run rulesTest = {
    val g = BOARD_2X6_F4.graph
    val onHill = { ...BLANK_UNIT, pos: 2, stationedAtTurnStart: 2, hp: 4 }
    val movedOntoHill = { ...onHill, stationedAtTurnStart: 1 }
    val plainTile = initialF4Tiles(BOARD_2X6_F4).get(1)
    all {
      assert(firstStrikeDamage(F4_MODEL_CONFIG, g, onHill, 8, false, false) == 3),
      assert(firstStrikeDamage(F4_MODEL_CONFIG, g, movedOntoHill, 8, false, false) == 2),
      assert(firstStrikeDamage(F4_MODEL_CONFIG, g, movedOntoHill, 8, false, true) == 3),
      assert(firstStrikeDamage(F4_MODEL_CONFIG, g, movedOntoHill, 7, false, false) == 1),
      assert(firstStrikeDamage(F4_MODEL_CONFIG, g, movedOntoHill, 7, true, false) == 1),
      assert(firstStrikeDamage(F4_MODEL_CONFIG, g, onHill, 7, true, false) == 1),
      assert(firstStrikeDamage(F4_MODEL_CONFIG, g, onHill, 7, true, true) == 2),
      assert(slotsFor(F4_MODEL_CONFIG, 5) == 3),
      assert(slotsFor(F4_MODEL_CONFIG, 6) == 4),
      assert(slotsFor(F4_MODEL_CONFIG, 12) == 5),
      assert(slotsFor(F4_M4A_DEFAULT_CONFIG, 11) == 3),
      assert(slotsFor(F4_M4A_DEFAULT_CONFIG, 24) == 5),
      assert(firstTreasuryOf(F4_MODEL_CONFIG, g, 1) == 2),
      assert(firstScienceOf(F4_MODEL_CONFIG, g, 1) == 1),
      assert(stableTreasuryOf(F4_MODEL_CONFIG, g, { ...plainTile, economicFacility: true }, 1, true) == 6),
      assert(stableTreasuryOf(F4_MODEL_CONFIG, g, { ...plainTile, economicFacility: true }, 1, false) == 3),
      assert(stableScienceOf(F4_MODEL_CONFIG, g, { ...plainTile, scienceFacility: true }, 1, true, false) == 4),
      assert(stableScienceOf(F4_MODEL_CONFIG, g, plainTile, 0, true, true) == 1),
      assert(stableScienceOf(F4_MODEL_CONFIG, g, plainTile, 0, false, true) == 0),
    }
  }

  run initialTest = init.expect(and {
    connectedTiles == Map("A" -> Set(0, 1), "B" -> Set(10, 11)),
    treasury == Map("A" -> 4, "B" -> 4), science == Map("A" -> 0, "B" -> 0), maxSlotsThisTurn == 3, remainingSlots == 3,
    units.get("A1").mp == MOVE_LIMIT, units.get("B1").mp == 0, not(units.get("A2").deployed), allInvariants,
  })

  // 手番終了の精算: A1 が丘 2 に止まる → 2 は先着 +1（丘は基礎だけ）。0 は接続 +2・首都科学 +1、1 は資源で +2+2・科学 +2。
  run settlementTest =
    init.then(stepMoveWith("A1", 2)).then(EndPlayerTurn)
      .expect(and {
        ownerOf(2) == Some("A"), lastAction.firstArrival == Set(2), lastAction.stableConnected == Set(0, 1),
        treasury.get("A") == 4 + 1 + 2 + 4, science.get("A") == 3, activePlayer == "B", maxSlotsThisTurn == 3, allInvariants,
      })

  // 施設の建設: 移動前に建てると資金が即時に減り、手番中に得た資金で続けて建てられる（D-04①）。
  run buildTest =
    init.then(buildWith("A1", EconomicFacility))
      .expect(and { tiles.get(1).economicFacility, treasury.get("A") == 0, remainingSlots == 2, units.get("A1").mp == 0, allInvariants })
      .then(buildWith("A0", ScienceFacility).fail())
  run buildAfterMoveFailsTest = init.then(stepMoveWith("A1", 2)).then(buildWith("A1", EconomicFacility).fail())
  // 手番終了で領有した丘 2 には、次の手番に（歩く前なら）建てられる。
  run buildOnCapturedTest = init.then(stepMoveWith("A1", 2)).then(EndPlayerTurn).then(EndPlayerTurn)
    .expect(ownerOf(2) == Some("A"))
    .then(buildWith("A1", DefenseFacility)).expect(and { tiles.get(2).defenseFacility, treasury.get("A") == 11 - 4, allInvariants })
  run buildDuplicateFailsTest =
    init.then(buildWith("A1", EconomicFacility)).then(EndPlayerTurn).then(EndPlayerTurn).then(buildWith("A1", EconomicFacility).fail())

  // 徴兵と不発（D-09）。
  run recruitMisfireTest =
    init.then(recruitAct).expect(and {
      lastAction.recruit == RecruitMisfired, treasury.get("A") == 6, science.get("A") == 2, remainingSlots == 2, maxSlotsThisTurn == 3,
      allInvariants,
    })
  run recruitPlacedTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A0", 1)).then(recruitAct)
      .expect(and { posOf("A2") == 0, units.get("A2").newlyRecruited, treasury.get("A") == 0, remainingSlots == 0, allInvariants })
      .then(EndPlayerTurn).expect(and { units.get("A2").newlyRecruited, allInvariants })
      .then(EndPlayerTurn).expect(and { not(units.get("A2").newlyRecruited), units.get("A2").mp == MOVE_LIMIT, allInvariants })
  run recruitNoReserveFailsTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A0", 1)).then(recruitAct).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A2", 7).fail())

  // 丘（手番開始から）・森・クリティカル・反撃。
  run combatTest =
    init.then(stepMoveWith("A1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 9)).then(stepMoveWith("B1", 8)).then(EndPlayerTurn)
      .then(meleeAttackWith("A1", 8, true))
      .expect(and { hpOf("B1") == 0, posOf("A1") == 8, defeatedEnemyCount.get("A") == 1, lastAction.dealt == 4, allInvariants })

  // 遺跡: 初回だけ探索（+4 / +4・探索数 +1）。
  run ruinsTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .expect(and {
        tiles.get(3).ruinsExplored, exploredRuinsCount.get("A") == 1, lastAction.ruinsExplored == Set(3),
        lastAction.captured == Set(3), treasury.get("A") == 4 + 1 + 4 + 2 + 4, science.get("A") == 4 + 1 + 2, allInvariants,
      })

  // 2ターン目の B 手番末で正式 VP 決着（何もしない）。両者同じで Draw。VP は施設・科学・遺跡を含む。
  run turnLimitDrawTest =
    init.then(4.reps(_ => EndPlayerTurn))
      .expect(and {
        status == Finished, winner == Draw, victoryReason == DrawResult, turn == 2, treasury == Map("A" -> 16, "B" -> 16),
        science == Map("A" -> 6, "B" -> 6),
        vpBreakdown == VpOf(PLAYERS.mapBy(p => {
          connectedTiles: 8, enclaveTiles: 0, treasury: 16, defeatedEnemies: 0, facilities: 0, science: 6, ruins: 0, total: 30,
        })),
        maxSlotsThisTurn == 0, allInvariants,
      })
      .then(stayFinished).expect(and { status == Finished, allInvariants })

  // 行動枠の上限は手番開始時の所持金で決まる（D-05）。
  run slotBonusTest =
    init.then(EndPlayerTurn).expect(and { activePlayer == "B", maxSlotsThisTurn == 3 })
      .then(EndPlayerTurn).expect(and { activePlayer == "A", treasury.get("A") == 10, maxSlotsThisTurn == 4, remainingSlots == 4, allInvariants })

  // ===== 負例: 壊れた遷移を不変条件が拒否する（時相性質で拒否するものは TLC 負例で確かめる） =====
  run buildAfterMoveIsRejectedTest =
    init.then(stepMoveWith("A1", 2)).then(EndPlayerTurn).then(EndPlayerTurn).then(stepMoveWith("A1", 1))
      .then(buildFacilityWith("A1", EconomicFacility, true))
      .expect(and { tiles.get(1).economicFacility, not(invF4_P07_Facilities), invF4_P01_NoStacking })
  run recruitActsSameTurnIsRejectedTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A0", 1)).then(recruitWith(true, false))
      .expect(and { units.get("A2").mp == MOVE_LIMIT, not(invF4_P02_SlotsAndMp) })
  run doubleRuinsIsRejectedTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(EndPlayerTurn).then(stepMoveWith("A1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 3)).then(endWith(false, true, false))
      .expect(and { exploredRuinsCount.get("B") == 1, not(invF4_P10_TerrainAndRuins) })
  run critOnCounterIsRejectedTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 9)).then(attackWith("B1", 3, true, true))
      .expect(and { hpOf("B1") == 1, not(invF4_P08_HpAndCombat) })
  // 致死反撃の生存（M4a-A01-S03）: T2 に HP2 の A1 が森 4 の B1 を非会心で攻撃し、反撃2 でも A1 が HP1 で 3 に残る壊れた遷移。
  run surviveLethalCounterIsRejectedTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(meleeAttackWith("B1", 3, false)).then(EndPlayerTurn)
      .expect(and { hpOf("A1") == 2, allInvariants })
      .then(attackWithFlags("A1", 4, false, false, true))
      .expect(and { hpOf("A1") == 1, posOf("A1") == 3, defeatedEnemyCount.get("B") == 0, not(invF4_P08_HpAndCombat) })
  run thawIsRejectedTest =
    init.then(4.reps(_ => EndPlayerTurn)).then(stayWith(true)).expect(not(invF4_P11_FinishedFrozen))
}

// ===== TLC 全探索のインスタンス（ADR-M4a-01: 目的別に分けて、それぞれ10分以内に全到達状態を網羅する） =====

// 主設定: 2×6・1ターン・全6部隊を操作・両勢力が徴兵・クリティカルあり・要約あり・頭打ちなし。
// 1ターンで届く規則のすべて（移動・森・会心・反撃・撃破進入・資源と遺跡の初回探索・移動前建設と即時費用・
// 施設込みの安定生産・徴兵の出現と不発・不発後の閾値越え・首都科学・1T 目の VP 決着と凍結）を網羅する。
// 移動前建設は 1 部隊につき 1 手番 1 回なので、同一マスへの異種重ね置きと占領時の防衛施設破壊は 1T では完結しない。
// これらは複数ターンを要するため、W4-02・W4-03 と複数ターンの検査（f4_two_turns など）で確認する。
module f4_main {
  import f4_types.*
  import f4_rules.*
  import f4_machine(
    BOARD = BOARD_2X6_F4, MAX_TURNS = 1, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false,
    TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true, CFG = F4_MODEL_CONFIG,
  ).*

  run initialTest = init.expect(and { connectedTiles == Map("A" -> Set(0, 1), "B" -> Set(10, 11)), maxSlotsThisTurn == 3, allInvariants })

  // 1T の B 手番末で VP 決着（何もしない）→ 同点 Draw。
  run turnLimitDrawTest =
    init.then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and { status == Finished, winner == Draw, victoryReason == DrawResult, turn == 1, maxSlotsThisTurn == 0, allInvariants })

  // 移動後建設の負例（A1 が 2 へ動いた後、A0 が 1 へ動いてから建てる）は P4-07 が拒否する。
  run buildAfterMoveIsRejectedTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A0", 1)).then(buildFacilityWith("A0", EconomicFacility, true))
      .expect(and { tiles.get(1).economicFacility, not(invF4_P07_Facilities), invF4_P01_NoStacking })
}

// 2ターン・A1 と B1 だけを操作・徴兵なし・クリティカルあり。2ターン目に届く規則（手番開始から丘にいる攻撃の +1、
// 防衛施設の占領破壊と経済・科学の存続、探索済み遺跡の再領有、手番開始時の所持金による行動枠ボーナス、2T の VP 決着）を網羅する。
module f4_two_turns {
  import f4_types.*
  import f4_rules.*
  import f4_machine(
    BOARD = BOARD_2X6_F4, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false,
    TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true, CFG = F4_MODEL_CONFIG,
  ).*

  // 防衛施設を建てた 1 を B1 が 2T 目に占領すると、防衛だけが壊れる。
  run defenseDestroyedTest =
    init.then(buildWith("A1", DefenseFacility)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).then(stepMoveWith("B1", 1)).then(EndPlayerTurn)
      .expect(and { tiles.get(1).owner == Some("B"), not(tiles.get(1).defenseFacility), lastAction.defenseDestroyed == Set(1), allInvariants })

  // 致死反撃（M4a-A01-S03）: T1 に B1 が 4 から 3 の A1 を非会心で攻撃して A1 は HP2（B1 は反撃で HP2、B の手番末に接続自国領 4 で回復して HP3）。
  // T2 に A1 が森 4 の B1 を非会心で攻撃すると先制1（B1 は HP2 で生存）・反撃2 で A1 が消滅し、B の撃破数が1になる。
  run lethalCounterTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(meleeAttackWith("B1", 3, false)).then(EndPlayerTurn)
      .expect(and { units.get("A1").hp == 2, units.get("A1").pos == 3, allInvariants })
      .then(meleeAttackWith("A1", 4, false))
      .expect(and {
        units.get("A1").hp == 0, units.get("A1").pos == OFF_BOARD, units.get("B1").hp == 2, defeatedEnemyCount.get("B") == 1, lastAction.dealt == 1, allInvariants,
      })

  // 負例: 同じ経路で致死反撃なのに攻撃側が HP1 で 3 に残る壊れた遷移は P4-08 が拒否する。
  run surviveLethalCounterIsRejectedTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(meleeAttackWith("B1", 3, false)).then(EndPlayerTurn)
      .then(attackWithFlags("A1", 4, false, false, true))
      .expect(and { units.get("A1").hp == 1, units.get("A1").pos == 3, defeatedEnemyCount.get("B") == 0, not(invF4_P08_HpAndCombat) })
}

// 2ターン・A1 と A2 だけを操作・A だけが徴兵・クリティカルなし。A0 は首都 0 に留まるので、A1 が 1 を空けると候補は 1 だけになる。
// 徴兵の出現（首都が埋まっているときの隣接接続自国陸）・不発・不発後の閾値越え・newlyRecruited の解除と次手番の行動を網羅する。
module f4_recruit {
  import f4_types.*
  import f4_rules.*
  import f4_machine(
    BOARD = BOARD_2X6_F4, MAX_TURNS = 2, PLOTTABLE = Set("A1", "A2"), RECRUITERS = Set("A"), TRACK_SNAPSHOT = true, TRACK_HISTORY = false,
    TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false, CFG = F4_MODEL_CONFIG,
  ).*

  run recruitAdjacentTest =
    init.then(stepMoveWith("A1", 2)).then(recruitAct)
      .expect(and { units.get("A2").pos == 1, units.get("A2").newlyRecruited, allInvariants })
      .then(EndPlayerTurn).then(EndPlayerTurn).then(stepMoveWith("A2", 7)).expect(allInvariants)
}

// 10ターン・正式 VP 決着の縮約（ADR-V3-M1-01 の Option A+B: 要約なし・通行回数を閾値で頭打ち）。ADR-M4a-01 により操作できる部隊と徴兵を
// なくし、毎手番すぐ手番を終える（A1 だけを操作する設定は施設を無効にしても 6.7分で 41万 distinct・深さ22・待ち行列14万と収まらなかった）。
// 10T の B 手番末の VP 決着（科学・首都科学・資源の安定生産を含む）と、weakFair のもとで必ず決着すること（P4-12）、
// 10T で終わらない停留の負例を時相で拒否することを確かめる。10T の盤上の操作（移動・攻撃・建設・徴兵）を伴う遷移は、現行 F4 の
// TLC・シミュレーション・MBT のいずれでも検査していない未検証範囲である（f4_mbt は MAX_TURNS = 2、補完の f4_combat_mbt は 3、
// Witness の最長は f4_witnesses_facility の 4。M4a-A01-S05）。
// TRACK_SNAPSHOT = false のため、要約を使う不変条件の部分（P4-03・P4-06〜P4-08・P4-10 の afterEnd／建設・攻撃の要約の検査、
// P4-09 の (afterEnd and status == Playing) implies ecoW == NoWinner の経済勝利の分岐）はこのインスタンスでは常に真になる。
module f4_ten_turns {
  import f4_types.*
  import f4_rules.*
  import f4_machine(
    BOARD = BOARD_2X6_F4, MAX_TURNS = 10, PLOTTABLE = Set(), RECRUITERS = Set(), TRACK_SNAPSHOT = false, TRACK_HISTORY = false,
    TRAFFIC_CAP = ROAD_THRESHOLD, ALLOW_CRIT = false, CFG = F4_MODEL_CONFIG,
  ).*

  run initialTest = init.expect(and { connectedTiles == Map("A" -> Set(0, 1), "B" -> Set(10, 11)), allInvariants })

  // 何もせずに10ターン → 両者同じで Draw（資金 4 + 6×10、科学 3×10）。
  run tenTurnsDrawTest =
    init.then(20.reps(_ => EndPlayerTurn))
      .expect(and {
        status == Finished, winner == Draw, victoryReason == DrawResult, turn == 10, treasury == Map("A" -> 64, "B" -> 64),
        science == Map("A" -> 30, "B" -> 30), allInvariants,
      })

  run notBeforeBTest = init.then(19.reps(_ => EndPlayerTurn)).expect(and { status == Playing, turn == 10, activePlayer == "B", allInvariants })

  // 縮約: 部隊は操作できず、徴兵もできず、要約には種別と勢力だけが残る。
  run unplottableTest = init.then(stepMoveWith("A1", 2).fail())
  run noRecruitTest = init.then(recruitAct.fail())
  run snapshotNotTrackedTest = init.then(EndPlayerTurn)
    .expect(and { lastAction.kind == EndPlayerTurnAction, lastAction.stableConnected == Set(), allInvariants })

  run stallTest =
    init.then(19.reps(_ => EndPlayerTurn)).then(endWith(false, false, true))
      .expect(and { status == Playing, turn == 10, activePlayer == "B", allInvariants })
}
