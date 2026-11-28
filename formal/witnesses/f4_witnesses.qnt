// M4a F4（7地形・施設3種・徴兵・行動枠拡張・科学基礎・近接クリティカル、BOARD_2X6_F4）の到達可能性（Witness）8本。
//
// どれも「その事象は起きない」という否定の不変条件で、TLC が違反（=事象が起きるトレース）を見つけることが期待結果
// （ADR-M3-01 と同じ方式: Apalache で TLA+ へ変換し、tlc2.TLC -dumpTrace json で最短反例を得る。F4 は BFS を含むので
// Apalache の有界 SMT 検査は使わない）。違反しなければ、対応する性質の検査が空虚だったことになる。
//
// Quint 側の判定は、直近の操作の要約（lastAction、TRACK_SNAPSHOT = true）と Witness 用の履歴（history、TRACK_HISTORY = true）を使う。
// 生成した反例 ITF は scripts/f4-domestic-witness.mjs が、補助変数（lastAction・frozen・history）を使わずに、連続する状態の
// 観測16項目の差から独立に確かめる。TS コアとの全ステップ照合は M4a-T03（tests/mbt/f4-conformance.test.ts）が行う。
//
// どのインスタンスも TS コアと比べるので、通行回数は頭打ちしない（TRAFFIC_CAP = NO_TRAFFIC_CAP）。
//
// ガイド付き step（stepW01 など、ADR-M4a-01）: 深い Witness は、機械の step と同じ action を nondet の値域だけ絞って並べた遷移で
// 最短反例を探す（scripts/m4a-checks.mjs で --step に渡す）。step の部分関係なので、見つかった反例は元のモデルでも到達可能で、
// JS チェッカーが全規則（全部隊・全操作）の後続と照合して各ステップを確かめる。絞らない step では W4-01 が 7.1分（192万 distinct）、
// W4-02 が10分を超えても終わらなかった（不発の繰り返しと4ターン分の建設・移動の組み合わせのため。M4a-T01 実測）。

// W4-01・W4-03〜W4-07: 3ターン・A0・A1・A2・B1 を操作（B0 は首都 11 に留まる）・クリティカルなし。
module f4_witnesses_main {
  import f4_types.* from "../f4_domestic_combat"
  import f4_rules.* from "../f4_domestic_combat"
  import f4_machine(
    BOARD = BOARD_2X6_F4, MAX_TURNS = 3, PLOTTABLE = Set("A0", "A1", "A2", "B1"), RECRUITERS = PLAYERS,
    TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false, CFG = F4_MODEL_CONFIG,
  ).* from "../f4_domestic_combat"

  // W4-01: 手番開始から同じ丘にいる攻撃側の先制 +1（森・防衛のない目標）と、森にいる防衛側への先制 -1（丘のボーナスなし）の両方が起きる。
  val w01 = and { history.hillBonusAttack, history.forestReducedAttack }

  // W4-03: 手番終了の安定生産を得たマスに経済・科学の施設が重ねて建っている（移動前建設 D-08 で建て、資金と科学の両方を生む）。
  val w03 = and {
    afterEnd,
    stableOf(la).exists(t => and {
      tiles.get(t).economicFacility, tiles.get(t).scienceFacility, tiles.get(t).owner == Some(la.player),
    }),
  }

  // W4-04: 徴兵で出現した部隊が、その手番には行動せず（newlyRecruited）、のちの自手番で行動する。
  val w04 = history.recruitedActed

  // W4-05: 徴兵の候補マスがすべて埋まっていて不発になる（行動枠1・徴兵費不消費・資金と科学の小ボーナス）。
  val w05 = and { la.kind == RecruitAction, la.recruit == RecruitMisfired }

  // W4-06: 手番中の獲得（不発ボーナス）で閾値を越えても行動枠の上限は変わらず、その勢力の次の手番開始で上限が増える。
  val w06 = and {
    status == Playing,
    la.kind == EndPlayerTurnAction,
    history.crossSlots.get(activePlayer) > 0,
    maxSlotsThisTurn > history.crossSlots.get(activePlayer),
  }

  // W4-07: 資源マスが資金と科学を生み、探索済みの遺跡を（相手が）領有しても探索ボーナスが再発動しない。
  val w07 = and { history.resourceScience, history.ruinsRecapturedNoBonus }

  // ガイド付き step（機械の action の部分関係）。
  action stepW01 = any { StepMove, MeleeAttack, EndPlayerTurn }
  action stepW03 = any { BuildFacility, EndPlayerTurn }
  action stepW04 = any { StepMove, Recruit, EndPlayerTurn }
  action stepW06 = any { Recruit, EndPlayerTurn }
  action stepW07 = any { StepMove, EndPlayerTurn }

