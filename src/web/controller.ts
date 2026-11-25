// 画面の状態遷移（純粋ロジック）。DOM に触れず、エンジンの公開操作だけを呼ぶ。
// 1操作 = エンジンの1操作（submitTurnPlots / resolveNextSlot / endTurn）。画面は結果を描くだけ。
import { createInitialState, endTurn, resolveNextSlot, submitTurnPlots } from "../core/engine.ts"
import type { EngineState, EngineStep } from "../core/engine.ts"
import { eventsOfKind } from "../core/events.ts"
import type { GameEvent } from "../core/events.ts"
import { getBoardPreset } from "../core/map-graph.ts"
import type { BoardId } from "../core/types.ts"
import { formatEventMessage, formatPlotRejection, formatSystemMessage } from "./messages.ts"
import type { SystemMessage } from "./messages.ts"
import { createPlotInput, resetDraft, toTurnPlot } from "./plot-input.ts"
import type { PlotInput } from "./plot-input.ts"

/** 画面から切り替えられる固定盤面。十字（cross5）は単体テスト専用なので含めない。 */
export const SELECTABLE_BOARDS = [
  "linear7",
  "grid2x4_square4",
  "grid2x4_hex",
  "grid3x3_square4",
  "grid3x3_hex",
] as const satisfies readonly BoardId[]

export type LogTone = "system" | "event" | "rejection"

export interface LogEntry {
  readonly tone: LogTone
  readonly turn: number
  /** 枠に属さない記録（操作の記録、ターン終了）は null。 */
  readonly slot: number | null
  readonly text: string
}

export interface AppState {
  readonly boardId: BoardId
  readonly game: EngineState
  readonly input: PlotInput
  /** 解決ログ。時系列。 */
  readonly log: readonly LogEntry[]
  /** 直前の予約確定でエンジンが拒否した理由（表示用の文）。 */
  readonly rejections: readonly string[]
}

export interface AvailableActions {
  readonly confirmPlots: boolean
  readonly resolveSlot: boolean
  readonly endTurn: boolean
  /** 予約を編集できるか（プロット中のみ）。 */
  readonly editPlots: boolean
}

const isPlaying = (game: EngineState): boolean => game.status === "Playing"

export function availableActions(app: AppState): AvailableActions {
  const { game } = app
  const playing = isPlaying(game)
  const plotting = playing && game.phase === "Plotting"
  return {
    confirmPlots: plotting,
    resolveSlot: playing && game.phase === "ResolvingSlot",
    endTurn: playing && game.phase === "EndingTurn",
    editPlots: plotting,
  }
}

function systemEntry(turn: number, message: SystemMessage): LogEntry {
  return { tone: "system", turn, slot: null, text: formatSystemMessage(message) }
}

function startGame(boardId: BoardId, previous: PlotInput, kind: "BoardSelected" | "GameRestarted"): AppState {
  const game = createInitialState(boardId)
  const { label } = getBoardPreset(boardId)
  return {
    boardId,
    game,
    input: resetDraft(previous, game.context.config),
    log: [systemEntry(game.turn, { kind, label })],
    rejections: [],
  }
}

/** 記録を持たない開始状態。 */
export function createApp(boardId: BoardId = "linear7"): AppState {
  const game = createInitialState(boardId)
  return { boardId, game, input: createPlotInput(game.context.config), log: [], rejections: [] }
}

/** 盤面を選んで最初から始める。不正入力モードは保つ。 */
export function selectBoard(app: AppState, boardId: BoardId): AppState {
  return startGame(boardId, app.input, "BoardSelected")
}

/** 同じ盤面を最初からやり直す。 */
export function restartGame(app: AppState): AppState {
  return startGame(app.boardId, app.input, "GameRestarted")
}

export function withInput(app: AppState, input: PlotInput): AppState {
  return { ...app, input }
}

/** エンジンが返したイベントを、事実の文にして記録へ足す。枠の要約は SlotResolved から取る。 */
function appendEvents(log: readonly LogEntry[], events: readonly GameEvent[]): readonly LogEntry[] {
  const summary = eventsOfKind(events, "SlotResolved")[0]?.summary
  const entries = events.map(
    (event): LogEntry => ({
      tone: "event",
      turn: event.turn,
      slot: "slot" in event && event.slot > 0 ? event.slot : null,
      text: formatEventMessage(event, summary),
    }),
  )
  return [...log, ...entries]
}

function advance(app: AppState, step: EngineStep): AppState {
  return { ...app, game: step.state, log: appendEvents(app.log, step.events), rejections: [] }
}

/**
 * 両軍の予約を確定する。エンジンが拒否したら、状態を進めず、理由を表示用に持つ。
 * 決着後・フェーズ違いも、エンジンの拒否理由をそのまま出す。
 */
export function confirmPlots(app: AppState): AppState {
  const result = submitTurnPlots(app.game, toTurnPlot(app.input))
  if (!result.ok) {
    const rejections = result.rejections.map(formatPlotRejection)
    const entries = rejections.map((text): LogEntry => ({ tone: "rejection", turn: app.game.turn, slot: null, text }))
    return { ...app, rejections, log: [...app.log, ...entries] }
  }
  return {
    ...app,
    game: result.state,
    input: resetDraft(app.input, result.state.context.config),
    log: [...app.log, systemEntry(app.game.turn, { kind: "PlotsConfirmed" })],
    rejections: [],
  }
}

/** 次の枠を1つだけ解決する。解決できる状態でなければ何も変えない。 */
export function resolveSlotStep(app: AppState): AppState {
  return availableActions(app).resolveSlot ? advance(app, resolveNextSlot(app.game)) : app
}

/** ターンを終える。10ターン目なら時間切れで決着する（D-12）。終えられる状態でなければ何も変えない。 */
export function finishTurn(app: AppState): AppState {
  return availableActions(app).endTurn ? advance(app, endTurn(app.game)) : app
}
