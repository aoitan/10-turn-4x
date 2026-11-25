// コア規則テスト用の配置・予約の組み立て。形式モデルの f1_test_helpers（go / slot1 / placed / tilesFor）に対応する。
import { getBoardPreset } from "../../../src/core/map-graph.ts"
import type { BoardPreset } from "../../../src/core/map-graph.ts"
import { DEFAULT_RULE_CONFIG } from "../../../src/core/ruleset.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"
import { OFF_BOARD, UNIT_IDS, playerOf } from "../../../src/core/types.ts"
import type {
  BoardId,
  PlayerId,
  SlotCommand,
  TileId,
  TileState,
  TurnPlot,
  UnitId,
  UnitState,
  Winner,
} from "../../../src/core/types.ts"
import { isValidPath } from "../../../src/core/validation.ts"
import type { BoardSetup, EngineState, RuleContext } from "../../../src/core/validation.ts"

export const NO: SlotCommand = { type: "NoCommand" }
export const go = (unitId: UnitId, path: readonly TileId[]): SlotCommand => ({ type: "Move", unitId, path })
export const plan = (A: readonly SlotCommand[], B: readonly SlotCommand[]): TurnPlot => ({ A, B })
/** 枠1だけを使う予約。 */
export const slot1 = (a: SlotCommand, b: SlotCommand = NO): TurnPlot => plan([a, NO], [b, NO])
export const HOLD: TurnPlot = plan([NO, NO], [NO, NO])

export const unitAt = (id: UnitId, pos: TileId, hp: number): UnitState => ({ id, owner: playerOf(id), pos, hp })
export const deadUnit = (id: UnitId): UnitState => unitAt(id, OFF_BOARD, 0)

export type At = readonly [pos: TileId, hp: number]
export const GONE: At = [OFF_BOARD, 0]

/** 4部隊の配置。GONE は消滅。 */
export const placed = (a0: At, a1: At, b0: At, b1: At): Record<UnitId, UnitState> => ({
  A0: unitAt("A0", ...a0),
  A1: unitAt("A1", ...a1),
  B0: unitAt("B0", ...b0),
  B1: unitAt("B1", ...b1),
})

export const contextOf = (board: BoardId | BoardSetup, config: RuleConfig = DEFAULT_RULE_CONFIG): RuleContext => ({
  board: typeof board === "string" ? getBoardPreset(board) : board,
  config,
})

export const initialTiles = (board: Pick<BoardPreset, "graph" | "initialOwners">): Record<TileId, TileState> =>
  Object.fromEntries(
    board.graph.tileIds.map((id) => [id, { owner: board.initialOwners.get(id) ?? null, traffic: 0, hasRoad: false }]),
  )

/** 部隊の足元をその勢力の領土にした盤面。 */
export function tilesFor(
  board: Pick<BoardPreset, "graph" | "initialOwners">,
  units: Readonly<Record<UnitId, UnitState>>,
): Record<TileId, TileState> {
  const tiles = initialTiles(board)
  for (const id of UNIT_IDS) {
    const unit = units[id]
    if (unit.hp > 0) tiles[unit.pos] = { ...tiles[unit.pos], owner: unit.owner }
  }
  return tiles
}

/** 予約前（Plotting）の状態を直接組み立てる。engine.ts に依存しない。 */
export function plottingState(
  context: RuleContext,
  units: Readonly<Record<UnitId, UnitState>>,
  overrides: Partial<EngineState> = {},
): EngineState {
  const empty = (): SlotCommand[] => Array.from({ length: context.config.slotsPerTurn }, () => NO)
  return {
    turn: 1,
    phase: "Plotting",
    slot: 0,
    status: "Playing",
    winner: "NoWinner",
    units,
    tiles: tilesFor(context.board, units),
    plots: { A: empty(), B: empty() },
    actedThisTurn: [],
    context,
    nextSeq: 0,
    ...overrides,
  }
}

export const initialUnitsOf = (board: BoardSetup, hp = DEFAULT_RULE_CONFIG.initialHp): Record<UnitId, UnitState> => ({
  A0: unitAt("A0", board.initialUnits.A0, hp),
  A1: unitAt("A1", board.initialUnits.A1, hp),
  B0: unitAt("B0", board.initialUnits.B0, hp),
  B1: unitAt("B1", board.initialUnits.B1, hp),
})

/** 入れ子のオブジェクトと配列を凍結する。入力を書き換える実装を、例外で検出するために使う。 */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value) && !(value instanceof Map)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

const swapPlayer = (player: PlayerId): PlayerId => (player === "A" ? "B" : "A")
export const swapUnitId = (id: UnitId): UnitId => `${swapPlayer(playerOf(id))}${id[1]}` as UnitId

// ---- 勢力の入れ替え（P-08）。F1 の swapConfig / swapState と同じく、位置は変えず呼び名・首都・勝者だけを入れ替える。
// 対称写像のない盤面でも使える。engine.ts の swapPlayersState（対称盤面向け）とは別の定義にしておく。

const swapOwner = (owner: PlayerId | null): PlayerId | null => (owner === null ? null : swapPlayer(owner))

export const swapContext = (context: RuleContext): RuleContext => ({
  ...context,
  board: { ...context.board, capitals: { A: context.board.capitals.B, B: context.board.capitals.A } },
})

export const swapUnits = (units: Readonly<Record<UnitId, UnitState>>): Record<UnitId, UnitState> =>
  Object.fromEntries(
    UNIT_IDS.map((id) => [id, { ...units[swapUnitId(id)], id, owner: playerOf(id) }]),
  ) as Record<UnitId, UnitState>

export const swapTiles = (tiles: Readonly<Record<TileId, TileState>>): Record<TileId, TileState> =>
  Object.fromEntries(Object.entries(tiles).map(([id, tile]) => [id, { ...tile, owner: swapOwner(tile.owner) }]))

export const swapIds = (ids: readonly UnitId[]): UnitId[] => {
  const swapped = ids.map(swapUnitId)
  return UNIT_IDS.filter((id) => swapped.includes(id))
}

export const swapCommand = (command: SlotCommand): SlotCommand =>
  command.type === "NoCommand" ? command : { ...command, unitId: swapUnitId(command.unitId) }

export const swapWinner = (winner: Winner): Winner =>
  winner === "WinnerA" ? "WinnerB" : winner === "WinnerB" ? "WinnerA" : winner

// ---- T02c で追加: 全コマンドの列挙と、固定の疑似乱数（テスト内だけで使う。src/core には置かない）。

/** 1部隊が今の位置から出せる、通行できる1〜2マスの経路の全コマンド（NoCommand を含まない）。 */
export function moveCommandsOf(context: RuleContext, unit: UnitState): SlotCommand[] {
  const { tileIds } = context.board.graph
  const paths = [...tileIds.map((a) => [a]), ...tileIds.flatMap((a) => tileIds.map((b) => [a, b]))]
  return paths.filter((path) => isValidPath(context, unit.pos, path)).map((path) => go(unit.id, path))
}

/** 1勢力が1枠に出せる全コマンド（NoCommand を先頭に含む）。 */
export function candidateCommands(
  context: RuleContext,
  units: Readonly<Record<UnitId, UnitState>>,
  player: PlayerId,
): SlotCommand[] {
  return [
    NO,
    ...UNIT_IDS.filter((id) => playerOf(id) === player && units[id].hp > 0).flatMap((id) =>
      moveCommandsOf(context, units[id]),
    ),
  ]
}

/** 線形合同法。シードが同じなら同じ列を返す決定論的な疑似乱数（0以上1未満）。 */
export function createLcg(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}