  val not_W4_01_terrainBuffs = not(w01)
  val not_W4_03_stackedFacilityProduction = not(w03)
  val not_W4_04_recruitThenActNextTurn = not(w04)
  val not_W4_05_recruitMisfire = not(w05)
  val not_W4_06_slotBonusFixedInTurn = not(w06)
  val not_W4_07_resourceAndRuinsOnce = not(w07)

  // ===== 述語の run テスト（正例と、よく似ているが事象の起きない負例） =====

  // A1 が丘 2、A0 が森 7 に入る → B1 が 8 に来る → A1（丘で手番開始）が 8 を攻撃（+1 で 3）→ B1 が森の A0 を攻撃（-1 で 1）。
  run w01Test =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A0", 1)).then(stepMoveWith("A0", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 9)).then(stepMoveWith("B1", 8)).then(EndPlayerTurn)
      .then(meleeAttackWith("A1", 8, false)).expect(and { units.get("B1").hp == 1, units.get("A1").hp == 2, history.hillBonusAttack, allInvariants })
      .then(EndPlayerTurn)
      .then(meleeAttackWith("B1", 7, false)).expect(and { units.get("A0").hp == 3, w01, allInvariants })
  // 負例: 丘へ移動した直後の攻撃（手番開始は丘ではない）には +1 が乗らない。
  run w01MovedOntoHillNegativeTest =
    init.then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 9)).then(stepMoveWith("B1", 8)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 2)).then(meleeAttackWith("A1", 8, false))
      .expect(and { units.get("B1").hp == 2, not(history.hillBonusAttack), not(w01), allInvariants })

  run w03Test =
    init.then(buildWith("A1", EconomicFacility)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(buildWith("A1", ScienceFacility)).then(EndPlayerTurn)
      .expect(and { w03, lastAction.stableConnected == Set(0, 1), allInvariants })
  // 負例: 施設は経済だけ（異種の重ね置きがない）。
  run w03SingleFacilityNegativeTest =
    init.then(buildWith("A1", EconomicFacility)).then(EndPlayerTurn).expect(and { afterEnd, not(w03), allInvariants })

  run w04Test =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A0", 1)).then(recruitAct)
      .expect(and { units.get("A2").pos == 0, units.get("A2").newlyRecruited, units.get("A2").mp == 0, not(w04), allInvariants })
      .then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and { not(units.get("A2").newlyRecruited), units.get("A2").mp == MOVE_LIMIT, allInvariants })
      .then(buildWith("A2", DefenseFacility)).expect(and { w04, allInvariants })
  // 負例: 徴兵した手番のうちは行動できない（同じ手番に A2 は動けない）。
  run w04SameTurnNegativeTest = init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A0", 1)).then(recruitAct).then(stepMoveWith("A2", 1).fail())

  run w05Test =
    init.then(recruitAct)
      .expect(and { w05, treasury.get("A") == 6, science.get("A") == 2, remainingSlots == 2, units.get("A2").deployed == false, allInvariants })
  // 負例: 首都が空いていれば不発ではなく徴兵（資金 -4）。
  run w05PlacedNegativeTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A0", 1)).then(recruitAct)
      .expect(and { la.recruit == RecruitPlaced, treasury.get("A") == 0, not(w05), allInvariants })

  run w06Test =
    init.then(recruitAct).expect(and { treasury.get("A") == 6, maxSlotsThisTurn == 3, history.crossSlots.get("A") == 3 })
      .then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and { activePlayer == "A", maxSlotsThisTurn == 5, remainingSlots == 5, w06, allInvariants })
  // 負例: 閾値を越えない手番を重ねても（不発なし）W4-06 にはならない。
  run w06NoCrossNegativeTest =
    init.then(EndPlayerTurn).then(EndPlayerTurn).expect(and { maxSlotsThisTurn == 4, not(w06), allInvariants })

  // A1 が遺跡 3 を探索（+4/+4）→ B1 が 4 → A1 が 3 を離れる → B1 が 3 に入って領有（探索済みなので再発動しない）。
  run w07Test =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .expect(and { tiles.get(3).ruinsExplored, exploredRuinsCount.get("A") == 1, history.resourceScience, allInvariants })
      .then(stepMoveWith("B1", 4)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .expect(and { tiles.get(3).owner == Some("B"), exploredRuinsCount == Map("A" -> 1, "B" -> 0), w07, allInvariants })
  // 負例: 初回の探索だけ（まだ誰も再領有していない）。
  run w07FirstOnlyNegativeTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .expect(and { la.ruinsExplored == Set(3), not(w07), allInvariants })
}

