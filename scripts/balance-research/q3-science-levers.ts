// Q3（科学抑制 3 レバー比較）+ Q2（盤面・距離・攻撃力比較）+ Stage 2 MCTS ストレス検証スクリプト。
// 使い方:
//   Stage 1 (noisy 霧あり): node scripts/balance-research/q3-science-levers.ts [noisyN=1000]
//   Stage 2 (全情報 MCTS):  CHUNK=5 node scripts/balance-research/q3-science-levers.ts --mcts <id1,id2> [mctsN=100]
import { availableParallelism } from "node:os"
import { Worker } from "node:worker_threads"
import type { SimBoardId } from "../../src/sim/experimental-boards.ts"
import type { Q3GameRecord, Q3TaskSpec } from "./lib/q3-worker.ts"

const SEED_BASE = 20261205
const JOBS = Number.isInteger(Number(process.env.JOBS)) && Number(process.env.JOBS) >= 1
  ? Number(process.env.JOBS)
  : Math.max(1, availableParallelism() - 2)
const CHUNK = Number.isInteger(Number(process.env.CHUNK)) && Number(process.env.CHUNK) >= 1 ? Number(process.env.CHUNK) : 50

const BASE = {
  moveLimit: 3,
  attackPower: 3,
  medievalTechCost: 24,
  economicVictoryTreasury: 60,
  resourceFirstArrivalScience: 0,
  resourceScienceConnected: 0,
  resourceScienceEnclave: 0,
  roundEndVictory: true,
  roundEndCapitalFall: false,
} as const

interface CondDef {
  readonly part: "Part1_Q3単体" | "Part2_科学経済組合せ" | "Part3_Q2盤面距離"
  readonly id: string
  readonly boardId: SimBoardId
  readonly overrides: Record<string, unknown>
}

const ADDRES_6_2_MED30_ECON72 = {
  ...BASE,
  additionalResearchCost: 6,
  additionalResearchSuccessScience: 2,
  additionalResearchFumbleScience: 1,
  medievalTechCost: 30,
  economicVictoryTreasury: 72,
} as const

