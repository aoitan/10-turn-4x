// v0.3（逐次ターン）F1 の ITF トレースを TSエンジンで1ステップずつ再生し、毎ステップの状態と要約を完全一致で比べる。
//
// - `--mbt` トレース: mbt::actionTaken と mbt::nondetPicks から操作を決める。前後の状態から逆算した操作とも突き合わせる。
// - Apalache の Witness 反例（mbt 情報なし）: 連続する状態の部隊の位置・HP・手番・決着から操作
//   （stepUnit / attackUnit / endPlayerTurn / 決着後の停止）を逆算する。
//
// トレースの不備（ItfReplayError: 逆算できない、mbt 情報と食い違う、lastAction の写しが前の状態と違う）と、
// エンジンとの不一致（ReplayResult.mismatch: 値の差、操作の拒否、例外、射影できない状態）は区別する。
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { attackUnit, createInitialState, endPlayerTurn, stepUnit } from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { UNIT_IDS } from "../../src/core/types.ts"
import type { BoardId, TileId, UnitId } from "../../src/core/types.ts"
import { asInt, asStr, localVariables, parseItfTrace } from "./itf-parser.ts"
import type { ItfState, ItfTrace, ItfValue, MbtInfo } from "./itf-parser.ts"
import {
  decodeModelPre,
  decodeModelState,
  decodeModelSummary,
  diffCanonical,
  ProjectionError,
  projectEngineState,
  projectEngineSummary,
} from "./state-projection.ts"
import type { CanonicalDifference, CanonicalState, CanonicalSummary, ModelAction } from "./state-projection.ts"

/** 再生に使うエンジンの操作。ミューテーションテストでは、ここを壊した版に差し替える。 */
export interface EngineAdapter {
  readonly createInitialState: (boardId: BoardId, config: RuleConfig) => EngineState
  readonly stepUnit: (state: EngineState, unitId: UnitId, toTile: TileId) => CommandResult
  readonly attackUnit: (state: EngineState, unitId: UnitId, targetTile: TileId) => CommandResult
  readonly endPlayerTurn: (state: EngineState) => CommandResult
}

export const CORE_ENGINE: EngineAdapter = {
  createInitialState: (boardId, config) => createInitialState(boardId, config),
  stepUnit,
  attackUnit,
  endPlayerTurn,
}

export interface F1Instance {
  readonly boardId: BoardId
  readonly maxTurns: number
}

/** formal/ の f1_turn_machine のインスタンス。値はソースと一致することをテストで確かめる。 */
export const F1_INSTANCES = {
  f1_turn_movement: { boardId: "grid2x4_hex", maxTurns: 2 },
  f1_turn_witnesses: { boardId: "grid2x4_hex", maxTurns: 2 },
} as const satisfies Readonly<Record<string, F1Instance>>
export type F1InstanceName = keyof typeof F1_INSTANCES

/**
 * F1 の再生に使う規則の上書き。F1 モデルには自動回復と経済勝利が無いので、その2つだけを無効にする
 * （回復量 0・経済勝利の閾値を到達不能な値に）。先着・安定生産・VP は F1 の状態変数に影響しないので既定のまま動かす。
 * F0（M3-T03）の照合では使わない。
 */
export const F1_RULE_OVERRIDES = Object.freeze({
  healAmount: 0,
  economicVictoryTiles: Number.MAX_SAFE_INTEGER,
}) satisfies Partial<RuleConfig>

/** モデルの1ステップ（エンジンの1操作）。 */
export type ModelStep =
  | { readonly action: "init" }
  | { readonly action: "StepMove"; readonly unit: string; readonly to: number }
  | { readonly action: "MeleeAttack"; readonly unit: string; readonly target: number }
  | { readonly action: "EndPlayerTurn" }
  | { readonly action: "stayFinished" }

/** トレース自体の不備。エンジンとの不一致ではない。 */
export class ItfReplayError extends Error {
  override readonly name = "ItfReplayError"
}

// ---- トレースの読み込み ----

export interface LoadedItfTrace {
  readonly name: string
  /** 元のファイルの内容。不一致のとき、このまま保存する。 */
  readonly text: string
  readonly trace: ItfTrace
}

export function parseItfText(name: string, text: string): LoadedItfTrace {
  return { name, text, trace: parseItfTrace(JSON.parse(text)) }
}

export function loadItfTrace(path: string): LoadedItfTrace {
  return parseItfText(basename(path).replace(/\.itf\.json$/, ""), readFileSync(path, "utf8"))
}

// ---- 結果 ----

export interface Observation {
  readonly state: CanonicalState
  readonly summary: CanonicalSummary
}

export interface ReplayStep extends Observation {
  readonly index: number
  readonly step: ModelStep
}

