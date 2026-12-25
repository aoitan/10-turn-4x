// ドメインイベント（v0.3 逐次行動）。「誰が・どこで・何をしたか」を事実として持つ。
// 文言は後続の messages.ts がこのログから組み立てる。演出情報はここに入れない。
import type {
  FacilityType,
  ObjectiveCard,
  ObjectiveId,
  PlayerId,
  RuinsRewardOption,
  TechId,
  TileId,
  UnitId,
  VictoryReason,
  VpBreakdown,
  Winner,
} from "./types.ts"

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
  /** M4a: クリティカルが成立したか。 */
  readonly isCritical?: boolean
  /** M4a: 丘の攻撃加算（適用した値）。 */
  readonly hillBonus?: number
  /** M4a: 森による被ダメージ軽減（適用した値）。 */
  readonly forestReduction?: number
  /** M4a: 防衛施設による被ダメージ軽減（適用した値）。 */
  readonly defenseReduction?: number
  /** M16（Issue #5）: 戦支度による先制攻撃加算（発動したときだけ）。 */
  readonly warPrepBonus?: number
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
  readonly cause: "MeleeFirstStrike" | "MeleeCounter" | "RangedFirstStrike" | "RangedCounter"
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
  readonly scienceAmount?: number
  readonly newScience?: number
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
  readonly scienceAmount?: number
  readonly newScience?: number
}

