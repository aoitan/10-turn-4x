// AI 手法の比較実験（M13-T02）。全情報 MCTS / 限定情報 MCTS（ismcts）/ ヒューリスティックを、同一シード対・A/B 先後入れ替えで比較する。
// 使い方: node scripts/balance-research/compare-ai-methods.ts [--axes A,B,C,D] [--n <シード数>] [--iter <n>] [--time <ms>]
//   [--seed <n>] [--search-seed <n>] [--board <id>] [--jobs <n>] [--time-jobs <n>] [--measure-speedup] [--no-fog] [--out <md>] [--json <json>]
//   （並列数は JOBS 環境変数、チャンクは CHUNK 環境変数でも指定可）
// 時間予算を使う対戦カード（軸 B と軸 C の時間行）は、並列ワーカーの負荷干渉を避けるため既定で逐次（--time-jobs 1）で回し、これを主基準にする。
// 探索乱数は --search-seed 由来の独立シード（局の番号から導出）で、対局 seed とは切り離す。
//   A: 反復数揃え / B: 時間予算揃え / C: 探索予算スケーリング（ismcts vs heuristic）/ D: プロファイル比較（ismcts vs heuristic）
// 既定は小規模・高速（n=4, iter=40, time=10ms, 軸 A）。n は 1 カードあたりのシード数で、各シードを x が A 席・B 席の両方で回す。
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { availableParallelism } from "node:os"
import { Worker } from "node:worker_threads"
import type { CompareGame, CompareTask, Contestant } from "./compare-ai-worker.ts"

interface Matchup {
  readonly axis: string
  readonly x: Contestant
  readonly y: Contestant
}

interface Args {
  axes: string[]
  n: number
  iter: number
  time: number
  seed: number
  board: string
  jobs: number
  timeJobs: number
  searchSeed: number
  measureSpeedup: boolean
  fog: boolean
  out: string | null
  json: string | null
}

function fail(message: string): never {
  process.stderr.write(`compare-ai-methods: ${message}\n`)
  process.exit(2)
}

function parseArgs(argv: readonly string[]): Args {
  const envJobs = Number(process.env.JOBS)
  const a: Args = {
    axes: ["A"],
    n: 4,
    iter: 40,
    time: 10,
    seed: 20261210,
    board: "grid7x7_hex",
    jobs: Number.isInteger(envJobs) && envJobs >= 1 ? envJobs : Math.max(1, availableParallelism() - 2),
    timeJobs: 1,
    searchSeed: 0x5ea4c4,
    measureSpeedup: false,
    fog: true,
    out: null,
    json: null,
  }
  const int = (flag: string, v: string | undefined, min: number): number => {
    const x = Number(v)
    if (v === undefined || !Number.isInteger(x) || x < min) fail(`${flag} には ${min} 以上の整数が必要: ${String(v)}`)
    return x
  }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === "--no-fog") {
      a.fog = false
      continue
    }
    if (flag === "--measure-speedup") {
      a.measureSpeedup = true
      continue
    }
    const value = argv[++i]
    switch (flag) {
      case "--axes":
        a.axes = (value ?? "").split(",").map((s) => s.trim().toUpperCase())
        if (a.axes.some((x) => !["A", "B", "C", "D"].includes(x))) fail(`--axes は A,B,C,D のいずれか: ${String(value)}`)
        break
      case "--n":
        a.n = int(flag, value, 1)
        break
      case "--iter":
        a.iter = int(flag, value, 1)
        break
      case "--time":
        a.time = int(flag, value, 0)
        break
      case "--seed":
        a.seed = int(flag, value, 0)
        break
      case "--jobs":
        a.jobs = int(flag, value, 1)
        break
      case "--time-jobs":
        a.timeJobs = int(flag, value, 1)
        break
      case "--search-seed":
        a.searchSeed = int(flag, value, 0)
        break
      case "--board":
        if (value === undefined) fail("--board にはボード ID が必要")
        a.board = value
        break
      case "--out":
        if (value === undefined) fail("--out にはパスが必要")
        a.out = value
        break
      case "--json":
        if (value === undefined) fail("--json にはパスが必要")
        a.json = value
        break
      default:
        fail(`不明な引数: ${String(flag)}`)
    }
  }
  return a
}