export interface ReplayMismatch {
  readonly stepIndex: number
  readonly step: ModelStep
  readonly expected: Observation
  /** エンジンの例外などで観測できなかったときは null。 */
  readonly actual: Observation | null
  readonly differences: readonly CanonicalDifference[]
  /** 値の違い以外の理由（例外、操作の拒否、決着後の操作の受け付けなど）。 */
  readonly error: string | null
}

export interface RegressionPaths {
  readonly itfPath: string
  readonly diffPath: string
}

export interface ReplayResult {
  readonly ok: boolean
  readonly name: string
  readonly source: "mbt" | "apalache"
  readonly instance: F1InstanceName
  readonly boardId: BoardId
  readonly maxTurns: number
  readonly totalSteps: number
  /** 一致を確かめたステップ数（初期状態を含む）。 */
  readonly comparedSteps: number
  readonly steps: readonly ReplayStep[]
  readonly mismatch?: ReplayMismatch
  readonly regression?: RegressionPaths
}

export interface ReplayOptions {
  readonly engine?: EngineAdapter
  /** 省略時は変数の接頭辞から判別する。 */
  readonly instance?: F1InstanceName
  /** 不一致の保存先。null なら保存しない。既定は DEFAULT_REGRESSION_DIR。 */
  readonly regressionDir?: string | null
}

// ---- 操作の逆算 ----

const alive = (state: CanonicalState, id: string): boolean => (state.units[id]?.hp ?? 0) > 0

/**
 * 連続する2状態の差から、モデルの1ステップを逆算する。lastAction は使わない。
 * - 決着後: stayFinished
 * - 手番・ターンが変わったか、決着した: EndPlayerTurn
 * - HPが変わった部隊がない: 位置が変わった1部隊の StepMove
 * - HPが減った敵がちょうど1体: その敵のいたマスへの MeleeAttack（攻撃側は位置かHPが変わった手番側の1部隊）
 */
export function inferStep(before: CanonicalState, after: CanonicalState, index: number): ModelStep {
  const where = `状態${index - 1}→${index}`
  if (before.status === "Finished") return { action: "stayFinished" }
  const turnEnded = after.status === "Finished" || after.activePlayer !== before.activePlayer || after.turn !== before.turn
  if (turnEnded) return { action: "EndPlayerTurn" }

  const player = before.activePlayer
  const ids = Object.keys(before.units)
  const moved = ids.filter((id) => after.units[id]?.pos !== before.units[id]?.pos)
  const hurt = ids.filter((id) => after.units[id]?.hp !== before.units[id]?.hp)
  if (hurt.length === 0) {
    if (moved.length !== 1) throw new ItfReplayError(`${where}: 位置が変わった部隊が ${moved.length} 体で、移動として説明できません`)
    const unit = moved[0] as string
    if (before.units[unit]?.owner !== player || !alive(before, unit)) {
      throw new ItfReplayError(`${where}: 手番の勢力の生存部隊でない ${unit} が動きました`)
    }
    return { action: "StepMove", unit, to: after.units[unit]?.pos as number }
  }
  const defenders = hurt.filter((id) => before.units[id]?.owner !== player)
  if (defenders.length !== 1) throw new ItfReplayError(`${where}: HPが変わった敵が ${defenders.length} 体で、攻撃として説明できません`)
  const defender = defenders[0] as string
  const attackers = [...new Set([...moved, ...hurt])].filter((id) => id !== defender)
  if (attackers.length !== 1) throw new ItfReplayError(`${where}: 攻撃側を1体に決められません: ${attackers.join(", ")}`)
  const unit = attackers[0] as string
  if (before.units[unit]?.owner !== player || !alive(before, unit) || !alive(before, defender)) {
    throw new ItfReplayError(`${where}: 攻撃側 ${unit} と防御側 ${defender} の組み合わせが攻撃として説明できません`)
  }
  return { action: "MeleeAttack", unit, target: before.units[defender]?.pos as number }
}

function stepFromMbt(index: number, mbt: MbtInfo): ModelStep {
  const pick = (name: string): ItfValue => {
    const value = mbt.nondetPicks.get(name)
    if (value === undefined) throw new ItfReplayError(`ステップ${index}: nondetPicks に ${name} がありません`)
    return value
  }
  const tile = (name: string): number => Number(asInt(pick(name)))
  switch (mbt.actionTaken) {
    case "init":
    case "EndPlayerTurn":
    case "stayFinished":
      return { action: mbt.actionTaken }
    case "StepMove":
      return { action: "StepMove", unit: asStr(pick("id")), to: tile("dst") }
    case "MeleeAttack":
      return { action: "MeleeAttack", unit: asStr(pick("id")), target: tile("target") }
    default:
      throw new ItfReplayError(`ステップ${index}: 知らない actionTaken です: ${mbt.actionTaken}`)
  }
}

