// 公開ファサード。UI と形式モデルの照合テストは、ここの関数だけで状態を進める。
// 1操作 = F1 の1ステップ（plotUnchecked / PlotTurn、ResolveSlot、EndTurn）。
import type { GameEvent } from "./events.ts"
import { getBoardPreset } from "./map-graph.ts"
import { DEFAULT_RULE_CONFIG } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import { resolveEndOfTurn, resolveSlot } from "./resolver.ts"
import type {
  BoardId,
  Phase,
  PlayerId,
  PlayerTurnPlot,
  PlotRejectionReason,
  SlotCommand,
  TileId,
  TileState,
  TurnPlot,
  UnitId,
  UnitState,
  Winner,
} from "./types.ts"
import { PLAYER_IDS, UNIT_IDS, otherPlayer, playerOf } from "./types.ts"
import { validateTurnPlot } from "./validation.ts"
import type { BoardSetup, EngineState } from "./validation.ts"
import { assertNotFinished, countTerritory } from "./victory.ts"

export type { BoardSetup, EngineState, RuleContext } from "./validation.ts"

/** 1操作の結果。events はこの操作で起きたことだけを持つ。 */
export interface EngineStep {
  readonly state: EngineState
  readonly events: readonly GameEvent[]
}

export interface PlayerPlotRejection {
  readonly player: PlayerId
  readonly reason: PlotRejectionReason
  readonly detail?: string
}

/** 予約の提出の結果。拒否は不備のある勢力ごとに1件。 */
export type PlotSubmission =
  | ({ readonly ok: true } & EngineStep)
  | { readonly ok: false; readonly rejections: readonly PlayerPlotRejection[] }

/** フェーズに合わない操作をしたときのエラー。 */
export class WrongPhaseError extends Error {
  readonly expected: Phase
  readonly actual: Phase

  constructor(expected: Phase, actual: Phase) {
    super(`${expected} フェーズの操作だが、現在は ${actual} フェーズ`)
    this.name = "WrongPhaseError"
    this.expected = expected
    this.actual = actual
  }
}

function assertPhase(state: EngineState, expected: Phase): void {
  assertNotFinished(state)
  if (state.phase !== expected) throw new WrongPhaseError(expected, state.phase)
}

const NO_COMMAND: SlotCommand = Object.freeze({ type: "NoCommand" })
const emptyPlot = (config: RuleConfig): PlayerTurnPlot =>
  Array.from({ length: config.slotsPerTurn }, () => NO_COMMAND)
const emptyPlots = (config: RuleConfig): TurnPlot => ({ A: emptyPlot(config), B: emptyPlot(config) })

function assertBoard(board: BoardSetup, config: RuleConfig): void {
  const { graph, capitals, initialUnits } = board
  for (const player of PLAYER_IDS) {
    if (!graph.hasTile(capitals[player])) throw new RangeError(`${player} の首都 ${capitals[player]} が盤面にない`)
  }
  const occupied = new Set<TileId>()
  for (const id of UNIT_IDS) {
    const pos = initialUnits[id]
    if (!graph.isPassable(pos, config)) throw new RangeError(`${id} の初期位置 ${pos} は進入できないマス`)
    if (occupied.has(pos)) throw new RangeError(`${id} の初期位置 ${pos} が他の部隊と重なる`)
    occupied.add(pos)
  }
}

export function createInitialState(
  boardOrId: BoardId | BoardSetup,
  ruleConfig: RuleConfig = DEFAULT_RULE_CONFIG,
): EngineState {
  const board = typeof boardOrId === "string" ? getBoardPreset(boardOrId) : boardOrId
  assertBoard(board, ruleConfig)
  const units = Object.fromEntries(
    UNIT_IDS.map((id): [UnitId, UnitState] => [
      id,
      { id, owner: playerOf(id), pos: board.initialUnits[id], hp: ruleConfig.initialHp },
    ]),
  ) as Record<UnitId, UnitState>
  const tiles = Object.fromEntries(
    board.graph.tileIds.map((id): [TileId, TileState] => [
      id,
      { owner: board.initialOwners.get(id) ?? null, traffic: 0, hasRoad: false },
    ]),
  )
  return {
    turn: 1,
    phase: "Plotting",
    slot: 0,
    status: "Playing",
    winner: "NoWinner",
    units,
    tiles,
    plots: emptyPlots(ruleConfig),
    actedThisTurn: [],
    context: { board, config: ruleConfig },
    nextSeq: 0,
  }
}

