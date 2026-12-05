// Q2: 戦闘値と AI の性格の掃引（4×5・7×7）。第2引数 raceoff（科学・経済勝利なしで10ターン）か current（現行の勝利条件）。
import { summarize } from "./lib/cell.ts"
import { runCells } from "./lib/parallel.ts"

const N = Number(process.argv[2] ?? 500)
const mode = process.argv[3] ?? "raceoff"
const RACE_OFF = mode === "raceoff" ? { medievalTechCost: 999, economicVictoryTreasury: 999 } : {}
const variants: [string, object, "balanced" | "aggressive"][] = [
  ["基準", {}, "balanced"],
  ["AI攻撃型", {}, "aggressive"],
  ["攻撃力3", { attackPower: 3 }, "balanced"],
  ["初期HP3", { initialHp: 3 }, "balanced"],
  ["移動3", { moveLimit: 3 }, "balanced"],
  ["回復0", { healAmount: 0 }, "balanced"],
  ["行動枠4", { slotsPerTurn: 4 }, "balanced"],
  ["攻撃3+移動3", { attackPower: 3, moveLimit: 3 }, "balanced"],
  ["攻撃3+移動3+攻撃型", { attackPower: 3, moveLimit: 3 }, "aggressive"],
]
const rows = ["grid4x5_hex", "grid7x7_hex"].flatMap((b) =>
  variants.map(([label, ov, profile]) => ({ b, label, spec: { board: b, overrides: { ...RACE_OFF, ...ov }, n: N, profile, track: true } })),
)
const results = await runCells(rows.map((r) => r.spec))
console.log("情報前提: 観測のみ（霧あり遵守・fogEnabled=true / observation_only_fog_on）。noisy-heuristic 同士")
console.log(`mode=${mode} N=${N}`)
console.log("| 盤面 | 条件 | A勝率 | 制覇 | 科学 | 経済 | VP判定 | 攻撃回数/局 | 撃破/局 | 敵首都隣接到達 | 平均T |")
console.log("|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|")
rows.forEach(({ b, label }, k) => {
  const s = summarize(results[k])
  console.log(`| ${b} | ${label} | ${((100 * s.aWin) / N).toFixed(0)}% | ${s.pct("CapitalFall")} | ${s.pct("ScienceVictory")} | ${s.pct("EconomicVictory")} | ${s.pct("VpVictory")} | ${(s.attacks / N).toFixed(1)} | ${(s.kills / N).toFixed(2)} | ${((100 * s.near) / N).toFixed(0)}% | ${(s.turns / N).toFixed(1)} |`)
})
