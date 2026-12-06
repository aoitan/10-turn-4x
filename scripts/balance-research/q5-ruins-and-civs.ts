// Q5（三択報酬導入の影響・必勝択チェック＋勝ち筋特化型 5 文明総当たり）計測スクリプト。
// 使い方:
//   Stage 1 (noisy 霧あり): node scripts/balance-research/q5-ruins-and-civs.ts [ruinsN=1000] [civN=500]
//   Stage 2 (全情報 MCTS):  CHUNK=5 node scripts/balance-research/q5-ruins-and-civs.ts --mcts <civ1,civ2> [mirrorN=100] [civN=50]
import { availableParallelism } from "node:os"
import { Worker } from "node:worker_threads"
import { Q5_CIV_NAMES } from "./lib/q5-worker.ts"
import type { Q5CivName, Q5GameRecord, Q5TaskSpec } from "./lib/q5-worker.ts"

const SEED_BASE = 20261205
const JOBS = Number.isInteger(Number(process.env.JOBS)) && Number(process.env.JOBS) >= 1
  ? Number(process.env.JOBS)
  : Math.max(1, availableParallelism() - 2)
const CHUNK = Number.isInteger(Number(process.env.CHUNK)) && Number(process.env.CHUNK) >= 1 ? Number(process.env.CHUNK) : 50

const Q4_WINNER = {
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
} as const

const CLASSIC_1CHOICE = { ...Q4_WINNER, ruinsChoiceEnabled: true, ruinsCandidateCount: 1, ruinsTribePoolEnabled: false }
const TRIBE_3CHOICE = { ...Q4_WINNER, ruinsChoiceEnabled: true, ruinsCandidateCount: 3, ruinsTribePoolEnabled: true }

interface CellItem {
  readonly tag: string
  readonly variantId: string
  readonly overrides: Record<string, unknown>
  readonly policy: "noisy-heuristic" | "mcts-fullinfo"
  readonly profile: "balanced" | "mix"
  readonly civA: Q5CivName
  readonly civB: Q5CivName
  readonly trackChoices: boolean
  readonly n: number
}

