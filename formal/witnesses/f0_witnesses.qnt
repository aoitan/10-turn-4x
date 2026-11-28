// M3 F0（F1+F2+F3 統合、BOARD_2X4_HEX）の到達可能性（Witness）8本。
//
// どれも「その事象は起きない」という否定の不変条件で、TLC が違反（=事象が起きるトレース）を見つけることが期待結果
// （ADR-M3-01: Apalache で TLA+ へ変換し、tlc2.TLC -dumpTrace json で最短反例を得る。F0 は BFS を含むので Apalache の
// 有界 SMT 検査は使わない）。違反しなければ、対応する性質の検査が空虚だったことになる。
//
// Quint 側の判定は、遷移前の写し・精算の要約（lastAction、TRACK_SNAPSHOT = true）と Witness 用の履歴（history、
// TRACK_HISTORY = true）を使う。生成した反例 ITF は scripts/f0-mvp-witness.mjs が、補助変数（lastAction・frozen・history）を
// 使わずに、連続する状態の観測13項目の差から独立に確かめる。TS コアとの全ステップ照合は tests/mbt/f0-conformance.test.ts が行う。
//
// どちらのインスタンスも TS コアと比べるので、通行回数は頭打ちしない（TRAFFIC_CAP = NO_TRAFFIC_CAP）。

// W0-01〜W0-07: 2×4・3ターン・4部隊（経済勝利は f0_mvp_main と同じ 接続4マス・資金6）。
// W0-03（遮断→飛び地の安定 +1→奪還→接続の安定 +2）は最短でも3ターン目の A 手番末に届くので、MAX_TURNS = 3 にする。
module f0_witnesses_main {
  import f1_turn_types.* from "../f1_turn_types"
  import f1_turn_rules.* from "../f1_turn_movement"
  import f0_mvp_rules.* from "../f0_mvp_integrated"
  import f0_mvp_machine(
    BOARD = BOARD_2X4_HEX, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, TRACK_SNAPSHOT = true, TRACK_HISTORY = true,
    TRAFFIC_CAP = NO_TRAFFIC_CAP, ECONOMIC_TILES = 4, ECONOMIC_TREASURY = 6,
  ).* from "../f0_mvp_integrated"

  // W0-01: 手番終了で、1歩だけ移動して止まった部隊のマスを新規領有して先着 +1 を得て、そのマスが補給接続している。
  val w01 = and {
    afterEnd,
    UNIT_IDS.exists(id => {
      val u = preUnit(id)
      and {
        u.owner == la.preActivePlayer, isAlive(u), u.hasMovedThisTurn, u.mp == MOVE_LIMIT - 1, u.visitedThisTurn.size() == 2,
        la.firstArrival.contains(u.pos), connectedTiles.get(la.preActivePlayer).contains(u.pos),
      }
    }),
  }

  // W0-02: 進行中に、通過だけで道路化した中立マスが、ある勢力の補給接続に欠かせない（そのマスの道路を外すと接続から外れる自領がある）。
  val w02 = status == Playing and PLAYERS.exists(p => BOARD.graph.tiles.exists(t => and {
    tiles.get(t).owner == None,
    tiles.get(t).hasRoad,
    connectedTiles.get(p) != connOf(tiles.set(t, { ...tiles.get(t), hasRoad: false }), units).get(p),
  }))

  // W0-03: 敵部隊の進入で接続から外れ、飛び地の安定生産（+1）を得た自領が、のちの手番終了で接続の安定生産（+2）を得る。
  val w03 = and {
    afterEnd,
    la.stableConnected.intersect(history.cutIncome.get(la.preActivePlayer)) != Set(),
  }

  // W0-04: 手番終了で新規領有したマスが、同じターンにすでに収穫済み（先着も安定生産も 0）。
  val w04 = and { afterEnd, la.captured.exclude(la.firstArrival) != Set() }

  // W0-05: 撃破進入（撃破数 +1）のあった手番の手番終了で、接続自国領の負傷部隊が自動回復する。
  val w05 = and { afterEnd, history.endedAfterKill, la.healed != Set() }

  // W0-06: 片方だけの領土・経済の即時勝利。
  val w06 = and { status == Finished, victoryReason == EconomicVictory, or { winner == WinnerA, winner == WinnerB } }

  // W0-07: 首都陥落で決着し、その後の決着後ステップでも何も変わらない（凍結）。
  val w07 = and { la.kind == StayFinishedAction, status == Finished, victoryReason == CapitalFall }

  val not_W0_01_oneStepCaptureFirstArrivalConnected = not(w01)
  val not_W0_02_neutralRoadConnects = not(w02)
  val not_W0_03_cutEnclaveThenReconnect = not(w03)
  val not_W0_04_sameTurnRecaptureNoHarvest = not(w04)
  val not_W0_05_killEnterThenHeal = not(w05)
  val not_W0_06_economicVictory = not(w06)
  val not_W0_07_capitalFallFrozen = not(w07)

  // ===== 述語の run テスト（正例と、よく似ているが事象の起きない負例） =====

