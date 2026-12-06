// M8a-2 F8: M8 バランス研究採択仕様（ラウンド末勝利判定・経済ロックイン・同時達成時の中世科学 VP 還元・占領敵地除外・
// 部族5種三択・首都陥落即時維持・移動力3・近接攻撃力3・資源科学0・追加研究6→2/1）の形式モデル（docs/decisions/decision-log.md §18）。
//
// 既存 M1〜M5c の .qnt 20 本（f0〜f7）は 1 バイトも変更しない。TLA+ 変換の JSON 文字列長上限を避けるため、
// f5_types だけを import し、M8 の規則と状態機械 f8_machine をこのファイル内で自己完結に定義する。
// ハイブリッド霧・選択フェーズ秘匿は F6 / F7 で証明済みのため、F8 では fogEnabled = false として
// M8 固有の勝利タイミング・初領有追跡・三択報酬の整合性と活性に集中する。
//
// インスタンス:
//   f8_mbt                    3ターン・全6部隊・全操作（--mbt トレース生成・MBT 適合・run テスト用。TLC 全探索はしない）
//   f8_round_end_medieval     2ターン・A1/B1・追加研究と解禁（中世のラウンド末遅延・同時達成時の科学 VP 還元）（TLC 全探索）
//   f8_econ_lockin_excl       2ターン・BOARD_F8_ECON・A1/B1（経済ロックイン維持・占領敵地除外・tileFirstOwner 不変）（TLC 全探索）
//   f8_capital_fall_immediate 2ターン・BOARD_F8_FALL・A0/B0（首都陥落の即時決着優先）（TLC 全探索）
//   f8_tribe_choice           2ターン・A1/B1（部族5種プールから重複なし3択抽選・行動枠0選択・HP回復）（TLC 全探索）
// 負例は専用モジュールを作らず、f8_machine の stepF8Bug… を TLC の --step に渡す。Witness は formal/witnesses/f8_witnesses.qnt。

module f8_types {
  import f5_types.* from "./f5_tech_ranged"

  pure val F8_ATK = 3
  pure val F8_MOVE_LIMIT = 3

  type F8Phase = F8PlayerTurn | F8RuinsRewardChoice | F8GameOver
  type F8Option = { id: str, treasury: int, science: int, heal: int }
  type F8PendingChoice = { unitId: UnitId, tileId: TileId, candidates: List[F8Option] }

  // 実験採択済み 5 種部族報酬プール（src/core/ruins.ts TRIBE_RUINS_POOL と完全一致）。
  pure val OPT_MERCHANT: F8Option = { id: "tribe_merchant", treasury: 8, science: 0, heal: 0 }
  pure val OPT_SCHOLARS: F8Option = { id: "tribe_scholars", treasury: 0, science: 8, heal: 0 }
  pure val OPT_VANGUARD: F8Option = { id: "tribe_vanguard", treasury: 4, science: 0, heal: 4 }
  pure val OPT_BALANCED: F8Option = { id: "tribe_balanced", treasury: 4, science: 4, heal: 0 }
  pure val OPT_EXPEDITION: F8Option = { id: "tribe_expedition", treasury: 6, science: 0, heal: 2 }

  pure val TRIBE_POOL: List[F8Option] = List(OPT_MERCHANT, OPT_SCHOLARS, OPT_VANGUARD, OPT_BALANCED, OPT_EXPEDITION)

  // 5 種から重複なしに 3 件を選ぶ組合せ 10 通り（F8_CANDIDATE_TRIPLES）。
  pure val F8_CANDIDATE_TRIPLES: Set[List[F8Option]] = Set(
    List(OPT_MERCHANT, OPT_SCHOLARS, OPT_VANGUARD),
    List(OPT_MERCHANT, OPT_SCHOLARS, OPT_BALANCED),
    List(OPT_MERCHANT, OPT_SCHOLARS, OPT_EXPEDITION),
    List(OPT_MERCHANT, OPT_VANGUARD, OPT_BALANCED),
    List(OPT_MERCHANT, OPT_VANGUARD, OPT_EXPEDITION),
    List(OPT_MERCHANT, OPT_BALANCED, OPT_EXPEDITION),
    List(OPT_SCHOLARS, OPT_VANGUARD, OPT_BALANCED),
    List(OPT_SCHOLARS, OPT_VANGUARD, OPT_EXPEDITION),
    List(OPT_SCHOLARS, OPT_BALANCED, OPT_EXPEDITION),
    List(OPT_VANGUARD, OPT_BALANCED, OPT_EXPEDITION),
  )

  // TLC 状態数を抑えた 3 択代表組（5 種すべての報酬が最低1組に現れ、回復枠も必ず試せる）。
  pure val TLC_CANDIDATE_TRIPLES: Set[List[F8Option]] = Set(
    List(OPT_MERCHANT, OPT_SCHOLARS, OPT_VANGUARD),
    List(OPT_BALANCED, OPT_EXPEDITION, OPT_VANGUARD),
  )

  // F8_M8_DEFAULT_CONFIG: TS の M8_RULE_CONFIG の数値を写したもの（換算・run テスト基準）。
  pure val F8_M8_DEFAULT_CONFIG: F5Config = {
    ...F5_M4B_DEFAULT_CONFIG,
    initialTreasury: 0,
    initialScience: 0,
    resFirstS: 0,
    resConnS: 0,
    resEncS: 0,
    economicTiles: 8,
    economicTreasury: 80,
    medievalTechCost: 36,
    additionalResearchCost: 6,
    additionalResearchSuccessScience: 2,
    additionalResearchFumbleScience: 1,
  }

  // TLC・MBT 用縮小設定: M8 固有の追加研究(6→2/1)・資源科学(0)は据え置き、施設・徴兵・経済・技術コストのみ縮小する。
  pure val F8_MODEL_CONFIG: F5Config = {
    ...F8_M8_DEFAULT_CONFIG,
    initialTreasury: 6,
    initialScience: 4,
    ecoCost: 4,
    sciCost: 4,
    defCost: 4,
    recruitCost: 4,
    slotThresholds: Set(8, 12),
    economicTiles: 3,
    economicTreasury: 14,
    combatTechCost: 2,
    navigationTechCost: 2,
    domesticTechCost: 2,
    medievalTechCost: 8,
  }

  // 占領敵地除外と経済ロックインの TLC・Witness 用盤面（BOARD_2X6_F5 と同じグラフ、7 が初期から B 領飛び地で A1 の1歩先）。
  pure val BOARD_F8_ECON: F5Board = {
    ...BOARD_2X6_F5,
    territory: Map(
      0 -> Some("A"), 1 -> Some("A"), 2 -> None, 3 -> None, 4 -> None, 5 -> None,
      6 -> None, 7 -> Some("B"), 8 -> None, 9 -> None, 10 -> Some("B"), 11 -> Some("B")
    ),
    placement: Map("A0" -> 0, "A1" -> 1, "B0" -> 11, "B1" -> 10),
  }

  // 首都陥落の即時優先の TLC・Witness 用盤面（A0 が B 首都 11 の隣 10 に滞在、B0 が離れており 1 歩で首都陥落）。
  pure val BOARD_F8_FALL: F5Board = {
    ...BOARD_2X6_F5,
    territory: Map(
      0 -> Some("A"), 1 -> Some("A"), 2 -> None, 3 -> None, 4 -> Some("B"), 5 -> None,
      6 -> None, 7 -> None, 8 -> None, 9 -> None, 10 -> Some("A"), 11 -> Some("B")
    ),
    placement: Map("A0" -> 10, "A1" -> 1, "B0" -> 4, "B1" -> 7),
  }
}

module f8_rules {
  import f5_types.* from "./f5_tech_ranged"
  import f8_types.*

  type VpRecord = {
    connectedTiles: int, enclaveTiles: int, treasury: int, defeatedEnemies: int, facilities: int, science: int,
    ruins: int, techs: int, total: int,
  }
  type VpState = NoVp | VpOf(PlayerId -> VpRecord)

  pure def isAlive(u: F5Unit): bool = u.hp > 0
  pure def isAt(u: F5Unit, t: TileId): bool = u.isAlive() and u.pos == t
  pure def isOccupied(us: UnitId -> F5Unit, t: TileId): bool = UNIT_IDS.exists(id => isAt(us.get(id), t))
  pure def isEnemyAt(us: UnitId -> F5Unit, p: PlayerId, id: UnitId, t: TileId): bool = us.get(id).owner != p and isAt(us.get(id), t)
  pure def hasEnemyAt(us: UnitId -> F5Unit, p: PlayerId, t: TileId): bool = UNIT_IDS.exists(id => isEnemyAt(us, p, id, t))

