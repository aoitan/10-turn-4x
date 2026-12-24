// M15 F10: お題（Objectives）システムの形式モデル。
// 凍結された F0〜F8 および既存 F9 には触れず、お題固有の3性質を独立に全探索検証する。
//
// 状態変数は整数・真偽値・文字列・レコード・リストのみで構成する（TLC JSON → ITF 変換を損失なく行うため）。
// 検証対象:
//   1. f10_choice: T3 各勢力手番開始時の独立2枚抽選・1枚選択・非公開捨て札・行動枠0消費・再抽選禁止・不正 index 拒否
//   2. f10_fog: 進行中の霧非干渉（相手のフェーズ・候補・選択・捨て札・進行中達成が観測に出ない）と決着後の捨て札非公開
//   3. f10_vp_tiebreak: 手番終了評価（once の単調確定 / atGameEnd の決着時判定）・VP 加算・科学/経済同時達成タイブレーク逆転

module f10_types {
  // 仮の4枚のお題 ID（src/core/objectives.ts の DEFAULT_OBJECTIVE_POOL に対応）。
  pure val OBJ_IDS: List[str] = List("defeat", "reach", "capture", "elite_few")
  pure val DRAW_TURN = 3
  pure val VP_BONUS = 12

  type World = {
    bPhase: str,
    bCand0: str,
    bCand1: str,
    bChosen: str,
    bDiscarded: str,
    bCompleted: bool,
    bVpBonus: int,
  }

  type ObsForA = {
    shownPhase: str,
    opponentShown: bool,
    opponentChosen: str,
    opponentDiscarded: str, // 常に ""（決着後も非公開）
    opponentCompleted: bool,
    opponentVpBonus: int,
  }

  pure def projectForA(w: World, isFinished: bool): ObsForA = {
    if (isFinished) {
      {
        shownPhase: "GameOver",
        opponentShown: true,
        opponentChosen: w.bChosen,
        opponentDiscarded: "",
        opponentCompleted: w.bCompleted,
        opponentVpBonus: w.bVpBonus,
      }
    } else {
      {
        // B の ObjectiveChoice は A には PlayerTurn と正規化されて見える。
        shownPhase: if (w.bPhase == "ObjectiveChoice") "PlayerTurn" else w.bPhase,
        opponentShown: false,
        opponentChosen: "",
        opponentDiscarded: "",
        opponentCompleted: false,
        opponentVpBonus: 0,
      }
    }
  }

  pure def decideWinner(a: int, b: int): str =
    if (a > b) "WinnerA" else if (b > a) "WinnerB" else "Draw"
}

// ===== 1. T3 お題選択・独立抽選・行動枠0消費・非公開捨て札 =====
module f10_choice_machine {
  var turn: int
  var active: str            // "A" | "B"
  var phase: str             // "PlayerTurn" | "ObjectiveChoice"
  var slots: int
  var pendingPlayer: str     // "" | "A" | "B"
  var cand0: str
  var cand1: str
  var drawnA: bool
  var drawnB: bool
  var chosenA: str
  var discardedA: str
  var chosenB: str
  var discardedB: str
  var drawCountA: int
  var drawCountB: int
  var lastAction: str
  var lastRejected: bool

  pure def isValidObj(id: str): bool =
    id == "" or id == "defeat" or id == "reach" or id == "capture" or id == "elite_few"

  action init = all {
    turn' = 2,
    active' = "B",
    phase' = "PlayerTurn",
    slots' = 3,
    pendingPlayer' = "",
    cand0' = "",
    cand1' = "",
    drawnA' = false,
    drawnB' = false,
    chosenA' = "",
    discardedA' = "",
    chosenB' = "",
    discardedB' = "",
    drawCountA' = 0,
    drawCountB' = 0,
    lastAction' = "Init",
    lastRejected' = false,
  }

