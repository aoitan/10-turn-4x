// 1行動枠の同時解決（順序非依存のマイクロフェーズ）。formal/f1_slot_movement.qnt の f1_rules に対応する。
// 部隊は UNIT_IDS、勢力は PLAYER_IDS の順に並べるだけで、並び順を規則の判定には使わない（P-08）。
import type { GameState, MoveIntent, PlayerId, SkipReason, SlotCommand, TileId, UnitId, UnitState } from "./types.ts"
import { PLAYER_IDS, UNIT_IDS } from "./types.ts"
import { findUnit, isAlive, isValidPath } from "./validation.ts"
import type { RuleContext } from "./validation.ts"

type Units = Readonly<Record<UnitId, UnitState>>

/** 枠の解決に必要な状態（F1 の BoardState）。 */
export type SlotBoardState = Pick<GameState, "units" | "tiles" | "actedThisTurn">
/** 1枠分の両勢力のコマンド。 */
export type SlotCommands = Readonly<Record<PlayerId, SlotCommand>>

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
