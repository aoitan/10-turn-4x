// 1行動枠の同時解決（順序非依存のマイクロフェーズ）。formal/f1_slot_movement.qnt の f1_rules に対応する。
// 部隊は UNIT_IDS、勢力は PLAYER_IDS の順に並べるだけで、並び順を規則の判定には使わない（P-08）。
import type { ConflictOutcome, DefeatCause, GameEvent } from "./events.ts"
import type { GameState, MoveIntent, PlayerId, SkipReason, SlotCommand, TileId, UnitId, UnitState } from "./types.ts"
import { PLAYER_IDS, UNIT_IDS } from "./types.ts"
import { findUnit, isAlive, isValidPath } from "./validation.ts"
import type { RuleContext } from "./validation.ts"

type Units = Readonly<Record<UnitId, UnitState>>

/** 枠の解決に必要な状態（F1 の BoardState）。 */
export type SlotBoardState = Pick<GameState, "units" | "tiles" | "actedThisTurn">
/** 1枠分の両勢力のコマンド。 */
export type SlotCommands = Readonly<Record<PlayerId, SlotCommand>>

/** 通し番号・ターン・枠を振る前のイベント。 */
export type SlotEventDraft = GameEvent extends infer E
  ? E extends GameEvent
    ? Omit<E, "seq" | "turn" | "slot">
    : never
  : never

const inUnitOrder = (ids: Iterable<UnitId>): UnitId[] => {
  const set = new Set(ids)
  return UNIT_IDS.filter((id) => set.has(id))
}
const byUnitOrder = (a: UnitId, b: UnitId): number => UNIT_IDS.indexOf(a) - UNIT_IDS.indexOf(b)

const isAt = (unit: UnitState, tile: TileId): boolean => isAlive(unit) && unit.pos === tile
const unitsAt = (units: Units, tile: TileId): UnitId[] => UNIT_IDS.filter((id) => isAt(units[id], tile))
const isOccupied = (units: Units, tile: TileId): boolean => unitsAt(units, tile).length > 0

// ---- Phase 1: 意図の収集（枠開始時の状態だけで判定する） ----

export interface SkippedCommand {
  readonly player: PlayerId
  readonly unitId: UnitId
  readonly reason: SkipReason
  readonly path: readonly TileId[]
}

export interface CollectedIntents {
  readonly intents: readonly MoveIntent[]
  readonly skipped: readonly SkippedCommand[]
  /** 行動済みに数える部隊。失効も含み、NotOwnUnit だけを除く。 */
  readonly commanded: readonly UnitId[]
}

/** 失効の理由。有効なら null。判定順は F1 の skipReasons と同じ。 */
function findSkipReason(
  context: RuleContext,
  board: SlotBoardState,
  player: PlayerId,
  unitId: UnitId,
  path: readonly TileId[],
): SkipReason | null {
  const unit = findUnit(board.units, unitId)
  if (unit === undefined || unit.owner !== player) return "NotOwnUnit"
  if (!isAlive(unit)) return "UnitDead"
  if (board.actedThisTurn.includes(unitId)) return "AlreadyActed"
  if (!isValidPath(context, unit.pos, path)) return "InvalidPath"
  const dst = path[path.length - 1]
  const waypoints = path.slice(0, -1)
  if (unitsAt(board.units, dst).some((id) => board.units[id].owner === player)) return "FriendAtDestination"
  // #4: 途中マスの敵。味方は通過できる。
  if (waypoints.some((tile) => unitsAt(board.units, tile).some((id) => board.units[id].owner !== player))) {
    return "EnemyOnWaypoint"
  }
  return null
}

export function collectSlotIntents(
  context: RuleContext,
  board: SlotBoardState,
  commands: SlotCommands,
): CollectedIntents {
  const intents: MoveIntent[] = []
  const skipped: SkippedCommand[] = []
  const commanded: UnitId[] = []
  for (const player of PLAYER_IDS) {
    const command = commands[player]
    if (command.type === "NoCommand") continue
    const { unitId } = command
    const path = [...command.path]
    const reason = findSkipReason(context, board, player, unitId, path)
    if (reason === null) {
      intents.push({ unitId, owner: player, start: board.units[unitId].pos, path, dst: path[path.length - 1] })
    } else {
      skipped.push({ player, unitId, reason, path })
    }
    if (reason !== "NotOwnUnit") commanded.push(unitId)
  }
  return { intents, skipped, commanded: inUnitOrder(commanded) }
}