  // 手番終了で次手番へ遷移。T3 開始で未抽選なら独立に異なる2枚を引いて ObjectiveChoice に入る。
  action endTurn = all {
    phase == "PlayerTurn",
    turn <= 4,
    val nextTurn = if (active == "B") turn + 1 else turn
    val nextPlayer = if (active == "A") "B" else "A"
    val alreadyDrawn = if (nextPlayer == "A") drawnA else drawnB
    val shouldDraw = nextTurn == 3 and not(alreadyDrawn)
    if (shouldDraw) {
      nondet i0 = 0.to(3).oneOf()
      nondet i1 = 0.to(3).oneOf()
      all {
        i0 != i1,
        turn' = nextTurn,
        active' = nextPlayer,
        phase' = "ObjectiveChoice",
        slots' = 3,
        pendingPlayer' = nextPlayer,
        cand0' = List("defeat", "reach", "capture", "elite_few")[i0],
        cand1' = List("defeat", "reach", "capture", "elite_few")[i1],
        drawnA' = drawnA,
        drawnB' = drawnB,
        chosenA' = chosenA,
        discardedA' = discardedA,
        chosenB' = chosenB,
        discardedB' = discardedB,
        drawCountA' = if (nextPlayer == "A") drawCountA + 1 else drawCountA,
        drawCountB' = if (nextPlayer == "B") drawCountB + 1 else drawCountB,
        lastAction' = "EndTurnDraw",
        lastRejected' = false,
      }
    } else {
      all {
        turn' = nextTurn,
        active' = nextPlayer,
        phase' = "PlayerTurn",
        slots' = 3,
        pendingPlayer' = "",
        cand0' = "",
        cand1' = "",
        drawnA' = drawnA,
        drawnB' = drawnB,
        chosenA' = chosenA,
        discardedA' = discardedA,
        chosenB' = chosenB,
        discardedB' = discardedB,
        drawCountA' = drawCountA,
        drawCountB' = drawCountB,
        lastAction' = "EndTurn",
        lastRejected' = false,
      }
    }
  }

  // お題選択（行動枠を消費しない）。選ばなかった1枚は discarded に残る。
  action choose(idx: int): bool = all {
    phase == "ObjectiveChoice",
    (idx == 0 or idx == 1),
    val picked = if (idx == 0) cand0 else cand1
    val dropped = if (idx == 0) cand1 else cand0
    all {
      turn' = turn,
      active' = active,
      phase' = "PlayerTurn",
      slots' = slots,
      pendingPlayer' = "",
      cand0' = "",
      cand1' = "",
      drawnA' = if (active == "A") true else drawnA,
      drawnB' = if (active == "B") true else drawnB,
      chosenA' = if (active == "A") picked else chosenA,
      discardedA' = if (active == "A") dropped else discardedA,
      chosenB' = if (active == "B") picked else chosenB,
      discardedB' = if (active == "B") dropped else discardedB,
      drawCountA' = drawCountA,
      drawCountB' = drawCountB,
      lastAction' = if (idx == 0) "Choose0" else "Choose1",
      lastRejected' = false,
    }
  }

  // 不正 index は拒否され、状態を変えない（lastRejected フラグのみ記録）。
  action rejectInvalidChoice = all {
    phase == "ObjectiveChoice",
    turn' = turn,
    active' = active,
    phase' = phase,
    slots' = slots,
    pendingPlayer' = pendingPlayer,
    cand0' = cand0,
    cand1' = cand1,
    drawnA' = drawnA,
    drawnB' = drawnB,
    chosenA' = chosenA,
    discardedA' = discardedA,
    chosenB' = chosenB,
    discardedB' = discardedB,
    drawCountA' = drawCountA,
    drawCountB' = drawCountB,
    lastAction' = "RejectInvalid",
    lastRejected' = true,
  }

  action idle = all {
    phase == "PlayerTurn",
    turn > 4,
    turn' = turn,
    active' = active,
    phase' = phase,
    slots' = slots,
    pendingPlayer' = pendingPlayer,
    cand0' = cand0,
    cand1' = cand1,
    drawnA' = drawnA,
    drawnB' = drawnB,
    chosenA' = chosenA,
    discardedA' = discardedA,
    chosenB' = chosenB,
    discardedB' = discardedB,
    drawCountA' = drawCountA,
    drawCountB' = drawCountB,
    lastAction' = "Idle",
    lastRejected' = false,
  }

  action step = any {
    endTurn,
    choose(0),
    choose(1),
    rejectInvalidChoice,
    idle,
  }

