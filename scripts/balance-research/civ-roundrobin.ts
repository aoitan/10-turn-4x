// Q5: 初期値に一律のボーナスを足す4文明の総当たり（noisy 同士・バランス型）。7×7 現行と 6×6 候補ルール。
import { CIVS, summarize } from "./lib/cell.ts"
import { runCells } from "./lib/parallel.ts"
console.log("情報前提: 観測のみ（霧あり遵守・fogEnabled=true / observation_only_fog_on）。noisy-heuristic 同士")

const N = Number(process.argv[2] ?? 500)
const TIGHT = { medievalTechCost: 24, economicVictoryTreasury: 60 }
const NORES = { resourceScienceConnected: 0, resourceScienceEnclave: 0, resourceFirstArrivalScience: 0 }
const rules: [string, string, object][] = [
  ["7×7 現行", "grid7x7_hex", {}],
  ["6×6 候補", "grid6x6_hex", { moveLimit: 3, attackPower: 3, ...TIGHT, ...NORES, roundEndVictory: true, roundEndCapitalFall: true }],
]
const names = Object.keys(CIVS)
const cells = rules.flatMap(([rl, b, ov]) =>
  names.flatMap((ca) => names.map((cb) => ({ rl, ca, cb, spec: { board: b, overrides: ov, n: N, civA: ca, civB: cb } }))),
)
const results = await runCells(cells.map((c) => c.spec))
let k = 0
for (const [rl] of rules) {
  const aRate: Record<string, Record<string, number>> = {}
  const reasons: Record<string, Record<string, number>> = {}
  for (const ca of names) {
    aRate[ca] = {}
    for (const cb of names) {
      const games = results[k++]
      for (const g of games) {
        const w = g.winner === "WinnerA" ? ca : g.winner === "WinnerB" ? cb : null
        if (w) {
          reasons[w] ??= {}
          reasons[w][g.reason] = (reasons[w][g.reason] ?? 0) + 1
        }
      }
      aRate[ca][cb] = summarize(games).aWin / N
    }
  }
  console.log(`\n### ${rl}（N=${N}/組。セルは A 勝率。行=A の文明、列=B の文明）`)
  console.log(`| A＼B | ${names.join(" | ")} |`)
  console.log(`|---|${names.map(() => "--:").join("|")}|`)
  for (const ca of names) console.log(`| ${ca} | ${names.map((cb) => (100 * aRate[ca][cb]).toFixed(0) + "%").join(" | ")} |`)
  console.log(`\n| 文明 | A席勝率(全相手平均) | B席勝率(全相手平均) | 座席平均 | 勝ち方 |`)
  console.log("|---|--:|--:|--:|---|")
  for (const c of names) {
    const asA = names.reduce((x, o) => x + aRate[c][o], 0) / names.length
    const asB = names.reduce((x, o) => x + (1 - aRate[o][c]), 0) / names.length
    const rs = reasons[c] ?? {}
    const tot = Object.values(rs).reduce((x, y) => x + y, 0)
    console.log(`| ${c} | ${(100 * asA).toFixed(0)}% | ${(100 * asB).toFixed(0)}% | ${(50 * (asA + asB)).toFixed(0)}% | ${Object.entries(rs).map(([r, n]) => `${r.replace("Victory", "")} ${((100 * n) / tot).toFixed(0)}%`).join(" / ")} |`)
  }
}
