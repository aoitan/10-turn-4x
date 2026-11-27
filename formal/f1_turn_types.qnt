// v0.3（逐次ターン・ヘクス）の型・定数・盤面・隣接グラフ・1歩ずつの経路判定。状態変数は持たない。
//
// v0.2 の core_types / f1_slot_movement とは独立させる（V3-T03 で v0.2 を退役させても壊れないように）。
// ITFでは variant と「tag と value だけの record」を区別できないため、この2フィールドだけの record は定義しない。
module f1_turn_types {
  type PlayerId = str
  type UnitId = str
  type TileId = int

  // P0で扱う地形だけ（V3-01: 海は通行不可）。
  type Terrain = Land | Sea | Mountain
  type Owner = None | Some(PlayerId)

  type Phase = PlayerTurn | GameOver
  type GameStatus = Playing | Finished
  type Winner = NoWinner | WinnerA | WinnerB | Draw | TimeUp

  // 部隊の状態。mp・actedThisTurn・hasMovedThisTurn・visitedThisTurn は手番中だけ意味を持ち、
  // 手番外と消滅後は最小値（0・false・空集合）にそろえる。stationedAtTurnStart は自手番の開始時の位置（V3-08）。
  type TurnUnit = {
    owner: PlayerId,
    pos: TileId,
    hp: int,
    mp: int,
    actedThisTurn: bool,
    hasMovedThisTurn: bool,
    visitedThisTurn: Set[TileId],
    stationedAtTurnStart: TileId,
  }

  type TileState = { owner: Owner, traffic: int, hasRoad: bool }

  // edges は無向辺を1方向だけ書く。
  type HexGraph = {
    tiles: Set[TileId],
    edges: Set[(TileId, TileId)],
    terrain: TileId -> Terrain,
  }

  type HexBoard = {
    rows: int,
    cols: int,
    graph: HexGraph,
    capitals: PlayerId -> TileId,
    territory: TileId -> Owner,
    placement: UnitId -> TileId,
  }

  // 決定 #8・#10・#11・V3-04・V3-05 と道路の閾値。P0の試作パラメータ。
  pure val INITIAL_HP = 4
  pure val ATK = 2
  pure val SLOTS_PER_TURN = 2
  pure val MOVE_LIMIT = 2
  pure val ROAD_THRESHOLD = 2
  pure val PLAYERS: Set[PlayerId] = Set("A", "B")
  pure val UNIT_IDS: Set[UnitId] = Set("A0", "A1", "B0", "B1")
  // 消滅した部隊の位置。同じ盤面を1つの状態にそろえるために使う。
  pure val OFF_BOARD: TileId = -1

  pure def playerOf(id: UnitId): PlayerId = if (Set("A0", "A1").contains(id)) "A" else "B"
  pure def opponent(p: PlayerId): PlayerId = if (p == "A") "B" else "A"

  pure def tileOf(b: HexBoard, r: int, c: int): TileId = r * b.cols + c

  // odd-r（奇数行が右へ半マスずれる）の6近傍を、行・列から計算する。辺の一覧の検算用。
  pure def oddRNeighbors(b: HexBoard, t: TileId): Set[TileId] = {
    val r = t / b.cols
    val c = t % b.cols
    val offsets =
      if (r % 2 == 0) Set((-1, -1), (-1, 0), (0, -1), (0, 1), (1, -1), (1, 0))
      else Set((-1, 0), (-1, 1), (0, -1), (0, 1), (1, 0), (1, 1))
    offsets
      .filter(((dr, dc)) => and { 0 <= r + dr, r + dr < b.rows, 0 <= c + dc, c + dc < b.cols })
      .map(((dr, dc)) => tileOf(b, r + dr, c + dc))
  }

  pure def isAdjacent(g: HexGraph, a: TileId, b: TileId): bool =
    g.edges.contains((a, b)) or g.edges.contains((b, a))

  pure def neighbors(g: HexGraph, t: TileId): Set[TileId] =
    g.tiles.filter(other => isAdjacent(g, t, other))

  // P0では海・山に進入できない（#12、P-10、V3-01）。
  pure def isPassable(g: HexGraph, t: TileId): bool =
    g.tiles.exists(tile => tile == t and g.terrain.get(tile) == Land)

  // 1歩の形の判定（部隊の位置・訪問済みは見ない）。
  pure def isValidStep(g: HexGraph, src: TileId, dst: TileId): bool =
    isAdjacent(g, src, dst) and isPassable(g, dst)

  // 1手番で1部隊が歩ける経路（出発元を含まない1〜MOVE_LIMIT歩）。訪問済みマスへ戻らない（V3-Q3）。
  pure def isValidTurnPath(g: HexGraph, start: TileId, path: List[TileId]): bool = and {
    1 <= path.length(),
    path.length() <= MOVE_LIMIT,
    path.indices().forall(i => isValidStep(g, if (i == 0) start else path[i - 1], path[i])),
    path.indices().forall(i => path[i] != start),
    path.indices().forall(i => path.indices().forall(j => i < j implies path[i] != path[j])),
  }

  // MOVE_LIMIT = 2 を前提とした経路の列挙（テスト・後続のTSエンジンとの照合用）。
  pure def turnPaths(g: HexGraph, start: TileId): Set[List[TileId]] = {
    val one = g.tiles.map(a => [a])
    val two = tuples(g.tiles, g.tiles).map(((a, b)) => [a, b])
    one.union(two).filter(path => isValidTurnPath(g, start, path))
  }

  // 2×4 の odd-r ヘクス盤面（V3-01）。
  //   行0:  0海  1陸  2A   3A首都
  //   行1:    4B首都 5B  6陸  7海
  pure val BOARD_2X4_HEX: HexBoard = {
    rows: 2,
    cols: 4,
    graph: {
      tiles: 0.to(7),
      edges: Set(
        (0, 1), (1, 2), (2, 3), (4, 5), (5, 6), (6, 7),
        (0, 4), (1, 4), (1, 5), (2, 5), (2, 6), (3, 6), (3, 7)
      ),
      terrain: Map(0 -> Sea, 1 -> Land, 2 -> Land, 3 -> Land, 4 -> Land, 5 -> Land, 6 -> Land, 7 -> Sea),
    },
    capitals: Map("A" -> 3, "B" -> 4),
    territory: Map(
      0 -> None, 1 -> None, 2 -> Some("A"), 3 -> Some("A"),
      4 -> Some("B"), 5 -> Some("B"), 6 -> None, 7 -> None
    ),
    placement: Map("A0" -> 3, "A1" -> 2, "B0" -> 4, "B1" -> 5),
  }
}