function buildMatchups(args: Args): Matchup[] {
  const heur: Contestant = { label: "heuristic", policy: "heuristic" }
  const mcts = (o: Partial<Contestant>): Contestant => ({ label: `mcts-fullinfo(${o.timeBudgetMs !== undefined ? `time=${o.timeBudgetMs}ms` : `iter=${o.iterations}`})`, policy: "mcts-fullinfo", ...o })
  const ism = (o: Partial<Contestant>): Contestant => ({
    label: `ismcts(${o.profile !== undefined ? `${o.profile},` : ""}${o.timeBudgetMs !== undefined ? `time=${o.timeBudgetMs}ms` : `iter=${o.iterations}`})`,
    policy: "ismcts",
    ...o,
  })
  const out: Matchup[] = []
  for (const axis of args.axes) {
    if (axis === "A") {
      const m = mcts({ iterations: args.iter })
      const s = ism({ iterations: args.iter })
      out.push({ axis, x: m, y: heur }, { axis, x: s, y: heur }, { axis, x: s, y: m })
    } else if (axis === "B") {
      const m = mcts({ timeBudgetMs: args.time })
      const s = ism({ timeBudgetMs: args.time })
      out.push({ axis, x: m, y: heur }, { axis, x: s, y: heur }, { axis, x: s, y: m })
    } else if (axis === "C") {
      for (const it of [20, 40, 80]) out.push({ axis, x: ism({ iterations: it }), y: heur })
      for (const ms of [5, 15]) out.push({ axis, x: ism({ timeBudgetMs: ms }), y: heur })
    } else {
      for (const profile of ["balanced", "aggressive", "science", "economic"] as const) {
        out.push({ axis, x: ism({ iterations: args.iter, profile }), y: heur })
      }
    }
  }
  return out
}

async function runTasks(tasks: readonly CompareTask[], jobs: number): Promise<CompareGame[][]> {
  const parts: CompareGame[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const started = Date.now()
  const workerCount = Math.max(1, Math.min(jobs, tasks.length))
  await Promise.all(
    Array.from(
      { length: workerCount },
      () =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(new URL("./compare-ai-worker.ts", import.meta.url))
          const feed = (): void => {
            if (next >= tasks.length) {
              void worker.terminate().then(() => resolve())
              return
            }
            const index = next++
            worker.postMessage({ index, task: tasks[index] })
          }
          worker.on("message", ({ index, games }: { index: number; games: CompareGame[] }) => {
            parts[index] = games
            done++
            process.stderr.write(`\r  ${done}/${tasks.length} 塊（${workerCount} 並列、${((Date.now() - started) / 1000).toFixed(0)} 秒）`)
            feed()
          })
          worker.on("error", reject)
          feed()
        }),
    ),
  )
  process.stderr.write("\n")
  return parts
}

const mean = (xs: readonly number[]): number => (xs.length === 0 ? 0 : xs.reduce((s, v) => s + v, 0) / xs.length)
const pct = (k: number, n: number): string => (n === 0 ? "-" : `${((100 * k) / n).toFixed(0)}%`)

/** 1 席ぶんの探索指標（その席が実際に打った全手数での加重平均 = 合計 ÷ 合計意思決定数）。 */
interface SeatMetrics {
  decisions: number
  msPerDecision: number
  nodesPerDecision: number
  simsPerDecision: number
  virtualAppliesPerDecision: number
  realAppliesPerDecision: number
  inconsistentPerDecision: number
}

