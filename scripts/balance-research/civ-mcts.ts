// Q5: 文明と無印の対戦を MCTS 同士で（6×6 候補ルール、両方の席）。MCTS は全情報で霧を無視する。
import { summarize } from "./lib/cell.ts"
import { runCells } from "./lib/parallel.ts"

const N = Number(process.argv[2] ?? 100)
const TIGHT = { medievalTechCost: 24, economicVictoryTreasury: 60 }
const NORES = { resourceScienceConnected: 0, resourceScienceEnclave: 0, resourceFirstArrivalScience: 0 }
const ov = { moveLimit: 3, attackPower: 3, ...TIGHT, ...NORES, roundEndVictory: true, roundEndCapitalFall: true }
const pairs: [string, string][] = [["無印", "無印"]]
for (const c of ["商業_資金8", "学術_科学5", "精鋭_HP1"]) {
  pairs.push([c, "無印"])
  pairs.push(["無印", c])
}
const t0 = Date.now()
const results = await runCells(
  pairs.map(([ca, cb]) => ({ board: "grid6x6_hex", overrides: ov, n: N, civA: ca, civB: cb, policyA: "mcts-fullinfo" as const, policyB: "mcts-fullinfo" as const })),
)
console.log("情報前提: 全情報 MCTS（霧無視・EngineState 直接探索） / fogEnabled=true（full_info_ignores_fog。ルール上は霧ありだが AI の探索は霧を無視する）")
console.log(`MCTS（40 iter・rollout 48）両者 mcts-fullinfo、6×6 候補ルール、N=${N}/組`)
console.log("| A文明 | B文明 | A勝率 | 制覇 | 科学 | 経済 | VP | 分 | 平均T | 攻撃/局 |")
console.log("|---|---|--:|--:|--:|--:|--:|--:|--:|--:|")
pairs.forEach(([ca, cb], k) => {
  const s = summarize(results[k])
  console.log(`| ${ca} | ${cb} | ${((100 * s.aWin) / N).toFixed(0)}% | ${s.pct("CapitalFall")} | ${s.pct("ScienceVictory")} | ${s.pct("EconomicVictory")} | ${s.pct("VpVictory")} | ${s.pct("Draw")} | ${(s.turns / N).toFixed(1)} | ${(s.attacks / N).toFixed(1)} |`)
})
console.log(`所要 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`)
