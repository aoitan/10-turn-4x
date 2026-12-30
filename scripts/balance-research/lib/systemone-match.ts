// Issue #10: systemone 席 対 heuristic(balanced) の 1 局を回す非同期ランナー。
//
// 真の EngineState を持つのはこのランナー（審判役）だけ。systemone 席の判断は、毎手 buildAiDecisionContext で作った観測コンテキストを
// systemone-adapter の decideViaSystemOne に渡して得る（アダプタは入口でサニタイズし、EngineState を見ない）。
// 「敵首都を狙った局」の判定だけは審判として真の盤面（地形・部隊位置）を使う（モデルには渡さない）。
//
// 対局ループは issue6-ismcts-browser-bench.ts と同じ: 1 手番 MAX_AI_STEPS_PER_TURN 手で手番を締め、総 MAX_TOTAL_STEPS 手で打ち切ったら
// 手番終了だけで決着まで進める。heuristic 席は stepAiPlayer に aiTieBreakSaltOf(rngSeed, 勢力) の塩を渡す。
//   - 粒度 a: 毎手 systemone に合法手を聞く。未探索マスへの手が ImpassableTerrain で拒否されたら、そのマスを記憶して同じ手番で聞き直す
//     （stepAiPlayer と同じ扱い。観測上は合法な手なので反則には数えない）。それ以外の拒否は数えて手番を締める。
//   - 粒度 b: 手番の最初の 1 回だけ方針を聞き、手番の残りはその方針のプロファイルで stepAiPlayer を回す。選択フェーズは毎回 1 行動として聞く。
import { MAX_AI_STEPS_PER_TURN, aiTieBreakSaltOf, buildAiDecisionContext, stepAiPlayer } from "../../../src/core/ai-runner.ts"
import type { AiCommand } from "../../../src/core/ai.ts"
import { applyCommand, createInitialStateFromIsland, endPlayerTurn } from "../../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../../src/core/islands/index.ts"
import type { IslandId } from "../../../src/core/islands/index.ts"
import type { PlayerId, TileId, UnitId } from "../../../src/core/types.ts"
import { otherPlayer } from "../../../src/core/types.ts"
import { decideViaSystemOne } from "./systemone-adapter.ts"
import type { DecideOptions, Granularity, SystemOnePlan } from "./systemone-adapter.ts"

export const MAX_TOTAL_STEPS = 400

export interface SystemOneGameRecord {
  readonly seed: number
  readonly modelSeat: PlayerId
  readonly granularity: Granularity
  readonly winner: string
  readonly victoryReason: string
  readonly turns: number
  /** モデル席から見た 1 / 0.5 / 0。 */
  readonly score: number
  /** 敵首都に隣接（または到達）したか、敵首都へ近づく海マスに進入した手番が 1 回以上あったか。 */
  readonly targetedEnemyCapital: boolean
  /** 未探索マスの地形拒否で聞き直した回数（観測上は合法）。 */
  readonly unexploredRetries: number
  /** 上の再試行以外でエンジンに拒否された手（起きない想定。起きたら手番を締めて数える）。 */
  readonly engineRejections: number
  /** MAX_TOTAL_STEPS で打ち切ったか。 */
  readonly truncated: boolean
}

export interface SystemOneMatchOptions {
  readonly islandId: IslandId
  readonly civ: string
  readonly seed: number
  readonly modelSeat: PlayerId
  readonly granularity: Granularity
  readonly decide: DecideOptions
  readonly maxTotalSteps?: number
}

function applyAi(state: EngineState, command: AiCommand): CommandResult {
  return command.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, command)
}

function closing(state: EngineState): CommandResult {
  if (state.phase === "RuinsRewardChoice") return applyCommand(state, { kind: "ChooseRuinsReward", choiceIndex: 0 })
  if (state.phase === "ObjectiveChoice") return applyCommand(state, { kind: "ChooseObjective", choiceIndex: 0 })
  return endPlayerTurn(state)
}

/** 盤面の全マスの隣接だけでの距離（審判用）。 */
function distancesFrom(state: EngineState, from: TileId): ReadonlyMap<TileId, number> {
  const dist = new Map<TileId, number>([[from, 0]])
  const queue: TileId[] = [from]
  for (let i = 0; i < queue.length; i++) {
    const t = queue[i] as TileId
    for (const n of state.board.graph.neighbors(t)) {
      if (dist.has(n)) continue
      dist.set(n, (dist.get(t) ?? 0) + 1)
      queue.push(n)
    }
  }
  return dist
}

/** 審判: この 1 手の前後で、モデル席の部隊が敵首都を狙ったか。 */
export function targetsEnemyCapital(before: EngineState, after: EngineState, seat: PlayerId): boolean {
  const capital = after.board.capitals[otherPlayer(seat)]
  const near = new Set<TileId>([capital, ...after.board.graph.neighbors(capital)])
  const dist = distancesFrom(after, capital)
  for (const u of Object.values(after.units)) {
    if (u.owner !== seat || u.hp <= 0) continue
    if (near.has(u.pos)) return true
    const prev = before.units[u.id as UnitId]
    if (prev === undefined || prev.pos === u.pos) continue
    if (after.tiles[u.pos]?.terrain === "Sea" && (dist.get(u.pos) ?? Infinity) < (dist.get(prev.pos) ?? Infinity)) return true
  }
  return false
}