interface Row {
  axis: string
  x: string
  y: string
  timeBased: boolean
  infoRegimeX: string
  infoRegimeY: string
  games: number
  xWins: number
  yWins: number
  draws: number
  xWinsAsA: number
  gamesAsA: number
  xWinsAsB: number
  gamesAsB: number
  reasons: Record<string, number>
  avgVpDiffX: number
  avgTurns: number
  xMetrics: SeatMetrics
  yMetrics: SeatMetrics
  x_avgTerrainRetries: number
  x_avgUnexpectedRejections: number
  avgForcedClosing: number
  wallSecondsSum: number
}

function seatMetrics(games: readonly CompareGame[], side: 0 | 1): SeatMetrics {
  const sum = (key: keyof CompareGame["stats"]): number => games.reduce((s, g) => s + g.stats[key][side], 0)
  const decisions = sum("decisions")
  const per = (key: keyof CompareGame["stats"]): number => (decisions === 0 ? 0 : sum(key) / decisions)
  return {
    decisions,
    msPerDecision: per("elapsedMs"),
    nodesPerDecision: per("nodes"),
    simsPerDecision: per("simulations"),
    virtualAppliesPerDecision: per("virtualApplies"),
    realAppliesPerDecision: per("realApplies"),
    inconsistentPerDecision: per("inconsistent"),
  }
}

const isTimeBased = (m: Matchup): boolean => m.x.timeBudgetMs !== undefined || m.y.timeBudgetMs !== undefined

function summarize(m: Matchup, games: readonly CompareGame[]): Row {
  const per = (f: (g: CompareGame) => number): number => mean(games.map(f))
  const asA = games.filter((g) => g.xSeat === "A")
  const asB = games.filter((g) => g.xSeat === "B")
  const reasons: Record<string, number> = {}
  for (const g of games) reasons[g.reason] = (reasons[g.reason] ?? 0) + 1
  return {
    axis: m.axis,
    x: m.x.label,
    y: m.y.label,
    timeBased: isTimeBased(m),
    infoRegimeX: games[0]?.infoRegimeX ?? "-",
    infoRegimeY: games[0]?.infoRegimeY ?? "-",
    games: games.length,
    xWins: games.filter((g) => g.winner === "X").length,
    yWins: games.filter((g) => g.winner === "Y").length,
    draws: games.filter((g) => g.winner === "Draw").length,
    xWinsAsA: asA.filter((g) => g.winner === "X").length,
    gamesAsA: asA.length,
    xWinsAsB: asB.filter((g) => g.winner === "X").length,
    gamesAsB: asB.length,
    reasons,
    avgVpDiffX: per((g) => g.vpX - g.vpY),
    avgTurns: per((g) => g.turns),
    xMetrics: seatMetrics(games, 0),
    yMetrics: seatMetrics(games, 1),
    x_avgTerrainRetries: per((g) => g.stats.terrainRetries[0]),
    x_avgUnexpectedRejections: per((g) => g.stats.unexpectedRejections[0]),
    avgForcedClosing: per((g) => g.forcedClosingSteps),
    wallSecondsSum: games.reduce((s, g) => s + g.wallMs, 0) / 1000,
  }
}

interface Timing {
  /** 非時間カード（反復数揃え）の wall-clock と並列数。 */
  readonly parallelWallSeconds: number
  readonly parallelJobs: number
  /** 時間予算カード（逐次が主基準）の wall-clock と並列数。 */
  readonly timeWallSeconds: number
  readonly timeJobs: number
  /** --measure-speedup 時のみ: 非時間カードを逐次で回し直した wall-clock（同条件・同定義）。 */
  readonly sequentialReferenceSeconds: number | null
}