// ---- Phase 2: 競合の分類（勢力の処理順に依存しない） ----

export type MoveKind =
  | "SameDestinationConflict"
  | "HeadOnConflict"
  | "DependentMove"
  | "MeleeAttack"
  | "UncontestedMove"

export interface ClassifiedMove {
  readonly intent: MoveIntent
  readonly kind: MoveKind
  /** 競合の相手。競合でなければ空。 */
  readonly foes: readonly UnitId[]
}

/** 経路が通る向きつきの辺。 */
const directedEdges = (intent: MoveIntent): (readonly [TileId, TileId])[] =>
  intent.path.map((tile, i) => [i === 0 ? intent.start : intent.path[i - 1], tile] as const)

/** #1: 位置の交換、または同じ辺の逆向き通行。途中マスの共有だけでは競合しない。 */
function isHeadOn(a: MoveIntent, b: MoveIntent): boolean {
  if (a.start === b.dst && b.start === a.dst) return true
  const edgesOfB = directedEdges(b)
  return directedEdges(a).some(([from, to]) => edgesOfB.some(([p, q]) => p === to && q === from))
}

function classifyOne(units: Units, intent: MoveIntent, enemies: readonly MoveIntent[]): ClassifiedMove {
  const foesOf = (list: readonly MoveIntent[]): UnitId[] => inUnitOrder(list.map((enemy) => enemy.unitId))
  const sameDestination = enemies.filter((enemy) => enemy.dst === intent.dst)
  if (sameDestination.length > 0) return { intent, kind: "SameDestinationConflict", foes: foesOf(sameDestination) }
  const headOn = enemies.filter((enemy) => isHeadOn(intent, enemy))
  if (headOn.length > 0) return { intent, kind: "HeadOnConflict", foes: foesOf(headOn) }
  if (enemies.some((enemy) => enemy.start === intent.dst)) return { intent, kind: "DependentMove", foes: [] }
  if (isOccupied(units, intent.dst)) return { intent, kind: "MeleeAttack", foes: [] }
  return { intent, kind: "UncontestedMove", foes: [] }
}

/** 有効な意図だけを受け取る。失効した移動は競合に参加しない（#4→#1）。 */
export function classifyMoveConflicts(
  board: Pick<SlotBoardState, "units">,
  intents: readonly MoveIntent[],
): readonly ClassifiedMove[] {
  return intents
    .map((intent) =>
      classifyOne(
        board.units,
        intent,
        intents.filter((other) => other.owner !== intent.owner),
      ),
    )
    .sort((a, b) => byUnitOrder(a.intent.unitId, b.intent.unitId))
}

// ---- Phase 3: 移動と戦闘 ----

export interface CombatResult {
  readonly units: Units
  /** 進入が確定した移動。 */
  readonly entered: readonly MoveIntent[]
  readonly mutualKills: readonly UnitId[]
  readonly meleeCount: number
  readonly dependentSucceeded: readonly UnitId[]
  readonly dependentFailed: readonly UnitId[]
  readonly d11Blocked: readonly UnitId[]
  readonly secondCombat: boolean
  readonly events: readonly SlotEventDraft[]
}

const mapUnits = (units: Units, update: (unit: UnitState) => UnitState): Units =>
  Object.fromEntries(UNIT_IDS.map((id) => [id, update(units[id])])) as Record<UnitId, UnitState>

const damaged = (unit: UnitState, amount: number): UnitState => ({ ...unit, hp: Math.max(0, unit.hp - amount) })

const moveUnits = (units: Units, entered: readonly MoveIntent[]): Units =>
  mapUnits(units, (unit) => {
    const move = entered.find((intent) => intent.unitId === unit.id)
    return move === undefined ? unit : { ...unit, pos: move.dst }
  })

/** HPを実際に減らした量。 */
const lostHp = (before: Units, after: Units, id: UnitId): number => before[id].hp - after[id].hp

const defeatedDraft = (unit: UnitState, cause: DefeatCause): SlotEventDraft => ({
  kind: "UnitDefeated",
  unitId: unit.id,
  owner: unit.owner,
  atTile: unit.pos,
  cause,
})

