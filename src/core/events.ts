// ドメインイベント（v0.3 逐次行動）。「誰が・どこで・何をしたか」を事実として持つ。
// 文言は後続の messages.ts がこのログから組み立てる。演出情報はここに入れない。
import type { PlayerId, TileId, UnitId, VictoryReason, VpBreakdown, Winner } from "./types.ts"

interface EventBase {
  /** ゲーム開始からの通し番号。解決の順序そのもの。 */
  readonly seq: number
  readonly turn: number
}

export interface UnitSteppedEvent extends EventBase {
  readonly kind: "UnitStepped"
  readonly unitId: UnitId
  readonly owner: PlayerId
  readonly from: TileId
  readonly to: TileId
  readonly newTraffic: number
}

export interface MeleeCombatResolvedEvent extends EventBase {
  readonly kind: "MeleeCombatResolved"
  readonly attackerId: UnitId
  readonly defenderId: UnitId
  readonly targetTile: TileId
  /** 攻撃側が与えたダメージ（先制）。 */
  readonly attackerDamageDealt: number
  /** 防衛側が反撃で与えたダメージ。先制で倒れたら 0。 */
  readonly defenderCounterDamage: number
  readonly attackerDied: boolean
  readonly defenderDied: boolean
  /** 防衛側を倒して targetTile へ進入したか。 */
  readonly attackerEntered: boolean
}

export interface RoadBuiltEvent extends EventBase {
  readonly kind: "RoadBuilt"
  readonly tileId: TileId
  readonly newTraffic: number
}

export interface UnitDefeatedEvent extends EventBase {
  readonly kind: "UnitDefeated"
  readonly unitId: UnitId
  readonly owner: PlayerId
  readonly atTile: TileId
  readonly cause: "MeleeFirstStrike" | "MeleeCounter"
}

export interface TilesCapturedAtTurnEndEvent extends EventBase {
  readonly kind: "TilesCapturedAtTurnEnd"
  readonly player: PlayerId
  readonly tileId: TileId
  readonly unitId: UnitId
  readonly previousOwner: PlayerId | null
  /** 他勢力の領有を奪ったか。 */
  readonly captured: boolean
}

export interface PlayerTurnEndedEvent extends EventBase {
  readonly kind: "PlayerTurnEnded"
  readonly player: PlayerId
}

export interface TurnAdvancedEvent extends EventBase {
  readonly kind: "TurnAdvanced"
  readonly nextTurn: number
  readonly nextPlayer: PlayerId
}

export interface FirstArrivalIncomeGrantedEvent extends EventBase {
  readonly kind: "FirstArrivalIncomeGranted"
  readonly player: PlayerId
  readonly tileId: TileId
  readonly unitId: UnitId
  readonly amount: number
  readonly newTreasury: number
}

export interface StableProductionCollectedEvent extends EventBase {
  readonly kind: "StableProductionCollected"
  readonly player: PlayerId
  readonly connectedCount: number
  readonly enclaveCount: number
  readonly connectedTileIds: readonly TileId[]
  readonly enclaveTileIds: readonly TileId[]
  readonly totalAmount: number
  readonly newTreasury: number
}

export interface UnitAutoHealedEvent extends EventBase {
  readonly kind: "UnitAutoHealed"
  readonly unitId: UnitId
  readonly owner: PlayerId
  readonly tileId: TileId
  readonly amount: number
  readonly newHp: number
}

export interface GameEndedEvent extends EventBase {
  readonly kind: "GameEnded"
  readonly winner: Winner
  readonly victoryReason: VictoryReason
  readonly territoryCounts: Readonly<Record<PlayerId, number>>
  readonly connectedCounts?: Readonly<Record<PlayerId, number>>
  readonly treasury?: Readonly<Record<PlayerId, number>>
  readonly vpBreakdown?: Readonly<Record<PlayerId, VpBreakdown>>
}

export type GameEvent =
  | UnitSteppedEvent
  | MeleeCombatResolvedEvent
  | RoadBuiltEvent
  | UnitDefeatedEvent
  | TilesCapturedAtTurnEndEvent
  | PlayerTurnEndedEvent
  | TurnAdvancedEvent
  | FirstArrivalIncomeGrantedEvent
  | StableProductionCollectedEvent
  | UnitAutoHealedEvent
  | GameEndedEvent

/** seq と turn を除いたイベント本体（kind ごとに分配する）。解決関数はこれを EventSink へ渡す。 */
export type GameEventBody = GameEvent extends infer E ? (E extends GameEvent ? Omit<E, "seq" | "turn"> : never) : never

/** イベントの受け取り口。seq・turn の採番と凍結は受け取り側（resolver の EventLog）が行う。 */
export interface EventSink {
  push(event: GameEventBody): void
}

export const GAME_EVENT_KINDS = [
  "UnitStepped",
  "MeleeCombatResolved",
  "RoadBuilt",
  "UnitDefeated",
  "TilesCapturedAtTurnEnd",
  "PlayerTurnEnded",
  "TurnAdvanced",
  "FirstArrivalIncomeGranted",
  "StableProductionCollected",
  "UnitAutoHealed",
  "GameEnded",
] as const satisfies readonly GameEvent["kind"][]

export type GameEventKind = GameEvent["kind"]

export function isGameEventKind(value: string): value is GameEventKind {
  return (GAME_EVENT_KINDS as readonly string[]).includes(value)
}

/** 型ガード: 指定した kind のイベントか。 */
export function isEventOfKind<K extends GameEventKind>(
  event: GameEvent,
  kind: K,
): event is Extract<GameEvent, { readonly kind: K }> {
  return event.kind === kind
}

/** 指定した kind のイベントだけを、元の順序のまま型を絞って返す。 */
export function eventsOfKind<K extends GameEventKind>(
  events: readonly GameEvent[],
  kind: K,
): readonly Extract<GameEvent, { readonly kind: K }>[] {
  return events.filter((event): event is Extract<GameEvent, { readonly kind: K }> => event.kind === kind)
}
