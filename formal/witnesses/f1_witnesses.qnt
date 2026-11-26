// F1の到達可能性（Witness）。
//
// どれも「その事象は起きない」という否定の不変条件で、Apalacheが違反（=事象が起きる
// トレース）を見つけることが期待結果。違反しなければ、対応する性質の検査が空虚だったことになる。
//
// 判定には、枠の解決前の写し（lastPreSlot*）と解決後の盤面の差を使い、
// 要約の件数だけで到達としない。
module f1_witness_defs {
  import core_types.* from "../core_types"
  import f1_rules.* from "../f1_slot_movement"
  import f1_boards.* from "../f1_slot_movement"

  type Scene = {
    cfg: BoardConfig,
    ev: SlotOutcomeSummary,
    units: UnitId -> Unit,
    tiles: TileId -> TileState,
  }

  pure def stayedAlive(s: Scene, id: UnitId): bool = and {
    s.units.get(id).isAlive(),
    s.units.get(id).pos == s.ev.lastPreSlotUnits.get(id).pos,
  }

  pure def entered(s: Scene, id: UnitId): bool = and {
    s.units.get(id).isAlive(),
    s.units.get(id).pos != s.ev.lastPreSlotUnits.get(id).pos,
  }

  pure def died(s: Scene, id: UnitId): bool = and {
    s.ev.lastPreSlotUnits.get(id).isAlive(),
    not(s.units.get(id).isAlive()),
  }

  pure def tilesUntouched(s: Scene): bool = s.tiles.keys().forall(t => and {
    s.tiles.get(t).owner == s.ev.lastPreSlotOwners.get(t),
    s.tiles.get(t).traffic == s.ev.lastPreSlotTraffic.get(t),
  })

  // 盤面の対称写像と勢力の入れ替えで、部隊の配置・HPと領有者が自分自身に写るか。
  pure def isMirrored(cfg: BoardConfig, us: UnitId -> Unit, owners: TileId -> Owner): bool = and {
    UNIT_IDS.forall(id => {
      val other = us.get(swapUnitId(id))
      and {
        us.get(id).hp == other.hp,
        us.get(id).isAlive() implies cfg.mirror.get(us.get(id).pos) == other.pos,
      }
    }),
    cfg.graph.tiles.forall(t => owners.get(cfg.mirror.get(t)) == swapOwner(owners.get(t))),
  }

  // W-01a: 同着競合で1体だけ生き残り、係争マスへ進入する。
  pure def w01a(s: Scene): bool = and {
    s.ev.sameDestConflicts.exists(id => entered(s, id)),
    s.ev.sameDestConflicts.exists(id => died(s, id)),
  }

  // W-01b: 同着競合で双方が生き残り、出発元へ戻る。
  pure def w01b(s: Scene): bool = and {
    s.ev.sameDestConflicts != Set(),
    s.ev.sameDestConflicts.forall(id => stayedAlive(s, id)),
    tilesUntouched(s),
  }

  // 直前の枠で id が予約した行き先が t か。
  // match の結果は bool だけにする（集合を返すと、Apalacheがダミー値を混ぜることがある）。
  pure def isOrderedTo(s: Scene, id: UnitId, t: TileId): bool = PLAYERS.exists(p =>
    match s.ev.lastCommands.get(p) {
      | NoCommand => false
      | Move(m) => p == playerOf(id) and m.unit == id and m.path[m.path.length() - 1] == t
    })

  // 同着・近接で ATK を1回受けて、同じマスに残った。
  pure def struckButStayed(s: Scene, id: UnitId): bool = and {
    stayedAlive(s, id),
    s.units.get(id).hp == s.ev.lastPreSlotUnits.get(id).hp - ATK,
  }

  // #3・D-13: 空くはずのマスが空かず、追従側が近接になった。当事者は予約・位置・HPから決める。
  //   leader   追従側の行き先にいて、別のマスへの予約を持つ敵。blocker を攻撃し、反撃を受けて動けない。
  //   blocker  leader の行き先にいた追従側の味方。第1戦闘で ATK を受けて、そこに残る。
  //   follower 出発元から leader を攻撃する。撃破すれば無傷で進入し、残れば反撃を受けて出発元に残る。
  pure def failedFollow(s: Scene, follower: UnitId, leader: UnitId, blocker: UnitId): bool = {
    val before = s.ev.lastPreSlotUnits
    // 第1戦闘の反撃を受けた後の、leader の残HP。
    val leaderHp = before.get(leader).hp - ATK
    and {
      s.ev.dependentMovesFailedToMelee.contains(follower),
      playerOf(leader) != playerOf(follower),
      playerOf(blocker) == playerOf(follower),
      blocker != follower,
      before.get(follower).isAlive(),
      before.get(leader).isAlive(),
      before.get(blocker).isAlive(),
      isOrderedTo(s, follower, before.get(leader).pos),
      isOrderedTo(s, leader, before.get(blocker).pos),
      struckButStayed(s, blocker),
      leaderHp > 0,
      if (leaderHp <= ATK) and {
        died(s, leader),
        s.units.get(follower).pos == before.get(leader).pos,
        s.units.get(follower).hp == before.get(follower).hp,
      } else and {
        stayedAlive(s, leader),
        s.units.get(leader).hp == leaderHp - ATK,
        struckButStayed(s, follower),
      },
    }
  }