const CONDITIONS: readonly CondDef[] = [
  // Part 1: Q3 科学 3 レバー単体比較 (grid6x6_hex)
  { part: "Part1_Q3単体", id: "q1-base", boardId: "grid6x6_hex", overrides: { ...BASE } },
  { part: "Part1_Q3単体", id: "addres-6-3", boardId: "grid6x6_hex", overrides: { ...BASE, additionalResearchCost: 6, additionalResearchSuccessScience: 3, additionalResearchFumbleScience: 1 } },
  { part: "Part1_Q3単体", id: "addres-6-2", boardId: "grid6x6_hex", overrides: { ...BASE, additionalResearchCost: 6, additionalResearchSuccessScience: 2, additionalResearchFumbleScience: 1 } },
  { part: "Part1_Q3単体", id: "addres-8-3", boardId: "grid6x6_hex", overrides: { ...BASE, additionalResearchCost: 8, additionalResearchSuccessScience: 3, additionalResearchFumbleScience: 1 } },
  { part: "Part1_Q3単体", id: "scifac-1", boardId: "grid6x6_hex", overrides: { ...BASE, scienceFacilityOutput: 1, scienceFacilityEnclaveOutput: 0 } },
  { part: "Part1_Q3単体", id: "med-30", boardId: "grid6x6_hex", overrides: { ...BASE, medievalTechCost: 30 } },
  { part: "Part1_Q3単体", id: "med-36", boardId: "grid6x6_hex", overrides: { ...BASE, medievalTechCost: 36 } },
  {
    part: "Part1_Q3単体",
    id: "res-keep-addres-6-2",
    boardId: "grid6x6_hex",
    overrides: {
      ...BASE,
      resourceFirstArrivalScience: 1,
      resourceScienceConnected: 1,
      resourceScienceEnclave: 0,
      additionalResearchCost: 6,
      additionalResearchSuccessScience: 2,
      additionalResearchFumbleScience: 1,
      medievalTechCost: 30,
    },
  },
  // Part 2: 科学抑制 + 経済閾値調整 (grid6x6_hex)
  { part: "Part2_科学経済組合せ", id: "addres-6-2+med30+econ60", boardId: "grid6x6_hex", overrides: { ...ADDRES_6_2_MED30_ECON72, economicVictoryTreasury: 60 } },
  { part: "Part2_科学経済組合せ", id: "addres-6-2+med30+econ72", boardId: "grid6x6_hex", overrides: { ...ADDRES_6_2_MED30_ECON72 } },
  { part: "Part2_科学経済組合せ", id: "addres-6-2+med30+econ80", boardId: "grid6x6_hex", overrides: { ...ADDRES_6_2_MED30_ECON72, economicVictoryTreasury: 80 } },
  { part: "Part2_科学経済組合せ", id: "addres-6-2+med36+econ72", boardId: "grid6x6_hex", overrides: { ...ADDRES_6_2_MED30_ECON72, medievalTechCost: 36 } },
  { part: "Part2_科学経済組合せ", id: "addres-6-2+med36+econ80", boardId: "grid6x6_hex", overrides: { ...ADDRES_6_2_MED30_ECON72, medievalTechCost: 36, economicVictoryTreasury: 80 } },
  {
    part: "Part2_科学経済組合せ",
    id: "addres-8-3+scifac1+med30+econ72",
    boardId: "grid6x6_hex",
    overrides: {
      ...BASE,
      additionalResearchCost: 8,
      additionalResearchSuccessScience: 3,
      additionalResearchFumbleScience: 1,
      scienceFacilityOutput: 1,
      scienceFacilityEnclaveOutput: 0,
      medievalTechCost: 30,
      economicVictoryTreasury: 72,
    },
  },
  // Part 3: Q2 盤面・距離・攻撃力比較
  { part: "Part3_Q2盤面距離", id: "7x7_move3", boardId: "grid7x7_hex", overrides: { ...ADDRES_6_2_MED30_ECON72 } },
  { part: "Part3_Q2盤面距離", id: "7x7_move3_road1", boardId: "grid7x7_hex", overrides: { ...ADDRES_6_2_MED30_ECON72, roadThreshold: 1 } },
  { part: "Part3_Q2盤面距離", id: "7x7_move4", boardId: "grid7x7_hex", overrides: { ...ADDRES_6_2_MED30_ECON72, moveLimit: 4 } },
  { part: "Part3_Q2盤面距離", id: "6x6_move3_atk2", boardId: "grid6x6_hex", overrides: { ...ADDRES_6_2_MED30_ECON72, attackPower: 2 } },
]

interface CellItem {
  readonly cond: CondDef
  readonly profile: "balanced" | "mix"
  readonly policy: "noisy-heuristic" | "mcts-fullinfo"
  readonly n: number
}

