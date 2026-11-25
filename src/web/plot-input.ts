// 1人で両軍（A と B）の2枠を予約入力・編集するための状態遷移（純粋ロジック）。
// DOM に触れない。文言は持たず、案内は InputHint のデータで返し、文字にするのは messages.ts。
import type { EngineState } from "../core/engine.ts"
import type { RuleConfig } from "../core/ruleset.ts"
import type { PlayerId, SlotCommand, TileId, TurnPlot, UnitId } from "../core/types.ts"
import { UNIT_IDS } from "../core/types.ts"

/** 入力を受け付けなかった理由や、次の操作の案内。 */
export type InputHint =
  | { readonly kind: "NotPlotting" }
  | { readonly kind: "NoActiveSlot" }
  | { readonly kind: "SelectUnitFirst" }
  | { readonly kind: "NotOwnUnit"; readonly unitId: UnitId; readonly player: PlayerId }
  | { readonly kind: "UnitAlreadyAssigned"; readonly unitId: UnitId; readonly slot: number }
  | { readonly kind: "NotAdjacent"; readonly tile: TileId }
  | { readonly kind: "Impassable"; readonly tile: TileId }
  | { readonly kind: "RoundTrip"; readonly tile: TileId }
  | { readonly kind: "PathFull" }
  | { readonly kind: "NoEmptySlot"; readonly player: PlayerId }

export interface ActiveSlot {
  readonly player: PlayerId
  /** 1始まり。 */
  readonly slot: number
}

export interface PlotInput {
  /** 入力中の予約。確定前は何度でも書き換える。 */
  readonly draft: TurnPlot
  /** 入力先の枠。 */
  readonly active: ActiveSlot | null
  /** 経路を入力中の部隊。 */
  readonly selectedUnit: UnitId | null
  /**
   * 不正入力モード。有効だと、同じ部隊の重複割当・相手の部隊・非隣接・海や山・往復をそのまま入力でき、
   * 確定時にエンジンの理由つき拒否を確かめられる。経路は上限より1マス長く入力できる。
   */
  readonly relaxed: boolean
  /** 直前の操作で受け付けなかった理由。 */
  readonly hint: InputHint | null
}

const NO_COMMAND: SlotCommand = Object.freeze({ type: "NoCommand" })

const emptyDraft = (config: RuleConfig): TurnPlot => ({
  A: Array.from({ length: config.slotsPerTurn }, () => NO_COMMAND),
  B: Array.from({ length: config.slotsPerTurn }, () => NO_COMMAND),
})

export function createPlotInput(config: RuleConfig): PlotInput {
  return { draft: emptyDraft(config), active: null, selectedUnit: null, relaxed: false, hint: null }
}

/** 下書きと選択を空に戻す。不正入力モードは保つ。 */
export function resetDraft(input: PlotInput, config: RuleConfig): PlotInput {
  return { ...createPlotInput(config), relaxed: input.relaxed }
}

export function setRelaxed(input: PlotInput, relaxed: boolean): PlotInput {
  return { ...input, relaxed, hint: null }
}

export function toTurnPlot(input: PlotInput): TurnPlot {
  const copy = (commands: TurnPlot[PlayerId]): TurnPlot[PlayerId] =>
    commands.map((command) => (command.type === "NoCommand" ? command : { ...command, path: [...command.path] }))
  return { A: copy(input.draft.A), B: copy(input.draft.B) }
}

function withCommand(draft: TurnPlot, active: ActiveSlot, command: SlotCommand): TurnPlot {
  const replaced = draft[active.player].map((existing, index) => (index === active.slot - 1 ? command : existing))
  return { ...draft, [active.player]: replaced }
}

const commandAt = (draft: TurnPlot, player: PlayerId, slot: number): SlotCommand =>
  draft[player][slot - 1] ?? NO_COMMAND

const pathOf = (command: SlotCommand): readonly TileId[] => (command.type === "Move" ? command.path : [])

/** 入力先の枠を選ぶ。入力済みなら、その部隊が選択中になる。 */
export function selectSlot(input: PlotInput, player: PlayerId, slot: number): PlotInput {
  const command = commandAt(input.draft, player, slot)
  return {
    ...input,
    active: { player, slot },
    selectedUnit: command.type === "Move" ? command.unitId : null,
    hint: null,
  }
}

/** 枠と部隊の選択を外す。下書きは変えない。 */
export function deselect(input: PlotInput): PlotInput {
  return { ...input, active: null, selectedUnit: null, hint: null }
}

/** 待機（NoCommand）にして、選択を外す。 */
export function setWait(input: PlotInput, player: PlayerId, slot: number): PlotInput {
  return {
    ...input,
    draft: withCommand(input.draft, { player, slot }, NO_COMMAND),
    active: null,
    selectedUnit: null,
    hint: null,
  }
}

/** 枠を空にする。その枠を入力先に残し、部隊の選択だけ外す。 */
export function clearSlot(input: PlotInput, player: PlayerId, slot: number): PlotInput {
  return {
    ...input,
    draft: withCommand(input.draft, { player, slot }, NO_COMMAND),
    active: { player, slot },
    selectedUnit: null,
    hint: null,
  }
}

/** 同じ勢力の、指定した枠以外で、その部隊を予約している枠（1始まり）。 */
function assignedSlot(draft: TurnPlot, player: PlayerId, unitId: UnitId, exceptSlot: number): number | null {
  const index = draft[player].findIndex(
    (command, i) => i !== exceptSlot - 1 && command.type === "Move" && command.unitId === unitId,
  )
  return index < 0 ? null : index + 1
}

/** 最初の空き枠（1始まり）。なければ null。 */
function firstEmptySlot(draft: TurnPlot, player: PlayerId): number | null {
  const index = draft[player].findIndex((command) => command.type === "NoCommand")
  return index < 0 ? null : index + 1
}

