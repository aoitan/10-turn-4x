// M3 F2: 道路・航路（累計通行2回）と補給接続（首都からの BFS）・遮断・再接続・海非領有（M3-01・M3-04・C-01・C-02・I-03）。
//
// 1 Quintステップ = 1つの操作（1歩移動 StepMove / 手番終了 EndPlayerTurn / 決着後の stayFinished）。
// 戦闘・HP・経済は扱わない（F1・F3 の責務）。中立マスの通過で共有道路を作るため、移動力2の2歩移動は縮約しない。
// 補給接続は初期状態と毎操作の後に純粋に再計算する（I-03 案A）。
//
// モジュール:
//   f2_supply_rules     状態を持たない規則（3×3盤面・進入判定・通過可能判定・BFS・独立な閉包/カット述語）
//   f2_supply_machine   状態機械・不変条件 P-04・P-05・P-10・負例専用の壊れた遷移（盤面・海解禁・ターン上限は const）
//   f2_road_supply_land 2×4（海不可）・3ターンのインスタンスと run テスト（TRACK_HISTORY = false）
//   f2_road_supply_sea  3×3（海解禁）・3ターンのインスタンスと run テスト（TRACK_HISTORY = false）
//   Witness は formal/witnesses/f2_witnesses.qnt が TRACK_HISTORY = true で同じ盤面を使う。

module f2_supply_rules {
  import f1_turn_types.* from "./f1_turn_types"

  // 部隊。戦闘を扱わないので HP・撃破・手番開始位置は持たない。手番外は mp 0・未行動・訪問なしにそろえる。
  type SupplyUnit = {
    owner: PlayerId,
    pos: TileId,
    mp: int,
    actedThisTurn: bool,
    visitedThisTurn: Set[TileId],
  }

  // 3×3 の odd-r ヘクス盤面（src/core/map-graph.ts の GRID3X3_HEX と同じ）。
  //   行0:  0山  1海  2A首都
  //   行1:    3B  4陸  5A
  //   行2:  6B首都 7海  8山
  pure val BOARD_3X3_HEX: HexBoard = {
    rows: 3,
    cols: 3,
    graph: {
      tiles: 0.to(8),
      edges: Set(
        (0, 1), (1, 2), (3, 4), (4, 5), (6, 7), (7, 8),
        (0, 3), (1, 3), (1, 4), (2, 4), (2, 5), (3, 6), (3, 7), (4, 7), (4, 8), (5, 8)
      ),
      terrain: Map(
        0 -> Mountain, 1 -> Sea, 2 -> Land, 3 -> Land, 4 -> Land, 5 -> Land, 6 -> Land, 7 -> Sea, 8 -> Mountain
      ),
    },
    capitals: Map("A" -> 2, "B" -> 6),
    territory: Map(
      0 -> None, 1 -> None, 2 -> Some("A"), 3 -> Some("B"), 4 -> None,
      5 -> Some("A"), 6 -> Some("B"), 7 -> None, 8 -> None
    ),
    placement: Map("A0" -> 2, "A1" -> 5, "B0" -> 6, "B1" -> 3),
  }

  // 部隊が進入・滞在できる地形。陸は常に、海は seaPassable のときだけ（航路）。山は進入できない。
  pure def isEnterable(g: HexGraph, seaPassable: bool, t: TileId): bool =
    g.tiles.exists(tile => tile == t and (g.terrain.get(tile) == Land or (seaPassable and g.terrain.get(tile) == Sea)))

  pure def isLand(g: HexGraph, t: TileId): bool = g.tiles.exists(tile => tile == t and g.terrain.get(tile) == Land)

  pure def occupied(us: UnitId -> SupplyUnit, t: TileId): bool = UNIT_IDS.exists(id => us.get(id).pos == t)

  // 勢力 p 以外の部隊がマス t にいる。
  pure def hasEnemyUnit(us: UnitId -> SupplyUnit, p: PlayerId, t: TileId): bool =
    UNIT_IDS.exists(id => us.get(id).owner != p and us.get(id).pos == t)

  // 道路・航路（M3-01）: 通行回数が閾値に達したマス。所有者に関係なく全勢力で共有する。
  pure def ownerIsOrRoad(ts: TileId -> TileState, p: PlayerId, t: TileId): bool =
    ts.get(t).owner == Some(p) or (ts.get(t).owner == None and ts.get(t).hasRoad)

  // M3-04 / C-01: 勢力 p の補給が通れるマス（敵部隊がいない、かつ自領か中立の道路・航路）。
  pure def supplyPassable(ts: TileId -> TileState, us: UnitId -> SupplyUnit, p: PlayerId, t: TileId): bool =
    not(hasEnemyUnit(us, p, t)) and ownerIsOrRoad(ts, p, t)

