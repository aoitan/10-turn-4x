// ドメインイベント。「誰と誰が・どこで・なぜ・どの順に」を事実として持つ。
// 文言は T04 の messages.ts がこのログから組み立てる。演出情報はここに入れない。
import type {
  GameState,
  MoveIntent,
  PlayerId,
  SkipReason,
  SlotCommand,
  TileId,
  UnitId,
  UnitState,
  Winner,
} from "./types.ts"
import { PLAYER_IDS, UNIT_IDS } from "./types.ts"

export const CONFLICT_TYPES = ["SameDestination", "HeadOn"] as const
export type ConflictType = (typeof CONFLICT_TYPES)[number]

export const CONFLICT_OUTCOMES = [
  "BothPushedBack",
  "SoleSurvivorEntered",
  "SoleSurvivorBlockedByD11",
  "MutualKill",
] as const
export type ConflictOutcome = (typeof CONFLICT_OUTCOMES)[number]

export const MOVE_KIND_TAGS = ["Uncontested", "DependentVacated"] as const
export type MoveKindTag = (typeof MOVE_KIND_TAGS)[number]

export const DEFEAT_CAUSES = ["Conflict", "MeleeFirstStrike", "MeleeCounter"] as const
export type DefeatCause = (typeof DEFEAT_CAUSES)[number]

/** 1つの枠の結果の要約（F1 の SlotOutcomeSummary。フィールド名も同じ）。 */
export interface SlotStepSummary {
  /** 枠の解決でないステップでは 0。 */
  readonly slot: number
  readonly lastCommands: Readonly<Record<PlayerId, SlotCommand>>
  // lastPreSlot* と lastCommands は解決前の値の写し。解決結果から計算しない。
  readonly lastPreSlotUnits: Readonly<Record<UnitId, UnitState>>
  readonly lastPreSlotOwners: Readonly<Record<TileId, PlayerId | null>>
  readonly lastPreSlotTraffic: Readonly<Record<TileId, number>>
  readonly lastPreSlotActed: readonly UnitId[]
  readonly skippedCommands: readonly { readonly unitId: UnitId; readonly reason: SkipReason }[]
  readonly sameDestConflicts: readonly UnitId[]
  readonly headOnConflicts: readonly UnitId[]
  readonly mutualKills: readonly UnitId[]
  readonly meleeCount: number
  readonly dependentMovesSucceeded: readonly UnitId[]
  readonly dependentMovesFailedToMelee: readonly UnitId[]
  readonly d11BlockedCount: number
  readonly d13SecondCombatOccurred: boolean
  /** 進入が確定した移動。 */
  readonly settledMoves: readonly MoveIntent[]
}

interface EventBase {
  /** ゲーム開始からの通し番号。解決の順序そのもの。 */
  readonly seq: number
  readonly turn: number
}

interface SlotEventBase extends EventBase {
  readonly slot: number
}

export interface CommandSkippedEvent extends SlotEventBase {
  readonly kind: "CommandSkipped"
  readonly player: PlayerId
  readonly unitId: UnitId
  readonly reason: SkipReason
  readonly path: readonly TileId[]
}

export interface ConflictResolvedEvent extends SlotEventBase {
  readonly kind: "ConflictResolved"
  readonly conflictType: ConflictType
  readonly unitIds: readonly UnitId[]
  readonly targetTile: TileId
  readonly outcome: ConflictOutcome
  readonly winnerUnitId: UnitId | null
  /** 与えた側の部隊IDごとの、相手のHPを実際に減らした量。関わっていない部隊は 0。 */
  readonly damageDealt: Readonly<Record<UnitId, number>>
  /** D-11 で勝者を止めた、行き先に残っていた第三の部隊。 */
  readonly blockedByUnitId: UnitId | null
}

export interface MeleeResolvedEvent extends SlotEventBase {
  readonly kind: "MeleeResolved"
  readonly attackerId: UnitId
  readonly defenderId: UnitId
  readonly targetTile: TileId
  readonly attackerDamageDealt: number
  readonly defenderCounterDamage: number
  readonly attackerDied: boolean
  readonly defenderDied: boolean
  readonly attackerEntered: boolean
  /** D-13: 第1戦闘後の残HPで行われた、追従側の第2戦闘か。 */
  readonly isSecondCombatD13: boolean
}

export interface MoveResolvedEvent extends SlotEventBase {
  readonly kind: "MoveResolved"
  readonly unitId: UnitId
  readonly owner: PlayerId
  readonly from: TileId
  readonly path: readonly TileId[]
  readonly to: TileId
  readonly kindTag: MoveKindTag
}