  pure def removed(u: F5Unit): F5Unit = {
    ...u, pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set(),
    stationedAtTurnStart: OFF_BOARD, newlyRecruited: false,
  }
  pure def restUnit(u: F5Unit): F5Unit =
    if (u.isAlive()) { ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set() } else u
  pure def startUnit(u: F5Unit): F5Unit =
    if (u.isAlive()) {
      ...u, mp: F8_MOVE_LIMIT, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set(u.pos),
      stationedAtTurnStart: u.pos, newlyRecruited: false,
    } else u

  pure def capTraffic(n: int, cap: int): int = if (cap > NO_TRAFFIC_CAP and n > cap) cap else n
  pure def enteredF8(ts: TileId -> F5Tile, t: TileId, cap: int): TileId -> F5Tile = {
    val n = capTraffic(ts.get(t).traffic + 1, cap)
    ts.set(t, { ...ts.get(t), traffic: n, hasRoad: n >= ROAD_THRESHOLD })
  }

  pure def canEnter(cfg: F5Config, g: HexGraph, owned: Set[TechId], t: TileId): bool =
    isPassable(g, t) or and { isSeaTile(g, t), cfg.seaPassable or owned.contains("Navigation") }

  pure def canCommand(us: UnitId -> F5Unit, active: PlayerId, remaining: int, id: UnitId): bool = and {
    us.get(id).owner == active, us.get(id).isAlive(), us.get(id).mp >= 1, us.get(id).actedThisTurn or remaining >= 1,
  }
  pure def slotsAfter(us: UnitId -> F5Unit, remaining: int, id: UnitId): int =
    if (us.get(id).actedThisTurn) remaining else remaining - 1
  pure def isReady(u: F5Unit): bool = and { u.isAlive(), not(u.actedThisTurn), not(u.hasMovedThisTurn), u.mp == F8_MOVE_LIMIT }

  pure def canStepMove(
    cfg: F5Config, g: HexGraph, owned: Set[TechId], us: UnitId -> F5Unit, active: PlayerId, remaining: int, id: UnitId, dst: TileId
  ): bool = and {
    canCommand(us, active, remaining, id), isAdjacent(g, us.get(id).pos, dst), canEnter(cfg, g, owned, dst),
    not(isOccupied(us, dst)), not(us.get(id).visitedThisTurn.contains(dst)),
  }
  pure def movedUnit(u: F5Unit, dst: TileId): F5Unit =
    { ...u, pos: dst, mp: u.mp - 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: u.visitedThisTurn.union(Set(dst)) }

  pure def canMeleeAttack(
    cfg: F5Config, g: HexGraph, owned: Set[TechId], us: UnitId -> F5Unit, active: PlayerId, remaining: int, id: UnitId, target: TileId
  ): bool = and {
    canCommand(us, active, remaining, id), isAdjacent(g, us.get(id).pos, target), hasEnemyAt(us, active, target), canEnter(cfg, g, owned, target),
  }

  pure def atRange2(adj: TileId -> Set[TileId], a: TileId, b: TileId): bool =
    and { a != b, not(adj.get(a).contains(b)), adj.get(a).exists(m => adj.get(m).contains(b)) }

  pure def hillApplies(g: HexGraph, a: F5Unit): bool = g.feature.get(a.pos) == Hill and a.pos == a.stationedAtTurnStart
  pure def forestApplies(g: HexGraph, target: TileId): bool = g.feature.get(target) == Forest

  // 近接先制: F8_ATK(3) ＋ 丘 ＋ 会心 − 森 − 防衛施設（最低1）。反撃は常に F8_ATK(3)。
  pure def firstStrikeDamage(cfg: F5Config, g: HexGraph, a: F5Unit, target: TileId, targetDefense: bool, crit: bool): int = {
    val raw = F8_ATK + (if (hillApplies(g, a)) cfg.hillBonus else 0) + (if (crit) cfg.critBonus else 0)
      - (if (forestApplies(g, target)) cfg.forestReduce else 0) - (if (targetDefense) cfg.defenseReduce else 0)
    if (raw < 1) 1 else raw
  }

  pure def rangedDamage(cfg: F5Config, g: HexGraph, a: F5Unit, target: TileId, targetDefense: bool): int = {
    val raw = cfg.rangedAttackPower + (if (hillApplies(g, a)) cfg.hillBonus else 0)
      - (if (forestApplies(g, target)) cfg.forestReduce else 0) - (if (targetDefense) cfg.defenseReduce else 0)
    if (raw < 1) 1 else raw
  }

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

  pure def techCost(cfg: F5Config, tech: TechId): int =
    if (tech == "Combat") cfg.combatTechCost
    else if (tech == "Navigation") cfg.navigationTechCost
    else if (tech == "Domestic") cfg.domesticTechCost
    else cfg.medievalTechCost
  pure def prereqCount(owned: Set[TechId]): int = owned.intersect(EARLY_TECHS).size()
  pure def spreadOf(cfg: F5Config, owned: Set[TechId], first: TechId -> int, nextTurn: int, delay: int): Set[TechId] =
    if (not(cfg.techEnabled)) Set()
    else EARLY_TECHS.filter(t => and { not(owned.contains(t)), first.get(t) != NO_TURN, nextTurn >= first.get(t) + delay })

  pure def firstTreasuryOf(cfg: F5Config, g: HexGraph, t: TileId): int =
    cfg.firstArrivalIncome + (if (g.feature.get(t) == Resource) cfg.resFirstT else 0)
  pure def firstScienceOf(cfg: F5Config, g: HexGraph, t: TileId): int = if (g.feature.get(t) == Resource) cfg.resFirstS else 0

  pure def stableTreasuryOf(cfg: F5Config, g: HexGraph, tl: F5Tile, t: TileId, conn: bool, domestic: bool): int =
    (if (conn) cfg.connectedIncome else cfg.enclaveIncome)
      + (if (g.feature.get(t) == Resource) { if (conn) cfg.resConnT else cfg.resEncT } else 0)
      + (if (tl.economicFacility) { (if (conn) cfg.ecoConn else cfg.ecoEnc) + (if (domestic) cfg.domesticFacilityBonus else 0) } else 0)
  pure def stableScienceOf(cfg: F5Config, g: HexGraph, tl: F5Tile, t: TileId, conn: bool, isCapital: bool, domestic: bool): int =
    (if (isCapital and conn) cfg.capitalScience else 0)
      + (if (g.feature.get(t) == Resource) { if (conn) cfg.resConnS else cfg.resEncS } else 0)
      + (if (tl.scienceFacility) { (if (conn) cfg.sciConn else cfg.sciEnc) + (if (domestic) cfg.domesticFacilityBonus else 0) } else 0)

  pure def adjacencyOf(g: HexGraph): TileId -> Set[TileId] = g.tiles.mapBy(t => neighbors(g, t))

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

  // M8 経済勝利用の接続マス: 占領敵地を除外し、自力初領有（tileFirstOwner[t] == Some(p)）のみを数える。
  pure def economicConnectedOf(conn: PlayerId -> Set[TileId], firstOwner: TileId -> Owner, excludeCaptured: bool): PlayerId -> Set[TileId] =
    if (not(excludeCaptured)) conn
    else PLAYERS.mapBy(p => conn.get(p).filter(t => firstOwner.get(t) == Some(p)))

  pure def minOf(s: Set[int]): int = s.fold(1000000, (m, x) => if (x < m) x else m)
  pure def sumOver(s: Set[TileId], f: TileId => int): int = s.fold(0, (acc, t) => acc + f(t))

  pure def recruitCandidates(
    g: HexGraph, caps: PlayerId -> TileId, ts: TileId -> F5Tile, us: UnitId -> F5Unit, conn: PlayerId -> Set[TileId], p: PlayerId
  ): Set[TileId] = {
    val cap = caps.get(p)
    g.tiles.filter(t => and {
      isPassable(g, t), ts.get(t).owner == Some(p),
      or { t == cap, and { isAdjacent(g, cap, t), conn.get(p).contains(t) } },
      not(isOccupied(us, t)),
    })
  }
  pure def recruitTileOf(caps: PlayerId -> TileId, p: PlayerId, cands: Set[TileId]): TileId =
    if (cands.contains(caps.get(p))) caps.get(p) else minOf(cands)
  pure def reserveOf(us: UnitId -> F5Unit, p: PlayerId): Set[UnitId] = UNIT_IDS.filter(id => playerOf(id) == p and not(us.get(id).deployed))

  pure def ownedLandOf(lands: Set[TileId], ts: TileId -> F5Tile, p: PlayerId): Set[TileId] = lands.filter(t => ts.get(t).owner == Some(p))
  pure def facilitiesOf(lands: Set[TileId], ts: TileId -> F5Tile, p: PlayerId): int = sumOver(ownedLandOf(lands, ts, p), t => facilityCount(ts.get(t)))