  // 有界 foldl の BFS: 首都（通れるときだけ）から、通れる隣接マスへタイル数回だけ広げる。pass は通れるマスの集合。
  // Apalache 向けに（ADR-M3-01）、記号的な集合 reach の要素ではなく定数集合 g.tiles の上で量化する
  // （reach ∪ { u ∈ pass | reach に隣接 } と同じ集合）。
  pure def bfsBy(g: HexGraph, cap: TileId, pass: Set[TileId]): Set[TileId] = {
    val start = if (pass.contains(cap)) Set(cap) else Set()
    range(0, g.tiles.size()).foldl(start, (reach, _) =>
      g.tiles.filter(u => reach.contains(u) or (pass.contains(u) and g.tiles.exists(t => reach.contains(t) and isAdjacent(g, t, u)))))
  }

  // 補給が届くマス（中立の道路・航路を含む）。
  pure def reachFrom(g: HexGraph, ts: TileId -> TileState, us: UnitId -> SupplyUnit, p: PlayerId, cap: TileId): Set[TileId] =
    bfsBy(g, cap, g.tiles.filter(t => supplyPassable(ts, us, p, t)))

  // マス blocked を通れないものとした補給の到達（Witness で「そのマスが接続に不可欠」を判定する）。
  pure def supplyReachWithout(
    g: HexGraph, ts: TileId -> TileState, us: UnitId -> SupplyUnit, p: PlayerId, cap: TileId, blocked: TileId
  ): Set[TileId] = bfsBy(g, cap, g.tiles.filter(t => t != blocked and supplyPassable(ts, us, p, t)))

  // 負例専用: 敵部隊による遮断を無視した到達（C-01 違反）。
  pure def supplyReachIgnoringUnits(g: HexGraph, ts: TileId -> TileState, p: PlayerId, cap: TileId): Set[TileId] =
    bfsBy(g, cap, g.tiles.filter(t => ownerIsOrRoad(ts, p, t)))

  pure def ownedIn(ts: TileId -> TileState, p: PlayerId, s: Set[TileId]): Set[TileId] = s.filter(t => ts.get(t).owner == Some(p))

  // P-05 の BFS と独立な特徴づけ: reach は「通れるマスだけからなり、首都（通れるなら）を含み、通れる隣接マスへの漏れがなく、
  // 首都を含まない空でない部分集合はどれも reach の残りと隣接する（カット条件＝連結で余分な孤立部分がない）」集合。
  // これを満たす集合は「首都から通れるマスだけで到達できるマス全体」とちょうど一致する。
  pure def isSupplyComponent(g: HexGraph, pass: Set[TileId], cap: TileId, reach: Set[TileId]): bool = and {
    reach.subseteq(pass),
    pass.contains(cap) iff reach.contains(cap),
    not(pass.contains(cap)) implies reach == Set(),
    reach.forall(t => pass.forall(u => isAdjacent(g, t, u) implies reach.contains(u))),
    reach.exclude(Set(cap)).powerset().forall(s =>
      s != Set() implies s.exists(x => reach.exclude(s).exists(y => isAdjacent(g, x, y)))),
  }

  // ADR-M3-01: 上の述語の冪集合（Apalache で SMT 展開が爆発し OOM になった）を使わない、距離 witness 方式の同じ特徴づけ。
  // dist は「首都からの距離」の証拠で、reach の首都は 0、首都以外は 1..(タイル数-1) で、1つ小さい距離の隣接マスが reach にある。
  // 首都以外に距離 0 はないので、どのマスからも距離が狭義に減る隣接の鎖で首都へ下りられる（＝首都と連結で、孤立成分がない）。
  // これに「漏れなし」を合わせると、reach は首都から通れるマスだけで到達できるマス全体と一致する。
  // 判定は dist の出所に依らず健全（偽の dist では満たせない）なので、dist を BFS 風に作っても同語反復にはならない。
  // Apalache 向けに、量化はすべて定数集合 g.tiles の上で行い、記号的な集合の要素で map を引かない。
  pure def isSupplyComponentByDistance(
    g: HexGraph, pass: Set[TileId], cap: TileId, reach: Set[TileId], dist: TileId -> int
  ): bool = and {
    reach.subseteq(pass),
    pass.contains(cap) iff reach.contains(cap),
    not(pass.contains(cap)) implies reach == Set(),
    g.tiles.forall(t => g.tiles.forall(u =>
      (reach.contains(t) and pass.contains(u) and isAdjacent(g, t, u)) implies reach.contains(u))),
    g.tiles.forall(t => reach.contains(t) implies (
      if (t == cap) dist.get(t) == 0
      else and {
        1 <= dist.get(t),
        dist.get(t) < g.tiles.size(),
        g.tiles.exists(u => and { reach.contains(u), isAdjacent(g, t, u), dist.get(u) == dist.get(t) - 1 }),
      })),
  }

