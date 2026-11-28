// M3 F3 の到達可能性（Witness）6本。
//
// どれも「その事象は起きない」という否定の不変条件で、TLC が違反（=事象が起きるトレース）を見つけることが期待結果
// （ADR-M3-01: Apalache で TLA+ へ変換し、tlc2.TLC -dumpTrace json で最短反例を得る）。違反しなければ、対応する性質の検査が空虚だったことになる。
//
// Quint 側の判定は、直前の手番終了の精算記録（lastSettlement、TRACK_HISTORY = true）と現在の状態を使う。
// 生成した反例 ITF は scripts/f3-economy-witness.mjs が、補助変数を使わずに連続する状態の差から独立に確かめる。
module f3_witness_defs {
  import f1_turn_types.* from "../f1_turn_types"
  import f3_economy_rules.* from "../f3_economy_turn"

  type SettlementView = {
    player: PlayerId,
    captured: Set[TileId],
    priorFirst: TileId -> int,
    first: TileId -> int,
    stable: TileId -> int,
    heal: UnitId -> int,
    treasuryBefore: int,
  }

  type Scene = {
    board: EcoBoard,
    ids: Set[UnitId],
    maxTurns: int,
    turn: int,
    status: GameStatus,
    winner: Winner,
    victoryReason: VictoryReason,
    units: UnitId -> EcoUnit,
    tiles: TileId -> EcoTile,
    treasury: PlayerId -> int,
    connected: PlayerId -> Set[TileId],
    // 直前のステップが手番終了なら、その精算。ended はそれが手番終了だったか（空の記録と区別する）。
    ended: bool,
    st: SettlementView,
  }

  // W3-01: 同じターンに A が先着収穫した（初期に中立の）マスを、B が手番終了で奪い返しても、B の先着も安定生産も 0。
  pure def w01(s: Scene): bool = and {
    s.ended, s.st.player == "B",
    s.st.captured.exists(t => and {
      s.board.territory.get(t) == None,
      s.tiles.get(t).owner == Some("B"),
      s.st.priorFirst.get(t) == FIRST_ARRIVAL_INCOME,
      s.st.first.get(t) == 0,
      s.st.stable.get(t) == 0,
    }),
  }

  // W3-02: 同じ手番末に、新規領有（先着 +1・安定 0）・既存の接続領土（安定 +2）・既存の飛び地（安定 +1）を精算し、資金の増分が合計と一致する。
  pure def w02(s: Scene): bool = {
    val tiles = s.board.graph.tiles
    and {
      s.ended,
      tiles.exists(t => s.st.first.get(t) == FIRST_ARRIVAL_INCOME and s.st.stable.get(t) == 0),
      tiles.exists(t => s.st.stable.get(t) == CONNECTED_INCOME and s.st.first.get(t) == 0),
      tiles.exists(t => s.st.stable.get(t) == ENCLAVE_INCOME and s.st.first.get(t) == 0),
      s.treasury.get(s.st.player) - s.st.treasuryBefore == sumOver(tiles, t => s.st.first.get(t) + s.st.stable.get(t)),
    }
  }

  // W3-03: 同じ手番末に、接続自国領の負傷部隊が +1 回復し、飛び地の自国陸マスにいる負傷部隊は回復しない。
  pure def w03(s: Scene): bool = {
    val p = s.st.player
    and {
      s.ended,
      s.ids.exists(u => and {
        s.units.get(u).owner == p, s.st.heal.get(u) == HEAL_AMOUNT, s.connected.get(p).contains(s.units.get(u).pos),
      }),
      s.ids.exists(v => and {
        s.units.get(v).owner == p, alive(s.units.get(v)), s.units.get(v).hp < INITIAL_HP, s.st.heal.get(v) == 0,
        isLandTile(s.board, s.units.get(v).pos), s.tiles.get(s.units.get(v).pos).owner == Some(p),
        not(s.connected.get(p).contains(s.units.get(v).pos)),
      }),
    }
  }

  // W3-04: 片方だけが経済勝利。
  pure def w04(s: Scene): bool =
    s.status == Finished and s.victoryReason == EconomicVictory and (s.winner == WinnerA or s.winner == WinnerB)

  // W3-05: 両者が同時に経済勝利条件を満たして Draw（D-06）。
  pure def w05(s: Scene): bool = s.status == Finished and s.victoryReason == EconomicVictory and s.winner == Draw

  // W3-06: 首都陥落も経済勝利もなく、MAX_TURNS の正式 VP 決着で終わる。
  pure def w06(s: Scene): bool = s.status == Finished and s.victoryReason == VpVictory and s.turn == s.maxTurns
}

module f3_witnesses_main {
  import f1_turn_types.* from "../f1_turn_types"
  import f3_economy_rules.* from "../f3_economy_turn"
  import f3_witness_defs.*
  import f3_economy_machine(
    BOARD = ECO_TREE7, UNITS = Set("A0", "A1", "B0", "B1"), MAX_TURNS = 3,
    ECONOMIC_TILES = 3, ECONOMIC_TREASURY = 8, TRACK_HISTORY = true,
  ).* from "../f3_economy_turn"

