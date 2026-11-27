// f1_turn_types（v0.3 の型・ヘクス隣接・1歩ずつの経路判定）の run テスト。
// 正例と負例を対にして、述語が常に真（空虚）にならないことも確かめる。
module f1_turn_types_tests {
  import f1_turn_types.* from "./f1_turn_types"

  pure val G: HexGraph = BOARD_2X4_HEX.graph

  // ===== 盤面の形 =====

  run boardShapeTest = all {
    assert(BOARD_2X4_HEX.rows == 2),
    assert(BOARD_2X4_HEX.cols == 4),
    assert(G.tiles == 0.to(7)),
    assert(tileOf(BOARD_2X4_HEX, 0, 0) == 0),
    assert(tileOf(BOARD_2X4_HEX, 1, 3) == 7),
    assert(G.terrain.get(0) == Sea),
    assert(G.terrain.get(7) == Sea),
    assert(1.to(6).forall(t => G.terrain.get(t) == Land)),
  }

  // 指示書の odd-r 無向辺がそのまま入っている。
  run hexEdgesMatchSpecTest = all {
    assert(G.edges == Set(
      (0, 1), (1, 2), (2, 3), (4, 5), (5, 6), (6, 7),
      (0, 4), (1, 4), (1, 5), (2, 5), (2, 6), (3, 6), (3, 7)
    )),
  }

  // 辺の一覧は、行・列から odd-r の近傍を計算した結果と一致する（手書きの辺の取り違えを防ぐ）。
  run hexEdgesMatchOddRFormulaTest = all {
    assert(G.tiles.forall(t => neighbors(G, t) == oddRNeighbors(BOARD_2X4_HEX, t))),
  }

  run neighborsTest = all {
    assert(neighbors(G, 1) == Set(0, 2, 4, 5)),
    assert(neighbors(G, 4) == Set(0, 1, 5)),
    assert(neighbors(G, 3) == Set(2, 6, 7)),
    assert(neighbors(G, 6) == Set(2, 3, 5, 7)),
  }

  // 負例: 斜めの逆向き（偶数行の右下）や、2つ離れたマスは隣接しない。
  run nonNeighborsTest = all {
    assert(not(isAdjacent(G, 0, 5))),
    assert(not(isAdjacent(G, 2, 4))),
    assert(not(isAdjacent(G, 3, 5))),
    assert(not(isAdjacent(G, 1, 3))),
    assert(not(isAdjacent(G, 1, 1))),
    assert(not(oddRNeighbors(BOARD_2X4_HEX, 1).contains(6))),
  }

  run adjacencyIsUndirectedTest = all {
    assert(isAdjacent(G, 1, 4)),
    assert(isAdjacent(G, 4, 1)),
  }

  // 陸の通行可能辺（指示書の9本）。
  run landEdgesTest = all {
    assert(G.edges.filter(((a, b)) => isPassable(G, a) and isPassable(G, b)) == Set(
      (1, 2), (2, 3), (1, 4), (1, 5), (2, 5), (2, 6), (3, 6), (4, 5), (5, 6)
    )),
  }

  run seaIsImpassableTest = all {
    assert(not(isPassable(G, 0))),
    assert(not(isPassable(G, 7))),
    assert(not(isPassable(G, OFF_BOARD))),
    assert(not(isPassable(G, 99))),
    assert(isPassable(G, 4)),
  }

  // ===== 初期配置 =====

  run initialPlacementTest = all {
    assert(BOARD_2X4_HEX.capitals == Map("A" -> 3, "B" -> 4)),
    assert(BOARD_2X4_HEX.placement == Map("A0" -> 3, "A1" -> 2, "B0" -> 4, "B1" -> 5)),
    assert(G.tiles.filter(t => BOARD_2X4_HEX.territory.get(t) == Some("A")) == Set(2, 3)),
    assert(G.tiles.filter(t => BOARD_2X4_HEX.territory.get(t) == Some("B")) == Set(4, 5)),
    assert(G.tiles.filter(t => BOARD_2X4_HEX.territory.get(t) == None) == Set(0, 1, 6, 7)),
  }

  run parametersTest = all {
    assert(INITIAL_HP == 4),
    assert(ATK == 2),
    assert(SLOTS_PER_TURN == 2),
    assert(MOVE_LIMIT == 2),
    assert(ROAD_THRESHOLD == 2),
    assert(UNIT_IDS == Set("A0", "A1", "B0", "B1")),
    assert(playerOf("A1") == "A"),
    assert(playerOf("B0") == "B"),
    assert(opponent("A") == "B"),
    assert(opponent("B") == "A"),
  }

  // ===== 1歩の判定と、1手番内の経路（往復禁止） =====

  run validStepTest = all {
    assert(isValidStep(G, 2, 1)),
    assert(isValidStep(G, 1, 4)),
    assert(isValidStep(G, 3, 6)),
  }

  run invalidStepTest = all {
    // 海・非隣接・同じマス・盤外。
    assert(not(isValidStep(G, 1, 0))),
    assert(not(isValidStep(G, 3, 7))),
    assert(not(isValidStep(G, 2, 4))),
    assert(not(isValidStep(G, 2, 2))),
    assert(not(isValidStep(G, OFF_BOARD, 1))),
  }

  run validTurnPathTest = all {
    assert(isValidTurnPath(G, 2, [1])),
    assert(isValidTurnPath(G, 2, [1, 4])),
    assert(isValidTurnPath(G, 5, [4, 1])),
    assert(isValidTurnPath(G, 3, [6, 5])),
  }

  run invalidTurnPathTest = all {
    // 空・3歩・往復（V3-Q3）・途中の海・非隣接の2歩目。
    assert(not(isValidTurnPath(G, 2, []))),
    assert(not(isValidTurnPath(G, 2, [1, 5, 6]))),
    assert(not(isValidTurnPath(G, 2, [1, 2]))),
    assert(not(isValidTurnPath(G, 1, [0, 4]))),
    assert(not(isValidTurnPath(G, 2, [1, 6]))),
  }

  // 各陸マスから、1手番で取り得る経路の数は辺の数から決まる（列挙が空虚でない）。
  run turnPathsTest = all {
    assert(turnPaths(G, 4).contains([1, 2])),
    assert(turnPaths(G, 4).contains([5, 6])),
    assert(not(turnPaths(G, 4).contains([1, 4]))),
    assert(turnPaths(G, 4).forall(p => isValidTurnPath(G, 4, p))),
    assert(turnPaths(G, 4).size() == 2 + 2 + 3),
  }
}
