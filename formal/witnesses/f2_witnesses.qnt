// M3 F2 の到達可能性（Witness）4本。
//
// どれも「その事象は起きない」という否定の不変条件で、TLC が違反（=事象が起きるトレース）を見つけることが期待結果（ADR-M3-01: Apalache で TLA+ へ変換し、tlc2.TLC -dumpTrace json で最短反例を得る）。
// 違反しなければ、対応する性質の検査が空虚だったことになる。
//
// Quint 側の判定は、直前の状態の写し（prevTiles・prevConnected）・飛び地化の履歴（cutTiles）と現在の状態を使う。
// 生成した反例 ITF は scripts/f2-supply-witness.mjs が、補助変数を使わずに連続する状態の差から独立に確かめる。
module f2_witness_defs {
  import f1_turn_types.* from "../f1_turn_types"
  import f2_supply_rules.* from "../f2_road_supply"

  type Scene = {
    board: HexBoard,
    status: GameStatus,
    units: UnitId -> SupplyUnit,
    tiles: TileId -> TileState,
    connected: PlayerId -> Set[TileId],
    prevTiles: TileId -> TileState,
    prevConnected: PlayerId -> Set[TileId],
    cutTiles: PlayerId -> Set[TileId],
  }

  // 中立の道路・航路 t を通れないとすると補給が切れる自領がある（t が接続に不可欠）。
  pure def essentialNeutralRoad(s: Scene, t: TileId): bool = and {
    s.tiles.get(t).owner == None,
    s.tiles.get(t).hasRoad,
    PLAYERS.exists(p => {
      val without = supplyReachWithout(s.board.graph, s.tiles, s.units, p, s.board.capitals.get(p), t)
      s.connected.get(p).exists(x => not(without.contains(x)))
    }),
  }

  pure def terrainIs(s: Scene, t: TileId, k: Terrain): bool = s.board.graph.terrain.get(t) == k

  // W2-01（陸）: 中立の陸マスが2回の進入で中立のまま道路化し、そこを通らないと切れる自領が接続している（進行中）。
  // 中立の陸に手番終了で滞在した部隊はそのマスを領有するので、中立のまま通行2なら少なくとも1回は通過である。
  pure def w01(s: Scene): bool = s.status == Playing and s.tiles.keys().exists(t => terrainIs(s, t, Land) and essentialNeutralRoad(s, t))

  // W2-02: 直前に接続していた自領（首都以外）が、自領のまま非接続（飛び地）になった（進行中）。
  pure def w02(s: Scene): bool = s.status == Playing and PLAYERS.exists(p => s.tiles.keys().exists(x => and {
    x != s.board.capitals.get(p),
    s.prevConnected.get(p).contains(x),
    s.tiles.get(x).owner == Some(p),
    not(s.connected.get(p).contains(x)),
  }))

  // W2-03: 一度飛び地になり自領のままだったマス（首都以外）が、領有の獲得（奪還・接続マスの再獲得）と同時に再接続した。
  pure def w03(s: Scene): bool = PLAYERS.exists(p => and {
    s.tiles.keys().exists(t => s.prevTiles.get(t).owner != Some(p) and s.tiles.get(t).owner == Some(p)),
    s.tiles.keys().exists(x => and {
      x != s.board.capitals.get(p),
      s.cutTiles.get(p).contains(x),
      s.prevTiles.get(x).owner == Some(p),
      not(s.prevConnected.get(p).contains(x)),
      s.connected.get(p).contains(x),
    }),
  })

  // W2-04（海解禁）: 海マスが2回の進入で航路化し、中立のまま、そこを通らないと切れる自領が航路経由で接続している（進行中）。
  pure def w04(s: Scene): bool = s.status == Playing and s.tiles.keys().exists(t => terrainIs(s, t, Sea) and essentialNeutralRoad(s, t))
}

module f2_witnesses_land {
  import f1_turn_types.* from "../f1_turn_types"
  import f2_supply_rules.* from "../f2_road_supply"
  import f2_witness_defs.*
  import f2_supply_machine(BOARD = BOARD_2X4_HEX, SEA_PASSABLE = false, MAX_TURNS = 3, TRACK_HISTORY = true).* from "../f2_road_supply"

  val scene: Scene = {
    board: BOARD, status: status, units: units, tiles: tiles, connected: connected,
    prevTiles: prevTiles, prevConnected: prevConnected, cutTiles: cutTiles,
  }

  val not_W2_01_neutralRoadConnects = not(w01(scene))
  val not_W2_02_cutToEnclave = not(w02(scene))
  val not_W2_03_enclaveReconnected = not(w03(scene))

  // ===== 述語の run テスト（正例と、よく似ているが事象の起きない負例） =====