  val scene: Scene = {
    board: BOARD, ids: UNITS, maxTurns: MAX_TURNS, turn: turn, status: status, winner: winner, victoryReason: victoryReason,
    units: units, tiles: tiles, treasury: treasury, connected: connected,
    ended: lastSettlement != emptySettlement, st: lastSettlement,
  }

  val not_W3_01_sameTurnRecaptureNoHarvest = not(w01(scene))
  val not_W3_02_mixedSettlement = not(w02(scene))
  val not_W3_03_healConnectedNotEnclave = not(w03(scene))
  val not_W3_04_economicVictory = not(w04(scene))
  val not_W3_05_simultaneousEconomicDraw = not(w05(scene))

  // ===== 述語の run テスト（正例と、よく似ているが事象の起きない負例） =====

  run w01Test =
    init.then(stepMoveWith("A1", 2)).then(meleeAttackWith("A1", 3)).then(EndPlayerTurn)
      .then(meleeAttackWith("B1", 2)).then(stepMoveWith("B0", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 1)).then(EndPlayerTurn)
      .then(meleeAttackWith("B1", 1)).then(stepMoveWith("B0", 2)).then(meleeAttackWith("B0", 1)).then(EndPlayerTurn)
      .expect(w01(scene))
  // 負例: 前のターンに A が取った 5（B の初期領、先着の対象ではあるが中立ではない）。
  run w01NotNeutralNegativeTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 5)).then(EndPlayerTurn)
      .expect(and { tiles.get(5).owner == Some("A"), lastSettlement.first.get(5) == 1, not(w01(scene)) })
  // 負例: A が先着収穫したターンの A 手番末そのもの（B による奪還がない）。
  run w01NoRecaptureNegativeTest =
    init.then(stepMoveWith("A0", 6)).then(EndPlayerTurn).expect(and { lastSettlement.first.get(6) == 1, not(w01(scene)) })

  run w02Test =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 5)).then(EndPlayerTurn)
      .then(EndPlayerTurn).then(stepMoveWith("A0", 6)).then(EndPlayerTurn)
      .expect(w02(scene))
  // 負例: 飛び地がない手番末（新規領有と接続だけ）。
  run w02NoEnclaveNegativeTest = init.then(stepMoveWith("A0", 6)).then(EndPlayerTurn).expect(not(w02(scene)))
  // 負例: 手番終了以外のステップ。
  run w02NotEndNegativeTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 5)).then(EndPlayerTurn)
      .then(EndPlayerTurn).then(stepMoveWith("A0", 6)).expect(not(w02(scene)))

  run w03Test =
    init.then(stepMoveWith("A1", 2)).then(meleeAttackWith("A1", 3)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 1)).then(stepMoveWith("A1", 5)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).then(meleeAttackWith("B1", 1)).then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(w03(scene))
  // 負例: 接続領での回復だけ（飛び地の負傷部隊がいない）。
  run w03OnlyHealNegativeTest =
    init.then(stepMoveWith("A1", 2)).then(meleeAttackWith("A1", 3)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 1)).then(stepMoveWith("A1", 5)).then(EndPlayerTurn)
      .expect(and { lastSettlement.heal.get("A1") == 1, not(w03(scene)) })

  run w04Test = init.then(stepMoveWith("A0", 6)).then(EndPlayerTurn).then(EndPlayerTurn).then(EndPlayerTurn).expect(w04(scene))
  run w05Test =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 2)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(EndPlayerTurn).then(EndPlayerTurn).then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .expect(and { w05(scene), not(w04(scene)) })
  // 負例: A1 が航路に留まったまま → A だけの経済勝利（W3-05 ではない）。
  run w05OnlyANegativeTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 2)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(EndPlayerTurn).then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and { not(w05(scene)), status == Playing })
}

module f3_witnesses_ten {
  import f1_turn_types.* from "../f1_turn_types"
  import f3_economy_rules.* from "../f3_economy_turn"
  import f3_witness_defs.*
  import f3_economy_machine(
    BOARD = ECO_LINE4, UNITS = Set("A0", "B0"), MAX_TURNS = 10,
    ECONOMIC_TILES = 3, ECONOMIC_TREASURY = 30, TRACK_HISTORY = true,
  ).* from "../f3_economy_turn"

  val scene: Scene = {
    board: BOARD, ids: UNITS, maxTurns: MAX_TURNS, turn: turn, status: status, winner: winner, victoryReason: victoryReason,
    units: units, tiles: tiles, treasury: treasury, connected: connected,
    ended: lastSettlement != emptySettlement, st: lastSettlement,
  }

  val not_W3_06_turnLimitVpDecision = not(w06(scene))

  run w06Test = init.then(20.reps(_ => EndPlayerTurn)).expect(and { w06(scene), winner == Draw })
  run w06WinTest = init.then(stepMoveWith("A0", 1)).then(20.reps(_ => EndPlayerTurn)).expect(and { w06(scene), winner == WinnerA })
  // 負例: 10T 未満の経済勝利（A0 が 1・2 を取り、資金30に届く）。
  run w06EconomicNegativeTest =
    init.then(stepMoveWith("A0", 1)).then(EndPlayerTurn).then(EndPlayerTurn).then(stepMoveWith("A0", 2)).then(9.reps(_ => EndPlayerTurn))
      .expect(and { status == Finished, victoryReason == EconomicVictory, not(w06(scene)) })
}
