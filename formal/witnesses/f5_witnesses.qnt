// M4b F5（技術ツリー・伝播・追加研究・科学勝利・長距離攻撃・航海・内政、BOARD_2X6_F5）の到達可能性（Witness）8本。
//
// どれも「その事象は起きない」という否定の不変条件で、TLC が違反（=事象が起きるトレース）を見つけることが期待結果
// （ADR-M3-01 と同じ方式: Apalache で TLA+ へ変換し、tlc2.TLC -dumpTrace json で最短反例を得る。F5 は BFS を含むので
// Apalache の有界 SMT 検査は使わない）。違反しなければ、対応する性質の検査が空虚だったことになる。
//
// Quint 側の判定は、直近の操作の要約（lastAction、TRACK_SNAPSHOT = true）と Witness 用の履歴（history、TRACK_HISTORY = true）を使う。
// 生成した反例 ITF は scripts/f5-tech-ranged-witness.mjs が、補助変数（lastAction・frozen・history）を使わずに、連続する状態の
// 観測18項目の差から独立に確かめる。TS コアとの全ステップ照合は M4b-T03 が行う。
// どのインスタンスも TS コアと比べるので、通行回数は頭打ちしない（TRAFFIC_CAP = NO_TRAFFIC_CAP）。
//
// ガイド付き step（stepW03 など、ADR-M4a-01 と同じ）: 機械の step と同じ action を、nondet の値域だけ絞って並べた遷移で最短反例を探す
// （scripts/m4b-checks.mjs で --step に渡す）。step の部分関係なので、見つかった反例は元のモデルでも到達可能で、JS チェッカーが
// 全規則（インスタンスの全部隊・全操作）の後続と照合して各ステップを確かめる。

// W5-01・W5-02・W5-08: 3ターン・A1 と B1 を操作・戦闘技術だけ（両勢力が解禁可）・徴兵と追加研究なし・クリティカルなし。
module f5_witnesses_ranged {
  import f5_types.* from "../f5_tech_ranged"
  import f5_rules.* from "../f5_tech_ranged"
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = PLAYERS,
    UNLOCKABLE = Set("Combat"), RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP,
    ALLOW_CRIT = false, ALLOW_FUMBLE = false, CFG = F5_MODEL_CONFIG,
  ).* from "../f5_tech_ranged"

  // W5-01: 戦闘技術の解禁で首都に防衛施設が自動付与された勢力が、山越し（共通の隣接がすべて山）の距離2の長距離攻撃をする。
  val w01 = PLAYERS.exists(p => history.mountainShot.contains(p))

  // W5-02: 防衛施設のある目標への長距離攻撃で、目標が生き残り、攻撃側が長距離反撃を受ける（双方被弾）。
  val w02 = history.counterExchange

  // W5-08: 戦闘技術がないために防衛施設の建設と長距離攻撃を拒否される状態を通った勢力が、のちに長距離攻撃をし、首都以外に防衛施設を建てる。
  val w08 = PLAYERS.exists(p => and {
    history.blockedDefense.contains(p), history.blockedRanged.contains(p),
    history.defenseAfterBlock.contains(p), history.rangedAfterBlock.contains(p),
  })

  val not_W5_01_combatUnlockMountainShot = not(w01)
  val not_W5_02_rangedCounterExchange = not(w02)
  val not_W5_08_combatBlockedThenUnlocked = not(w08)

  // ===== 述語の run テスト（正例と、よく似ているが事象の起きない負例） =====

  // A が戦闘技術（首都 0 に防衛施設）→ B1 が 3 へ → 丘 1 の A1 が山 2 越しに 3 を撃つ（+1 で 3）。
  run w01Test =
    init.then(unlockWith("Combat")).expect(and { tiles.get(0).defenseFacility, history.unlockGrant == Set("A") })
      .then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).expect(and { units.get("B1").hp == 1, w01, allInvariants })
  // 負例: 森 7 から 3 を撃つ（間に陸 8 があるので山越しではない）。
  run w01NotOverMountainNegativeTest =
    init.then(unlockWith("Combat")).then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).expect(and { units.get("B1").hp == 2, not(w01), allInvariants })

  // A が戦闘技術＋1 に防衛施設 → B1 が 3 へ → B が戦闘技術を解禁して 1 の A1 を撃つ（先制1・反撃2）。
  run w02Test =
    init.then(unlockWith("Combat")).then(buildWith("A1", DefenseFacility)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(unlockWith("Combat")).then(rangedAttackWith("B1", 1))
      .expect(and { units.get("A1").hp == 3, units.get("B1").hp == 2, w02, allInvariants })
  // 負例: 防衛施設のない目標への長距離攻撃（反撃なし）。
  run w02NoDefenseNegativeTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).expect(and { lastAction.taken == 0, not(w02), allInvariants })

  // A は T1 に何もしない（防衛施設の拒否）→ T2 に B1 が距離2（長距離の拒否）→ 解禁して撃つ → T3 に 1 へ防衛施設。
  run w08Test =
    init.then(EndPlayerTurn).expect(history.blockedDefense == Set("A"))
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(unlockWith("Combat")).expect(history.blockedRanged.contains("A"))
      .then(rangedAttackWith("A1", 3)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(buildWith("A1", DefenseFacility)).expect(and { w08, allInvariants })
  // 負例: 先に解禁したので長距離の拒否を通らない。
  run w08UnlockedFirstNegativeTest =
    init.then(unlockWith("Combat")).then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .then(rangedAttackWith("A1", 3)).then(EndPlayerTurn).then(EndPlayerTurn).then(buildWith("A1", DefenseFacility))
      .expect(and { history.defenseAfterBlock.contains("A"), not(history.blockedRanged.contains("A")), not(w08), allInvariants })
}

