// v0.3 F1 の到達可能性（Witness）8本。
//
// どれも「その事象は起きない」という否定の不変条件で、Apalacheが違反（=事象が起きるトレース）を
// 見つけることが期待結果。違反しなければ、対応する性質の検査が空虚だったことになる。
//
// Quint 側の判定は、直近ステップの遷移前の写し（lastAction.pre*）と現在の状態の差を使う。
// 生成した反例ITFは scripts/f1-turn-witness.mjs が、要約を使わずに連続する状態の差から独立に確かめる。
module f1_turn_witness_defs {
  import f1_turn_types.* from "../f1_turn_types"
  import f1_turn_rules.* from "../f1_turn_movement"

  type Scene = {
    board: HexBoard,
    la: ActionSummary,
    status: GameStatus,
    winner: Winner,
    activePlayer: PlayerId,
    units: UnitId -> TurnUnit,
    tiles: TileId -> TileState,
  }

  pure def pre(s: Scene, id: UnitId): TurnUnit = s.la.preUnits.get(id)
  pure def endedTurn(s: Scene): bool = s.la.kind == EndPlayerTurnAction
  pure def ender(s: Scene): PlayerId = s.la.preActivePlayer
  // 手番終了の直前に、手番の勢力の生存部隊だった。
  pure def endedAlive(s: Scene, id: UnitId): bool = pre(s, id).owner == ender(s) and pre(s, id).isAlive()
  // 手番終了の直前に全部隊が生存している。手番終了の写しだけでは移動と撃破進入を区別できないため、
  // 「移動で」と限る Witness（W-02・W-06）は撃破が起きていないことを求めて撃破進入の形を除く。
  pure def noneRemoved(s: Scene): bool = UNIT_IDS.forall(id => pre(s, id).isAlive())

  // W-01: 1歩だけ移動して止め（mp 1 残り）、手番終了で到着マス（もとは自領でない）を領有した。
  pure def w01(s: Scene): bool = endedTurn(s) and UNIT_IDS.exists(id => and {
    endedAlive(s, id),
    pre(s, id).visitedThisTurn.size() == 2,
    pre(s, id).mp == MOVE_LIMIT - 1,
    pre(s, id).pos != pre(s, id).stationedAtTurnStart,
    s.la.preTiles.get(pre(s, id).pos).owner != Some(ender(s)),
    s.tiles.get(pre(s, id).pos).owner == Some(ender(s)),
  })

  // W-02: 2歩移動して手番終了し、途中の中立マスは中立のまま（通行あり）、もとは自領でない到着マスを新たに領有した。
  // 2歩とも移動に限るため、撃破が起きていない（全部隊が生存）ことを求める（W-06 と同じ理由）。
  pure def w02(s: Scene): bool = endedTurn(s) and noneRemoved(s) and UNIT_IDS.exists(id => and {
    endedAlive(s, id),
    pre(s, id).visitedThisTurn.size() == 3,
    pre(s, id).mp == 0,
    pre(s, id).visitedThisTurn.exists(m => and {
      m != pre(s, id).stationedAtTurnStart,
      m != pre(s, id).pos,
      s.la.preTiles.get(m).owner == None,
      s.tiles.get(m).owner == None,
      s.tiles.get(m).traffic >= 1,
    }),
    s.la.preTiles.get(pre(s, id).pos).owner != Some(ender(s)),
    s.tiles.get(pre(s, id).pos).owner == Some(ender(s)),
  })

  // W-03: 1手番の中で、同じ勢力の2部隊がどちらも移動で位置を変えた（行動枠2）。
  // 撃破進入でも hasMovedThisTurn は立つため、撃破が起きていない（全部隊が生存）ことを求める。
  pure def w03(s: Scene): bool = s.status == Playing and UNIT_IDS.forall(id => s.units.get(id).isAlive()) and UNIT_IDS.exists(a => UNIT_IDS.exists(b => and {
    a != b,
    s.units.get(a).owner == s.activePlayer,
    s.units.get(b).owner == s.activePlayer,
    s.units.get(a).hasMovedThisTurn,
    s.units.get(b).hasMovedThisTurn,
  }))

  // W-04: 1歩移動の後の攻撃で撃破できず、攻撃側は1歩目のマスに残り、攻撃先の通行回数は増えない。
  pure def w04(s: Scene): bool = s.la.kind == MeleeAttackAction and UNIT_IDS.exists(u => UNIT_IDS.exists(d => and {
    pre(s, u).owner == s.la.preActivePlayer,
    pre(s, u).isAlive(),
    pre(s, u).hasMovedThisTurn,
    pre(s, u).mp == MOVE_LIMIT - 1,
    pre(s, d).owner != pre(s, u).owner,
    pre(s, d).isAlive(),
    s.units.get(u).isAlive(),
    s.units.get(u).pos == pre(s, u).pos,
    s.units.get(u).hp == pre(s, u).hp - ATK,
    s.units.get(d).isAlive(),
    s.units.get(d).pos == pre(s, d).pos,
    s.units.get(d).hp == pre(s, d).hp - ATK,
    isAdjacent(s.board.graph, pre(s, u).pos, pre(s, d).pos),
    s.tiles.get(pre(s, d).pos).traffic == s.la.preTiles.get(pre(s, d).pos).traffic,
    s.tiles.get(pre(s, u).pos).traffic >= 1,
  }))

