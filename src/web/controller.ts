// 画面の状態遷移（純粋ロジック）。DOM に触れず、エンジンの公開操作だけを呼ぶ。
// 1操作 = エンジンの1操作（stepUnit / attackUnit / endPlayerTurn）。画面は結果を描くだけ。
import {
  attackUnit,
  createInitialState,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  stepUnit,
} from "../core/engine.ts"
import type { CommandResult, EngineState } from "../core/engine.ts"
import type { GameEvent } from "../core/events.ts"
import { getBoardPreset } from "../core/map-graph.ts"
import type { BoardId, PlayerId, TileId, UnitId } from "../core/types.ts"
import { UNIT_IDS } from "../core/types.ts"
import { unitAt } from "../core/validation.ts"
import { interpretBoardKey, moveHexCursor } from "./keyboard.ts"
import type { Direction } from "./keyboard.ts"
import { formatCommandRejection, formatEventMessage, formatSystemMessage } from "./messages.ts"
import type { SystemMessage, UiHint } from "./messages.ts"

/** 画面から切り替えられる固定盤面。既定は 4×5。 */
export const SELECTABLE_BOARDS = ["grid4x5_hex", "grid2x4_hex", "grid3x3_hex"] as const satisfies readonly BoardId[]

export type LogTone = "system" | "event" | "rejection"

export interface LogEntry {
  readonly tone: LogTone
  readonly turn: number
  /** 手番の勢力。画面の操作の記録は null。 */
  readonly player: PlayerId | null
  readonly text: string
}

export interface AppState {
  readonly boardId: BoardId
  readonly game: EngineState
  readonly selectedUnitId: UnitId | null
  /** キーボードカーソルのあるマス。 */
  readonly cursorTile: TileId
  /** 不正な操作もそのままエンジンへ渡して、拒否文言を確認するモード。 */
  readonly uncheckedMode: boolean
  readonly log: readonly LogEntry[]
  /** 直前の操作でエンジンが拒否した理由（表示用の文）。 */
  readonly lastRejection: string | null
  /** エンジンへ渡さずに止めたときの案内。 */
  readonly hint: UiHint | null
}

export interface AvailableActions {
  readonly endTurn: boolean
  readonly deselect: boolean
  readonly canControlBoard: boolean
}

export function availableActions(state: AppState): AvailableActions {
  const playing = state.game.status === "Playing"
  return { endTurn: playing, deselect: playing && state.selectedUnitId !== null, canControlBoard: playing }
}

/** 手番の勢力の最初の生存部隊のマス。いなければ現在位置。 */
function firstUnitTile(game: EngineState, fallback: TileId): TileId {
  const id = UNIT_IDS.find((u) => game.units[u].owner === game.activePlayer && game.units[u].hp > 0)
  return id === undefined ? fallback : game.units[id].pos
}

function systemEntry(game: EngineState, message: SystemMessage): LogEntry {
  return { tone: "system", turn: game.turn, player: null, text: formatSystemMessage(message) }
}

function startGame(boardId: BoardId, unchecked: boolean, kind: "BoardSelected" | "GameRestarted"): AppState {
  const game = createInitialState(boardId)
  const { label } = getBoardPreset(boardId)
  return {
    boardId,
    game,
    selectedUnitId: null,
    cursorTile: firstUnitTile(game, 0),
    uncheckedMode: unchecked,
    log: [systemEntry(game, { kind, label })],
    lastRejection: null,
    hint: null,
  }
}

/** 記録を持たない開始状態。 */
export function createAppState(boardId: BoardId = "grid4x5_hex"): AppState {
  const game = createInitialState(boardId)
  return {
    boardId,
    game,
    selectedUnitId: null,
    cursorTile: firstUnitTile(game, 0),
    uncheckedMode: false,
    log: [],
    lastRejection: null,
    hint: null,
  }
}

/** 盤面を選んで最初から始める。検証モードは保つ。 */
export function selectBoard(state: AppState, boardId: BoardId): AppState {
  return startGame(boardId, state.uncheckedMode, "BoardSelected")
}

/** 同じ盤面を最初からやり直す。 */
export function restartGame(state: AppState): AppState {
  return startGame(state.boardId, state.uncheckedMode, "GameRestarted")
}

export function toggleUncheckedMode(state: AppState): AppState {
  return { ...state, uncheckedMode: !state.uncheckedMode, lastRejection: null, hint: null }
}

export function moveCursor(state: AppState, direction: Direction): AppState {
  return { ...state, cursorTile: moveHexCursor(state.game.board.graph, state.cursorTile, direction) }
}

