// F1: 同時プロット・2マス移動・同着・正面すれ違い・近接・空くマスへの進入・首都陥落。
//
// 1 Quintステップ = 1フェーズ遷移。S=2枠なので1ゲームターン = S+2 = 4ステップ。
//   PlotTurn → ResolveSlot（枠1） → ResolveSlot（枠2） → EndTurn
// 通行回数と道路化フラグは記録するだけで、補給・経済の効果は持たない（M3）。
//
// モジュール:
//   f1_rules          状態を持たない規則（TSエンジンの resolver に対応）
//   f1_boards         盤面の設定
//   f1_machine        状態機械と不変条件（盤面・ターン上限・予約できる部隊は const）
//   f1_board_2x4      2×4盤面のインスタンスと run テスト
//   f1_ten_turns      10ターン時間切れ（D-12）用のインスタンスと run テスト
//   f1_slot_movement  主インスタンス（7マスの一列）と run テスト

module f1_rules {
  import core_types.* from "./core_types"

  // 決定 #8・#10・#11 と道路の閾値。P0の試作パラメータ。
  pure val INITIAL_HP = 4
  pure val ATK = 2
  pure val SLOTS_PER_TURN = 2
  pure val ROAD_THRESHOLD = 2
  pure val PLAYERS: Set[PlayerId] = Set("A", "B")
  pure val UNIT_IDS: Set[UnitId] = Set("A0", "A1", "B0", "B1")
  // f1_symmetry の任意入力検査で、陸の通行回数として選ぶ安全な許容上限（規則の判定には使わない）。
  // 単一マスの到達最大値ではない。各インスタンスの到達状態が範囲に収まることは invP08_TrafficWithinRange で調べる。
  pure val P08_MAX_TRAFFIC = 12
  // 消滅した部隊の位置。同じ盤面を1つの状態にそろえるために使う。
  pure val OFF_BOARD: TileId = -1

  type Route = { start: TileId, path: List[TileId] }

  type BoardConfig = {
    graph: Graph,
    // 有効な経路の一覧。validPaths と一致することは routesMatchValidPathsTest で確認する。
    // 検査器が経路を毎回計算しないよう、値で持つ。
    routes: Set[Route],
    capitals: PlayerId -> TileId,
    territory: TileId -> Owner,
    placement: UnitId -> TileId,
    // 盤面の対称写像（Aの初期配置をBの初期配置へ写す）。
    mirror: TileId -> TileId,
  }

  // 枠の解決に必要な盤面の状態。
  type BoardState = {
    units: UnitId -> Unit,
    tiles: TileId -> TileState,
    acted: Set[UnitId],
  }

  type SlotResult = {
    units: UnitId -> Unit,
    tiles: TileId -> TileState,
    acted: Set[UnitId],
    status: GameStatus,
    winner: Winner,
    events: SlotOutcomeSummary,
  }

  pure def isAlive(u: Unit): bool = u.hp > 0

  pure def playerOf(id: UnitId): PlayerId = if (Set("A0", "A1").contains(id)) "A" else "B"

  pure val EMPTY_PLOTS: PlayerId -> List[SlotCommand] = PLAYERS.mapBy(p => [NoCommand, NoCommand])

  // 枠 slot で実際に進入した移動（R1-01）。解決の要約には頼らず、枠のコマンドと前後の盤面だけで決める:
  // 自勢力の部隊へのコマンドがあり、解決後に生存して、出発元と異なる予約の到達先にいる。
  // match の結果は bool だけにする（集合を返すと、Apalacheがダミー値を混ぜることがある）。
  pure def enteredEntries(
    slot: int, cmds: PlayerId -> SlotCommand, before: UnitId -> Unit, after: UnitId -> Unit
  ): Set[SettledEntry] =
    UNIT_IDS.filter(id => and {
      after.get(id).isAlive(),
      after.get(id).pos != before.get(id).pos,
      PLAYERS.exists(p => match cmds.get(p) {
        | NoCommand => false
        | Move(m) => and { m.unit == id, playerOf(id) == p, m.path[m.path.length() - 1] == after.get(id).pos }
      }),
    }).map(id => { slot: slot, unit: id, start: before.get(id).pos, dst: after.get(id).pos })

  // 枠の解決ではないステップの要約。写しは現在の値と同じにする。
  pure def emptyEvents(st: BoardState): SlotOutcomeSummary = {
    slot: 0,
    lastCommands: PLAYERS.mapBy(p => NoCommand),
    lastPreSlotUnits: st.units,
    lastPreSlotOwners: st.tiles.keys().mapBy(t => st.tiles.get(t).owner),
    lastPreSlotTraffic: st.tiles.keys().mapBy(t => st.tiles.get(t).traffic),
    lastPreSlotActed: st.acted,
    skippedCommands: Set(),
    sameDestConflicts: Set(),
    headOnConflicts: Set(),
    mutualKills: Set(),
    meleeCount: 0,
    dependentMovesSucceeded: Set(),
    dependentMovesFailedToMelee: Set(),
    d11BlockedCount: 0,
    d13SecondCombatOccurred: false,
    settledMoves: Set(),
  }

  // ---- 予約（プロット） ----

  // 2つの枠が同じ部隊を使わない（1部隊1ターン1コマンド原則、P-02）。
  pure def isCompatible(first: SlotCommand, second: SlotCommand): bool =
    match first {
      | NoCommand => true
      | Move(a) => match second {
        | NoCommand => true
        | Move(b) => a.unit != b.unit
      }
    }

  pure def isValidCommand(cfg: BoardConfig, us: UnitId -> Unit, p: PlayerId, cmd: SlotCommand): bool =
    match cmd {
      | NoCommand => true
      | Move(m) => UNIT_IDS.exists(id => and {
        id == m.unit,
        us.get(id).owner == p,
        us.get(id).isAlive(),
        isValidPath(cfg.graph, us.get(id).pos, m.path),
      })
    }

  // 予約の形を調べる。味方・敵の位置などの動的な条件は枠の解決時に調べる（D-02）。
  pure def isValidPlot(cfg: BoardConfig, us: UnitId -> Unit, p: PlayerId, plot: List[SlotCommand]): bool = and {
    plot.length() == SLOTS_PER_TURN,
    plot.indices().forall(i => isValidCommand(cfg, us, p, plot[i])),
    plot.indices().forall(i => plot.indices().forall(j => i < j implies isCompatible(plot[i], plot[j]))),
  }

  // 1枠に予約できるコマンドの候補。
  pure def commandOptions(cfg: BoardConfig, us: UnitId -> Unit, plottable: Set[UnitId], p: PlayerId): Set[SlotCommand] =
    tuples(plottable, cfg.routes)
      .filter(((id, r)) => and {
        us.get(id).owner == p,
        us.get(id).isAlive(),
        us.get(id).pos == r.start,
      })
      .map(((id, r)) => Move({ unit: id, path: r.path }))
      .union(Set(NoCommand))

  // ---- Phase 1: 意図の収集（枠開始時の状態だけで判定する） ----

  pure def isAt(u: Unit, t: TileId): bool = u.isAlive() and u.pos == t

  pure def isOccupied(us: UnitId -> Unit, t: TileId): bool = UNIT_IDS.exists(id => isAt(us.get(id), t))

  // 空集合なら有効。途中マスの敵（#4）はここで失効させ、競合分類に参加させない。
  pure def skipReasons(cfg: BoardConfig, st: BoardState, p: PlayerId, order: Intent): Set[SkipReason] = {
    val unit = st.units.get(order.unit)
    if (unit.owner != p) Set(NotOwnUnit)
    else if (not(unit.isAlive())) Set(UnitDead)
    else if (st.acted.contains(order.unit)) Set(AlreadyActed)
    else if (not(isValidPath(cfg.graph, order.start, order.path))) Set(InvalidPath)
    else if (UNIT_IDS.exists(id => st.units.get(id).owner == p and isAt(st.units.get(id), order.dst)))
      Set(FriendAtDestination)
    else if (order.path.length() == 2
      and UNIT_IDS.exists(id => st.units.get(id).owner != p and isAt(st.units.get(id), order.path[0])))
      Set(EnemyOnWaypoint)
    else Set()
  }

  pure def collectSlotIntents(
    cfg: BoardConfig, st: BoardState, cmds: PlayerId -> SlotCommand
  ): { intents: Set[Intent], skipped: Set[SkippedCommand], commanded: Set[UnitId] } = {
    val checked = PLAYERS.map(p => match cmds.get(p) {
      | NoCommand => Set()
      | Move(m) => {
        val order = {
          unit: m.unit,
          owner: p,
          start: st.units.get(m.unit).pos,
          path: m.path,
          dst: if (m.path.length() == 2) m.path[1] else m.path[0],
        }
        Set({ order: order, reasons: skipReasons(cfg, st, p, order) })
      }
    }).flatten()
    {
      intents: checked.filter(c => c.reasons == Set()).map(c => c.order),
      // Apalacheは反例を書き出すとき、NoCommand の枝のダミー部隊（"None"）を flatten の結果に混ぜる
      // （検査の式では含まれない）。最後に UNIT_IDS で絞ると混ざらない（A01-02）。
      skipped: checked.map(c => c.reasons.map(r => { unit: c.order.unit, reason: r })).flatten()
        .filter(s => UNIT_IDS.contains(s.unit)),
      commanded: checked.filter(c => not(c.reasons.contains(NotOwnUnit))).map(c => c.order.unit),
    }
  }

  // ---- Phase 2: 競合の分類（勢力の処理順に依存しない） ----

  type MoveKind =
    | SameDestinationConflict
    | HeadOnConflict
    | DependentMove
    | MeleeAttack
    | UncontestedMove
  type ClassifiedMove = { intent: Intent, kind: MoveKind, foes: Set[UnitId] }

  // 経路が通る向きつきの辺。
  pure def directedEdges(i: Intent): Set[(TileId, TileId)] =
    if (i.path.length() == 2) Set((i.start, i.path[0]), (i.path[0], i.path[1]))
    else Set((i.start, i.path[0]))

  // #1: 位置の交換、または同じ辺の逆向き通行。途中マスの共有だけでは競合しない。
  pure def isHeadOn(i: Intent, j: Intent): bool = or {
    i.start == j.dst and j.start == i.dst,
    directedEdges(i).exists(((a, b)) => directedEdges(j).contains((b, a))),
  }

  pure def classifyMoveConflicts(st: BoardState, intents: Set[Intent]): Set[ClassifiedMove] =
    intents.map(i => {
      val enemies = intents.filter(j => j.owner != i.owner)
      val sameDest = enemies.filter(j => j.dst == i.dst)
      val headOn = enemies.filter(j => isHeadOn(i, j))
      if (sameDest != Set())
        { intent: i, kind: SameDestinationConflict, foes: sameDest.map(j => j.unit) }
      else if (headOn != Set())
        { intent: i, kind: HeadOnConflict, foes: headOn.map(j => j.unit) }
      else if (enemies.exists(j => j.start == i.dst))
        { intent: i, kind: DependentMove, foes: Set() }
      else if (isOccupied(st.units, i.dst))
        { intent: i, kind: MeleeAttack, foes: Set() }
      else
        { intent: i, kind: UncontestedMove, foes: Set() }
    })

  // ---- Phase 3: 移動と戦闘 ----
  //
  // 部隊ごとの写像は、名前つきの定義と明示的な Map で組み立てる。
  // - mapBy だと、TLCが参照のたびに計算し直す。
  // - ラムダを受け取る共通の演算子にまとめると、Quint 0.34.0 のシミュレータが誤る
  //   （遅延評価の val を通じて同じ演算子を入れ子に呼ぶと、引数のラムダが上書きされる）。

  pure def damaged(u: Unit, amount: int): Unit =
    { ...u, hp: if (u.hp > amount) u.hp - amount else 0 }

  // entered に含まれる部隊だけを到着マスへ動かす。
  pure def moveUnits(us: UnitId -> Unit, entered: Set[Intent]): UnitId -> Unit = {
    pure def movedUnit(id: UnitId): Unit = {
      ...us.get(id),
      pos: entered.fold(us.get(id).pos, (acc, m) => if (m.unit == id) m.dst else acc),
    }
    Map("A0" -> movedUnit("A0"), "A1" -> movedUnit("A1"), "B0" -> movedUnit("B0"), "B1" -> movedUnit("B1"))
  }

