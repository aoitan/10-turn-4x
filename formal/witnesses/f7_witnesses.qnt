// M5c F7（遺跡の選択式報酬フレームワーク・行動枠0・霧秘匿）の到達可能性（Witness）5本。
//
// どれも「その事象は起きない」という否定の不変条件で、TLC が違反（=事象が起きるトレース）を見つけることが期待結果
// （ADR-M3-01 と同じ方式: Apalache で TLA+ へ変換し、tlc2.TLC -dumpTrace json で最短反例を得る。F7 は BFS を含むので
// Apalache の有界 SMT 検査は使わない）。違反しなければ、対応する性質の検査が空虚だったことになる。
//
// Quint 側の判定は、選択フェーズの履歴（history、TRACK_HISTORY = true の F7History）と1次変数を使う。生成した反例 ITF は
// scripts/f7-ruins-choice-witness.mjs が、補助変数（lastAction・frozen・history・choiceLog）を使わずに、観測18項目・霧3変数・
// 選択フェーズの2変数（f7Phase・pendingRuinsChoices）から独立に確かめる（コアは F5 のチェッカー、霧は F6 のチェッカーの同期規則、
// 選択フェーズはこのチェッカーの規則で計算し直して比べる）。通行回数は頭打ちしない（TRAFFIC_CAP = NO_TRAFFIC_CAP）。
//
// どのインスタンスも MAX_TURNS = 3（コアの遷移を分類する F5 チェッカーの f5_mbt と同じ。最短反例はどれも 2 ターン目までで終わる）。
//
// ガイド付き step（stepW01 など、ADR-M4a-01 と同じ）: 機械の step と同じ action を並べた遷移で最短反例を探す
// （scripts/m5c-checks.mjs で --step に渡す）。step の部分関係なので、見つかった反例は元のモデルでも到達可能。

// W7-01〜W7-03: 3ターン・A0 と A1 を操作・A の追加研究（ファンブルなし）・徴兵と解禁なし・会心なし・霧あり・選択あり。
module f7_witnesses_main {
  import f5_types.* from "../f5_tech_ranged"
  import f5_rules.* from "../f5_tech_ranged"
  import f7_types.* from "../f7_ruins_choice"
  import f7_rules.* from "../f7_ruins_choice"
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = Set("A0", "A1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set("A"), TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).* from "../f7_ruins_choice"

  // W7-01: 残り行動枠0で単一遺跡の初回領有から選択フェーズに入り、ChooseRuinsReward(0) で選んで手番交代まで完了する。
  val w01 = history.completed.exists(r => and { r.entrySlots == 0, r.tiles.length() == 1, r.chosen == r.tiles, r.handedOver })

  // W7-02: 同一手番に2部隊が別々の未探索の遺跡を踏破し、キュー2件を部隊 ID の標準順に連続して選び、手番終了の後半まで完了する。
  val w02 = history.completed.exists(r => and {
    r.tiles.length() == 2, r.chosen == r.tiles, r.tiles[0] != r.tiles[1], unitRank(r.units[0]) < unitRank(r.units[1]),
  })

  // W7-03: 霧ありの進行中、手番側が選択フェーズに入った瞬間、手番側の観測は F7RuinsRewardChoice（候補つき）で、相手側の観測は
  // F7PlayerTurn・保留なし・OFF_BOARD のまま。
  val w03 = and {
    FOG_ENABLED,
    status == Playing,
    f7Phase == F7RuinsRewardChoice,
    observation.get(activePlayer).phase == F7RuinsRewardChoice,
    observation.get(activePlayer).hasPendingChoice,
    observation.get(activePlayer).candidateCount >= 1,
    observation.get(opponent(activePlayer)).phase == F7PlayerTurn,
    not(observation.get(opponent(activePlayer)).hasPendingChoice),
    observation.get(opponent(activePlayer)).pendingTile == OFF_BOARD,
  }

  action stepW01 = any { StepMove, AdditionalResearch, EndPlayerTurn, ChooseRuinsReward }
  action stepW02 = any { StepMove, EndPlayerTurn, ChooseRuinsReward }
  action stepW03 = any { StepMove, EndPlayerTurn }

  val not_W7_01_zeroSlotChoice = not(w01)
  val not_W7_02_multiRuinsQueue = not(w02)
  val not_W7_03_phaseHidden = not(w03)

  // ===== 述語の run テスト（正例と、よく似ているが事象の起きない負例） =====

  run w01Test =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(stepMoveWith("A0", 1)).then(researchWith(false))
      .then(EndPlayerTurn).expect(and { f7Phase == F7RuinsRewardChoice, remainingSlots == 0, not(w01) })
      .then(chooseWith(0)).expect(and { w01, activePlayer == "B", allInvariants })
  // 負例: 行動枠を残したまま選択フェーズに入る。
  run w01SlotsLeftNegativeTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn).then(chooseWith(0)).expect(not(w01))

