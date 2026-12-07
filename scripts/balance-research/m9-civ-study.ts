// M9 フェーズ 1: 勝ち筋直結・非累積・小規模 4 文明ボーナスの 2 段階検証スクリプト。
// 使い方:
//   Mode 1 (noisy 霧ありキャリブレーション): node scripts/balance-research/m9-civ-study.ts [pairN=500]
//   Mode 2 (5×5 総当たり noisy 霧あり):      node scripts/balance-research/m9-civ-study.ts --roundrobin <mil,econ,sci,mar> [cellN=400] [outName]
//   Mode 3 (全情報 MCTS):                   CHUNK=5 node scripts/balance-research/m9-civ-study.ts --mcts <mil,econ,sci,mar> [mirrorN=100] [civN=50]
//   Mode 4 (偵察3案比較 noisy 霧あり):      node scripts/balance-research/m9-civ-study.ts --scout [pairN=1000]
import { mkdirSync, writeFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { Worker } from "node:worker_threads"
import type { M9CivName, M9GameRecord, M9TaskSpec } from "./lib/m9-civ-worker.ts"
import { M9_CIV_NAMES } from "./lib/m9-civ-worker.ts"

const SEED_BASE = 20261207
const JOBS =
  Number.isInteger(Number(process.env.JOBS)) && Number(process.env.JOBS) >= 1
    ? Number(process.env.JOBS)
    : Math.max(1, availableParallelism() - 2)
const CHUNK = Number.isInteger(Number(process.env.CHUNK)) && Number(process.env.CHUNK) >= 1 ? Number(process.env.CHUNK) : 50

const RESULTS_DIR = new URL("./results/", import.meta.url)
mkdirSync(RESULTS_DIR, { recursive: true })

interface CellItem {
  readonly policy: "noisy-heuristic" | "mcts-fullinfo"
  readonly profile: "balanced" | "mix"
  readonly civA: M9CivName
  readonly civB: M9CivName
  readonly trackScoutMetrics?: boolean
  readonly n: number
}

async function runParallel(items: readonly CellItem[]): Promise<M9GameRecord[][]> {
  const tasks: { cell: number; spec: M9TaskSpec }[] = []
  items.forEach((item, cellIndex) => {
    const step = item.policy === "mcts-fullinfo" ? Math.min(CHUNK, item.n) : Math.max(CHUNK, 50)
    for (let off = 0; off < item.n; off += step) {
      tasks.push({
        cell: cellIndex,
        spec: {
          cellIndex,
          policy: item.policy,
          profile: item.profile,
          civA: item.civA,
          civB: item.civB,
          trackScoutMetrics: item.trackScoutMetrics,
          start: off,
          n: Math.min(step, item.n - off),
          seedBase: SEED_BASE,
        },
      })
    }
  })

  const parts: M9GameRecord[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const t0 = Date.now()
  const workerCount = Math.max(1, Math.min(JOBS, tasks.length))
  const workerUrl = new URL("./lib/m9-civ-worker.ts", import.meta.url)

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
          w.on("message", ({ index, games }: { index: number; games: M9GameRecord[] }) => {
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

  const results: M9GameRecord[][] = items.map(() => [])
  tasks.forEach((t, i) => results[t.cell].push(...parts[i]))
  return results
}

const pct = (count: number, total: number): string => `${total === 0 ? 0 : Math.round((100 * count) / total)}%`
const pct1 = (rate: number): string => `${(100 * rate).toFixed(1)}%`
const avg = (sum: number, total: number): string => (total === 0 ? "-" : (sum / total).toFixed(1))

function parseFourCivs(arg: string | undefined): M9CivName[] {
  if (!arg) {
    console.error("4 文明をカンマ区切りで指定してください（例: mil_combat,econ_d6,sci_d4,mar_nav）")
    process.exit(2)
  }
  const civs = arg.split(",").map((s) => s.trim()).filter(Boolean) as M9CivName[]
  if (civs.length !== 4) {
    console.error(`文明数は 4 つ必要です: ${civs.join(", ")}`)
    process.exit(2)
  }
  for (const c of civs) {
    if (!M9_CIV_NAMES.includes(c) || c === "none") {
      console.error(`不正な文明名: ${c}（候補: ${M9_CIV_NAMES.filter((x) => x !== "none").join(", ")}）`)
      process.exit(2)
    }
  }
  return civs
}

function summarizeCivWins(asA: readonly M9GameRecord[], asB: readonly M9GameRecord[]) {
  const wins = [
    ...asA.filter((g) => g.winner === "WinnerA"),
    ...asB.filter((g) => g.winner === "WinnerB"),
  ]
  const total = asA.length + asB.length
  const winA = asA.filter((g) => g.winner === "WinnerA").length / asA.length
  const winB = asB.filter((g) => g.winner === "WinnerB").length / asB.length
  const seatAvg = (winA + winB) / 2
  const countReason = (r: string) => wins.filter((g) => g.reason === r).length
  const cap = countReason("CapitalFall")
  const sci = countReason("ScienceVictory")
  const econ = countReason("EconomicVictory")
  const vp = countReason("VpVictory")
  const all = [...asA, ...asB]
  const decisive = all.filter((g) => g.reason === "CapitalFall" || g.reason === "ScienceVictory" || g.reason === "EconomicVictory").length
  const turns = all.reduce((s, g) => s + g.turns, 0)
  return {
    winA,
    winB,
    seatAvg,
    decisiveRate: decisive / total,
    avgTurns: turns / total,
    breakdown: wins.length === 0 ? "-" : `制覇 ${pct(cap, wins.length)} / 科学 ${pct(sci, wins.length)} / 経済 ${pct(econ, wins.length)} / VP ${pct(vp, wins.length)}`,
  }
}

const mode = process.argv[2]

if (mode === "--roundrobin") {
  const selected = parseFourCivs(process.argv[3])
  const roster: readonly M9CivName[] = ["none", ...selected]
  const cellN = Number(process.argv[4] ?? 400)
  const outFile = process.argv[5] ?? "m9-civ-roundrobin.md"
  const items: CellItem[] = roster.flatMap((ca) =>
    roster.map((cb): CellItem => ({ policy: "noisy-heuristic", profile: "balanced", civA: ca, civB: cb, n: cellN })),
  )
  const t0 = Date.now()
  const results = await runParallel(items)

  const lines: string[] = [
    `# Stage 1 M9 5文明総当たり（noisy 霧あり / N=${cellN}/組）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **観測のみ（霧あり遵守・非チート / `infoRegime=observation_only_fog_on`）** / `fogEnabled=true` / `noisy-heuristic (balanced)`",
    `- ベース条件: M8 本番既定（grid6x6_hex / DEFAULT_RULE_CONFIG） / シード基準: \`SEED_BASE=${SEED_BASE}\` / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    `- 選出文明: ${selected.join(", ")}`,
    "",
    `## 対戦勝率表（行=A / 列=B の A 勝率）`,
    "",
    `| A＼B | ${roster.join(" | ")} |`,
    `|---|${roster.map(() => "--:").join("|")}|`,
  ]
  const aRate: Record<string, Record<string, number>> = {}
  const reasons: Record<string, Record<string, number>> = {}
  let idx = 0
  for (const ca of roster) {
    aRate[ca] = {}
    for (const cb of roster) {
      const games = results[idx++]
      const aWin = games.filter((g) => g.winner === "WinnerA").length
      aRate[ca][cb] = aWin / cellN
      for (const g of games) {
        const w = g.winner === "WinnerA" ? ca : g.winner === "WinnerB" ? cb : null
        if (w) {
          reasons[w] ??= {}
          reasons[w][g.reason] = (reasons[w][g.reason] ?? 0) + 1
        }
      }
    }
    lines.push(`| ${ca} | ${roster.map((cb) => `${(100 * aRate[ca][cb]).toFixed(1)}%`).join(" | ")} |`)
  }
  lines.push("", "## 座席平均と勝ち筋内訳", "", "| 文明 | A席平均 | B席平均 | 座席平均 | 無印比 | 目標(±5pt以内) | 勝ち方内訳 |", "|---|--:|--:|--:|--:|---|---|")
  const baseAsA = roster.reduce((x, o) => x + aRate.none[o], 0) / roster.length
  const baseAsB = roster.reduce((x, o) => x + (1 - aRate[o].none), 0) / roster.length
  const baseAvg = (baseAsA + baseAsB) / 2
  for (const c of roster) {
    const asA = roster.reduce((x, o) => x + aRate[c][o], 0) / roster.length
    const asB = roster.reduce((x, o) => x + (1 - aRate[o][c]), 0) / roster.length
    const seatAvg = (asA + asB) / 2
    const delta = (seatAvg - baseAvg) * 100
    const okRange = Math.abs(delta) <= 5 ? "OK" : "超過"
    const rs = reasons[c] ?? {}
    const tot = Object.values(rs).reduce((x, y) => x + y, 0)
    const breakdown = Object.entries(rs)
      .sort((x, y) => y[1] - x[1])
      .map(([r, cnt]) => `${r.replace("Victory", "")} ${pct(cnt, tot)}`)
      .join(" / ")
    lines.push(
      `| ${c} | ${pct1(asA)} | ${pct1(asB)} | ${pct1(seatAvg)} | ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}pt | ${okRange} | ${breakdown} |`,
    )
  }
  const outPath = new URL(outFile, RESULTS_DIR)
  writeFileSync(outPath, `${lines.join("\n")}\n`, "utf8")
  console.log(lines.join("\n"))
} else if (mode === "--scout") {
  const pairN = Number(process.argv[3] ?? 1000)
  const mirrorN = pairN * 2
  const scoutCivs: readonly M9CivName[] = ["scout_step1", "scout_every_step", "scout_range2"]
  const items: CellItem[] = []
  for (const profile of ["balanced", "mix"] as const) {
    items.push({ policy: "noisy-heuristic", profile, civA: "none", civB: "none", trackScoutMetrics: true, n: mirrorN })
    for (const civ of scoutCivs) {
      items.push({ policy: "noisy-heuristic", profile, civA: civ, civB: "none", trackScoutMetrics: true, n: pairN })
      items.push({ policy: "noisy-heuristic", profile, civA: "none", civB: civ, trackScoutMetrics: true, n: pairN })
    }
  }
  const t0 = Date.now()
  const results = await runParallel(items)
  const lines: string[] = [
    `# Stage 1 M9 偵察・探索文明（霧視界 3 案）実測比較（noisy 霧あり / 対無印 N=${pairN}×先後=${pairN * 2}局）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **観測のみ（霧あり遵守・非チート / `infoRegime=observation_only_fog_on`）** / `fogEnabled=true` / `noisy-heuristic`",
    `- ベース条件: M8 本番既定（grid6x6_hex / DEFAULT_RULE_CONFIG） / シード基準: \`SEED_BASE=${SEED_BASE}\` / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "- 注記: 全情報 MCTS（`full_info_ignores_fog`）は霧を無視するため、霧系ボーナスは全情報下で原理的に +0.0pt（壊れリスク 0）。",
    "",
  ]
  const meanOf = (arr: readonly M9GameRecord[], pick: (g: M9GameRecord) => number): string =>
    arr.length === 0 ? "-" : (arr.reduce((s, g) => s + pick(g), 0) / arr.length).toFixed(2)
  let offset = 0
  for (const profile of ["balanced", "mix"] as const) {
    const mirror = results[offset++]
    const baseA = mirror.filter((g) => g.winner === "WinnerA").length / mirrorN
    const baseB = mirror.filter((g) => g.winner === "WinnerB").length / mirrorN
    const baseAvg = (baseA + baseB) / 2
    lines.push(
      `## profile=${profile}`,
      "",
      "| 文明 | A席(対無印) | B席(対無印) | 座席平均勝率 | 無印ミラー比 | 目標(±5pt) | 完全決着 | 平均T | 2T探索マス(自/相手) | 終局前探索マス(自/相手) | 平均探索遺跡(自/相手) | 勝ち方内訳(勝利時) |",
      "|---|--:|--:|--:|--:|---|--:|--:|--:|--:|--:|---|",
      `| none (mirror N=${mirrorN}) | ${pct1(baseA)} | ${pct1(baseB)} | ${pct1(baseAvg)} | 0.0pt | 基準 | ${pct(mirror.filter((g) => g.reason !== "VpVictory" && g.reason !== "Draw").length, mirrorN)} | ${avg(mirror.reduce((s, g) => s + g.turns, 0), mirrorN)} | ${meanOf(mirror, (g) => g.exploredT2A ?? 0)}/${meanOf(mirror, (g) => g.exploredT2B ?? 0)} | ${meanOf(mirror, (g) => g.exploredBeforeFinishA ?? 0)}/${meanOf(mirror, (g) => g.exploredBeforeFinishB ?? 0)} | ${meanOf(mirror, (g) => g.ruinsA ?? 0)}/${meanOf(mirror, (g) => g.ruinsB ?? 0)} | - |`,
    )
    for (const civ of scoutCivs) {
      const asA = results[offset++]
      const asB = results[offset++]
      const s = summarizeCivWins(asA, asB)
      const delta = (s.seatAvg - baseAvg) * 100
      const selfT2 = meanOf([...asA.map((g) => ({ v: g.exploredT2A ?? 0 })), ...asB.map((g) => ({ v: g.exploredT2B ?? 0 }))] as unknown as M9GameRecord[], (x) => (x as unknown as { v: number }).v)
      const foeT2 = meanOf([...asA.map((g) => ({ v: g.exploredT2B ?? 0 })), ...asB.map((g) => ({ v: g.exploredT2A ?? 0 }))] as unknown as M9GameRecord[], (x) => (x as unknown as { v: number }).v)
      const selfEnd = meanOf([...asA.map((g) => ({ v: g.exploredBeforeFinishA ?? 0 })), ...asB.map((g) => ({ v: g.exploredBeforeFinishB ?? 0 }))] as unknown as M9GameRecord[], (x) => (x as unknown as { v: number }).v)
      const foeEnd = meanOf([...asA.map((g) => ({ v: g.exploredBeforeFinishB ?? 0 })), ...asB.map((g) => ({ v: g.exploredBeforeFinishA ?? 0 }))] as unknown as M9GameRecord[], (x) => (x as unknown as { v: number }).v)
      const selfRuins = meanOf([...asA.map((g) => ({ v: g.ruinsA ?? 0 })), ...asB.map((g) => ({ v: g.ruinsB ?? 0 }))] as unknown as M9GameRecord[], (x) => (x as unknown as { v: number }).v)
      const foeRuins = meanOf([...asA.map((g) => ({ v: g.ruinsB ?? 0 })), ...asB.map((g) => ({ v: g.ruinsA ?? 0 }))] as unknown as M9GameRecord[], (x) => (x as unknown as { v: number }).v)
      lines.push(
        `| ${civ} | ${pct1(s.winA)} | ${pct1(s.winB)} | ${pct1(s.seatAvg)} | ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}pt | ${Math.abs(delta) <= 5 ? "OK" : "超過"} | ${pct1(s.decisiveRate)} | ${s.avgTurns.toFixed(1)} | ${selfT2}/${foeT2} | ${selfEnd}/${foeEnd} | ${selfRuins}/${foeRuins} | ${s.breakdown} |`,
      )
    }
    lines.push("")
  }
  const outPath = new URL("m9-scout-study.md", RESULTS_DIR)
  writeFileSync(outPath, `${lines.join("\n")}\n`, "utf8")
  console.log(lines.join("\n"))
} else if (mode === "--mcts") {
  const selected = parseFourCivs(process.argv[3])
  const mirrorN = Number(process.argv[4] ?? 100)
  const civN = Number(process.argv[5] ?? 50)
  const items: CellItem[] = [
    { policy: "mcts-fullinfo", profile: "balanced", civA: "none", civB: "none", n: mirrorN },
    ...selected.flatMap((civ): CellItem[] => [
      { policy: "mcts-fullinfo", profile: "balanced", civA: civ, civB: "none", n: civN },
      { policy: "mcts-fullinfo", profile: "balanced", civA: "none", civB: civ, n: civN },
    ]),
  ]
  const t0 = Date.now()
  const results = await runParallel(items)
  const lines: string[] = [
    `# Stage 2 M9 4文明 MCTS ストレス検証（無印ミラー N=${mirrorN} ＋ 代表4文明 vs 無印 N=${civN}/席）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **全情報 MCTS（霧無視・EngineState 直接探索 / `infoRegime=full_info_ignores_fog`）** / `fogEnabled=true`",
    `- ベース条件: M8 本番既定（grid6x6_hex / DEFAULT_RULE_CONFIG） / 40 iter / rollout 48 / シード基準: \`SEED_BASE=${SEED_BASE}\` / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
    "| 対戦 (A vs B) | 局数 | A勝率 | B勝率 | 分 | 完全決着 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T | 追加研究/局 |",
    "|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ]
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
    lines.push(
      `| ${item.civA} vs ${item.civB} | ${n} | ${pct(aWin, n)} (${aWin}) | ${pct(bWin, n)} (${bWin}) | ${draw} | ${pct(cap + sci + econ, n)} | ${pct(cap, n)} (${by("WinnerA", "CapitalFall")}/${by("WinnerB", "CapitalFall")}) | ${pct(sci, n)} (${by("WinnerA", "ScienceVictory")}/${by("WinnerB", "ScienceVictory")}) | ${pct(econ, n)} (${by("WinnerA", "EconomicVictory")}/${by("WinnerB", "EconomicVictory")}) | ${pct(vp, n)} (${by("WinnerA", "VpVictory")}/${by("WinnerB", "VpVictory")}) | ${avg(turns, n)} | ${avg(res, n)} |`,
    )
  })
  const mirrorGames = results[0]
  const baseA = mirrorGames.filter((g) => g.winner === "WinnerA").length / mirrorN
  const baseB = mirrorGames.filter((g) => g.winner === "WinnerB").length / mirrorN
  const baseAvg = (baseA + baseB) / 2
  lines.push("", "### 文明 vs 無印 座席平均（MCTS 基準）", "", "| 文明 | A席(対無印) | B席(対無印) | 座席平均勝率 | 無印ミラー比 | 目標(±5pt以内) | 勝ち方内訳(勝利時) |", "|---|--:|--:|--:|--:|---|---|")
  lines.push(`| none (mirror) | ${pct1(baseA)} | ${pct1(baseB)} | ${pct1(baseAvg)} | 0.0pt | 基準 | - |`)
  selected.forEach((civ, idx) => {
    const s = summarizeCivWins(results[1 + idx * 2], results[2 + idx * 2])
    const delta = (s.seatAvg - baseAvg) * 100
    lines.push(
      `| ${civ} | ${pct1(s.winA)} | ${pct1(s.winB)} | ${pct1(s.seatAvg)} | ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}pt | ${Math.abs(delta) <= 5 ? "OK" : "超過"} | ${s.breakdown} |`,
    )
  })
  const outPath = new URL("m9-civ-mcts.md", RESULTS_DIR)
  writeFileSync(outPath, `${lines.join("\n")}\n`, "utf8")
  console.log(lines.join("\n"))
} else {
  const pairN = Number(process.argv[2] ?? 500)
  const mirrorN = pairN * 2
  const candidates = M9_CIV_NAMES.filter((c) => c !== "none")
  const items: CellItem[] = []
  for (const profile of ["balanced", "mix"] as const) {
    items.push({ policy: "noisy-heuristic", profile, civA: "none", civB: "none", n: mirrorN })
    for (const civ of candidates) {
      items.push({ policy: "noisy-heuristic", profile, civA: civ, civB: "none", n: pairN })
      items.push({ policy: "noisy-heuristic", profile, civA: "none", civB: civ, n: pairN })
    }
  }
  const t0 = Date.now()
  const results = await runParallel(items)
  const lines: string[] = [
    `# Stage 1 M9 文明ボーナス キャリブレーション（noisy 霧あり / 対無印 N=${pairN}×先後=${pairN * 2}局）`,
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    "- 情報前提: **観測のみ（霧あり遵守・非チート / `infoRegime=observation_only_fog_on`）** / `fogEnabled=true` / `noisy-heuristic`",
    `- ベース条件: M8 本番既定（grid6x6_hex / DEFAULT_RULE_CONFIG） / シード基準: \`SEED_BASE=${SEED_BASE}\` / 所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`,
    "",
  ]
  let offset = 0
  for (const profile of ["balanced", "mix"] as const) {
    const mirror = results[offset++]
    const baseA = mirror.filter((g) => g.winner === "WinnerA").length / mirrorN
    const baseB = mirror.filter((g) => g.winner === "WinnerB").length / mirrorN
    const baseAvg = (baseA + baseB) / 2
    lines.push(
      `## profile=${profile}`,
      "",
      "| 文明 | A席(対無印) | B席(対無印) | 座席平均勝率 | 無印ミラー比 | 目標(±5pt) | 完全決着 | 平均T | 勝ち方内訳(勝利時) |",
      "|---|--:|--:|--:|--:|---|--:|--:|---|",
      `| none (mirror N=${mirrorN}) | ${pct1(baseA)} | ${pct1(baseB)} | ${pct1(baseAvg)} | 0.0pt | 基準 | ${pct(mirror.filter((g) => g.reason !== "VpVictory" && g.reason !== "Draw").length, mirrorN)} | ${avg(mirror.reduce((s, g) => s + g.turns, 0), mirrorN)} | - |`,
    )
    for (const civ of candidates) {
      const asA = results[offset++]
      const asB = results[offset++]
      const s = summarizeCivWins(asA, asB)
      const delta = (s.seatAvg - baseAvg) * 100
      lines.push(
        `| ${civ} | ${pct1(s.winA)} | ${pct1(s.winB)} | ${pct1(s.seatAvg)} | ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}pt | ${Math.abs(delta) <= 5 ? "OK" : "超過"} | ${pct1(s.decisiveRate)} | ${s.avgTurns.toFixed(1)} | ${s.breakdown} |`,
      )
    }
    lines.push("")
  }
  const outPath = new URL("m9-civ-calibration.md", RESULTS_DIR)
  writeFileSync(outPath, `${lines.join("\n")}\n`, "utf8")
  console.log(lines.join("\n"))
}