/** 予約を検査せずに受け取る（F1 の plotUnchecked）。不正なコマンドは枠の解決で失効する。 */
export function submitPlotsUnchecked(state: EngineState, plots: TurnPlot): EngineStep {
  assertPhase(state, "Plotting")
  const { slotsPerTurn } = state.context.config
  for (const player of PLAYER_IDS) {
    if (plots[player].length !== slotsPerTurn) {
      throw new RangeError(`${player} の予約は ${plots[player].length} 件だが、枠数は ${slotsPerTurn}`)
    }
  }
  // 呼び出し側があとで配列を書き換えても影響しないよう写す。
  const copy = (commands: PlayerTurnPlot): PlayerTurnPlot =>
    commands.map((command) => (command.type === "NoCommand" ? NO_COMMAND : { ...command, path: [...command.path] }))
  return {
    state: { ...state, phase: "ResolvingSlot", slot: 1, plots: { A: copy(plots.A), B: copy(plots.B) } },
    events: [],
  }
}

/** 両勢力の予約を検証して受け取る。1つでも不備があれば状態を進めない。 */
export function submitTurnPlots(state: EngineState, plots: TurnPlot): PlotSubmission {
  const rejections = PLAYER_IDS.flatMap((player): PlayerPlotRejection[] => {
    const result = validateTurnPlot(state, player, plots[player])
    return result.ok ? [] : [{ player, reason: result.reason, detail: result.detail }]
  })
  if (rejections.length > 0) return { ok: false, rejections }
  return { ok: true, ...submitPlotsUnchecked(state, plots) }
}

/** 現在の枠を解決する（F1 の ResolveSlot）。 */
export function resolveNextSlot(state: EngineState): EngineStep {
  assertPhase(state, "ResolvingSlot")
  const { context, turn, slot, plots } = state
  const { slotsPerTurn } = context.config
  const index = slot - 1
  const result = resolveSlot(
    context,
    state,
    { turn, slot, firstSeq: state.nextSeq },
    { A: plots.A[index], B: plots.B[index] },
  )
  const isOver = result.status === "Finished"
  const isLastSlot = slot >= slotsPerTurn
  const cleared = (commands: PlayerTurnPlot): PlayerTurnPlot =>
    commands.map((command, i) => (i === index ? NO_COMMAND : command))
  return {
    state: {
      ...state,
      phase: isOver ? "GameOver" : isLastSlot ? "EndingTurn" : "ResolvingSlot",
      slot: isOver || isLastSlot ? 0 : slot + 1,
      status: result.status,
      winner: result.winner,
      units: result.units,
      tiles: result.tiles,
      plots: isOver ? emptyPlots(context.config) : { A: cleared(plots.A), B: cleared(plots.B) },
      actedThisTurn: result.actedThisTurn,
      nextSeq: state.nextSeq + result.events.length,
    },
    events: result.events,
  }
}

/** ターン終了（F1 の EndTurn）。上限のターンなら時間切れで終わる（D-12）。 */
export function endTurn(state: EngineState): EngineStep {
  assertPhase(state, "EndingTurn")
  const { turn, nextSeq } = state
  const outcome = resolveEndOfTurn(state.context.config, state)
  const timedOut = outcome.status === "Finished"
  const events: GameEvent[] = [
    { kind: "TurnEnded", seq: nextSeq, turn, nextTurn: timedOut ? null : outcome.turn, timedOut },
  ]
  if (timedOut) {
    events.push({
      kind: "GameFinished",
      seq: nextSeq + 1,
      turn,
      slot: 0,
      winner: outcome.winner,
      territoryCounts: countTerritory(state.tiles),
    })
  }
  return { state: { ...state, ...outcome, nextSeq: nextSeq + events.length }, events }
}

