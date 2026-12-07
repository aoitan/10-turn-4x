// M9 経済勝利締め付け（接続数 × 必要資金 × 経済文明割引幅）の 2 段階検証スクリプト。
// 使い方:
//   Stage 1 (noisy 霧あり):      node scripts/balance-research/m9-econ-tighten.ts [N=1000]
//   Stage 2 (全情報 MCTS):       CHUNK=5 node scripts/balance-research/m9-econ-tighten.ts --mcts [id1,id2,...] [mirrorN=100]
//   Stage 2b (文明・割引幅):     node scripts/balance-research/m9-econ-tighten.ts --civs [id1,id2] [N=1000]
import { mkdirSync, writeFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { dirname, resolve } from "node:path"
import { Worker } from "node:worker_threads"
import type { EconStudyCiv, M9EconGameRecord, M9EconTaskSpec } from "./lib/m9-econ-worker.ts"

const SEED_BASE = 20261208
const JOBS =
  Number.isInteger(Number(process.env.JOBS)) && Number(process.env.JOBS) >= 1
    ? Number(process.env.JOBS)
    : Math.max(1, availableParallelism() - 2)
const CHUNK = Number.isInteger(Number(process.env.CHUNK)) && Number(process.env.CHUNK) >= 1 ? Number(process.env.CHUNK) : 50

interface EconCondSpec {
  readonly id: string
  readonly tiles: number
  readonly treasury: number
  readonly description: string
}

const CONDITIONS: readonly EconCondSpec[] = [
  { id: "m9-base", tiles: 8, treasury: 80, description: "現行 M9 本番基準（自力接続 8・資金 80）" },
  { id: "t8-tr90", tiles: 8, treasury: 90, description: "自力接続 8・資金 90" },
  { id: "t8-tr100", tiles: 8, treasury: 100, description: "自力接続 8・資金 100" },
  { id: "t8-tr110", tiles: 8, treasury: 110, description: "自力接続 8・資金 110" },
  { id: "t9-tr80", tiles: 9, treasury: 80, description: "自力接続 9・資金 80" },
  { id: "t9-tr90", tiles: 9, treasury: 90, description: "自力接続 9・資金 90" },
  { id: "t9-tr100", tiles: 9, treasury: 100, description: "自力接続 9・資金 100" },
  { id: "t10-tr80", tiles: 10, treasury: 80, description: "自力接続 10・資金 80" },
  { id: "t10-tr90", tiles: 10, treasury: 90, description: "自力接続 10・資金 90" },
]

interface CellItem {
  readonly cond: EconCondSpec
  readonly civA: EconStudyCiv
  readonly civB: EconStudyCiv
  readonly policy: "noisy-heuristic" | "mcts-fullinfo"
  readonly profile: "balanced" | "mix"
  readonly n: number
}

async function runParallel(items: readonly CellItem[]): Promise<M9EconGameRecord[][]> {
  const tasks: { cell: number; spec: M9EconTaskSpec }[] = []
  items.forEach((item, cellIndex) => {
    const step = item.policy === "mcts-fullinfo" ? Math.min(CHUNK, item.n) : Math.max(CHUNK, 50)
    for (let off = 0; off < item.n; off += step) {
      tasks.push({
        cell: cellIndex,
        spec: {
          cellIndex,
          condId: item.cond.id,
          economicVictoryTiles: item.cond.tiles,
          economicVictoryTreasury: item.cond.treasury,
          civA: item.civA,
          civB: item.civB,
          policy: item.policy,
          profile: item.profile,
          start: off,
          n: Math.min(step, item.n - off),
          seedBase: SEED_BASE,
        },
      })
    }
  })

  const parts: M9EconGameRecord[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const t0 = Date.now()
  const workerCount = Math.max(1, Math.min(JOBS, tasks.length))
  const workerUrl = new URL("./lib/m9-econ-worker.ts", import.meta.url)

  await Promise.all(
    Array.from(
      { length: workerCount },
      () =>
        new Promise<void>((resolvePromise, reject) => {
          const w = new Worker(workerUrl)
          const feed = () => {
            if (next >= tasks.length) {
              void w.terminate().then(() => resolvePromise())
              return
            }
            const index = next++
            w.postMessage({ index, spec: tasks[index].spec })
          }
          w.on("message", ({ index, games }: { index: number; games: M9EconGameRecord[] }) => {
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

  const results: M9EconGameRecord[][] = items.map(() => [])
  tasks.forEach((t, i) => results[t.cell].push(...parts[i]))
  return results
}

const pct = (count: number, total: number): string => `${total === 0 ? 0 : Math.round((100 * count) / total)}%`
const pct1 = (count: number, total: number): string => (total === 0 ? "0.0%" : `${((100 * count) / total).toFixed(1)}%`)
const avg = (sum: number, total: number): string => (total === 0 ? "-" : (sum / total).toFixed(1))

function formatOutcomeRow(item: CellItem, games: readonly M9EconGameRecord[], showSeatSplit: boolean): string {
  const n = games.length
  const aWin = games.filter((g) => g.winner === "WinnerA").length
  const bWin = games.filter((g) => g.winner === "WinnerB").length
  const aggWin = games.filter((g) => g.aggSide !== null && g.winner === `Winner${g.aggSide}`).length
  const by = (w: string, r: string) => games.filter((g) => g.winner === w && g.reason === r).length
  const cap = by("WinnerA", "CapitalFall") + by("WinnerB", "CapitalFall")
  const sci = by("WinnerA", "ScienceVictory") + by("WinnerB", "ScienceVictory")
  const econ = by("WinnerA", "EconomicVictory") + by("WinnerB", "EconomicVictory")
  const vp = by("WinnerA", "VpVictory") + by("WinnerB", "VpVictory")
  const draw = games.filter((g) => g.reason === "Draw").length
  const turns = games.reduce((s, g) => s + g.turns, 0)
  const recruits = games.reduce((s, g) => s + g.recruitCount, 0)
  const facilities = games.reduce((s, g) => s + g.facilitiesBuilt, 0)
  const res = games.reduce((s, g) => s + g.researchCount, 0)
  const settled = pct(cap + sci + econ, n)
  if (showSeatSplit) {
    return `| ${item.cond.id} | ${item.cond.tiles} | ${item.cond.treasury} | ${n} | ${pct(aWin, n)} (${aWin}) | ${pct(bWin, n)} (${bWin}) | ${draw} | ${settled} | ${pct(cap, n)} (${by("WinnerA", "CapitalFall")}/${by("WinnerB", "CapitalFall")}) | ${pct(sci, n)} (${by("WinnerA", "ScienceVictory")}/${by("WinnerB", "ScienceVictory")}) | ${pct(econ, n)} (${by("WinnerA", "EconomicVictory")}/${by("WinnerB", "EconomicVictory")}) | ${pct(vp, n)} (${by("WinnerA", "VpVictory")}/${by("WinnerB", "VpVictory")}) | ${avg(turns, n)} | ${avg(recruits, n)} | ${avg(facilities, n)} | ${avg(res, n)} |`
  }
  return `| ${item.cond.id} | ${item.cond.tiles} | ${item.cond.treasury} | ${item.profile} | ${pct(aWin, n)} | ${item.profile === "mix" ? pct(aggWin, n) : "–"} | ${settled} | ${pct(cap, n)} | ${pct(sci, n)} | ${pct(econ, n)} | ${pct(vp, n)} | ${pct(draw, n)} | ${avg(turns, n)} | ${avg(recruits, n)} | ${avg(facilities, n)} | ${avg(res, n)} |`
}

function findCondOrExit(id: string): EconCondSpec {
  const found = CONDITIONS.find((c) => c.id === id)
  if (!found) {
    console.error(`未知の条件 ID: ${id}（有効: ${CONDITIONS.map((c) => c.id).join(", ")}）`)
    process.exit(2)
  }
  return found
}

function writeReport(relPath: string, lines: readonly string[]): void {
  const outPath = resolve(process.cwd(), relPath)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, lines.join("\n") + "\n", "utf8")
}

const mode = process.argv[2]

if (mode === "--mcts") {
  const rawIds = process.argv[3]
  const defaultIds = ["m9-base", "t8-tr90", "t8-tr100", "t9-tr80", "t9-tr90"]
  const selectedIds = rawIds ? rawIds.split(",").map((s) => s.trim()).filter(Boolean) : defaultIds
  const conds = selectedIds.map(findCondOrExit)
  const mirrorN = Number(process.argv[4] ?? 100)
  const items: CellItem[] = conds.map((cond) => ({
    cond,
    civA: "none",
    civB: "none",
    policy: "mcts-fullinfo",
    profile: "balanced",
    n: mirrorN,
  }))
  const t0 = Date.now()
  const results = await runParallel(items)

  const lines: string[] = [
    `# Stage 2 M9 経済勝利締め付け MCTS 検証（N=${mirrorN} ミラー）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **全情報 MCTS（霧無視・EngineState 直接探索 / infoRegime=full_info_ignores_fog）** / fogEnabled=true",
    `- ベース: M9 本番規則（grid6x6_hex・初期⚒鉄/外周◈鉱石・無印同士） / 40 iter / rollout 48 / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
    "| 条件 ID | 接続 | 資金 | 局数 | A勝率 | B勝率 | 分 | 完全決着 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T | 徴兵/局 | 建設/局 | 追加研究/局 |",
    "|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]
  items.forEach((item, k) => lines.push(formatOutcomeRow(item, results[k], true)))

  writeReport("scripts/balance-research/results/m9-econ-tighten-mcts.md", lines)
  for (const line of lines) console.log(line)
} else if (mode === "--civs") {
  const rawIds = process.argv[3] ?? "t9-tr90"
  const conds = rawIds.split(",").map((s) => s.trim()).filter(Boolean).map(findCondOrExit)
  const nTotal = Number(process.argv[4] ?? 1000)
  const halfN = Math.floor(nTotal / 2)
  const civs: readonly EconStudyCiv[] = ["mil_combat", "econ_d4", "econ_d6", "econ_d8", "econ_d10", "sci_d4", "scout_step1"]
  const profiles: readonly ("balanced" | "mix")[] = ["balanced", "mix"]

  const items: CellItem[] = []
  for (const cond of conds) {
    for (const profile of profiles) {
      for (const civ of civs) {
        items.push({ cond, civA: civ, civB: "none", policy: "noisy-heuristic", profile, n: halfN })
        items.push({ cond, civA: "none", civB: civ, policy: "noisy-heuristic", profile, n: halfN })
      }
    }
  }

  const t0 = Date.now()
  const results = await runParallel(items)

  const lines: string[] = [
    `# Stage 2b M9 経済締め付け下での 4 文明＆経済割引幅検証（各 N=${halfN * 2} = A席${halfN}+B席${halfN}）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **観測のみ（霧あり遵守・非チート / infoRegime=observation_only_fog_on）** / fogEnabled=true",
    `- ベース: M9 本番規則（grid6x6_hex・初期⚒鉄/外周◈鉱石） / policy=noisy-heuristic / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
    "| 経済条件 | プロファイル | 文明 vs 無印 | 総局数 | 文明勝率(先後平均) | A席勝率 | B席勝率 | 分 | 制覇 | 科学 | 経済 | VP | 平均T |",
    "|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]

  let cursor = 0
  for (const cond of conds) {
    for (const profile of profiles) {
      for (const civ of civs) {
        const gAsA = results[cursor++]!
        const gAsB = results[cursor++]!
        const all = [...gAsA, ...gAsB]
        const winA = gAsA.filter((g) => g.winner === "WinnerA").length
        const winB = gAsB.filter((g) => g.winner === "WinnerB").length
        const civWins = winA + winB
        const total = all.length
        const draw = all.filter((g) => g.reason === "Draw").length
        const byR = (r: string) => all.filter((g) => g.reason === r && g.winner !== "Draw").length
        const turns = all.reduce((s, g) => s + g.turns, 0)
        lines.push(
          `| ${cond.id} | ${profile} | ${civ} | ${total} | **${pct1(civWins, total)}** | ${pct1(winA, gAsA.length)} | ${pct1(winB, gAsB.length)} | ${pct1(draw, total)} | ${pct(byR("CapitalFall"), total)} | ${pct(byR("ScienceVictory"), total)} | ${pct(byR("EconomicVictory"), total)} | ${pct(byR("VpVictory"), total)} | ${avg(turns, total)} |`,
        )
      }
    }
  }

  writeReport("scripts/balance-research/results/m9-econ-tighten-civs.md", lines)
  for (const line of lines) console.log(line)
} else {
  const n = Number(mode ?? 1000)
  const items: CellItem[] = []
  for (const cond of CONDITIONS) {
    items.push({ cond, civA: "none", civB: "none", policy: "noisy-heuristic", profile: "balanced", n })
    items.push({ cond, civA: "none", civB: "none", policy: "noisy-heuristic", profile: "mix", n })
  }
  const t0 = Date.now()
  const results = await runParallel(items)

  const lines: string[] = [
    `# Stage 1 M9 経済勝利締め付け検証（N=${n} / 条件・プロファイル）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **観測のみ（霧あり遵守・非チート / infoRegime=observation_only_fog_on）** / fogEnabled=true",
    `- ベース: M9 本番規則（grid6x6_hex・初期⚒鉄/外周◈鉱石・無印同士） / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
    "## 条件一覧",
    ...CONDITIONS.map((c) => `- **${c.id}**: ${c.description}`),
    "",
    "## 勝率・決着内訳（noisy-heuristic）",
    "",
    "| 条件 ID | 接続 | 資金 | 戦略 | A勝率 | 攻勝率(mix) | 完全決着 | 制覇 | 科学 | 経済 | VP | 分 | 平均T | 徴兵/局 | 建設/局 | 追加研究/局 |",
    "|---|--:|--:|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]
  items.forEach((item, k) => lines.push(formatOutcomeRow(item, results[k], false)))

  writeReport("scripts/balance-research/results/m9-econ-tighten-stage1.md", lines)
  for (const line of lines) console.log(line)
}
