// F1 の ITF トレースを TSエンジンで再生し、毎ステップの状態と枠の要約を完全一致で比べる。
//
// - `--mbt` トレース: mbt::actionTaken と mbt::nondetPicks から操作を決める。
// - Apalache の反例（mbt 情報なし）: 前後の状態から遷移を特定し、予約は plots から取る。
//   予約は検証なしで入れ、検証も受け付けることを別に確かめる。
//
// トレースの不備（ItfReplayError）と、エンジンとの不一致（ReplayResult.mismatch）は区別する。
// エンジンの例外・予約の拒否・射影できない状態は、エンジンとの不一致として扱う。
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  createInitialState,
  endTurn,
  resolveNextSlot,
  submitPlotsUnchecked,
  submitTurnPlots,
} from "../../src/core/engine.ts"
import type { EngineState, EngineStep, PlotSubmission } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { PLAYER_IDS } from "../../src/core/types.ts"
import type { BoardId, PlayerTurnPlot, SlotCommand, TurnPlot, UnitId } from "../../src/core/types.ts"
import { GameFinishedError } from "../../src/core/victory.ts"
import { localVariables, parseItfTrace } from "./itf-parser.ts"
import type { ItfState, ItfTrace, MbtInfo } from "./itf-parser.ts"
import {
  decodeModelCommand,
  decodeModelState,
  decodeModelSummary,
  diffCanonical,
  ProjectionError,
  projectEngineStateToModel,
  projectSlotSummary,
} from "./state-projection.ts"
import type {
  CanonicalCommand,
  CanonicalDifference,
  CanonicalModelState,
  CanonicalSkip,
  CanonicalSlotSummary,
} from "./state-projection.ts"

/** 再生に使うエンジンの操作。ミューテーションテストでは、ここを壊した版に差し替える。 */
export interface EngineAdapter {
  readonly createInitialState: (boardId: BoardId, config: RuleConfig) => EngineState
  readonly submitTurnPlots: (state: EngineState, plots: TurnPlot) => PlotSubmission
  readonly submitPlotsUnchecked: (state: EngineState, plots: TurnPlot) => EngineStep
  readonly resolveNextSlot: (state: EngineState) => EngineStep
  readonly endTurn: (state: EngineState) => EngineStep
}

export const CORE_ENGINE: EngineAdapter = {
  createInitialState,
  submitTurnPlots,
  submitPlotsUnchecked,
  resolveNextSlot,
  endTurn,
}

export interface F1Instance {
  readonly boardId: BoardId
  readonly maxTurns: number
}

/** formal/ の f1_machine のインスタンス。値はソースと一致することをテストで確かめる。 */
export const F1_INSTANCES = {
  f1_board_2x4: { boardId: "grid2x4_square4", maxTurns: 2 },
  f1_ten_turns: { boardId: "linear7", maxTurns: 10 },
  f1_slot_movement: { boardId: "linear7", maxTurns: 3 },
  f1_witnesses: { boardId: "linear7", maxTurns: 3 },
  f1_witnesses_2x4: { boardId: "grid2x4_square4", maxTurns: 2 },
} as const satisfies Readonly<Record<string, F1Instance>>
export type F1InstanceName = keyof typeof F1_INSTANCES

export const F1_ACTIONS = ["init", "PlotTurn", "ResolveSlot", "EndTurn", "stayFinished"] as const
export type F1Action = (typeof F1_ACTIONS)[number]
type Transition = Exclude<F1Action, "init">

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
  readonly state: CanonicalModelState
  readonly summary: CanonicalSlotSummary
}

export interface ReplayStep extends Observation {
  readonly index: number
  readonly action: F1Action
}