  val invChoicePhaseSync =
    (phase == "ObjectiveChoice") == (pendingPlayer != "" and cand0 != "" and cand1 != "")
  val invDistinctCandidates = phase != "ObjectiveChoice" or (cand0 != cand1)
  val invChosenDiffersDiscarded = and {
    not(drawnA) or (chosenA != "" and discardedA != "" and chosenA != discardedA),
    not(drawnB) or (chosenB != "" and discardedB != "" and chosenB != discardedB),
  }
  val invSlotsUnchangedByChoice = slots == 3
  val invDrawnAtMostOnce = drawCountA <= 1 and drawCountB <= 1
  val invValidIds = and {
    isValidObj(cand0), isValidObj(cand1),
    isValidObj(chosenA), isValidObj(discardedA),
    isValidObj(chosenB), isValidObj(discardedB),
  }
  val invChoiceOccursOnlyOnDrawTurn = phase != "ObjectiveChoice" or turn == 3
  val allInvariants = and {
    invChoicePhaseSync,
    invDistinctCandidates,
    invChosenDiffersDiscarded,
    invSlotsUnchangedByChoice,
    invDrawnAtMostOnce,
    invValidIds,
    invChoiceOccursOnlyOnDrawTurn,
  }
}

// ===== 2. 霧非干渉と決着後の捨て札非公開 =====
module f10_fog_machine {
  type World = {
    bPhase: str,
    bCand0: str,
    bCand1: str,
    bChosen: str,
    bDiscarded: str,
    bCompleted: bool,
    bVpBonus: int,
  }

  type ObsForA = {
    shownPhase: str,
    opponentShown: bool,
    opponentChosen: str,
    opponentDiscarded: str, // 常に ""（決着後も非公開）
    opponentCompleted: bool,
    opponentVpBonus: int,
  }

  var finished: bool
  var w1: World
  var w2: World
  var obs1: ObsForA
  var obs2: ObsForA
  var stepPhase: str // "PlayingDiff" | "FinishedSameChosenDiffDiscard"

  action init = all {
    finished' = false,
    stepPhase' = "PlayingDiff",
    nondet c0 = 0.to(3).oneOf()
    nondet c1 = 0.to(3).oneOf()
    nondet d0 = 0.to(3).oneOf()
    nondet d1 = 0.to(3).oneOf()
    nondet p1 = Set("ObjectiveChoice", "PlayerTurn").oneOf()
    nondet p2 = Set("ObjectiveChoice", "PlayerTurn").oneOf()
    nondet comp1 = Set(false, true).oneOf()
    nondet comp2 = Set(false, true).oneOf()
    all {
      c0 != c1,
      d0 != d1,
      val ids = List("defeat", "reach", "capture", "elite_few")
      val nw1: World = {
        bPhase: p1, bCand0: ids[c0], bCand1: ids[c1],
        bChosen: ids[c0], bDiscarded: ids[c1],
        bCompleted: comp1, bVpBonus: if (comp1) 12 else 0,
      }
      val nw2: World = {
        bPhase: p2, bCand0: ids[d0], bCand1: ids[d1],
        bChosen: ids[d0], bDiscarded: ids[d1],
        bCompleted: comp2, bVpBonus: if (comp2) 12 else 0,
      }
      all {
        w1' = nw1,
        w2' = nw2,
        obs1' = {
          shownPhase: if (nw1.bPhase == "ObjectiveChoice") "PlayerTurn" else nw1.bPhase,
          opponentShown: false, opponentChosen: "", opponentDiscarded: "", opponentCompleted: false, opponentVpBonus: 0,
        },
        obs2' = {
          shownPhase: if (nw2.bPhase == "ObjectiveChoice") "PlayerTurn" else nw2.bPhase,
          opponentShown: false, opponentChosen: "", opponentDiscarded: "", opponentCompleted: false, opponentVpBonus: 0,
        },
      }
    }
  }

  // 決着時: chosen と completed が同じで、discarded だけが異なる 2 世界で観測を射影する。
  action finishWithSameChosenDiffDiscard = all {
    not(finished),
    nondet ch = 0.to(3).oneOf()
    nondet disc1 = 0.to(3).oneOf()
    nondet disc2 = 0.to(3).oneOf()
    nondet comp = Set(false, true).oneOf()
    all {
      disc1 != ch,
      disc2 != ch,
      disc1 != disc2,
      val ids = List("defeat", "reach", "capture", "elite_few")
      val nw1: World = {
        bPhase: "GameOver", bCand0: ids[ch], bCand1: ids[disc1],
        bChosen: ids[ch], bDiscarded: ids[disc1],
        bCompleted: comp, bVpBonus: if (comp) 12 else 0,
      }
      val nw2: World = {
        bPhase: "GameOver", bCand0: ids[ch], bCand1: ids[disc2],
        bChosen: ids[ch], bDiscarded: ids[disc2],
        bCompleted: comp, bVpBonus: if (comp) 12 else 0,
      }
      all {
        finished' = true,
        stepPhase' = "FinishedSameChosenDiffDiscard",
        w1' = nw1,
        w2' = nw2,
        obs1' = {
          shownPhase: "GameOver", opponentShown: true,
          opponentChosen: nw1.bChosen, opponentDiscarded: "",
          opponentCompleted: nw1.bCompleted, opponentVpBonus: nw1.bVpBonus,
        },
        obs2' = {
          shownPhase: "GameOver", opponentShown: true,
          opponentChosen: nw2.bChosen, opponentDiscarded: "",
          opponentCompleted: nw2.bCompleted, opponentVpBonus: nw2.bVpBonus,
        },
      }
    }
  }

  action idle = all {
    finished,
    finished' = finished,
    stepPhase' = stepPhase,
    w1' = w1,
    w2' = w2,
    obs1' = obs1,
    obs2' = obs2,
  }

  action step = any {
    finishWithSameChosenDiffDiscard,
    idle,
  }

  val invFogNonInterferencePlaying = finished or (obs1 == obs2 and not(obs1.opponentShown))
  val invDiscardedNeverLeaksEvenAtGameOver = obs1.opponentDiscarded == "" and obs2.opponentDiscarded == ""
  val invSameChosenDiffDiscardIndistinguishable =
    stepPhase != "FinishedSameChosenDiffDiscard" or (obs1 == obs2 and obs1.opponentShown and obs1.opponentChosen == w1.bChosen)
  val allInvariants = and {
    invFogNonInterferencePlaying,
    invDiscardedNeverLeaksEvenAtGameOver,
    invSameChosenDiffDiscardIndistinguishable,
  }
}

