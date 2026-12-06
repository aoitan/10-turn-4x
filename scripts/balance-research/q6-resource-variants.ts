// Q6（資源マスバリエーション）計測スクリプト。
// 使い方:
//   Stage 1 (noisy 霧あり): node scripts/balance-research/q6-resource-variants.ts [N=1000]
//   Stage 2 (全情報 MCTS):  CHUNK=5 node scripts/balance-research/q6-resource-variants.ts --mcts [id1,id2,...] [mirrorN=100]
import { mkdirSync, writeFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { dirname, resolve } from "node:path"
import { Worker } from "node:worker_threads"
import type { Q6BoardVariant, Q6GameRecord, Q6TaskSpec } from "./lib/q6-worker.ts"

const SEED_BASE = 20261206
const JOBS =
  Number.isInteger(Number(process.env.JOBS)) && Number(process.env.JOBS) >= 1
    ? Number(process.env.JOBS)
    : Math.max(1, availableParallelism() - 2)
const CHUNK = Number.isInteger(Number(process.env.CHUNK)) && Number(process.env.CHUNK) >= 1 ? Number(process.env.CHUNK) : 50

const Q5_WINNER_BASE = {
  moveLimit: 3,
  attackPower: 3,
  medievalTechCost: 36,
  economicVictoryTreasury: 80,
  economicVictoryTiles: 8,
  economicExcludeCapturedTiles: true,
  additionalResearchCost: 6,
  additionalResearchSuccessScience: 2,
  additionalResearchFumbleScience: 1,
  resourceFirstArrivalScience: 0,
  resourceScienceConnected: 0,
  resourceScienceEnclave: 0,
  roundEndVictory: true,
  roundEndCapitalFall: false,
  roundEndEconomicLockIn: true,
  roundEndRefundScienceVp: true,
  ruinsChoiceEnabled: true,
  ruinsCandidateCount: 3,
  ruinsTribePoolEnabled: true,
} as const

interface VariantSpec {
  readonly id: string
  readonly boardVariant: Q6BoardVariant
  readonly description: string
  readonly resourceVariants: Readonly<Record<number, string>>
}

const VARIANTS: readonly VariantSpec[] = [
  {
    id: "baseline",
    boardVariant: "grid6x6_hex",
    description: "現行（初期1/34・外周11/24 すべて均一資金資源）",
    resourceVariants: {},
  },
  {
    id: "2kind-ore1",
    boardVariant: "grid6x6_hex",
    description: "2種: 初期1/34=麦・外周11/24=鉱石1(科+1/+1/+1)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "ore1", 24: "ore1" },
  },
  {
    id: "2kind-ore2",
    boardVariant: "grid6x6_hex",
    description: "2種: 初期1/34=麦・外周11/24=鉱石2(科+1/接続+2/飛+1)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "ore2", 24: "ore2" },
  },
  {
    id: "2kind-iron-rec",
    boardVariant: "grid6x6_hex",
    description: "2種: 初期1/34=麦・外周11/24=鉄(徴兵-2・資+1/+1/0)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "iron_recruit", 24: "iron_recruit" },
  },
  {
    id: "2kind-iron-heal",
    boardVariant: "grid6x6_hex",
    description: "2種: 初期1/34=麦・外周11/24=鉄(回復+1・資+1/+1/0)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "iron_heal", 24: "iron_heal" },
  },
  {
    id: "2kind-iron-atk",
    boardVariant: "grid6x6_hex",
    description: "2種対照: 初期1/34=麦・外周11/24=鉄(攻撃+1・資0)",
    resourceVariants: { 1: "grain", 34: "grain", 11: "iron_atk", 24: "iron_atk" },
  },
  {
    id: "3kind-baseline",
    boardVariant: "grid6x6_3res",
    description: "3資源盤面(1/34, 4/31, 11/24)すべて均一資金資源",
    resourceVariants: {},
  },
  {
    id: "3kind-ore1-rec",
    boardVariant: "grid6x6_3res",
    description: "3種: 初期=麦・中盤4/31=鉱石1・外周11/24=鉄(徴兵-2)",
    resourceVariants: { 1: "grain", 34: "grain", 4: "ore1", 31: "ore1", 11: "iron_recruit", 24: "iron_recruit" },
  },
  {
    id: "3kind-ore2-rec",
    boardVariant: "grid6x6_3res",
    description: "3種: 初期=麦・中盤4/31=鉱石2・外周11/24=鉄(徴兵-2)",
    resourceVariants: { 1: "grain", 34: "grain", 4: "ore2", 31: "ore2", 11: "iron_recruit", 24: "iron_recruit" },
  },
]

interface CellItem {
  readonly spec: VariantSpec
  readonly policy: "noisy-heuristic" | "mcts-fullinfo"
  readonly profile: "balanced" | "mix"
  readonly n: number
}

async function runParallel(items: readonly CellItem[]): Promise<Q6GameRecord[][]> {
  const tasks: { cell: number; spec: Q6TaskSpec }[] = []
  items.forEach((item, cellIndex) => {
    const step = item.policy === "mcts-fullinfo" ? Math.min(CHUNK, item.n) : Math.max(CHUNK, 50)
    for (let off = 0; off < item.n; off += step) {
      tasks.push({
        cell: cellIndex,
        spec: {
          cellIndex,
          variantId: item.spec.id,
          boardVariant: item.spec.boardVariant,
          overrides: { ...Q5_WINNER_BASE, resourceVariants: item.spec.resourceVariants },
          policy: item.policy,
          profile: item.profile,
          trackResources: true,
          start: off,
          n: Math.min(step, item.n - off),
          seedBase: SEED_BASE,
        },
      })
    }
  })

  const parts: Q6GameRecord[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const t0 = Date.now()
  const workerCount = Math.max(1, Math.min(JOBS, tasks.length))
  const workerUrl = new URL("./lib/q6-worker.ts", import.meta.url)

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
          w.on("message", ({ index, games }: { index: number; games: Q6GameRecord[] }) => {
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

  const results: Q6GameRecord[][] = items.map(() => [])
  tasks.forEach((t, i) => results[t.cell].push(...parts[i]))
  return results
}

const pct = (count: number, total: number): string => `${total === 0 ? 0 : Math.round((100 * count) / total)}%`
const avg = (sum: number, total: number): string => (total === 0 ? "-" : (sum / total).toFixed(1))

function formatOutcomeRow(item: CellItem, games: readonly Q6GameRecord[], showSeatSplit: boolean): string {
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
  const res = games.reduce((s, g) => s + g.researchCount, 0)
  const settled = pct(cap + sci + econ, n)
  if (showSeatSplit) {
    return `| ${item.spec.id} | ${item.spec.boardVariant} | ${n} | ${pct(aWin, n)} (${aWin}) | ${pct(bWin, n)} (${bWin}) | ${draw} | ${settled} | ${pct(cap, n)} (${by("WinnerA", "CapitalFall")}/${by("WinnerB", "CapitalFall")}) | ${pct(sci, n)} (${by("WinnerA", "ScienceVictory")}/${by("WinnerB", "ScienceVictory")}) | ${pct(econ, n)} (${by("WinnerA", "EconomicVictory")}/${by("WinnerB", "EconomicVictory")}) | ${pct(vp, n)} (${by("WinnerA", "VpVictory")}/${by("WinnerB", "VpVictory")}) | ${avg(turns, n)} | ${avg(recruits, n)} | ${avg(res, n)} |`
  }
  return `| ${item.spec.id} | ${item.spec.boardVariant} | ${item.profile} | ${pct(aWin, n)} | ${item.profile === "mix" ? pct(aggWin, n) : "–"} | ${settled} | ${pct(cap, n)} | ${pct(sci, n)} | ${pct(econ, n)} | ${pct(vp, n)} | ${pct(draw, n)} | ${avg(turns, n)} | ${avg(recruits, n)} | ${avg(res, n)} |`
}

function summarizeCapture(games: readonly Q6GameRecord[], tileA: number, tileB: number): {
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
    const cA = g.tileCaptures[tileA]
    const cB = g.tileCaptures[tileB]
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
    crossRate: `${pct(crossHit, denom)}`,
  }
}

function writeReport(relPath: string, lines: readonly string[]): void {
  const outPath = resolve(process.cwd(), relPath)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, lines.join("\n") + "\n", "utf8")
}

const isMctsMode = process.argv[2] === "--mcts"

if (isMctsMode) {
  const rawIds = process.argv[3]
  const defaultMctsIds = ["baseline", "2kind-ore1", "2kind-iron-rec", "2kind-iron-atk", "3kind-ore1-rec"]
  const selectedIds = rawIds ? rawIds.split(",").map((s) => s.trim()).filter(Boolean) : defaultMctsIds
  const selectedSpecs: VariantSpec[] = []
  for (const id of selectedIds) {
    const found = VARIANTS.find((v) => v.id === id)
    if (!found) {
      console.error(`未知の条件 ID: ${id}（有効: ${VARIANTS.map((v) => v.id).join(", ")}）`)
      process.exit(2)
    }
    selectedSpecs.push(found)
  }
  const mirrorN = Number(process.argv[4] ?? 100)
  const items: CellItem[] = selectedSpecs.map((spec) => ({
    spec,
    policy: "mcts-fullinfo",
    profile: "balanced",
    n: mirrorN,
  }))
  const t0 = Date.now()
  const results = await runParallel(items)

  const lines: string[] = [
    `# Stage 2 Q6 資源バリエーション MCTS 検証（N=${mirrorN} ミラー）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **全情報 MCTS（霧無視・EngineState 直接探索 / infoRegime=full_info_ignores_fog）** / fogEnabled=true",
    `- ベース: Q5勝者 (t8-tr80-exclCap-lockin-refund + tribe-3choice) / 40 iter / rollout 48 / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
    "| 条件 ID | 盤面 | 局数 | A勝率 | B勝率 | 分 | 完全決着 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T | 徴兵/局 | 追加研究/局 |",
    "|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]
  items.forEach((item, k) => lines.push(formatOutcomeRow(item, results[k], true)))
  lines.push("")
  lines.push("## 非初期資源の確保状況と勝率（MCTS・自側確保=Aが11/Bが24、中盤=4/31）")
  lines.push("")
  lines.push("| 条件 ID | 対象 | 確保率 | 確保側勝率 | 未確保側勝率 | 敵側資源奪取率 |")
  lines.push("|---|---|--:|--:|--:|--:|")
  items.forEach((item, k) => {
    const games = results[k]
    const outer = summarizeCapture(games, 11, 24)
    lines.push(`| ${item.spec.id} | 外周(11/24) | ${outer.everRate} | ${outer.capWinRate} | ${outer.missWinRate} | ${outer.crossRate} |`)
    if (item.spec.boardVariant === "grid6x6_3res") {
      const mid = summarizeCapture(games, 4, 31)
      lines.push(`| ${item.spec.id} | 中盤(4/31) | ${mid.everRate} | ${mid.capWinRate} | ${mid.missWinRate} | ${mid.crossRate} |`)
    }
  })

  writeReport("scripts/balance-research/results/q6-mcts-check.md", lines)
  for (const line of lines) console.log(line)
} else {
  const perCellN = Number(process.argv[2] ?? 1000)
  const items: CellItem[] = VARIANTS.flatMap((spec): CellItem[] => [
    { spec, policy: "noisy-heuristic", profile: "balanced", n: perCellN },
    { spec, policy: "noisy-heuristic", profile: "mix", n: perCellN },
  ])
  const t0 = Date.now()
  const results = await runParallel(items)

  const lines: string[] = [
    `# Stage 1 Q6 資源マスバリエーション比較（noisy 霧あり・N=${perCellN}）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **観測のみ（霧あり遵守・非チート / infoRegime=observation_only_fog_on）** / fogEnabled=true / noisy-heuristic 同士",
    `- ベース条件: Q5勝者 t8-tr80-exclCap-lockin-refund + tribe-3choice / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
    "## 条件一覧",
    "",
    "| 条件 ID | 盤面 | 内容 |",
    "|---|---|---|",
    ...VARIANTS.map((v) => `| ${v.id} | ${v.boardVariant} | ${v.description} |`),
    "",
    `## 勝敗・決着内訳（N=${perCellN}）`,
    "",
    "| 条件 ID | 盤面 | AI | A勝率 | 攻撃型勝率 | 完全決着 | 制覇 | 科学 | 経済 | VP | 分 | 平均T | 徴兵/局 | 追加研究/局 |",
    "|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]
  items.forEach((item, k) => lines.push(formatOutcomeRow(item, results[k], false)))
  lines.push("")
  lines.push("## 非初期資源の確保状況と勝率（balanced 基準、自側確保=Aが11/Bが24、中盤=4/31）")
  lines.push("")
  lines.push("| 条件 ID | 対象 | 確保率 | 確保側勝率 | 未確保側勝率 | 敵側資源奪取率 |")
  lines.push("|---|---|--:|--:|--:|--:|")
  items.forEach((item, k) => {
    if (item.profile !== "balanced") return
    const games = results[k]
    const outer = summarizeCapture(games, 11, 24)
    lines.push(`| ${item.spec.id} | 外周(11/24) | ${outer.everRate} | ${outer.capWinRate} | ${outer.missWinRate} | ${outer.crossRate} |`)
    if (item.spec.boardVariant === "grid6x6_3res") {
      const mid = summarizeCapture(games, 4, 31)
      lines.push(`| ${item.spec.id} | 中盤(4/31) | ${mid.everRate} | ${mid.capWinRate} | ${mid.missWinRate} | ${mid.crossRate} |`)
    }
  })

  writeReport("scripts/balance-research/results/q6-resource-variants.md", lines)
  for (const line of lines) console.log(line)
}