  type SettleResult = {
    units: UnitId -> Unit,
    // 近接を仕掛けた部隊と、受けた部隊。
    attackers: Set[UnitId],
    defenders: Set[UnitId],
  }

  // 行き先に敵が残っていれば近接（先制→生存時のみ反撃）、空いていれば進入する。
  // 近接で撃破したときも進入する。敵は渡された盤面 us の残HPで戦う（D-13）。
  // 1マス1部隊（P-01）・1勢力1枠1コマンドなので、1つの部隊が1回の settle で受ける攻撃は高々1回。
  pure def settle(us: UnitId -> Unit, movers: Set[Intent]): SettleResult = {
    val targeted = UNIT_IDS.filter(id => movers.exists(m =>
      m.owner != us.get(id).owner and isAt(us.get(id), m.dst)))
    pure def struckUnit(id: UnitId): Unit = {
      damaged(us.get(id), if (targeted.contains(id)) ATK else 0)
    }
    val struck = Map("A0" -> struckUnit("A0"), "A1" -> struckUnit("A1"), "B0" -> struckUnit("B0"), "B1" -> struckUnit("B1"))
    val attackers = movers.filter(m => targeted.exists(id =>
      us.get(id).owner != m.owner and us.get(id).pos == m.dst))
    pure def counteredUnit(id: UnitId): Unit = {
      val isCountered = attackers.exists(m => m.unit == id and targeted.exists(d =>
        us.get(d).owner != m.owner and isAt(struck.get(d), m.dst)))
      damaged(struck.get(id), if (isCountered) ATK else 0)
    }
    val countered = Map("A0" -> counteredUnit("A0"), "A1" -> counteredUnit("A1"), "B0" -> counteredUnit("B0"), "B1" -> counteredUnit("B1"))
    val entered = movers.filter(m => not(isOccupied(countered, m.dst)))
    {
      units: moveUnits(countered, entered),
      attackers: attackers.map(m => m.unit),
      defenders: targeted,
    }
  }

  type CombatResult = {
    units: UnitId -> Unit,
    entered: Set[Intent],
    mutualKills: Set[UnitId],
    meleeCount: int,
    dependentSucceeded: Set[UnitId],
    dependentFailed: Set[UnitId],
    d11Blocked: Set[UnitId],
    secondCombat: bool,
  }

  pure def applyMovementAndCombat(
    st: BoardState, intents: Set[Intent], classified: Set[ClassifiedMove]
  ): CombatResult = {
    // 同着・正面すれ違い: 事前HPから同時にダメージ（防御ボーナスなし）。
    // 1勢力1枠1コマンドなので、競合の相手は1体。
    val conflicts = classified.filter(c => c.foes != Set())
    pure def clashedUnit(id: UnitId): Unit = {
      damaged(st.units.get(id), if (conflicts.exists(c => c.foes.contains(id))) ATK else 0)
    }
    val clashed = Map("A0" -> clashedUnit("A0"), "A1" -> clashedUnit("A1"), "B0" -> clashedUnit("B0"), "B1" -> clashedUnit("B1"))
    val winners = conflicts.filter(c => and {
      clashed.get(c.intent.unit).isAlive(),
      c.foes.forall(f => not(clashed.get(f).isAlive())),
    })
    // D-11: 行き先に第三の部隊が残っていれば、勝者は出発元に残る。
    val blocked = winners.filter(c => isOccupied(clashed, c.intent.dst))
    val conflictEntries = winners.filter(c => not(isOccupied(clashed, c.intent.dst))).map(c => c.intent)
    val afterConflict = moveUnits(clashed, conflictEntries)

    // 近接と無競合の移動。
    val directMoves = classified
      .filter(c => c.kind == MeleeAttack or c.kind == UncontestedMove).map(c => c.intent)
    val direct = settle(afterConflict, directMoves)

    // 空く予定のマスへの移動（#3）。相手の結果が出た盤面と残HPで解決する（D-13）。
    val dependents = classified.filter(c => c.kind == DependentMove).map(c => c.intent)
    val afterDirect = direct.units
    val follow = settle(afterDirect, dependents)
    val followUnits = follow.units

    pure def finalUnit(id: UnitId): Unit =
      if (followUnits.get(id).isAlive()) followUnits.get(id)
      else { ...followUnits.get(id), pos: OFF_BOARD }
    val finalUnits = Map("A0" -> finalUnit("A0"), "A1" -> finalUnit("A1"), "B0" -> finalUnit("B0"), "B1" -> finalUnit("B1"))
    {
      units: finalUnits,
      // 到着マスは出発元と異なる（#6）ので、到着マスにいれば進入している。
      entered: intents.filter(m => isAt(finalUnits.get(m.unit), m.dst)),
      mutualKills: conflicts.filter(c => and {
        not(clashed.get(c.intent.unit).isAlive()),
        c.foes.exists(f => not(clashed.get(f).isAlive())),
      }).map(c => c.intent.unit),
      meleeCount: direct.attackers.size() + follow.attackers.size(),
      dependentSucceeded: dependents.map(m => m.unit).filter(id => not(follow.attackers.contains(id))),
      dependentFailed: follow.attackers,
      d11Blocked: blocked.map(c => c.intent.unit),
      secondCombat: follow.defenders.exists(id =>
        direct.attackers.contains(id) or direct.defenders.contains(id)),
    }
  }

  // ---- Phase 4: 通行回数・道路化・領有 ----

  // 進入が確定した移動だけが通過マスと到着マスに加算する（#7）。領有は到着した陸だけ（P-03、C-02）。
  pure def applyInfrastructure(
    cfg: BoardConfig, tiles: TileId -> TileState, entered: Set[Intent]
  ): TileId -> TileState =
    tiles.keys().mapBy(t => {
      val old = tiles.get(t)
      val traffic = entered.fold(old.traffic, (acc, m) =>
        if (m.path[0] == t or m.dst == t) acc + 1 else acc)
      {
        owner: entered.fold(old.owner, (acc, m) =>
          if (m.dst == t and cfg.graph.terrain.get(t) == Land) Some(m.owner) else acc),
        traffic: traffic,
        hasRoad: old.hasRoad or traffic >= ROAD_THRESHOLD,
      }
    })

  // ---- Phase 7: 首都陥落 ----

  pure def checkSlotVictory(cfg: BoardConfig, tiles: TileId -> TileState): Winner = {
    val aFell = tiles.get(cfg.capitals.get("A")).owner == Some("B")
    val bFell = tiles.get(cfg.capitals.get("B")).owner == Some("A")
    if (aFell and bFell) Draw
    else if (bFell) WinnerA
    else if (aFell) WinnerB
    else NoWinner
  }

  // 1行動枠の同時解決。Phase 5（非移動）・6（補給）はP0のF1では何もしない。
  pure def resolveSlot(cfg: BoardConfig, st: BoardState, slot: int, cmds: PlayerId -> SlotCommand): SlotResult = {
    val collected = collectSlotIntents(cfg, st, cmds)
    val intents = collected.intents
    val classified = classifyMoveConflicts(st, intents)
    val combat = applyMovementAndCombat(st, intents, classified)
    val entered = combat.entered
    val tilesAfter = applyInfrastructure(cfg, st.tiles, entered)
    val winnerAfter = checkSlotVictory(cfg, tilesAfter)
    {
      units: combat.units,
      tiles: tilesAfter,
      // 失効したコマンドも1回の行動として数える。
      acted: st.acted.union(collected.commanded),
      status: if (winnerAfter == NoWinner) Playing else Finished,
      winner: winnerAfter,
      events: {
        ...emptyEvents(st),
        slot: slot,
        lastCommands: cmds,
        skippedCommands: collected.skipped,
        sameDestConflicts: classified.filter(c => c.kind == SameDestinationConflict).map(c => c.intent.unit),
        headOnConflicts: classified.filter(c => c.kind == HeadOnConflict).map(c => c.intent.unit),
        mutualKills: combat.mutualKills,
        meleeCount: combat.meleeCount,
        dependentMovesSucceeded: combat.dependentSucceeded,
        dependentMovesFailedToMelee: combat.dependentFailed,
        d11BlockedCount: combat.d11Blocked.size(),
        d13SecondCombatOccurred: combat.secondCombat,
        settledMoves: entered,
      },
    }
  }

  // ---- 勢力の入れ替え（P-08） ----
  // 盤面の位置は変えず、A と B の呼び名・首都・勝者だけを入れ替える。

  pure def swapPlayer(p: PlayerId): PlayerId = if (p == "A") "B" else "A"

  pure def swapUnitId(id: UnitId): UnitId =
    if (id == "A0") "B0" else if (id == "A1") "B1" else if (id == "B0") "A0" else "A1"

  pure def swapOwner(o: Owner): Owner = match o {
    | None => None
    | Some(p) => Some(swapPlayer(p))
  }

  pure def swapUnits(us: UnitId -> Unit): UnitId -> Unit = {
    pure def relabeled(u: Unit): Unit = { ...u, owner: swapPlayer(u.owner) }
    Map(
      "A0" -> relabeled(us.get("B0")), "A1" -> relabeled(us.get("B1")),
      "B0" -> relabeled(us.get("A0")), "B1" -> relabeled(us.get("A1"))
    )
  }

  pure def swapTiles(ts: TileId -> TileState): TileId -> TileState =
    ts.keys().mapBy(t => { ...ts.get(t), owner: swapOwner(ts.get(t).owner) })

  pure def swapCommand(c: SlotCommand): SlotCommand = match c {
    | NoCommand => NoCommand
    | Move(m) => Move({ unit: swapUnitId(m.unit), path: m.path })
  }

  pure def swapCommands(cmds: PlayerId -> SlotCommand): PlayerId -> SlotCommand =
    Map("A" -> swapCommand(cmds.get("B")), "B" -> swapCommand(cmds.get("A")))

  pure def swapWinner(w: Winner): Winner =
    if (w == WinnerA) WinnerB else if (w == WinnerB) WinnerA else w

  pure def swapUnitIds(ids: Set[UnitId]): Set[UnitId] = ids.map(id => swapUnitId(id))

  pure def swapConfig(cfg: BoardConfig): BoardConfig =
    { ...cfg, capitals: Map("A" -> cfg.capitals.get("B"), "B" -> cfg.capitals.get("A")) }

  pure def swapState(st: BoardState): BoardState =
    { units: swapUnits(st.units), tiles: swapTiles(st.tiles), acted: swapUnitIds(st.acted) }

  pure def swapEvents(e: SlotOutcomeSummary): SlotOutcomeSummary = {
    ...e,
    lastCommands: swapCommands(e.lastCommands),
    lastPreSlotUnits: swapUnits(e.lastPreSlotUnits),
    lastPreSlotOwners: e.lastPreSlotOwners.keys().mapBy(t => swapOwner(e.lastPreSlotOwners.get(t))),
    lastPreSlotActed: swapUnitIds(e.lastPreSlotActed),
    skippedCommands: e.skippedCommands.map(s => { ...s, unit: swapUnitId(s.unit) }),
    sameDestConflicts: swapUnitIds(e.sameDestConflicts),
    headOnConflicts: swapUnitIds(e.headOnConflicts),
    mutualKills: swapUnitIds(e.mutualKills),
    dependentMovesSucceeded: swapUnitIds(e.dependentMovesSucceeded),
    dependentMovesFailedToMelee: swapUnitIds(e.dependentMovesFailedToMelee),
    settledMoves: e.settledMoves.map(m =>
      { ...m, unit: swapUnitId(m.unit), owner: swapPlayer(m.owner) }),
  }

  pure def swapResult(r: SlotResult): SlotResult = {
    units: swapUnits(r.units),
    tiles: swapTiles(r.tiles),
    acted: swapUnitIds(r.acted),
    status: r.status,
    winner: swapWinner(r.winner),
    events: swapEvents(r.events),
  }
}

module f1_boards {
  import core_types.* from "./core_types"
  import f1_rules.*

