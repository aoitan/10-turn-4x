// M4a-T03 の戦闘補完トレース用（formal/f4_domestic_combat.qnt は変えずに import する）。
//
// f4_mbt の素のランダム実行では、StepMove・MeleeAttack の nondet（部隊 × 全マス）がほとんど外れて手番終了ばかりが選ばれ、
// 50本で攻撃が1回しか起きない（M4a-T01 §8。f4_two_turns でも30本で1回だった、M4a-T03 実測）。
// そこで、機械の操作（stepMoveWith・meleeAttackWith・buildWith・recruitAct・EndPlayerTurn・stayFinished）をそのまま使い、
// nondet の値域だけを「その状態で実行できる引数」に絞ったガイド付き step を定義する。手番終了は、攻撃できる組がないときだけ選ぶ。
// どれも f4_machine の step の部分関係なので、生成したトレースは同じ定数の f4_machine で到達可能であり、TS コアとの照合にそのまま使える。
// mbt::actionTaken は CombatMove などの名前になるので、照合側（tests/mbt/f4-replay-runner.ts）が機械の操作名へ読み替える。
module f4_combat_mbt {
  import f4_types.* from "../../../formal/f4_domestic_combat"
  import f4_rules.* from "../../../formal/f4_domestic_combat"
  import f4_machine(
    BOARD = BOARD_2X6_F4, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false,
    TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true, CFG = F4_MODEL_CONFIG,
  ).* from "../../../formal/f4_domestic_combat"

  def movable(id: UnitId, dst: TileId): bool = and { canAct(id), canStepMove(G, units, activePlayer, remainingSlots, id, dst) }
  def attackable(id: UnitId, target: TileId): bool = and { canAct(id), canMeleeAttack(G, units, activePlayer, remainingSlots, id, target) }
  def attackAvailable: bool = PLOTTABLE.exists(id => G.tiles.exists(t => attackable(id, t)))

  action CombatMove = {
    nondet id = PLOTTABLE.filter(id => G.tiles.exists(t => movable(id, t))).oneOf()
    nondet dst = G.tiles.filter(t => movable(id, t)).oneOf()
    stepMoveWith(id, dst)
  }

  action CombatAttack = {
    nondet id = PLOTTABLE.filter(id => G.tiles.exists(t => attackable(id, t))).oneOf()
    nondet target = G.tiles.filter(t => attackable(id, t)).oneOf()
    nondet crit = critChoices.oneOf()
    meleeAttackWith(id, target, crit)
  }

  action CombatBuild = {
    nondet id = PLOTTABLE.filter(id => units.get(id).owner == activePlayer and isAlive(units.get(id))).oneOf()
    nondet kind = Set(DefenseFacility).oneOf()
    buildWith(id, kind)
  }

  def moveAvailable: bool = PLOTTABLE.exists(id => G.tiles.exists(t => movable(id, t)))

  action CombatEnd = all { not(attackAvailable), not(moveAvailable), EndPlayerTurn }

  action combatStep = any { CombatMove, CombatAttack, CombatBuild, CombatEnd, stayFinished }

  // 首都への突撃: 相手首都までの歩数が減る移動だけを選ぶ（首都陥落と、途中の接敵を起こす）。
  // 歩数は BOARD_2X6_F4 の陸の上の最短距離（B 首都 11 まで。A 首都 0 までは 180 度回転 t -> 11 - t で同じ）。
  pure val DIST_TO_B: TileId -> int = Map(0 -> 6, 1 -> 5, 2 -> 4, 3 -> 3, 4 -> 2, 5 -> 99, 6 -> 99, 7 -> 4, 8 -> 3, 9 -> 2, 10 -> 1, 11 -> 0)
  pure def distToEnemyCapital(p: PlayerId, t: TileId): int = if (p == "A") DIST_TO_B.get(t) else DIST_TO_B.get(11 - t)
  def rushable(id: UnitId, dst: TileId): bool = and {
    movable(id, dst),
    distToEnemyCapital(activePlayer, dst) < distToEnemyCapital(activePlayer, units.get(id).pos),
  }
  def rushAvailable: bool = PLOTTABLE.exists(id => G.tiles.exists(t => rushable(id, t)))

  action RushMove = {
    nondet id = PLOTTABLE.filter(id => G.tiles.exists(t => rushable(id, t))).oneOf()
    nondet dst = G.tiles.filter(t => rushable(id, t)).oneOf()
    stepMoveWith(id, dst)
  }

  action RushEnd = all { not(attackAvailable), not(rushAvailable), EndPlayerTurn }

  action rushStep = any { RushMove, CombatAttack, RushEnd, stayFinished }

  // 何もせずに手番を終え続ける（このモデルの MAX_TURNS = 3 により、3T の B 手番末に同点 Draw。f4_main の turnLimitDrawTest の 3T 版）。
  action idleStep = any { EndPlayerTurn, stayFinished }
}