function resolveStep(index: number, mbt: MbtInfo | undefined, inferred: ModelStep): ModelStep {
  if (mbt === undefined) return inferred
  const taken = stepFromMbt(index, mbt)
  if (diffCanonical(taken, inferred).length > 0) {
    throw new ItfReplayError(`ステップ${index}: mbt の操作 ${JSON.stringify(taken)} が、状態の前後 ${JSON.stringify(inferred)} と一致しません`)
  }
  return taken
}

/** lastAction の遷移前の写しが、1つ前の状態（初期状態なら自分自身）と一致することを確かめる。 */
function checkPreSnapshot(index: number, modelStep: ItfState, previous: CanonicalState): void {
  const pre = decodeModelPre(modelStep)
  const expected = {
    turn: previous.turn,
    activePlayer: previous.activePlayer,
    remainingSlots: previous.remainingSlots,
    units: previous.units,
    tiles: previous.tiles,
  }
  const differences = diffCanonical(expected, pre)
  if (differences.length > 0) {
    throw new ItfReplayError(`ステップ${index}: lastAction の遷移前の写しが1つ前の状態と違います: ${JSON.stringify(differences)}`)
  }
}

// ---- 1ステップの実行 ----

/** エンジンが期待どおりに動かなかったことを表す。ReplayMismatch.error になる。 */
class EngineDivergence extends Error {}

interface Performed {
  readonly state: EngineState
  readonly events: readonly GameEvent[]
}

function accepted(operation: string, result: CommandResult): Performed {
  if (result.ok) return result
  throw new EngineDivergence(`${operation} が拒否された: ${result.reason}${result.detail === undefined ? "" : `（${result.detail}）`}`)
}

/** 決着後は、どの部隊・どのマスへの操作も手番終了も GameFinished で拒否され、状態が変わらない（P-11）。 */
function stayFinished(engine: EngineAdapter, state: EngineState): Performed {
  const tiles = state.board.graph.tileIds
  const attempts: [string, () => CommandResult][] = [["endPlayerTurn", () => engine.endPlayerTurn(state)]]
  for (const unit of UNIT_IDS) {
    for (const tile of tiles) {
      attempts.push([`stepUnit(${unit}, ${tile})`, () => engine.stepUnit(state, unit, tile)])
      attempts.push([`attackUnit(${unit}, ${tile})`, () => engine.attackUnit(state, unit, tile)])
    }
  }
  for (const [operation, run] of attempts) {
    const result = run()
    if (result.ok) throw new EngineDivergence(`決着後の ${operation} が受け付けられた（GameFinished で拒否されるはず）`)
    if (result.reason !== "GameFinished") throw new EngineDivergence(`決着後の ${operation} の拒否理由が GameFinished でない: ${result.reason}`)
    if (result.state !== state || result.events.length > 0) throw new EngineDivergence(`決着後の ${operation} が状態かイベントを変えた`)
  }
  return { state, events: [] }
}

function perform(engine: EngineAdapter, current: EngineState, step: ModelStep): Performed {
  switch (step.action) {
    case "init":
      throw new EngineDivergence("初期状態は最初のステップだけ")
    case "StepMove":
      return accepted(`stepUnit(${step.unit}, ${step.to})`, engine.stepUnit(current, step.unit as UnitId, step.to))
    case "MeleeAttack":
      return accepted(`attackUnit(${step.unit}, ${step.target})`, engine.attackUnit(current, step.unit as UnitId, step.target))
    case "EndPlayerTurn":
      return accepted("endPlayerTurn", engine.endPlayerTurn(current))
    case "stayFinished":
      return stayFinished(engine, current)
  }
}

function describeError(error: unknown): string {
  return error instanceof EngineDivergence
    ? error.message
    : error instanceof ProjectionError
      ? `射影できない状態: ${error.message}`
      : `エンジンの例外: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`
}

// ---- 再生 ----

function detectInstance(trace: ItfTrace): F1InstanceName {
  const { module } = localVariables(trace.states[0] as ItfState)
  if (!Object.hasOwn(F1_INSTANCES, module)) throw new ItfReplayError(`知らない F1 のモジュールです: ${module || "（接頭辞なし）"}`)
  return module as F1InstanceName
}

function detectSource(states: readonly ItfState[]): "mbt" | "apalache" {
  const withMbt = states.filter((state) => state.mbt !== undefined).length
  if (withMbt !== 0 && withMbt !== states.length) {
    throw new ItfReplayError(`mbt 情報が ${states.length} 状態のうち ${withMbt} 状態にしかありません`)
  }
  return withMbt === 0 ? "apalache" : "mbt"
}

