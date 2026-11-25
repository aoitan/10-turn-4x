// T00 技術検証用の最小モデル（ゲーム本体ではない）。
//
// 盤面は3ノードの一列 0 - 1 - 2。両端に各勢力1部隊を置き、中央マスの同着だけを扱う。
// 中央に入る、または双方が消滅した時点で「決着」とし、以後は状態を変えない。
// 近接攻撃・すれ違い・2マス移動・領有・通行回数・ターンは扱わない（T01のF1で扱う）。
// 1 Quintステップ = 1行動枠の解決。ゲームターンとの換算はこのモデルにはない。
module poc_minimal {
  type Unit = { pos: int, hp: int }
  type Command = Hold | Advance
  type Outcome = NotStarted | NoMove | Entered | PushedBack | SoleSurvivor | MutualKill
  type Resolution = { units: str -> Unit, outcome: Outcome, conflicts: Set[int] }

  pure val NODES = Set(0, 1, 2)
  pure val EDGES = Set((0, 1), (1, 0), (1, 2), (2, 1))
  pure val CENTER = 1
  pure val UNIT_IDS = Set("P1", "P2")
  pure val COMMANDS = Set(Hold, Advance)
  // 計画書 2.0 #8（HP4・攻撃力2）。HP2は1回競合した後の部隊に相当する。
  pure val INITIAL_HPS = Set(2, 4)
  pure val ATK = 2

  var units: str -> Unit
  var lastOutcome: Outcome
  // 同着競合が起きたことのあるマス（増えるだけ）。
  var conflictNodes: Set[int]

  pure def isAlive(u: Unit): bool = u.hp > 0

  pure def isSettled(us: str -> Unit): bool = or {
    UNIT_IDS.exists(id => us.get(id).isAlive() and us.get(id).pos == CENTER),
    UNIT_IDS.forall(id => not(us.get(id).isAlive())),
  }

  // 1行動枠の同時解決。ダメージは事前状態から同時に計算し、勢力の処理順に依存しない。
  pure def resolve(us: str -> Unit, commands: str -> Command, damage: int): Resolution = {
    val movers = UNIT_IDS.filter(id => and {
      us.get(id).isAlive(),
      commands.get(id) == Advance,
      EDGES.contains((us.get(id).pos, CENTER)),
    })
    val contested = movers.size() >= 2
    val fought = UNIT_IDS.mapBy(id =>
      if (contested and movers.contains(id))
        { ...us.get(id), hp: if (us.get(id).hp > damage) us.get(id).hp - damage else 0 }
      else
        us.get(id)
    )
    val survivors = movers.filter(id => fought.get(id).isAlive())
    // 進入できるのは、前進した部隊のうち生き残りがちょうど1体のときだけ。
    val entering = if (survivors.size() == 1) survivors else Set()
    {
      units: UNIT_IDS.mapBy(id =>
        if (entering.contains(id)) { ...fought.get(id), pos: CENTER } else fought.get(id)
      ),
      outcome:
        if (movers == Set()) NoMove
        else if (not(contested)) Entered
        else if (survivors == Set()) MutualKill
        else if (survivors.size() == 1) SoleSurvivor
        else PushedBack,
      conflicts: if (contested) Set(CENTER) else Set(),
    }
  }

  action initWith(hp1: int, hp2: int): bool = all {
    units' = Map("P1" -> { pos: 0, hp: hp1 }, "P2" -> { pos: 2, hp: hp2 }),
    lastOutcome' = NotStarted,
    conflictNodes' = Set(),
  }

  action init = {
    nondet hp1 = INITIAL_HPS.oneOf()
    nondet hp2 = INITIAL_HPS.oneOf()
    initWith(hp1, hp2)
  }

  action resolveWith(cmd1: Command, cmd2: Command, damage: int): bool = {
    val result = resolve(units, Map("P1" -> cmd1, "P2" -> cmd2), damage)
    all {
      not(isSettled(units)),
      units' = result.units,
      lastOutcome' = result.outcome,
      conflictNodes' = conflictNodes.union(result.conflicts),
    }
  }

  action stayFinished = all {
    isSettled(units),
    units' = units,
    lastOutcome' = lastOutcome,
    conflictNodes' = conflictNodes,
  }

