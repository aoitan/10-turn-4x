// M5a F6（ハイブリッド霧・観測射影・情報漏洩ゼロ、BOARD_2X6_F5）の到達可能性（Witness）6本。
//
// どれも「その事象は起きない」という否定の不変条件で、TLC が違反（=事象が起きるトレース）を見つけることが期待結果
// （ADR-M3-01 と同じ方式: Apalache で TLA+ へ変換し、tlc2.TLC -dumpTrace json で最短反例を得る。F6 は BFS を含むので
// Apalache の有界 SMT 検査は使わない）。違反しなければ、対応する性質の検査が空虚だったことになる。
//
// Quint 側の判定は、霧の履歴（history、TRACK_HISTORY = true の F6History）と霧の1次変数を使う。生成した反例 ITF は
// scripts/f6-hybrid-fog-witness.mjs が、補助変数（lastAction・frozen・history）を使わずに、観測18項目と霧の1次変数
// （explored・snapshots・observation）から独立に確かめる（コアの遷移は F5 のチェッカーで分類し、霧は同期規則で計算し直して比べる）。
// どのインスタンスも TS コアと比べるので、通行回数は頭打ちしない（TRAFFIC_CAP = NO_TRAFFIC_CAP）。
//
// ガイド付き step（stepW01 など、ADR-M4a-01 と同じ）: 機械の step と同じ action を、nondet の値域だけ絞って並べた遷移で最短反例を探す
// （scripts/m5a-checks.mjs で --step に渡す）。step の部分関係なので、見つかった反例は元のモデルでも到達可能。

// W6-01〜W6-05: 3ターン・A1 と B1 を操作・全4技術（両勢力が解禁可）・両勢力の追加研究（ファンブルなし）・徴兵なし・会心なし・霧あり。
module f6_witnesses_fog {
  import f5_types.* from "../f5_tech_ranged"
  import f5_rules.* from "../f5_tech_ranged"
  import f6_types.* from "../f6_hybrid_fog"
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = NoBug,
  ).* from "../f6_hybrid_fog"

  // W6-01: 移動で新しく晴れた通過マスの周囲が未探索のまま残り（通過中は開かない）、その勢力の手番終了でそのマスが初めて探索済みになる。
  val w01 = history.endRevealed != Set()

  // W6-02: Visible から外れた（再暗転した）マスで、敵の変化（占領など）がスナップショットに漏れずに旧値のまま残り、
  // 自軍が再び見た時点で最新へ更新される。
  val w02 = history.refreshed != Set()

  // W6-03: 1歩外の視認で未探索マスの上の敵部隊を見て、見えている敵部隊を長距離攻撃し、敵部隊が生きたまま見えなくなる。
  val w03 = PLAYERS.exists(p => and {
    history.seenOnUnexplored.contains(p), history.rangedSeen.contains(p), history.lostSight.contains(p),
  })

  // W6-04: 相手の追加研究と技術の解禁（資金・科学・技術・首都の自動防衛の変化）の間、相手の経済が秘匿されたまま観測が1ビットも変わらない。
  val w04 = PLAYERS.exists(p => and { history.researchHidden.contains(p), history.unlockHidden.contains(p) })

  // W6-05: 首都陥落か科学勝利で決着した瞬間に、両勢力の観測で全マスが Visible、両勢力の経済と VP が公開される。
  val w05 = and {
    status == Finished,
    victoryReason == CapitalFall or victoryReason == ScienceVictory,
    PLAYERS.forall(p => and {
      G.tiles.forall(t => observation.get(p).tiles.get(t).visibility == Visible),
      PLAYERS.forall(q => observation.get(p).economy.get(q).shown),
      observation.get(p).vp == vpBreakdown,
    }),
  }

  // ガイド付き step（機械の action の部分関係）。W6-01・W6-02 は移動と手番終了、W6-03 は戦闘技術の解禁・移動・長距離攻撃・手番終了、
  // W6-04・W6-05 は解禁・追加研究・手番終了だけ。
  action stepW01 = any { StepMove, EndPlayerTurn }
  action stepW02 = any { StepMove, EndPlayerTurn }
  action stepW03 = any { unlockWith("Combat"), StepMove, RangedAttack, EndPlayerTurn }
  action stepW04 = any { UnlockTech, AdditionalResearch, EndPlayerTurn }
  action stepW05 = any { UnlockTech, AdditionalResearch, EndPlayerTurn }

  val not_W6_01_passThenEndReveal = not(w01)
  val not_W6_02_redarkenStaleRefresh = not(w02)
  val not_W6_03_unitSightRanged = not(w03)
  val not_W6_04_hiddenEconomy = not(w04)
  val not_W6_05_finishReveal = not(w05)

  // ===== 述語の run テスト（正例と、よく似ているが事象の起きない負例） =====

  run w01Test =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).expect(and { history.passHidden.get("A") == Set(3, 9), not(w01) })
      .then(EndPlayerTurn).expect(and { w01, allInvariants })
  // 負例: 7 は初めから見えているので、7 で止めても通過で新しく晴れるマスがない。
  run w01AlreadyVisibleNegativeTest = init.then(stepMoveWith("A1", 7)).then(EndPlayerTurn).expect(not(w01))

  run w02Test =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 8)).then(EndPlayerTurn).expect(and { history.stale.get("A").contains(8), not(w02) })
      .then(stepMoveWith("A1", 7)).then(EndPlayerTurn).expect(and { w02, allInvariants })
  // 負例: B1 が 8 を占領しない（再暗転マスが変わらない）。
  run w02NoCaptureNegativeTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(EndPlayerTurn).then(stepMoveWith("A1", 7)).then(EndPlayerTurn).expect(not(w02))

  run w03Test =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3))
      .expect(history.seenOnUnexplored.contains("A"))
      .then(EndPlayerTurn).then(rangedAttackWith("A1", 3)).expect(history.rangedSeen.contains("A"))
      .then(EndPlayerTurn).then(stepMoveWith("B1", 4)).expect(and { w03, allInvariants })
  // 負例: B1 が見える範囲に残る。
  run w03StaysNegativeTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3))
      .then(EndPlayerTurn).then(rangedAttackWith("A1", 3)).then(EndPlayerTurn).expect(not(w03))

  run w04Test =
    init.then(EndPlayerTurn).then(researchWith(false)).expect(history.researchHidden == Set("A"))
      .then(unlockWith("Combat")).expect(and { w04, tiles.get(11).defenseFacility, allInvariants })
  // 負例: 追加研究だけ（解禁なし）。
  run w04ResearchOnlyNegativeTest = init.then(EndPlayerTurn).then(researchWith(false)).expect(not(w04))

  run w05Test =
    init.then(researchWith(false)).then(unlockWith("Combat")).then(unlockWith("Navigation")).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(researchWith(false)).then(unlockWith("Medieval")).expect(and { w05, victoryReason == ScienceVictory, allInvariants })
  // 負例: 3T の VP 決着（Draw）は首都陥落・科学勝利ではない。
  run w05VpNegativeTest = init.then(6.reps(_ => EndPlayerTurn)).expect(and { status == Finished, not(w05), allInvariants })
}

