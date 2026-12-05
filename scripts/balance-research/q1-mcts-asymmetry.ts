// Q1 仮説切り分け計測: 6×6 候補ルールにおいて MCTS 全情報で A 勝率が 31% へ落ちる原因を、
// 仮説①（同時達成時の VP 非対称）、仮説②（B 手番での妨害・奪還機会の非対称）、仮説③（霧の有無 / 情報前提）に分解して実測する。
// 使い方: CHUNK=5 node scripts/balance-research/q1-mcts-asymmetry.ts [mctsN=100] [noisyN=1000]
import { availableParallelism } from "node:os"
import { Worker } from "node:worker_threads"
import type { Q1GameTrace, Q1TaskSpec, SimultaneousPairKind, TimingModeId } from "./lib/q1-worker.ts"

const MCTS_N = Number(process.argv[2] ?? 100)
const NOISY_N = Number(process.argv[3] ?? 1000)
const SEED_BASE = 20261205
const JOBS = Number.isInteger(Number(process.env.JOBS)) && Number(process.env.JOBS) >= 1
  ? Number(process.env.JOBS)
  : Math.max(1, availableParallelism() - 2)
const CHUNK = Number.isInteger(Number(process.env.CHUNK)) && Number(process.env.CHUNK) >= 1 ? Number(process.env.CHUNK) : 10

const BASE_OVERRIDES = {
  moveLimit: 3,
  attackPower: 3,
  medievalTechCost: 24,
  economicVictoryTreasury: 60,
  resourceFirstArrivalScience: 0,
  resourceScienceConnected: 0,
  resourceScienceEnclave: 0,
} as const

interface TimingDef {
  readonly id: TimingModeId
  readonly label: string
  readonly flags: { readonly roundEndVictory: boolean; readonly roundEndCapitalFall: boolean }
}

const TIMINGS: readonly TimingDef[] = [
  { id: "immediate", label: "即時", flags: { roundEndVictory: false, roundEndCapitalFall: false } },
  { id: "round_end_victory", label: "ラウンド末(科学・経済)", flags: { roundEndVictory: true, roundEndCapitalFall: false } },
  { id: "round_end_both", label: "ラウンド末(首都も)", flags: { roundEndVictory: true, roundEndCapitalFall: true } },
]

interface CellDef {
  readonly experiment: "A" | "B"
  readonly infoRegime: "full_info_ignores_fog" | "observation_only_fog_on" | "observation_only_fog_off"
  readonly policy: "mcts-fullinfo" | "noisy-heuristic"
  readonly fogEnabled: boolean
  readonly timing: TimingDef
  readonly n: number
}

const cells: CellDef[] = [
  ...TIMINGS.map(
    (timing): CellDef => ({
      experiment: "A",
      infoRegime: "full_info_ignores_fog",
      policy: "mcts-fullinfo",
      fogEnabled: true,
      timing,
      n: MCTS_N,
    }),
  ),
  ...([true, false] as const).flatMap((fogEnabled) =>
    TIMINGS.map(
      (timing): CellDef => ({
        experiment: "B",
        infoRegime: fogEnabled ? "observation_only_fog_on" : "observation_only_fog_off",
        policy: "noisy-heuristic",
        fogEnabled,
        timing,
        n: NOISY_N,
      }),
    ),
  ),
]