/** 時間予算を使う席は、ゲーム内の ms/手 を実時間で比べるので「逐次の値」が主基準。並列で回した行にだけ注記する。 */
function toMarkdown(rows: readonly Row[], args: Args, timing: Timing): string {
  const m1 = (v: number): string => v.toFixed(1)
  const cell = (side: SeatMetrics, label: string): string => (label === "heuristic" ? "-" : `${side.msPerDecision.toFixed(2)} / ${m1(side.nodesPerDecision)} / ${m1(side.simsPerDecision)} / ${m1(side.virtualAppliesPerDecision)} / ${m1(side.realAppliesPerDecision)}`)
  const speedup =
    timing.sequentialReferenceSeconds !== null && timing.parallelWallSeconds > 0
      ? `${(timing.sequentialReferenceSeconds / timing.parallelWallSeconds).toFixed(2)} 倍（逐次 wall-clock ${timing.sequentialReferenceSeconds.toFixed(1)} 秒 ÷ 並列 wall-clock ${timing.parallelWallSeconds.toFixed(1)} 秒、同一条件・同一定義）`
      : "未測定（--measure-speedup で同条件の逐次 wall-clock を測る）"
  const lines = [
    "# AI 手法比較（compare-ai-methods）",
    "",
    `- 盤面 ${args.board} / fogEnabled=${args.fog} / シード ${args.seed} から ${args.n} 個 × x が A 席・B 席の 2 通り（同一シード対）。探索乱数は独立の searchSeed（元 ${args.searchSeed}、局の番号から導出）で、対局 seed とは切り離す`,
    `- 軸: ${args.axes.join(",")} / iter=${args.iter} / time=${args.time}ms`,
    `- 実行: 反復数揃えのカードは ${timing.parallelJobs} 並列（wall-clock ${timing.parallelWallSeconds.toFixed(1)} 秒）、時間予算カード（軸 B・軸 C の時間行）は ${timing.timeJobs} 並列（wall-clock ${timing.timeWallSeconds.toFixed(1)} 秒）。時間予算カードは負荷干渉を避けるため既定で逐次（--time-jobs 1）を主基準にする`,
    `- 並列スピードアップ（反復数揃えのカード）: ${speedup}。局の実行時間の合計 ${rows.reduce((s, r) => s + r.wallSecondsSum, 0).toFixed(1)} 秒は並行度の目安であり、逐次 wall-clock ではない`,
    "- 探索指標（ms / ノード / シム / 仮想適用 / 実適用）は、その探索席が打った全手数での加重平均（合計 ÷ 合計意思決定数）。heuristic 席は 0 を混ぜず「-」とする。",
    "  - ms/手: 1 意思決定の開始〜実局への適用・記録まで（再試行を含む。mcts-fullinfo と ismcts で同じ範囲）。",
    "  - ノード: mcts-fullinfo は探索木の状態ノード数、ismcts は判断ノード＋枝ノードの合計で定義が異なる（手法間の絶対比較はしない）。シム: 反復数。",
    "  - 仮想適用: 探索内部（木・ロールアウト）のエンジン適用回数。実適用: 実局の applyCommand 回数（再試行を含む）。",
    "",
    "| 軸 | x | y | 情報前提 x / y | 局 | x勝率(合算) | x勝率 A席 | x勝率 B席 | y勝 | 分 | 勝利理由 | VP差(x−y) | 平均T | x: ms/ノード/シム/仮想適用/実適用（1手あたり） | y: 同左 | x 棄却粒子/手 | x 未探索再試行/局 | x 予期せぬ拒否/局 | 強制終了/局 | 並列数 |",
    "| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |",
  ]
  for (const r of rows) {
    const reasons = Object.entries(r.reasons).map(([k, v]) => `${k}:${v}`).join(" / ")
    const jobs = r.timeBased ? timing.timeJobs : timing.parallelJobs
    const jobsCell = r.timeBased && jobs > 1 ? `${jobs}（参考値・逐次が主基準）` : String(jobs)
    lines.push(
      `| ${r.axis} | ${r.x} | ${r.y} | ${r.infoRegimeX} / ${r.infoRegimeY} | ${r.games} | ${pct(r.xWins, r.games)} | ${pct(r.xWinsAsA, r.gamesAsA)} | ${pct(r.xWinsAsB, r.gamesAsB)} | ${r.yWins} | ${r.draws} | ${reasons} | ${r.avgVpDiffX.toFixed(1)} | ${r.avgTurns.toFixed(1)} | ${cell(r.xMetrics, r.x)} | ${cell(r.yMetrics, r.y)} | ${r.xMetrics.inconsistentPerDecision.toFixed(2)} | ${r.x_avgTerrainRetries.toFixed(2)} | ${r.x_avgUnexpectedRejections.toFixed(2)} | ${r.avgForcedClosing.toFixed(2)} | ${jobsCell} |`,
    )
  }
  return `${lines.join("\n")}\n`
}

