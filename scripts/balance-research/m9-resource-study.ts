// M9 フェーズ2（4 資源マス固定での資源バリエーション再設計＆2段階検証）スクリプト。
// 使い方:
//   Stage 1 (noisy 霧あり):      node scripts/balance-research/m9-resource-study.ts [N=1000]
//   Stage 2 (全情報 MCTS):       CHUNK=5 node scripts/balance-research/m9-resource-study.ts --mcts [id1,id2,...] [mirrorN=100]
//   Stage 2b (文明との相互作用): node scripts/balance-research/m9-resource-study.ts --civ-synergy <variantId> [N=1000]
import { mkdirSync, writeFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { dirname, resolve } from "node:path"
import { Worker } from "node:worker_threads"
import type { ResourceVariant } from "../../src/core/ruleset.ts"
import type { TileId } from "../../src/core/types.ts"
import type { M9CivName, M9ResGameRecord, M9ResTaskSpec } from "./lib/m9-resource-worker.ts"

const SEED_BASE = 20261207
const JOBS =
  Number.isInteger(Number(process.env.JOBS)) && Number(process.env.JOBS) >= 1
    ? Number(process.env.JOBS)
    : Math.max(1, availableParallelism() - 2)
const CHUNK = Number.isInteger(Number(process.env.CHUNK)) && Number(process.env.CHUNK) >= 1 ? Number(process.env.CHUNK) : 50

interface VariantSpec {
  readonly id: string
  readonly description: string
  readonly resourceVariants: Readonly<Record<TileId, ResourceVariant>>
}

const VARIANTS: readonly VariantSpec[] = [
  {
    id: "baseline",
    description: "現行 M8 均一資源（1/34・11/24 すべて標準の資金資源）",
    resourceVariants: {},
  },
  {
    id: "grain-iron-rec0t",
    description: "初期1/34=麦・外周11/24=鉄(徴兵費-2・資上乗せ0)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "iron_recruit_0t", 24: "iron_recruit_0t" },
  },
  {
    id: "grain-iron-heal0t",
    description: "初期1/34=麦・外周11/24=鉄(自動回復+1・資上乗せ0)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "iron_heal_0t", 24: "iron_heal_0t" },
  },
  {
    id: "grain-iron-fac0t",
    description: "初期1/34=麦・外周11/24=鉄(施設建設費-2・資上乗せ0)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "iron_fac_0t", 24: "iron_fac_0t" },
  },
  {
    id: "grain-ore-front",
    description: "初期1/34=麦・外周11/24=前倒し鉱石(先着科+2・接続科+1・飛地科+1・資上乗せ0)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "ore_front", 24: "ore_front" },
  },
  {
    id: "grain-iron-rec-sci",
    description: "初期1/34=麦・外周11/24=複合鉄(徴兵費-2・接続科+1・資上乗せ0)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "iron_rec_sci", 24: "iron_rec_sci" },
  },
  {
    id: "ore1-iron-rec0t",
    description: "初期1/34=鉱石1(科+1/+1/+1)・外周11/24=鉄(徴兵費-2・資上乗せ0)",
    resourceVariants: { 1: "ore1", 34: "ore1", 11: "iron_recruit_0t", 24: "iron_recruit_0t" },
  },
  {
    id: "iron-rec0t-ore-front",
    description: "初期1/34=鉄(徴兵費-2・資上乗せ0)・外周11/24=前倒し鉱石(先着科+2・科+1)",
    resourceVariants: { 1: "iron_recruit_0t", 34: "iron_recruit_0t", 11: "ore_front", 24: "ore_front" },
  },
]

interface CellItem {
  readonly spec: VariantSpec
  readonly civA: M9CivName
  readonly civB: M9CivName
  readonly policy: "noisy-heuristic" | "mcts-fullinfo"
  readonly profile: "balanced" | "mix"
  readonly trackResources: boolean
  readonly n: number
}

async function runParallel(items: readonly CellItem[]): Promise<M9ResGameRecord[][]> {
  const tasks: { cell: number; spec: M9ResTaskSpec }[] = []
  items.forEach((item, cellIndex) => {
    const step = item.policy === "mcts-fullinfo" ? Math.min(CHUNK, item.n) : Math.max(CHUNK, 50)
    for (let off = 0; off < item.n; off += step) {
      tasks.push({
        cell: cellIndex,
        spec: {
          cellIndex,
          variantId: item.spec.id,
          resourceVariants: item.spec.resourceVariants,
          civA: item.civA,
          civB: item.civB,
          policy: item.policy,
          profile: item.profile,
          trackResources: item.trackResources,
          start: off,
          n: Math.min(step, item.n - off),
          seedBase: SEED_BASE,
        },
      })
    }
  })

  const parts: M9ResGameRecord[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const t0 = Date.now()
  const workerCount = Math.max(1, Math.min(JOBS, tasks.length))
  const workerUrl = new URL("./lib/m9-resource-worker.ts", import.meta.url)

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
          w.on("message", ({ index, games }: { index: number; games: M9ResGameRecord[] }) => {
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

  const results: M9ResGameRecord[][] = items.map(() => [])
  tasks.forEach((t, i) => results[t.cell].push(...parts[i]))
  return results
}

const pct = (count: number, total: number): string => `${total === 0 ? 0 : Math.round((100 * count) / total)}%`
const pct1 = (count: number, total: number): string => (total === 0 ? "0.0%" : `${((100 * count) / total).toFixed(1)}%`)
const avg = (sum: number, total: number): string => (total === 0 ? "-" : (sum / total).toFixed(1))

function formatOutcomeRow(item: CellItem, games: readonly M9ResGameRecord[], showSeatSplit: boolean): string {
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
    return `| ${item.spec.id} | ${n} | ${pct(aWin, n)} (${aWin}) | ${pct(bWin, n)} (${bWin}) | ${draw} | ${settled} | ${pct(cap, n)} (${by("WinnerA", "CapitalFall")}/${by("WinnerB", "CapitalFall")}) | ${pct(sci, n)} (${by("WinnerA", "ScienceVictory")}/${by("WinnerB", "ScienceVictory")}) | ${pct(econ, n)} (${by("WinnerA", "EconomicVictory")}/${by("WinnerB", "EconomicVictory")}) | ${pct(vp, n)} (${by("WinnerA", "VpVictory")}/${by("WinnerB", "VpVictory")}) | ${avg(turns, n)} | ${avg(recruits, n)} | ${avg(facilities, n)} | ${avg(res, n)} |`
  }
  return `| ${item.spec.id} | ${item.profile} | ${pct(aWin, n)} | ${item.profile === "mix" ? pct(aggWin, n) : "–"} | ${settled} | ${pct(cap, n)} | ${pct(sci, n)} | ${pct(econ, n)} | ${pct(vp, n)} | ${pct(draw, n)} | ${avg(turns, n)} | ${avg(recruits, n)} | ${avg(facilities, n)} | ${avg(res, n)} |`
}

function summarizeCapture(games: readonly M9ResGameRecord[]): {
  readonly everRate: string
  readonly capWinRate: string
  readonly missWinRate: string
  readonly crossRate: string
} {
  let everHit = 0
  let capTotal = 0
  let capWin = 0
  let missTotal = 0
  let missWin = 0
  let crossHit = 0
  for (const g of games) {
    const cA = g.tileCaptures[11]
    const cB = g.tileCaptures[24]
    if (!cA || !cB) continue
    if (cA.everA) {
      everHit++
      capTotal++
      if (g.winner === "WinnerA") capWin++
    } else {
      missTotal++
      if (g.winner === "WinnerA") missWin++
    }
    if (cB.everB) {
      everHit++
      capTotal++
      if (g.winner === "WinnerB") capWin++
    } else {
      missTotal++
      if (g.winner === "WinnerB") missWin++
    }
    if (cB.everA) crossHit++
    if (cA.everB) crossHit++
  }
  const denom = games.length * 2
  return {
    everRate: `${pct(everHit, denom)} (${everHit}/${denom})`,
    capWinRate: capTotal === 0 ? "-" : `${pct(capWin, capTotal)} (${capWin}/${capTotal})`,
    missWinRate: missTotal === 0 ? "-" : `${pct(missWin, missTotal)} (${missWin}/${missTotal})`,
    crossRate: `${pct(crossHit, denom)} (${crossHit}/${denom})`,
  }
}

function findVariantOrExit(id: string): VariantSpec {
  const found = VARIANTS.find((v) => v.id === id)
  if (!found) {
    console.error(`未知の条件 ID: ${id}（有効: ${VARIANTS.map((v) => v.id).join(", ")}）`)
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
  const defaultMctsIds = ["baseline", "grain-iron-rec0t", "grain-iron-fac0t", "grain-ore-front", "grain-iron-rec-sci"]
  const selectedIds = rawIds ? rawIds.split(",").map((s) => s.trim()).filter(Boolean) : defaultMctsIds
  const selectedSpecs = selectedIds.map(findVariantOrExit)
  const mirrorN = Number(process.argv[4] ?? 100)
  const items: CellItem[] = selectedSpecs.map((spec) => ({
    spec,
    civA: "none",
    civB: "none",
    policy: "mcts-fullinfo",
    profile: "balanced",
    trackResources: true,
    n: mirrorN,
  }))
  const t0 = Date.now()
  const results = await runParallel(items)

  const lines: string[] = [
    `# Stage 2 M9 フェーズ2 資源バリエーション MCTS 検証（N=${mirrorN} ミラー）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **全情報 MCTS（霧無視・EngineState 直接探索 / infoRegime=full_info_ignores_fog）** / fogEnabled=true",
    `- ベース: M8 現行規定 (grid6x6_hex 4資源固定) / 40 iter / rollout 48 / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
    "| 条件 ID | 局数 | A勝率 | B勝率 | 分 | 完全決着 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T | 徴兵/局 | 建設/局 | 追加研究/局 |",
    "|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]
  items.forEach((item, k) => lines.push(formatOutcomeRow(item, results[k], true)))
  lines.push("")
  lines.push("## 外周資源（11/24）の確保状況と勝率（MCTS・自側確保=Aが11/Bが24）")
  lines.push("")
  lines.push("| 条件 ID | 確保率 | 確保側勝率 | 未確保側勝率 | 敵側資源奪取率 |")
  lines.push("|---|--:|--:|--:|--:|")
  items.forEach((item, k) => {
    const outer = summarizeCapture(results[k])
    lines.push(`| ${item.spec.id} | ${outer.everRate} | ${outer.capWinRate} | ${outer.missWinRate} | ${outer.crossRate} |`)
  })

  writeReport("scripts/balance-research/results/m9-resource-mcts.md", lines)
  for (const line of lines) console.log(line)
} else if (mode === "--civ-synergy") {
  const rawVariantIds = process.argv[3] ?? "baseline"
  const variantIds = rawVariantIds.split(",").map((s) => s.trim()).filter(Boolean)
  const specs = variantIds.map(findVariantOrExit)
  const nTotal = Number(process.argv[4] ?? 1000)
  const halfN = Math.floor(nTotal / 2)
  const civs: readonly M9CivName[] = ["mil_combat", "econ_d8", "sci_d4", "scout_step1"]
  const profiles: readonly ("balanced" | "mix")[] = ["balanced", "mix"]

  const items: CellItem[] = []
  for (const spec of specs) {
    for (const profile of profiles) {
      for (const civ of civs) {
        items.push({ spec, civA: civ, civB: "none", policy: "noisy-heuristic", profile, trackResources: false, n: halfN })
        items.push({ spec, civA: "none", civB: civ, policy: "noisy-heuristic", profile, trackResources: false, n: halfN })
      }
    }
  }

  const t0 = Date.now()
  const results = await runParallel(items)

  const lines: string[] = [
    `# M9 フェーズ2 資源バリエーション × フェーズ1 4文明 相互作用チェック（各 N=${halfN * 2} = A席${halfN}+B席${halfN}）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **観測のみ（霧あり遵守・非チート / infoRegime=observation_only_fog_on）** / fogEnabled=true",
    `- ベース: M8 現行規定 (grid6x6_hex 4資源固定) / policy=noisy-heuristic / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
    "| 資源条件 | プロファイル | 文明 vs 無印 | 総局数 | 文明勝率(先後平均) | A席勝率 | B席勝率 | 分 | 制覇 | 科学 | 経済 | VP | 平均T |",
    "|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]

  let cursor = 0
  for (const spec of specs) {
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
          `| ${spec.id} | ${profile} | ${civ} | ${total} | **${pct1(civWins, total)}** | ${pct1(winA, gAsA.length)} | ${pct1(winB, gAsB.length)} | ${pct1(draw, total)} | ${pct(byR("CapitalFall"), total)} | ${pct(byR("ScienceVictory"), total)} | ${pct(byR("EconomicVictory"), total)} | ${pct(byR("VpVictory"), total)} | ${avg(turns, total)} |`,
        )
      }
    }
  }

  writeReport("scripts/balance-research/results/m9-resource-civ-synergy.md", lines)
  for (const line of lines) console.log(line)
} else {
  const n = Number(mode ?? 1000)
  const items: CellItem[] = []
  for (const spec of VARIANTS) {
    items.push({ spec, civA: "none", civB: "none", policy: "noisy-heuristic", profile: "balanced", trackResources: true, n })
    items.push({ spec, civA: "none", civB: "none", policy: "noisy-heuristic", profile: "mix", trackResources: true, n })
  }
  const t0 = Date.now()
  const results = await runParallel(items)

  const lines: string[] = [
    `# Stage 1 M9 フェーズ2 資源バリエーション検証（N=${n} / 条件・プロファイル）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **観測のみ（霧あり遵守・非チート / infoRegime=observation_only_fog_on）** / fogEnabled=true",
    `- ベース: M8 現行規定 (grid6x6_hex 4資源固定) / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
    "## 条件一覧",
    ...VARIANTS.map((v) => `- **${v.id}**: ${v.description}`),
    "",
    "## 全体勝率・決着内訳（noisy-heuristic）",
    "",
    "| 条件 ID | 戦略 | A勝率 | 攻勝率(mix) | 完全決着 | 制覇 | 科学 | 経済 | VP | 分 | 平均T | 徴兵/局 | 建設/局 | 追加研究/局 |",
    "|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]
  items.forEach((item, k) => lines.push(formatOutcomeRow(item, results[k], false)))
  lines.push("")
  lines.push("## 外周資源（11/24）の確保状況と勝率（自側確保=Aが11/Bが24）")
  lines.push("")
  lines.push("| 条件 ID | 戦略 | 確保率 | 確保側勝率 | 未確保側勝率 | 敵側資源奪取率 |")
  lines.push("|---|---|--:|--:|--:|--:|")
  items.forEach((item, k) => {
    const outer = summarizeCapture(results[k])
    lines.push(`| ${item.spec.id} | ${item.profile} | ${outer.everRate} | ${outer.capWinRate} | ${outer.missWinRate} | ${outer.crossRate} |`)
  })

  writeReport("scripts/balance-research/results/m9-resource-stage1.md", lines)
  for (const line of lines) console.log(line)
}