  // W-01c: 空くはずのマスが空かず、近接になる（#3）。
  pure def w01c(s: Scene): bool = UNIT_IDS.exists(f => UNIT_IDS.exists(l => UNIT_IDS.exists(b =>
    failedFollow(s, f, l, b))))

  // W-02: 1ターンの2枠で、同じ勢力の2部隊が別々に移動する。
  // 記録だけに頼らず、後の枠の進入は枠の前後の位置と予約で、前の枠の進入は
  // 後の枠の解決前に到達先で生きていたことで確かめる（A01-01）。
  // 前の枠の記録そのものは invMovedThisTurnIsActual がその枠の位置と照合する。
  pure def w02(s: Scene, moved: Set[SettledEntry]): bool = moved.exists(first => moved.exists(second => {
    val before = s.ev.lastPreSlotUnits
    and {
      first.slot < second.slot,
      second.slot == s.ev.slot,
      first.unit != second.unit,
      playerOf(first.unit) == playerOf(second.unit),
      // 前の枠: 出発元から動き、後の枠の解決前に到達先にいる。
      first.start != first.dst,
      before.get(first.unit).isAlive(),
      before.get(first.unit).pos == first.dst,
      s.ev.lastPreSlotActed.contains(first.unit),
      // 後の枠: 予約した到達先へ、この枠で実際に進入した。
      second.start != second.dst,
      before.get(second.unit).pos == second.start,
      entered(s, second.unit),
      s.units.get(second.unit).pos == second.dst,
      isOrderedTo(s, second.unit, second.dst),
    }
  }))

  // W-03: 中立マスを2マス移動で通過し、通過マスは中立のまま通行回数だけ増える。
  pure def w03(s: Scene): bool = s.ev.settledMoves.exists(m => and {
    m.path.length() == 2,
    entered(s, m.unit),
    s.units.get(m.unit).pos == m.dst,
    s.ev.lastPreSlotOwners.get(m.path[0]) == None,
    s.tiles.get(m.path[0]).owner == None,
    s.tiles.get(m.path[0]).traffic == s.ev.lastPreSlotTraffic.get(m.path[0]) + 1,
    s.tiles.get(m.dst).owner == Some(m.owner),
  })

  // 両勢力の命令が、対称写像で写り合うか。
  pure def isMirroredCommands(cfg: BoardConfig, cmds: PlayerId -> SlotCommand): bool =
    match cmds.get("A") {
      | NoCommand => cmds.get("B") == NoCommand
      | Move(a) => match cmds.get("B") {
        | NoCommand => false
        | Move(b) => and {
          b.unit == swapUnitId(a.unit),
          b.path.length() == a.path.length(),
          a.path.indices().forall(i => b.path[i] == cfg.mirror.get(a.path[i])),
        }
      }
    }

  pure def isSymmetricScene(s: Scene): bool = and {
    isMirrored(s.cfg, s.ev.lastPreSlotUnits, s.ev.lastPreSlotOwners),
    isMirroredCommands(s.cfg, s.ev.lastCommands),
    isMirrored(s.cfg, s.units, s.tiles.keys().mapBy(t => s.tiles.get(t).owner)),
  }

  // W-08: 対称な配置と対称な命令から、同着または正面すれ違いが起き、結果も対称になる。
  pure def w08SameDest(s: Scene): bool = and {
    s.ev.sameDestConflicts != Set(),
    isSymmetricScene(s),
  }

  pure def w08HeadOn(s: Scene): bool = and {
    s.ev.headOnConflicts != Set(),
    isSymmetricScene(s),
  }

  // W-09: 同着・すれ違いで双方が消滅し、全マスの領有と通行回数が変わらない。
  pure def w09(s: Scene): bool = and {
    PLAYERS.forall(p => s.ev.mutualKills.exists(id => playerOf(id) == p and died(s, id))),
    s.ev.mutualKills.forall(id => s.ev.lastPreSlotUnits.get(id).hp <= ATK),
    tilesUntouched(s),
  }