interface ConflictStage {
  readonly units: Units
  readonly mutualKills: readonly UnitId[]
  readonly d11Blocked: readonly UnitId[]
  readonly events: readonly SlotEventDraft[]
}

/** 同着・正面すれ違い。事前HPから同時にダメージを与える（防御ボーナスなし）。 */
function resolveConflicts(context: RuleContext, before: Units, classified: readonly ClassifiedMove[]): ConflictStage {
  const conflicts = classified.filter((move) => move.foes.length > 0)
  const clashed = mapUnits(before, (unit) =>
    conflicts.some((move) => move.foes.includes(unit.id)) ? damaged(unit, context.config.attackPower) : unit,
  )
  const survives = (id: UnitId): boolean => isAlive(clashed[id])
  const winners = conflicts.filter((move) => survives(move.intent.unitId) && !move.foes.some(survives))
  // D-11: 行き先に第三の部隊が残っていれば、勝者は出発元に残る。
  const blocked = winners.filter((move) => isOccupied(clashed, move.intent.dst))
  const entries = winners.filter((move) => !blocked.includes(move)).map((move) => move.intent)

  const events: SlotEventDraft[] = []
  for (const move of conflicts) {
    for (const foeId of move.foes) {
      // 同じ組を2回出さない。
      if (byUnitOrder(move.intent.unitId, foeId) > 0) continue
      const pair = [move.intent.unitId, foeId]
      const winner = winners.find((w) => pair.includes(w.intent.unitId))
      const isBlocked = winner !== undefined && blocked.includes(winner)
      const outcome: ConflictOutcome =
        winner !== undefined
          ? isBlocked
            ? "SoleSurvivorBlockedByD11"
            : "SoleSurvivorEntered"
          : pair.some(survives)
            ? "BothPushedBack"
            : "MutualKill"
      const damageDealt = Object.fromEntries(UNIT_IDS.map((id) => [id, 0])) as Record<UnitId, number>
      damageDealt[move.intent.unitId] = lostHp(before, clashed, foeId)
      damageDealt[foeId] = lostHp(before, clashed, move.intent.unitId)
      events.push({
        kind: "ConflictResolved",
        conflictType: move.kind === "SameDestinationConflict" ? "SameDestination" : "HeadOn",
        unitIds: pair,
        // すれ違いは行き先が2つある。勝者の行き先、勝者がいなければ unitIds の先頭の行き先を書く。
        targetTile: (winner ?? move).intent.dst,
        outcome,
        winnerUnitId: winner?.intent.unitId ?? null,
        damageDealt,
        blockedByUnitId: isBlocked ? unitsAt(clashed, winner.intent.dst)[0] : null,
      })
      for (const id of pair) if (!survives(id)) events.push(defeatedDraft(before[id], "Conflict"))
    }
  }
  return {
    units: moveUnits(clashed, entries),
    mutualKills: conflicts
      .filter((move) => !survives(move.intent.unitId) && move.foes.some((foe) => !survives(foe)))
      .map((move) => move.intent.unitId),
    d11Blocked: blocked.map((move) => move.intent.unitId),
    events,
  }
}

interface SettleStage {
  readonly units: Units
  readonly attackers: readonly UnitId[]
  readonly defenders: readonly UnitId[]
  readonly events: readonly SlotEventDraft[]
}

/**
 * 行き先に敵が残っていれば近接（先制→生存時のみ反撃）、空いていれば進入する。撃破したときも進入する。
 * 敵は渡された盤面の残HPで戦う（D-13）。fought はこれより前に同じ枠で近接した部隊。
 */
