// Q2: 盤面4種 × 移動3・勝利条件の締め付け・攻撃力3。AI はバランス型・攻撃型・混合（片方だけ攻撃型）。
import { summarize } from "./lib/cell.ts"
import { runCells } from "./lib/parallel.ts"

const N = Number(process.argv[2] ?? 500)
const TIGHT = { medievalTechCost: 24, economicVictoryTreasury: 60 }
const conds: [string, object][] = [
  ["現行", {}],
  ["移動3", { moveLimit: 3 }],
  ["締め(中世24・資金60)", TIGHT],
  ["移動3+締め", { moveLimit: 3, ...TIGHT }],
  ["移動3+締め+攻撃3", { moveLimit: 3, attackPower: 3, ...TIGHT }],
]
const profiles = ["balanced", "aggressive", "mix"] as const
const boards = ["grid4x5_hex", "grid5x5_hex", "grid6x6_hex", "grid7x7_hex"]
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