/** 予約の提出から全枠の解決、必要ならターン終了までを一括で行う。 */
export function resolveFullTurn(state: EngineState, plots: TurnPlot): PlotSubmission {
  const submitted = submitTurnPlots(state, plots)
  if (!submitted.ok) return submitted
  const events: GameEvent[] = [...submitted.events]
  let current = submitted.state
  const advance = (step: EngineStep): void => {
    current = step.state
    events.push(...step.events)
  }
  while (current.phase === "ResolvingSlot") advance(resolveNextSlot(current))
  if (current.phase === "EndingTurn") advance(endTurn(current))
  return { ok: true, state: current, events }
}

// ---- 勢力の入れ替え（P-08） ----

/** mirror が、辺と地形を保ち、AとBの首都を入れ替える全単射であることを確かめる。 */
function assertMirror(board: BoardSetup, mirror: ReadonlyMap<TileId, TileId>): void {
  const { graph, capitals } = board
  const image = new Set(graph.tileIds.map((id) => mirror.get(id)))
  if (image.size !== graph.tileIds.length || ![...image].every((id) => id !== undefined && graph.hasTile(id))) {
    throw new RangeError("mirrorMap が盤面のマスの全単射になっていない")
  }
  const m = (id: TileId): TileId => mirror.get(id) as TileId
  if (!graph.edges.every(([a, b]) => graph.isAdjacent(m(a), m(b)))) {
    throw new RangeError("mirrorMap が隣接関係を保たない")
  }
  if (!graph.tileIds.every((id) => graph.getTerrain(id) === graph.getTerrain(m(id)))) {
    throw new RangeError("mirrorMap が地形を保たない")
  }
  if (m(capitals.A) !== capitals.B || m(capitals.B) !== capitals.A) {
    throw new RangeError("mirrorMap が両勢力の首都を入れ替えない")
  }
}

const swapUnitId = (id: UnitId): UnitId => `${otherPlayer(playerOf(id))}${id.slice(1)}` as UnitId

const swapWinner = (winner: Winner): Winner =>
  winner === "WinnerA" ? "WinnerB" : winner === "WinnerB" ? "WinnerA" : winner

/**
 * A と B を入れ替え、位置を盤面の対称写像で写した状態を返す（P-08 の検証用）。
 * 盤面の設定（context）はそのまま使えるよう、対称な盤面だけを受け付ける。
 * 対称写像のない盤面（mirrorMap が null の grid3x3_hex と cross5）は RangeError。
 */
export function swapPlayersState(state: EngineState, mirrorMap: ReadonlyMap<TileId, TileId> | null): EngineState {
  if (mirrorMap === null) {
    throw new RangeError("この盤面には勢力を入れ替える対称写像がない（swapPlayersState は対称な盤面だけで使える）")
  }
  const { board, config } = state.context
  assertMirror(board, mirrorMap)
  const mirrorTile = (id: TileId): TileId => (id === config.offBoardTileId ? id : (mirrorMap.get(id) ?? id))
  const swapCommands = (commands: PlayerTurnPlot): PlayerTurnPlot =>
    commands.map((command) =>
      command.type === "NoCommand"
        ? command
        : { ...command, unitId: swapUnitId(command.unitId), path: command.path.map(mirrorTile) },
    )
  const acted = new Set(state.actedThisTurn.map(swapUnitId))
  return {
    ...state,
    winner: swapWinner(state.winner),
    units: Object.fromEntries(
      UNIT_IDS.map((id): [UnitId, UnitState] => {
        const source = state.units[swapUnitId(id)]
        return [id, { id, owner: otherPlayer(source.owner), pos: mirrorTile(source.pos), hp: source.hp }]
      }),
    ) as Record<UnitId, UnitState>,
    tiles: Object.fromEntries(
      board.graph.tileIds.map((id): [TileId, TileState] => {
        const { owner, traffic, hasRoad } = state.tiles[id]
        return [mirrorTile(id), { owner: owner === null ? null : otherPlayer(owner), traffic, hasRoad }]
      }),
    ),
    plots: { A: swapCommands(state.plots.B), B: swapCommands(state.plots.A) },
    actedThisTurn: UNIT_IDS.filter((id) => acted.has(id)),
  }
}