export function replayItfTrace(loaded: LoadedItfTrace, options: ReplayOptions = {}): ReplayResult {
  const { engine = CORE_ENGINE, regressionDir = DEFAULT_REGRESSION_DIR } = options
  const { states } = loaded.trace
  const source = detectSource(states)
  const instance = options.instance ?? detectInstance(loaded.trace)
  const { boardId, maxTurns } = F1_INSTANCES[instance]
  const config = createRuleConfig({ maxTurns, ...F1_RULE_OVERRIDES })

  const steps: ReplayStep[] = []
  let mismatch: ReplayMismatch | undefined
  let before: CanonicalState | undefined
  let current: EngineState | undefined

  for (const [index, modelStep] of states.entries()) {
    const expectedState = decodeModelState(modelStep)
    checkPreSnapshot(index, modelStep, before ?? expectedState)
    const expected: Observation = { state: expectedState, summary: decodeModelSummary(modelStep) }
    const inferred: ModelStep = before === undefined ? { action: "init" } : inferStep(before, expectedState, index)
    const step = resolveStep(index, modelStep.mbt, inferred)

    let actual: Observation | null = null
    let error: string | null = null
    try {
      let performed: Performed
      if (current === undefined) {
        performed = { state: engine.createInitialState(boardId, config), events: [] }
        if (performed.state.boardId !== boardId) {
          throw new EngineDivergence(`初期状態の盤面 ${performed.state.boardId} がインスタンスの ${boardId} と違う`)
        }
      } else {
        performed = perform(engine, current, step)
      }
      actual = {
        state: projectEngineState(performed.state),
        summary: projectEngineSummary(step.action as ModelAction, current, performed.events),
      }
      current = performed.state
    } catch (thrown) {
      error = describeError(thrown)
    }
    const differences = actual === null ? [] : diffCanonical(expected, actual)
    if (error !== null || differences.length > 0) {
      mismatch = { stepIndex: index, step, expected, actual, differences, error }
      break
    }
    steps.push({ index, step, ...expected })
    before = expectedState
  }

  const result: ReplayResult = {
    ok: mismatch === undefined,
    name: loaded.name,
    source,
    instance,
    boardId,
    maxTurns,
    totalSteps: states.length,
    comparedSteps: steps.length,
    steps,
    ...(mismatch === undefined ? {} : { mismatch }),
  }
  if (mismatch === undefined || regressionDir === null) return result
  return { ...result, regression: saveRegressionArtifact({ dir: regressionDir, loaded, result }) }
}

// ---- 不一致の保存 ----

export const DEFAULT_REGRESSION_DIR = fileURLToPath(new URL("../regressions/itf", import.meta.url))

/** JSON で消える値（undefined・NaN・無限大）も、読める形で残す。 */
function keepUnserializable(_key: string, value: unknown): unknown {
  if (value === undefined) return "<undefined>"
  if (typeof value === "number" && !Number.isFinite(value)) return `<${value}>`
  return value
}

/** 生成日時などの #meta を除いた中身のハッシュ。同じトレースは同じ名前になる。 */
function contentHash(text: string): string {
  const { vars, states } = JSON.parse(text) as { vars: unknown; states: unknown }
  return createHash("sha256").update(JSON.stringify({ vars, states })).digest("hex").slice(0, 8)
}

/** 失敗した元のITFと、失敗ステップ・期待状態・実状態・差分のJSONを書き出す。 */
export function saveRegressionArtifact(input: {
  readonly dir: string
  readonly loaded: LoadedItfTrace
  readonly result: ReplayResult
}): RegressionPaths {
  const { dir, loaded, result } = input
  const { mismatch } = result
  if (mismatch === undefined) throw new ItfReplayError(`${result.name}: 一致しているので保存する不一致がありません`)
  const safeName = loaded.name.replace(/[^A-Za-z0-9_-]+/g, "_")
  const step = String(mismatch.stepIndex).padStart(2, "0")
  const base = `${result.instance}--${safeName}--step${step}--${contentHash(loaded.text)}`
  const itfPath = join(dir, `${base}.itf.json`)
  const diffPath = join(dir, `${base}.diff.json`)
  const diff = {
    trace: loaded.name,
    itfFile: basename(itfPath),
    source: result.source,
    instance: result.instance,
    boardId: result.boardId,
    maxTurns: result.maxTurns,
    totalSteps: result.totalSteps,
    ...mismatch,
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(itfPath, loaded.text)
  writeFileSync(diffPath, `${JSON.stringify(diff, keepUnserializable, 2)}\n`)
  return { itfPath, diffPath }
}