  // W-D11: 競合の勝者が、行き先の第三の部隊のために出発元へ残る。
  pure def wD11(s: Scene): bool = and {
    s.ev.d11BlockedCount > 0,
    s.ev.headOnConflicts.exists(w => stayedAlive(s, w)),
    s.ev.headOnConflicts.exists(l => died(s, l)),
    tilesUntouched(s),
  }

  // W-D13: 先行側がHP4から第1戦闘の反撃で残HP2になり、同じ枠の第2戦闘で消滅する。
  // 攻撃力2なので、1回の戦闘のダメージだけではHP4から消滅しない。
  pure def wD13(s: Scene): bool = and {
    s.ev.d13SecondCombatOccurred,
    UNIT_IDS.exists(f => UNIT_IDS.exists(l => UNIT_IDS.exists(b => and {
      s.ev.lastPreSlotUnits.get(l).hp == INITIAL_HP,
      died(s, l),
      entered(s, f),
      failedFollow(s, f, l, b),
    }))),
  }
}

// 主設定（7マスの一列）。
module f1_witnesses {
  import core_types.* from "../core_types"
  import f1_rules.* from "../f1_slot_movement"
  import f1_boards.* from "../f1_slot_movement"
  import f1_test_helpers.* from "../f1_slot_movement"
  import f1_witness_defs.*
  import f1_machine(BOARD = LINE7, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS).* from "../f1_slot_movement"

  val scene: Scene = { cfg: BOARD, ev: lastStepEvents, units: units, tiles: tiles }

  val not_W01_sameDestEntry = not(w01a(scene))
  val not_W01_pushback = not(w01b(scene))

  val not_W02_twoUnitsInTurn = not(w02(scene, movedThisTurn))

  val not_W03_passThroughNonCapture = not(w03(scene))
  val not_W08_symmetricConflict = not(w08SameDest(scene) or w08HeadOn(scene))
  // 片方の事象だけで到達とみなさないための、同着だけ・正面すれ違いだけの版。
  val not_W08_symmetricSameDest = not(w08SameDest(scene))
  val not_W08_symmetricHeadOn = not(w08HeadOn(scene))
  val not_W09_mutualKill = not(w09(scene))

  // W-11: 首都陥落で決着した後、さらに1ステップ進めても決着時の写しと同じ。
  // 写しは枠番号・予約・フェーズも含む（R1-02）。
  val not_W11_finishedFrozen = not(and {
    status == Finished,
    phase == GameOver,
    slot == 0,
    plots == EMPTY_PLOTS,
    winner == WinnerA or winner == WinnerB,
    postFinishSteps == 1,
    frozen == Set(currentSnapshot),
  })

  val not_W_D11_thirdUnitBlocksWinner = not(wD11(scene))

  // ===== 述語の run テスト（A01-01） =====

  pure val FORGED_ENTRIES: Set[SettledEntry] =
    Set({ slot: 1, unit: "A1", start: 2, dst: 3 }, { slot: 2, unit: "A0", start: 1, dst: 2 })

  // 別々の枠で A1・A0 が進入すれば成立する。1部隊だけ、同じ枠、別の勢力では成立しない。
  run w02ActualEntriesTest =
    init
      .then(plotWith(plan([go("A1", [3]), go("A0", [2])], [NoCommand, NoCommand])))
      .then(ResolveSlot)
      .expect(not(w02(scene, movedThisTurn)))
      .then(ResolveSlot)
      .expect(and {
        w02(scene, movedThisTurn),
        not(not_W02_twoUnitsInTurn),
        not(w02(scene, movedThisTurn.filter(m => m.slot == 2))),
        not(w02(scene, movedThisTurn.map(m => { ...m, slot: 2 }))),
        not(w02(scene, movedThisTurn.map(m => if (m.slot == 1) { ...m, unit: "B1" } else m))),
        // 枠1の記録の到達先・出発元が、実際の位置と合わない。
        not(w02(scene, movedThisTurn.map(m => if (m.slot == 1) { ...m, dst: 4 } else m))),
        not(w02(scene, movedThisTurn.map(m => if (m.slot == 1) { ...m, start: m.dst } else m))),
        // 枠2の記録が、実際の位置と合わない。
        not(w02(scene, movedThisTurn.map(m => if (m.slot == 2) { ...m, start: 5 } else m))),
        not(w02(scene, movedThisTurn.map(m => if (m.slot == 2) { ...m, dst: 1 } else m))),
      })

