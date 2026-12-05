// Q1・Q3: 科学と経済を同時に締めた場合と、両方を切った参考条件。noisy 同士・バランス型。
import { summarize } from "./lib/cell.ts"
import { runCells } from "./lib/parallel.ts"

const N = Number(process.argv[2] ?? 500)
const boards = ["grid4x5_hex", "grid7x7_hex"]
const variants: [string, object][] = [
  ["中世24・経済資金60", { medievalTechCost: 24, economicVictoryTreasury: 60 }],
  ["中世30・経済資金60", { medievalTechCost: 30, economicVictoryTreasury: 60 }],
  ["中世30・経済資金60・接続10", { medievalTechCost: 30, economicVictoryTreasury: 60, economicVictoryTiles: 10 }],
  ["科学/経済勝利なし(参考)", { medievalTechCost: 999, economicVictoryTreasury: 999 }],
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