  // 距離 witness の候補: 首都（通れるなら）を 0 とし、k 層目では「未到達（値がタイル数）で通れて、k-1 の隣接マスがある」マスを k にする。
  // どの層にも入らないマスはタイル数のまま（isSupplyComponentByDistance では範囲外＝拒否）。
  // Apalache 向けに、蓄積は定数の定義域 g.tiles 上の整数 map だけにする（集合・タプルを蓄積しない）。
  // range の上限は let 束縛を受け付けない（定数整数が必要）ので、bfsBy と同じく直接書く。
  pure def distanceWitness(g: HexGraph, pass: Set[TileId], cap: TileId): TileId -> int =
    range(1, g.tiles.size()).foldl(
      g.tiles.mapBy(t => if (t == cap and pass.contains(cap)) 0 else g.tiles.size()),
      (d, k) => g.tiles.mapBy(t =>
        if (d.get(t) == g.tiles.size() and pass.contains(t) and g.tiles.exists(u => isAdjacent(g, u, t) and d.get(u) == k - 1)) k
        else d.get(t)))

  pure def restUnit(u: SupplyUnit): SupplyUnit = { ...u, mp: 0, actedThisTurn: false, visitedThisTurn: Set() }
  pure def startUnit(u: SupplyUnit): SupplyUnit = { ...u, mp: MOVE_LIMIT, actedThisTurn: false, visitedThisTurn: Set(u.pos) }

  pure def initialUnits(b: HexBoard): UnitId -> SupplyUnit = UNIT_IDS.mapBy(id => {
    val u = { owner: playerOf(id), pos: b.placement.get(id), mp: 0, actedThisTurn: false, visitedThisTurn: Set() }
    if (playerOf(id) == "A") startUnit(u) else u
  })

  pure def initialTiles(b: HexBoard): TileId -> TileState =
    b.graph.tiles.mapBy(t => { owner: b.territory.get(t), traffic: 0, hasRoad: false })

  // 実際の進入: 通行回数を +1（ROAD_THRESHOLD で頭打ち。道路化の判定は頭打ちしない場合と同じ、ADR-V3-M1-01）。
  pure def enteredTile(ts: TileId -> TileState, t: TileId): TileId -> TileState = {
    val n = if (ts.get(t).traffic + 1 > ROAD_THRESHOLD) ROAD_THRESHOLD else ts.get(t).traffic + 1
    ts.set(t, { ...ts.get(t), traffic: n, hasRoad: n >= ROAD_THRESHOLD })
  }

  // 手番終了の領有確定: 手番の勢力の部隊が滞在する陸マスだけを領有する（V3-05。海は領有しない、C-02・P-10）。
  pure def captured(g: HexGraph, us: UnitId -> SupplyUnit, ts: TileId -> TileState, p: PlayerId): TileId -> TileState =
    ts.keys().mapBy(t =>
      if (isLand(g, t) and UNIT_IDS.exists(id => us.get(id).owner == p and us.get(id).pos == t)) { ...ts.get(t), owner: Some(p) }
      else ts.get(t))

  // 負例専用: 海も含めて滞在マスを領有してしまう（C-02 違反）。
  pure def capturedIncludingSea(us: UnitId -> SupplyUnit, ts: TileId -> TileState, p: PlayerId): TileId -> TileState =
    ts.keys().mapBy(t =>
      if (UNIT_IDS.exists(id => us.get(id).owner == p and us.get(id).pos == t)) { ...ts.get(t), owner: Some(p) } else ts.get(t))

  // 首都の領有だけで決める。両首都陥落は引き分け（V3-07 / D-06）。
  pure def decide(b: HexBoard, ts: TileId -> TileState): Winner = {
    val aFell = ts.get(b.capitals.get("A")).owner == Some("B")
    val bFell = ts.get(b.capitals.get("B")).owner == Some("A")
    if (aFell and bFell) Draw else if (bFell) WinnerA else if (aFell) WinnerB else NoWinner
  }
}

module f2_supply_machine {
  import f1_turn_types.* from "./f1_turn_types"
  import f2_supply_rules.*

  const BOARD: HexBoard
  const SEA_PASSABLE: bool
  const MAX_TURNS: int
  // true なら Witness 用の履歴（prevConnected・cutTiles）を残す。false なら固定値にして状態数を抑える（TLC 全探索用）。
  const TRACK_HISTORY: bool

  var turn: int
  var activePlayer: PlayerId
  var remainingSlots: int
  var status: GameStatus
  var winner: Winner
  var units: UnitId -> SupplyUnit
  var tiles: TileId -> TileState
  // 補給接続（M3-04）: 首都から BFS で届く自領。毎操作の後に再計算する（I-03 案A）。
  var connected: PlayerId -> Set[TileId]

  // --- 検査用の補助変数（規則の判定には使わない） ---
  // BFS が届いたマス全体（中立の道路・航路を含む）。P-05 で独立な述語と比べる。
  var supplyReach: PlayerId -> Set[TileId]
  // 実際の進入（位置を変えてそのマスへ入った部隊）から数えた累計。tiles の通行回数とは別に、位置の差だけから数える。
  var actualEntries: TileId -> int
  // 直前の状態のタイル・補給接続（P-04 の単調性と Witness の遷移判定用）。
  var prevTiles: TileId -> TileState
  var prevConnected: PlayerId -> Set[TileId]
  // 接続から切れて飛び地になった自領の履歴（領有を失うと消える）。W2-03 用。
  var cutTiles: PlayerId -> Set[TileId]