  pure def vpRecordOf(
    cfg: F5Config, lands: Set[TileId], ts: TileId -> F5Tile, conn: PlayerId -> Set[TileId], tr: PlayerId -> int,
    sc: PlayerId -> int, ru: PlayerId -> int, df: PlayerId -> int, tc: PlayerId -> Set[TechId], p: PlayerId
  ): VpRecord = {
    val c = conn.get(p).size()
    val e = ownedLandOf(lands, ts, p).size() - c
    val r = {
      connectedTiles: cfg.vpConnected * c, enclaveTiles: cfg.vpEnclave * e, treasury: cfg.vpTreasury * tr.get(p),
      defeatedEnemies: cfg.vpDefeat * df.get(p), facilities: cfg.vpFacility * facilitiesOf(lands, ts, p),
      science: cfg.vpScience * sc.get(p), ruins: cfg.vpRuins * ru.get(p), techs: cfg.vpPerTech * tc.get(p).size(), total: 0,
    }
    { ...r, total: r.connectedTiles + r.enclaveTiles + r.treasury + r.defeatedEnemies + r.facilities + r.science + r.ruins + r.techs }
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

  // 選択された部族オプションの効果を勢力へ適用する（生存部隊の回復は上限 INITIAL_HP）。
  pure def applyRuinsOption(
    tr: PlayerId -> int, sc: PlayerId -> int, us: UnitId -> F5Unit, p: PlayerId, uid: UnitId, opt: F8Option
  ): { treasury: PlayerId -> int, science: PlayerId -> int, units: UnitId -> F5Unit } = {
    val u = us.get(uid)
    val nextHp = if (isAlive(u) and opt.heal > 0) {
      val summed = u.hp + opt.heal
      if (summed > INITIAL_HP) INITIAL_HP else summed
    } else u.hp
    {
      treasury: tr.set(p, tr.get(p) + opt.treasury),
      science: sc.set(p, sc.get(p) + opt.science),
      units: if (nextHp != u.hp) us.set(uid, { ...u, hp: nextHp }) else us,
    }
  }

  // UNIT_IDS の標準順の順位（A0..A2, B0..B2）。
  pure val ORDERED_UNIT_IDS: List[UnitId] = List("A0", "A1", "A2", "B0", "B1", "B2")
  pure def unitRank(id: UnitId): int =
    if (id == "A0") 0 else if (id == "A1") 1 else if (id == "A2") 2 else if (id == "B0") 3 else if (id == "B1") 4 else 5

  // 手番終了 ① で初訪問した未探索遺跡に立つ生存部隊を部隊 ID 標準順で並べる。
  pure def stayingRuinsUnits(g: HexGraph, ts: TileId -> F5Tile, us: UnitId -> F5Unit, p: PlayerId): List[UnitId] =
    ORDERED_UNIT_IDS.select(id => {
      val u = us.get(id)
      and { u.owner == p, isAlive(u), isPassable(g, u.pos), g.feature.get(u.pos) == Ruins, not(ts.get(u.pos).ruinsExplored) }
    })

  // ラウンド末（B 手番終了）同時達成の勝敗裁定:
  //   - 片方のみ達成ならその勝者・理由
  //   - 両者達成時は ROUND_END_REFUND_SCIENCE_VP により中世コスト分の消費科学 VP を還元し、total で比較（同点は Draw）
  pure def roundEndOutcome(
    cfg: F5Config, lands: Set[TileId], ts: TileId -> F5Tile, conn: PlayerId -> Set[TileId], firstOwner: TileId -> Owner,
    tr: PlayerId -> int, sc: PlayerId -> int, ru: PlayerId -> int, df: PlayerId -> int, tc: PlayerId -> Set[TechId],
    lockedEconA: bool, roundEndLockIn: bool, refundScienceVp: bool, excludeCaptured: bool
  ): { winner: Winner, reason: VictoryReason } = {
    val eConn = economicConnectedOf(conn, firstOwner, excludeCaptured)
    val econA = (roundEndLockIn and lockedEconA) or and {
      eConn.get("A").size() >= cfg.economicTiles, tr.get("A") >= cfg.economicTreasury,
    }
    val econB = and { eConn.get("B").size() >= cfg.economicTiles, tr.get("B") >= cfg.economicTreasury }
    val medA = tc.get("A").contains("Medieval")
    val medB = tc.get("B").contains("Medieval")
    val ra = if (medA) ScienceVictory else if (econA) EconomicVictory else NoReason
    val rb = if (medB) ScienceVictory else if (econB) EconomicVictory else NoReason
    if (ra == NoReason and rb == NoReason) { winner: NoWinner, reason: NoReason }
    else if (rb == NoReason) { winner: WinnerA, reason: ra }
    else if (ra == NoReason) { winner: WinnerB, reason: rb }
    else {
      val scVp = if (refundScienceVp) PLAYERS.mapBy(p => sc.get(p) + (if (tc.get(p).contains("Medieval")) cfg.medievalTechCost else 0)) else sc
      val cmpVp = PLAYERS.mapBy(p => vpRecordOf(cfg, lands, ts, conn, tr, scVp, ru, df, tc, p))
      val va = cmpVp.get("A").total
      val vb = cmpVp.get("B").total
      if (va > vb) { winner: WinnerA, reason: ra }
      else if (vb > va) { winner: WinnerB, reason: rb }
      else { winner: Draw, reason: DrawResult }
    }
  }

  pure def initialF8Tiles(b: F5Board): TileId -> F5Tile =
    b.graph.tiles.mapBy(t => {
      owner: b.territory.get(t), traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false,
      economicFacility: false, scienceFacility: false, defenseFacility: false,
    })

  pure def initialF8Units(b: F5Board): UnitId -> F5Unit = UNIT_IDS.mapBy(id =>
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

module f8_machine {
  import f5_types.* from "./f5_tech_ranged"
  import f8_types.*
  import f8_rules.*

  const BOARD: F5Board
  const MAX_TURNS: int
  const PLOTTABLE: Set[UnitId]
  const BUILDERS: Set[PlayerId]
  const RECRUITERS: Set[PlayerId]
  const UNLOCKERS: Set[PlayerId]
  const UNLOCKABLE: Set[TechId]
  const RESEARCHERS: Set[PlayerId]
  const CANDIDATES: Set[List[F8Option]]
  const TRACK_HISTORY: bool
  const TRAFFIC_CAP: int
  const ALLOW_CRIT: bool
  const ALLOW_FUMBLE: bool
  const CFG: F5Config
  const ROUND_END_VICTORY: bool
  const ROUND_END_ECONOMIC_LOCK_IN: bool
  const ROUND_END_REFUND_SCIENCE_VP: bool
  const ECONOMIC_EXCLUDE_CAPTURED_TILES: bool

  type F8History = {
    delayedMedievalA: bool,
    lockInAfterDisruption: bool,
    simultaneousRefundWin: bool,
    capturedExcludedCheck: bool,
    tribeHealUsed: bool,
  }

  // ===== 状態変数 =====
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
  // M8 固有 1 次変数
  var f8Phase: F8Phase
  var pendingRuinsChoices: List[F8PendingChoice]
  var tileFirstOwner: TileId -> Owner
  var roundEndLockedEconA: bool
  // 補助変数
  var history: F8History

  val G: HexGraph = BOARD.graph
  val ADJ: TileId -> Set[TileId] = adjacencyOf(BOARD.graph)
  val LANDS: Set[TileId] = BOARD.graph.tiles.filter(t => isPassable(BOARD.graph, t))
  val SEAS: Set[TileId] = BOARD.graph.tiles.filter(t => isSeaTile(BOARD.graph, t))
  val MOUNTAINS: Set[TileId] = BOARD.graph.tiles.filter(t => isMountainTile(BOARD.graph, t))

  pure val ZERO_BY_PLAYER: PlayerId -> int = PLAYERS.mapBy(p => 0)
  pure val EMPTY_TECHS: PlayerId -> Set[TechId] = PLAYERS.mapBy(p => Set())
  pure val NO_FIRST_UNLOCK: TechId -> int = TECH_IDS.mapBy(t => NO_TURN)
  pure val EMPTY_HISTORY: F8History = {
    delayedMedievalA: false, lockInAfterDisruption: false, simultaneousRefundWin: false,
    capturedExcludedCheck: false, tribeHealUsed: false,
  }

  def connOf(ts: TileId -> F5Tile, us: UnitId -> F5Unit): PlayerId -> Set[TileId] = connectedOf(G, ADJ, BOARD.capitals, ts, us)
  def critChoices: Set[bool] = if (ALLOW_CRIT) Set(false, true) else Set(false)
  def fumbleChoices: Set[bool] = if (ALLOW_FUMBLE) Set(false, true) else Set(false)
  def hist(h: F8History): F8History = if (TRACK_HISTORY) h else EMPTY_HISTORY

  action init = {
    val us = initialF8Units(BOARD)
    val ts = initialF8Tiles(BOARD)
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
      f8Phase' = F8PlayerTurn,
      pendingRuinsChoices' = List(),
      tileFirstOwner' = BOARD.territory,
      roundEndLockedEconA' = false,
      history' = EMPTY_HISTORY,
    }
  }

  action commitInTurn(
    us: UnitId -> F5Unit, ts: TileId -> F5Tile, conn: PlayerId -> Set[TileId], slots: int, tr: PlayerId -> int,
    sc: PlayerId -> int, df: PlayerId -> int, tc: PlayerId -> Set[TechId], first: TechId -> int, h: F8History
  ): bool = all {
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = PlayerTurn,
    remainingSlots' = slots,
    maxSlotsThisTurn' = maxSlotsThisTurn,
    status' = Playing,
    winner' = NoWinner,
    victoryReason' = NoReason,
    units' = us,
    tiles' = ts,
    treasury' = tr,
    science' = sc,
    exploredRuinsCount' = exploredRuinsCount,
    connectedTiles' = conn,
    defeatedEnemyCount' = df,
    vpBreakdown' = NoVp,
    techs' = tc,
    techFirstUnlockedTurn' = first,
    f8Phase' = F8PlayerTurn,
    pendingRuinsChoices' = List(),
    tileFirstOwner' = tileFirstOwner,
    roundEndLockedEconA' = roundEndLockedEconA,
    history' = hist(h),
  }

  def canAct(id: UnitId): bool = and { status == Playing, f8Phase == F8PlayerTurn, PLOTTABLE.contains(id) }

  action stepMoveWith(id: UnitId, dst: TileId): bool = all {
    canAct(id),
    canStepMove(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, dst),
    {
      val us = units.set(id, movedUnit(units.get(id), dst))
      val ts = enteredF8(tiles, dst, TRAFFIC_CAP)
      val conn = connOf(ts, us)
      commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id), treasury, science, defeatedEnemyCount, techs, techFirstUnlockedTurn, history)
    },
  }