/** 選択を解除する（Esc）。 */
export function deselectUnit(state: AppState): AppState {
  return state.selectedUnitId === null ? state : { ...state, selectedUnitId: null, hint: null, lastRejection: null }
}

function eventEntries(events: readonly GameEvent[]): LogEntry[] {
  return events.map((event) => ({
    tone: "event",
    turn: event.turn,
    player: "player" in event ? event.player : "owner" in event ? event.owner : null,
    text: formatEventMessage(event),
  }))
}

/** エンジンの結果を取り込む。拒否なら状態は進めず、理由を表示用に持つ。 */
function applyResult(state: AppState, result: CommandResult): AppState {
  if (!result.ok) {
    const text = formatCommandRejection(result.reason, result.detail)
    const entry: LogEntry = { tone: "rejection", turn: state.game.turn, player: state.game.activePlayer, text }
    return { ...state, lastRejection: text, hint: null, log: [...state.log, entry] }
  }
  return {
    ...state,
    game: result.state,
    log: [...state.log, ...eventEntries(result.events)],
    lastRejection: null,
    hint: null,
  }
}

/** 行動の後、部隊が生存し移動力が残っていれば選択を保つ。 */
function keepSelection(game: EngineState, unitId: UnitId): UnitId | null {
  const unit = game.units[unitId]
  return game.status === "Playing" && unit.hp > 0 && unit.mp > 0 ? unitId : null
}

/** クリック・Enter・Space によるマスの操作。 */
export function clickOrActivateTile(state: AppState, tileId: TileId): AppState {
  const moved: AppState = { ...state, cursorTile: tileId }
  const { game } = state
  if (game.status === "Finished") return { ...moved, selectedUnitId: null, lastRejection: null, hint: { kind: "Locked" } }

  const occupant = unitAt(game, tileId)
  const ownOccupant = occupant !== undefined && occupant.owner === game.activePlayer ? occupant : undefined
  const selectedId = state.selectedUnitId

  if (selectedId === null) {
    if (ownOccupant !== undefined) return { ...moved, selectedUnitId: ownOccupant.id, lastRejection: null, hint: null }
    if (state.uncheckedMode && occupant !== undefined) {
      // 手番外の部隊を動かそうとした扱いにして、エンジンの拒否文言を確かめる。
      return applyResult(moved, stepUnit(game, occupant.id, tileId))
    }
    const hint: UiHint = occupant === undefined ? { kind: "NoUnitAtTile", tile: tileId } : { kind: "SelectOwnUnit" }
    return { ...moved, lastRejection: null, hint }
  }

  const selected = game.units[selectedId]
  if (tileId === selected.pos) return { ...moved, selectedUnitId: null, lastRejection: null, hint: null }
  if (ownOccupant !== undefined) return { ...moved, selectedUnitId: ownOccupant.id, lastRejection: null, hint: null }

  const isAttack = occupant !== undefined && occupant.owner !== game.activePlayer
  if (!state.uncheckedMode) {
    const candidates = isAttack ? getAvailableAttacks(game, selectedId) : getAvailableMoves(game, selectedId)
    if (!candidates.includes(tileId)) return { ...moved, lastRejection: null, hint: { kind: "NotReachable", tile: tileId } }
  }
  const next = applyResult(moved, isAttack ? attackUnit(game, selectedId, tileId) : stepUnit(game, selectedId, tileId))
  return next.game === game ? next : { ...next, selectedUnitId: keepSelection(next.game, selectedId) }
}

/** 手番終了。次の手番の最初の部隊へカーソルを移す。 */
export function endCurrentTurn(state: AppState): AppState {
  if (state.game.status === "Finished") return state
  const next = applyResult(state, endPlayerTurn(state.game))
  if (next.game === state.game) return next
  return { ...next, selectedUnitId: null, cursorTile: firstUnitTile(next.game, state.cursorTile) }
}

export interface KeyResult {
  readonly state: AppState
  readonly handled: boolean
}

/**
 * キー入力を盤面の操作へ反映する。DOM から切り離したハンドラ本体。
 * tagName はフォーカス中の要素のタグ名。フォーム要素の入力は奪わない。
 */
export function applyBoardKey(state: AppState, key: string, tagName?: string): KeyResult {
  const action = interpretBoardKey(tagName, key)
  if (action === null) return { state, handled: false }
  switch (action.kind) {
    case "Move":
      return { state: moveCursor(state, action.direction), handled: true }
    case "Activate":
      return { state: clickOrActivateTile(state, state.cursorTile), handled: true }
    case "Deselect":
      return { state: deselectUnit(state), handled: true }
  }
}