  // 主設定: 7マスの一列（海 A 陸 陸 陸 B 海）。3 だけが中立の陸。
  pure val LINE7: BoardConfig = {
    graph: {
      tiles: 0.to(6),
      edges: Set((0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6)),
      terrain: Map(0 -> Sea, 1 -> Land, 2 -> Land, 3 -> Land, 4 -> Land, 5 -> Land, 6 -> Sea),
    },
    routes: Set(
      { start: 1, path: [2] }, { start: 1, path: [2, 3] },
      { start: 2, path: [1] }, { start: 2, path: [3] }, { start: 2, path: [3, 4] },
      { start: 3, path: [2] }, { start: 3, path: [2, 1] }, { start: 3, path: [4] },
      { start: 3, path: [4, 5] },
      { start: 4, path: [3] }, { start: 4, path: [3, 2] }, { start: 4, path: [5] },
      { start: 5, path: [4] }, { start: 5, path: [4, 3] }
    ),
    capitals: Map("A" -> 1, "B" -> 5),
    territory: Map(
      0 -> None, 1 -> Some("A"), 2 -> Some("A"), 3 -> None, 4 -> Some("B"), 5 -> Some("B"), 6 -> None
    ),
    placement: Map("A0" -> 1, "A1" -> 2, "B0" -> 5, "B1" -> 4),
    mirror: Map(0 -> 6, 1 -> 5, 2 -> 4, 3 -> 3, 4 -> 2, 5 -> 1, 6 -> 0),
  }

  // 副設定: 2×4の正方形4近傍（計画書 3.3）。
  //   0海 1陸 2陸 3A
  //   4B  5陸 6陸 7海
  pure val BOARD_2X4: BoardConfig = {
    graph: {
      tiles: 0.to(7),
      edges: Set((0, 1), (1, 2), (2, 3), (4, 5), (5, 6), (6, 7), (0, 4), (1, 5), (2, 6), (3, 7)),
      terrain: Map(
        0 -> Sea, 1 -> Land, 2 -> Land, 3 -> Land, 4 -> Land, 5 -> Land, 6 -> Land, 7 -> Sea
      ),
    },
    routes: Set(
      { start: 1, path: [2] }, { start: 1, path: [2, 3] }, { start: 1, path: [2, 6] },
      { start: 1, path: [5] }, { start: 1, path: [5, 4] }, { start: 1, path: [5, 6] },
      { start: 2, path: [1] }, { start: 2, path: [1, 5] }, { start: 2, path: [3] },
      { start: 2, path: [6] }, { start: 2, path: [6, 5] },
      { start: 3, path: [2] }, { start: 3, path: [2, 1] }, { start: 3, path: [2, 6] },
      { start: 4, path: [5] }, { start: 4, path: [5, 1] }, { start: 4, path: [5, 6] },
      { start: 5, path: [1] }, { start: 5, path: [1, 2] }, { start: 5, path: [4] },
      { start: 5, path: [6] }, { start: 5, path: [6, 2] },
      { start: 6, path: [2] }, { start: 6, path: [2, 1] }, { start: 6, path: [2, 3] },
      { start: 6, path: [5] }, { start: 6, path: [5, 1] }, { start: 6, path: [5, 4] }
    ),
    capitals: Map("A" -> 3, "B" -> 4),
    territory: Map(
      0 -> None, 1 -> None, 2 -> Some("A"), 3 -> Some("A"),
      4 -> Some("B"), 5 -> Some("B"), 6 -> None, 7 -> None
    ),
    placement: Map("A0" -> 3, "A1" -> 2, "B0" -> 4, "B1" -> 5),
    mirror: Map(0 -> 7, 1 -> 6, 2 -> 5, 3 -> 4, 4 -> 3, 5 -> 2, 6 -> 1, 7 -> 0),
  }

  // 規則の単体テスト専用: 中心0に1〜4がつながる十字。中心はBの首都。
  // 途中マスだけの交差と、敵首都の通過は上の2盤面では作れない。
  pure val CROSS: BoardConfig = {
    graph: {
      tiles: 0.to(4),
      edges: Set((0, 1), (0, 2), (0, 3), (0, 4)),
      terrain: 0.to(4).mapBy(t => Land),
    },
    routes: Set(
      { start: 0, path: [1] }, { start: 0, path: [2] }, { start: 0, path: [3] },
      { start: 0, path: [4] },
      { start: 1, path: [0] }, { start: 1, path: [0, 2] }, { start: 1, path: [0, 3] },
      { start: 1, path: [0, 4] },
      { start: 2, path: [0] }, { start: 2, path: [0, 1] }, { start: 2, path: [0, 3] },
      { start: 2, path: [0, 4] },
      { start: 3, path: [0] }, { start: 3, path: [0, 1] }, { start: 3, path: [0, 2] },
      { start: 3, path: [0, 4] },
      { start: 4, path: [0] }, { start: 4, path: [0, 1] }, { start: 4, path: [0, 2] },
      { start: 4, path: [0, 3] }
    ),
    capitals: Map("A" -> 1, "B" -> 0),
    territory: Map(0 -> Some("B"), 1 -> Some("A"), 2 -> None, 3 -> None, 4 -> Some("B")),
    placement: Map("A0" -> 1, "A1" -> 2, "B0" -> 0, "B1" -> 4),
    mirror: 0.to(4).mapBy(t => t),
  }

  pure def unitAt(id: UnitId, pos: TileId, hp: int): Unit = { owner: playerOf(id), pos: pos, hp: hp }

  pure def deadUnit(id: UnitId): Unit = unitAt(id, OFF_BOARD, 0)

  pure def initialUnits(cfg: BoardConfig): UnitId -> Unit =
    UNIT_IDS.mapBy(id => unitAt(id, cfg.placement.get(id), INITIAL_HP))

  pure def initialTiles(cfg: BoardConfig): TileId -> TileState =
    cfg.graph.tiles.mapBy(t => { owner: cfg.territory.get(t), traffic: 0, hasRoad: false })
}

module f1_machine {
  import core_types.* from "./core_types"
  import f1_rules.*
  import f1_boards.*

  const BOARD: BoardConfig
  const MAX_TURNS: int
  // 予約できる部隊。状態数を抑えた設定で絞る（通常は UNIT_IDS）。
  const PLOTTABLE: Set[UnitId]

  // 決着後に変わってはならない状態のすべて（R1-02 で phase・slot・plots を追加）。
  type Snapshot = {
    turn: int,
    phase: Phase,
    slot: int,
    plots: PlayerId -> List[SlotCommand],
    units: UnitId -> Unit,
    tiles: TileId -> TileState,
    acted: Set[UnitId],
    winner: Winner,
  }

  var turn: int
  var phase: Phase
  // 次に解決する枠（1〜S）。枠の解決中でなければ 0。
  var slot: int
  var status: GameStatus
  var winner: Winner
  var units: UnitId -> Unit
  var tiles: TileId -> TileState
  // 未解決の予約。解決した枠は NoCommand に戻す。
  var plots: PlayerId -> List[SlotCommand]
  var actedThisTurn: Set[UnitId]

  // --- 検査用の補助変数（規則の判定には使わない） ---
  var lastStepEvents: SlotOutcomeSummary
  // このターンに進入が確定した移動。枠の前後の位置と一致することは invMovedThisTurnIsActual で調べる。
  var movedThisTurn: Set[SettledEntry]
  // 決着した瞬間の写し。決着前は空集合。
  var frozen: Set[Snapshot]
  // 決着後に実行したステップ数（1で飽和）。
  var postFinishSteps: int

  val board: BoardState = { units: units, tiles: tiles, acted: actedThisTurn }

  action initWith(us: UnitId -> Unit, ts: TileId -> TileState): bool = all {
    turn' = 1,
    phase' = Plotting,
    slot' = 0,
    status' = Playing,
    winner' = NoWinner,
    units' = us,
    tiles' = ts,
    plots' = EMPTY_PLOTS,
    actedThisTurn' = Set(),
    lastStepEvents' = emptyEvents({ units: us, tiles: ts, acted: Set() }),
    movedThisTurn' = Set(),
    frozen' = Set(),
    postFinishSteps' = 0,
  }

  action init = initWith(initialUnits(BOARD), initialTiles(BOARD))

  // 予約の検査をしない版。テストで不正な予約を流すためだけに使う。
  action plotUnchecked(newPlots: PlayerId -> List[SlotCommand]): bool = all {
    status == Playing,
    phase == Plotting,
    phase' = ResolvingSlot,
    slot' = 1,
    plots' = newPlots,
    lastStepEvents' = emptyEvents(board),
    turn' = turn,
    status' = status,
    winner' = winner,
    units' = units,
    tiles' = tiles,
    actedThisTurn' = actedThisTurn,
    movedThisTurn' = movedThisTurn,
    frozen' = frozen,
    postFinishSteps' = postFinishSteps,
  }

  action plotWith(newPlots: PlayerId -> List[SlotCommand]): bool = all {
    PLAYERS.forall(p => isValidPlot(BOARD, units, p, newPlots.get(p))),
    plotUnchecked(newPlots),
  }

  // 両勢力が2枠を同時に予約する。
  action PlotTurn = all {
    status == Playing,
    phase == Plotting,
    {
      nondet a1 = commandOptions(BOARD, units, PLOTTABLE, "A").oneOf()
      nondet a2 = commandOptions(BOARD, units, PLOTTABLE, "A").filter(c => isCompatible(a1, c)).oneOf()
      nondet b1 = commandOptions(BOARD, units, PLOTTABLE, "B").oneOf()
      nondet b2 = commandOptions(BOARD, units, PLOTTABLE, "B").filter(c => isCompatible(b1, c)).oneOf()
      plotUnchecked(Map("A" -> [a1, a2], "B" -> [b1, b2]))
    },
  }

  // 解決結果を状態へ反映する。結果を引数で受けるのは、TLCが変数ごとに解決を計算し直すのを
  // 避けるため。呼び出し側で val に束ねるのは、Apalacheが引数を使用箇所へ展開するため。
  action applySlot(result: SlotResult): bool = applySlotWith(result, Set())

  // extra は検査の負例専用（R1-01）。通常の遷移では空集合。
  action applySlotWith(result: SlotResult, extra: Set[SettledEntry]): bool = {
    val isOver = result.status == Finished
    val cmds = PLAYERS.mapBy(p => plots.get(p)[slot - 1])
    val entries = enteredEntries(slot, cmds, units, result.units)
    all {
      turn' = turn,
      phase' = if (isOver) GameOver else if (slot < SLOTS_PER_TURN) ResolvingSlot else EndingTurn,
      slot' = if (isOver or slot >= SLOTS_PER_TURN) 0 else slot + 1,
      status' = result.status,
      winner' = result.winner,
      units' = result.units,
      tiles' = result.tiles,
      plots' =
        if (isOver) EMPTY_PLOTS
        else PLAYERS.mapBy(p => plots.get(p).replaceAt(slot - 1, NoCommand)),
      actedThisTurn' = result.acted,
      lastStepEvents' = result.events,
      // この枠の記録は、枠のコマンドと前後の盤面から作る（R1-01）。過去の枠の記録はそのまま残す。
      movedThisTurn' = movedThisTurn.union(entries).union(extra),
      frozen' =
        if (isOver) Set({
          turn: turn, phase: GameOver, slot: 0, plots: EMPTY_PLOTS,
          units: result.units, tiles: result.tiles, acted: result.acted, winner: result.winner,
        })
        else frozen,
      postFinishSteps' = postFinishSteps,
    }
  }

  action ResolveSlot = all {
    status == Playing,
    phase == ResolvingSlot,
    {
      val cmds = PLAYERS.mapBy(p => plots.get(p)[slot - 1])
      val result = resolveSlot(BOARD, board, slot, cmds)
      applySlot(result)
    },
  }

  // 検査の負例専用（R1-01）: 枠を正しく解決したうえで、記録に extra を足す。
  action resolveSlotForging(extra: Set[SettledEntry]): bool = all {
    status == Playing,
    phase == ResolvingSlot,
    {
      val cmds = PLAYERS.mapBy(p => plots.get(p)[slot - 1])
      val result = resolveSlot(BOARD, board, slot, cmds)
      applySlotWith(result, extra)
    },
  }

  action EndTurn = {
    val isTimeUp = turn >= MAX_TURNS
    all {
      status == Playing,
      phase == EndingTurn,
      // D-12: 勝敗は出さず、時間切れで停止する。
      turn' = if (isTimeUp) turn else turn + 1,
      phase' = if (isTimeUp) GameOver else Plotting,
      slot' = 0,
      status' = if (isTimeUp) Finished else Playing,
      winner' = if (isTimeUp) TimeUp else winner,
      units' = units,
      tiles' = tiles,
      plots' = plots,
      actedThisTurn' = Set(),
      lastStepEvents' = emptyEvents({ units: units, tiles: tiles, acted: Set() }),
      movedThisTurn' = Set(),
      frozen' =
        if (isTimeUp) Set({
          turn: turn, phase: GameOver, slot: 0, plots: plots, units: units, tiles: tiles, acted: Set(), winner: TimeUp,
        })
        else frozen,
      postFinishSteps' = postFinishSteps,
    }
  }