  action StepMove = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = G.tiles.oneOf()
    stepMoveWith(id, dst)
  }

  action meleeAttackWith(id: UnitId, target: TileId, crit: bool): bool = all {
    canAct(id),
    canMeleeAttack(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, target),
    critChoices.contains(crit),
    {
      val a = units.get(id)
      val defHp = UNIT_IDS.fold(0, (acc, d) => if (isEnemyAt(units, a.owner, d, target)) units.get(d).hp else acc)
      val dealt = firstStrikeDamage(CFG, G, a, target, tiles.get(target).defenseFacility, crit)
      val killed = defHp <= dealt
      val attackerDies = not(killed) and a.hp <= F8_ATK
      val us = UNIT_IDS.mapBy(d =>
        if (d == id) {
          if (killed) { ...a, pos: target, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: a.visitedThisTurn.union(Set(target)) }
          else if (attackerDies) removed(a)
          else { ...a, hp: a.hp - F8_ATK, mp: 0, actedThisTurn: true }
        } else if (isEnemyAt(units, a.owner, d, target)) {
          if (killed) removed(units.get(d)) else { ...units.get(d), hp: defHp - dealt }
        } else units.get(d))
      val ts = if (killed) enteredF8(tiles, target, TRAFFIC_CAP) else tiles
      val conn = connOf(ts, us)
      val df =
        if (killed) defeatedEnemyCount.set(a.owner, defeatedEnemyCount.get(a.owner) + 1)
        else if (attackerDies) defeatedEnemyCount.set(opponent(a.owner), defeatedEnemyCount.get(opponent(a.owner)) + 1)
        else defeatedEnemyCount
      commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id), treasury, science, df, techs, techFirstUnlockedTurn, history)
    },
  }

  action MeleeAttack = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    nondet crit = critChoices.oneOf()
    meleeAttackWith(id, target, crit)
  }

  action rangedAttackWith(id: UnitId, target: TileId): bool = {
    val u = units.get(id)
    val p = activePlayer
    all {
      canAct(id),
      u.owner == p,
      isReady(u),
      remainingSlots >= 1,
      not(CFG.rangedRequiresCombatTech) or techs.get(p).contains("Combat"),
      atRange2(ADJ, u.pos, target),
      hasEnemyAt(units, p, target),
      {
        val defHp = UNIT_IDS.fold(0, (acc, d) => if (isEnemyAt(units, p, d, target)) units.get(d).hp else acc)
        val tDef = tiles.get(target).defenseFacility
        val dealt = rangedDamage(CFG, G, u, target, tDef)
        val killed = defHp <= dealt
        val counterOn = not(killed) and tDef
        val counter = if (counterOn) rangedCounterDamage(CFG, G, tiles.get(u.pos).defenseFacility, u.pos) else 0
        val attackerDies = counterOn and u.hp <= counter
        val us = UNIT_IDS.mapBy(d =>
          if (d == id) {
            if (attackerDies) removed(u)
            else { ...u, hp: u.hp - counter, mp: 0, actedThisTurn: true }
          } else if (isEnemyAt(units, p, d, target)) {
            if (killed) removed(units.get(d)) else { ...units.get(d), hp: defHp - dealt }
          } else units.get(d))
        val conn = connOf(tiles, us)
        val df =
          if (killed) defeatedEnemyCount.set(p, defeatedEnemyCount.get(p) + 1)
          else if (attackerDies) defeatedEnemyCount.set(opponent(p), defeatedEnemyCount.get(opponent(p)) + 1)
          else defeatedEnemyCount
        commitInTurn(us, tiles, conn, slotsAfter(units, remainingSlots, id), treasury, science, df, techs, techFirstUnlockedTurn, history)
      },
    }
  }

  action RangedAttack = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    rangedAttackWith(id, target)
  }

  action buildWith(id: UnitId, kind: FacilityKind): bool = {
    val u = units.get(id)
    val t = u.pos
    val p = activePlayer
    all {
      canAct(id),
      BUILDERS.contains(p),
      kind != NoFacility,
      u.owner == p,
      isReady(u),
      remainingSlots >= 1,
      kind != DefenseFacility or not(CFG.defenseRequiresCombatTech) or techs.get(p).contains("Combat"),
      LANDS.contains(t),
      tiles.get(t).owner == Some(p),
      not(hasFacility(tiles.get(t), kind)),
      treasury.get(p) >= facilityCost(CFG, kind),
      {
        val us = units.set(id, { ...u, mp: 0, actedThisTurn: true })
        val ts = tiles.set(t, withFacility(tiles.get(t), kind))
        val conn = connOf(ts, us)
        commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id),
          treasury.set(p, treasury.get(p) - facilityCost(CFG, kind)), science, defeatedEnemyCount, techs, techFirstUnlockedTurn, history)
      },
    }
  }

  action BuildFacility = {
    nondet id = PLOTTABLE.oneOf()
    nondet kind = FACILITY_KINDS.oneOf()
    buildWith(id, kind)
  }

  action Recruit = {
    val p = activePlayer
    all {
      status == Playing,
      f8Phase == F8PlayerTurn,
      RECRUITERS.contains(p),
      remainingSlots >= 1,
      treasury.get(p) >= CFG.recruitCost,
      {
        val cands = recruitCandidates(G, BOARD.capitals, tiles, units, connectedTiles, p)
        val reserve = reserveOf(units, p)
        if (cands == Set()) {
          commitInTurn(units, tiles, connectedTiles, remainingSlots - 1,
            treasury.set(p, treasury.get(p) + CFG.misfireT), science.set(p, science.get(p) + CFG.misfireS),
            defeatedEnemyCount, techs, techFirstUnlockedTurn, history)
        } else all {
          reserve != Set(),
          {
            nondet rid = reserve.oneOf()
            val t = recruitTileOf(BOARD.capitals, p, cands)
            val fresh = {
              owner: p, pos: t, hp: INITIAL_HP, mp: 0, actedThisTurn: true, hasMovedThisTurn: false, visitedThisTurn: Set(t),
              stationedAtTurnStart: t, newlyRecruited: true, deployed: true,
            }
            val us = units.set(rid, fresh)
            val conn = connOf(tiles, us)
            commitInTurn(us, tiles, conn, remainingSlots - 1, treasury.set(p, treasury.get(p) - CFG.recruitCost), science,
              defeatedEnemyCount, techs, techFirstUnlockedTurn, history)
          },
        }
      },
    }
  }

  // 中世解禁: immediateBug = true は負例（ROUND_END_VICTORY 下で即時科学勝利にしてしまうバグ）。
  action unlockFlags(tech: TechId, immediateBug: bool): bool = {
    val p = activePlayer
    val cost = techCost(CFG, tech)
    all {
      status == Playing,
      f8Phase == F8PlayerTurn,
      UNLOCKERS.contains(p),
      UNLOCKABLE.contains(tech),
      CFG.techEnabled,
      not(techs.get(p).contains(tech)),
      science.get(p) >= cost,
      tech != "Medieval" or prereqCount(techs.get(p)) >= CFG.medievalRequiredTechs,
      {
        val tc = techs.set(p, techs.get(p).union(Set(tech)))
        val sc = science.set(p, science.get(p) - cost)
        val first = if (techFirstUnlockedTurn.get(tech) == NO_TURN) techFirstUnlockedTurn.set(tech, turn) else techFirstUnlockedTurn
        val cap = BOARD.capitals.get(p)
        val grantDef = and { tech == "Combat", tiles.get(cap).owner == Some(p), not(tiles.get(cap).defenseFacility) }
        val ts = if (grantDef) tiles.set(cap, { ...tiles.get(cap), defenseFacility: true }) else tiles
        if (tech == "Medieval" and (immediateBug or not(ROUND_END_VICTORY))) all {
          turn' = turn,
          activePlayer' = p,
          phase' = GameOver,
          remainingSlots' = 0,
          maxSlotsThisTurn' = 0,
          status' = Finished,
          winner' = winnerOf(p),
          victoryReason' = ScienceVictory,
          units' = UNIT_IDS.mapBy(id => restUnit(units.get(id))),
          tiles' = ts,
          treasury' = treasury,
          science' = sc,
          exploredRuinsCount' = exploredRuinsCount,
          connectedTiles' = connectedTiles,
          defeatedEnemyCount' = defeatedEnemyCount,
          vpBreakdown' = VpOf(PLAYERS.mapBy(r => vpRecordOf(CFG, LANDS, ts, connectedTiles, treasury, sc, exploredRuinsCount, defeatedEnemyCount, tc, r))),
          techs' = tc,
          techFirstUnlockedTurn' = first,
          f8Phase' = F8GameOver,
          pendingRuinsChoices' = List(),
          tileFirstOwner' = tileFirstOwner,
          roundEndLockedEconA' = false,
          history' = hist(history),
        } else commitInTurn(units, ts, connectedTiles, remainingSlots, treasury, sc, defeatedEnemyCount, tc, first,
          { ...history, delayedMedievalA: history.delayedMedievalA or (tech == "Medieval" and p == "A") })
      },
    }
  }

  action unlockWith(tech: TechId): bool = unlockFlags(tech, false)

  action UnlockTech = {
    nondet tech = UNLOCKABLE.oneOf()
    unlockWith(tech)
  }

  action researchWith(fumble: bool): bool = {
    val p = activePlayer
    all {
      status == Playing,
      f8Phase == F8PlayerTurn,
      RESEARCHERS.contains(p),
      CFG.techEnabled,
      remainingSlots >= 1,
      treasury.get(p) >= CFG.additionalResearchCost,
      fumbleChoices.contains(fumble),
      {
        val gain = if (fumble) CFG.additionalResearchFumbleScience else CFG.additionalResearchSuccessScience
        commitInTurn(units, tiles, connectedTiles, remainingSlots - 1,
          treasury.set(p, treasury.get(p) - CFG.additionalResearchCost), science.set(p, science.get(p) + gain),
          defeatedEnemyCount, techs, techFirstUnlockedTurn, history)
      },
    }
  }

  action AdditionalResearch = {
    nondet fumble = fumbleChoices.oneOf()
    researchWith(fumble)
  }

  // ---- 手番終了 ①②〜⑧ ----
  // 負例フラグ:
  //   overwriteFirstOwnerBug: 占領時に既存の tileFirstOwner を上書きするバグ
  //   dropLockInBug: B 手番末に roundEndLockedEconA を無視するバグ
  //   skipRefundBug: 同時達成時に中世科学コスト還元を省略するバグ
  action finishGame(
    w: Winner, r: VictoryReason, us: UnitId -> F5Unit, ts: TileId -> F5Tile, conn: PlayerId -> Set[TileId],
    tr: PlayerId -> int, sc: PlayerId -> int, ru: PlayerId -> int, fOwn: TileId -> Owner, h: F8History
  ): bool = all {
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = GameOver,
    remainingSlots' = 0,
    maxSlotsThisTurn' = 0,
    status' = Finished,
    winner' = w,
    victoryReason' = r,
    units' = UNIT_IDS.mapBy(id => restUnit(us.get(id))),
    tiles' = ts,
    treasury' = tr,
    science' = sc,
    exploredRuinsCount' = ru,
    connectedTiles' = conn,
    defeatedEnemyCount' = defeatedEnemyCount,
    vpBreakdown' = VpOf(PLAYERS.mapBy(q => vpRecordOf(CFG, LANDS, ts, conn, tr, sc, ru, defeatedEnemyCount, techs, q))),
    techs' = techs,
    techFirstUnlockedTurn' = techFirstUnlockedTurn,
    f8Phase' = F8GameOver,
    pendingRuinsChoices' = List(),
    tileFirstOwner' = fOwn,
    roundEndLockedEconA' = false,
    history' = hist(h),
  }

  action finalizeEndPlayerTurn(
    us0: UnitId -> F5Unit, ts0: TileId -> F5Tile, tr0: PlayerId -> int, sc0: PlayerId -> int, ru0: PlayerId -> int,
    fOwn: TileId -> Owner, h0: F8History, dropLockInBug: bool, skipRefundBug: bool
  ): bool = {
    val p = activePlayer
    // ②
    val conn = connOf(ts0, us0)
    // ③ 首都陥落はラウンド末を待たず A/B どちらでも即決着
    val capW = capitalOutcome(BOARD, ts0)
    if (capW != NoWinner) {
      finishGame(capW, CapitalFall, us0, ts0, conn, tr0, sc0, ru0, fOwn, h0)
    } else {
      // ④ 安定生産
      val domestic = techs.get(p).contains("Domestic")
      val cap = BOARD.capitals.get(p)
      val targetLands = LANDS.filter(t => ts0.get(t).owner == Some(p) and not(ts0.get(t).harvestedThisTurn))
      val addT = sumOver(targetLands, t => stableTreasuryOf(CFG, G, ts0.get(t), t, conn.get(p).contains(t), domestic))
      val addS = sumOver(targetLands, t => stableScienceOf(CFG, G, ts0.get(t), t, conn.get(p).contains(t), t == cap, domestic))
      val tr1 = tr0.set(p, tr0.get(p) + addT)
      val sc1 = sc0.set(p, sc0.get(p) + addS)
      val ts1 = G.tiles.mapBy(t => if (targetLands.contains(t)) { ...ts0.get(t), harvestedThisTurn: true } else ts0.get(t))
      // ⑤ 自動回復
      val us1 = UNIT_IDS.mapBy(id => {
        val u = us0.get(id)
        if (and { u.owner == p, isAlive(u), u.hp < INITIAL_HP, conn.get(p).contains(u.pos) }) {
          val nHp = u.hp + CFG.healAmount
          { ...u, hp: if (nHp > INITIAL_HP) INITIAL_HP else nHp }
        } else u
      })
      val eConn = economicConnectedOf(conn, fOwn, ECONOMIC_EXCLUDE_CAPTURED_TILES)
      val capturedCheck = and {
        conn.get("A").size() >= CFG.economicTiles,
        tr1.get("A") >= CFG.economicTreasury,
        eConn.get("A").size() < CFG.economicTiles,
      }
      // ⑥ 勝利判定（roundEndVictory の場合、A 末はロックイン記録のみで決着しない）
      val aEconNow = and { eConn.get("A").size() >= CFG.economicTiles, tr1.get("A") >= CFG.economicTreasury }
      val nextLockInA = if (ROUND_END_VICTORY and ROUND_END_ECONOMIC_LOCK_IN and p == "A") aEconNow else false
      val lockEffective = not(dropLockInBug) and ROUND_END_ECONOMIC_LOCK_IN
      val roundRes =
        if (ROUND_END_VICTORY) {
          if (p == "A") { winner: NoWinner, reason: NoReason }
          else roundEndOutcome(CFG, LANDS, ts1, conn, fOwn, tr1, sc1, ru0, defeatedEnemyCount, techs,
            roundEndLockedEconA, lockEffective, not(skipRefundBug) and ROUND_END_REFUND_SCIENCE_VP, ECONOMIC_EXCLUDE_CAPTURED_TILES)
        } else {
          val eA = eConn.get("A").size() >= CFG.economicTiles and tr1.get("A") >= CFG.economicTreasury
          val eB = eConn.get("B").size() >= CFG.economicTiles and tr1.get("B") >= CFG.economicTreasury
          if (eA and eB) { winner: Draw, reason: DrawResult }
          else if (eA) { winner: WinnerA, reason: EconomicVictory }
          else if (eB) { winner: WinnerB, reason: EconomicVictory }
          else { winner: NoWinner, reason: NoReason }
        }
      val lockSurvived = and {
        p == "B", roundEndLockedEconA, roundRes.winner == WinnerA, roundRes.reason == EconomicVictory, not(aEconNow),
      }
      val simRefundWin = and {
        p == "B",
        techs.get("A").contains("Medieval"),
        eConn.get("B").size() >= CFG.economicTiles and tr1.get("B") >= CFG.economicTreasury,
        roundRes.winner == WinnerA,
        roundRes.reason == ScienceVictory,
      }
      val h1 = {
        ...h0,
        lockInAfterDisruption: h0.lockInAfterDisruption or lockSurvived,
        simultaneousRefundWin: h0.simultaneousRefundWin or simRefundWin,
        capturedExcludedCheck: h0.capturedExcludedCheck or capturedCheck,
      }
      if (roundRes.winner != NoWinner) {
        finishGame(roundRes.winner, roundRes.reason, us1, ts1, conn, tr1, sc1, ru0, fOwn, h1)
      } else if (p == "B" and turn >= MAX_TURNS) {
        // ⑦ 10T VP 決着
        val fVp = PLAYERS.mapBy(q => vpRecordOf(CFG, LANDS, ts1, conn, tr1, sc1, ru0, defeatedEnemyCount, techs, q))
        val vw = vpWinnerOf(fVp, conn, tr1)
        val vr = if (vw == Draw) DrawResult else VpVictory
        finishGame(vw, vr, us1, ts1, conn, tr1, sc1, ru0, fOwn, h1)
      } else {
        // ⑧ 手番交代＋収穫解除＋技術伝播
        val np = opponent(p)
        val turnAdvances = (p == "B")
        val nextTurn = if (turnAdvances) turn + 1 else turn
        val ts2 = if (turnAdvances) G.tiles.mapBy(t => { ...ts1.get(t), harvestedThisTurn: false }) else ts1
        val sp = spreadOf(CFG, techs.get(np), techFirstUnlockedTurn, nextTurn, CFG.techSpreadDelayTurns)
        val tc1 = if (sp == Set()) techs else techs.set(np, techs.get(np).union(sp))
        val capNp = BOARD.capitals.get(np)
        val ts3 = if (sp.contains("Combat") and ts2.get(capNp).owner == Some(np) and not(ts2.get(capNp).defenseFacility))
          ts2.set(capNp, { ...ts2.get(capNp), defenseFacility: true }) else ts2
        val slots = slotsFor(CFG, tr1.get(np))
        all {
          turn' = nextTurn,
          activePlayer' = np,
          phase' = PlayerTurn,
          remainingSlots' = slots,
          maxSlotsThisTurn' = slots,
          status' = Playing,
          winner' = NoWinner,
          victoryReason' = NoReason,
          units' = UNIT_IDS.mapBy(id => if (us1.get(id).owner == np) startUnit(us1.get(id)) else restUnit(us1.get(id))),
          tiles' = ts3,
          treasury' = tr1,
          science' = sc1,
          exploredRuinsCount' = ru0,
          connectedTiles' = conn,
          defeatedEnemyCount' = defeatedEnemyCount,
          vpBreakdown' = NoVp,
          techs' = tc1,
          techFirstUnlockedTurn' = techFirstUnlockedTurn,
          f8Phase' = F8PlayerTurn,
          pendingRuinsChoices' = List(),
          tileFirstOwner' = fOwn,
          roundEndLockedEconA' = nextLockInA,
          history' = hist(h1),
        }
      }
    }
  }

  action endTurnFlags(overwriteFirstOwnerBug: bool, dropLockInBug: bool, skipRefundBug: bool): bool = {
    val p = activePlayer
    all {
      status == Playing,
      f8Phase == F8PlayerTurn,
      {
        val staying = LANDS.filter(t => UNIT_IDS.exists(id => and { units.get(id).owner == p, isAt(units.get(id), t) }))
        val captured = staying.filter(t => tiles.get(t).owner != Some(p))
        val firstArrival = captured.filter(t => not(tiles.get(t).harvestedThisTurn))
        val fOwn = G.tiles.mapBy(t =>
          if (captured.contains(t) and (overwriteFirstOwnerBug or tileFirstOwner.get(t) == None)) Some(p)
          else tileFirstOwner.get(t))
        val tr1 = treasury.set(p, treasury.get(p) + sumOver(firstArrival, t => firstTreasuryOf(CFG, G, t)))
        val sc1 = science.set(p, science.get(p) + sumOver(firstArrival, t => firstScienceOf(CFG, G, t)))
        val ts1 = G.tiles.mapBy(t => {
          val prev = tiles.get(t)
          if (captured.contains(t)) {
            {
              ...prev,
              owner: Some(p),
              defenseFacility: if (prev.owner != None) false else prev.defenseFacility,
              harvestedThisTurn: true,
            }
          } else prev
        })
        val ruinsUnits = stayingRuinsUnits(G, tiles, units, p)
        if (ruinsUnits.length() > 0) {
          nondet optTriple = CANDIDATES.oneOf()
          val queue = ruinsUnits.foldl(List(), (acc, uid) => acc.append({ unitId: uid, tileId: units.get(uid).pos, candidates: optTriple }))
          all {
            turn' = turn,
            activePlayer' = activePlayer,
            phase' = PlayerTurn,
            remainingSlots' = remainingSlots,
            maxSlotsThisTurn' = maxSlotsThisTurn,
            status' = Playing,
            winner' = NoWinner,
            victoryReason' = NoReason,
            units' = units,
            tiles' = ts1,
            treasury' = tr1,
            science' = sc1,
            exploredRuinsCount' = exploredRuinsCount,
            connectedTiles' = connectedTiles,
            defeatedEnemyCount' = defeatedEnemyCount,
            vpBreakdown' = NoVp,
            techs' = techs,
            techFirstUnlockedTurn' = techFirstUnlockedTurn,
            f8Phase' = F8RuinsRewardChoice,
            pendingRuinsChoices' = queue,
            tileFirstOwner' = fOwn,
            roundEndLockedEconA' = roundEndLockedEconA,
            history' = hist(history),
          }
        } else {
          finalizeEndPlayerTurn(units, ts1, tr1, sc1, exploredRuinsCount, fOwn, history, dropLockInBug, skipRefundBug)
        }
      },
    }
  }

  action EndPlayerTurn = endTurnFlags(false, false, false)

  action chooseFlags(choiceIndex: int, dropLockInBug: bool, skipRefundBug: bool): bool = {
    val p = activePlayer
    all {
      status == Playing,
      f8Phase == F8RuinsRewardChoice,
      pendingRuinsChoices.length() >= 1,
      0 <= choiceIndex,
      choiceIndex < pendingRuinsChoices[0].candidates.length(),
      {
        val hd = pendingRuinsChoices[0]
        val rest = pendingRuinsChoices.tail()
        val opt = hd.candidates[choiceIndex]
        val applied = applyRuinsOption(treasury, science, units, p, hd.unitId, opt)
        val ts1 = tiles.set(hd.tileId, { ...tiles.get(hd.tileId), ruinsExplored: true })
        val ru1 = exploredRuinsCount.set(p, exploredRuinsCount.get(p) + 1)
        val healedHere = applied.units.get(hd.unitId).hp > units.get(hd.unitId).hp
        val h1 = { ...history, tribeHealUsed: history.tribeHealUsed or healedHere }
        if (rest.length() > 0) all {
          turn' = turn,
          activePlayer' = activePlayer,
          phase' = PlayerTurn,
          remainingSlots' = remainingSlots,
          maxSlotsThisTurn' = maxSlotsThisTurn,
          status' = Playing,
          winner' = NoWinner,
          victoryReason' = NoReason,
          units' = applied.units,
          tiles' = ts1,
          treasury' = applied.treasury,
          science' = applied.science,
          exploredRuinsCount' = ru1,
          connectedTiles' = connectedTiles,
          defeatedEnemyCount' = defeatedEnemyCount,
          vpBreakdown' = NoVp,
          techs' = techs,
          techFirstUnlockedTurn' = techFirstUnlockedTurn,
          f8Phase' = F8RuinsRewardChoice,
          pendingRuinsChoices' = rest,
          tileFirstOwner' = tileFirstOwner,
          roundEndLockedEconA' = roundEndLockedEconA,
          history' = hist(h1),
        } else {
          finalizeEndPlayerTurn(applied.units, ts1, applied.treasury, applied.science, ru1, tileFirstOwner, h1, dropLockInBug, skipRefundBug)
        }
      },
    }
  }

  action chooseWith(choiceIndex: int): bool = chooseFlags(choiceIndex, false, false)

  action ChooseRuinsReward = {
    nondet choiceIndex = 0.to(2).oneOf()
    chooseWith(choiceIndex)
  }

  action stayFinished = all {
    status == Finished,
    unchanged,
  }

  action unchanged = all {
    turn' = turn, activePlayer' = activePlayer, phase' = phase, remainingSlots' = remainingSlots, maxSlotsThisTurn' = maxSlotsThisTurn,
    status' = status, winner' = winner, victoryReason' = victoryReason, units' = units, tiles' = tiles, treasury' = treasury,
    science' = science, exploredRuinsCount' = exploredRuinsCount, connectedTiles' = connectedTiles, defeatedEnemyCount' = defeatedEnemyCount,
    vpBreakdown' = vpBreakdown, techs' = techs, techFirstUnlockedTurn' = techFirstUnlockedTurn, f8Phase' = f8Phase,
    pendingRuinsChoices' = pendingRuinsChoices, tileFirstOwner' = tileFirstOwner, roundEndLockedEconA' = roundEndLockedEconA,
    history' = history,
  }

  action step = any {
    StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch, EndPlayerTurn, ChooseRuinsReward, stayFinished,
  }

  // ---- 意図的バグ付き遷移（TLC 負例専用） ----
  action stepF8BugOverwriteFirstOwner = any {
    StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch,
    endTurnFlags(true, false, false), ChooseRuinsReward, stayFinished,
  }
  action stepF8BugImmediateMedieval = any {
    StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit,
    { nondet t = UNLOCKABLE.oneOf(); unlockFlags(t, true) }, AdditionalResearch, EndPlayerTurn, ChooseRuinsReward, stayFinished,
  }
  action stepF8BugDropLockIn = any {
    StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch,
    endTurnFlags(false, true, false), chooseFlags(0, true, false), chooseFlags(1, true, false), chooseFlags(2, true, false), stayFinished,
  }
  action stepF8BugSkipScienceRefund = any {
    StepMove, MeleeAttack, RangedAttack, BuildFacility, Recruit, UnlockTech, AdditionalResearch,
    endTurnFlags(false, false, true), chooseFlags(0, false, true), chooseFlags(1, false, true), chooseFlags(2, false, true), stayFinished,
  }

  // ===== 不変条件 =====

  // P8-01: 領有済みマスは必ず tileFirstOwner != None、非陸マスは None。
  val invF8_P01_FirstOwnerConsistent = G.tiles.forall(t => and {
    tiles.get(t).owner != None implies tileFirstOwner.get(t) != None,
    not(LANDS.contains(t)) implies and { tiles.get(t).owner == None, tileFirstOwner.get(t) == None },
  })

  // P8-02: roundEndLockedEconA == true は進行中かつ B 手番（または A 手番から B へ渡った直後の B 選択中）のみ。
  //        また ROUND_END_VICTORY 下で、進行中かつ activePlayer == "A" の状態ではロックインは false。
  val invF8_P02_RoundEndLockInState = and {
    roundEndLockedEconA implies and { status == Playing, activePlayer == "B", ROUND_END_VICTORY, ROUND_END_ECONOMIC_LOCK_IN },
    status == Finished implies not(roundEndLockedEconA),
  }

  // P8-03: 選択フェーズ以外の進行中状態では、敵首都を領有していない（首都陥落は即時決着するため）。
  val invF8_P03_CapitalFallImmediate = (status == Playing and f8Phase != F8RuinsRewardChoice) implies (capitalOutcome(BOARD, tiles) == NoWinner)

  // P8-04: 選択フェーズのキューと部族三択候補の整合（TRIBE_POOL 内・重複なし・対象遺跡未探索・標準順）。
  val invF8_P04_TribeChoiceWellFormed =
    if (f8Phase == F8RuinsRewardChoice) and {
      status == Playing,
      phase == PlayerTurn,
      pendingRuinsChoices.length() >= 1,
      pendingRuinsChoices.indices().forall(i => {
        val c = pendingRuinsChoices[i]
        and {
          G.feature.get(c.tileId) == Ruins,
          tiles.get(c.tileId).owner == Some(activePlayer),
          not(tiles.get(c.tileId).ruinsExplored),
          c.candidates.length() == 3,
          c.candidates.indices().forall(j => TRIBE_POOL.indices().exists(k => TRIBE_POOL[k] == c.candidates[j])),
          c.candidates[0].id != c.candidates[1].id,
          c.candidates[0].id != c.candidates[2].id,
          c.candidates[1].id != c.candidates[2].id,
          i == 0 or unitRank(pendingRuinsChoices[i - 1].unitId) < unitRank(c.unitId),
        }
      }),
    } else and {
      pendingRuinsChoices == List(),
      f8Phase == (if (status == Finished) F8GameOver else F8PlayerTurn),
    }

  // P8-05: 経済勝利決着時の勝者は、自力開拓接続と資金（または事前ロックイン）を満たす。
  val invF8_P05_EconVictoryValid = (status == Finished and victoryReason == EconomicVictory) implies {
    val w = if (winner == WinnerA) "A" else "B"
    val eConn = economicConnectedOf(connectedTiles, tileFirstOwner, ECONOMIC_EXCLUDE_CAPTURED_TILES)
    and {
      treasury.get(w) >= CFG.economicTreasury or (winner == WinnerA and ROUND_END_VICTORY and ROUND_END_ECONOMIC_LOCK_IN),
      eConn.get(w).size() >= CFG.economicTiles or (winner == WinnerA and ROUND_END_VICTORY and ROUND_END_ECONOMIC_LOCK_IN),
    }
  }

  // P8-06: コア整合（スタック禁止・HP/MP/枠境界・phase/status 整合）。
  val invF8_P06_CoreAndFrozen = and {
    1 <= turn, turn <= MAX_TURNS,
    G.tiles.forall(t => UNIT_IDS.filter(id => isAt(units.get(id), t)).size() <= 1),
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      if (isAlive(u)) and { 1 <= u.hp, u.hp <= INITIAL_HP, 0 <= u.mp, u.mp <= F8_MOVE_LIMIT, LANDS.contains(u.pos) or SEAS.contains(u.pos) }
      else and { u.hp == 0, u.pos == OFF_BOARD, u.mp == 0 }
    }),
    if (status == Finished) and { phase == GameOver, f8Phase == F8GameOver, remainingSlots == 0, vpBreakdown != NoVp, winner != NoWinner, victoryReason != NoReason }
    else and { phase == PlayerTurn, vpBreakdown == NoVp, winner == NoWinner, victoryReason == NoReason, 0 <= remainingSlots, remainingSlots <= maxSlotsThisTurn },
  }

  val allInvariants = and {
    invF8_P01_FirstOwnerConsistent,
    invF8_P02_RoundEndLockInState,
    invF8_P03_CapitalFallImmediate,
    invF8_P04_TribeChoiceWellFormed,
    invF8_P05_EconVictoryValid,
    invF8_P06_CoreAndFrozen,
  }

  // ===== 時相性質 =====
  val vars = (
    turn, activePlayer, phase, remainingSlots, maxSlotsThisTurn, status, winner, victoryReason, units, tiles,
    treasury, science, exploredRuinsCount, connectedTiles, defeatedEnemyCount, vpBreakdown, techs, techFirstUnlockedTurn,
    f8Phase, pendingRuinsChoices, tileFirstOwner, roundEndLockedEconA, history,
  )

  val vpTotalWithRefundMap: PlayerId -> int = PLAYERS.mapBy(p => {
    val scVp = PLAYERS.mapBy(q => science.get(q) + (if (techs.get(q).contains("Medieval")) CFG.medievalTechCost else 0))
    vpRecordOf(CFG, LANDS, tiles, connectedTiles, treasury, scVp, exploredRuinsCount, defeatedEnemyCount, techs, p).total
  })

  pure def simRefundOutcomeOk(nVpRefund: PlayerId -> int, nWinner: Winner, nReason: VictoryReason): bool =
    if (nVpRefund.get("A") > nVpRefund.get("B")) nWinner == WinnerA and nReason == ScienceVictory
    else if (nVpRefund.get("B") > nVpRefund.get("A")) nWinner == WinnerB and nReason == EconomicVictory
    else nWinner == Draw and nReason == DrawResult

  pure def f8TransitionOk(
    cfg: F5Config, g: HexGraph,
    roundEndVictory: bool, refundSciVp: bool, exclCap: bool,
    curStatus: GameStatus, curActive: PlayerId, curWinner: Winner, curReason: VictoryReason,
    curTreasury: PlayerId -> int, curScience: PlayerId -> int, curTiles: TileId -> F5Tile,
    curTechs: PlayerId -> Set[TechId], curFirstOwner: TileId -> Owner, curLockedEconA: bool,
    nStatus: GameStatus, nActive: PlayerId, nWinner: Winner, nReason: VictoryReason,
    nTreasury: PlayerId -> int, nScience: PlayerId -> int, nTiles: TileId -> F5Tile,
    nConn: PlayerId -> Set[TileId], nTechs: PlayerId -> Set[TechId], nFirstOwner: TileId -> Owner,
    nVpRefund: PlayerId -> int
  ): bool = and {
    g.tiles.forall(t => curFirstOwner.get(t) != None implies nFirstOwner.get(t) == curFirstOwner.get(t)),
    (curStatus == Playing and curActive == "A" and roundEndVictory and not(curTechs.get("A").contains("Medieval")) and nTechs.get("A").contains("Medieval"))
      implies (nStatus == Playing),
    and {
      curStatus == Playing,
      curActive == "B",
      curLockedEconA,
      nActive != "B" or nStatus == Finished,
    } implies and {
      nStatus == Finished,
      nWinner != NoWinner,
      nReason != VpVictory,
    },
    and {
      curStatus == Playing,
      curActive == "B",
      roundEndVictory,
      refundSciVp,
      nStatus == Finished,
      nReason != CapitalFall,
      curTechs.get("A").contains("Medieval"),
      not(curTechs.get("B").contains("Medieval")),
      economicConnectedOf(nConn, nFirstOwner, exclCap).get("B").size() >= cfg.economicTiles,
      nTreasury.get("B") >= cfg.economicTreasury,
    } implies simRefundOutcomeOk(nVpRefund, nWinner, nReason),
    (curStatus == Finished) implies and {
      nStatus == Finished, nWinner == curWinner, nReason == curReason,
      nTreasury == curTreasury, nScience == curScience, nTiles == curTiles, nFirstOwner == curFirstOwner,
    },
  }

  temporal propF8Transitions = always(
    f8TransitionOk(
      CFG, G,
      ROUND_END_VICTORY, ROUND_END_REFUND_SCIENCE_VP, ECONOMIC_EXCLUDE_CAPTURED_TILES,
      status, activePlayer, winner, victoryReason, treasury, science, tiles, techs, tileFirstOwner, roundEndLockedEconA,
      next(status), next(activePlayer), next(winner), next(victoryReason), next(treasury), next(science), next(tiles),
      next(connectedTiles), next(techs), next(tileFirstOwner), next(vpTotalWithRefundMap)
    ).orKeep(vars)
  )
}