function settle(
  context: RuleContext,
  before: Units,
  movers: readonly MoveIntent[],
  kindTag: "Uncontested" | "DependentVacated",
  fought: readonly UnitId[],
): SettleStage {
  const { attackPower } = context.config
  // 1マス1部隊（P-01）なので、1つの移動が攻撃する相手は高々1体。
  const targetOf = (intent: MoveIntent): UnitId | undefined =>
    unitsAt(before, intent.dst).find((id) => before[id].owner !== intent.owner)
  const attacks = movers.flatMap((intent) => {
    const defenderId = targetOf(intent)
    return defenderId === undefined ? [] : [{ intent, defenderId }]
  })
  const struck = mapUnits(before, (unit) =>
    attacks.some(({ defenderId }) => defenderId === unit.id) ? damaged(unit, attackPower) : unit,
  )
  const countered = mapUnits(struck, (unit) =>
    attacks.some(({ intent, defenderId }) => intent.unitId === unit.id && isAlive(struck[defenderId]))
      ? damaged(unit, attackPower)
      : unit,
  )
  const entered = movers.filter((intent) => !isOccupied(countered, intent.dst))

  const events: SlotEventDraft[] = []
  for (const intent of movers) {
    const attack = attacks.find((a) => a.intent === intent)
    if (attack === undefined) {
      if (!entered.includes(intent)) continue
      const { unitId, owner, start, path, dst } = intent
      events.push({ kind: "MoveResolved", unitId, owner, from: start, path, to: dst, kindTag })
      continue
    }
    const { defenderId } = attack
    const attackerId = intent.unitId
    const attackerDied = !isAlive(countered[attackerId])
    const defenderDied = !isAlive(struck[defenderId])
    events.push({
      kind: "MeleeResolved",
      attackerId,
      defenderId,
      targetTile: intent.dst,
      attackerDamageDealt: lostHp(before, struck, defenderId),
      defenderCounterDamage: lostHp(struck, countered, attackerId),
      attackerDied,
      defenderDied,
      attackerEntered: entered.includes(intent),
      isSecondCombatD13: fought.includes(defenderId),
    })
    if (defenderDied) events.push(defeatedDraft(before[defenderId], "MeleeFirstStrike"))
    if (attackerDied) events.push(defeatedDraft(before[attackerId], "MeleeCounter"))
  }
  return {
    units: moveUnits(countered, entered),
    attackers: inUnitOrder(attacks.map(({ intent }) => intent.unitId)),
    defenders: inUnitOrder(attacks.map(({ defenderId }) => defenderId)),
    events,
  }
}

/** P-01 の自己検査。生存部隊が同じマスに重なっていたら、規則の実装が壊れている。 */
function assertNoStacking(units: Units): void {
  const occupant = new Map<TileId, UnitId>()
  for (const id of UNIT_IDS) {
    const unit = units[id]
    if (!isAlive(unit)) continue
    const other = occupant.get(unit.pos)
    if (other !== undefined) throw new Error(`P-01 違反: ${other} と ${id} がマス ${unit.pos} に重なっている`)
    occupant.set(unit.pos, id)
  }
}

export function applyMovementAndCombat(
  context: RuleContext,
  board: Pick<SlotBoardState, "units">,
  classified: readonly ClassifiedMove[],
): CombatResult {
  const moves = [...classified].sort((a, b) => byUnitOrder(a.intent.unitId, b.intent.unitId))
  const intentsOf = (...moveKinds: MoveKind[]): MoveIntent[] =>
    moves.filter((move) => moveKinds.includes(move.kind)).map((move) => move.intent)

  const conflict = resolveConflicts(context, board.units, moves)
  const direct = settle(context, conflict.units, intentsOf("MeleeAttack", "UncontestedMove"), "Uncontested", [])
  // #3: 空く予定のマスへの移動は、相手の結果が出た盤面と残HPで解決する（D-13）。
  const dependents = intentsOf("DependentMove")
  const fought = [...direct.attackers, ...direct.defenders]
  const follow = settle(context, direct.units, dependents, "DependentVacated", fought)

  const units = mapUnits(follow.units, (unit) =>
    isAlive(unit) ? unit : { ...unit, pos: context.config.offBoardTileId },
  )
  assertNoStacking(units)
  return {
    units,
    // 到着マスは出発元と異なる（#6）ので、到着マスにいれば進入している。
    entered: moves.map((move) => move.intent).filter((intent) => isAt(units[intent.unitId], intent.dst)),
    mutualKills: conflict.mutualKills,
    meleeCount: direct.attackers.length + follow.attackers.length,
    dependentSucceeded: dependents.map((intent) => intent.unitId).filter((id) => !follow.attackers.includes(id)),
    dependentFailed: follow.attackers,
    d11Blocked: conflict.d11Blocked,
    secondCombat: follow.defenders.some((id) => fought.includes(id)),
    events: [...conflict.events, ...direct.events, ...follow.events],
  }
}