  run w01Test = init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).expect(and { w01, allInvariants })
  // 負例: 2歩移動して止まったマスの先着（2ターン目に A1 が 1→2→6）。
  run w01TwoStepsNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 6)).then(EndPlayerTurn)
      .expect(and { lastAction.firstArrival == Set(6), not(w01) })
  run w01NoMoveNegativeTest = init.then(EndPlayerTurn).expect(and { not(w01), lastAction.firstArrival == Set() })

  run w02Test =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6)).then(stepMoveWith("A0", 5)).then(EndPlayerTurn)
      .expect(and { w02, allInvariants })
  // 負例: 道路経由の接続が、首都陥落で決着した状態でしか起きない（B1 が道路 6 を通って A の首都 3 を取る）。
  run w02FinishedNegativeTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(stepMoveWith("A0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .expect(and { victoryReason == CapitalFall, tiles.get(6).hasRoad, not(w02) })
  // 負例: 道路化したが、その中立マスがなくても接続は変わらない（A0 が 6 に入った直後、A は 5 を持っていない）。
  run w02NotNeededNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6))
      .expect(and { tiles.get(6).hasRoad, not(w02) })

  run w03Test =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).expect(history.cut.get("A") == Set(1, 2))
      .then(EndPlayerTurn).then(EndPlayerTurn).expect(history.cutIncome.get("A") == Set(1))
      .then(EndPlayerTurn).then(meleeAttackWith("A1", 2)).then(meleeAttackWith("A0", 2)).then(EndPlayerTurn)
      .expect(and { w03, allInvariants })
  // 負例: 飛び地の安定生産までで、まだ再接続していない。
  run w03NotReconnectedNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and { lastAction.stableEnclave == Set(1), not(w03) })

  run w04Test =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(meleeAttackWith("B0", 1)).then(meleeAttackWith("B1", 1)).then(EndPlayerTurn)
      .expect(and { w04, allInvariants })
  // 負例: A が B の領土を奪う（B の収穫は前のターンで、B の手番終了で解除済み）ので先着 +1。
  run w04PrevTurnHarvestNegativeTest =
    init.then(stepMoveWith("A0", 6)).then(meleeAttackWith("A0", 5)).then(meleeAttackWith("A1", 5)).then(EndPlayerTurn)
      .expect(and { lastAction.captured == Set(5, 6), lastAction.firstArrival == Set(5, 6), not(w04) })

  run w05Test =
    init.then(stepMoveWith("A0", 6)).then(meleeAttackWith("A0", 5)).then(meleeAttackWith("A1", 5)).then(EndPlayerTurn)
      .expect(and { w05, allInvariants })
  // 負例: 負傷して回復したが、その手番に撃破進入がない（不発の攻撃だけ）。
  run w05NoKillNegativeTest =
    init.then(stepMoveWith("A0", 6)).then(meleeAttackWith("A0", 5)).then(EndPlayerTurn)
      .expect(and { lastAction.healed == Set("A0"), not(w05) })

  run w06Test = init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn).expect(and { w06, allInvariants })
  // 負例: 首都陥落の決着は経済勝利ではない。
  run w06CapitalNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(stepMoveWith("A0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .expect(and { victoryReason == CapitalFall, not(w06) })

  run w07Test =
    init.then(stepMoveWith("A1", 1)).then(stepMoveWith("A0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn).then(stayFinished)
      .expect(and { w07, allInvariants })
  // 負例: 首都陥落の直後（決着後ステップがまだない）。
  run w07NoStayNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(stepMoveWith("A0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .expect(and { victoryReason == CapitalFall, not(w07) })
}

// W0-08: 10ターンの正式 VP 決着。f0_mvp_ten_turns と同じ 10ターン・経済勝利 接続5マス・資金40 で、A0・B0 を操作し、
// TS と比べるために遷移前の写しを残し（TRACK_SNAPSHOT = true）、通行回数を頭打ちしない（TRAFFIC_CAP = NO_TRAFFIC_CAP）。
module f0_witnesses_ten {
  import f1_turn_types.* from "../f1_turn_types"
  import f1_turn_rules.* from "../f1_turn_movement"
  import f0_mvp_rules.* from "../f0_mvp_integrated"
  import f0_mvp_machine(
    BOARD = BOARD_2X4_HEX, MAX_TURNS = 10, PLOTTABLE = Set("A0", "B0"), TRACK_SNAPSHOT = true, TRACK_HISTORY = true,
    TRAFFIC_CAP = NO_TRAFFIC_CAP, ECONOMIC_TILES = 5, ECONOMIC_TREASURY = 40,
  ).* from "../f0_mvp_integrated"

  // W0-08: 首都陥落も経済勝利もなく、MAX_TURNS の B 手番末に正式 VP の勝者が決まる。
  val w08 = and {
    status == Finished, victoryReason == VpVictory, turn == MAX_TURNS, activePlayer == "B",
    or { winner == WinnerA, winner == WinnerB },
  }

  val not_W0_08_turnLimitVpDecision = not(w08)

  run w08Test = init.then(stepMoveWith("A0", 6)).then(20.reps(_ => EndPlayerTurn)).expect(and { w08, winner == WinnerA, allInvariants })
  // 負例: 何もしない10ターンは VP 完全同点の Draw（勝者のある VP 決着ではない）。
  run w08DrawNegativeTest = init.then(20.reps(_ => EndPlayerTurn)).expect(and { status == Finished, winner == Draw, not(w08) })
  // 負例: 10T の A 手番末ではまだ決着しない。
  run w08BeforeBNegativeTest = init.then(stepMoveWith("A0", 6)).then(19.reps(_ => EndPlayerTurn)).expect(and { status == Playing, not(w08) })
}