// W5-03〜W5-07: 3ターン・A0 と A1 を操作・全4技術（両勢力が解禁可）・両勢力の追加研究（通常／ファンブル）・徴兵なし・クリティカルなし。
module f5_witnesses_tech {
  import f5_types.* from "../f5_tech_ranged"
  import f5_rules.* from "../f5_tech_ranged"
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = Set("A0", "A1"), RECRUITERS = Set(), UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = true, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = true, CFG = F5_MODEL_CONFIG,
  ).* from "../f5_tech_ranged"

  // W5-03: 航海技術を持つ勢力の部隊が海へ入り、海マスが累計2回の通行で航路（hasRoad）になる（海は非領有のまま）。
  val w03 = SEAS.exists(t => and { tiles.get(t).hasRoad, tiles.get(t).owner == None, PLAYERS.exists(p => techs.get(p).contains("Navigation")) })

  // W5-04: 内政技術を持つ勢力の手番終了で、安定生産のマスに経済施設と科学施設がある（どちらも +1 が乗る）。
  val w04 = and {
    afterEnd,
    techs.get(la.player).contains("Domestic"),
    stableOf(la).exists(t => tiles.get(t).economicFacility),
    stableOf(la).exists(t => tiles.get(t).scienceFacility),
  }

  // W5-05: 戦闘技術が世界初解禁から2ターン後の相手の手番開始で伝播し、相手の首都に防衛施設が自動付与される。
  val w05 = and { afterEnd, status == Playing, la.spread.contains("Combat"), la.capitalDefenseGranted }

  // W5-06: 追加研究の通常成功とファンブル（半減）の両方が起きる。
  val w06 = and { history.researchNormal, history.researchFumble }

  // W5-07: 先行2系統 → 中世技術の解禁で即時に ScienceVictory。
  val w07 = and { status == Finished, victoryReason == ScienceVictory }

  // ガイド付き step（機械の action の部分関係）。W5-03 は A の移動と航海の解禁、W5-04 は A の経済・科学施設の建設と内政の解禁、
  // W5-05 は A の戦闘技術の解禁と手番終了、W5-06・W5-07 は解禁・追加研究・手番終了だけ。
  action stepW03 = any { StepMove, unlockWith("Navigation"), EndPlayerTurn }
  action stepW04 = any { buildWith("A0", ScienceFacility), buildWith("A1", EconomicFacility), buildWith("A0", EconomicFacility), buildWith("A1", ScienceFacility), unlockWith("Domestic"), EndPlayerTurn }
  action stepW05 = any { all { activePlayer == "A", unlockWith("Combat") }, EndPlayerTurn }
  action stepW06 = any { AdditionalResearch, EndPlayerTurn }
  action stepW07 = any { UnlockTech, AdditionalResearch, EndPlayerTurn }

  val not_W5_03_navigationSeaRoute = not(w03)
  val not_W5_04_domesticFacilityBonus = not(w04)
  val not_W5_05_combatSpreadCapitalDefense = not(w05)
  val not_W5_06_researchNormalAndFumble = not(w06)
  val not_W5_07_medievalScienceVictory = not(w07)

  // ===== 述語の run テスト =====

  run w03Test =
    init.then(unlockWith("Navigation")).then(stepMoveWith("A0", 6)).expect(not(w03))
      .then(stepMoveWith("A0", 7)).then(stepMoveWith("A1", 0)).then(stepMoveWith("A1", 6))
      .expect(and { tiles.get(6).traffic == 2, w03, allInvariants })
  // 負例: 航海技術なしでは海へ入れない。
  run w03NoNavigationNegativeTest = init.then(stepMoveWith("A0", 6).fail())

  run w04Test =
    init.then(buildWith("A1", EconomicFacility)).then(unlockWith("Domestic")).then(EndPlayerTurn).expect(not(w04))
      .then(EndPlayerTurn).then(buildWith("A0", ScienceFacility)).then(EndPlayerTurn)
      .expect(and { w04, treasury.get("A") == 14, science.get("A") == 9, allInvariants })
  // 負例: 内政技術なしの施設（+1 なし）。
  run w04NoDomesticNegativeTest =
    init.then(buildWith("A1", EconomicFacility)).then(EndPlayerTurn).then(EndPlayerTurn).then(buildWith("A0", ScienceFacility)).then(EndPlayerTurn)
      .expect(and { not(w04), treasury.get("A") == 8 - 4 + 8, science.get("A") == 3 + 3 + 5, allInvariants })

  run w05Test =
    init.then(unlockWith("Combat")).then(4.reps(_ => EndPlayerTurn)).expect(and { not(w05), techs.get("B") == Set() })
      .then(EndPlayerTurn).expect(and { w05, tiles.get(11).defenseFacility, allInvariants })
  // 負例: 航海技術の伝播（首都の自動防衛なし）。
  run w05NavigationNegativeTest =
    init.then(unlockWith("Navigation")).then(5.reps(_ => EndPlayerTurn))
      .expect(and { la.spread == Set("Navigation"), not(w05), allInvariants })

  run w06Test =
    init.then(researchWith(false)).expect(not(w06)).then(EndPlayerTurn).then(EndPlayerTurn).then(researchWith(true))
      .expect(and { w06, science.get("A") == 12, allInvariants })
  run w06NormalOnlyNegativeTest = init.then(researchWith(false)).then(EndPlayerTurn).then(EndPlayerTurn).then(researchWith(false)).expect(not(w06))

  run w07Test =
    init.then(researchWith(false)).then(unlockWith("Combat")).then(unlockWith("Navigation")).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(researchWith(false)).then(unlockWith("Medieval")).expect(and { w07, winner == WinnerA, allInvariants })
  // 負例: 先行1系統では中世を解禁できない。
  run w07OnePrereqNegativeTest = init.then(researchWith(false)).then(unlockWith("Combat")).then(unlockWith("Medieval").fail())
}
