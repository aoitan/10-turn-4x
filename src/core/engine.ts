// 公開ファサード（v0.3 逐次ターン）。UI と形式モデルの照合テストは、ここの関数だけで状態を進める。
// 1操作 = formal/f1_turn_movement.qnt の1ステップ（StepMove / MeleeAttack / EndPlayerTurn）。
//
// 結果の方針:
//   - stepUnit / attackUnit / endPlayerTurn / applyCommand は例外を投げない。規則上の拒否（決着後を含む）は
//     { ok: false, state（入力そのもの）, reason, events: [] } で返す。UI と MBT はこれで分岐する。
//   - 「進行中であるはず」の前提を表明したい呼び出し側は assertPlaying を使う（決着後・手番外は例外）。
//   - 盤面プリセットの不整合など、プログラムの誤りは RangeError を投げる。
import type { GameEvent } from "./events.ts"
import { getBoardPreset } from "./map-graph.ts"
import type { BoardPreset } from "./map-graph.ts"
import { M3_RULE_CONFIG } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import { recomputeAllSupply } from "./supply.ts"
import { freezeState, resolveEndPlayerTurn, resolveMeleeAttack, resolveStepMove, startUnit } from "./resolver.ts"
import type { Resolution } from "./resolver.ts"
import type {
  BoardId,
  CommandRejectionReason,
  Phase,
  TileId,
  TileState,
  TurnUnit,
  UnitCommand,
  UnitId,
} from "./types.ts"
import { PLAYER_IDS, UNIT_IDS, playerOf } from "./types.ts"
import { validateEndPlayerTurn, validateMeleeAttack, validateStepMove } from "./validation.ts"
import type { CommandValidation, EngineState } from "./validation.ts"
import { assertNotFinished } from "./victory.ts"

export type { CommandRejection, CommandValidation, EngineState } from "./validation.ts"
export {
  getAvailableAttacks,
  getAvailableMoves,
  validateEndPlayerTurn,
  validateMeleeAttack,
  validateStepMove,
} from "./validation.ts"

/** 1操作の結果。events はこの操作で起きたことだけを持つ。拒否なら state は入力そのもの。 */
export type CommandResult =
  | { readonly ok: true; readonly state: EngineState; readonly events: readonly GameEvent[] }
  | {
      readonly ok: false
      readonly state: EngineState
      readonly reason: CommandRejectionReason
      readonly detail?: string
      readonly events: readonly GameEvent[]
    }

/** フェーズに合わない操作をしたときのエラー（assertPlaying 用）。 */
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

/** 進行中の手番であることを表明する。決着後は GameFinishedError、それ以外のフェーズは WrongPhaseError。 */
export function assertPlaying(state: EngineState): void {
  assertNotFinished(state)
  if (state.phase !== "PlayerTurn") throw new WrongPhaseError("PlayerTurn", state.phase)
}

const NO_EVENTS: readonly GameEvent[] = Object.freeze([])

function run(state: EngineState, validation: CommandValidation, resolve: () => Resolution): CommandResult {
  if (!validation.ok) {
    return { ok: false, state, reason: validation.reason, detail: validation.detail, events: NO_EVENTS }
  }
  const { state: next, events } = resolve()
  return { ok: true, state: next, events }
}

function assertBoard(board: BoardPreset, config: RuleConfig): void {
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

/**
 * 初期状態（formal initWith）。ターン1・A の手番で、A の部隊だけ手番開始済み。
 * board を渡すとプリセットの代わりに使う（テスト用の盤面。boardId はラベルとして残る）。
 */
export function createInitialState(
  boardId: BoardId,
  // M4a-T02b で M4a ロジックを実装するまで、既定は M3 互換の設定にする。
  config: RuleConfig = M3_RULE_CONFIG,
  board: BoardPreset = getBoardPreset(boardId),
): EngineState {
  assertBoard(board, config)
  const units = Object.fromEntries(
    UNIT_IDS.map((id): [UnitId, TurnUnit] => {
      const pos = board.initialUnits[id]
      const unit: TurnUnit = {
        id,
        owner: playerOf(id),
        pos,
        hp: config.initialHp,
        mp: 0,
        actedThisTurn: false,
        hasMovedThisTurn: false,
        visitedThisTurn: [],
        stationedAtTurnStart: pos,
        newlyRecruited: false,
      }
      return [id, unit.owner === "A" ? startUnit(unit, config) : unit]
    }),
  ) as Record<UnitId, TurnUnit>
  const tiles = Object.fromEntries(
    board.graph.tileIds.map((id): [TileId, TileState] => [
      id,
      {
        id,
        terrain: board.graph.getTerrain(id),
        owner: board.initialOwners.get(id) ?? null,
        traffic: 0,
        hasRoad: false,
        harvestedThisTurn: false,
        feature: board.graph.getLandFeature(id),
        ruinsExplored: false,
        facilities: [],
      },
    ]),
  )
  return freezeState({
    boardId,
    board,
    config,
    turn: 1,
    activePlayer: "A",
    phase: "PlayerTurn",
    remainingSlots: config.slotsPerTurn,
    status: "Playing",
    winner: "NoWinner",
    victoryReason: "None",
    units,
    tiles,
    treasury: { A: config.initialTreasury, B: config.initialTreasury },
    connectedTiles: recomputeAllSupply(board.graph, tiles, units, board.capitals),
    defeatedEnemyCount: { A: 0, B: 0 },
    vpBreakdown: null,
    nextSeq: 0,
  })
}

/** 1歩の移動。 */
export function stepUnit(state: EngineState, unitId: UnitId, toTile: TileId): CommandResult {
  return run(state, validateStepMove(state, unitId, toTile), () => resolveStepMove(state, unitId, toTile))
}

/** 隣接マスの敵への近接攻撃。 */
export function attackUnit(state: EngineState, unitId: UnitId, targetTile: TileId): CommandResult {
  return run(state, validateMeleeAttack(state, unitId, targetTile), () => resolveMeleeAttack(state, unitId, targetTile))
}

/** 手番終了。M3-05 の①〜⑧（領有確定・先着・補給・首都陥落・生産・回復・経済勝利・VP 決着・交代）。 */
export function endPlayerTurn(state: EngineState): CommandResult {
  return run(state, validateEndPlayerTurn(state), () => resolveEndPlayerTurn(state))
}

/** UnitCommand を stepUnit / attackUnit に振り分ける。 */
export function applyCommand(state: EngineState, command: UnitCommand): CommandResult {
  switch (command.kind) {
    case "StepMove":
      return stepUnit(state, command.unitId, command.toTile)
    case "MeleeAttack":
      return attackUnit(state, command.unitId, command.targetTile)
    case "BuildFacility":
    case "Recruit":
      // 規則は M4a-T02b で実装する。型だけ先に用意しているので、呼ばれたらプログラムの誤り。
      throw new RangeError(`${command.kind} は未実装（M4a-T02b で実装する）`)
  }
}