/** systemone 席 対 heuristic(balanced) の 1 局。 */
export async function playSystemOneMatch(options: SystemOneMatchOptions): Promise<SystemOneGameRecord> {
  const { modelSeat, granularity } = options
  const maxTotal = options.maxTotalSteps ?? MAX_TOTAL_STEPS
  let state = createInitialStateFromIsland(getCoreIslandManifest(options.islandId), { civA: options.civ, civB: options.civ, rngSeed: options.seed })
  let steps = 0
  let turnKey = ""
  let stepsThisTurn = 0
  let blocked: readonly TileId[] = []
  let plan: SystemOnePlan | null = null
  let targeted = false
  let unexploredRetries = 0
  let engineRejections = 0

  while (state.status === "Playing" && steps < maxTotal) {
    const key = `${state.turn}${state.activePlayer}`
    if (key !== turnKey) {
      turnKey = key
      stepsThisTurn = 0
      blocked = []
      plan = null
    }
    if (stepsThisTurn >= MAX_AI_STEPS_PER_TURN) {
      const r = closing(state)
      if (!r.ok) throw new Error(`手番の締めが拒否された: ${r.reason}`)
      state = r.state
      steps++
      continue
    }
    const player = state.activePlayer
    const before = state
    if (player !== modelSeat) {
      const out = stepAiPlayer(state, { profile: "balanced", blockedUnexploredTiles: blocked, tieBreakSalt: aiTieBreakSaltOf(state.config.rngSeed, player) })
      if (!out.advanced) break
      state = out.state
      blocked = out.blockedUnexploredTiles
    } else if (granularity === "b" && state.phase === "PlayerTurn" && plan !== null) {
      state = advanceWithPlan(state, plan, blocked, (b) => (blocked = b))
    } else {
      const context = buildAiDecisionContext(state, player, blocked)
      const decision = await decideViaSystemOne(context, granularity, options.decide)
      if (decision.kind === "plan") {
        plan = decision.plan
        state = advanceWithPlan(state, plan, blocked, (b) => (blocked = b))
      } else {
        const r = applyAi(state, decision.command)
        if (r.ok) {
          state = r.state
          if (decision.command.kind === "UnlockTech" && decision.command.tech === "Navigation") blocked = []
        } else {
          const cmd = decision.command
          const target = cmd.kind === "StepMove" ? cmd.toTile : cmd.kind === "MeleeAttack" ? cmd.targetTile : null
          const retryable =
            r.reason === "ImpassableTerrain" &&
            target !== null &&
            context.observation.tiles[target]?.visibility === "Unexplored" &&
            !blocked.includes(target)
          if (retryable) {
            unexploredRetries++
            blocked = [...blocked, target]
          } else {
            engineRejections++
            const c = closing(state)
            if (!c.ok) throw new Error(`手番の締めが拒否された: ${c.reason}`)
            state = c.state
          }
        }
      }
    }
    if (player === modelSeat && !targeted && targetsEnemyCapital(before, state, modelSeat)) targeted = true
    steps++
    stepsThisTurn++
  }
  const truncated = state.status === "Playing"
  let guard = 0
  while (state.status === "Playing") {
    const r = closing(state)
    if (!r.ok) throw new Error(`強制終了の手が拒否された: ${r.reason}`)
    state = r.state
    if (++guard > 200) throw new Error("強制終了でも決着しない")
  }
  const won = (modelSeat === "A" && state.winner === "WinnerA") || (modelSeat === "B" && state.winner === "WinnerB")
  const score = won ? 1 : state.winner === "Draw" ? 0.5 : 0
  return {
    seed: options.seed,
    modelSeat,
    granularity,
    winner: state.winner,
    victoryReason: state.victoryReason,
    turns: state.turn,
    score,
    targetedEnemyCapital: targeted,
    unexploredRetries,
    engineRejections,
    truncated,
  }
}

/** 粒度 b: 方針どおりに 1 手進める（プロファイルなら観測 heuristic の stepAiPlayer、end_turn なら手番終了）。 */
function advanceWithPlan(state: EngineState, plan: SystemOnePlan, blocked: readonly TileId[], setBlocked: (b: readonly TileId[]) => void): EngineState {
  if (plan.kind === "end_turn") {
    const r = endPlayerTurn(state)
    if (!r.ok) throw new Error(`手番終了が拒否された: ${r.reason}`)
    return r.state
  }
  const out = stepAiPlayer(state, {
    profile: plan.profile,
    blockedUnexploredTiles: blocked,
    tieBreakSalt: aiTieBreakSaltOf(state.config.rngSeed, state.activePlayer),
  })
  if (!out.advanced) throw new Error("方針の手で状態が進まなかった")
  setBlocked(out.blockedUnexploredTiles)
  return out.state
}