async function runParallel(items: readonly CellItem[]): Promise<Q3GameRecord[][]> {
  const tasks: { cell: number; spec: Q3TaskSpec }[] = []
  items.forEach((item, cellIndex) => {
    const step = item.policy === "mcts-fullinfo" ? Math.min(CHUNK, item.n) : Math.max(CHUNK, 50)
    for (let off = 0; off < item.n; off += step) {
      tasks.push({
        cell: cellIndex,
        spec: {
          cellIndex,
          boardId: item.cond.boardId,
          variantId: item.cond.id,
          overrides: item.cond.overrides,
          policy: item.policy,
          profile: item.profile,
          start: off,
          n: Math.min(step, item.n - off),
          seedBase: SEED_BASE,
        },
      })
    }
  })

  const parts: Q3GameRecord[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const t0 = Date.now()
  const workerCount = Math.max(1, Math.min(JOBS, tasks.length))
  const workerUrl = new URL("./lib/q3-worker.ts", import.meta.url)

  await Promise.all(
    Array.from(
      { length: workerCount },
      () =>
        new Promise<void>((resolve, reject) => {
          const w = new Worker(workerUrl)
          const feed = () => {
            if (next >= tasks.length) {
              void w.terminate().then(() => resolve())
              return
            }
            const index = next++
            w.postMessage({ index, spec: tasks[index].spec })
          }
          w.on("message", ({ index, games }: { index: number; games: Q3GameRecord[] }) => {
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

  const results: Q3GameRecord[][] = items.map(() => [])
  tasks.forEach((t, i) => results[t.cell].push(...parts[i]))
  return results
}

const pct = (count: number, total: number): string => `${total === 0 ? 0 : Math.round((100 * count) / total)}%`
const avg = (sum: number, total: number): string => (total === 0 ? "-" : (sum / total).toFixed(1))

const isMctsMode = process.argv[2] === "--mcts"

if (isMctsMode) {
  const rawIds = process.argv[3]
  if (!rawIds) {
    console.error("使い方: --mcts <id1,id2> [mctsN=100]")
    process.exit(2)
  }
  const ids = rawIds.split(",").map((s) => s.trim()).filter(Boolean)
  const selected = ids.map((id) => {
    const found = CONDITIONS.find((c) => c.id === id)
    if (!found) {
      console.error(`未知の条件 ID: ${id}`)
      process.exit(2)
    }
    return found
  })
  const mctsN = Number(process.argv[4] ?? 100)
  const items: CellItem[] = selected.map((cond) => ({ cond, profile: "balanced", policy: "mcts-fullinfo", n: mctsN }))
  const t0 = Date.now()
  const results = await runParallel(items)

  console.log(`# Stage 2 MCTS ストレス検証（上位候補 N=${mctsN}）`)
  console.log("")
  console.log(`- 実行日時: ${new Date().toISOString()}`)
  console.log("- 情報前提: **全情報 MCTS（霧無視・EngineState 直接探索 / `infoRegime=full_info_ignores_fog`）** / `fogEnabled=true`（ルール上は霧ありだが MCTS は相手位置・経済を直接読む）")
  console.log(`- 設定: 40 iterations / rollout 48 / balanced ミラー / シード ${SEED_BASE}〜${SEED_BASE + mctsN - 1} / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`)
  console.log("")
  console.log("| ID | 盤面 | AI | A勝率 | B勝率 | 分 | 完全決着 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T | 追加研究/局 | 施設/局 |")
  console.log("|---|---|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|")
  items.forEach((item, k) => {
    const games = results[k]
    const n = games.length
    const aWin = games.filter((g) => g.winner === "WinnerA").length
    const bWin = games.filter((g) => g.winner === "WinnerB").length
    const draw = games.filter((g) => g.winner === "Draw").length
    const by = (w: string, r: string) => games.filter((g) => g.winner === w && g.reason === r).length
    const cap = by("WinnerA", "CapitalFall") + by("WinnerB", "CapitalFall")
    const sci = by("WinnerA", "ScienceVictory") + by("WinnerB", "ScienceVictory")
    const econ = by("WinnerA", "EconomicVictory") + by("WinnerB", "EconomicVictory")
    const decisive = cap + sci + econ
    const turns = games.reduce((s, g) => s + g.turns, 0)
    const research = games.reduce((s, g) => s + g.researchCount, 0)
    const facilities = games.reduce((s, g) => s + g.facilitiesBuilt, 0)
    console.log(
      `| ${item.cond.id} | ${item.cond.boardId} | mcts-fullinfo (balanced) | ${pct(aWin, n)} (${aWin}) | ${pct(bWin, n)} (${bWin}) | ${draw} | ${pct(decisive, n)} | ${pct(cap, n)} (${by("WinnerA", "CapitalFall")}/${by("WinnerB", "CapitalFall")}) | ${pct(sci, n)} (${by("WinnerA", "ScienceVictory")}/${by("WinnerB", "ScienceVictory")}) | ${pct(econ, n)} (${by("WinnerA", "EconomicVictory")}/${by("WinnerB", "EconomicVictory")}) | ${pct(by("WinnerA", "VpVictory") + by("WinnerB", "VpVictory"), n)} (${by("WinnerA", "VpVictory")}/${by("WinnerB", "VpVictory")}) | ${avg(turns, n)} | ${avg(research, n)} | ${avg(facilities, n)} |`,
    )
  })
} else {
  const noisyN = Number(process.argv[2] ?? 1000)
  const items: CellItem[] = CONDITIONS.flatMap((cond) => [
    { cond, profile: "balanced", policy: "noisy-heuristic", n: noisyN },
    { cond, profile: "mix", policy: "noisy-heuristic", n: noisyN },
  ])
  const t0 = Date.now()
  const results = await runParallel(items)

  console.log(`# Stage 1 Q3（科学抑制 3 レバー）＋ Q2（盤面・距離）計測結果（noisy N=${noisyN}）`)
  console.log("")
  console.log(`- 実行日時: ${new Date().toISOString()}`)
  console.log("- 情報前提: **観測のみ（霧あり遵守・非チート / `infoRegime=observation_only_fog_on`）** / `fogEnabled=true` / `noisy-heuristic` 同士")
  console.log(`- 共通ベース: roundEndVictory=true, roundEndCapitalFall=false, moveLimit=3, attackPower=3, resourceScience=0 / シード ${SEED_BASE}〜${SEED_BASE + noisyN - 1} / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`)
  console.log("- 案B 目標（三択未導入余白付き）: A勝率 45〜55% / 完全決着 65〜80%（VP 20〜35%） / 制覇・科学・経済 各 15〜35% / 平均T 7.0+ / 攻撃型勝率 40〜60%")

  for (const part of ["Part1_Q3単体", "Part2_科学経済組合せ", "Part3_Q2盤面距離"] as const) {
    console.log("")
    console.log(`## ${part}`)
    console.log("")
    console.log("| ID | 盤面 | AI | A勝率 | 攻撃型勝率 | 完全決着 | 制覇 | 科学 | 経済 | VP | 分 | 平均T | 追加研究/局 | 施設/局 |")
    console.log("|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|")
    items.forEach((item, k) => {
      if (item.cond.part !== part) return
      const games = results[k]
      const n = games.length
      const aWin = games.filter((g) => g.winner === "WinnerA").length
      const aggWin = games.filter((g) => g.aggSide !== null && g.winner === `Winner${g.aggSide}`).length
      const cap = games.filter((g) => g.reason === "CapitalFall").length
      const sci = games.filter((g) => g.reason === "ScienceVictory").length
      const econ = games.filter((g) => g.reason === "EconomicVictory").length
      const vp = games.filter((g) => g.reason === "VpVictory").length
      const draw = games.filter((g) => g.reason === "Draw").length
      const decisive = cap + sci + econ
      const turns = games.reduce((s, g) => s + g.turns, 0)
      const research = games.reduce((s, g) => s + g.researchCount, 0)
      const facilities = games.reduce((s, g) => s + g.facilitiesBuilt, 0)
      console.log(
        `| ${item.cond.id} | ${item.cond.boardId} | ${item.profile} | ${pct(aWin, n)} | ${item.profile === "mix" ? pct(aggWin, n) : "–"} | ${pct(decisive, n)} | ${pct(cap, n)} | ${pct(sci, n)} | ${pct(econ, n)} | ${pct(vp, n)} | ${pct(draw, n)} | ${avg(turns, n)} | ${avg(research, n)} | ${avg(facilities, n)} |`,
      )
    })
  }
}