function buildTasks(matchups: readonly Matchup[], args: Args, predicate: (m: Matchup) => boolean): { tasks: CompareTask[]; owner: number[] } {
  const chunkEnv = Number(process.env.CHUNK)
  const chunk = chunkEnv >= 1 ? Math.floor(chunkEnv) : Math.max(1, Math.min(args.n, 2))
  const tasks: CompareTask[] = []
  const owner: number[] = []
  matchups.forEach((m, idx) => {
    if (!predicate(m)) return
    for (const xSeat of ["A", "B"] as const) {
      for (let off = 0; off < args.n; off += chunk) {
        tasks.push({
          board: args.board,
          overrides: {},
          fogEnabled: args.fog,
          seedBase: args.seed,
          start: off,
          n: Math.min(chunk, args.n - off),
          x: m.x,
          y: m.y,
          xSeat,
          searchSeedBase: args.searchSeed,
        })
        owner.push(idx)
      }
    }
  })
  return { tasks, owner }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  const matchups = buildMatchups(args)
  const byMatchup: CompareGame[][] = matchups.map(() => [])
  const phase = async (predicate: (m: Matchup) => boolean, jobs: number): Promise<number> => {
    const { tasks, owner } = buildTasks(matchups, args, predicate)
    if (tasks.length === 0) return 0
    const started = Date.now()
    const parts = await runTasks(tasks, jobs)
    const wall = (Date.now() - started) / 1000
    parts.forEach((games, i) => byMatchup[owner[i]].push(...games))
    return wall
  }
  // 反復数揃えのカードは --jobs で並列、時間予算を使うカードは --time-jobs（既定 1 = 逐次）で回す。
  const parallelWallSeconds = await phase((m) => !isTimeBased(m), args.jobs)
  const timeWallSeconds = await phase(isTimeBased, args.timeJobs)
  let sequentialReferenceSeconds: number | null = null
  if (args.measureSpeedup && args.jobs > 1) {
    const { tasks } = buildTasks(matchups, args, (m) => !isTimeBased(m))
    if (tasks.length > 0) {
      const started = Date.now()
      await runTasks(tasks, 1)
      sequentialReferenceSeconds = (Date.now() - started) / 1000
    }
  } else if (args.measureSpeedup) {
    sequentialReferenceSeconds = parallelWallSeconds
  }
  const rows = matchups.map((m, i) => summarize(m, byMatchup[i]))
  const cpuSeconds = rows.reduce((s, r) => s + r.wallSecondsSum, 0)
  const timing: Timing = { parallelWallSeconds, parallelJobs: args.jobs, timeWallSeconds, timeJobs: args.timeJobs, sequentialReferenceSeconds }
  const markdown = toMarkdown(rows, args, timing)
  if (args.out === null) process.stdout.write(markdown)
  else {
    mkdirSync(dirname(args.out), { recursive: true })
    writeFileSync(args.out, markdown, "utf8")
    process.stderr.write(`compare-ai-methods: ${args.out} に出力\n`)
  }
  if (args.json !== null) {
    mkdirSync(dirname(args.json), { recursive: true })
    writeFileSync(args.json, `${JSON.stringify({ args, timing, cpuSeconds, rows }, null, 2)}\n`, "utf8")
  }
}

await main()