// W6-06: 3ターン・A1 と B1 を操作・全4技術・両勢力の追加研究・霧なし（FOG_ENABLED = false の比較インスタンス）。
module f6_witnesses_nofog {
  import f5_types.* from "../f5_tech_ranged"
  import f5_rules.* from "../f5_tech_ranged"
  import f6_types.* from "../f6_hybrid_fog"
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F6_MODEL_CONFIG, FOG_ENABLED = false, FOG_BUG = NoBug,
  ).* from "../f6_hybrid_fog"

  // W6-06: 霧なしでは、進行中でも両勢力の観測で全マスが Visible、全生存部隊が見え、両勢力の経済が公開され、初期値から変わった
  // 経済（資金か科学）がそのまま相手の観測に載る。
  val w06 = and {
    not(FOG_ENABLED),
    status == Playing,
    PLAYERS.exists(q => treasury.get(q) != CFG.initialTreasury or science.get(q) != CFG.initialScience),
    PLAYERS.forall(p => and {
      G.tiles.forall(t => observation.get(p).tiles.get(t).visibility == Visible),
      UNIT_IDS.forall(id => isAlive(units.get(id)) implies observation.get(p).units.get(id).seen),
      PLAYERS.forall(q => observation.get(p).economy.get(q) == economyOf(treasury, science, connectedTiles, exploredRuinsCount, q)),
    }),
  }

  action stepW06 = any { AdditionalResearch, EndPlayerTurn }

  val not_W6_06_noFogBoundary = not(w06)

  run w06Test = init.expect(not(w06)).then(EndPlayerTurn).then(researchWith(false))
    .expect(and { w06, observation.get("A").economy.get("B").treasury == 0, observation.get("A").units.get("B0").seen, allInvariants })
}