// ===== インスタンス =====

// 1) MBT・シミュレーション・run テスト用（3T・全6部隊・全操作・全 10 通りの 3 択）
module f8_mbt {
  import f5_types.* from "./f5_tech_ranged"
  import f8_types.*
  import f8_rules.*
  import f8_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, BUILDERS = PLAYERS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, CANDIDATES = F8_CANDIDATE_TRIPLES, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP,
    ALLOW_CRIT = true, ALLOW_FUMBLE = true, CFG = F8_MODEL_CONFIG,
    ROUND_END_VICTORY = true, ROUND_END_ECONOMIC_LOCK_IN = true, ROUND_END_REFUND_SCIENCE_VP = true, ECONOMIC_EXCLUDE_CAPTURED_TILES = true,
  ).*

  run unitRulesTest = all {
    assert(F8_ATK == 3),
    assert(F8_MOVE_LIMIT == 3),
    assert(firstScienceOf(F8_MODEL_CONFIG, BOARD_2X6_F5.graph, 0) == 0),
    assert(stableScienceOf(F8_MODEL_CONFIG, BOARD_2X6_F5.graph, initialF8Tiles(BOARD_2X6_F5).get(0), 0, true, false, false) == 0),
    assert(F8_MODEL_CONFIG.additionalResearchCost == 6),
    assert(F8_MODEL_CONFIG.additionalResearchSuccessScience == 2),
    assert(F8_MODEL_CONFIG.additionalResearchFumbleScience == 1),
    assert(TRIBE_POOL.length() == 5),
    assert(F8_CANDIDATE_TRIPLES.size() == 10),
  }

  run move3Test =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(stepMoveWith("A1", 3))
      .expect(and { units.get("A1").pos == 3, units.get("A1").mp == 0, allInvariants })

  run roundEndMedievalAndMove3Test =
    init
      .then(buildWith("A1", ScienceFacility)).then(unlockWith("Combat"))
      .then(EndPlayerTurn).then(EndPlayerTurn)
      .then(unlockWith("Navigation")).then(researchWith(false))
      .then(EndPlayerTurn).then(EndPlayerTurn)
      .then(unlockWith("Medieval"))
      .expect(and { techs.get("A").contains("Medieval"), status == Playing, allInvariants })
}