  action resolveSlot = {
    nondet cmd1 = COMMANDS.oneOf()
    nondet cmd2 = COMMANDS.oneOf()
    resolveWith(cmd1, cmd2, ATK)
  }

  action step = any { resolveSlot, stayFinished }

  // 安全性: 生存部隊は1マス1部隊。
  val invNoStacking = UNIT_IDS.forall(a => UNIT_IDS.forall(b =>
    (a != b and units.get(a).isAlive() and units.get(b).isAlive())
      implies units.get(a).pos != units.get(b).pos
  ))

  // 時相性質: step の弱公平性を前提に、いつか必ず決着する。
  temporal eventuallySettled =
    step.weakFair((units, lastOutcome, conflictNodes)).implies(eventually(isSettled(units)))

  // 比較用: 公平性を前提に置かないと、停留（stuttering）で違反になる。
  temporal eventuallySettledWithoutFairness = eventually(isSettled(units))

  // 比較用に壊した版。違いは同着のダメージを0にした1点だけ。
  // 待機と押し戻しを交互に繰り返せるので、公平性を満たしたまま決着しない。
  action resolveSlotBroken = {
    nondet cmd1 = COMMANDS.oneOf()
    nondet cmd2 = COMMANDS.oneOf()
    resolveWith(cmd1, cmd2, 0)
  }

  action stepBroken = any { resolveSlotBroken, stayFinished }

  temporal eventuallySettledBroken =
    stepBroken.weakFair((units, lastOutcome, conflictNodes)).implies(eventually(isSettled(units)))

  // 到達可能性: 違反（=競合が起きるトレースの発見）が期待結果。
  val witnessNoConflictYet = conflictNodes == Set()

  run pushedBackTest =
    initWith(4, 4)
      .then(resolveWith(Advance, Advance, ATK))
      .expect(and {
        units == Map("P1" -> { pos: 0, hp: 2 }, "P2" -> { pos: 2, hp: 2 }),
        lastOutcome == PushedBack,
        conflictNodes == Set(CENTER),
        not(isSettled(units)),
      })

  run mutualKillTest =
    initWith(4, 4)
      .then(resolveWith(Advance, Advance, ATK))
      .then(resolveWith(Advance, Advance, ATK))
      .expect(and {
        UNIT_IDS.forall(id => units.get(id).hp == 0),
        lastOutcome == MutualKill,
        isSettled(units),
      })

  run soleSurvivorTest =
    initWith(4, 2)
      .then(resolveWith(Advance, Advance, ATK))
      .expect(and {
        units.get("P1") == { pos: CENTER, hp: 2 },
        not(units.get("P2").isAlive()),
        lastOutcome == SoleSurvivor,
      })

  // 勢力を入れ替えても対称に解決される。
  run soleSurvivorMirroredTest =
    initWith(2, 4)
      .then(resolveWith(Advance, Advance, ATK))
      .expect(and {
        not(units.get("P1").isAlive()),
        units.get("P2") == { pos: CENTER, hp: 2 },
        lastOutcome == SoleSurvivor,
      })

  run uncontestedEntryTest =
    initWith(4, 4)
      .then(resolveWith(Hold, Advance, ATK))
      .expect(and {
        units == Map("P1" -> { pos: 0, hp: 4 }, "P2" -> { pos: CENTER, hp: 4 }),
        lastOutcome == Entered,
        conflictNodes == Set(),
        isSettled(units),
      })

  run holdKeepsUnitsTest =
    initWith(4, 4)
      .then(resolveWith(Hold, Hold, ATK))
      .expect(and {
        units == Map("P1" -> { pos: 0, hp: 4 }, "P2" -> { pos: 2, hp: 4 }),
        lastOutcome == NoMove,
        not(isSettled(units)),
      })

  // 決着後は行動枠を解決できず、状態も変わらない。
  run finishedIsFrozenTest =
    initWith(4, 4)
      .then(resolveWith(Advance, Hold, ATK))
      .then(stayFinished)
      .expect(units == Map("P1" -> { pos: CENTER, hp: 4 }, "P2" -> { pos: 2, hp: 4 }))

  run finishedRejectsSlotTest =
    initWith(4, 4)
      .then(resolveWith(Advance, Hold, ATK))
      .then(resolveWith(Hold, Advance, ATK).fail())
}