async function runParallel(items: readonly CellItem[]): Promise<Q5GameRecord[][]> {
  const tasks: { cell: number; spec: Q5TaskSpec }[] = []
  items.forEach((item, cellIndex) => {
    const step = item.policy === "mcts-fullinfo" ? Math.min(CHUNK, item.n) : Math.max(CHUNK, 50)
    for (let off = 0; off < item.n; off += step) {
      tasks.push({
        cell: cellIndex,
        spec: {
          cellIndex,
          variantId: item.variantId,
          overrides: item.overrides,
          policy: item.policy,
          profile: item.profile,
          civA: item.civA,
          civB: item.civB,
          trackChoices: item.trackChoices,
          start: off,
          n: Math.min(step, item.n - off),
          seedBase: SEED_BASE,
        },
      })
    }
  })

  const parts: Q5GameRecord[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const t0 = Date.now()
  const workerCount = Math.max(1, Math.min(JOBS, tasks.length))
  const workerUrl = new URL("./lib/q5-worker.ts", import.meta.url)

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
          w.on("message", ({ index, games }: { index: number; games: Q5GameRecord[] }) => {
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

  const results: Q5GameRecord[][] = items.map(() => [])
  tasks.forEach((t, i) => results[t.cell].push(...parts[i]))
  return results
}

const pct = (count: number, total: number): string => `${total === 0 ? 0 : Math.round((100 * count) / total)}%`
const avg = (sum: number, total: number): string => (total === 0 ? "-" : (sum / total).toFixed(1))

function choiceStatsTable(title: string, games: readonly Q5GameRecord[]): string[] {
  const offered: Record<string, number> = {}
  const chosen: Record<string, number> = {}
  const chosenWins: Record<string, number> = {}
  for (const g of games) {
    for (const id of g.offeredIds) offered[id] = (offered[id] ?? 0) + 1
    for (const pick of g.picks) {
      chosen[pick.optionId] = (chosen[pick.optionId] ?? 0) + 1
      if (g.winner === `Winner${pick.player}`) {
        chosenWins[pick.optionId] = (chosenWins[pick.optionId] ?? 0) + 1
      }
    }
  }
  const ids = ["tribe_merchant", "tribe_scholars", "tribe_vanguard", "tribe_balanced", "tribe_expedition"].filter(
    (id) => (offered[id] ?? 0) > 0,
  )
  const lines = [
    `#### ${title}（対象 ${games.length} 局）`,
    "",
    "| 選択肢 ID | 提示回数 | 選択回数 | 選択率(選択/提示) | 選択側勝率 |",
    "|---|--:|--:|--:|--:|",
  ]
  for (const id of ids) {
    const o = offered[id] ?? 0
    const c = chosen[id] ?? 0
    const w = chosenWins[id] ?? 0
    lines.push(`| ${id} | ${o} | ${c} | ${pct(c, o)} | ${c === 0 ? "-" : pct(w, c)} (${w}/${c}) |`)
  }
  return lines
}

const isMctsMode = process.argv[2] === "--mcts"

if (isMctsMode) {
  const rawCivs = process.argv[3]
  if (!rawCivs) {
    console.error("使い方: --mcts <civ1,civ2> [mirrorN=100] [civN=50]")
    process.exit(2)
  }
  const selectedCivs = rawCivs.split(",").map((s) => s.trim()).filter(Boolean) as Q5CivName[]
  for (const civ of selectedCivs) {
    if (!Q5_CIV_NAMES.includes(civ)) {
      console.error(`未知の文明: ${civ}（有効: ${Q5_CIV_NAMES.join(", ")}）`)
      process.exit(2)
    }
  }
  const mirrorN = Number(process.argv[4] ?? 100)
  const civN = Number(process.argv[5] ?? 50)
  const items: CellItem[] = [
    { tag: "mirror", variantId: "tribe-3choice", overrides: TRIBE_3CHOICE, policy: "mcts-fullinfo", profile: "balanced", civA: "無印", civB: "無印", trackChoices: true, n: mirrorN },
    ...selectedCivs.flatMap((civ): CellItem[] => [
      { tag: "civ", variantId: "tribe-3choice", overrides: TRIBE_3CHOICE, policy: "mcts-fullinfo", profile: "balanced", civA: civ, civB: "無印", trackChoices: true, n: civN },
      { tag: "civ", variantId: "tribe-3choice", overrides: TRIBE_3CHOICE, policy: "mcts-fullinfo", profile: "balanced", civA: "無印", civB: civ, trackChoices: true, n: civN },
    ]),
  ]
  const t0 = Date.now()
  const results = await runParallel(items)

  console.log(`# Stage 2 Q5 MCTS ストレス検証（三択ミラー N=${mirrorN} ＋ 代表文明 N=${civN}/席）`)
  console.log("")
  console.log(`- 実行日時: ${new Date().toISOString()}`)
  console.log("- 情報前提: **全情報 MCTS（霧無視・EngineState 直接探索 / `infoRegime=full_info_ignores_fog`）** / `fogEnabled=true`")
  console.log(`- ベース: t8-tr80-exclCap-lockin-refund + tribe-3choice / 40 iter / rollout 48 / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`)
  console.log("")
  console.log("| 対戦 (A vs B) | 局数 | A勝率 | B勝率 | 分 | 完全決着 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T | 追加研究/局 |")
  console.log("|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|")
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
    const vp = by("WinnerA", "VpVictory") + by("WinnerB", "VpVictory")
    const turns = games.reduce((s, g) => s + g.turns, 0)
    const res = games.reduce((s, g) => s + g.researchCount, 0)
    console.log(
      `| ${item.civA} vs ${item.civB} | ${n} | ${pct(aWin, n)} (${aWin}) | ${pct(bWin, n)} (${bWin}) | ${draw} | ${pct(cap + sci + econ, n)} | ${pct(cap, n)} (${by("WinnerA", "CapitalFall")}/${by("WinnerB", "CapitalFall")}) | ${pct(sci, n)} (${by("WinnerA", "ScienceVictory")}/${by("WinnerB", "ScienceVictory")}) | ${pct(econ, n)} (${by("WinnerA", "EconomicVictory")}/${by("WinnerB", "EconomicVictory")}) | ${pct(vp, n)} (${by("WinnerA", "VpVictory")}/${by("WinnerB", "VpVictory")}) | ${avg(turns, n)} | ${avg(res, n)} |`,
    )
  })
  console.log("")
  for (const line of choiceStatsTable("MCTS 三択選択統計（全対局合算）", results.flat())) console.log(line)
  console.log("")
  console.log("### 文明 vs 無印 座席平均（MCTS 基準・無印ミラー A 勝率と比較）")
  console.log("")
  console.log("| 文明 | A席(対無印) | B席(対無印) | 座席平均勝率 | 無印の勝率差 |")
  console.log("|---|--:|--:|--:|--:|")
  const mirrorGames = results[0]
  const baseA = mirrorGames.filter((g) => g.winner === "WinnerA").length / mirrorN
  const baseB = mirrorGames.filter((g) => g.winner === "WinnerB").length / mirrorN
  const baseAvg = (baseA + baseB) / 2
  selectedCivs.forEach((civ, idx) => {
    const asA = results[1 + idx * 2]
    const asB = results[2 + idx * 2]
    const wA = asA.filter((g) => g.winner === "WinnerA").length / civN
    const wB = asB.filter((g) => g.winner === "WinnerB").length / civN
    const seatAvg = (wA + wB) / 2
    const delta = (seatAvg - baseAvg) * 100
    console.log(`| ${civ} | ${(100 * wA).toFixed(0)}% | ${(100 * wB).toFixed(0)}% | ${(100 * seatAvg).toFixed(0)}% | ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}pt |`)
  })
} else {
  const ruinsN = Number(process.argv[2] ?? 1000)
  const civN = Number(process.argv[3] ?? 500)
  const partA: CellItem[] = [
    { tag: "partA", variantId: "classic-1choice", overrides: CLASSIC_1CHOICE, policy: "noisy-heuristic", profile: "balanced", civA: "無印", civB: "無印", trackChoices: false, n: ruinsN },
    { tag: "partA", variantId: "classic-1choice", overrides: CLASSIC_1CHOICE, policy: "noisy-heuristic", profile: "mix", civA: "無印", civB: "無印", trackChoices: false, n: ruinsN },
    { tag: "partA", variantId: "tribe-3choice", overrides: TRIBE_3CHOICE, policy: "noisy-heuristic", profile: "balanced", civA: "無印", civB: "無印", trackChoices: true, n: ruinsN },
    { tag: "partA", variantId: "tribe-3choice", overrides: TRIBE_3CHOICE, policy: "noisy-heuristic", profile: "mix", civA: "無印", civB: "無印", trackChoices: true, n: ruinsN },
  ]
  const partB: CellItem[] = Q5_CIV_NAMES.flatMap((ca) =>
    Q5_CIV_NAMES.map(
      (cb): CellItem => ({
        tag: "partB",
        variantId: "tribe-3choice",
        overrides: TRIBE_3CHOICE,
        policy: "noisy-heuristic",
        profile: "balanced",
        civA: ca,
        civB: cb,
        trackChoices: false,
        n: civN,
      }),
    ),
  )
  const allItems = [...partA, ...partB]
  const t0 = Date.now()
  const results = await runParallel(allItems)

  console.log(`# Stage 1 Q5 計測結果: 三択報酬導入＆5 文明総当たり（noisy 霧あり）`)
  console.log("")
  console.log(`- 実行日時: ${new Date().toISOString()}`)
  console.log("- 情報前提: **観測のみ（霧あり遵守・非チート / `infoRegime=observation_only_fog_on`）** / `fogEnabled=true` / `noisy-heuristic` 同士")
  console.log(`- ベース条件: Q4 本命 t8-tr80-exclCap-lockin-refund（grid6x6_hex / move=3, atk=3, med=36, addRes=6→2, resSci=0, roundEndVictory=true, lockIn=true, refund=true） / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`)
  console.log("")
  console.log(`## Part A: 三択報酬の導入影響（N=${ruinsN}）`)
  console.log("")
  console.log("| 条件 | AI | A勝率 | 攻撃型勝率 | 完全決着 | 制覇 | 科学 | 経済 | VP | 分 | 平均T | 追加研究/局 |")
  console.log("|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|")
  partA.forEach((item, k) => {
    const games = results[k]
    const n = games.length
    const aWin = games.filter((g) => g.winner === "WinnerA").length
    const aggWin = games.filter((g) => g.aggSide !== null && g.winner === `Winner${g.aggSide}`).length
    const cap = games.filter((g) => g.reason === "CapitalFall").length
    const sci = games.filter((g) => g.reason === "ScienceVictory").length
    const econ = games.filter((g) => g.reason === "EconomicVictory").length
    const vp = games.filter((g) => g.reason === "VpVictory").length
    const draw = games.filter((g) => g.reason === "Draw").length
    const turns = games.reduce((s, g) => s + g.turns, 0)
    const res = games.reduce((s, g) => s + g.researchCount, 0)
    console.log(
      `| ${item.variantId} | ${item.profile} | ${pct(aWin, n)} | ${item.profile === "mix" ? pct(aggWin, n) : "–"} | ${pct(cap + sci + econ, n)} | ${pct(cap, n)} | ${pct(sci, n)} | ${pct(econ, n)} | ${pct(vp, n)} | ${pct(draw, n)} | ${avg(turns, n)} | ${avg(res, n)} |`,
    )
  })
  console.log("")
  for (const line of choiceStatsTable("三択選択統計 (tribe-3choice / balanced)", results[2])) console.log(line)
  console.log("")
  for (const line of choiceStatsTable("三択選択統計 (tribe-3choice / mix)", results[3])) console.log(line)

  console.log("")
  console.log(`## Part B: 勝ち筋特化型 5 文明総当たり（tribe-3choice / balanced / N=${civN}/組）`)
  console.log("")
  console.log(`| A＼B | ${Q5_CIV_NAMES.join(" | ")} |`)
  console.log(`|---|${Q5_CIV_NAMES.map(() => "--:").join("|")}|`)
  const aRate: Record<string, Record<string, number>> = {}
  const reasons: Record<string, Record<string, number>> = {}
  let idx = partA.length
  for (const ca of Q5_CIV_NAMES) {
    aRate[ca] = {}
    for (const cb of Q5_CIV_NAMES) {
      const games = results[idx++]
      const aWin = games.filter((g) => g.winner === "WinnerA").length
      aRate[ca][cb] = aWin / civN
      for (const g of games) {
        const w = g.winner === "WinnerA" ? ca : g.winner === "WinnerB" ? cb : null
        if (w) {
          reasons[w] ??= {}
          reasons[w][g.reason] = (reasons[w][g.reason] ?? 0) + 1
        }
      }
    }
    console.log(`| ${ca} | ${Q5_CIV_NAMES.map((cb) => `${(100 * aRate[ca][cb]).toFixed(0)}%`).join(" | ")} |`)
  }
  console.log("")
  console.log("| 文明 | A席平均 | B席平均 | 座席平均 | 55%以下 | 勝ち方内訳 |")
  console.log("|---|--:|--:|--:|---|---|")
  for (const c of Q5_CIV_NAMES) {
    const asA = Q5_CIV_NAMES.reduce((x, o) => x + aRate[c][o], 0) / Q5_CIV_NAMES.length
    const asB = Q5_CIV_NAMES.reduce((x, o) => x + (1 - aRate[o][c]), 0) / Q5_CIV_NAMES.length
    const seatAvg = (asA + asB) / 2
    const rs = reasons[c] ?? {}
    const tot = Object.values(rs).reduce((x, y) => x + y, 0)
    const breakdown = Object.entries(rs)
      .sort((x, y) => y[1] - x[1])
      .map(([r, cnt]) => `${r.replace("Victory", "")} ${((100 * cnt) / tot).toFixed(0)}%`)
      .join(" / ")
    console.log(`| ${c} | ${(100 * asA).toFixed(0)}% | ${(100 * asB).toFixed(0)}% | ${(100 * seatAvg).toFixed(0)}% | ${seatAvg <= 0.55 ? "OK" : "超過"} | ${breakdown} |`)
  }
}
