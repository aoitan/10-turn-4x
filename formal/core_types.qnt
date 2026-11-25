// 共通型と、座標に依存しない隣接グラフの純粋関数。状態変数・定数は持たない。
//
// ITFでは variant と「tag と value だけの record」を区別できないため、
// この2フィールドだけの record は定義しない（T00の申し送り）。
module core_types {
  type PlayerId = str
  type UnitId = str
  type TileId = int

  // P0で扱う地形だけ。森・丘・資源・遺跡はP1。
  type Terrain = Land | Sea | Mountain
  type Owner = None | Some(PlayerId)

  type Unit = { owner: PlayerId, pos: TileId, hp: int }
  type TileState = { owner: Owner, traffic: int, hasRoad: bool }

  // 1行動枠・1勢力あたりの予約。path は出発元を含まない経路（1〜2マス）。
  type SlotCommand = NoCommand | Move({ unit: UnitId, path: List[TileId] })

  type Phase = Plotting | ResolvingSlot | EndingTurn | GameOver
  type GameStatus = Playing | Finished
  type Winner = NoWinner | WinnerA | WinnerB | Draw | TimeUp

  // 予約が実行時に失効した理由（D-02）。
  type SkipReason =
    | NotOwnUnit
    | UnitDead
    | AlreadyActed
    | InvalidPath
    | FriendAtDestination
    | EnemyOnWaypoint
  type SkippedCommand = { unit: UnitId, reason: SkipReason }

  // 有効な移動意図。進入が確定した移動の記録にも使う。
  type Intent = {
    unit: UnitId,
    owner: PlayerId,
    start: TileId,
    path: List[TileId],
    dst: TileId,
  }

  // 進入が確定した移動の、枠つきの記録（検査用）。
  type SettledEntry = { slot: int, unit: UnitId, start: TileId, dst: TileId }

  // 直近の1ステップで起きたことの要約。slot が 0 のときは枠の解決ではない。
  // lastPreSlot* と lastCommands は解決前の値の写しで、解決結果から計算しない。
  type SlotOutcomeSummary = {
    slot: int,
    lastCommands: PlayerId -> SlotCommand,
    lastPreSlotUnits: UnitId -> Unit,
    lastPreSlotOwners: TileId -> Owner,
    lastPreSlotTraffic: TileId -> int,
    lastPreSlotActed: Set[UnitId],
    skippedCommands: Set[SkippedCommand],
    sameDestConflicts: Set[UnitId],
    headOnConflicts: Set[UnitId],
    mutualKills: Set[UnitId],
    meleeCount: int,
    dependentMovesSucceeded: Set[UnitId],
    dependentMovesFailedToMelee: Set[UnitId],
    d11BlockedCount: int,
    d13SecondCombatOccurred: bool,
    settledMoves: Set[Intent],
  }

  // edges は無向辺を1方向だけ書く。
  type Graph = {
    tiles: Set[TileId],
    edges: Set[(TileId, TileId)],
    terrain: TileId -> Terrain,
  }

  pure def isAdjacent(g: Graph, a: TileId, b: TileId): bool =
    g.edges.contains((a, b)) or g.edges.contains((b, a))

  pure def neighbors(g: Graph, t: TileId): Set[TileId] =
    g.tiles.filter(other => isAdjacent(g, t, other))

  // P0では海・山に進入できない（#12、P-10）。
  pure def isPassable(g: Graph, t: TileId): bool =
    g.tiles.exists(tile => tile == t and g.terrain.get(tile) == Land)

  // 長さ1〜2の隣接列で、海・山を含まず、出発元へ戻らない（D-01、#6）。
  // 部隊の位置は見ない（枠開始時の判定は collectSlotIntents）。
  pure def isValidPath(g: Graph, start: TileId, path: List[TileId]): bool = or {
    and {
      path.length() == 1,
      isAdjacent(g, start, path[0]),
      isPassable(g, path[0]),
    },
    and {
      path.length() == 2,
      isAdjacent(g, start, path[0]),
      isPassable(g, path[0]),
      isAdjacent(g, path[0], path[1]),
      isPassable(g, path[1]),
      path[1] != start,
    },
  }

  pure def validPaths(g: Graph, start: TileId): Set[List[TileId]] = {
    val one = g.tiles.map(a => [a])
    val two = tuples(g.tiles, g.tiles).map(((a, b)) => [a, b])
    one.union(two).filter(path => isValidPath(g, start, path))
  }
}