  // 決着後は何も変えない（P-11）。変えるのは検査用の要約と postFinishSteps だけ。
  action stayFinished = stayFinishedUnchecked(phase, slot, plots)

  // 検査の負例専用（R1-02）: 決着後に枠・予約・フェーズを書き換える。
  action stayFinishedUnchecked(newPhase: Phase, newSlot: int, newPlots: PlayerId -> List[SlotCommand]): bool = all {
    status == Finished,
    turn' = turn,
    phase' = newPhase,
    slot' = newSlot,
    status' = status,
    winner' = winner,
    units' = units,
    tiles' = tiles,
    plots' = newPlots,
    actedThisTurn' = actedThisTurn,
    lastStepEvents' = emptyEvents(board),
    movedThisTurn' = movedThisTurn,
    frozen' = frozen,
    postFinishSteps' = 1,
  }

  action step = any { PlotTurn, ResolveSlot, EndTurn, stayFinished }

  // ===== 不変条件 =====
  // 解決前の写し（lastPreSlot*）と実行したコマンド（lastCommands）だけから判定し、
  // 実装が出した settledMoves などの要約に頼らない。

  val ev = lastStepEvents
  val afterSlot = ev.slot > 0

  def preUnit(id: UnitId): Unit = ev.lastPreSlotUnits.get(id)

  // 直前の枠で id に出されたコマンドの経路（なければ空）。
  def commandedPaths(id: UnitId): Set[List[TileId]] = PLAYERS.map(p =>
    match ev.lastCommands.get(p) {
      | NoCommand => Set()
      | Move(m) => if (m.unit == id) Set(m.path) else Set()
    }).flatten()

  def changedPosition(id: UnitId): bool =
    units.get(id).isAlive() and units.get(id).pos != preUnit(id).pos

  def diedThisSlot(id: UnitId): bool = preUnit(id).isAlive() and not(units.get(id).isAlive())

  val tilesUnchanged = tiles.keys().forall(t => and {
    tiles.get(t).owner == ev.lastPreSlotOwners.get(t),
    tiles.get(t).traffic == ev.lastPreSlotTraffic.get(t),
  })

  val invP01_NoStacking = UNIT_IDS.forall(a => UNIT_IDS.forall(b =>
    (a != b and units.get(a).isAlive() and units.get(b).isAlive())
      implies units.get(a).pos != units.get(b).pos
  ))

  val invP02_OneCommandPerUnitPerTurn = and {
    // 残りの予約は、まだ行動していない部隊を高々1回だけ使う。
    PLAYERS.forall(p => {
      val plot = plots.get(p)
      val uses = plot.indices().map(i => match plot[i] {
        | NoCommand => Set()
        | Move(m) => Set({ slot: i, unit: m.unit })
      }).flatten()
      and {
        uses.forall(u => not(actedThisTurn.contains(u.unit))),
        uses.forall(u => uses.forall(v => u.unit == v.unit implies u.slot == v.slot)),
      }
    }),
    // 位置が変わった部隊は、この枠より前に行動しておらず、この枠で予約されている。
    afterSlot implies UNIT_IDS.forall(id => changedPosition(id) implies and {
      not(ev.lastPreSlotActed.contains(id)),
      commandedPaths(id) != Set(),
    }),
    // 予約された部隊は行動済みになる。
    afterSlot implies UNIT_IDS.forall(id =>
      commandedPaths(id) != Set() implies actedThisTurn.contains(id)),
    movedThisTurn.forall(m => actedThisTurn.contains(m.unit)),
  }

  // 領有者が変わるのは、この枠で到着した部隊がいるマスだけ。
  val invP03_PassThroughDoesNotCapture = afterSlot implies tiles.keys().forall(t =>
    tiles.get(t).owner != ev.lastPreSlotOwners.get(t) implies UNIT_IDS.exists(id => and {
      changedPosition(id),
      units.get(id).pos == t,
      tiles.get(t).owner == Some(playerOf(id)),
    }))

  // 写しから枠の解決前の状態を復元する。
  val preSlotBoard: BoardState = {
    units: ev.lastPreSlotUnits,
    tiles: tiles.keys().mapBy(t => {
      owner: ev.lastPreSlotOwners.get(t),
      traffic: ev.lastPreSlotTraffic.get(t),
      hasRoad: ev.lastPreSlotTraffic.get(t) >= ROAD_THRESHOLD,
    }),
    acted: ev.lastPreSlotActed,
  }

  // P-08: 解決された枠すべてについて、勢力を入れ替えて解決しても結果が対称になる。
  // 予約は全組を列挙するので、到達した（盤面・コマンド組）のすべてを検査する。
  // 引数を val で束ねるのは、Apalacheが引数を使用箇所へ展開するため。
  val swappedOutcome: SlotResult = {
    val cfg = swapConfig(BOARD)
    val st = preSlotBoard
    val swappedSt = swapState(st)
    val cmds = swapCommands(ev.lastCommands)
    val raw = resolveSlot(cfg, swappedSt, ev.slot, cmds)
    swapResult(raw)
  }

  val invP08_PlayerSymmetry = afterSlot implies {
    val r = swappedOutcome
    and {
      r.units == units,
      r.tiles == tiles,
      r.acted == actedThisTurn,
      r.status == status,
      r.winner == winner,
    }
  }

  // P-08 のうち、イベント要約も対称になること（Apalacheには重いので別に分ける）。
  val invP08_EventSymmetry = afterSlot implies swappedOutcome.events == ev

  // f1_symmetry の任意入力検査が、到達した枠前の盤面を含むための前提（A01-04）。
  val invP08_TrafficWithinRange =
    tiles.keys().forall(t => 0 <= tiles.get(t).traffic and tiles.get(t).traffic <= P08_MAX_TRAFFIC)

  // 両勢力の動かした部隊がともに消滅した枠では、領有も通行回数も変わらない。
  val invP09_MutualKillNoOwnerOrTrafficChange = and {
    (afterSlot and PLAYERS.forall(p => UNIT_IDS.exists(id => and {
      playerOf(id) == p,
      commandedPaths(id) != Set(),
      diedThisSlot(id),
    }))) implies tilesUnchanged,
    ev.mutualKills != Set() implies and {
      tilesUnchanged,
      ev.mutualKills.forall(id => diedThisSlot(id)),
    },
  }

  val invP10_SeaImpassableAndUnowned = BOARD.graph.tiles.forall(t =>
    BOARD.graph.terrain.get(t) != Land implies and {
      tiles.get(t).owner == None,
      tiles.get(t).traffic == 0,
      not(tiles.get(t).hasRoad),
      UNIT_IDS.forall(id => units.get(id).isAlive() implies units.get(id).pos != t),
    })

  // 決着時の写しと現在の状態の、決着後に変わってはならない部分のすべて。
  val currentSnapshot: Snapshot = {
    turn: turn, phase: phase, slot: slot, plots: plots,
    units: units, tiles: tiles, acted: actedThisTurn, winner: winner,
  }

  val invP11_FinishedIsFrozen =
    if (status == Finished) and {
      frozen == Set(currentSnapshot),
      phase == GameOver,
      slot == 0,
      winner != NoWinner,
      plots == EMPTY_PLOTS,
    } else and {
      frozen == Set(),
      postFinishSteps == 0,
      winner == NoWinner,
    }

  // #7: 通行回数は、実際に位置が変わった部隊の経路の分だけ増える。
  val invTrafficOnlyFromEntry = and {
    afterSlot implies tiles.keys().forall(t =>
      tiles.get(t).traffic - ev.lastPreSlotTraffic.get(t) == UNIT_IDS.filter(id => and {
        changedPosition(id),
        commandedPaths(id).exists(path => path.indices().exists(i => path[i] == t)),
      }).size()),
    tiles.keys().forall(t => tiles.get(t).hasRoad == (tiles.get(t).traffic >= ROAD_THRESHOLD)),
  }

  // #7: 動いた部隊は予約の到着マスにいる。動かなかった部隊は出発元に残るか消滅している。
  val invFailedMoveReturnsToStart = afterSlot implies UNIT_IDS.forall(id =>
    changedPosition(id) implies commandedPaths(id).forall(path =>
      units.get(id).pos == path[path.length() - 1]))

  // C-01: 陸のマスにいる部隊は、そのマスの領有者と同じ勢力。
  val invUnitStandsOnOwnLand = UNIT_IDS.forall(id =>
    units.get(id).isAlive() implies tiles.get(units.get(id).pos).owner == Some(playerOf(id)))

  // 決着は、首都の領有者と時間切れだけで決まる（D-12 を含む）。
  val invWinnerMatchesCapitals = {
    val aFell = tiles.get(BOARD.capitals.get("A")).owner == Some("B")
    val bFell = tiles.get(BOARD.capitals.get("B")).owner == Some("A")
    and {
      (winner == Draw) iff (aFell and bFell),
      (winner == WinnerA) iff (bFell and not(aFell)),
      (winner == WinnerB) iff (aFell and not(bFell)),
      winner == TimeUp implies turn == MAX_TURNS,
      turn <= MAX_TURNS,
    }
  }

  val invHpRange = UNIT_IDS.forall(id => and {
    Set(0, 2, 4).contains(units.get(id).hp),
    units.get(id).isAlive() iff units.get(id).pos != OFF_BOARD,
  })

  // 補助変数 movedThisTurn のこの枠の記録は、枠の前後の位置と予約から見た実際の進入とちょうど一致する（A01-01）。
  // 単一状態の検査なので、前の枠の記録の改変は propHistoryPreserved（遷移の検査）で調べる（R1-01）。
  val invMovedThisTurnIsActual = movedIsActual(movedThisTurn)

  def movedIsActual(moved: Set[SettledEntry]): bool = and {
    moved.forall(m => 1 <= m.slot and m.slot <= SLOTS_PER_TURN and m.start != m.dst),
    afterSlot implies and {
      moved.forall(m => m.slot <= ev.slot),
      moved.filter(m => m.slot == ev.slot) ==
        UNIT_IDS.filter(id => and {
          changedPosition(id),
          commandedPaths(id).exists(path => units.get(id).pos == path[path.length() - 1]),
        }).map(id => { slot: ev.slot, unit: id, start: preUnit(id).pos, dst: units.get(id).pos }),
    },
  }

  // ===== 遷移の検査（R1-01） =====
  // invMovedThisTurnIsActual は単一状態の検査なので、後の枠で過去の枠の記録を足しても
  // 「行動済みで、主張する到達先に生存」なら通ってしまう。そこで、遷移前の状態だけから
  // 次の状態の記録と盤面を求め、実際の次の状態と比べる（propHistoryPreserved）。
  //
  // Quint の effect 検査では next(...) を関数の引数やフィールド参照に渡せないので、
  // 期待値（historyExpectation）を遷移前の状態で計算し、next(変数) と == で比べる。

  type HistoryExpectation = {
    // 遷移前の記録が、このステップの前提を満たす。
    pre: bool,
    // 次の状態の movedThisTurn と units。
    moved: Set[SettledEntry],
    units: UnitId -> Unit,
  }

  // ステップの種類は遷移前のフェーズで決める（要約や記録そのものは信用しない）。
  //   枠の解決    過去の枠（< 解決する枠）の記録はそのまま残り、解決する枠の記録は、枠のコマンドと
  //               前後の位置から求めた実際の進入とちょうど一致する。解決前に、この枠以降の記録はない。
  //               次の盤面は、枠の解決結果と一致する（実際の次の位置から進入を求めたことになる）。
  //   ターン終了  記録は空になる。盤面は変わらない。
  //   それ以外    予約・決着後のステップでは記録も盤面も変わらない。予約の前（ターン開始時）の記録は空。
  val historyExpectation: HistoryExpectation =
    if (status == Playing and phase == ResolvingSlot) {
      val cmds = PLAYERS.mapBy(p => plots.get(p)[slot - 1])
      val after = resolveSlot(BOARD, board, slot, cmds).units
      {
        pre: movedThisTurn.forall(m => m.slot < slot),
        moved: movedThisTurn.union(enteredEntries(slot, cmds, units, after)),
        units: after,
      }
    }
    else if (status == Playing and phase == EndingTurn) { pre: true, moved: Set(), units: units }
    else { pre: phase == Plotting implies movedThisTurn == Set(), moved: movedThisTurn, units: units }

