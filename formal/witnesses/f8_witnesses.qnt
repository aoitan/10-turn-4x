// M8a-2 F8 Witness（W8-01〜W8-05 の到達可能性）。
// 各不変条件 not_W8_0x を TLC で検証し、意図的な反例トレースを ITF JSON（artifacts/m8a-witnesses/ + tests/mbt/fixtures/m8a-witnesses/）へ書き出す。

module f8_witnesses_main {
  import f5_types.* from "../f5_tech_ranged"
  import f8_types.* from "../f8_round_end_balance"
  import f8_rules.* from "../f8_round_end_balance"
  import f8_machine(
    BOARD = BOARD_2X6_F5,
    MAX_TURNS = 3,
    PLOTTABLE = Set("A0", "A1", "B0", "B1"),
    BUILDERS = PLAYERS,
    RECRUITERS = Set(),
    UNLOCKERS = PLAYERS,
    UNLOCKABLE = Set("Combat", "Navigation", "Medieval"),
    RESEARCHERS = PLAYERS,
    CANDIDATES = TLC_CANDIDATE_TRIPLES,
    TRACK_HISTORY = true,
    TRAFFIC_CAP = 2,
    ALLOW_CRIT = false,
    ALLOW_FUMBLE = false,
    CFG = F8_MODEL_CONFIG,
    ROUND_END_VICTORY = true,
    ROUND_END_ECONOMIC_LOCK_IN = true,
    ROUND_END_REFUND_SCIENCE_VP = true,
    ECONOMIC_EXCLUDE_CAPTURED_TILES = true,
  ).*

  // W8-01: 中世解禁が A 手番では即決着せず、B 手番末まで遅延して科学勝利になる（roundEndVictory）。
  val W8_01_roundEndMedieval = and {
    status == Finished,
    winner == WinnerA,
    victoryReason == ScienceVictory,
    activePlayer == "B",
    history.delayedMedievalA,
  }
  val not_W8_01_roundEndMedieval = not(W8_01_roundEndMedieval)

  action stepW01 = any {
    all { activePlayer == "A", buildWith("A1", ScienceFacility) },
    all { activePlayer == "A", unlockWith("Combat") },
    all { activePlayer == "A", unlockWith("Navigation") },
    all { activePlayer == "A", unlockWith("Medieval") },
    all { activePlayer == "A", researchWith(false) },
    EndPlayerTurn,
    stayFinished,
  }

  // W8-02: A が経済達成をロックインした同一ラウンドの B 手番で接続を切られても、A が経済勝利する。
  val W8_02_econLockInSurvivesDisruption = and {
    status == Finished,
    winner == WinnerA,
    victoryReason == EconomicVictory,
    activePlayer == "B",
    history.lockInAfterDisruption,
    economicConnectedOf(connectedTiles, tileFirstOwner, true).get("A").size() < CFG.economicTiles,
  }
  val not_W8_02_econLockInSurvivesDisruption = not(W8_02_econLockInSurvivesDisruption)

  action stepW02 = any {
    all { activePlayer == "A", turn == 1, buildWith("A0", EconomicFacility) },
    all { activePlayer == "A", turn == 1, stepMoveWith("A1", 7) },
    all { activePlayer == "A", turn == 2, stepMoveWith("A1", 1) },
    all { activePlayer == "B", turn == 1, stepMoveWith("B1", 4) },
    all { activePlayer == "B", turn == 1, researchWith(false) },
    all { activePlayer == "B", turn == 2, stepMoveWith("B1", 3) },
    all { activePlayer == "B", turn == 2, stepMoveWith("B1", 8) },
    all { activePlayer == "B", turn == 2, stepMoveWith("B1", 7) },
    all { activePlayer == "B", turn == 2, researchWith(false) },
    EndPlayerTurn,
    ChooseRuinsReward,
    stayFinished,
  }

  // W8-03: ラウンド末に A 中世解禁と B 経済達成が同時成立し、中世コスト科学 VP 還元により A が逆転勝利する。
  val W8_03_simultaneousScienceRefundWins = and {
    status == Finished,
    winner == WinnerA,
    victoryReason == ScienceVictory,
    activePlayer == "B",
    history.delayedMedievalA,
    history.simultaneousRefundWin,
    techs.get("A").contains("Medieval"),
    not(techs.get("B").contains("Medieval")),
    treasury.get("B") >= CFG.economicTreasury,
    economicConnectedOf(connectedTiles, tileFirstOwner, true).get("B").size() >= CFG.economicTiles,
  }
  val not_W8_03_simultaneousScienceRefundWins = not(W8_03_simultaneousScienceRefundWins)

  action stepW03 = any {
    all { activePlayer == "A", buildWith("A1", ScienceFacility) },
    all { activePlayer == "A", unlockWith("Combat") },
    all { activePlayer == "A", unlockWith("Navigation") },
    all { activePlayer == "A", unlockWith("Medieval") },
    all { activePlayer == "A", researchWith(false) },
    all { activePlayer == "B", turn == 1, researchWith(false) },
    all { activePlayer == "B", turn == 2, stepMoveWith("B1", 4) },
    all { activePlayer == "B", turn == 3, researchWith(false) },
    EndPlayerTurn,
    ChooseRuinsReward,
    stayFinished,
  }

