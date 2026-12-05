// Q1: 勝利判定のタイミング3通り（即時 / 科学・経済をラウンド末 / 首都陥落もラウンド末）の比較。AI はバランス型と混合。
// 第2引数 victory を渡すと、首都陥落をラウンド末にする行を省く（round-end-victory.md と同じ表）。
import { summarize } from "./lib/cell.ts"
import { runCells } from "./lib/parallel.ts"

const N = Number(process.argv[2] ?? 1000)
const victoryOnly = process.argv[3] === "victory"
const TIGHT = { medievalTechCost: 24, economicVictoryTreasury: 60 }
const NORES = { resourceScienceConnected: 0, resourceScienceEnclave: 0, resourceFirstArrivalScience: 0 }
const conds: [string, object][] = [
  ["現行", {}],
  ["移動3+締め+攻撃3+資源科学0", { moveLimit: 3, attackPower: 3, ...TIGHT, ...NORES }],
]
const modes = victoryOnly ? ["即時", "ラウンド末"] : ["即時", "ラウンド末(科学・経済)", "ラウンド末(首都も)"]
const boards = ["grid4x5_hex", "grid5x5_hex", "grid6x6_hex", "grid7x7_hex"]
const rows = boards.flatMap((b) =>
  conds.flatMap(([label, ov]) =>
    modes.flatMap((mode) =>
      (["balanced", "mix"] as const).map((profile) => ({
        b,
        label,
        mode,
        profile,
        spec: { board: b, overrides: { ...ov, roundEndVictory: mode !== "即時", roundEndCapitalFall: mode === "ラウンド末(首都も)" }, n: N, profile },
      })),
    ),
  ),
)
const results = await runCells(rows.map((r) => r.spec))
console.log("情報前提: 観測のみ（霧あり遵守・fogEnabled=true / observation_only_fog_on）。noisy-heuristic 同士")
console.log(`N=${N}`)
console.log("| 盤面 | 条件 | 判定 | AI | A勝率 | 分 | 攻撃型側勝率 | 制覇 | 科学 | 経済 | VP判定 | 両者中世 | 平均T |")
console.log("|---|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|")
rows.forEach(({ b, label, mode, profile }, k) => {
  const s = summarize(results[k])
  console.log(`| ${b} | ${label} | ${mode} | ${profile} | ${((100 * s.aWin) / N).toFixed(0)}% | ${s.pct("Draw")} | ${profile === "mix" ? ((100 * s.aggWin) / N).toFixed(0) + "%" : "–"} | ${s.pct("CapitalFall")} | ${s.pct("ScienceVictory")} | ${s.pct("EconomicVictory")} | ${s.pct("VpVictory")} | ${((100 * s.bothMedieval) / N).toFixed(0)}% | ${(s.turns / N).toFixed(1)} |`)
})
