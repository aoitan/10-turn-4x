// Issue #6 / M17-D05: ブラウザ用 ISMCTS（src/core/ismcts-ai.ts）の速度と強さの計測。
//
// 使い方（リポジトリの根から。Node 24）:
//   node scripts/balance-research/issue6-ismcts-browser-bench.ts                     # 標準（16/24/32/40 反復 × astral・spore、20 seed × 2席 = 各 N=40）
//   node scripts/balance-research/issue6-ismcts-browser-bench.ts --seeds 2 --iterations 16   # 試運転
//   node scripts/balance-research/issue6-ismcts-browser-bench.ts --jobs 4 --out scripts/balance-research/results/issue-6-ismcts-browser-bench.md
//
// 情報前提（InfoRegime）: ISMCTS 席は imperfect_info_fog_on（霧あり・観測射影と決定論化のみ。全情報 MCTS は使わない）、
// 相手席は heuristic（balanced）で observation_only_fog_on。島の Ruleset の霧設定（霧あり）に従う。無印文明・能力なし。
// 対局ループはブラウザ（src/web/controller.ts の advanceAiStep）と同じ: ISMCTS 席は stepIsmctsAiPlayer（探索の種は対局 seed・勢力・
// ターン・手数から導出）、heuristic 席は stepAiPlayer に aiTieBreakSaltOf(rngSeed, 勢力) の塩を渡す。
// 1 手番 MAX_AI_STEPS_PER_TURN 手で手番を締め、総 MAX_TOTAL_STEPS 手で打ち切ったら手番終了だけで決着まで進める。
// 席: 同じ seed で ISMCTS を A と B の両方に置く（先手の有利を打ち消す）。スコア = 勝ち1・引分0.5（ISMCTS 側）。
// 時間: ISMCTS 席の 1 手（stepIsmctsAiPlayer 1 回 = 再試行込み）の performance.now() 差。並列数 --jobs（既定 4）の子プロセスで測るので、
// 値は計測マシンでの参考値（スマホはこれより遅い）。
// 新規シード帯: 20450000〜（〜20449999 の既存帯と重ならない）。
import { spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { MAX_AI_STEPS_PER_TURN, aiTieBreakSaltOf, stepAiPlayer } from "../../src/core/ai-runner.ts"
import { applyCommand, createInitialStateFromIsland, endPlayerTurn } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { IslandId } from "../../src/core/islands/index.ts"
import { DEFAULT_BROWSER_ISMCTS_ITERATIONS, stepIsmctsAiPlayer } from "../../src/core/ismcts-ai.ts"
import type { PlayerId, TileId, UnitId } from "../../src/core/types.ts"

export const DEFAULT_BASE_SEED = 20450000
export const DEFAULT_SEEDS = 20
export const DEFAULT_ITERATIONS = [16, 24, 32, 40] as const
export const ISLANDS: readonly { readonly id: IslandId; readonly civ: string }[] = [
  { id: "astral_sanctuary", civ: "astral_none" },
  { id: "spore_veins", civ: "spore_none" },
]
const MAX_TOTAL_STEPS = 400

/** 採択基準（実行前に固定）。 */
export const DECISION_RULE = Object.freeze({ meanMsMax: 250, p95MsMax: 600, scoreMin: 45, hardStopMeanMs: 1000 })

interface GameRecord {
  readonly seed: number
  readonly ismctsSeat: PlayerId
  readonly winner: string
  readonly victoryReason: string
  readonly turns: number
  readonly score: number
  readonly decisionMs: readonly number[]
}

function closing(state: EngineState): ReturnType<typeof applyCommand> {
  if (state.phase === "RuinsRewardChoice") return applyCommand(state, { kind: "ChooseRuinsReward", choiceIndex: 0 })
  if (state.phase === "ObjectiveChoice") return applyCommand(state, { kind: "ChooseObjective", choiceIndex: 0 })
  return endPlayerTurn(state)
}

export function playBenchGame(islandId: IslandId, civ: string, seed: number, ismctsSeat: PlayerId, iterations: number): GameRecord {
  let state = createInitialStateFromIsland(getCoreIslandManifest(islandId), { civA: civ, civB: civ, rngSeed: seed })
  const decisionMs: number[] = []
  let steps = 0
  let turnKey = ""
  let stepsThisTurn = 0
  let blocked: readonly TileId[] = []
  let scout: UnitId | null = null
  while (state.status === "Playing" && steps < MAX_TOTAL_STEPS) {
    const key = `${state.turn}${state.activePlayer}`
    if (key !== turnKey) {
      turnKey = key
      stepsThisTurn = 0
      blocked = []
      scout = null
    }
    if (stepsThisTurn >= MAX_AI_STEPS_PER_TURN) {
      const r = closing(state)
      if (!r.ok) throw new Error(`手番の締めが拒否された: ${r.reason}`)
      state = r.state
      steps++
      continue
    }
    const player = state.activePlayer
    if (player === ismctsSeat) {
      const t0 = performance.now()
      const out = stepIsmctsAiPlayer(state, { iterations, blockedUnexploredTiles: blocked, scoutFirstStepUnitId: scout, decisionIndex: steps })
      decisionMs.push(performance.now() - t0)
      if (!out.advanced) break
      state = out.state
      blocked = out.blockedUnexploredTiles
      scout = out.scoutFirstStepUnitId
    } else {
      const out = stepAiPlayer(state, { profile: "balanced", blockedUnexploredTiles: blocked, tieBreakSalt: aiTieBreakSaltOf(state.config.rngSeed, player) })
      if (!out.advanced) break
      state = out.state
      blocked = out.blockedUnexploredTiles
    }
    steps++
    stepsThisTurn++
  }
  let guard = 0
  while (state.status === "Playing") {
    const r = closing(state)
    if (!r.ok) throw new Error(`強制終了の手が拒否された: ${r.reason}`)
    state = r.state
    if (++guard > 200) throw new Error("強制終了でも決着しない")
  }
  const won = (ismctsSeat === "A" && state.winner === "WinnerA") || (ismctsSeat === "B" && state.winner === "WinnerB")
  const score = won ? 1 : state.winner === "Draw" ? 0.5 : 0
  return { seed, ismctsSeat, winner: state.winner, victoryReason: state.victoryReason, turns: state.turn, score, decisionMs }
}

// ---- 集計 ----

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.NaN
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx] as number
}