  // propHistoryPreserved の1ステップ分（run テストで、遷移前の期待値と遷移後の状態を比べるため）。
  pure def historyStepOk(e: HistoryExpectation, nextMoved: Set[SettledEntry], nextUnits: UnitId -> Unit): bool =
    and { e.pre, nextMoved == e.moved, nextUnits == e.units }

  val allVars = (
    turn, phase, slot, status, winner, units, tiles, plots, actedThisTurn,
    lastStepEvents, movedThisTurn, frozen, postFinishSteps,
  )

  // 全ステップ（PlotTurn・ResolveSlot・EndTurn・stayFinished）で、過去の枠の記録を追加・改変・削除せず、
  // 解決した枠の記録は実際の進入と一致する（R1-01）。式は historyStepOk と同じ。TLC で検査する。
  temporal propHistoryPreserved = always(and {
    historyExpectation.pre,
    next(movedThisTurn) == historyExpectation.moved,
    next(units) == historyExpectation.units,
  }.orKeep(allVars))

  // 観察事項: HP4・攻撃力2・1勢力1枠1コマンドでは、#3で近接になった追従側は必ず撃破して進入する。
  // 規則ではないので、パラメータを変えたら成り立たなくてよい。
  val obsFollowerAlwaysKills = ev.dependentMovesFailedToMelee.forall(id => changedPosition(id))
}

module f1_test_helpers {
  import core_types.* from "./core_types"
  import f1_rules.*
  import f1_boards.*

  pure def go(unit: UnitId, path: List[TileId]): SlotCommand = Move({ unit: unit, path: path })

  pure def plan(a: List[SlotCommand], b: List[SlotCommand]): PlayerId -> List[SlotCommand] =
    Map("A" -> a, "B" -> b)

  // 枠1だけを使う予約。
  pure def slot1(a: SlotCommand, b: SlotCommand): PlayerId -> List[SlotCommand] =
    plan([a, NoCommand], [b, NoCommand])

  pure val HOLD: PlayerId -> List[SlotCommand] = plan([NoCommand, NoCommand], [NoCommand, NoCommand])

  // 4部隊の配置。at(位置, HP)、HP0 は消滅。
  pure def placed(
    a0: (TileId, int), a1: (TileId, int), b0: (TileId, int), b1: (TileId, int)
  ): UnitId -> Unit = Map(
    "A0" -> unitAt("A0", a0._1, a0._2),
    "A1" -> unitAt("A1", a1._1, a1._2),
    "B0" -> unitAt("B0", b0._1, b0._2),
    "B1" -> unitAt("B1", b1._1, b1._2),
  )
  pure val GONE: (TileId, int) = (OFF_BOARD, 0)

  // 部隊の足元の陸をその勢力の領土にした盤面。
  pure def tilesFor(cfg: BoardConfig, us: UnitId -> Unit): TileId -> TileState =
    UNIT_IDS.fold(initialTiles(cfg), (acc, id) =>
      if (us.get(id).isAlive())
        acc.set(us.get(id).pos, { ...acc.get(us.get(id).pos), owner: Some(playerOf(id)) })
      else acc)

  pure def boardOf(cfg: BoardConfig, us: UnitId -> Unit): BoardState =
    { units: us, tiles: tilesFor(cfg, us), acted: Set() }

  pure def solve(cfg: BoardConfig, us: UnitId -> Unit, a: SlotCommand, b: SlotCommand): SlotResult =
    resolveSlot(cfg, boardOf(cfg, us), 1, Map("A" -> a, "B" -> b))

  // 進入できるマスから始まる有効な経路のすべて。
  pure def derivedRoutes(cfg: BoardConfig): Set[Route] =
    cfg.graph.tiles.filter(t => isPassable(cfg.graph, t))
      .map(t => validPaths(cfg.graph, t).map(path => { start: t, path: path })).flatten()

  pure def totalTraffic(ts: TileId -> TileState): int =
    ts.keys().fold(0, (acc, t) => acc + ts.get(t).traffic)

  // 勢力を入れ替えた入力を解決して入れ替え直すと、元の解決と一致する（P-08）。
  pure def isSymmetric(cfg: BoardConfig, us: UnitId -> Unit, a: SlotCommand, b: SlotCommand): bool = {
    val st = boardOf(cfg, us)
    val cmds = Map("A" -> a, "B" -> b)
    and {
      swapResult(resolveSlot(swapConfig(cfg), swapState(st), 1, swapCommands(cmds)))
        == resolveSlot(cfg, st, 1, cmds),
      // 恒等写像だと検査にならないので、入れ替えが実際に効いていることも見る。
      swapState(st) != st,
      swapState(swapState(st)) == st,
      swapCommands(swapCommands(cmds)) == cmds,
    }
  }
}

module f1_board_2x4 {
  import core_types.* from "./core_types"
  import f1_rules.*
  import f1_boards.*
  import f1_test_helpers.*
  import f1_machine(BOARD = BOARD_2X4, MAX_TURNS = 2, PLOTTABLE = UNIT_IDS).*

  pure val D13_UNITS = placed((6, 4), (1, 4), (4, 4), (5, 4))

  // #3・D-13: B1 は A0 を攻撃して反撃を受け（HP2）、空かなかった5で A1 の攻撃を残HPで受ける。
  run d13SecondCombatUsesReducedHpTest =
    initWith(D13_UNITS, tilesFor(BOARD_2X4, D13_UNITS))
      .then(plotWith(slot1(go("A1", [5]), go("B1", [6]))))
      .then(ResolveSlot)
      .expect(and {
        units.get("A0") == unitAt("A0", 6, 2),
        units.get("B1") == deadUnit("B1"),
        units.get("A1") == unitAt("A1", 5, 4),
        ev.dependentMovesFailedToMelee == Set("A1"),
        ev.dependentMovesSucceeded == Set(),
        ev.d13SecondCombatOccurred,
        ev.meleeCount == 2,
        tiles.get(5).owner == Some("A"),
        tiles.get(5).traffic == 1,
        tiles.get(6).traffic == 0,
      })

  // 上の勢力を入れ替えた版。
  run d13MirroredTest = assert({
    val r = solve(BOARD_2X4, placed((3, 4), (2, 4), (1, 4), (6, 4)), go("A1", [1]), go("B1", [2]))
    and {
      // A1 は B0（待機）を攻撃、B1 は A1 が空けるはずの2へ。
      r.units.get("B0") == unitAt("B0", 1, 2),
      r.units.get("A1") == deadUnit("A1"),
      r.units.get("B1") == unitAt("B1", 2, 4),
      r.events.dependentMovesFailedToMelee == Set("B1"),
      r.events.d13SecondCombatOccurred,
    }
  })

  // #3: 空いたマスへの進入（相手が待機部隊を撃破して出て行った場合）。
  run dependentSucceedsAfterLeaderKillsTest = assert({
    val r = solve(BOARD_2X4, placed((6, 2), (1, 4), (4, 4), (5, 4)), go("A1", [5]), go("B1", [6]))
    and {
      r.units.get("A0") == deadUnit("A0"),
      r.units.get("B1") == unitAt("B1", 6, 4),
      r.units.get("A1") == unitAt("A1", 5, 4),
      r.events.dependentMovesSucceeded == Set("A1"),
      r.events.meleeCount == 1,
      not(r.events.d13SecondCombatOccurred),
    }
  })

  // #3: 相手が反撃で消滅した場合も、空いたマスへの通常の進入になる。
  run dependentSucceedsAfterLeaderDiesTest = assert({
    val r = solve(BOARD_2X4, placed((6, 4), (1, 4), (4, 4), (5, 2)), go("A1", [5]), go("B1", [6]))
    and {
      r.units.get("B1") == deadUnit("B1"),
      r.units.get("A0") == unitAt("A0", 6, 2),
      r.units.get("A1") == unitAt("A1", 5, 4),
      r.events.dependentMovesSucceeded == Set("A1"),
      r.events.dependentMovesFailedToMelee == Set(),
    }
  })

  // #1: 2マスの経路で一周しながら出発元を交換する場合も競合になる。
  run swapPositionsByDifferentRoutesIsHeadOnTest = assert({
    val r = solve(BOARD_2X4, placed((1, 4), (3, 4), (6, 4), (4, 4)), go("A0", [2, 6]), go("B0", [5, 1]))
    and {
      r.events.headOnConflicts == Set("A0", "B0"),
      r.units.get("A0") == unitAt("A0", 1, 2),
      r.units.get("B0") == unitAt("B0", 6, 2),
      totalTraffic(r.tiles) == 0,
    }
  })

  // #1: 途中マスを共有するだけの交差は競合しない。
  run crossingAtMidTileIsNotConflictTest = assert({
    val r = solve(CROSS, placed((1, 4), GONE, (4, 4), GONE), go("A0", [0, 2]), go("B0", [0, 3]))
    and {
      r.events.headOnConflicts == Set(),
      r.events.sameDestConflicts == Set(),
      r.units.get("A0") == unitAt("A0", 2, 4),
      r.units.get("B0") == unitAt("B0", 3, 4),
      r.tiles.get(0).traffic == 2,
      r.tiles.get(0).hasRoad,
      r.tiles.get(0).owner == Some("B"),
    }
  })

  // #5: 空の敵首都を通過しただけでは陥落しない。到着すれば陥落する。
  run passingEmptyCapitalDoesNotCaptureTest = assert({
    val us = placed((1, 4), GONE, (4, 4), GONE)
    val passing = solve(CROSS, us, go("A0", [0, 2]), NoCommand)
    val arriving = solve(CROSS, us, go("A0", [0]), NoCommand)
    and {
      passing.status == Playing,
      passing.tiles.get(0).owner == Some("B"),
      passing.tiles.get(0).traffic == 1,
      passing.units.get("A0").pos == 2,
      arriving.status == Finished,
      arriving.winner == WinnerA,
    }
  })

  run symmetryOnBoard2x4Test = all {
    assert(isSymmetric(BOARD_2X4, D13_UNITS, go("A1", [5]), go("B1", [6]))),
    assert(isSymmetric(BOARD_2X4, placed((1, 4), (3, 2), (6, 2), (4, 4)), go("A0", [2, 6]), go("B0", [5, 1]))),
    assert(isSymmetric(BOARD_2X4, placed((3, 4), (2, 4), (4, 2), (5, 4)), go("A1", [6]), go("B1", [6]))),
  }

  run routesMatchValidPathsTest = assert(BOARD.routes == derivedRoutes(BOARD))

  run initialPlacement2x4Test =
    init.expect(and {
      invP01_NoStacking,
      invP10_SeaImpassableAndUnowned,
      invUnitStandsOnOwnLand,
      UNIT_IDS.forall(id =>
        BOARD.mirror.get(units.get(id).pos) == units.get(swapUnitId(id)).pos),
    })
}

module f1_ten_turns {
  import core_types.* from "./core_types"
  import f1_rules.*
  import f1_boards.*
  import f1_test_helpers.*
  import f1_machine(BOARD = LINE7, MAX_TURNS = 10, PLOTTABLE = Set("A0", "B0")).*

  action holdTurn = plotWith(HOLD).then(ResolveSlot).then(ResolveSlot).then(EndTurn)

  // D-12: 10ターン目の終わりに勝敗なしで停止し、以後の操作を受け付けない。
  run d12TimeUpAtTurnTenTest =
    init
      .then(9.reps(_ => holdTurn))
      .expect(and { turn == 10, status == Playing, phase == Plotting })
      .then(plotWith(HOLD)).then(ResolveSlot).then(ResolveSlot)
      .expect(and { status == Playing, phase == EndingTurn })
      .then(EndTurn)
      .expect(and { status == Finished, winner == TimeUp, turn == 10, phase == GameOver })

  run d12RejectsPlotAfterTimeUpTest =
    init.then(10.reps(_ => holdTurn)).expect(status == Finished).then(plotWith(HOLD).fail())

  run d12RejectsResolveAfterTimeUpTest =
    init.then(10.reps(_ => holdTurn)).expect(status == Finished).then(ResolveSlot.fail())