  // W-05: 移動せずに攻撃して撃破・進入し（訪問2マス・mp 0）、手番終了で敵領だった進入先を領有した。
  pure def w05(s: Scene): bool = endedTurn(s) and UNIT_IDS.exists(id => and {
    endedAlive(s, id),
    pre(s, id).visitedThisTurn.size() == 2,
    pre(s, id).mp == 0,
    pre(s, id).pos != pre(s, id).stationedAtTurnStart,
    s.la.preTiles.get(pre(s, id).pos).owner == Some(opponent(ender(s))),
    s.tiles.get(pre(s, id).pos).owner == Some(ender(s)),
  })

  // W-06: 空の敵首都を通過して別のマスへ抜け、手番終了しても決着せず、首都の領有も変わらない（#5）。
  // 首都から抜ける2歩目は移動に限る。手番終了の直前の写しだけでは移動と撃破進入を区別できないため、
  // 全部隊が生存している（撃破が起きていない）ことを求め、撃破進入で抜けた形を除く。
  pure def w06(s: Scene): bool = endedTurn(s) and noneRemoved(s) and {
    val cap = s.board.capitals.get(opponent(ender(s)))
    and {
      UNIT_IDS.exists(id => and {
        endedAlive(s, id),
        pre(s, id).visitedThisTurn.contains(cap),
        pre(s, id).pos != cap,
        pre(s, id).stationedAtTurnStart != cap,
      }),
      not(UNIT_IDS.exists(id => isAt(pre(s, id), cap))),
      s.status == Playing,
      s.tiles.get(cap).owner == s.la.preTiles.get(cap).owner,
    }
  }

  // W-08: 道路化したマスがある（通行回数が閾値に達した）。
  pure def w08(s: Scene): bool = s.tiles.keys().exists(t => s.tiles.get(t).hasRoad)
}

module f1_turn_witnesses {
  import f1_turn_types.* from "../f1_turn_types"
  import f1_turn_rules.* from "../f1_turn_movement"
  import f1_turn_helpers.* from "../f1_turn_movement"
  import f1_turn_witness_defs.*
  import f1_turn_machine(
    BOARD = BOARD_2X4_HEX, MAX_TURNS = 2, PLOTTABLE = UNIT_IDS, TRACK_SNAPSHOT = true, TRAFFIC_CAP = NO_TRAFFIC_CAP
  ).* from "../f1_turn_movement"

  val scene: Scene = {
    board: BOARD, la: lastAction, status: status, winner: winner, activePlayer: activePlayer, units: units, tiles: tiles,
  }

  // W-07: 敵首都に留まって手番終了し首都陥落で決着した後、さらに1ステップ以上進めても観測項目が決着時の写しと一致する。
  val w07 = and {
    status == Finished,
    postFinishSteps >= 1,
    Set(WinnerA, WinnerB).contains(winner),
    frozen == Set(currentSnapshot),
    UNIT_IDS.exists(id => and {
      Some(units.get(id).owner) == tiles.get(BOARD.capitals.get(opponent(units.get(id).owner))).owner,
      isAt(units.get(id), BOARD.capitals.get(opponent(units.get(id).owner))),
      winner == winnerOf(units.get(id).owner),
    }),
  }

  val not_W01_step1StopCapture = not(w01(scene))
  val not_W02_twoStepPassNonCapture = not(w02(scene))
  val not_W03_twoUnitsSameTurn = not(w03(scene))
  val not_W04_step1ThenAttackFailStaysOnMid = not(w04(scene))
  val not_W05_attackKillAdvance = not(w05(scene))
  val not_W06_emptyCapitalPassNonWin = not(w06(scene))
  val not_W07_capitalFallFrozen = not(w07)
  val not_W08_roadBuilt = not(w08(scene))

  // ===== 述語の run テスト（正例と、よく似ているが事象の起きない負例） =====

