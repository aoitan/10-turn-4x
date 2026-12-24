// M7a-03: 複数行動手番に対応した決定論 UCT-MCTS（全情報・霧無視の EngineState 直接探索）。
// 木の価値は「勢力 A から見た価値 valueForA ∈ [0, 1]」で統一して保持する。逆伝播では符号反転せず、
// 選択時だけ親の activePlayer が B なら 1 - 平均値を最大化する（同一勢力が連続行動するため単純 negamax にしない）。
// 乱数は src/core/rng.ts の Mulberry32 だけを使う。IO・時刻に依存しない。入力の状態は書き換えない。
import type { AiCommand, AiProfile } from "../core/ai.ts"
import type { EngineState } from "../core/engine.ts"
import type { BoardPreset } from "../core/map-graph.ts"
import { initRngState, nextRngUint32 } from "../core/rng.ts"
import { computeVpBreakdown } from "../core/victory.ts"
import type { PlayerId, TileId } from "../core/types.ts"
import { otherPlayer } from "../core/types.ts"
import { applyAiCommand, commandKey, enumerateLegalCommands } from "./actions.ts"
import { evaluateStateForA, profileCommandPriority } from "./objectives.ts"

export interface MctsOptions {
  readonly iterations?: number
  readonly explorationC?: number
  readonly maxRolloutSteps?: number
  readonly rolloutEpsilon?: number
  readonly maxMatchSteps?: number
  readonly rngSeed: number
  /** 性格。未指定または balanced なら従来の評価・優先度と完全に同一。 */
  readonly profile?: AiProfile
  /** 反復上限（iterations より優先）。 */
  readonly maxIterations?: number
  /** 時間予算（ms）。nowMs と両方あるときだけ有効。少なくとも 1 反復は回す。 */
  readonly timeBudgetMs?: number
  /** 外部注入の時刻（ms）。 */
  readonly nowMs?: () => number
  /**
   * 相手席のプロファイル（既定 "balanced"）。profile が balanced 以外のとき、評価は根の手番席に固定して割り当てる:
   * profileA = root==="A" ? profile : opponentProfile、profileB = root==="B" ? profile : opponentProfile（打ち切り時の手番に依存しない）。
   * ロールアウトの優先度は根の席の手番なら profile、相手の手番なら opponentProfile。ismcts と同じ評価契約。
   */
  readonly opponentProfile?: AiProfile
}

export interface MctsResult {
  readonly command: AiCommand
  readonly visits: number
  readonly valueForA: number
  readonly exploredNodes: number
  /** 実行した反復数（1 手パスは 0）。 */
  readonly simulations: number
  /** 木の展開・ロールアウト中に呼んだ applyAiCommand の合計（探索しない 1 手パスは 0）。 */
  readonly engineApplyCalls: number
  readonly infoRegime: "full_info_ignores_fog"
}

export const DEFAULT_MCTS_ITERATIONS = 40
export const DEFAULT_MCTS_ROLLOUT_STEPS = 48
const DEFAULT_EXPLORATION_C = 0.9
const DEFAULT_ROLLOUT_EPSILON = 0.25

/** 局面評価（A 視点、[0, 1]）。決着済みは勝敗と早期決着、未決着は VP 差ほかのシグモイド写像。 */
export function evaluateTerminalForA(state: EngineState): number {
  if (state.status === "Finished") {
    const frac = state.turn / (state.config.maxTurns + 1)
    if (state.winner === "WinnerA") return 0.95 + 0.05 * (1 - frac)
    if (state.winner === "WinnerB") return 0.05 * frac
    return 0.5
  }
  const vp = computeVpBreakdown(state.tiles, state.connectedTiles, state.treasury, state.defeatedEnemyCount, state.config, {
    science: state.science,
    exploredRuinsCount: state.exploredRuinsCount,
    techs: state.techs,
  })
  let hpA = 0
  let hpB = 0
  for (const unit of Object.values(state.units)) {
    if (unit.hp <= 0) continue
    if (unit.owner === "A") hpA += unit.hp
    else hpB += unit.hp
  }
  const diff = vp.A.total - vp.B.total + (state.techs.A.length - state.techs.B.length) * 0.5 + (hpA - hpB) * 0.1
  return 0.5 + 0.38 * Math.tanh(diff / 25)
}

// ---- ロールアウト用の軽量優先順位 ----

const distanceCache = new WeakMap<BoardPreset, Record<PlayerId, ReadonlyMap<TileId, number>>>()