// 2) TLC 全探索: 中世のラウンド末遅延＋同時達成時の科学 VP 還元（BOARD_2X6_F5・A1/B1・解禁）
module f8_round_end_medieval {
  import f5_types.* from "./f5_tech_ranged"
  import f8_types.*
  import f8_rules.*
  import f8_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), BUILDERS = Set(), RECRUITERS = Set(), UNLOCKERS = Set("A"), UNLOCKABLE = Set("Combat", "Domestic", "Medieval"),
    RESEARCHERS = Set(), CANDIDATES = Set(List(OPT_MERCHANT, OPT_SCHOLARS, OPT_VANGUARD)), TRACK_HISTORY = false, TRAFFIC_CAP = 2,
    ALLOW_CRIT = false, ALLOW_FUMBLE = false, CFG = F8_MODEL_CONFIG,
    ROUND_END_VICTORY = true, ROUND_END_ECONOMIC_LOCK_IN = true, ROUND_END_REFUND_SCIENCE_VP = true, ECONOMIC_EXCLUDE_CAPTURED_TILES = true,
  ).*
}

// 3) TLC 全探索: 経済ロックイン＋占領敵地除外＋tileFirstOwner 不変（BOARD_F8_ECON・A1/B1）
module f8_econ_lockin_excl {
  import f5_types.* from "./f5_tech_ranged"
  import f8_types.*
  import f8_rules.*
  import f8_machine(
    BOARD = BOARD_F8_ECON, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), BUILDERS = Set(), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), CANDIDATES = Set(List(OPT_MERCHANT, OPT_SCHOLARS, OPT_VANGUARD)), TRACK_HISTORY = false, TRAFFIC_CAP = 2,
    ALLOW_CRIT = false, ALLOW_FUMBLE = false, CFG = F8_MODEL_CONFIG,
    ROUND_END_VICTORY = true, ROUND_END_ECONOMIC_LOCK_IN = true, ROUND_END_REFUND_SCIENCE_VP = true, ECONOMIC_EXCLUDE_CAPTURED_TILES = true,
  ).*
}