  // 枠1の同着で押し戻された終状態（W-01b）では、記録を差し替えても成立しない。
  run w02ForgedPushbackTest =
    init
      .then(plotWith(slot1(go("A1", [3]), go("B1", [3]))))
      .then(ResolveSlot)
      .expect(and {
        w01b(scene),
        movedThisTurn == Set(),
        not(w02(scene, FORGED_ENTRIES)),
      })

  // 2枠とも押し戻されたターンでも、記録を差し替えても成立しない。
  run w02ForgedTwoPushbacksTest =
    init
      .then(plotWith(plan([go("A1", [3]), go("A0", [2, 3])], [go("B1", [3]), go("B0", [4, 3])])))
      .then(ResolveSlot)
      .then(ResolveSlot)
      .expect(and {
        movedThisTurn == Set(),
        not(w02(scene, FORGED_ENTRIES)),
      })

  // 1部隊だけが進入したターンで、もう1部隊の記録を足しても成立しない。
  run w02ForgedSecondEntryTest =
    init
      .then(plotWith(plan([go("A1", [3]), NoCommand], [NoCommand, NoCommand])))
      .then(ResolveSlot)
      .then(ResolveSlot)
      .expect(and {
        movedThisTurn == Set({ slot: 1, unit: "A1", start: 2, dst: 3 }),
        not(w02(scene, FORGED_ENTRIES)),
      })

  // ===== 過去の枠の偽の記録（R1-01） =====

  // A01-reaudit1 の反例: 枠1で A1・B1 が3へ同着して押し戻し、枠2は A0 だけが 1→2→3 へ進入する。
  pure val R101_PLOTS = plan([go("A1", [3]), go("A0", [2, 3])], [go("B1", [3]), NoCommand])
  pure val R101_FORGED: SettledEntry = { slot: 1, unit: "A1", start: 3, dst: 2 }
  pure val R101_EXPECTED: HistoryExpectation = {
    pre: true,
    moved: Set({ slot: 2, unit: "A0", start: 1, dst: 3 }),
    units: placed((3, 4), (2, 2), (5, 4), (4, 2)),
  }

  // 実際の遷移では W-02 は成立しない。
  run w02PastEntryActualTest =
    init.then(plotWith(R101_PLOTS)).then(ResolveSlot).expect(historyExpectation == R101_EXPECTED)
      .then(ResolveSlot)
      .expect(and {
        not(w02(scene, movedThisTurn)),
        not_W02_twoUnitsInTurn,
        historyStepOk(R101_EXPECTED, movedThisTurn, units),
      })

  // 枠2で枠1の偽の進入を足すと、単一状態の検査と述語 w02 は通ってしまうが、遷移の検査が拒否する。
  run w02PastEntryForgedTest =
    init.then(plotWith(R101_PLOTS)).then(ResolveSlot).expect(historyExpectation == R101_EXPECTED)
      .then(resolveSlotForging(Set(R101_FORGED)))
      .expect(and {
        invMovedThisTurnIsActual,
        w02(scene, movedThisTurn),
        not(not_W02_twoUnitsInTurn),
        not(historyStepOk(R101_EXPECTED, movedThisTurn, units)),
      })

  // ===== 決着後の凍結の負例（R1-02） =====

  // 枠1で A0 が B の首都5へ進入して決着する。初期化を含むアクションを定義すると TLC へ変換できない
  // （QNT409）ので、run ごとに展開する。
  pure val FINISH_UNITS = placed((4, 4), (2, 4), GONE, GONE)
  pure val FINISH_PLOTS = plan([go("A0", [5]), go("A1", [3])], [NoCommand, NoCommand])

  run w11FrozenTest =
    initWith(FINISH_UNITS, tilesFor(BOARD, FINISH_UNITS)).then(plotWith(FINISH_PLOTS)).then(ResolveSlot)
      .then(stayFinished)
      .expect(not(not_W11_finishedFrozen))

  run w11SlotMutationTest =
    initWith(FINISH_UNITS, tilesFor(BOARD, FINISH_UNITS)).then(plotWith(FINISH_PLOTS)).then(ResolveSlot)
      .then(stayFinishedUnchecked(GameOver, 1, EMPTY_PLOTS))
      .expect(not_W11_finishedFrozen)

  run w11PlotsMutationTest =
    initWith(FINISH_UNITS, tilesFor(BOARD, FINISH_UNITS)).then(plotWith(FINISH_PLOTS)).then(ResolveSlot)
      .then(stayFinishedUnchecked(GameOver, 0, plan([go("A1", [3]), NoCommand], [NoCommand, NoCommand])))
      .expect(not_W11_finishedFrozen)

