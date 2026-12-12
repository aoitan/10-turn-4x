// compare-ai-methods.ts が起動する worker。1 チャンク（同一対戦カードの連続シード・固定の席割り当て）を回して局の記録を返す。
// 時間計測は performance.now（この層だけ。src/sim の純粋モジュールには nowMs として注入する）。
import { parentPort } from "node:worker_threads"
const R = new URL("../../src", import.meta.url).pathname
const { playSimMatch } = await import(`${R}/sim/policies.ts`)

export interface Contestant {
  readonly label: string
  readonly policy: "heuristic" | "noisy-heuristic" | "mcts-fullinfo" | "ismcts"
  readonly profile?: "balanced" | "aggressive" | "science" | "economic"
  readonly iterations?: number
  readonly timeBudgetMs?: number
}

export interface CompareTask {
  readonly board: string
  readonly overrides: Record<string, unknown>
  readonly fogEnabled: boolean
  readonly seedBase: number
  readonly start: number
  readonly n: number
  readonly x: Contestant
  readonly y: Contestant
  /** x が座る席。 */
  readonly xSeat: "A" | "B"
  /** 探索乱数の独立シードの元（対局 seed とは切り離す）。局ごとの searchSeed は局の番号から導出する。 */
  readonly searchSeedBase: number
}

/** 局の番号 i から探索シードを導出する（対局 seed とは別系列。x の席が A/B どちらでも同じ番号なら同じ値）。 */
export function deriveSearchSeed(searchSeedBase: number, gameIndex: number): number {
  return (Math.imul(gameIndex + 1, 0x9e3779b1) ^ searchSeedBase) >>> 0
}

export interface CompareGame {
  readonly seed: number
  readonly xSeat: "A" | "B"
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly vpX: number
  readonly vpY: number
  readonly infoRegimeX: string
  readonly infoRegimeY: string
  readonly stats: {
    readonly decisions: number[]
    readonly nodes: number[]
    readonly simulations: number[]
    /** 探索内部の仮想適用回数。 */
    readonly virtualApplies: number[]
    /** 実局の applyCommand 呼び出し回数（再試行を含む）。 */
    readonly realApplies: number[]
    /** 観測矛盾で棄却した決定論化粒子数。 */
    readonly inconsistent: number[]
    readonly terrainRetries: number[]
    readonly unexpectedRejections: number[]
    readonly elapsedMs: number[]
  }
  readonly forcedClosingSteps: number
  readonly wallMs: number
}

function searchOptions(c: Contestant): { iterations?: number; maxIterations?: number; timeBudgetMs?: number; maxRolloutSteps?: number } {
  const timed = c.timeBudgetMs !== undefined
  return {
    ...(timed ? { iterations: 100000, timeBudgetMs: c.timeBudgetMs } : c.iterations !== undefined ? { iterations: c.iterations } : {}),
  }
}

export function runCompareTask(task: CompareTask): CompareGame[] {
  const { x, y, xSeat } = task
  const seatA = xSeat === "A" ? x : y
  const seatB = xSeat === "A" ? y : x
  if (seatA.policy === seatB.policy && (seatA.policy === "mcts-fullinfo" || seatA.policy === "ismcts")) {
    if (JSON.stringify(searchOptions(seatA)) !== JSON.stringify(searchOptions(seatB))) {
      throw new Error("同一エンジン同士で探索設定が異なる対戦カードは未対応（playSimMatch の探索設定が席共通のため）")
    }
  }
  const searchFor = (policy: string): ReturnType<typeof searchOptions> => {
    const c = seatA.policy === policy ? seatA : seatB.policy === policy ? seatB : null
    return c === null ? {} : searchOptions(c)
  }
  const variant = { id: "cmp", group: "baseline", label: "cmp", description: "", fogEnabled: task.fogEnabled, configOverrides: task.overrides }
  const out: CompareGame[] = []
  for (let i = task.start; i < task.start + task.n; i++) {
    const seed = task.seedBase + i
    const t0 = performance.now()
    const r = playSimMatch({
      boardId: task.board,
      variant,
      seed,
      searchSeed: deriveSearchSeed(task.searchSeedBase, i),
      policyA: seatA.policy,
      policyB: seatB.policy,
      profileA: seatA.profile,
      profileB: seatB.profile,
      mctsOptions: searchFor("mcts-fullinfo"),
      ismctsOptions: searchFor("ismcts"),
      nowMs: () => performance.now(),
      collectStats: true,
    })
    const wallMs = performance.now() - t0
    const ds = r.decisionStats!
    const pick = (a: number, b: number): number[] => (xSeat === "A" ? [a, b] : [b, a])
    const winnerSeat = r.winner === "WinnerA" ? "A" : r.winner === "WinnerB" ? "B" : "Draw"
    out.push({
      seed,
      xSeat,
      winner: winnerSeat === "Draw" || r.winner === "NoWinner" ? "Draw" : winnerSeat === xSeat ? "X" : "Y",
      reason: r.victoryReason,
      turns: r.turns,
      vpX: xSeat === "A" ? r.vpA : r.vpB,
      vpY: xSeat === "A" ? r.vpB : r.vpA,
      infoRegimeX: r.seatInfoRegimes![xSeat],
      infoRegimeY: r.seatInfoRegimes![xSeat === "A" ? "B" : "A"],
      stats: {
        decisions: pick(ds.decisionsA, ds.decisionsB),
        nodes: pick(ds.totalNodesA, ds.totalNodesB),
        simulations: pick(ds.totalSimulationsA, ds.totalSimulationsB),
        virtualApplies: pick(ds.totalVirtualApplyCallsA, ds.totalVirtualApplyCallsB),
        realApplies: pick(ds.totalRealApplyCallsA, ds.totalRealApplyCallsB),
        inconsistent: pick(ds.inconsistentDeterminizationsA, ds.inconsistentDeterminizationsB),
        terrainRetries: pick(ds.unexploredTerrainRetriesA, ds.unexploredTerrainRetriesB),
        unexpectedRejections: pick(ds.unexpectedRejectionsA, ds.unexpectedRejectionsB),
        elapsedMs: pick(ds.totalElapsedMsA, ds.totalElapsedMsB),
      },
      forcedClosingSteps: r.forcedClosingSteps ?? 0,
      wallMs,
    })
  }
  return out
}

parentPort?.on("message", ({ index, task }: { index: number; task: CompareTask }) => {
  parentPort!.postMessage({ index, games: runCompareTask(task) })
})