// 4) TLC 全探索: 首都陥落の即時優先（BOARD_F8_FALL・A0/B0）
module f8_capital_fall_immediate {
  import f5_types.* from "./f5_tech_ranged"
  import f8_types.*
  import f8_rules.*
  import f8_machine(
    BOARD = BOARD_F8_FALL, MAX_TURNS = 2, PLOTTABLE = Set("A0", "B0"), BUILDERS = Set(), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), CANDIDATES = Set(List(OPT_MERCHANT, OPT_SCHOLARS, OPT_VANGUARD)), TRACK_HISTORY = false, TRAFFIC_CAP = 2,
    ALLOW_CRIT = false, ALLOW_FUMBLE = false, CFG = F8_MODEL_CONFIG,
    ROUND_END_VICTORY = true, ROUND_END_ECONOMIC_LOCK_IN = true, ROUND_END_REFUND_SCIENCE_VP = true, ECONOMIC_EXCLUDE_CAPTURED_TILES = true,
  ).*
}

// 5) TLC 全探索: 部族5種プール三択＋行動枠0選択＋回復適用（1T・BOARD_2X6_F5・A1/B1・2組3択）
module f8_tribe_choice {
  import f5_types.* from "./f5_tech_ranged"
  import f8_types.*
  import f8_rules.*
  import f8_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 1, PLOTTABLE = Set("A1", "B1"), BUILDERS = Set(), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), CANDIDATES = TLC_CANDIDATE_TRIPLES, TRACK_HISTORY = false, TRAFFIC_CAP = 2,
    ALLOW_CRIT = false, ALLOW_FUMBLE = false, CFG = F8_MODEL_CONFIG,
    ROUND_END_VICTORY = true, ROUND_END_ECONOMIC_LOCK_IN = true, ROUND_END_REFUND_SCIENCE_VP = true, ECONOMIC_EXCLUDE_CAPTURED_TILES = true,
  ).*
}