async function runAllParallel(): Promise<Q1GameTrace[][]> {
  const tasks: { cell: number; spec: Q1TaskSpec }[] = []
  cells.forEach((c, cellIndex) => {
    const step = c.policy === "mcts-fullinfo" ? Math.min(CHUNK, c.n) : Math.max(CHUNK, 50)
    for (let off = 0; off < c.n; off += step) {
      tasks.push({
        cell: cellIndex,
        spec: {
          cellIndex,
          timing: c.timing.id,
          policy: c.policy,
          fogEnabled: c.fogEnabled,
          overrides: { ...BASE_OVERRIDES, ...c.timing.flags },
          start: off,
          n: Math.min(step, c.n - off),
          seedBase: SEED_BASE,
        },
      })
    }
  })

  const parts: Q1GameTrace[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const t0 = Date.now()
  const workerCount = Math.max(1, Math.min(JOBS, tasks.length))
  const workerUrl = new URL("./lib/q1-worker.ts", import.meta.url)

  await Promise.all(
    Array.from(
      { length: workerCount },
      () =>
        new Promise<void>((resolve, reject) => {
          const w = new Worker(workerUrl)
          const feed = () => {
            if (next >= tasks.length) {
              void w.terminate().then(() => resolve())
              return
            }
            const index = next++
            w.postMessage({ index, spec: tasks[index].spec })
          }
          w.on("message", ({ index, games }: { index: number; games: Q1GameTrace[] }) => {
            parts[index] = games
            done++
            process.stderr.write(`\r  ${done}/${tasks.length} チャンク完了（${workerCount} 並列、${((Date.now() - t0) / 1000).toFixed(0)} 秒）`)
            feed()
          })
          w.on("error", reject)
          feed()
        }),
    ),
  )
  process.stderr.write("\n")

  const out: Q1GameTrace[][] = cells.map(() => [])
  tasks.forEach((t, i) => out[t.cell].push(...parts[i]))
  return out
}

const pct = (count: number, total: number): string => `${total === 0 ? 0 : Math.round((100 * count) / total)}%`
const avg = (sum: number, total: number): string => (total === 0 ? "-" : (sum / total).toFixed(1))

function formatBasicTable(rows: { cell: CellDef; games: Q1GameTrace[] }[]): string[] {
  const lines = [
    "| 実験 | 情報前提 (infoRegime) | fogEnabled | 判定タイミング | 局数 | A勝率 | B勝率 | 分 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T |",
    "|---|---|---|---:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]
  for (const { cell, games } of rows) {
    const n = games.length
    const aWin = games.filter((g) => g.winner === "WinnerA").length
    const bWin = games.filter((g) => g.winner === "WinnerB").length
    const draws = games.filter((g) => g.winner === "Draw").length
    const by = (w: string, r: string) => games.filter((g) => g.winner === w && g.reason === r).length
    const turns = games.reduce((s, g) => s + g.turns, 0)
    lines.push(
      `| 実験${cell.experiment} (${cell.policy}) | ${cell.infoRegime} | ${cell.fogEnabled} | ${cell.timing.label} | ${n} | ${pct(aWin, n)} (${aWin}) | ${pct(bWin, n)} (${bWin}) | ${draws} | ${by("WinnerA", "CapitalFall")}/${by("WinnerB", "CapitalFall")} | ${by("WinnerA", "ScienceVictory")}/${by("WinnerB", "ScienceVictory")} | ${by("WinnerA", "EconomicVictory")}/${by("WinnerB", "EconomicVictory")} | ${by("WinnerA", "VpVictory")}/${by("WinnerB", "VpVictory")} | ${avg(turns, n)} |`,
    )
  }
  return lines
}

function formatHypothesis1(rows: { cell: CellDef; games: Q1GameTrace[] }[]): string[] {
  const lines = [
    "### 仮説①: ラウンド末同時達成（ra !== null && rb !== null）時の VP 非対称と科学消費24の寄与",
    "",
    "| 情報前提 (infoRegime) | fogEnabled | 判定タイミング | 同時達成局数 | 現行A勝 | 現行B勝 | 引分 | 平均VP差(A−B) | VP非消費化後のA勝 | 反転(B→A / A→B) |",
    "|---|---|---|--:|--:|--:|--:|--:|--:|--:|",
  ]
  for (const { cell, games } of rows) {
    if (!cell.timing.flags.roundEndVictory) continue
    const sim = games.filter((g) => g.bothAchieved)
    const n = sim.length
    const aWin = sim.filter((g) => g.simWinner === "WinnerA").length
    const bWin = sim.filter((g) => g.simWinner === "WinnerB").length
    const draws = sim.filter((g) => g.simWinner === "Draw").length
    const diff = sim.reduce((s, g) => s + (g.simVpA - g.simVpB), 0)
    const refA = sim.filter((g) => g.simRefundWinner === "WinnerA").length
    const bToA = sim.filter((g) => g.simWinner === "WinnerB" && g.simRefundWinner === "WinnerA").length
    const aToB = sim.filter((g) => g.simWinner === "WinnerA" && g.simRefundWinner === "WinnerB").length
    lines.push(
      `| ${cell.infoRegime} | ${cell.fogEnabled} | ${cell.timing.label} | ${n} (${pct(n, games.length)}) | ${aWin} | ${bWin} | ${draws} | ${n === 0 ? "-" : (diff / n >= 0 ? "+" : "") + (diff / n).toFixed(1)} | ${refA} | ${bToA} / ${aToB} |`,
    )
  }

  lines.push(
    "",
    "#### 同時達成ペア別内訳（MCTS + noisy 全ラウンド末セル）",
    "",
    "| 情報前提 (infoRegime) | 判定タイミング | ペア | 件数 | 現行A勝 | 現行B勝 | 平均VP差(A−B) | 非消費後A勝 | 非消費後B勝 |",
    "|---|---|---|--:|--:|--:|--:|--:|--:|",
  )
  const pairLabels: readonly [SimultaneousPairKind, string][] = [
    ["sci_x_sci", "A科学 × B科学"],
    ["econ_x_econ", "A経済 × B経済"],
    ["sci_x_econ", "A科学 × B経済"],
    ["econ_x_sci", "A経済 × B科学"],
  ]
  for (const { cell, games } of rows) {
    if (!cell.timing.flags.roundEndVictory) continue
    for (const [kind, name] of pairLabels) {
      const sub = games.filter((g) => g.bothAchieved && g.simPair === kind)
      if (sub.length === 0) continue
      const diff = sub.reduce((s, g) => s + (g.simVpA - g.simVpB), 0)
      lines.push(
        `| ${cell.infoRegime} | ${cell.timing.label} | ${name} | ${sub.length} | ${sub.filter((g) => g.simWinner === "WinnerA").length} | ${sub.filter((g) => g.simWinner === "WinnerB").length} | ${(diff / sub.length >= 0 ? "+" : "") + (diff / sub.length).toFixed(1)} | ${sub.filter((g) => g.simRefundWinner === "WinnerA").length} | ${sub.filter((g) => g.simRefundWinner === "WinnerB").length} |`,
      )
    }
  }
  return lines
}

function formatHypothesis2(rows: { cell: CellDef; games: Q1GameTrace[] }[]): string[] {
  const lines = [
    "### 仮説②: A 手番末達成に対する直後 B 手番の妨害・首都奪還・同ラウンド追いつき",
    "",
    "| 情報前提 (infoRegime) | fogEnabled | 判定タイミング | A経済達成@A末 (妨害B発 / 最終B勝) | A首都占領@A末 (奪還B発 / 最終B勝) | A達成あり局 | B同ラウンド追いつき (最終B勝) |",
    "|---|---|---|--:|--:|--:|--:|",
  ]
  for (const { cell, games } of rows) {
    const aEcon = games.filter((g) => g.aMetEconBeforeB)
    const aEconDis = aEcon.filter((g) => g.bDisruptedAEcon)
    const aCap = games.filter((g) => g.aMetCapBeforeB)
    const aCapRec = aCap.filter((g) => g.bRecapturedACap)
    const aAny = games.filter((g) => g.aEverAchievedAtAEnd)
    const bCatch = aAny.filter((g) => g.bCaughtUpSameRound)
    lines.push(
      `| ${cell.infoRegime} | ${cell.fogEnabled} | ${cell.timing.label} | ${aEcon.length} (${aEconDis.length} / ${aEconDis.filter((g) => g.winner === "WinnerB").length}) | ${aCap.length} (${aCapRec.length} / ${aCapRec.filter((g) => g.winner === "WinnerB").length}) | ${aAny.length} | ${bCatch.length} (${bCatch.filter((g) => g.winner === "WinnerB").length}) |`,
    )
  }
  return lines
}

const tStart = Date.now()
const allTraces = await runAllParallel()
const paired = cells.map((cell, i) => ({ cell, games: allTraces[i] }))

const report = [
  "# Q1 計測結果: 6×6 候補ルールにおける先手有利・MCTS 31% 後手逆転の 3 仮説切り分け",
  "",
  `- 実行日時: ${new Date().toISOString()}`,
  `- 盤面・ルール基準: grid6x6_hex / moveLimit=3, attackPower=3, medievalTechCost=24, economicVictoryTreasury=60, resourceScience=0`,
  `- シード群: ${SEED_BASE} 連番（実験A MCTS N=${MCTS_N}、実験B noisy N=${NOISY_N}、両者とも profile=balanced ミラー）`,
  `- 所要時間: ${((Date.now() - tStart) / 1000).toFixed(1)} 秒`,
  "",
  "## 情報前提の明記（実験別）",
  "- 実験 A (`mcts-fullinfo`): **全情報 MCTS（霧無視・EngineState 直接探索）** / `infoRegime=full_info_ignores_fog` / `fogEnabled=true`（ルール設定は霧ありだが MCTS は相手経済・位置を直接読む）。",
  "- 実験 B (`noisy-heuristic`): **観測のみ（霧あり遵守 `observation_only_fog_on` / `fogEnabled=true`）** と **観測のみ（霧なし公開盤面 `observation_only_fog_off` / `fogEnabled=false`）** の 2 条件を分離測定。",
  "",
  "## 全体結果（実験 A + 実験 B）",
  "",
  ...formatBasicTable(paired),
  "",
  ...formatHypothesis1(paired),
  "",
  ...formatHypothesis2(paired),
]

console.log(report.join("\n"))