  def reachOf(ts: TileId -> TileState, us: UnitId -> SupplyUnit): PlayerId -> Set[TileId] =
    PLAYERS.mapBy(p => reachFrom(BOARD.graph, ts, us, p, BOARD.capitals.get(p)))

  pure def connectedFrom(ts: TileId -> TileState, reach: PlayerId -> Set[TileId]): PlayerId -> Set[TileId] =
    PLAYERS.mapBy(p => ownedIn(ts, p, reach.get(p)))

  // 位置を変えてそのマスへ入った部隊の数を足す（ROAD_THRESHOLD で頭打ち）。
  pure def plusEntries(entries: TileId -> int, pre: UnitId -> SupplyUnit, post: UnitId -> SupplyUnit): TileId -> int =
    entries.keys().mapBy(t => {
      val n = entries.get(t) + UNIT_IDS.filter(id => post.get(id).pos == t and pre.get(id).pos != t).size()
      if (n > ROAD_THRESHOLD) ROAD_THRESHOLD else n
    })

  pure def emptyByPlayer: PlayerId -> Set[TileId] = PLAYERS.mapBy(p => Set())

  action initWith(us: UnitId -> SupplyUnit, ts: TileId -> TileState): bool = {
    val reach = reachOf(ts, us)
    all {
      turn' = 1,
      activePlayer' = "A",
      remainingSlots' = SLOTS_PER_TURN,
      status' = Playing,
      winner' = NoWinner,
      units' = us,
      tiles' = ts,
      supplyReach' = reach,
      connected' = connectedFrom(ts, reach),
      actualEntries' = ts.keys().mapBy(t => 0),
      prevTiles' = ts,
      prevConnected' = if (TRACK_HISTORY) connectedFrom(ts, reach) else emptyByPlayer,
      cutTiles' = emptyByPlayer,
    }
  }

  action init = initWith(initialUnits(BOARD), initialTiles(BOARD))

  // 全ステップの共通部分: 補給接続の再計算（reach は呼び出し側で決める。負例だけが別の計算を渡す）と補助変数の更新。
  action commit(
    t: int, active: PlayerId, slots: int, st: GameStatus, w: Winner,
    us: UnitId -> SupplyUnit, ts: TileId -> TileState, reach: PlayerId -> Set[TileId]
  ): bool = {
    val conn = connectedFrom(ts, reach)
    all {
      turn' = t,
      activePlayer' = active,
      remainingSlots' = slots,
      status' = st,
      winner' = w,
      units' = us,
      tiles' = ts,
      supplyReach' = reach,
      connected' = conn,
      actualEntries' = plusEntries(actualEntries, units, us),
      prevTiles' = tiles,
      prevConnected' = if (TRACK_HISTORY) connected else emptyByPlayer,
      cutTiles' =
        if (TRACK_HISTORY) PLAYERS.mapBy(p =>
          ownedIn(ts, p, cutTiles.get(p).union(connected.get(p).filter(x => not(conn.get(p).contains(x))))))
        else emptyByPlayer,
    }
  }

  def canStepMove(id: UnitId, dst: TileId): bool = {
    val u = units.get(id)
    and {
      status == Playing,
      u.owner == activePlayer,
      u.mp >= 1,
      u.actedThisTurn or remainingSlots >= 1,
      isAdjacent(BOARD.graph, u.pos, dst),
      isEnterable(BOARD.graph, SEA_PASSABLE, dst),
      not(occupied(units, dst)),
      not(u.visitedThisTurn.contains(dst)),
    }
  }

  def movedUnits(id: UnitId, dst: TileId): UnitId -> SupplyUnit = {
    val u = units.get(id)
    units.set(id, { ...u, pos: dst, mp: u.mp - 1, actedThisTurn: true, visitedThisTurn: u.visitedThisTurn.union(Set(dst)) })
  }

  def slotsAfter(id: UnitId): int = if (units.get(id).actedThisTurn) remainingSlots else remainingSlots - 1

  // 1歩の移動。到着マスの通行回数だけを +1 し、領有は変えない（V3-05）。補給接続は移動の直後に再計算する（I-03）。
  action stepMoveWith(id: UnitId, dst: TileId): bool = all {
    canStepMove(id, dst),
    {
      val us = movedUnits(id, dst)
      val ts = enteredTile(tiles, dst)
      commit(turn, activePlayer, slotsAfter(id), status, winner, us, ts, reachOf(ts, us))
    },
  }

  action StepMove = {
    nondet id = UNIT_IDS.oneOf()
    nondet dst = BOARD.graph.tiles.oneOf()
    stepMoveWith(id, dst)
  }