export interface CellSummary {
  readonly islandId: IslandId
  readonly iterations: number
  readonly n: number
  readonly decisions: number
  readonly meanMs: number
  readonly p95Ms: number
  readonly maxMs: number
  readonly scorePct: number
  readonly ciLow: number
  readonly ciHigh: number
  readonly scoreA: number
  readonly scoreB: number
  readonly reasons: Readonly<Record<string, number>>
}

function summarize(islandId: IslandId, iterations: number, games: readonly GameRecord[]): CellSummary {
  const ms = games.flatMap((g) => g.decisionMs).sort((a, b) => a - b)
  const scores = games.map((g) => g.score)
  const n = scores.length
  const mean = scores.reduce((a, b) => a + b, 0) / n
  const variance = n > 1 ? scores.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0
  const half = 1.96 * Math.sqrt(variance / n)
  const seatScore = (seat: PlayerId): number => {
    const s = games.filter((g) => g.ismctsSeat === seat)
    return s.length === 0 ? Number.NaN : (100 * s.reduce((a, g) => a + g.score, 0)) / s.length
  }
  const reasons: Record<string, number> = {}
  for (const g of games) {
    const label = g.score === 1 ? `勝:${g.victoryReason}` : g.score === 0 ? `負:${g.victoryReason}` : `分:${g.victoryReason}`
    reasons[label] = (reasons[label] ?? 0) + 1
  }
  return {
    islandId,
    iterations,
    n,
    decisions: ms.length,
    meanMs: ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length),
    p95Ms: percentile(ms, 95),
    maxMs: ms.length === 0 ? Number.NaN : (ms[ms.length - 1] as number),
    scorePct: 100 * mean,
    ciLow: 100 * Math.max(0, mean - half),
    ciHigh: 100 * Math.min(1, mean + half),
    scoreA: seatScore("A"),
    scoreB: seatScore("B"),
    reasons,
  }
}