  // W8-05: 戦闘で負傷した部隊が未探索遺跡で三択に入り、回復付き候補（OPT_VANGUARD）を選んで HP 回復＋探索完了する。
  val W8_05_tribeThreeChoiceHeal = and {
    f8Phase == F8PlayerTurn,
    status == Playing,
    history.tribeHealUsed,
    exploredRuinsCount.get("A") >= 1,
    units.get("A1").hp == INITIAL_HP,
  }
  val not_W8_05_tribeThreeChoiceHeal = not(W8_05_tribeThreeChoiceHeal)

  action stepW05 = any {
    all { activePlayer == "A", turn == 1, stepMoveWith("A1", 7) },
    all { activePlayer == "B", turn == 1, stepMoveWith("B1", 4) },
    all { activePlayer == "B", turn == 1, stepMoveWith("B1", 3) },
    all { activePlayer == "A", turn == 2, stepMoveWith("A1", 8) },
    all { activePlayer == "A", turn == 2, meleeAttackWith("A1", 3, false) },
    EndPlayerTurn,
    ChooseRuinsReward,
    stayFinished,
  }

  run w01RoundEndMedievalTest =
    init
      .then(buildWith("A1", ScienceFacility)).then(unlockWith("Combat")).then(EndPlayerTurn)
      .then(EndPlayerTurn)
      .then(unlockWith("Navigation")).then(researchWith(false)).then(EndPlayerTurn)
      .then(EndPlayerTurn)
      .then(unlockWith("Medieval")).then(EndPlayerTurn)
      .expect(and { status == Playing, techs.get("A").contains("Medieval"), history.delayedMedievalA, allInvariants })
      .then(EndPlayerTurn)
      .expect(and { W8_01_roundEndMedieval, allInvariants })

  run w02EconLockInTest =
    init
      .then(buildWith("A0", EconomicFacility)).then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(researchWith(false)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .expect(and { status == Playing, roundEndLockedEconA, allInvariants })
      .then(stepMoveWith("B1", 3)).then(stepMoveWith("B1", 8)).then(stepMoveWith("B1", 7)).then(researchWith(false)).then(EndPlayerTurn)
      .expect(and { W8_02_econLockInSurvivesDisruption, allInvariants })

  run w03SimultaneousRefundTest =
    init
      .then(buildWith("A1", ScienceFacility)).then(unlockWith("Combat")).then(EndPlayerTurn)
      .then(researchWith(false)).then(EndPlayerTurn)
      .then(unlockWith("Navigation")).then(researchWith(false)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(EndPlayerTurn)
      .then(unlockWith("Medieval")).then(EndPlayerTurn)
      .then(researchWith(false)).then(EndPlayerTurn)
      .expect(and { W8_03_simultaneousScienceRefundWins, allInvariants })

  run w05TribeHealTest =
    init
      .then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(chooseWith(0))
      .then(stepMoveWith("A1", 8)).then(meleeAttackWith("A1", 3, false)).then(EndPlayerTurn)
      .then(chooseWith(2))
      .expect(and { W8_05_tribeThreeChoiceHeal, allInvariants })
}

module f8_witnesses_econ {
  import f5_types.* from "../f5_tech_ranged"
  import f8_types.* from "../f8_round_end_balance"
  import f8_rules.* from "../f8_round_end_balance"
  import f8_machine(
    BOARD = BOARD_F8_ECON,
    MAX_TURNS = 3,
    PLOTTABLE = Set("A1", "B1"),
    BUILDERS = Set(),
    RECRUITERS = Set(),
    UNLOCKERS = Set(),
    UNLOCKABLE = Set(),
    RESEARCHERS = Set(),
    CANDIDATES = TLC_CANDIDATE_TRIPLES,
    TRACK_HISTORY = true,
    TRAFFIC_CAP = 2,
    ALLOW_CRIT = false,
    ALLOW_FUMBLE = false,
    CFG = F8_MODEL_CONFIG,
    ROUND_END_VICTORY = true,
    ROUND_END_ECONOMIC_LOCK_IN = true,
    ROUND_END_REFUND_SCIENCE_VP = true,
    ECONOMIC_EXCLUDE_CAPTURED_TILES = true,
  ).*

  // W8-04: 占領敵地（7: 初期 B 領）を接続に含めると 3 マス＋資金>=14 でも、自力初領有は 2 マス未満のため経済達成・ロックインしない。
  val W8_04_capturedTileExcludedFromEcon = and {
    status == Playing,
    turn == 2,
    activePlayer == "B",
    history.capturedExcludedCheck,
    tiles.get(7).owner == Some("A"),
    tileFirstOwner.get(7) == Some("B"),
    connectedTiles.get("A").size() >= CFG.economicTiles,
    treasury.get("A") >= CFG.economicTreasury,
    economicConnectedOf(connectedTiles, tileFirstOwner, true).get("A").size() < CFG.economicTiles,
    not(roundEndLockedEconA),
  }
  val not_W8_04_capturedTileExcludedFromEcon = not(W8_04_capturedTileExcludedFromEcon)

  action stepW04 = any {
    all { activePlayer == "A", turn == 1, stepMoveWith("A1", 7) },
    EndPlayerTurn,
    ChooseRuinsReward,
    stayFinished,
  }

  run w04CapturedExcludedTest =
    init
      .then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(EndPlayerTurn)
      .then(EndPlayerTurn)
      .expect(and { W8_04_capturedTileExcludedFromEcon, allInvariants })
}