  // 手番終了: 滞在する陸マスの領有確定 → 首都による決着 → 時間切れ → 相手の手番開始 → 補給接続の再計算。
  // capture は領有確定の関数（負例だけが壊れたものを渡す）。
  action endWith(ts: TileId -> TileState, ignoreBlockade: bool): bool = {
    val decided = decide(BOARD, ts)
    val isDecided = decided != NoWinner
    val isTimeUp = not(isDecided) and activePlayer == "B" and turn >= MAX_TURNS
    val isOver = isDecided or isTimeUp
    val nextPlayer = opponent(activePlayer)
    val us =
      if (isOver) UNIT_IDS.mapBy(id => restUnit(units.get(id)))
      else UNIT_IDS.mapBy(id => if (units.get(id).owner == nextPlayer) startUnit(units.get(id)) else restUnit(units.get(id)))
    val reach =
      if (ignoreBlockade) PLAYERS.mapBy(p => supplyReachIgnoringUnits(BOARD.graph, ts, p, BOARD.capitals.get(p)))
      else reachOf(ts, us)
    all {
      status == Playing,
      commit(
        if (not(isOver) and activePlayer == "B") turn + 1 else turn,
        if (isOver) activePlayer else nextPlayer,
        if (isOver) 0 else SLOTS_PER_TURN,
        if (isOver) Finished else Playing,
        if (isDecided) decided else if (isTimeUp) TimeUp else NoWinner,
        us, ts, reach,
      ),
    }
  }

  action EndPlayerTurn = endWith(captured(BOARD.graph, units, tiles, activePlayer), false)

  // 決着後は観測項目を何も変えない。
  action stayFinished = all { status == Finished, commit(turn, activePlayer, remainingSlots, status, winner, units, tiles, supplyReach) }

  action step = any { StepMove, EndPlayerTurn, stayFinished }

  // ===== 負例専用の壊れた遷移（検査が空虚でないことを TLC で確かめる） =====

  // 領有が変わったマスの道路をリセットしてしまう（M3-01 の共有道路の維持に違反）→ P-04。
  action EndPlayerTurnResettingRoad = {
    val ts = captured(BOARD.graph, units, tiles, activePlayer)
    endWith(ts.keys().mapBy(t =>
      if (ts.get(t).owner != tiles.get(t).owner) { ...ts.get(t), traffic: 0, hasRoad: false } else ts.get(t)), false)
  }

  // 敵部隊の遮断を無視して移動後の補給接続を計算してしまう（C-01 違反）→ P-05。
  action stepMoveIgnoringBlockade(id: UnitId, dst: TileId): bool = all {
    canStepMove(id, dst),
    {
      val us = movedUnits(id, dst)
      val ts = enteredTile(tiles, dst)
      commit(turn, activePlayer, slotsAfter(id), status, winner, us, ts,
        PLAYERS.mapBy(p => supplyReachIgnoringUnits(BOARD.graph, ts, p, BOARD.capitals.get(p))))
    },
  }

  action StepMoveIgnoringBlockade = {
    nondet id = UNIT_IDS.oneOf()
    nondet dst = BOARD.graph.tiles.oneOf()
    stepMoveIgnoringBlockade(id, dst)
  }

  // 手番終了で海の滞在マスまで領有してしまう（C-02 違反）→ P-10。
  action EndPlayerTurnCapturingSea = endWith(capturedIncludingSea(units, tiles, activePlayer), false)

  action stepResetRoadOnCapture = any { StepMove, EndPlayerTurnResettingRoad, stayFinished }
  action stepIgnoreEnemyBlockade = any { StepMoveIgnoringBlockade, endWith(captured(BOARD.graph, units, tiles, activePlayer), true), stayFinished }
  action stepCaptureSeaTile = any { StepMove, EndPlayerTurnCapturingSea, stayFinished }

  // ===== 不変条件 =====

  // P-04: 道路・航路は実際の進入の累計（actualEntries、位置の差だけから数えた補助変数）が閾値に達したマスとちょうど一致し、
  // 一度立った道路は消えない（単調非減少）。領有が A / B / None の間で変わっても道路は保たれる。
  val invP04_RoadMatchesEntryHistory = and {
    tiles.keys().forall(t => tiles.get(t).hasRoad == (actualEntries.get(t) >= ROAD_THRESHOLD)),
    tiles.keys().forall(t => prevTiles.get(t).hasRoad implies tiles.get(t).hasRoad),
    tiles.keys().forall(t => prevTiles.get(t).traffic <= tiles.get(t).traffic),
    tiles.keys().forall(t => (prevTiles.get(t).hasRoad and prevTiles.get(t).owner != tiles.get(t).owner) implies tiles.get(t).hasRoad),
  }

  // P-05: BFS の結果（supplyReach）が、BFS と独立な閉包・カット述語 isSupplyComponent を満たし、
  // 補給接続 connected はその中の自領とちょうど一致する。通過可能の判定は C-01 の定義をここで書き直したものを使う。
  // C-01 の通過可能条件を、規則の supplyPassable とは別に書き直したもの（P-05 の独立な基準）。
  pure def p05Pass(us: UnitId -> SupplyUnit, ts: TileId -> TileState, p: PlayerId, t: TileId): bool = and {
    UNIT_IDS.forall(id => us.get(id).pos == t implies us.get(id).owner == p),
    or { ts.get(t).owner == Some(p), and { ts.get(t).owner == None, ts.get(t).hasRoad } },
  }

