// core_types の純粋関数のテスト。
module core_types_tests {
  import core_types.* from "./core_types"

  // 0(海) - 1 - 2 - 3 - 4(山) の一列と、2 につながる 5。
  pure val G: Graph = {
    tiles: 0.to(5),
    edges: Set((0, 1), (1, 2), (2, 3), (3, 4), (2, 5)),
    terrain: Map(0 -> Sea, 1 -> Land, 2 -> Land, 3 -> Land, 4 -> Mountain, 5 -> Land),
  }

  run adjacencyIsUndirectedTest = all {
    assert(isAdjacent(G, 1, 2)),
    assert(isAdjacent(G, 2, 1)),
    assert(not(isAdjacent(G, 1, 3))),
    assert(not(isAdjacent(G, 1, 1))),
  }

  run neighborsTest = all {
    assert(neighbors(G, 2) == Set(1, 3, 5)),
    assert(neighbors(G, 0) == Set(1)),
  }

  run seaAndMountainAreImpassableTest = all {
    assert(isPassable(G, 1)),
    assert(not(isPassable(G, 0))),
    assert(not(isPassable(G, 4))),
    assert(not(isPassable(G, 99))),
  }

  run pathAcceptsOneOrTwoStepsTest = all {
    assert(isValidPath(G, 1, [2])),
    assert(isValidPath(G, 1, [2, 3])),
    assert(isValidPath(G, 5, [2, 1])),
  }

  run pathRejectsWrongLengthTest = all {
    assert(not(isValidPath(G, 1, []))),
    assert(not(isValidPath(G, 5, [2, 3, 2]))),
  }

  run pathRejectsNonAdjacentStepTest = all {
    assert(not(isValidPath(G, 1, [3]))),
    assert(not(isValidPath(G, 1, [2, 4]))),
    assert(not(isValidPath(G, 1, [1]))),
  }

  // #6: 出発元へ戻る経路は不可。
  run pathRejectsRoundTripTest = all {
    assert(not(isValidPath(G, 1, [2, 1]))),
    assert(not(isValidPath(G, 2, [5, 2]))),
  }

  // P-10: 到着マスだけでなく途中マスの海・山も不可。
  run pathRejectsSeaAndMountainTest = all {
    assert(not(isValidPath(G, 1, [0]))),
    assert(not(isValidPath(G, 2, [1, 0]))),
    assert(not(isValidPath(G, 3, [4]))),
  }

  run validPathsEnumerationTest = all {
    assert(validPaths(G, 1) == Set([2], [2, 3], [2, 5])),
    assert(validPaths(G, 2) == Set([1], [3], [5])),
    assert(validPaths(G, 5) == Set([2], [2, 1], [2, 3])),
  }
}
