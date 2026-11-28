// 逐次ターンの行動の検証（v0.3）。formal/f1_turn_movement.qnt の canCommand / canStepMove / canMeleeAttack に、
// 拒否の理由を加えたもの。状態は読むだけで書き換えない。
import type { BoardPreset } from "./map-graph.ts"
import type { RuleConfig } from "./ruleset.ts"
import type {
  BoardId,
  CommandRejectionReason,
  GameStatus,
  Phase,
  PlayerId,
  TileId,
  TileState,
  TurnUnit,
  UnitId,
  VictoryReason,
  VpBreakdown,
  Winner,
} from "./types.ts"
import { isFinished } from "./victory.ts"

/** エンジンが扱う状態（formal の状態変数に、盤面・設定・イベント通し番号を加えたもの）。凍結して扱う。 */
export interface EngineState {
  readonly boardId: BoardId
  /** 規則が参照する盤面（隣接グラフ・首都・初期配置）。ゲーム中は変わらない。 */
  readonly board: BoardPreset
  readonly config: RuleConfig
  readonly turn: number
  readonly activePlayer: PlayerId
  readonly phase: Phase
  readonly remainingSlots: number
  readonly status: GameStatus
  readonly winner: Winner
  readonly victoryReason: VictoryReason
  readonly units: Readonly<Record<UnitId, TurnUnit>>
  readonly tiles: Readonly<Record<TileId, TileState>>
  /** 国庫（M3-03、2倍整数スケール）。 */
  readonly treasury: Readonly<Record<PlayerId, number>>
  /** 補給接続した自領マス（昇順、M3-04）。初期状態と毎操作の後に再計算する。 */
  readonly connectedTiles: Readonly<Record<PlayerId, readonly TileId[]>>
  /** 勢力が撃破した敵部隊の数（先制撃破・反撃撃破の両方、M3-03）。 */
  readonly defeatedEnemyCount: Readonly<Record<PlayerId, number>>
  /** 決着時の VP 内訳。進行中は null。決着の理由によらず、決着した時点の値を必ず持ち、GameEnded と一致する。 */
  readonly vpBreakdown: Readonly<Record<PlayerId, VpBreakdown>> | null
  /** 次に発行するイベントの seq。 */
  readonly nextSeq: number
}

export interface CommandRejection {
  readonly ok: false
  readonly reason: CommandRejectionReason
  /** 開発者向けの事実の補足。画面の文言は reason から組み立てる。 */
  readonly detail?: string
}
export type CommandValidation = { readonly ok: true } | CommandRejection

const ACCEPTED: CommandValidation = Object.freeze({ ok: true })
const reject = (reason: CommandRejectionReason, detail: string): CommandRejection => ({ ok: false, reason, detail })

export function isAlive(unit: TurnUnit): boolean {
  return unit.hp > 0
}

/** そのマスにいる生存部隊。いなければ undefined。 */
export function unitAt(state: EngineState, tile: TileId): TurnUnit | undefined {
  return Object.values(state.units).find((unit) => isAlive(unit) && unit.pos === tile)
}

function playingRejection(state: EngineState): CommandRejection | null {
  if (isFinished(state)) return reject("GameFinished", `決着済み（${state.winner}）`)
  if (state.phase !== "PlayerTurn") return reject("WrongPhase", `現在は ${state.phase}`)
  return null
}

/**
 * 部隊に指示できるか（canCommand）。手番の勢力の生存部隊で、移動力が残り、
 * 初めて行動するなら行動枠が残っている（V3-04・V3-Q1）。
 */