  run d12RejectsEndTurnAfterTimeUpTest =
    init.then(10.reps(_ => holdTurn)).expect(status == Finished).then(EndTurn.fail())

  run d12StaysFrozenAfterTimeUpTest =
    init
      .then(10.reps(_ => holdTurn))
      .then(stayFinished)
      .then(stayFinished)
      .expect(and {
        status == Finished,
        winner == TimeUp,
        units == initialUnits(BOARD),
        tiles == initialTiles(BOARD),
        invP11_FinishedIsFrozen,
      })

  // 10ターン目の枠で首都が陥落した場合は、時間切れではなく首都陥落で決着する。
  run d12CapitalFallOnLastTurnTest = {
    val us = placed((4, 4), GONE, GONE, GONE)
    initWith(us, tilesFor(BOARD, us))
      .then(9.reps(_ => holdTurn))
      .then(plotWith(slot1(go("A0", [5]), NoCommand)))
      .then(ResolveSlot)
      .expect(and { status == Finished, winner == WinnerA, turn == 10 })
  }
}

module f1_slot_movement {
  import core_types.* from "./core_types"
  import f1_rules.*
  import f1_boards.*
  import f1_test_helpers.*
  import f1_machine(BOARD = LINE7, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS).*

  // 観察事項: 一列では「空くはずのマスが空かない」は起きない（2×4で検査する理由）。
  val obsLineNeverFailsDependent = ev.dependentMovesFailedToMelee == Set()

  // ===== 初期状態・ターン進行 =====

  run initialPlacementTest =
    init.expect(and {
      units == Map(
        "A0" -> unitAt("A0", 1, 4), "A1" -> unitAt("A1", 2, 4),
        "B0" -> unitAt("B0", 5, 4), "B1" -> unitAt("B1", 4, 4)
      ),
      tiles.get(3).owner == None,
      tiles.get(0).owner == None,
      turn == 1,
      phase == Plotting,
    })

  run oneTurnIsFourStepsTest =
    init
      .then(plotWith(HOLD)).expect(and { phase == ResolvingSlot, slot == 1 })
      .then(ResolveSlot).expect(and { phase == ResolvingSlot, slot == 2 })
      .then(ResolveSlot).expect(and { phase == EndingTurn, slot == 0 })
      .then(EndTurn).expect(and { phase == Plotting, turn == 2 })

  run cannotResolveBeforePlotTest = init.then(ResolveSlot.fail())

  run cannotPlotTwiceTest = init.then(plotWith(HOLD)).then(plotWith(HOLD).fail())

  run cannotEndTurnBeforeSlotsTest = init.then(plotWith(HOLD)).then(ResolveSlot).then(EndTurn.fail())

  // ===== 予約の検査 =====

  run plotRejectsRoundTripTest =
    init.then(plotWith(slot1(go("A1", [3, 2]), NoCommand)).fail())

  run plotRejectsSeaTest =
    init.then(plotWith(slot1(go("A0", [0]), NoCommand)).fail())

  run plotRejectsNonAdjacentTest =
    init.then(plotWith(slot1(go("A1", [4]), NoCommand)).fail())

  run plotRejectsThreeStepsTest =
    init.then(plotWith(slot1(go("A0", [2, 3, 4]), NoCommand)).fail())

  run plotRejectsEmptyPathTest =
    init.then(plotWith(slot1(go("A0", []), NoCommand)).fail())

  run plotRejectsEnemyUnitTest =
    init.then(plotWith(slot1(go("B1", [3]), NoCommand)).fail())

  // P-02: 同じ部隊を2枠に予約できない。
  run plotRejectsSameUnitTwiceTest =
    init.then(plotWith(plan([go("A1", [3]), go("A1", [3])], [NoCommand, NoCommand])).fail())

  run plotRejectsWrongSlotCountTest =
    init.then(plotWith(plan([NoCommand], [NoCommand, NoCommand])).fail())

  run plotRejectsDeadUnitTest = {
    val us = placed((1, 4), GONE, (5, 4), (4, 4))
    initWith(us, tilesFor(BOARD, us)).then(plotWith(slot1(go("A1", [3]), NoCommand)).fail())
  }

  // 候補の列挙は、予約の検査を通るものと一致する。
  run commandOptionsMatchValidationTest =
    init.expect(and {
      commandOptions(BOARD, units, UNIT_IDS, "A") == Set(
        NoCommand, go("A0", [2]), go("A0", [2, 3]), go("A1", [1]), go("A1", [3]), go("A1", [3, 4])
      ),
      commandOptions(BOARD, units, UNIT_IDS, "A").forall(c => isValidPlot(BOARD, units, "A", [c, NoCommand])),
      commandOptions(BOARD, units, Set("A0"), "A") == Set(NoCommand, go("A0", [2]), go("A0", [2, 3])),
    })

  run routesMatchValidPathsTest = assert(BOARD.routes == derivedRoutes(BOARD))

  // ===== 移動・領有・通行回数 =====

  run uncontestedMoveCapturesTest =
    init
      .then(plotWith(slot1(go("A1", [3]), NoCommand)))
      .then(ResolveSlot)
      .expect(and {
        units.get("A1") == unitAt("A1", 3, 4),
        tiles.get(3) == { owner: Some("A"), traffic: 1, hasRoad: false },
        tiles.get(2).owner == Some("A"),
        tiles.get(2).traffic == 0,
        actedThisTurn == Set("A1"),
        plots == EMPTY_PLOTS,
      })

  run twoUnitsMoveInOneTurnTest =
    init
      .then(plotWith(plan([go("A1", [3]), go("A0", [2])], [NoCommand, NoCommand])))
      .then(ResolveSlot)
      .then(ResolveSlot)
      .expect(and {
        units.get("A1").pos == 3,
        units.get("A0").pos == 2,
        actedThisTurn == Set("A0", "A1"),
        movedThisTurn == Set(
          { slot: 1, unit: "A1", start: 2, dst: 3 },
          { slot: 2, unit: "A0", start: 1, dst: 2 }
        ),
      })
      .then(EndTurn)
      .expect(and { actedThisTurn == Set(), movedThisTurn == Set() })

  // P-03: 通過した中立マスは領有せず、通行回数だけ増える。
  run passThroughDoesNotCaptureTest = assert({
    val r = solve(LINE7, placed(GONE, (2, 4), (5, 4), GONE), go("A1", [3, 4]), NoCommand)
    and {
      r.units.get("A1").pos == 4,
      r.tiles.get(3) == { owner: None, traffic: 1, hasRoad: false },
      r.tiles.get(4) == { owner: Some("A"), traffic: 1, hasRoad: false },
    }
  })

  // 失効した予約は通行回数に入らない。往復して2回目の到着で道路化フラグが立つ。
  run roadAfterTwoPassagesTest =
    init
      .then(plotWith(plan([go("A1", [3]), go("A0", [2, 3])], [NoCommand, NoCommand])))
      .then(ResolveSlot)
      .expect(tiles.get(3) == { owner: Some("A"), traffic: 1, hasRoad: false })
      .then(ResolveSlot)
      .expect(and { tiles.get(3).traffic == 1, tiles.get(2).traffic == 0 })
      .then(EndTurn)
      .then(plotWith(slot1(go("A1", [2]), NoCommand)))
      .then(ResolveSlot).then(ResolveSlot).then(EndTurn)
      .expect(tiles.get(2) == { owner: Some("A"), traffic: 1, hasRoad: false })
      .then(plotWith(slot1(go("A0", [2, 3]), NoCommand)))
      .then(ResolveSlot)
      .expect(and {
        tiles.get(2) == { owner: Some("A"), traffic: 2, hasRoad: true },
        tiles.get(3) == { owner: Some("A"), traffic: 2, hasRoad: true },
      })

  // 通過だけで閾値に達した中立マスも道路になる。
  run roadFlagTest = assert({
    val us = placed((2, 4), GONE, (5, 4), GONE)
    val st = boardOf(LINE7, us)
    val worn = { ...st, tiles: st.tiles.set(3, { owner: None, traffic: 1, hasRoad: false }) }
    val r = resolveSlot(LINE7, worn, 1, Map("A" -> go("A0", [3, 4]), "B" -> NoCommand))
    and {
      r.tiles.get(3) == { owner: None, traffic: 2, hasRoad: true },
      r.tiles.get(4) == { owner: Some("A"), traffic: 1, hasRoad: false },
    }
  })

  // ===== 枠開始時の判定（#4、D-01、D-02） =====

  run friendOnWaypointIsPassableTest =
    init
      .then(plotWith(slot1(go("A0", [2, 3]), NoCommand)))
      .then(ResolveSlot)
      .expect(and {
        units.get("A0").pos == 3,
        units.get("A1").pos == 2,
        tiles.get(2).traffic == 1,
        ev.skippedCommands == Set(),
      })

  run friendAtDestinationIsSkippedTest =
    init
      .then(plotWith(slot1(go("A0", [2]), NoCommand)))
      .then(ResolveSlot)
      .expect(and {
        units.get("A0").pos == 1,
        ev.skippedCommands == Set({ unit: "A0", reason: FriendAtDestination }),
        // 失効しても行動は使う。
        actedThisTurn == Set("A0"),
      })

  // #4: 枠開始時に途中マスへ敵がいれば失効する。同じ枠で敵が退いても通れない。
  run enemyOnWaypointIsSkippedTest = assert({
    val r = solve(LINE7, placed((2, 4), GONE, (5, 2), (3, 4)), go("A0", [3, 4]), go("B1", [4]))
    and {
      r.events.skippedCommands == Set({ unit: "A0", reason: EnemyOnWaypoint }),
      r.units.get("A0") == unitAt("A0", 2, 4),
      r.units.get("B1") == unitAt("B1", 4, 4),
      r.tiles.get(3).traffic == 0,
    }
  })

  // #4→#1: 途中マスの敵で失効した移動は競合に参加せず、相手の移動は待機部隊への近接になる。
  run skippedMoveDoesNotCollideHeadOnTest = assert({
    val r = solve(LINE7, placed((2, 4), GONE, GONE, (3, 4)), go("A0", [3, 4]), go("B1", [2]))
    and {
      r.events.skippedCommands == Set({ unit: "A0", reason: EnemyOnWaypoint }),
      r.events.headOnConflicts == Set(),
      r.events.meleeCount == 1,
      r.units.get("A0") == unitAt("A0", 2, 2),
      r.units.get("B1") == unitAt("B1", 3, 2),
    }
  })

  // D-02: 枠1で押し戻された味方が到着マスに残り、枠2の予約が失効する。
  run laterSlotSkippedWhenFriendPushedBackTest =
    init
      .then(plotWith(plan([go("A1", [3]), go("A0", [2])], [go("B1", [3]), NoCommand])))
      .then(ResolveSlot)
      .expect(units.get("A1") == unitAt("A1", 2, 2))
      .then(ResolveSlot)
      .expect(and {
        units.get("A0") == unitAt("A0", 1, 4),
        ev.skippedCommands == Set({ unit: "A0", reason: FriendAtDestination }),
      })

  // D-02: 枠1で消滅した部隊の枠2の予約は失効する。
  run laterSlotSkippedWhenUnitDiedTest = {
    val us = placed((2, 2), (1, 4), (5, 4), (3, 4))
    initWith(us, tilesFor(BOARD, us))
      .then(plotWith(plan([NoCommand, go("A0", [3])], [go("B1", [2]), NoCommand])))
      .then(ResolveSlot)
      .expect(and { units.get("A0") == deadUnit("A0"), units.get("B1").pos == 2 })
      .then(ResolveSlot)
      .expect(and {
        ev.skippedCommands == Set({ unit: "A0", reason: UnitDead }),
        status == Playing,
      })
  }

  // P-02: 検査を通らない重複予約が来ても、2回目は失効する。
  run duplicateCommandIsSkippedAtRuntimeTest =
    init
      .then(plotUnchecked(plan([go("A1", [3]), go("A1", [3, 4])], [NoCommand, NoCommand])))
      .then(ResolveSlot)
      .expect(units.get("A1").pos == 3)
      .then(ResolveSlot)
      .expect(and {
        units.get("A1").pos == 3,
        ev.skippedCommands == Set({ unit: "A1", reason: AlreadyActed }),
      })

