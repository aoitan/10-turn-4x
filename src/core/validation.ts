// 予約（プロット）の検証。F1 の isValidCommand / isValidPlot に、拒否の理由を加えたもの。
// 味方・敵の位置などの動的な条件は見ない。枠の解決時に resolver の collectSlotIntents が判定する（D-02）。
import type { BoardPreset } from "./map-graph.ts"
import type { RuleConfig } from "./ruleset.ts"
import type { GameState, PlayerId, PlotRejectionReason, SlotCommand, TileId, UnitId, UnitState } from "./types.ts"
import { isFinished } from "./victory.ts"

/** 規則の判定に使う盤面の設定。BoardPreset をそのまま渡せる。 */
export type BoardSetup = Pick<BoardPreset, "graph" | "capitals" | "initialOwners" | "initialUnits">

/** ゲーム中に変わらない前提（盤面と試作パラメータ）。 */
export interface RuleContext {
  readonly board: BoardSetup
  readonly config: RuleConfig
}

/** エンジンが扱う状態。GameState（F1 の状態変数）に、不変の前提とイベントの通し番号を加える。 */
export interface EngineState extends GameState {
  readonly context: RuleContext
  /** 次に発行するイベントの seq。 */
  readonly nextSeq: number
}

export interface PlotRejection {
  readonly ok: false
  readonly reason: PlotRejectionReason
  /** 開発者向けの事実の補足。画面の文言は reason から組み立てる。 */
  readonly detail?: string
}
export type PlotValidation = { readonly ok: true } | PlotRejection

const ACCEPTED: PlotValidation = Object.freeze({ ok: true })
const reject = (reason: PlotRejectionReason, detail: string): PlotRejection => ({ ok: false, reason, detail })

/** 部隊表にない部隊IDは undefined。 */
export function findUnit(units: Readonly<Record<UnitId, UnitState>>, unitId: UnitId): UnitState | undefined {
  return Object.hasOwn(units, unitId) ? units[unitId] : undefined
}

export function isAlive(unit: UnitState): boolean {
  return unit.hp > 0
}

/** 経路の形の不備。なければ null。部隊の位置は見ない。 */
export function findPathRejection(
  context: RuleContext,
  start: TileId,
  path: readonly TileId[],
): Extract<
  PlotRejectionReason,
  "InvalidPathLength" | "InvalidTileId" | "NonAdjacentStep" | "ImpassableTerrain" | "RoundTripPath"
> | null {
  const { graph } = context.board
  const { config } = context
  if (path.length < 1 || path.length > config.maxMoveSteps) return "InvalidPathLength"
  if (!path.every((tile) => graph.hasTile(tile))) return "InvalidTileId"
  if (!path.every((tile, i) => graph.isAdjacent(i === 0 ? start : path[i - 1], tile))) return "NonAdjacentStep"
  if (!path.every((tile) => graph.isPassable(tile, config))) return "ImpassableTerrain"
  // #6: 出発元へ戻る経路は不可。2マスなら到着マスが出発元と同じ場合だけが当たる。
  if (path.includes(start)) return "RoundTripPath"
  return null
}

/** F1 の isValidPath。 */
export function isValidPath(context: RuleContext, start: TileId, path: readonly TileId[]): boolean {
  return findPathRejection(context, start, path) === null
}

/** 1枠分のコマンドの検証（構造・所有・生存・経路）。 */
export function validatePlotCommand(
  state: Pick<EngineState, "units" | "context">,
  player: PlayerId,
  command: SlotCommand,
): PlotValidation {
  if (command.type === "NoCommand") return ACCEPTED
  const { unitId, path } = command
  const unit = findUnit(state.units, unitId)
  if (unit === undefined || unit.owner !== player) return reject("NotOwnUnit", `${unitId} は ${player} の部隊ではない`)
  if (!isAlive(unit)) return reject("UnitDead", `${unitId} は消滅している`)
  const reason = findPathRejection(state.context, unit.pos, path)
  if (reason !== null) return reject(reason, `${unitId} の経路 ${[unit.pos, ...path].join("→")}`)
  return ACCEPTED
}

/** 片側の1ターン分の予約の検証。 */
export function validateTurnPlot(
  state: EngineState,
  player: PlayerId,
  commands: readonly SlotCommand[],
): PlotValidation {
  if (isFinished(state)) return reject("GameFinished", `決着済み（${state.winner}）`)
  if (state.phase !== "Plotting") return reject("WrongPhase", `現在のフェーズは ${state.phase}`)
  const { slotsPerTurn } = state.context.config
  if (commands.length !== slotsPerTurn) {
    return reject("WrongSlotCount", `枠数 ${slotsPerTurn} に対して ${commands.length} 件の予約`)
  }
  // P-02: 1部隊1ターン1コマンド。
  const used = new Set<UnitId>()
  for (const command of commands) {
    if (command.type === "NoCommand") continue
    if (used.has(command.unitId)) return reject("DuplicateUnitInTurn", `${command.unitId} を2回以上予約している`)
    used.add(command.unitId)
  }
  for (const [index, command] of commands.entries()) {
    const result = validatePlotCommand(state, player, command)
    if (!result.ok) return reject(result.reason, `枠${index + 1}: ${result.detail}`)
  }
  return ACCEPTED
}