function commandRejection(state: EngineState, unitId: UnitId): CommandRejection | null {
  const playing = playingRejection(state)
  if (playing !== null) return playing
  const unit = Object.hasOwn(state.units, unitId) ? state.units[unitId] : undefined
  if (unit === undefined) return reject("NotOwnUnit", `部隊 ${unitId} は存在しない`)
  if (unit.owner !== state.activePlayer) return reject("NotOwnUnit", `${unitId} は ${state.activePlayer} の部隊ではない`)
  if (!isAlive(unit)) return reject("UnitDefeated", `${unitId} は消滅している`)
  if (!unit.actedThisTurn && state.remainingSlots < 1) return reject("NoActionSlot", "行動枠が残っていない")
  if (unit.mp < 1) {
    // 攻撃すると移動力は0になる。歩いた歩数（訪問マス数 - 1）が移動力の上限に満たなければ攻撃で使い切った。
    // 撃破して進入した場合も訪問に数えるため、1歩後に撃破した場合は NoMovementPoints になる。
    const stepped = unit.visitedThisTurn.length - 1
    return stepped < state.config.moveLimit
      ? reject("AlreadyAttacked", `${unitId} はこの手番に攻撃済み`)
      : reject("NoMovementPoints", `${unitId} の移動力が残っていない`)
  }
  return null
}

/** 1歩の移動（canStepMove）。隣接する通行可能・非占有で、この手番に訪問していないマス（V3-Q3）。 */
export function validateStepMove(state: EngineState, unitId: UnitId, toTile: TileId): CommandValidation {
  const commandIssue = commandRejection(state, unitId)
  if (commandIssue !== null) return commandIssue
  const { graph } = state.board
  const unit = state.units[unitId]
  if (!graph.hasTile(toTile)) return reject("InvalidTileId", `マス ${toTile} は盤面にない`)
  if (!graph.isAdjacent(unit.pos, toTile)) return reject("NotAdjacent", `${unit.pos} と ${toTile} は隣接しない`)
  if (!graph.isPassable(toTile, state.config)) return reject("ImpassableTerrain", `マス ${toTile} は通行できない`)
  const occupant = unitAt(state, toTile)
  if (occupant !== undefined) {
    return occupant.owner === unit.owner
      ? reject("FriendlyOccupied", `マス ${toTile} に味方 ${occupant.id} がいる`)
      : reject("EnemyOccupied", `マス ${toTile} に敵 ${occupant.id} がいる`)
  }
  if (unit.visitedThisTurn.includes(toTile)) return reject("RevisitInSameTurn", `マス ${toTile} はこの手番に訪問済み`)
  return ACCEPTED
}

/** 近接攻撃（canMeleeAttack）。隣接マスに敵の生存部隊がいる。 */
export function validateMeleeAttack(state: EngineState, unitId: UnitId, targetTile: TileId): CommandValidation {
  const commandIssue = commandRejection(state, unitId)
  if (commandIssue !== null) return commandIssue
  const { graph } = state.board
  const unit = state.units[unitId]
  if (!graph.hasTile(targetTile)) return reject("InvalidTileId", `マス ${targetTile} は盤面にない`)
  if (!graph.isAdjacent(unit.pos, targetTile)) return reject("NotAdjacent", `${unit.pos} と ${targetTile} は隣接しない`)
  const occupant = unitAt(state, targetTile)
  if (occupant === undefined) return reject("NoEnemyAtTarget", `マス ${targetTile} に敵がいない`)
  if (occupant.owner === unit.owner) return reject("FriendlyOccupied", `マス ${targetTile} は味方 ${occupant.id}`)
  return ACCEPTED
}

export function validateEndPlayerTurn(state: EngineState): CommandValidation {
  return playingRejection(state) ?? ACCEPTED
}

/** UI のハイライト用: 1歩で移動できるマス（昇順）。 */
export function getAvailableMoves(state: EngineState, unitId: UnitId): readonly TileId[] {
  if (commandRejection(state, unitId) !== null) return []
  return state.board.graph.neighbors(state.units[unitId].pos).filter((t) => validateStepMove(state, unitId, t).ok)
}

/** UI のハイライト用: 近接攻撃できるマス（昇順）。 */
export function getAvailableAttacks(state: EngineState, unitId: UnitId): readonly TileId[] {
  if (commandRejection(state, unitId) !== null) return []
  return state.board.graph.neighbors(state.units[unitId].pos).filter((t) => validateMeleeAttack(state, unitId, t).ok)
}