export interface TrafficIncrementedEvent extends SlotEventBase {
  readonly kind: "TrafficIncremented"
  readonly tileId: TileId
  readonly newTraffic: number
  readonly causedByUnitId: UnitId
}

export interface RoadBuiltEvent extends SlotEventBase {
  readonly kind: "RoadBuilt"
  readonly tileId: TileId
  readonly newTraffic: number
}

export interface TileClaimedEvent extends SlotEventBase {
  readonly kind: "TileClaimed"
  readonly tileId: TileId
  readonly previousOwner: PlayerId | null
  readonly newOwner: PlayerId
  /** 他勢力の領土を奪ったか。 */
  readonly captured: boolean
}

export interface UnitDefeatedEvent extends SlotEventBase {
  readonly kind: "UnitDefeated"
  readonly unitId: UnitId
  readonly owner: PlayerId
  readonly atTile: TileId
  readonly cause: DefeatCause
}

export interface CapitalCapturedEvent extends SlotEventBase {
  readonly kind: "CapitalCaptured"
  readonly tileId: TileId
  readonly capitalOf: PlayerId
  readonly capturedBy: PlayerId
}

export interface SlotResolvedEvent extends SlotEventBase {
  readonly kind: "SlotResolved"
  readonly summary: SlotStepSummary
}

export interface TurnEndedEvent extends EventBase {
  readonly kind: "TurnEnded"
  /** 時間切れで終わるときは null。 */
  readonly nextTurn: number | null
  readonly timedOut: boolean
}

export interface GameFinishedEvent extends SlotEventBase {
  readonly kind: "GameFinished"
  readonly winner: Winner
  readonly territoryCounts: Readonly<Record<PlayerId, number>>
}

export type GameEvent =
  | CommandSkippedEvent
  | ConflictResolvedEvent
  | MeleeResolvedEvent
  | MoveResolvedEvent
  | TrafficIncrementedEvent
  | RoadBuiltEvent
  | TileClaimedEvent
  | UnitDefeatedEvent
  | CapitalCapturedEvent
  | SlotResolvedEvent
  | TurnEndedEvent
  | GameFinishedEvent

export const GAME_EVENT_KINDS = [
  "CommandSkipped",
  "ConflictResolved",
  "MeleeResolved",
  "MoveResolved",
  "TrafficIncremented",
  "RoadBuilt",
  "TileClaimed",
  "UnitDefeated",
  "CapitalCaptured",
  "SlotResolved",
  "TurnEnded",
  "GameFinished",
] as const satisfies readonly GameEvent["kind"][]

/** 指定した kind のイベントだけを、元の順序のまま型を絞って返す。 */
export function eventsOfKind<K extends GameEvent["kind"]>(
  events: readonly GameEvent[],
  kind: K,
): readonly Extract<GameEvent, { readonly kind: K }>[] {
  return events.filter((event): event is Extract<GameEvent, { readonly kind: K }> => event.kind === kind)
}

/**
 * 枠の解決ではないステップの要約（F1 の emptyEvents）。slot は 0、集合とカウントは空・0。
 * 解決前の写しは入力と同じ値で、入力とは別の配列・オブジェクトにする。
 */
export function createEmptySlotSummary(
  state: Pick<GameState, "units" | "tiles" | "actedThisTurn">,
): SlotStepSummary {
  const lastPreSlotUnits = {} as Record<UnitId, UnitState>
  for (const id of UNIT_IDS) {
    const unit = state.units[id]
    if (unit !== undefined) lastPreSlotUnits[id] = { ...unit }
  }
  const lastPreSlotOwners: Record<TileId, PlayerId | null> = {}
  const lastPreSlotTraffic: Record<TileId, number> = {}
  for (const key of Object.keys(state.tiles)) {
    const id = Number(key)
    lastPreSlotOwners[id] = state.tiles[id].owner
    lastPreSlotTraffic[id] = state.tiles[id].traffic
  }
  const noCommand: SlotCommand = { type: "NoCommand" }
  const lastCommands = {} as Record<PlayerId, SlotCommand>
  for (const player of PLAYER_IDS) lastCommands[player] = noCommand
  return {
    slot: 0,
    lastCommands,
    lastPreSlotUnits,
    lastPreSlotOwners,
    lastPreSlotTraffic,
    lastPreSlotActed: [...state.actedThisTurn],
    skippedCommands: [],
    sameDestConflicts: [],
    headOnConflicts: [],
    mutualKills: [],
    meleeCount: 0,
    dependentMovesSucceeded: [],
    dependentMovesFailedToMelee: [],
    d11BlockedCount: 0,
    d13SecondCombatOccurred: false,
    settledMoves: [],
  }
}