  // A1 が 1 を領有、B1 が 6 を通過して 2 を奪い、A0 が 6 を通過して 5 を奪う。6 は中立のまま道路で、A の 1・5 は 6 経由だけで届く。
  run w01Test =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6)).then(stepMoveWith("A0", 5)).then(EndPlayerTurn)
      .expect(w01(scene))
  // 負例: 道路だが中立でない（6 を A が領有した）。
  run w01OwnedRoadNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6)).then(EndPlayerTurn)
      .expect(and { tiles.get(6).hasRoad, tiles.get(6).owner == Some("A"), not(w01(scene)) })
  // 負例: 中立の道路だが、なくても接続は変わらない（不可欠でない）。
  run w01NotEssentialNegativeTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(stepMoveWith("A0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).expect(and { tiles.get(6).hasRoad, tiles.get(6).owner == None, not(w01(scene)) })
  // 負例: 決着した状態（首都陥落）では数えない。
  run w01FinishedNegativeTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(stepMoveWith("A0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .expect(and { status == Finished, not(w01(scene)) })

  run w02Test = init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(stepMoveWith("B1", 2)).expect(w02(scene))
  // 負例: 敵部隊が中立マス 6 に入っても、A の接続は変わらない。
  run w02StillConnectedNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(stepMoveWith("B1", 6)).expect(not(w02(scene)))
  // 負例: 直前に接続していた 2 は、手番終了で B 領になった（自領のままの飛び地ではない）。
  run w02LostTileNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .expect(and { tiles.get(2).owner == Some("B"), not(w02(scene)) })

  run w03Test =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 5)).then(EndPlayerTurn)
      .expect(w03(scene))
  // 元の遮断マス自体の奪還による再接続（M3-A01-S06）: T1 B の B1 がマス2へ入って A 領1を切り、手番終了で2を B 領にする。
  // T2 B に B1 が5へ退いても2は B 領のままで1は飛び地。T3 A に A1 が1から2へ戻って手番終了で2を奪還すると、1が2経由で再接続する。
  // （w03Test は別ルートのマス5の新規領有による再接続。W2-03 は両方を合法な再接続として含む。）
  run w03ReclaimBlockerTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .expect(and { tiles.get(2).owner == Some("B"), cutTiles.get("A").contains(1), not(connected.get("A").contains(1)) })
      .then(EndPlayerTurn)
      .then(stepMoveWith("B1", 5)).then(EndPlayerTurn)
      .expect(and { tiles.get(2).owner == Some("B"), not(connected.get("A").contains(1)), not(w03(scene)) })
      .then(stepMoveWith("A1", 2)).then(EndPlayerTurn)
      .expect(and {
        prevTiles.get(2).owner == Some("B"), tiles.get(2).owner == Some("A"),
        tiles.get(5).owner == Some("B"), tiles.get(1).owner == Some("A"),
        not(prevConnected.get("A").contains(1)), connected.get("A").contains(1),
        w03(scene),
      })
  // 負例: 敵部隊の退去だけで再接続した（領有の獲得がない）。B1 が A 領 2 に入って切り、1 へ抜けると 2 は再接続する。
  run w03RetreatOnlyNegativeTest =
    init.then(stepMoveWith("A1", 6)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).expect(and { cutTiles.get("A") == Set(2), not(connected.get("A").contains(2)) })
      .then(stepMoveWith("B1", 1))
      .expect(and { connected.get("A").contains(2), cutTiles.get("A") == Set(2), not(w03(scene)) })
  // 負例: 飛び地のままの手番終了。
  run w03StillCutNegativeTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 3)).then(EndPlayerTurn)
      .expect(and { not(connected.get("A").contains(1)), not(w03(scene)) })
}

module f2_witnesses_sea {
  import f1_turn_types.* from "../f1_turn_types"
  import f2_supply_rules.* from "../f2_road_supply"
  import f2_witness_defs.*
  import f2_supply_machine(BOARD = BOARD_3X3_HEX, SEA_PASSABLE = true, MAX_TURNS = 3, TRACK_HISTORY = true).* from "../f2_road_supply"

  val scene: Scene = {
    board: BOARD, status: status, units: units, tiles: tiles, connected: connected,
    prevTiles: prevTiles, prevConnected: prevConnected, cutTiles: cutTiles,
  }

  val not_W2_04_seaRouteConnects = not(w04(scene))

  // B0 が 7 を通過して 4 を取り、B1 が 7 に入って航路化。A0 が 3 に入ると B の 4 は航路 7 経由だけで届く。
  run w04Test =
    init.then(stepMoveWith("A0", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B0", 7)).then(stepMoveWith("B0", 4)).then(stepMoveWith("B1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 3))
      .expect(and { tiles.get(7).owner == None, w04(scene) })
  // 負例: 航路化前（通行1）。
  run w04NoRouteNegativeTest =
    init.then(stepMoveWith("A0", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B0", 7)).then(stepMoveWith("B0", 4)).then(stepMoveWith("B1", 6)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 3))
      .expect(and { not(tiles.get(7).hasRoad), connected.get("B") == Set(6), not(w04(scene)) })
  // 負例: 航路はあるが、3 が B の自領のままなので航路がなくても 4 は届く。
  run w04NotEssentialNegativeTest =
    init.then(stepMoveWith("A0", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B0", 7)).then(stepMoveWith("B0", 4)).then(stepMoveWith("B1", 7)).then(EndPlayerTurn)
      .expect(and { tiles.get(7).hasRoad, not(w04(scene)) })
}
