// Q3: 中くらいの盤面で、資源から入る科学を 0 にした条件を足したもの。AI はバランス型と混合。
import { summarize } from "./lib/cell.ts"
import { runCells } from "./lib/parallel.ts"

const N = Number(process.argv[2] ?? 500)
const TIGHT = { medievalTechCost: 24, economicVictoryTreasury: 60 }
const NORES = { resourceScienceConnected: 0, resourceScienceEnclave: 0, resourceFirstArrivalScience: 0 }
const conds: [string, object][] = [
  ["移動3+締め", { moveLimit: 3, ...TIGHT }],
  ["移動3+締め+資源科学0", { moveLimit: 3, ...TIGHT, ...NORES }],
  ["移動3+締め+攻撃3+資源科学0", { moveLimit: 3, attackPower: 3, ...TIGHT, ...NORES }],
]
const profiles = ["balanced", "mix"] as const
const boards = ["grid5x5_hex", "grid6x6_hex", "grid7x7_hex"]
const rows = boards.flatMap((b) =>
  conds.flatMap(([label, ov]) => profiles.map((profile) => ({ b, label, profile, spec: { board: b, overrides: ov, n: N, profile, track: true } }))),
)
const results = await runCells(rows.map((r) => r.spec))
console.log("情報前提: 観測のみ（霧あり遵守・fogEnabled=true / observation_only_fog_on）。noisy-heuristic 同士")
console.log(`N=${N}`)
console.log("| 盤面 | 条件 | AI | A勝率 | 攻撃型側勝率 | 制覇 | 科学 | 経済 | VP判定 | 首都隣到達 | 平均T |")
console.log("|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|")
rows.forEach(({ b, label, profile }, k) => {
  const s = summarize(results[k])
  console.log(`| ${b} | ${label} | ${profile} | ${((100 * s.aWin) / N).toFixed(0)}% | ${profile === "mix" ? ((100 * s.aggWin) / N).toFixed(0) + "%" : "–"} | ${s.pct("CapitalFall")} | ${s.pct("ScienceVictory")} | ${s.pct("EconomicVictory")} | ${s.pct("VpVictory")} | ${((100 * s.near) / N).toFixed(0)}% | ${(s.turns / N).toFixed(1)} |`)
})