  val invP05_SupplyMatchesClosure = PLAYERS.forall(p => and {
    isSupplyComponent(BOARD.graph, BOARD.graph.tiles.filter(t => p05Pass(units, tiles, p, t)), BOARD.capitals.get(p), supplyReach.get(p)),
    connected.get(p) == supplyReach.get(p).filter(t => tiles.get(t).owner == Some(p)),
  })

  // P-05（ADR-M3-01）: 冪集合を使わない距離 witness 方式で同じことを確かめる。
  // TLC 全探索で上の invP05_SupplyMatchesClosure と両方を検査する（Apalache 有界検査は -Xmx8G でも OOM のため実施しない）。
  val invP05_SupplyClosureNoPowerset = PLAYERS.forall(p => {
    val pass = BOARD.graph.tiles.filter(t => p05Pass(units, tiles, p, t))
    val cap = BOARD.capitals.get(p)
    and {
      isSupplyComponentByDistance(BOARD.graph, pass, cap, supplyReach.get(p), distanceWitness(BOARD.graph, pass, cap)),
      connected.get(p) == supplyReach.get(p).filter(t => tiles.get(t).owner == Some(p)),
    }
  })

  // P-10: 陸以外（海・山）は常に中立。山には進入しない。海は SEA_PASSABLE のときだけ進入でき、
  // そのときは航路化（hasRoad）しても中立のまま。海不可なら海は通行0・道路なし。
  val invP10_SeaUnownedAndRoutes = BOARD.graph.tiles.forall(t => and {
    not(isLand(BOARD.graph, t)) implies tiles.get(t).owner == None,
    not(isEnterable(BOARD.graph, SEA_PASSABLE, t)) implies and {
      tiles.get(t).traffic == 0,
      not(tiles.get(t).hasRoad),
      UNIT_IDS.forall(id => units.get(id).pos != t),
    },
  })

  // 部隊の基本的な整合（重なりなし・行動枠・移動力・訪問記録）。
  val invUnitsConsistent = and {
    UNIT_IDS.forall(a => UNIT_IDS.forall(b => a != b implies units.get(a).pos != units.get(b).pos)),
    UNIT_IDS.forall(id => isEnterable(BOARD.graph, SEA_PASSABLE, units.get(id).pos)),
    0 <= remainingSlots and remainingSlots <= SLOTS_PER_TURN,
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      if (status == Playing and u.owner == activePlayer) and {
        u.actedThisTurn iff u.mp < MOVE_LIMIT,
        u.visitedThisTurn.contains(u.pos),
        u.visitedThisTurn.size() + u.mp == 1 + MOVE_LIMIT,
      } else and { u.mp == 0, not(u.actedThisTurn), u.visitedThisTurn == Set() }
    }),
    status == Playing implies
      UNIT_IDS.filter(id => units.get(id).owner == activePlayer and units.get(id).actedThisTurn).size() == SLOTS_PER_TURN - remainingSlots,
    1 <= turn and turn <= MAX_TURNS,
  }

  val allInvariants = and {
    invP04_RoadMatchesEntryHistory, invP05_SupplyMatchesClosure, invP05_SupplyClosureNoPowerset, invP10_SeaUnownedAndRoutes, invUnitsConsistent,
  }
}

// 2×4ヘクス（海不可）・3ターン。
module f2_road_supply_land {
  import f1_turn_types.* from "./f1_turn_types"
  import f2_supply_rules.*
  import f2_supply_machine(BOARD = BOARD_2X4_HEX, SEA_PASSABLE = false, MAX_TURNS = 3, TRACK_HISTORY = false).*

  def ownerOf(t: TileId): Owner = tiles.get(t).owner

  run initialSupplyTest = init.expect(and {
    connected.get("A") == Set(2, 3), connected.get("B") == Set(4, 5),
    supplyReach.get("A") == Set(2, 3), supplyReach.get("B") == Set(4, 5),
    actualEntries.keys().forall(t => actualEntries.get(t) == 0), allInvariants,
  })

  // 海不可: 海へは進入できない。
  run cannotEnterSeaTest = init.then(stepMoveWith("A0", 7).fail())
  // 2歩移動は維持（2歩で移動力を使い切り、3歩目はどこへも行けない）。
  run twoStepsOnlyTest =
    init.then(stepMoveWith("A1", 1)).then(stepMoveWith("A0", 6)).then(stepMoveWith("A0", 2))
      .expect(and { units.get("A0").mp == 0, BOARD.graph.tiles.forall(t => not(canStepMove("A0", t))), allInvariants })