/** 各勢力の首都からの隣接グラフ距離（BFS）。 */
function capitalDistances(board: BoardPreset): Record<PlayerId, ReadonlyMap<TileId, number>> {
  const cached = distanceCache.get(board)
  if (cached !== undefined) return cached
  const bfs = (start: TileId): Map<TileId, number> => {
    const dist = new Map<TileId, number>([[start, 0]])
    const queue: TileId[] = [start]
    for (let head = 0; head < queue.length; head++) {
      const t = queue[head]
      for (const n of board.graph.neighbors(t)) {
        if (dist.has(n)) continue
        dist.set(n, (dist.get(t) ?? 0) + 1)
        queue.push(n)
      }
    }
    return dist
  }
  const value = { A: bfs(board.capitals.A), B: bfs(board.capitals.B) }
  distanceCache.set(board, value)
  return value
}

/** コマンドの静的な優先度（大きいほど先に試す）。中世解禁は即勝利なので最優先、手番終了は最後。 */
export function commandPriority(state: EngineState, cmd: AiCommand): number {
  switch (cmd.kind) {
    case "UnlockTech":
      return cmd.tech === "Medieval" ? 100 : 50
    case "MeleeAttack":
      return 60
    case "RangedAttack":
      return 55
    case "BuildFacility":
      return cmd.facility === "Economic" ? 45 : cmd.facility === "Science" ? 44 : 30
    case "Recruit":
      return cmd.targetTile === undefined ? 12 : 40
    case "ChooseRuinsReward":
      return 10
    case "ChooseObjective":
      return 10
    case "AdditionalResearch":
      return 15
    case "StepMove": {
      const unit = state.units[cmd.unitId]
      const dist = capitalDistances(state.board)[otherPlayer(state.activePlayer)]
      const before = dist.get(unit.pos) ?? 0
      const after = dist.get(cmd.toTile) ?? 0
      return 20 + (before - after) * 5
    }
    case "EndPlayerTurn":
      return -100
  }
}

type PriorityFn = (state: EngineState, cmd: AiCommand) => number
type EvalFn = (state: EngineState) => number

function orderedByPriority(state: EngineState, legal: readonly AiCommand[], priority: PriorityFn): AiCommand[] {
  return legal
    .map((cmd) => ({ cmd, p: priority(state, cmd), key: commandKey(cmd) }))
    .sort((x, y) => y.p - x.p || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))
    .map((x) => x.cmd)
}

/** ロールアウト 1 回。epsilon でランダム合法手、それ以外は優先度最大（同点は乱数で 1 つ）。 */
function rollout(
  start: EngineState,
  maxSteps: number,
  epsilon: number,
  rng: { state: number },
  priority: PriorityFn,
  evaluate: EvalFn,
  counter: { calls: number },
): number {
  let state = start
  for (let step = 0; step < maxSteps && state.status === "Playing"; step++) {
    const legal = enumerateLegalCommands(state)
    if (legal.length === 0) break
    const draw = nextRngUint32(rng.state)
    rng.state = draw.nextState
    let chosen: AiCommand
    if (draw.value / 4294967296 < epsilon) {
      chosen = legal[(nextOf(rng) >>> 0) % legal.length]
    } else {
      let best = -Infinity
      let ties: AiCommand[] = []
      for (const cmd of legal) {
        const p = priority(state, cmd)
        if (p > best) {
          best = p
          ties = [cmd]
        } else if (p === best) ties.push(cmd)
      }
      chosen = ties[nextOf(rng) % ties.length]
    }
    counter.calls++
    const result = applyAiCommand(state, chosen)
    if (!result.ok) break
    state = result.state
  }
  return evaluate(state)
}

function nextOf(rng: { state: number }): number {
  const draw = nextRngUint32(rng.state)
  rng.state = draw.nextState
  return draw.value
}

// ---- 木 ----

interface Node {
  readonly state: EngineState
  readonly parent: Node | null
  readonly command: AiCommand | null
  readonly children: Node[]
  untried: AiCommand[] | null
  visits: number
  totalValueForA: number
}

function makeNode(state: EngineState, parent: Node | null, command: AiCommand | null): Node {
  return { state, parent, command, children: [], untried: null, visits: 0, totalValueForA: 0 }
}

/** 手番勢力から見た平均価値。 */
function meanFor(node: Node, player: PlayerId): number {
  if (node.visits === 0) return 0.5
  const mean = node.totalValueForA / node.visits
  return player === "A" ? mean : 1 - mean
}

function selectChild(node: Node, c: number): Node {
  const player = node.state.activePlayer
  const logN = Math.log(Math.max(1, node.visits))
  let best: Node | null = null
  let bestScore = -Infinity
  let bestKey = ""
  for (const child of node.children) {
    const score = meanFor(child, player) + c * Math.sqrt(logN / Math.max(1, child.visits))
    const key = child.command === null ? "" : commandKey(child.command)
    if (score > bestScore || (score === bestScore && key < bestKey)) {
      best = child
      bestScore = score
      bestKey = key
    }
  }
  if (best === null) throw new RangeError("子ノードがない")
  return best
}