export interface ReplayMismatch {
  readonly stepIndex: number
  readonly action: F1Action
  readonly expected: Observation
  /** エンジンの例外などで観測できなかったときは null。 */
  readonly actual: Observation | null
  readonly differences: readonly CanonicalDifference[]
  /** 値の違い以外の理由（例外、予約の拒否、決着後の操作の受け付けなど）。 */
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
  /** 一致したステップ。 */
  readonly steps: readonly ReplayStep[]
  /** 比較から除いた Apalache のダミー部隊の失効。 */
  readonly excludedDummySkips: readonly (CanonicalSkip & { readonly stepIndex: number })[]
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

// ---- 遷移の特定 ----

/** 前後の状態から遷移を特定する。どれにも当たらなければ例外。 */
export function inferAction(
  before: CanonicalModelState,
  after: CanonicalModelState,
  summary: CanonicalSlotSummary,
): Transition {
  if (before.status === "Finished") return "stayFinished"
  if (before.phase === "Plotting" && after.phase === "ResolvingSlot" && after.slot === 1) return "PlotTurn"
  if (before.phase === "ResolvingSlot" && summary.slot === before.slot) {
    const reserved = Object.fromEntries(
      Object.entries(before.plots).map(([player, commands]) => [player, commands[before.slot - 1]]),
    )
    if (diffCanonical(reserved, summary.lastCommands).length === 0) return "ResolveSlot"
  }
  if (before.phase === "EndingTurn" && (after.phase === "Plotting" || after.phase === "GameOver")) return "EndTurn"
  throw new ItfReplayError(
    `遷移を特定できません: ターン${before.turn} ${before.phase} 枠${before.slot} → ` +
      `ターン${after.turn} ${after.phase} 枠${after.slot}（要約の枠 ${summary.slot}）`,
  )
}

function resolveAction(index: number, mbt: MbtInfo | undefined, inferred: F1Action): F1Action {
  if (mbt === undefined) return inferred
  if (mbt.actionTaken !== inferred) {
    throw new ItfReplayError(`ステップ${index}: actionTaken は ${mbt.actionTaken} だが、状態の前後は ${inferred}`)
  }
  return inferred
}

// ---- 予約の組み立て ----

/** 部隊IDは検査せずに渡す。実在しない部隊の扱いはエンジンの責任。 */
const toEngineCommand = (command: CanonicalCommand): SlotCommand =>
  command.type === "NoCommand" ? command : { type: "Move", unitId: command.unit as UnitId, path: command.path }

function plotsFromPicks(index: number, mbt: MbtInfo): TurnPlot {
  const pick = (name: string): SlotCommand => {
    const value = mbt.nondetPicks.get(name)
    if (value === undefined) throw new ItfReplayError(`ステップ${index}: nondetPicks に ${name} がありません`)
    return toEngineCommand(decodeModelCommand(value))
  }
  return { A: [pick("a1"), pick("a2")], B: [pick("b1"), pick("b2")] }
}

function plotsFromState(index: number, after: CanonicalModelState): TurnPlot {
  const commandsOf = (player: string): PlayerTurnPlot => {
    const commands = after.plots[player]
    if (commands === undefined) throw new ItfReplayError(`ステップ${index}: plots に ${player} がありません`)
    return commands.map(toEngineCommand)
  }
  return { A: commandsOf("A"), B: commandsOf("B") }
}

// ---- 1ステップの実行 ----

/** エンジンが期待どおりに動かなかったことを表す。ReplayMismatch.error になる。 */
class EngineDivergence extends Error {}

const NO_EVENTS: readonly GameEvent[] = []

function submitValidated(engine: EngineAdapter, state: EngineState, plots: TurnPlot): EngineStep {
  const submitted = engine.submitTurnPlots(state, plots)
  if (submitted.ok) return submitted
  throw new EngineDivergence(`submitTurnPlots が予約を拒否した: ${JSON.stringify(submitted.rejections)}`)
}

/**
 * Apalache の反例の予約は検証なしで入れる。ただし F1 の PlotTurn は有効な予約だけを出すので、
 * エンジンの検証も同じ予約を受け付けなければならない（P-02 などの予約の規則を照合から漏らさない）。
 */
function submitFromWitness(engine: EngineAdapter, state: EngineState, plots: TurnPlot): EngineStep {
  const step = engine.submitPlotsUnchecked(state, plots)
  submitValidated(engine, state, plots)
  return step
}

/** 決着後はどの操作も拒否され、状態が変わらない（P-11）。 */
function stayFinished(engine: EngineAdapter, state: EngineState): EngineStep {
  const noCommands = (): PlayerTurnPlot =>
    Array.from({ length: state.context.config.slotsPerTurn }, () => ({ type: "NoCommand" }))
  const plots: TurnPlot = { A: noCommands(), B: noCommands() }

  const submitted = engine.submitTurnPlots(state, plots)
  if (submitted.ok) throw new EngineDivergence("決着後の submitTurnPlots が受け付けられた")
  const reasons = submitted.rejections.map(({ player, reason }) => `${player}:${reason}`).sort()
  if (diffCanonical(PLAYER_IDS.map((player) => `${player}:GameFinished`), reasons).length > 0) {
    throw new EngineDivergence(`決着後の submitTurnPlots の拒否理由が GameFinished でない: ${reasons.join(", ")}`)
  }
  const refused: readonly (readonly [string, () => unknown])[] = [
    ["submitPlotsUnchecked", () => engine.submitPlotsUnchecked(state, plots)],
    ["resolveNextSlot", () => engine.resolveNextSlot(state)],
    ["endTurn", () => engine.endTurn(state)],
  ]
  for (const [operation, run] of refused) {
    let thrown: unknown
    try {
      run()
    } catch (error) {
      thrown = error
    }
    if (!(thrown instanceof GameFinishedError)) {
      throw new EngineDivergence(`決着後の ${operation} が GameFinishedError にならない: ${String(thrown)}`)
    }
  }
  // 渡した状態そのものを返し、書き換えられていればモデルとの比較で検出する。
  return { state, events: NO_EVENTS }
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
  const { module } = localVariables(trace.states[0])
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
  const config = createRuleConfig({ maxTurns })

  const steps: ReplayStep[] = []
  const excludedDummySkips: (CanonicalSkip & { stepIndex: number })[] = []
  let mismatch: ReplayMismatch | undefined
  let before: CanonicalModelState | undefined
  let current: EngineState | undefined

  for (const [index, modelStep] of states.entries()) {
    const { mbt } = modelStep
    const decoded = decodeModelSummary(modelStep)
    const expected: Observation = { state: decodeModelState(modelStep), summary: decoded.summary }
    excludedDummySkips.push(...decoded.excludedDummySkips.map((skip) => ({ stepIndex: index, ...skip })))
    const inferred = before === undefined ? "init" : inferAction(before, expected.state, expected.summary)
    const action = resolveAction(index, mbt, inferred)
    const plots =
      action !== "PlotTurn"
        ? undefined
        : mbt === undefined
          ? plotsFromState(index, expected.state)
          : plotsFromPicks(index, mbt)

    const perform = (): EngineStep => {
      if (current === undefined) return { state: engine.createInitialState(boardId, config), events: NO_EVENTS }
      if (plots !== undefined) {
        return mbt === undefined ? submitFromWitness(engine, current, plots) : submitValidated(engine, current, plots)
      }
      if (action === "ResolveSlot") return engine.resolveNextSlot(current)
      if (action === "EndTurn") return engine.endTurn(current)
      return stayFinished(engine, current)
    }

    let actual: Observation | null = null
    let error: string | null = null
    try {
      const step = perform()
      actual = { state: projectEngineStateToModel(step.state), summary: projectSlotSummary(step.events, step.state) }
      current = step.state
    } catch (thrown) {
      error = describeError(thrown)
    }
    const differences = actual === null ? [] : diffCanonical(expected, actual)
    if (error !== null || differences.length > 0) {
      mismatch = { stepIndex: index, action, expected, actual, differences, error }
      break
    }
    steps.push({ index, action, ...expected })
    before = expected.state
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
    excludedDummySkips,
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
    excludedDummySkips: result.excludedDummySkips,
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(itfPath, loaded.text)
  writeFileSync(diffPath, `${JSON.stringify(diff, keepUnserializable, 2)}\n`)
  return { itfPath, diffPath }
}