  run w02Test =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A0", 1)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 8)).then(stepMoveWith("A1", 3)).then(stepMoveWith("A0", 7)).then(stepMoveWith("A0", 8)).then(EndPlayerTurn)
      .then(chooseWith(0)).expect(not(w02))
      .then(chooseWith(0)).expect(and { w02, allInvariants })
  // 負例: 遺跡1つだけ。
  run w02SingleNegativeTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn).then(chooseWith(0)).expect(not(w02))

  run w03Test =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).expect(not(w03)).then(EndPlayerTurn).expect(and { w03, allInvariants })
  // 負例: 遺跡でないマス（7）で手番を終える。
  run w03NoChoiceNegativeTest = init.then(stepMoveWith("A1", 7)).then(EndPlayerTurn).expect(not(w03))
}

// W7-04: 3ターン・BOARD_F7_FALL・B0 と B1 を操作・霧あり・選択あり。
module f7_witnesses_fall {
  import f5_types.* from "../f5_tech_ranged"
  import f5_rules.* from "../f5_tech_ranged"
  import f7_types.* from "../f7_ruins_choice"
  import f7_rules.* from "../f7_ruins_choice"
  import f7_machine(
    BOARD = BOARD_F7_FALL, MAX_TURNS = 3, PLOTTABLE = Set("B0", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).* from "../f7_ruins_choice"

  // W7-04: 首都陥落と遺跡踏破が同じ手番終了で重なり、報酬選択の後に ③ で CapitalFall・F7GameOver になり、両勢力の観測が全公開になる。
  val w04 = and {
    status == Finished,
    victoryReason == CapitalFall,
    f7Phase == F7GameOver,
    choiceLog.step == F7ChooseStep,
    history.completed.exists(r => not(r.handedOver)),
    PLAYERS.forall(p => and {
      G.tiles.forall(t => observation.get(p).tiles.get(t).visibility == Visible),
      PLAYERS.forall(q => observation.get(p).economy.get(q).shown),
      observation.get(p).vp == vpBreakdown,
      observation.get(p).phase == F7GameOver,
    }),
  }

  action stepW04 = any { StepMove, EndPlayerTurn, ChooseRuinsReward }

  val not_W7_04_capitalFallAfterChoice = not(w04)

  run w04Test =
    init.then(EndPlayerTurn).then(stepMoveWith("B1", 1)).then(stepMoveWith("B1", 0)).then(stepMoveWith("B0", 3)).then(EndPlayerTurn)
      .expect(and { f7Phase == F7RuinsRewardChoice, status == Playing, not(w04) })
      .then(chooseWith(0)).expect(and { w04, winner == WinnerB, allInvariants })
  // 負例: 遺跡だけ領有して選択する（首都は落ちない）。
  run w04NoFallNegativeTest =
    init.then(EndPlayerTurn).then(stepMoveWith("B0", 3)).then(EndPlayerTurn).then(chooseWith(0)).expect(and { not(w04), status == Playing })
}

// W7-05: 3ターン・A1 と B1 を操作・霧あり・選択なし（RUINS_CHOICE_ENABLED = false、後方互換の比較インスタンス）。
module f7_witnesses_nochoice {
  import f5_types.* from "../f5_tech_ranged"
  import f5_rules.* from "../f5_tech_ranged"
  import f7_types.* from "../f7_ruins_choice"
  import f7_rules.* from "../f7_ruins_choice"
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = false, RUINS_CANDIDATE_COUNT = 1,
  ).* from "../f7_ruins_choice"

  // W7-05: 選択なしでは、未探索の遺跡の初回領有でも選択フェーズに入らず、手番終了で即時に探索済み・報酬加算・手番交代する。
  val w05 = and {
    not(RUINS_CHOICE_ENABLED),
    status == Playing,
    f7Phase == F7PlayerTurn,
    pendingRuinsChoices == List(),
    lastAction.kind == EndPlayerTurnAction,
    lastAction.ruinsExplored != Set(),
    lastAction.ruinsExplored.forall(t => tiles.get(t).ruinsExplored),
    activePlayer != lastAction.player,
    exploredRuinsCount.get(lastAction.player) > 0,
  }

  action stepW05 = any { StepMove, EndPlayerTurn }

  val not_W7_05_immediateReward = not(w05)

  run w05Test = init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).expect(not(w05)).then(EndPlayerTurn).expect(and { w05, allInvariants })
  // 負例: 遺跡でないマスで手番を終える。
  run w05NoRuinsNegativeTest = init.then(stepMoveWith("A1", 7)).then(EndPlayerTurn).expect(not(w05))
}