  run w01Test = init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).expect(w01(scene) and not(w02(scene)))
  // 負例: 1歩の後に攻撃した（止めていない）。移動先がもともと自領。
  run w01AttackedNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(meleeAttackWith("A1", 5)).then(EndPlayerTurn).expect(not(w01(scene)))
  run w01OwnTileNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 2)).then(EndPlayerTurn).expect(not(w01(scene)))

  // A1 が 2→6 で止めて終了。B0 が 4→1（中立）→2（A領）と抜けて終了すると、1は中立のまま、2が A→B になる。
  run w02Test =
    init.then(stepMoveWith("A1", 6)).then(EndPlayerTurn).then(stepMoveWith("B0", 1)).then(stepMoveWith("B0", 2))
      .then(EndPlayerTurn).expect(and { w02(scene), tiles.get(1).owner == None, tiles.get(2).owner == Some("B") })
  // 負例: 到着マスがもともと自領（4→1→5。2歩目の到着で領有が変わっていない）。
  run w02OwnArrivalNegativeTest =
    init.then(EndPlayerTurn).then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 1)).then(stepMoveWith("B0", 5))
      .then(EndPlayerTurn).expect(not(w02(scene)))
  // 負例: 途中マスがもともと自領（2歩でも中立マスを通っていない）。
  run w02OwnMidNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .expect(not(w02(scene)))

  run w03Test = init.then(stepMoveWith("A1", 1)).then(stepMoveWith("A0", 2)).expect(w03(scene))
  run w03OneUnitNegativeTest = init.then(stepMoveWith("A1", 1)).expect(not(w03(scene)))
  // 負例: 2部隊目は攻撃しただけ（位置は変わらない）。
  run w03AttackOnlyNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6)).then(meleeAttackWith("A1", 5)).expect(not(w03(scene)))

  run w04Test = init.then(stepMoveWith("A1", 1)).then(meleeAttackWith("A1", 5)).expect(w04(scene))
  // 負例: 1歩目なしの攻撃。撃破して進入した攻撃。
  run w04NoStepNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(EndPlayerTurn).then(meleeAttackWith("A1", 5))
      .expect(not(w04(scene)))
  run w04KillNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(meleeAttackWith("A1", 5)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 2)).then(meleeAttackWith("A1", 5)).expect(not(w04(scene)))

  run w05Test =
    init.then(stepMoveWith("A1", 1)).then(meleeAttackWith("A1", 5)).then(EndPlayerTurn)
      .then(meleeAttackWith("B1", 1)).then(EndPlayerTurn).expect(w05(scene))
  // 負例: 撃破できなかった攻撃の後の手番終了。
  run w05FailNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(meleeAttackWith("A1", 5)).then(EndPlayerTurn).expect(not(w05(scene)))

  run w06Test =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 5)).then(stepMoveWith("B0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).then(stepMoveWith("A1", 5)).then(EndPlayerTurn).expect(w06(scene))
  // 負例: 2歩目が移動ではなく撃破進入（V3-T01 の Apalache 反例の形）。
  run w02KillAdvanceNegativeTest =
    init.then(stepMoveWith("A0", 6)).then(meleeAttackWith("A1", 5)).then(meleeAttackWith("A0", 5)).then(EndPlayerTurn)
      .expect(and { units.get("B1").hp == 0, units.get("A0").pos == 5, not(w02(scene)) })
  // 負例: 2部隊目の位置の変化が撃破進入。
  run w03KillAdvanceNegativeTest =
    init.then(meleeAttackWith("A1", 5)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(meleeAttackWith("A1", 5)).then(stepMoveWith("A0", 6))
      .expect(and { units.get("A1").pos == 5, units.get("A1").hasMovedThisTurn, units.get("A0").hasMovedThisTurn, not(w03(scene)) })
  // 負例: 首都を通過した後、2歩目が移動ではなく撃破進入（V3-T01 の Apalache 反例の形）。
  run w06KillAdvanceNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).then(stepMoveWith("B0", 5)).then(meleeAttackWith("B0", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).then(meleeAttackWith("A1", 5)).then(EndPlayerTurn)
      .expect(and { status == Playing, units.get("B0").hp == 0, not(w06(scene)) })
  // 負例: 首都で止まって陥落（W-07 の形）。
  run w06StoppedNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 5)).then(stepMoveWith("B0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).then(EndPlayerTurn).expect(not(w06(scene)))

  run w07Test =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 5)).then(stepMoveWith("B0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).then(EndPlayerTurn).expect(not(w07))
      .then(stayFinished).expect(w07)
  // 負例: 時間切れの決着。決着後に盤面が変わった。
  run w07TimeUpNegativeTest = init.then(4.reps(_ => EndPlayerTurn)).then(stayFinished).expect(not(w07))
  run w07ThawNegativeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 5)).then(stepMoveWith("B0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).then(EndPlayerTurn).then(stayFinishedThawingWith("A1")).expect(not(w07))

  run w08Test =
    init.then(stepMoveWith("A1", 6)).then(stepMoveWith("A0", 2)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 3)).expect(not(w08(scene)))
      .then(stepMoveWith("A1", 2)).expect(w08(scene))
}
