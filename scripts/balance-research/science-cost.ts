// Q3: 中世の解禁コスト・前提技術数 × 盤面（4×5・7×7）。noisy 同士・バランス型。
import { summarize } from "./lib/cell.ts"
import { runCells } from "./lib/parallel.ts"

const N = Number(process.argv[2] ?? 500)
const boards = ["grid4x5_hex", "grid7x7_hex"]
const variants: [string, object][] = [
  ["基準 中世10・前提2", {}],
  ["中世16・前提2", { medievalTechCost: 16 }],
  ["中世24・前提2", { medievalTechCost: 24 }],
  ["中世16・前提3", { medievalTechCost: 16, medievalRequiredTechs: 3 }],
  ["中世24・前提3", { medievalTechCost: 24, medievalRequiredTechs: 3 }],
  ["中世24・前提3・経済接続6", { medievalTechCost: 24, medievalRequiredTechs: 3, economicVictoryTiles: 6 }],
]
const rows = boards.flatMap((b) => variants.map(([label, ov]) => ({ b, label, spec: { board: b, overrides: ov, n: N } })))
const results = await runCells(rows.map((r) => r.spec))
console.log("情報前提: 観測のみ（霧あり遵守・fogEnabled=true / observation_only_fog_on）。noisy-heuristic 同士")
console.log("| 盤面 | 条件 | A勝率 | 科学 | 経済 | 首都陥落 | 10T判定 | 分 | 平均T |")
console.log("|---|---|--:|--:|--:|--:|--:|--:|--:|")
rows.forEach(({ b, label }, k) => {
  const s = summarize(results[k])
  const others = Object.keys(s.reasons).filter((r) => !["ScienceVictory", "EconomicVictory", "CapitalFall", "Draw"].includes(r))
  const vpEnd = others.reduce((x, r) => x + s.reasons[r], 0)
  console.log(`| ${b} | ${label} | ${((100 * s.aWin) / N).toFixed(0)}% | ${s.pct("ScienceVictory")} | ${s.pct("EconomicVictory")} | ${s.pct("CapitalFall")} | ${((100 * vpEnd) / N).toFixed(0)}% ${others.join(",")} | ${s.pct("Draw")} | ${(s.turns / N).toFixed(1)} |`)
})
