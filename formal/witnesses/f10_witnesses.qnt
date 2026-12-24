// M15 F10 の到達必須 Witness。
// 各 not_W10_xx は目標の否定であり、TLC が反例（目標到達トレース）を返す。

module f10_witnesses_choice {
  import f10_choice_machine.* from "../f10_objectives"

  // W10-01: A と B の両方が T3 で独立に引き、同じお題を選んで捨て札も持つ状態に到達。
  val W10_01_choiceBothSameCard = and {
    drawnA,
    drawnB,
    chosenA != "",
    chosenA == chosenB,
    discardedA != chosenA,
    discardedB != chosenB,
    drawCountA == 1,
    drawCountB == 1,
  }
  val not_W10_01 = not(W10_01_choiceBothSameCard)
}

module f10_witnesses_fog {
  import f10_fog_machine.* from "../f10_objectives"

  // W10-02: 決着時に chosen が同じ・discarded が異なる2世界で観測が完全一致し、捨て札は非公開のまま。
  val W10_02_fogGameoverReveal = and {
    stepPhase == "FinishedSameChosenDiffDiscard",
    obs1.opponentShown,
    obs1 == obs2,
    w1.bDiscarded != w2.bDiscarded,
    obs1.opponentDiscarded == "",
    obs2.opponentDiscarded == "",
  }
  val not_W10_02 = not(W10_02_fogGameoverReveal)
}

module f10_witnesses_vp {
  import f10_vp_tiebreak_machine.* from "../f10_objectives"

  // W10-03: once 型お題が途中達成し、条件が崩れた後も達成が維持される。
  val W10_03_oncePersists = and {
    stage == "ConditionDropped",
    timingA == "once",
    not(condA),
    completedA,
    objVpA == 12,
  }
  val not_W10_03 = not(W10_03_oncePersists)

  // W10-04: 基礎 VP では劣勢だった A が、お題達成 VP(+12) でタイブレーク逆転勝利する。
  val W10_04_tiebreakFlip = and {
    stage == "Resolved",
    baseVpA < baseVpB,
    completedA,
    not(completedB),
    totalVpA > totalVpB,
    winner == "WinnerA",
  }
  val not_W10_04 = not(W10_04_tiebreakFlip)
}