export interface Decision {
  readonly adopted: number | null
  readonly hardStop: boolean
  readonly line: string
}

/** 採択: 両島で基準を満たす反復数のうち最大（強さ優先）。なければ null。 */
export function decide(summaries: readonly CellSummary[]): Decision {
  const iters = [...new Set(summaries.map((s) => s.iterations))].sort((a, b) => a - b)
  const ok = iters.filter((it) =>
    summaries
      .filter((s) => s.iterations === it)
      .every((s) => s.meanMs <= DECISION_RULE.meanMsMax && s.p95Ms <= DECISION_RULE.p95MsMax && s.scorePct >= DECISION_RULE.scoreMin),
  )
  const slowest = summaries.filter((s) => s.iterations === Math.max(...iters))
  const hardStop = slowest.some((s) => s.meanMs > DECISION_RULE.hardStopMeanMs)
  if (ok.length === 0) return { adopted: null, hardStop, line: "基準を満たす反復数がない。対戦用 AI（反復数・Web Worker・時間予算）を考え直す。" }
  const adopted = ok[ok.length - 1] as number
  return { adopted, hardStop, line: `このままでよい: ${adopted} 反復を DEFAULT_BROWSER_ISMCTS_ITERATIONS に採択する。` }
}

const ISLAND_LABEL: Readonly<Record<string, string>> = { astral_sanctuary: "星冠の白亜神域", spore_veins: "胞子の脈" }

export function formatMarkdown(summaries: readonly CellSummary[], meta: { seeds: number; baseSeed: number; jobs: number; command: string }): string {
  const d = decide(summaries)
  const lines: string[] = []
  lines.push("# Issue #6 ブラウザ用 ISMCTS の速度と強さ")
  lines.push("")
  lines.push("情報前提: ISMCTS 席 imperfect_info_fog_on（霧あり・観測射影のみ） / 相手 heuristic(balanced) observation_only_fog_on。全情報 MCTS は不使用。")
  lines.push(`シード: ${meta.baseSeed}〜${meta.baseSeed + meta.seeds - 1}（${meta.seeds} seed × 2席 = 各 N=${meta.seeds * 2}）。並列 ${meta.jobs} プロセス。無印文明・能力なし。`)
  lines.push(`採択基準（実行前に固定）: 両島で 1手平均 ≤ ${DECISION_RULE.meanMsMax}ms・p95 ≤ ${DECISION_RULE.p95MsMax}ms・対 heuristic スコア ≥ ${DECISION_RULE.scoreMin}% を満たす最大の反復数。`)
  lines.push("")
  lines.push("| 島 | 反復 | N | ISMCTS手数 | 1手平均ms | p95ms | 最大ms | スコア% | 95%CI | A席% | B席% | 決着 |")
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |")
  for (const s of summaries) {
    const reasons = Object.entries(s.reasons)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k} ${v}`)
      .join(" / ")
    lines.push(
      `| ${ISLAND_LABEL[s.islandId] ?? s.islandId} | ${s.iterations} | ${s.n} | ${s.decisions} | ${s.meanMs.toFixed(1)} | ${s.p95Ms.toFixed(1)} | ${s.maxMs.toFixed(1)} | ${s.scorePct.toFixed(1)} | [${s.ciLow.toFixed(1)}, ${s.ciHigh.toFixed(1)}] | ${s.scoreA.toFixed(1)} | ${s.scoreB.toFixed(1)} | ${reasons} |`,
    )
  }
  lines.push("")
  lines.push(`結論: ${d.line}${d.hardStop ? `（最大反復で 1手平均 ${DECISION_RULE.hardStopMeanMs}ms 超の島がある）` : ""}`)
  lines.push("")
  lines.push(`再現: \`${meta.command}\``)
  return `${lines.join("\n")}\n`
}

