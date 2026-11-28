// M3 F0（formal/f0_mvp_integrated.qnt・formal/witnesses/f0_witnesses.qnt）の ITF トレースを TS エンジンで1ステップずつ再生し、
// 毎ステップの観測13項目の状態と、イベントから組み立てた要約（手番終了の精算を含む）を完全一致で比べる。
//
// - `--mbt` トレース（f0_mvp_main）: mbt::actionTaken と mbt::nondetPicks から操作を決める。前後の状態から逆算した操作とも突き合わせる。
// - TLC の Witness 反例（mbt 情報なし、f0_witnesses_main / f0_witnesses_ten）: 連続する状態の部隊の位置・HP・手番・決着から操作
//   （stepUnit / attackUnit / endPlayerTurn / 決着後の停止）を逆算する。
// エンジンの設定は、インスタンスの const（MAX_TURNS・経済勝利の閾値）だけを既定の RuleConfig に重ねたもの。
// それ以外の数値（収入・回復・VP 係数・HP・攻撃力・行動枠・移動力・道路閾値）はモデルの定数と既定の RuleConfig が一致することを
// テストで確かめる（F1 の照合で使っていた規則の上書き F1_RULE_OVERRIDES は撤去した）。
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

import type { RuleConfig } from "../../src/core/ruleset.ts"
import { UNIT_IDS } from "../../src/core/types.ts"
import type { BoardId, TileId, UnitId } from "../../src/core/types.ts"
import { asInt, asStr, localVariables, parseItfTraceText, parseStrictJson } from "./itf-parser.ts"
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
import { createM3RuleConfig } from "../unit/helpers/m3-config.ts"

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

export interface F0Instance {
  readonly boardId: BoardId
  readonly maxTurns: number
  /** 操作できる部隊（PLOTTABLE）。 */
  readonly plottable: readonly UnitId[]
  readonly economicVictoryTiles: number
  readonly economicVictoryTreasury: number
}

/**
 * TS と照合する formal/ の f0_mvp_machine のインスタンス（どれも TRACK_SNAPSHOT = true・TRAFFIC_CAP = NO_TRAFFIC_CAP）。
 * 値はソースと一致することをテストで確かめる。f0_mvp_ten_turns は通行回数を頭打ちにし遷移前の写しも持たない縮約なので照合しない
 * （10T の VP 決着は Witness W0-08 の f0_witnesses_ten で照合する）。
 */
export const F0_INSTANCES = {
  f0_mvp_main: { boardId: "grid2x4_hex", maxTurns: 2, plottable: UNIT_IDS, economicVictoryTiles: 4, economicVictoryTreasury: 6 },
  f0_witnesses_main: { boardId: "grid2x4_hex", maxTurns: 3, plottable: UNIT_IDS, economicVictoryTiles: 4, economicVictoryTreasury: 6 },
  f0_witnesses_ten: { boardId: "grid2x4_hex", maxTurns: 10, plottable: ["A0", "B0"], economicVictoryTiles: 5, economicVictoryTreasury: 40 },
} as const satisfies Readonly<Record<string, F0Instance>>
export type F0InstanceName = keyof typeof F0_INSTANCES

/** インスタンスの RuleConfig（インスタンスの const だけを既定値に重ねる）。 */
export function configOf(instance: F0InstanceName): RuleConfig {
  const { maxTurns, economicVictoryTiles, economicVictoryTreasury } = F0_INSTANCES[instance]
  return createM3RuleConfig({ maxTurns, economicVictoryTiles, economicVictoryTreasury })
}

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
  return { name, text, trace: parseItfTraceText(text, name) }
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
  readonly source: "mbt" | "tlc"
  readonly instance: F0InstanceName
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
  readonly instance?: F0InstanceName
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
export function inferStep(
  before: CanonicalState,
  after: CanonicalState,
  index: number,
  plottable: readonly string[] = UNIT_IDS,
): ModelStep {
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
    if (!plottable.includes(unit)) throw new ItfReplayError(`${where}: 操作できない部隊 ${unit} が動きました（PLOTTABLE 外）`)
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
  if (!plottable.includes(unit)) throw new ItfReplayError(`${where}: 操作できない部隊 ${unit} が攻撃しました（PLOTTABLE 外）`)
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
    treasury: previous.treasury,
    defeatedEnemyCount: previous.defeatedEnemyCount,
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

function detectInstance(trace: ItfTrace): F0InstanceName {
  const { module } = localVariables(trace.states[0] as ItfState)
  if (!Object.hasOwn(F0_INSTANCES, module)) throw new ItfReplayError(`知らない F0 のモジュールです: ${module || "（接頭辞なし）"}`)
  return module as F0InstanceName
}

function detectSource(states: readonly ItfState[]): "mbt" | "tlc" {
  const withMbt = states.filter((state) => state.mbt !== undefined).length
  if (withMbt !== 0 && withMbt !== states.length) {
    throw new ItfReplayError(`mbt 情報が ${states.length} 状態のうち ${withMbt} 状態にしかありません`)
  }
  return withMbt === 0 ? "tlc" : "mbt"
}

export function replayItfTrace(loaded: LoadedItfTrace, options: ReplayOptions = {}): ReplayResult {
  const { engine = CORE_ENGINE, regressionDir = DEFAULT_REGRESSION_DIR } = options
  const { states } = loaded.trace
  const source = detectSource(states)
  const instance = options.instance ?? detectInstance(loaded.trace)
  const { boardId, maxTurns, plottable } = F0_INSTANCES[instance]
  const config = configOf(instance)

  const steps: ReplayStep[] = []
  let mismatch: ReplayMismatch | undefined
  let before: CanonicalState | undefined
  let current: EngineState | undefined

  for (const [index, modelStep] of states.entries()) {
    const expectedState = decodeModelState(modelStep)
    checkPreSnapshot(index, modelStep, before ?? expectedState)
    const expected: Observation = { state: expectedState, summary: decodeModelSummary(modelStep) }
    const inferred: ModelStep = before === undefined ? { action: "init" } : inferStep(before, expectedState, index, plottable)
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
  const { vars, states } = parseStrictJson(text, "ITF") as { vars: unknown; states: unknown }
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