/** 手番勢力の最善手を UCT-MCTS で選ぶ。合法手が 1 つなら探索せず即返す。 */
export function decideMctsCommand(state: EngineState, options: MctsOptions): MctsResult {
  for (const [name, value] of [["iterations", options.iterations], ["maxIterations", options.maxIterations]] as const) {
    if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
      throw new RangeError(`MctsOptions.${name} は 1 以上の整数でなければならない: ${String(value)}`)
    }
  }
  const legal = enumerateLegalCommands(state)
  if (legal.length === 0) throw new RangeError("合法手がない（決着済み）")
  if (legal.length === 1) {
    return { command: legal[0], visits: 0, valueForA: evaluateTerminalForA(state), exploredNodes: 0, simulations: 0, engineApplyCalls: 0, infoRegime: "full_info_ignores_fog" }
  }
  const limit = options.maxIterations ?? options.iterations ?? DEFAULT_MCTS_ITERATIONS
  const profile = options.profile
  const customProfile = profile !== undefined && profile !== "balanced"
  const rootPlayer = state.activePlayer
  const opponentProfile: AiProfile = options.opponentProfile ?? "balanced"
  const priority: PriorityFn = customProfile
    ? (s, cmd) => profileCommandPriority(s, cmd, s.activePlayer === rootPlayer ? profile : opponentProfile)
    : commandPriority
  const evalProfileA: AiProfile = customProfile ? (rootPlayer === "A" ? profile : opponentProfile) : "balanced"
  const evalProfileB: AiProfile = customProfile ? (rootPlayer === "B" ? profile : opponentProfile) : "balanced"
  const evaluate: EvalFn = customProfile ? (s) => evaluateStateForA(s, evalProfileA, evalProfileB) : evaluateTerminalForA
  const counter = { calls: 0 }
  const timed = options.timeBudgetMs !== undefined && options.nowMs !== undefined
  const startMs = timed ? (options.nowMs as () => number)() : 0
  const c = options.explorationC ?? DEFAULT_EXPLORATION_C
  const maxRollout = options.maxRolloutSteps ?? DEFAULT_MCTS_ROLLOUT_STEPS
  const epsilon = options.rolloutEpsilon ?? DEFAULT_ROLLOUT_EPSILON
  const rng = { state: initRngState(options.rngSeed) }
  const root = makeNode(state, null, null)
  root.untried = orderedByPriority(state, legal, priority)
  let nodes = 1
  let simulations = 0

  for (let i = 0; i < limit; i++) {
    if (i > 0 && timed && (options.nowMs as () => number)() - startMs >= (options.timeBudgetMs as number)) break
    let node = root
    for (;;) {
      if (node.state.status === "Finished") break
      if (node.untried === null) node.untried = orderedByPriority(node.state, enumerateLegalCommands(node.state), priority)
      if (node.untried.length > 0) {
        const cmd = node.untried.shift() as AiCommand
        counter.calls++
        const result = applyAiCommand(node.state, cmd)
        if (!result.ok) continue
        const child = makeNode(result.state, node, cmd)
        node.children.push(child)
        nodes++
        node = child
        break
      }
      if (node.children.length === 0) break
      node = selectChild(node, c)
    }
    const reward = node.state.status === "Finished" ? evaluate(node.state) : rollout(node.state, maxRollout, epsilon, rng, priority, evaluate, counter)
    simulations++
    for (let n: Node | null = node; n !== null; n = n.parent) {
      n.visits++
      n.totalValueForA += reward
    }
  }

  const player = state.activePlayer
  let best: Node | null = null
  for (const child of root.children) {
    if (best === null) {
      best = child
      continue
    }
    const keyC = commandKey(child.command as AiCommand)
    const keyB = commandKey(best.command as AiCommand)
    const better =
      child.visits > best.visits ||
      (child.visits === best.visits &&
        (meanFor(child, player) > meanFor(best, player) || (meanFor(child, player) === meanFor(best, player) && keyC < keyB)))
    if (better) best = child
  }
  if (best === null || best.command === null) {
    return { command: root.untried[0] ?? legal[0], visits: 0, valueForA: evaluate(state), exploredNodes: nodes, simulations, engineApplyCalls: counter.calls, infoRegime: "full_info_ignores_fog" }
  }
  return {
    command: best.command,
    visits: best.visits,
    valueForA: best.visits === 0 ? 0.5 : best.totalValueForA / best.visits,
    exploredNodes: nodes,
    simulations,
    engineApplyCalls: counter.calls,
    infoRegime: "full_info_ignores_fog",
  }
}