  // W2-01 の形: 6 を B1 と A0 がそれぞれ通過して中立のまま道路化し、A 首都3から 6 を経て 5・1 へ補給が届く。
  run neutralRoadConnectsTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .expect(and { ownerOf(2) == Some("B"), connected.get("A") == Set(3), allInvariants })
      .then(stepMoveWith("A0", 6)).expect(and { tiles.get(6).hasRoad, ownerOf(6) == None, allInvariants })
      .then(stepMoveWith("A0", 5)).then(EndPlayerTurn)
      .expect(and {
        ownerOf(6) == None, tiles.get(6).hasRoad, ownerOf(5) == Some("A"),
        connected.get("A") == Set(1, 3, 5), supplyReach.get("A") == Set(1, 3, 5, 6),
        supplyReachWithout(BOARD.graph, tiles, units, "A", 3, 6) == Set(3), status == Playing, allInvariants,
      })

  // W2-02 の形: A が 1 を領有した後、B1 が 2 へ進入すると、1 は A 領のまま飛び地になる（移動の直後に再計算、I-03）。
  run enemyUnitCutsTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .expect(and { connected.get("A") == Set(1, 2, 3), allInvariants })
      .then(stepMoveWith("B1", 2))
      .expect(and { ownerOf(2) == Some("A"), ownerOf(1) == Some("A"), connected.get("A") == Set(3), allInvariants })

  // W2-03 の形: 飛び地 1 が、5・6 の獲得（3→6→… ではなく 6 と 5 の領有）で再接続する。
  run reconnectByCaptureTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .expect(and { ownerOf(2) == Some("B"), ownerOf(1) == Some("A"), not(connected.get("A").contains(1)), allInvariants })
      .then(stepMoveWith("A0", 5)).then(EndPlayerTurn)
      .expect(and { ownerOf(5) == Some("A"), ownerOf(6) == Some("A"), connected.get("A") == Set(1, 3, 5, 6), allInvariants })

  // 領有が変わっても道路は消えない（P-04）。中立の道路 6 を B が領有（None → B）しても道路のまま。
  run roadSurvivesCaptureTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6)).then(stepMoveWith("A0", 5)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(EndPlayerTurn)
      .expect(and {
        ownerOf(6) == Some("B"), prevTiles.get(6).owner == None, tiles.get(6).hasRoad, actualEntries.get(6) == ROAD_THRESHOLD,
        allInvariants,
      })

  // 負例: 壊れた遷移を不変条件が拒否する。
  run ignoreBlockadeIsRejectedTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveIgnoringBlockade("B1", 2))
      .expect(and { connected.get("A").contains(2), not(invP05_SupplyMatchesClosure), invP04_RoadMatchesEntryHistory })
  run resetRoadOnCaptureIsRejectedTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6)).then(stepMoveWith("A0", 5)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).expect(and { ownerOf(6) == None, tiles.get(6).hasRoad, allInvariants })
      .then(EndPlayerTurnResettingRoad)
      .expect(and { ownerOf(6) == Some("B"), not(tiles.get(6).hasRoad), not(invP04_RoadMatchesEntryHistory), invP10_SeaUnownedAndRoutes })

  // 独立述語の単体確認: 余分な孤立部分を含む集合・漏れのある集合は満たさない。
  run closurePredicateTest = all {
    val g = BOARD_2X4_HEX.graph
    and {
      // 2・3・5 は連結（2-3, 2-5）。
      assert(isSupplyComponent(g, Set(2, 3, 5), 3, Set(2, 3, 5))),
      // 漏れ: 5 が通れるのに含まない。
      assert(not(isSupplyComponent(g, Set(2, 3, 5), 3, Set(2, 3)))),
      // 余分な孤立部分: 1・5 は首都3と隣接しない（カット条件で拒否）。
      assert(not(isSupplyComponent(g, Set(1, 3, 5), 3, Set(1, 3, 5)))),
      assert(isSupplyComponent(g, Set(1, 3, 5), 3, Set(3))),
      // 首都が通れないなら空集合だけ。
      assert(isSupplyComponent(g, Set(1, 2), 3, Set())),
      assert(not(isSupplyComponent(g, Set(1, 2), 3, Set(1, 2)))),
      // 通れないマスを含む集合は拒否。
      assert(not(isSupplyComponent(g, Set(3), 3, Set(2, 3)))),
    }
  }

  // 冪集合なしの距離 witness 述語（ADR-M3-01）も、上と同じ集合を同じように判定する。
  run closureNoPowersetPredicateTest = all {
    val g = BOARD_2X4_HEX.graph
    pure def ok(pass: Set[TileId], reach: Set[TileId]): bool =
      isSupplyComponentByDistance(g, pass, 3, reach, distanceWitness(g, pass, 3))
    and {
      assert(ok(Set(2, 3, 5), Set(2, 3, 5))),
      assert(distanceWitness(g, Set(2, 3, 5), 3) == Map(0 -> 8, 1 -> 8, 2 -> 1, 3 -> 0, 4 -> 8, 5 -> 2, 6 -> 8, 7 -> 8)),
      assert(not(ok(Set(2, 3, 5), Set(2, 3)))),
      // 余分な孤立部分 1・5: 距離 witness が届かない（8）ので拒否する。
      assert(not(ok(Set(1, 3, 5), Set(1, 3, 5)))),
      // 距離を偽っても、首都へ下る隣接の鎖がなければ拒否する（witness の出所に依らず健全）。
      assert(not(isSupplyComponentByDistance(g, Set(1, 3, 5), 3, Set(1, 3, 5), Map(0 -> 8, 1 -> 1, 2 -> 8, 3 -> 0, 4 -> 8, 5 -> 2, 6 -> 8, 7 -> 8)))),
      // 首都以外に距離 0 を置いても拒否する。
      assert(not(isSupplyComponentByDistance(g, Set(1, 3, 5), 3, Set(1, 3, 5), Map(0 -> 8, 1 -> 0, 2 -> 8, 3 -> 0, 4 -> 8, 5 -> 0, 6 -> 8, 7 -> 8)))),
      assert(ok(Set(1, 3, 5), Set(3))),
      assert(ok(Set(1, 2), Set())),
      assert(not(ok(Set(1, 2), Set(1, 2)))),
      assert(not(ok(Set(3), Set(2, 3)))),
    }
  }

  // 負例: 遮断を無視した接続は、冪集合なしの述語でも拒否する。
  run ignoreBlockadeIsRejectedNoPowersetTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveIgnoringBlockade("B1", 2))
      .expect(and { not(invP05_SupplyClosureNoPowerset), invP04_RoadMatchesEntryHistory })
}