// W4-02: 4ターン・A1 と B1 だけを操作（防衛施設の建設→森＋防衛で最低ダメージ 1→経済施設の追加→明け渡し→占領で防衛だけ破壊）。
module f4_witnesses_facility {
  import f4_types.* from "../f4_domestic_combat"
  import f4_rules.* from "../f4_domestic_combat"
  import f4_machine(
    BOARD = BOARD_2X6_F4, MAX_TURNS = 4, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(),
    TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false, CFG = F4_MODEL_CONFIG,
  ).* from "../f4_domestic_combat"

  // W4-02: 防衛施設のマスへの先制が最低ダメージ 1 に切り上がり、のちの手番終了で防衛施設のマスが占領されて防衛だけが破壊され、
  // 同じマスの経済か科学の施設が占領側に残る。
  val w02 = and {
    history.defenseClampAttack,
    afterEnd,
    la.defenseDestroyed.exists(t => and {
      not(tiles.get(t).defenseFacility), tiles.get(t).owner == Some(la.player),
      or { tiles.get(t).economicFacility, tiles.get(t).scienceFacility },
    }),
  }

  // ガイド付き step: A1 は森 7 と丘 2 の間、B1 は 10→9→8→7 の経路だけを動き、建設は A1 の防衛・経済、攻撃は B1→7 だけに絞る
  // （どれも機械の stepMoveWith・meleeAttackWith・buildWith そのもの。絞らない場合は 5.4分・133万 distinct だった）。
  action stepW02 = any {
    stepMoveWith("A1", 7), stepMoveWith("A1", 2), stepMoveWith("B1", 9), stepMoveWith("B1", 8), stepMoveWith("B1", 7),
    meleeAttackWith("B1", 7, false), buildWith("A1", DefenseFacility), buildWith("A1", EconomicFacility), EndPlayerTurn,
  }

  val not_W4_02_defenseClampAndCaptureDestroy = not(w02)

  run w02Test =
    init.then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 9)).then(stepMoveWith("B1", 8)).then(EndPlayerTurn)
      .then(buildWith("A1", DefenseFacility)).then(EndPlayerTurn)
      .then(meleeAttackWith("B1", 7, false)).expect(and { units.get("A1").hp == 3, history.defenseClampAttack, allInvariants })
      .then(EndPlayerTurn)
      .then(buildWith("A1", EconomicFacility)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 7)).then(EndPlayerTurn)
      .expect(and {
        tiles.get(7).owner == Some("B"), not(tiles.get(7).defenseFacility), tiles.get(7).economicFacility, w02, allInvariants,
      })
  // 負例: 防衛施設のない森への攻撃は 1 だが切り上げではない（2 - 1 = 1）。
  run w02NoDefenseNegativeTest =
    init.then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 9)).then(stepMoveWith("B1", 8)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(meleeAttackWith("B1", 7, false))
      .expect(and { units.get("A1").hp == 3, not(history.defenseClampAttack), not(w02), allInvariants })
}

// W4-08: 1ターン・A1 と B1 だけを操作・クリティカルあり（ALLOW_CRIT = true）。
module f4_witnesses_crit {
  import f4_types.* from "../f4_domestic_combat"
  import f4_rules.* from "../f4_domestic_combat"
  import f4_machine(
    BOARD = BOARD_2X6_F4, MAX_TURNS = 1, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(),
    TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true, CFG = F4_MODEL_CONFIG,
  ).* from "../f4_domestic_combat"

  // W4-08: 先制がクリティカル（+1）で、防衛側が生き残って反撃したとき、反撃はクリティカルなしの ATK。
  val w08 = and { la.kind == MeleeAttackAction, la.crit, not(la.killed), la.dealt == ATK + CFG.critBonus, la.taken == ATK }

  val not_W4_08_critFirstStrikeOnly = not(w08)

  run w08Test =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 9)).then(meleeAttackWith("B1", 3, true))
      .expect(and { units.get("A1").hp == 1, units.get("B1").hp == 2, w08, allInvariants })
  // 負例: 同じ攻撃でクリティカルなし（2 ダメージ）。
  run w08NoCritNegativeTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 9)).then(meleeAttackWith("B1", 3, false))
      .expect(and { units.get("A1").hp == 2, not(w08), allInvariants })
}