  // #6・P-10: 検査を通らない経路が来ても、枠の解決で失効する。
  run invalidPathIsSkippedAtRuntimeTest = all {
    assert(solve(LINE7, placed((2, 4), GONE, GONE, GONE), go("A0", [3, 2]), NoCommand).events.skippedCommands
      == Set({ unit: "A0", reason: InvalidPath })),
    assert(solve(LINE7, placed((1, 4), GONE, GONE, GONE), go("A0", [0]), NoCommand).events.skippedCommands
      == Set({ unit: "A0", reason: InvalidPath })),
    assert(solve(LINE7, placed((1, 4), GONE, (5, 4), GONE), go("B0", [4]), NoCommand).events.skippedCommands
      == Set({ unit: "B0", reason: NotOwnUnit })),
  }

  // ===== 同着競合 =====

  run sameDestPushbackTest =
    init
      .then(plotWith(slot1(go("A1", [3]), go("B1", [3]))))
      .then(ResolveSlot)
      .expect(and {
        units.get("A1") == unitAt("A1", 2, 2),
        units.get("B1") == unitAt("B1", 4, 2),
        tiles == initialTiles(BOARD),
        ev.sameDestConflicts == Set("A1", "B1"),
        ev.meleeCount == 0,
      })

  run sameDestSoleSurvivorEntersTest = assert({
    val r = solve(LINE7, placed(GONE, (2, 4), GONE, (4, 2)), go("A1", [3]), go("B1", [3]))
    and {
      r.units.get("A1") == unitAt("A1", 3, 2),
      r.units.get("B1") == deadUnit("B1"),
      r.tiles.get(3) == { owner: Some("A"), traffic: 1, hasRoad: false },
      r.events.sameDestConflicts == Set("A1", "B1"),
      r.events.mutualKills == Set(),
    }
  })

  run sameDestSoleSurvivorMirroredTest = assert({
    val r = solve(LINE7, placed(GONE, (2, 2), GONE, (4, 4)), go("A1", [3]), go("B1", [3]))
    and {
      r.units.get("A1") == deadUnit("A1"),
      r.units.get("B1") == unitAt("B1", 3, 2),
      r.tiles.get(3).owner == Some("B"),
    }
  })

  // P-09: 相打ちでは領有も通行回数も変わらない。
  run sameDestMutualKillTest = assert({
    val us = placed(GONE, (2, 2), GONE, (4, 2))
    val r = solve(LINE7, us, go("A1", [3]), go("B1", [3]))
    and {
      r.units.get("A1") == deadUnit("A1"),
      r.units.get("B1") == deadUnit("B1"),
      r.tiles == tilesFor(LINE7, us),
      r.events.mutualKills == Set("A1", "B1"),
      r.status == Playing,
    }
  })

  // 1マス移動と2マス移動の同着。#7: 失敗した2マス移動は途中マスにも加算しない。
  run sameDestWithTwoStepPushbackTest = assert({
    val r = solve(LINE7, placed((1, 4), GONE, GONE, (4, 4)), go("A0", [2, 3]), go("B1", [3]))
    and {
      r.units.get("A0") == unitAt("A0", 1, 2),
      r.units.get("B1") == unitAt("B1", 4, 2),
      totalTraffic(r.tiles) == 0,
    }
  })

  // ===== 正面すれ違い（#1） =====

  run headOnSwapPushbackTest = assert({
    val us = placed(GONE, (2, 4), GONE, (3, 4))
    val r = solve(LINE7, us, go("A1", [3]), go("B1", [2]))
    and {
      r.units.get("A1") == unitAt("A1", 2, 2),
      r.units.get("B1") == unitAt("B1", 3, 2),
      r.tiles == tilesFor(LINE7, us),
      r.events.headOnConflicts == Set("A1", "B1"),
      r.events.meleeCount == 0,
    }
  })

  // 例 0→1→2 と 2→1 に当たる配置: A0 は 2→3→4、B1 は 4→3。
  // 枠開始時の3は空で、到着マスも異なるが、辺3-4を逆向きに通る。
  run headOnReverseEdgeTest = assert({
    val us = placed((2, 4), GONE, GONE, (4, 4))
    val r = solve(LINE7, us, go("A0", [3, 4]), go("B1", [3]))
    and {
      r.events.headOnConflicts == Set("A0", "B1"),
      r.events.sameDestConflicts == Set(),
      r.units.get("A0") == unitAt("A0", 2, 2),
      r.units.get("B1") == unitAt("B1", 4, 2),
      r.tiles == tilesFor(LINE7, us),
    }
  })

  // 両者が2マス移動で中央の辺を逆向きに通る。
  run headOnReverseMiddleEdgeTest = assert({
    val r = solve(LINE7, placed((2, 4), GONE, (5, 4), GONE), go("A0", [3, 4]), go("B0", [4, 3]))
    and {
      r.events.headOnConflicts == Set("A0", "B0"),
      r.units.get("A0") == unitAt("A0", 2, 2),
      r.units.get("B0") == unitAt("B0", 5, 2),
      totalTraffic(r.tiles) == 0,
    }
  })

  run headOnSoleSurvivorEntersTest = assert({
    val r = solve(LINE7, placed(GONE, (2, 4), GONE, (3, 2)), go("A1", [3]), go("B1", [2]))
    and {
      r.units.get("A1") == unitAt("A1", 3, 2),
      r.units.get("B1") == deadUnit("B1"),
      r.tiles.get(3).owner == Some("A"),
      r.tiles.get(3).traffic == 1,
      r.tiles.get(2).traffic == 0,
    }
  })

  run headOnMutualKillTest = assert({
    val us = placed((2, 2), GONE, (4, 2), GONE)
    val r = solve(LINE7, us, go("A0", [3, 4]), go("B0", [3, 2]))
    and {
      r.events.mutualKills == Set("A0", "B0"),
      r.tiles == tilesFor(LINE7, us),
    }
  })

  // ===== D-11 =====

  // A0 が勝つが、行き先3に第三の部隊 B0 がいるので出発元1に残る。
  run d11WinnerStaysWhenThirdUnitRemainsTest = {
    val us = placed((1, 4), (2, 4), (3, 4), (4, 2))
    initWith(us, tilesFor(BOARD, us))
      .then(plotWith(slot1(go("A0", [2, 3]), go("B1", [3, 2]))))
      .then(ResolveSlot)
      .expect(and {
        units.get("A0") == unitAt("A0", 1, 2),
        units.get("B1") == deadUnit("B1"),
        // 第三の部隊とは戦わない。
        units.get("B0") == unitAt("B0", 3, 4),
        units.get("A1") == unitAt("A1", 2, 4),
        ev.headOnConflicts == Set("A0", "B1"),
        ev.d11BlockedCount == 1,
        ev.meleeCount == 0,
        tiles == tilesFor(BOARD, us),
      })
  }

  run d11MirroredTest = assert({
    val us = placed((1, 2), (2, 4), (3, 4), (4, 4))
    val r = solve(LINE7, us, go("A0", [2, 3]), go("B1", [3, 2]))
    and {
      r.units.get("B1") == unitAt("B1", 4, 2),
      r.units.get("A0") == deadUnit("A0"),
      r.units.get("A1") == unitAt("A1", 2, 4),
      r.events.d11BlockedCount == 1,
      r.tiles == tilesFor(LINE7, us),
    }
  })

  // 行き先に第三の部隊がいても、双方生存なら通常の押し戻し。
  run d11DoesNotApplyWhenBothSurviveTest = assert({
    val r = solve(LINE7, placed((1, 4), (2, 4), (3, 4), (4, 4)), go("A0", [2, 3]), go("B1", [3, 2]))
    and {
      r.units.get("A0") == unitAt("A0", 1, 2),
      r.units.get("B1") == unitAt("B1", 4, 2),
      r.events.d11BlockedCount == 0,
    }
  })

  // ===== 近接（#2） =====

  run meleeDefenderSurvivesAndCountersTest = assert({
    val us = placed(GONE, (2, 4), GONE, (3, 4))
    val r = solve(LINE7, us, go("A1", [3]), NoCommand)
    and {
      r.units.get("A1") == unitAt("A1", 2, 2),
      r.units.get("B1") == unitAt("B1", 3, 2),
      r.tiles == tilesFor(LINE7, us),
      r.events.meleeCount == 1,
    }
  })

  run meleeKillEntersWithoutCounterTest = assert({
    val r = solve(LINE7, placed(GONE, (2, 2), GONE, (3, 2)), go("A1", [3]), NoCommand)
    and {
      // 先制で倒したので反撃を受けない。
      r.units.get("A1") == unitAt("A1", 3, 2),
      r.units.get("B1") == deadUnit("B1"),
      r.tiles.get(3).owner == Some("A"),
      r.tiles.get(3).traffic == 1,
    }
  })

  run meleeAttackerDiesByCounterTest = assert({
    val us = placed(GONE, (2, 2), GONE, (3, 4))
    val r = solve(LINE7, us, go("A1", [3]), NoCommand)
    and {
      r.units.get("A1") == deadUnit("A1"),
      r.units.get("B1") == unitAt("B1", 3, 2),
      r.tiles == tilesFor(LINE7, us),
    }
  })

  // #7: 2マス先の敵を倒せなければ、途中マスにも加算せず出発元に戻る。
  run twoStepMeleeFailureKeepsTrafficTest = assert({
    val us = placed(GONE, (2, 4), GONE, (4, 4))
    val r = solve(LINE7, us, go("A1", [3, 4]), NoCommand)
    and {
      r.units.get("A1") == unitAt("A1", 2, 2),
      r.tiles == tilesFor(LINE7, us),
    }
  })

  // 予約が失効した敵は「動かない敵」として近接の対象になる。
  run skippedEnemyIsMeleeTargetTest = assert({
    val r = solve(LINE7, placed(GONE, (3, 4), (5, 4), (4, 4)), go("A1", [4]), go("B1", [5]))
    and {
      r.events.skippedCommands == Set({ unit: "B1", reason: FriendAtDestination }),
      r.events.meleeCount == 1,
      r.units.get("A1") == unitAt("A1", 3, 2),
      r.units.get("B1") == unitAt("B1", 4, 2),
    }
  })

  // 双方が別々の待機部隊を同時に攻撃する。
  run simultaneousIndependentMeleesTest = assert({
    val r = solve(LINE7, placed((1, 4), (3, 4), (2, 4), (4, 4)), go("A1", [4]), go("B0", [1]))
    and {
      r.events.meleeCount == 2,
      UNIT_IDS.forall(id => r.units.get(id).hp == 2),
      r.units.get("A1").pos == 3,
      r.units.get("B0").pos == 2,
    }
  })

  // ===== 空くマスへの進入（#3） =====

  run dependentMoveEntersVacatedTileTest = assert({
    val r = solve(LINE7, placed(GONE, (2, 4), GONE, (3, 4)), go("A1", [3]), go("B1", [4]))
    and {
      r.units.get("A1") == unitAt("A1", 3, 4),
      r.units.get("B1") == unitAt("B1", 4, 4),
      r.events.dependentMovesSucceeded == Set("A1"),
      r.events.dependentMovesFailedToMelee == Set(),
      r.events.meleeCount == 0,
      r.tiles.get(3).owner == Some("A"),
    }
  })

  run dependentTwoStepMoveTest = assert({
    val r = solve(LINE7, placed(GONE, (2, 4), GONE, (4, 4)), go("A1", [3, 4]), go("B1", [5]))
    and {
      r.units.get("A1").pos == 4,
      r.units.get("B1").pos == 5,
      r.tiles.get(3) == { owner: None, traffic: 1, hasRoad: false },
      r.events.dependentMovesSucceeded == Set("A1"),
    }
  })

  // ===== 首都陥落と凍結（P-11） =====

  run capitalFallsOnArrivalTest = assert({
    val r = solve(LINE7, placed((4, 4), GONE, GONE, (2, 4)), go("A0", [5]), NoCommand)
    and {
      r.status == Finished,
      r.winner == WinnerA,
      r.tiles.get(5).owner == Some("A"),
    }
  })

  run capitalFallsByMeleeTest = assert({
    val r = solve(LINE7, placed((4, 4), GONE, (5, 2), GONE), go("A0", [5]), NoCommand)
    and { r.status == Finished, r.winner == WinnerA }
  })