// ===== 3. 手番終了評価（once / atGameEnd）・VP 加算・科学/経済同時達成タイブレーク =====
module f10_vp_tiebreak_machine {
  var stage: str           // "MidTurn" | "TurnEndEval" | "ConditionDropped" | "Resolved"
  var baseVpA: int         // 中世コスト戻しを含む比較用基礎 VP
  var baseVpB: int
  var timingA: str         // "once" | "atGameEnd"
  var condA: bool
  var condB: bool
  var onceReachedA: bool
  var completedA: bool
  var completedB: bool
  var objVpA: int
  var objVpB: int
  var totalVpA: int
  var totalVpB: int
  var winner: str          // "None" | "WinnerA" | "WinnerB" | "Draw"

  action init = all {
    stage' = "MidTurn",
    // A の基礎 VP を B より低く設定し、お題達成(+12)で逆転する経路と負ける経路の両方を検査。
    nondet bA = Set(20, 26, 32).oneOf()
    nondet bB = Set(26, 32).oneOf()
    nondet tA = Set("once", "atGameEnd").oneOf()
    nondet cA = Set(false, true).oneOf()
    nondet cB = Set(false, true).oneOf()
    all {
      baseVpA' = bA,
      baseVpB' = bB,
      timingA' = tA,
      condA' = cA,
      condB' = cB,
      onceReachedA' = false,
      completedA' = false,
      completedB' = false,
      objVpA' = 0,
      objVpB' = 0,
      totalVpA' = bA,
      totalVpB' = bB,
      winner' = "None",
    }
  }

  // 途中手番終了: once 型だけ達成ロックインする。
  action evalMidTurnEnd = all {
    stage == "MidTurn",
    val newOnceA = onceReachedA or (timingA == "once" and condA)
    val newCompA = if (timingA == "once" and condA) true else completedA
    val newObjA = if (newCompA) 12 else 0
    all {
      stage' = "TurnEndEval",
      baseVpA' = baseVpA,
      baseVpB' = baseVpB,
      timingA' = timingA,
      condA' = condA,
      condB' = condB,
      onceReachedA' = newOnceA,
      completedA' = newCompA,
      completedB' = completedB,
      objVpA' = newObjA,
      objVpB' = objVpB,
      totalVpA' = baseVpA + newObjA,
      totalVpB' = baseVpB + objVpB,
      winner' = "None",
    }
  }

  // 途中評価後に A の条件が崩れる（once は維持、atGameEnd は不達成）。
  action dropConditionA = all {
    stage == "TurnEndEval",
    stage' = "ConditionDropped",
    baseVpA' = baseVpA,
    baseVpB' = baseVpB,
    timingA' = timingA,
    condA' = false,
    condB' = condB,
    onceReachedA' = onceReachedA,
    completedA' = completedA,
    completedB' = completedB,
    objVpA' = objVpA,
    objVpB' = objVpB,
    totalVpA' = totalVpA,
    totalVpB' = totalVpB,
    winner' = "None",
  }