// 3×3ヘクス（海解禁）・3ターン。海タイル 1・7 への進入・航路化・海路の遮断と退去による再接続を確かめる。
module f2_road_supply_sea {
  import f1_turn_types.* from "./f1_turn_types"
  import f2_supply_rules.*
  import f2_supply_machine(BOARD = BOARD_3X3_HEX, SEA_PASSABLE = true, MAX_TURNS = 3, TRACK_HISTORY = false).*

  def ownerOf(t: TileId): Owner = tiles.get(t).owner

  // 盤面: 辺が odd-r の6近傍の式と一致し、GRID3X3_HEX と同じ地形・首都・初期領有・配置。
  run board3x3Test = all {
    val b = BOARD_3X3_HEX
    and {
      assert(b.graph.tiles.forall(t => oddRNeighbors(b, t) == neighbors(b.graph, t))),
      assert(b.graph.edges.size() == 16),
      assert(b.graph.tiles.filter(t => b.graph.terrain.get(t) == Sea) == Set(1, 7)),
      assert(b.graph.tiles.filter(t => b.graph.terrain.get(t) == Mountain) == Set(0, 8)),
    }
  }

  run initialSupplyTest = init.expect(and {
    connected.get("A") == Set(2, 5), connected.get("B") == Set(3, 6), allInvariants,
  })

  run cannotEnterMountainTest = init.then(EndPlayerTurn).then(stepMoveWith("B1", 0).fail())

  // 海に滞在して手番を終えても領有しない（P-10）。
  run seaStayUnownedTest =
    init.then(stepMoveWith("A0", 1)).then(EndPlayerTurn)
      .expect(and { ownerOf(1) == None, units.get("A0").pos == 1, allInvariants })

  // W2-04 の形: 7 を B0 が通過・B1 が進入して航路化し、A0 が 3 に入ると B の 4 は航路 7 経由だけで接続する。
  run seaRouteConnectsTest =
    init.then(stepMoveWith("A0", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B0", 7)).then(stepMoveWith("B0", 4)).then(stepMoveWith("B1", 7)).then(EndPlayerTurn)
      .expect(and { tiles.get(7).hasRoad, ownerOf(7) == None, ownerOf(4) == Some("B"), allInvariants })
      .then(stepMoveWith("A0", 3))
      .expect(and {
        connected.get("B") == Set(4, 6), supplyReach.get("B") == Set(4, 6, 7),
        supplyReachWithout(BOARD.graph, tiles, units, "B", 6, 7) == Set(6), allInvariants,
      })

  // 航路上の敵部隊で遮断され、退去すると再接続する。A の 3 は、B 領 4 に囲まれて航路 1 経由でしか届かない。
  run seaRouteBlockadeAndRetreatTest =
    init.then(stepMoveWith("A0", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 3)).then(EndPlayerTurn)
      .expect(and { ownerOf(3) == Some("A"), not(connected.get("A").contains(3)), not(tiles.get(1).hasRoad), allInvariants })
      .then(stepMoveWith("B1", 1)).then(EndPlayerTurn)
      .expect(and { tiles.get(1).hasRoad, ownerOf(1) == None, units.get("B1").pos == 1, not(connected.get("A").contains(3)), allInvariants })
      .then(EndPlayerTurn).then(stepMoveWith("B1", 4))
      .expect(and { connected.get("A") == Set(2, 3, 5), supplyReach.get("A") == Set(1, 2, 3, 5), allInvariants })

  run captureSeaIsRejectedTest =
    init.then(stepMoveWith("A0", 1)).then(EndPlayerTurnCapturingSea)
      .expect(and { ownerOf(1) == Some("A"), not(invP10_SeaUnownedAndRoutes) })
}