  run capitalFallsMirroredTest = assert({
    val r = solve(LINE7, placed((4, 4), GONE, GONE, (2, 4)), NoCommand, go("B1", [1]))
    and { r.status == Finished, r.winner == WinnerB }
  })

  run simultaneousCapitalFallIsDrawTest = assert({
    val r = solve(LINE7, placed((4, 4), GONE, GONE, (2, 4)), go("A0", [5]), go("B1", [1]))
    and { r.status == Finished, r.winner == Draw }
  })

  run bothDeadIsNotFinishedTest = assert({
    val r = solve(LINE7, placed(GONE, (2, 2), GONE, (4, 2)), go("A1", [3]), go("B1", [3]))
    and { r.units.get("A1") == deadUnit("A1"), r.units.get("B1") == deadUnit("B1"), r.status == Playing, r.winner == NoWinner }
  })

  // 枠1で決着したら、枠2の予約は解決しない。
  run remainingSlotsAreSkippedAfterFinishTest = {
    val us = placed((4, 4), (2, 4), GONE, GONE)
    initWith(us, tilesFor(BOARD, us))
      .then(plotWith(plan([go("A0", [5]), go("A1", [3])], [NoCommand, NoCommand])))
      .then(ResolveSlot)
      .expect(and { status == Finished, winner == WinnerA, phase == GameOver, plots == EMPTY_PLOTS })
      .then(stayFinished)
      .expect(and {
        units.get("A1").pos == 2,
        units.get("A0").pos == 5,
        winner == WinnerA,
        invP11_FinishedIsFrozen,
      })
  }

  run finishedRejectsResolveTest = {
    val us = placed((4, 4), (2, 4), GONE, GONE)
    initWith(us, tilesFor(BOARD, us))
      .then(plotWith(plan([go("A0", [5]), go("A1", [3])], [NoCommand, NoCommand])))
      .then(ResolveSlot)
      .expect(status == Finished)
      .then(ResolveSlot.fail())
  }

  run finishedRejectsPlotTest = {
    val us = placed((4, 4), (2, 4), GONE, GONE)
    initWith(us, tilesFor(BOARD, us))
      .then(plotWith(slot1(go("A0", [5]), NoCommand)))
      .then(ResolveSlot)
      .expect(status == Finished)
      .then(plotWith(HOLD).fail())
  }

  run finishedRejectsEndTurnTest = {
    val us = placed((4, 4), (2, 4), GONE, GONE)
    initWith(us, tilesFor(BOARD, us))
      .then(plotWith(slot1(go("A0", [5]), NoCommand)))
      .then(ResolveSlot)
      .expect(status == Finished)
      .then(EndTurn.fail())
  }

  // D-12: この設定の上限（3ターン）でも時間切れで停止する。
  run timeUpAtMaxTurnsTest =
    init
      .then(MAX_TURNS.reps(_ => plotWith(HOLD).then(ResolveSlot).then(ResolveSlot).then(EndTurn)))
      .expect(and { status == Finished, winner == TimeUp, turn == MAX_TURNS })

  // ===== 過去の枠の記録の遷移検査（R1-01） =====

  // 1ターンの2枠で A1（2→3）と A0（1→2）が別々に進入する。
  pure val E1: SettledEntry = { slot: 1, unit: "A1", start: 2, dst: 3 }
  pure val E2: SettledEntry = { slot: 2, unit: "A0", start: 1, dst: 2 }
  pure val TWO_MOVES_PLOTS = plan([go("A1", [3]), go("A0", [2])], [NoCommand, NoCommand])
  pure val TWO_MOVES_UNITS = placed((2, 4), (3, 4), (5, 4), (4, 4))

  // A01-reaudit1 の反例: 枠1で A1（2）と B1（4）が3へ同着して双方押し戻し、枠2で A0 だけが 1→2→3 へ進入する。
  pure val R101_PLOTS = plan([go("A1", [3]), go("A0", [2, 3])], [go("B1", [3]), NoCommand])
  pure val R101_ACTUAL: SettledEntry = { slot: 2, unit: "A0", start: 1, dst: 3 }
  pure val R101_FORGED: SettledEntry = { slot: 1, unit: "A1", start: 3, dst: 2 }
  pure val R101_UNITS = placed((3, 4), (2, 2), (5, 4), (4, 2))

  // 予約・枠1・枠2・ターン終了の各ステップで、遷移前の期待値と遷移後の状態が一致する。
  run historyTwoMovesStepTest =
    init
      .expect(historyExpectation == { pre: true, moved: Set(), units: units })
      .then(plotWith(TWO_MOVES_PLOTS))
      .expect(historyExpectation.moved == Set(E1))
      .then(ResolveSlot)
      .expect(and {
        movedThisTurn == Set(E1),
        historyExpectation == { pre: true, moved: Set(E1, E2), units: TWO_MOVES_UNITS },
      })
      .then(ResolveSlot)
      .expect(and {
        historyStepOk({ pre: true, moved: Set(E1, E2), units: TWO_MOVES_UNITS }, movedThisTurn, units),
        historyExpectation == { pre: true, moved: Set(), units: units },
      })
      .then(EndTurn)
      .expect(movedThisTurn == Set())

  // 単一状態の検査（invMovedThisTurnIsActual・invP02）は、枠2で足した枠1の偽の進入を通してしまう。
  // 遷移の検査 historyStepOk（= propHistoryPreserved の1ステップ）はこれを拒否する。
  run historyForgedPastEntryTest =
    init.then(plotWith(R101_PLOTS)).then(ResolveSlot)
      .expect(and {
        units == placed((1, 4), (2, 2), (5, 4), (4, 2)),
        movedThisTurn == Set(),
        historyExpectation == { pre: true, moved: Set(R101_ACTUAL), units: R101_UNITS },
      })
      .then(resolveSlotForging(Set(R101_FORGED)))
      .expect(and {
        movedThisTurn == Set(R101_ACTUAL, R101_FORGED),
        units == R101_UNITS,
        invMovedThisTurnIsActual,
        invP02_OneCommandPerUnitPerTurn,
        not(historyStepOk({ pre: true, moved: Set(R101_ACTUAL), units: R101_UNITS }, movedThisTurn, units)),
        // 偽造しない遷移は受け入れる。
        historyStepOk({ pre: true, moved: Set(R101_ACTUAL), units: R101_UNITS }, Set(R101_ACTUAL), units),
      })

  // 過去の枠の記録の改変・消失・追加と、現在の枠の偽の記録・記録漏れ・盤面の食い違いを拒否する。
  run historyTamperedTest = {
    val e = { pre: true, moved: Set(E1, E2), units: TWO_MOVES_UNITS }
    all {
      assert(historyStepOk(e, Set(E1, E2), TWO_MOVES_UNITS)),
      // 過去の枠: 消失、到達先・出発元の改変、別部隊の追加。
      assert(not(historyStepOk(e, Set(E2), TWO_MOVES_UNITS))),
      assert(not(historyStepOk(e, Set({ ...E1, dst: 4 }, E2), TWO_MOVES_UNITS))),
      assert(not(historyStepOk(e, Set({ ...E1, start: 1 }, E2), TWO_MOVES_UNITS))),
      assert(not(historyStepOk(e, Set(E1, E2, { ...E1, unit: "B1", start: 4 }), TWO_MOVES_UNITS))),
      // 現在の枠: 記録漏れ、到達先の改変、偽の記録の追加。
      assert(not(historyStepOk(e, Set(E1), TWO_MOVES_UNITS))),
      assert(not(historyStepOk(e, Set(E1, { ...E2, dst: 3 }), TWO_MOVES_UNITS))),
      assert(not(historyStepOk(e, Set(E1, E2, { ...E2, unit: "B1", start: 4 }), TWO_MOVES_UNITS))),
      // 次の盤面が解決結果と違う。前提（遷移前の記録）を満たさない。
      assert(not(historyStepOk(e, Set(E1, E2), placed((1, 4), (3, 4), (5, 4), (4, 4))))),
      assert(not(historyStepOk({ ...e, pre: false }, Set(E1, E2), TWO_MOVES_UNITS))),
    }
  }

  // 解決前の記録に、解決する枠以降の記録があれば前提を満たさない。予約の前の記録は空。
  run historyPreconditionTest =
    init
      .then(plotWith(TWO_MOVES_PLOTS)).then(ResolveSlot)
      .then(resolveSlotForging(Set({ ...E1, slot: 2 })))
      .then(EndTurn)
      .expect(historyExpectation.pre)
      .then(plotWith(HOLD))
      .then(resolveSlotForging(Set({ ...E1, slot: 2 })))
      .expect(not(historyExpectation.pre))

  // TLC の負例専用（R1-01）: 枠2の解決で、まだ記録のない行動済みの A1 が、枠1に3から現在地へ
  // 進入したという偽の記録を足す。単一状態の検査はすべて通り、propHistoryPreserved だけが落ちる。
  val forgedPastEntry: Set[SettledEntry] =
    if (and {
      slot == 2,
      actedThisTurn.contains("A1"),
      units.get("A1").isAlive(),
      units.get("A1").pos != 3,
      not(movedThisTurn.exists(m => m.unit == "A1")),
    }) Set({ slot: 1, unit: "A1", start: 3, dst: units.get("A1").pos })
    else Set()

  action stepForgedHistory = any { PlotTurn, resolveSlotForging(forgedPastEntry), EndTurn, stayFinished }

  // ===== 決着後の凍結の負例（R1-02） =====

  // 枠1で A0 が B の首都5へ進入して決着する。初期化を含むアクションを定義すると TLC へ変換できない
  // （QNT409）ので、run ごとに展開する。
  pure val FINISH_UNITS = placed((4, 4), (2, 4), GONE, GONE)
  pure val FINISH_PLOTS = plan([go("A0", [5]), go("A1", [3])], [NoCommand, NoCommand])

  run finishedStaysFrozenTest =
    initWith(FINISH_UNITS, tilesFor(BOARD, FINISH_UNITS)).then(plotWith(FINISH_PLOTS)).then(ResolveSlot)
      .then(stayFinished)
      .expect(invP11_FinishedIsFrozen)

  run finishedSlotMutationTest =
    initWith(FINISH_UNITS, tilesFor(BOARD, FINISH_UNITS)).then(plotWith(FINISH_PLOTS)).then(ResolveSlot)
      .then(stayFinishedUnchecked(GameOver, 1, EMPTY_PLOTS))
      .expect(not(invP11_FinishedIsFrozen))

  run finishedPlotsMutationTest =
    initWith(FINISH_UNITS, tilesFor(BOARD, FINISH_UNITS)).then(plotWith(FINISH_PLOTS)).then(ResolveSlot)
      .then(stayFinishedUnchecked(GameOver, 0, plan([go("A1", [3]), NoCommand], [NoCommand, NoCommand])))
      .expect(not(invP11_FinishedIsFrozen))

  run finishedPhaseMutationTest =
    initWith(FINISH_UNITS, tilesFor(BOARD, FINISH_UNITS)).then(plotWith(FINISH_PLOTS)).then(ResolveSlot)
      .then(stayFinishedUnchecked(Plotting, 0, EMPTY_PLOTS))
      .expect(not(invP11_FinishedIsFrozen))

  // ===== 対称性（P-08） =====

  run symmetryOnLineTest = all {
    // 同着、すれ違い、D-11、近接、空くマスへの進入、首都陥落。
    assert(isSymmetric(LINE7, placed((1, 4), (2, 4), (5, 4), (4, 2)), go("A1", [3]), go("B1", [3]))),
    assert(isSymmetric(LINE7, placed((2, 4), GONE, GONE, (4, 4)), go("A0", [3, 4]), go("B1", [3]))),
    assert(isSymmetric(LINE7, placed((1, 4), (2, 4), (3, 4), (4, 2)), go("A0", [2, 3]), go("B1", [3, 2]))),
    assert(isSymmetric(LINE7, placed(GONE, (2, 2), GONE, (3, 4)), go("A1", [3]), NoCommand)),
    assert(isSymmetric(LINE7, placed(GONE, (2, 4), GONE, (3, 4)), go("A1", [3]), go("B1", [4]))),
    assert(isSymmetric(LINE7, placed((4, 4), GONE, GONE, (2, 4)), go("A0", [5]), go("B1", [1]))),
    assert(isSymmetric(LINE7, placed((4, 4), GONE, GONE, (2, 4)), go("A0", [5]), NoCommand)),
  }
}
