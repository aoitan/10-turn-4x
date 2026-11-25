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

  // W-01c: 空くはずのマスが空かず、近接になる（#3）。
  pure def w01c(s: Scene): bool = s.ev.dependentMovesFailedToMelee != Set()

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

  // W-D13: 追従側の攻撃を受けた部隊が、HP4から同じ枠の2回の戦闘で消滅する。
  // 攻撃力2なので、1回の戦闘のダメージだけではHP4から消滅しない。
  pure def wD13(s: Scene): bool = and {
    s.ev.d13SecondCombatOccurred,
    s.ev.dependentMovesFailedToMelee.exists(f => entered(s, f)),
    UNIT_IDS.exists(id => died(s, id) and s.ev.lastPreSlotUnits.get(id).hp == INITIAL_HP),
  }
}

// 主設定（7マスの一列）。
module f1_witnesses {
  import core_types.* from "../core_types"
  import f1_rules.* from "../f1_slot_movement"
  import f1_boards.* from "../f1_slot_movement"
  import f1_witness_defs.*
  import f1_machine(BOARD = LINE7, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS).* from "../f1_slot_movement"

  val scene: Scene = { cfg: BOARD, ev: lastStepEvents, units: units, tiles: tiles }

  val not_W01_sameDestEntry = not(w01a(scene))
  val not_W01_pushback = not(w01b(scene))

  // W-02: 1ターンの2枠で、同じ勢力の2部隊が別々に移動する。
  val not_W02_twoUnitsInTurn = not(PLAYERS.exists(p =>
    UNIT_IDS.filter(id => playerOf(id) == p).subseteq(movedThisTurn)))

  val not_W03_passThroughNonCapture = not(w03(scene))
  val not_W08_symmetricConflict = not(w08SameDest(scene) or w08HeadOn(scene))
  // 片方の事象だけで到達とみなさないための、同着だけ・正面すれ違いだけの版。
  val not_W08_symmetricSameDest = not(w08SameDest(scene))
  val not_W08_symmetricHeadOn = not(w08HeadOn(scene))
  val not_W09_mutualKill = not(w09(scene))

  // W-11: 首都陥落で決着した後、さらに1ステップ進めても決着時の写しと同じ。
  val not_W11_finishedFrozen = not(and {
    status == Finished,
    winner == WinnerA or winner == WinnerB,
    postFinishSteps == 1,
    frozen == Set({ turn: turn, units: units, tiles: tiles, acted: actedThisTurn, winner: winner }),
  })

  val not_W_D11_thirdUnitBlocksWinner = not(wD11(scene))
}

// 副設定（2×4）。
module f1_witnesses_2x4 {
  import core_types.* from "../core_types"
  import f1_rules.* from "../f1_slot_movement"
  import f1_boards.* from "../f1_slot_movement"
  import f1_witness_defs.*
  import f1_machine(BOARD = BOARD_2X4, MAX_TURNS = 2, PLOTTABLE = UNIT_IDS).* from "../f1_slot_movement"

  val scene: Scene = { cfg: BOARD, ev: lastStepEvents, units: units, tiles: tiles }

  val not_W01_dependentFailed = not(w01c(scene))
  val not_W_D13_secondCombatReducedHp = not(wD13(scene))
}