  // 科学・経済同時達成による決着（atGameEnd を評価し、お題 VP を含めた合計 VP で勝敗判定）。
  action resolveTiebreak = all {
    (stage == "TurnEndEval" or stage == "ConditionDropped"),
    val finalCompA = completedA or condA
    val finalCompB = completedB or condB
    val finalObjA = if (finalCompA) 12 else 0
    val finalObjB = if (finalCompB) 12 else 0
    val finA = baseVpA + finalObjA
    val finB = baseVpB + finalObjB
    all {
      stage' = "Resolved",
      baseVpA' = baseVpA,
      baseVpB' = baseVpB,
      timingA' = timingA,
      condA' = condA,
      condB' = condB,
      onceReachedA' = onceReachedA,
      completedA' = finalCompA,
      completedB' = finalCompB,
      objVpA' = finalObjA,
      objVpB' = finalObjB,
      totalVpA' = finA,
      totalVpB' = finB,
      winner' = if (finA > finB) "WinnerA" else if (finB > finA) "WinnerB" else "Draw",
    }
  }

  action idle = all {
    stage == "Resolved",
    stage' = stage,
    baseVpA' = baseVpA,
    baseVpB' = baseVpB,
    timingA' = timingA,
    condA' = condA,
    condB' = condB,
    onceReachedA' = onceReachedA,
    completedA' = completedA,
    completedB' = completedB,
    objVpA' = objVpA,
    objVpB' = objVpB,
    totalVpA' = totalVpA,
    totalVpB' = totalVpB,
    winner' = winner,
  }

  action step = any {
    evalMidTurnEnd,
    dropConditionA,
    resolveTiebreak,
    idle,
  }

  val invAwardedMatchesCompleted =
    (objVpA == (if (completedA) 12 else 0)) and (objVpB == (if (completedB) 12 else 0))
  val invVpTotalIncludesObjective =
    (totalVpA == baseVpA + objVpA) and (totalVpB == baseVpB + objVpB)
  val invOncePersistsAfterDrop =
    not(onceReachedA) or (completedA and objVpA == 12)
  val invTiebreakMatchesSpec =
    stage != "Resolved" or (winner == (if (totalVpA > totalVpB) "WinnerA" else if (totalVpB > totalVpA) "WinnerB" else "Draw"))
  val invAtGameEndNotLockedEarly =
    (stage == "Resolved") or (timingA != "atGameEnd") or not(completedA)
  val allInvariants = and {
    invAwardedMatchesCompleted,
    invVpTotalIncludesObjective,
    invOncePersistsAfterDrop,
    invTiebreakMatchesSpec,
    invAtGameEndNotLockedEarly,
  }
}

// ===== テスト（quint test） =====
// エイリアス付き import（as c）は TLC の TLA+ 展開で未初期化変数を生むため、各マシンをエイリアスなしで分割する。
module f10_tests_choice {
  import f10_choice_machine.*
  run choiceRejectAndPickTest = {
    init
      .then(endTurn) // T2 B -> T3 A draw
      .then(all { assert(phase == "ObjectiveChoice"), assert(slots == 3), rejectInvalidChoice })
      .then(all { assert(lastRejected), assert(phase == "ObjectiveChoice"), choose(0) })
      .then(all { assert(drawnA), assert(chosenA != discardedA), assert(slots == 3), endTurn })
      .then(all { assert(phase == "ObjectiveChoice"), assert(active == "B"), choose(1) })
      .then(all { assert(drawnB), assert(chosenB != discardedB), assert(allInvariants), endTurn })
      .expect(turn == 4 and phase == "PlayerTurn" and drawCountA == 1 and drawCountB == 1)
  }
}

module f10_tests_fog {
  import f10_fog_machine.*
  run fogNonInterferenceTest = {
    init
      .then(all { assert(obs1 == obs2), assert(not(obs1.opponentShown)), finishWithSameChosenDiffDiscard })
      .expect(obs1 == obs2 and obs1.opponentDiscarded == "" and allInvariants)
  }
}

module f10_tests_vp {
  import f10_vp_tiebreak_machine.*
  run tiebreakContractTest = {
    init
      .then(evalMidTurnEnd)
      .then(dropConditionA)
      .then(resolveTiebreak)
      .expect(stage == "Resolved" and allInvariants)
  }
}