function unitAt(state: EngineState, tile: TileId): UnitId | null {
  return UNIT_IDS.find((id) => state.units[id].hp > 0 && state.units[id].pos === tile) ?? null
}

const withHint = (input: PlotInput, hint: InputHint): PlotInput => ({ ...input, hint })

/** 入力先の枠で部隊を選ぶ。補助が有効なら所有と重複を確かめる。 */
function pickUnit(input: PlotInput, active: ActiveSlot, unitId: UnitId): PlotInput {
  if (!input.relaxed) {
    if (!unitId.startsWith(active.player)) {
      return { ...withHint(input, { kind: "NotOwnUnit", unitId, player: active.player }), selectedUnit: null }
    }
    const other = assignedSlot(input.draft, active.player, unitId, active.slot)
    if (other !== null) {
      return { ...withHint(input, { kind: "UnitAlreadyAssigned", unitId, slot: other }), selectedUnit: null }
    }
  }
  return { ...input, draft: withCommand(input.draft, active, NO_COMMAND), selectedUnit: unitId, hint: null }
}

/** 経路に1マス足す。補助が有効なら、足せないマスは理由を返す。 */
function extendPath(input: PlotInput, state: EngineState, active: ActiveSlot, unitId: UnitId, tile: TileId): PlotInput {
  const { graph } = state.context.board
  const { config } = state.context
  const path = pathOf(commandAt(input.draft, active.player, active.slot))
  const start = state.units[unitId].pos
  const end = path.length === 0 ? start : path[path.length - 1]
  const limit = config.maxMoveSteps + (input.relaxed ? 1 : 0)
  if (path.length >= limit) return withHint(input, { kind: "PathFull" })
  if (!input.relaxed) {
    if (tile === start) return withHint(input, { kind: "RoundTrip", tile })
    if (!graph.isAdjacent(end, tile)) return withHint(input, { kind: "NotAdjacent", tile })
    if (!graph.isPassable(tile, config)) return withHint(input, { kind: "Impassable", tile })
  }
  const command: SlotCommand = { type: "Move", unitId, path: [...path, tile] }
  return { ...input, draft: withCommand(input.draft, active, command), hint: null }
}

/**
 * マスのクリックを受ける。
 * - 枠を選んでいなければ、部隊のいるマスで、その勢力の最初の空き枠を選ぶ。
 * - 部隊を選んでいなければ、部隊のいるマスで選ぶ。
 * - 部隊を選んでいれば、経路の次のマスとして足す。補助が有効で、隣接しない、または経路が上限に達している自勢力の別の部隊なら選び直す。
 */
export function clickTile(input: PlotInput, state: EngineState, tile: TileId): PlotInput {
  if (state.status === "Finished" || state.phase !== "Plotting") {
    return { ...input, selectedUnit: null, hint: { kind: "NotPlotting" } }
  }
  const clicked = unitAt(state, tile)

  if (input.active === null) {
    if (clicked === null) return withHint(input, { kind: "NoActiveSlot" })
    const player = state.units[clicked].owner
    if (!input.relaxed) {
      const assigned = assignedSlot(input.draft, player, clicked, 0)
      if (assigned !== null) return selectSlot(input, player, assigned)
    }
    const slot = firstEmptySlot(input.draft, player)
    if (slot === null) return withHint(input, { kind: "NoEmptySlot", player })
    return pickUnit({ ...input, active: { player, slot } }, { player, slot }, clicked)
  }

  const { active } = input
  if (input.selectedUnit === null) {
    if (clicked === null) return withHint(input, { kind: "SelectUnitFirst" })
    return pickUnit(input, active, clicked)
  }

  const selected = input.selectedUnit
  if (!input.relaxed && clicked !== null && clicked !== selected && state.units[clicked].owner === active.player) {
    const path = pathOf(commandAt(input.draft, active.player, active.slot))
    const end = path.length === 0 ? state.units[selected].pos : path[path.length - 1]
    const isFull = path.length >= state.context.config.maxMoveSteps
    if (isFull || !state.context.board.graph.isAdjacent(end, tile)) return pickUnit(input, active, clicked)
  }
  return extendPath(input, state, active, selected, tile)
}

export interface ReachableTiles {
  /** 次の1歩で入れるマス。 */
  readonly step1: readonly TileId[]
  /** 次の2歩目で入れるマス（1歩目で届くマスは除く）。 */
  readonly step2: readonly TileId[]
}

const NONE: ReachableTiles = Object.freeze({ step1: [], step2: [] })

/**
 * 部隊が、入力済みの経路のあとに進めるマス（ハイライト用）。
 * 進入できない地形、出発元、経路に含まれるマスは除く。敵や味方のいるマスは含む（失効や戦闘は解決時に決まる）。
 */
export function reachableTiles(state: EngineState, unitId: UnitId, path: readonly TileId[]): ReachableTiles {
  const unit = state.units[unitId]
  const { graph } = state.context.board
  const { config } = state.context
  const remaining = config.maxMoveSteps - path.length
  if (unit.hp <= 0 || remaining <= 0) return NONE
  const used = new Set<TileId>([unit.pos, ...path])
  const end = path.length === 0 ? unit.pos : path[path.length - 1]
  const ahead = (from: TileId): TileId[] =>
    graph.neighbors(from).filter((tile) => !used.has(tile) && graph.isPassable(tile, config))
  const step1 = ahead(end)
  if (remaining < 2) return { step1, step2: [] }
  const seen = new Set<TileId>(step1)
  const step2 = [...new Set(step1.flatMap(ahead))].filter((tile) => !seen.has(tile)).sort((a, b) => a - b)
  return { step1, step2 }
}