// ---- CLI ----

function argValue(args: readonly string[], name: string): string | undefined {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

async function runChild(script: string, args: readonly string[]): Promise<GameRecord[]> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: ["ignore", "pipe", "inherit"] })
    let out = ""
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")))
    child.on("error", reject)
    child.on("close", (code) => (code === 0 ? resolvePromise(JSON.parse(out) as GameRecord[]) : reject(new Error(`子プロセスが失敗: ${code}`))))
  })
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const seeds = Number(argValue(args, "--seeds") ?? DEFAULT_SEEDS)
  const baseSeed = Number(argValue(args, "--base-seed") ?? DEFAULT_BASE_SEED)
  const jobs = Number(argValue(args, "--jobs") ?? 4)
  const itersArg = argValue(args, "--iterations")
  const iterationsList = itersArg === undefined ? [...DEFAULT_ITERATIONS] : itersArg.split(",").map(Number)
  const islandArg = argValue(args, "--islands")
  const islands = islandArg === undefined ? ISLANDS : ISLANDS.filter((i) => islandArg.split(",").includes(i.id))
  const out = argValue(args, "--out")

  // 子プロセス: 1 条件（島・反復・席）を逐次に回して JSON を stdout へ出す。
  const cell = argValue(args, "--cell")
  if (cell !== undefined) {
    const [islandId, civ, iter, seat] = cell.split(":") as [IslandId, string, string, PlayerId]
    const games: GameRecord[] = []
    for (let i = 0; i < seeds; i++) games.push(playBenchGame(islandId, civ, baseSeed + i, seat, Number(iter)))
    process.stdout.write(JSON.stringify(games))
    return
  }

  const script = fileURLToPath(import.meta.url)
  const tasks: { islandId: IslandId; iterations: number; seat: PlayerId; civ: string }[] = []
  for (const island of islands) for (const it of iterationsList) for (const seat of ["A", "B"] as const) tasks.push({ islandId: island.id, iterations: it, seat, civ: island.civ })
  const results: GameRecord[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const started = performance.now()
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(jobs, tasks.length)) }, async () => {
      while (next < tasks.length) {
        const index = next++
        const t = tasks[index] as (typeof tasks)[number]
        results[index] = await runChild(script, ["--cell", `${t.islandId}:${t.civ}:${t.iterations}:${t.seat}`, "--seeds", String(seeds), "--base-seed", String(baseSeed)])
        done++
        process.stderr.write(`\r  ${done}/${tasks.length} 条件（${((performance.now() - started) / 1000).toFixed(0)} 秒）`)
      }
    }),
  )
  process.stderr.write("\n")
  const summaries: CellSummary[] = []
  for (const island of islands) {
    for (const it of iterationsList) {
      const games = tasks.flatMap((t, i) => (t.islandId === island.id && t.iterations === it ? (results[i] as GameRecord[]) : []))
      summaries.push(summarize(island.id, it, games))
    }
  }
  const command = ["node scripts/balance-research/issue6-ismcts-browser-bench.ts", ...args].join(" ")
  const md = formatMarkdown(summaries, { seeds, baseSeed, jobs, command })
  process.stdout.write(md)
  process.stdout.write(`現在の DEFAULT_BROWSER_ISMCTS_ITERATIONS = ${DEFAULT_BROWSER_ISMCTS_ITERATIONS}\n`)
  if (out !== undefined) {
    const path = resolve(out)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, md)
    writeFileSync(path.replace(/\.md$/, ".json"), `${JSON.stringify(summaries, null, 2)}\n`)
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