export interface UnitAutoHealedEvent extends EventBase {
  readonly kind: "UnitAutoHealed"
  readonly unitId: UnitId
  readonly owner: PlayerId
  readonly tileId: TileId
  readonly amount: number
  readonly newHp: number
  /**
   * M14: 回復の段階（島の状態だけが持つ）。capture_heal は手番末①の CaptureHeal、connected_heal は⑤の接続回復
   * （healAmount + AutoHealMod）、terrain_regenerate は⑤の TerrainRegenerate。
   */
  readonly sourceKind?: "capture_heal" | "connected_heal" | "terrain_regenerate"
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

export interface FacilityBuiltEvent extends EventBase {
  readonly kind: "FacilityBuilt"
  readonly player: PlayerId
  readonly tileId: TileId
  readonly unitId: UnitId
  readonly facility: FacilityType
  readonly cost: number
  readonly newTreasury: number
}

export interface FacilityDestroyedEvent extends EventBase {
  readonly kind: "FacilityDestroyed"
  readonly tileId: TileId
  readonly facility: FacilityType
  readonly previousOwner: PlayerId
  readonly newOwner: PlayerId
}

export interface UnitRecruitedEvent extends EventBase {
  readonly kind: "UnitRecruited"
  readonly player: PlayerId
  readonly unitId: UnitId
  readonly tileId: TileId
  readonly cost: number
  readonly newTreasury: number
}

export interface RecruitMisfiredEvent extends EventBase {
  readonly kind: "RecruitMisfired"
  readonly player: PlayerId
  readonly treasuryBonus: number
  readonly scienceBonus: number
  readonly newTreasury: number
  readonly newScience: number
}

export interface RuinsExploredEvent extends EventBase {
  readonly kind: "RuinsExplored"
  readonly player: PlayerId
  readonly tileId: TileId
  readonly unitId: UnitId
  readonly treasuryBonus: number
  readonly scienceBonus: number
  readonly newTreasury: number
  readonly newScience: number
  /** M5c: 選択した候補の ID（選択式報酬のときだけ）。 */
  readonly rewardId?: string
  /** M14: 獲得した永続紋章の ID（三択カードに紋章があり、獲得したときだけ）。 */
  readonly emblemGranted?: string
  /** M14: 紋章上限・重複取得で代替ボーナスへ変換したか（変換したときだけ true）。 */
  readonly fallbackApplied?: boolean
  /** M16（Issue #5）: 満タン部隊への回復代替として付与した戦支度の攻撃加算（付与したときだけ）。 */
  readonly warPrepGranted?: number
}

/** M5c: 未探索遺跡の初回領有で報酬候補を提示した（RuinsRewardChoice フェーズの開始・キューへの追加）。 */
export interface RuinsRewardOfferedEvent extends EventBase {
  readonly kind: "RuinsRewardOffered"
  readonly player: PlayerId
  readonly tileId: TileId
  readonly unitId: UnitId
  readonly candidates: readonly RuinsRewardOption[]
}

export interface RangedCombatResolvedEvent extends EventBase {
  readonly kind: "RangedCombatResolved"
  readonly attackerId: UnitId
  readonly defenderId: UnitId
  readonly fromTile: TileId
  readonly targetTile: TileId
  readonly attackerDamageDealt: number
  readonly defenderCounterDamage: number
  readonly attackerDied: boolean
  readonly defenderDied: boolean
  readonly hillBonus: number
  readonly forestReduction: number
  readonly defenseReduction: number
  readonly attackerForestReduction: number
  readonly attackerDefenseReduction: number
  /** M16（Issue #5）: 戦支度による先制攻撃加算（発動したときだけ）。 */
  readonly warPrepBonus?: number
}

export interface TechUnlockedEvent extends EventBase {
  readonly kind: "TechUnlocked"
  readonly player: PlayerId
  readonly tech: TechId
  readonly cost: number
  readonly newScience: number
  readonly capitalDefenseGranted: boolean
}

export interface TechSpreadEvent extends EventBase {
  readonly kind: "TechSpread"
  readonly player: PlayerId
  readonly tech: TechId
  readonly firstUnlockedTurn: number
  readonly capitalDefenseGranted: boolean
}

export interface AdditionalResearchCompletedEvent extends EventBase {
  readonly kind: "AdditionalResearchCompleted"
  readonly player: PlayerId
  readonly cost: number
  readonly scienceGained: number
  readonly isFumble: boolean
  readonly newTreasury: number
  readonly newScience: number
}

/** M15: T3 手番開始時にお題候補を提示した（本人のみ観測可）。 */
export interface ObjectiveOfferedEvent extends EventBase {
  readonly kind: "ObjectiveOffered"
  readonly player: PlayerId
  readonly candidates: readonly ObjectiveCard[]
}

/** M15: お題を1枚選び、選ばなかった1枚を本人のみに見せて捨てた（本人のみ観測可）。 */
export interface ObjectiveChosenEvent extends EventBase {
  readonly kind: "ObjectiveChosen"
  readonly player: PlayerId
  readonly chosen: ObjectiveCard
  readonly discarded: ObjectiveCard | null
}

/** M15: 手番終了処理でお題の達成が確定した（進行中は本人のみ観測可、決着後は全公開）。 */
export interface ObjectiveCompletedEvent extends EventBase {
  readonly kind: "ObjectiveCompleted"
  readonly player: PlayerId
  readonly objectiveId: ObjectiveId
  readonly title: string
  readonly vpBonus: number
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
  | FacilityBuiltEvent
  | FacilityDestroyedEvent
  | UnitRecruitedEvent
  | RecruitMisfiredEvent
  | RuinsExploredEvent
  | RuinsRewardOfferedEvent
  | RangedCombatResolvedEvent
  | TechUnlockedEvent
  | TechSpreadEvent
  | AdditionalResearchCompletedEvent
  | ObjectiveOfferedEvent
  | ObjectiveChosenEvent
  | ObjectiveCompletedEvent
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
  "FacilityBuilt",
  "FacilityDestroyed",
  "UnitRecruited",
  "RecruitMisfired",
  "RuinsExplored",
  "RuinsRewardOffered",
  "RangedCombatResolved",
  "TechUnlocked",
  "TechSpread",
  "AdditionalResearchCompleted",
  "ObjectiveOffered",
  "ObjectiveChosen",
  "ObjectiveCompleted",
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