  run w11PhaseMutationTest =
    initWith(FINISH_UNITS, tilesFor(BOARD, FINISH_UNITS)).then(plotWith(FINISH_PLOTS)).then(ResolveSlot)
      .then(stayFinishedUnchecked(Plotting, 0, EMPTY_PLOTS))
      .expect(not_W11_finishedFrozen)
}

// 副設定（2×4）。
module f1_witnesses_2x4 {
  import core_types.* from "../core_types"
  import f1_rules.* from "../f1_slot_movement"
  import f1_boards.* from "../f1_slot_movement"
  import f1_test_helpers.* from "../f1_slot_movement"
  import f1_witness_defs.*
  import f1_machine(BOARD = BOARD_2X4, MAX_TURNS = 2, PLOTTABLE = UNIT_IDS).* from "../f1_slot_movement"

  val scene: Scene = { cfg: BOARD, ev: lastStepEvents, units: units, tiles: tiles }

  val not_W01_dependentFailed = not(w01c(scene))
  val not_W_D13_secondCombatReducedHp = not(wD13(scene))

  // ===== 述語の run テスト（A01-03） =====

  pure val CHAIN_UNITS = placed((6, 4), (1, 4), (4, 4), (5, 4))

  // B1 は A0 を攻撃して反撃を受け（HP4→2）、空かなかった5で A1 の攻撃を受けて消滅する（HP2→0）。
  // 初期化を含むので action ではなく run にする（action だと TLC へ変換できない。QNT409）。
  run chain = initWith(CHAIN_UNITS, tilesFor(BOARD_2X4, CHAIN_UNITS))
    .then(plotWith(slot1(go("A1", [5]), go("B1", [6]))))
    .then(ResolveSlot)

  def withUnit(id: UnitId, u: Unit): Scene = { ...scene, units: scene.units.set(id, u) }
  def withPre(id: UnitId, u: Unit): Scene =
    { ...scene, ev: { ...scene.ev, lastPreSlotUnits: scene.ev.lastPreSlotUnits.set(id, u) } }
  def withCommand(p: PlayerId, c: SlotCommand): Scene =
    { ...scene, ev: { ...scene.ev, lastCommands: scene.ev.lastCommands.set(p, c) } }
  pure def neither(s: Scene): bool = not(w01c(s)) and not(wD13(s))

  run chainIsWitnessTest =
    chain.expect(w01c(scene) and wD13(scene))

  run chainFirstCombatNegativeTest =
    chain.expect(and {
      // 第1戦闘の相手が無傷、消滅、別のマスへ移動、行き先にいない。
      neither(withUnit("A0", unitAt("A0", 6, 4))),
      neither(withUnit("A0", deadUnit("A0"))),
      neither(withUnit("A0", unitAt("A0", 2, 2))),
      neither(withPre("A0", unitAt("A0", 3, 4))),
      // 先行側に予約がない、別の部隊の予約、行き先が空。
      neither(withCommand("B", NoCommand)),
      neither(withCommand("B", go("B0", [0]))),
      neither(withCommand("B", go("B1", [2]))),
    })

  run chainSecondCombatNegativeTest =
    chain.expect(and {
      // 先行側が残った、行き先へ出た。追従側が出発元に残った、反撃を受けた、別のマスにいる。
      neither(withUnit("B1", unitAt("B1", 5, 2))),
      neither(withUnit("B1", unitAt("B1", 2, 2))),
      neither(withUnit("A1", unitAt("A1", 1, 4))),
      neither(withUnit("A1", unitAt("A1", 5, 2))),
      neither(withUnit("A1", unitAt("A1", 2, 4))),
      // 追従側の行き先が先行側の出発元でない、別の部隊の予約、要約に追従側がいない。
      neither(withCommand("A", go("A1", [2]))),
      neither(withCommand("A", go("A0", [5]))),
      neither({ ...scene, ev: { ...scene.ev, dependentMovesFailedToMelee: Set() } }),
    })

  // W-D13 は、先行側がHP4から始まることと、第2戦闘の要約も求める。
  run chainD13OnlyNegativeTest =
    chain.expect(and {
      not(wD13(withPre("B1", unitAt("B1", 5, 2)))),
      not(wD13(withPre("B1", unitAt("B1", 5, 6)))),
      not(wD13({ ...scene, ev: { ...scene.ev, d13SecondCombatOccurred: false } })),
    })
}
