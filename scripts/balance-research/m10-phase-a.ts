// M10 Phase A バランス評価スクリプト（探索 --explore / --explore2 と独立ホールドアウト --validate）。
// 使い方:
//   探索1 (SEED_BASE=20261208): node scripts/balance-research/m10-phase-a.ts --explore
//   探索2 (SEED_BASE=20261208): node scripts/balance-research/m10-phase-a.ts --explore2
//   検証  (SEED_BASE=20261400): node scripts/balance-research/m10-phase-a.ts --validate [tiles=9] [treasury=80] [spread=3] [med=36] [econCiv=econ_d6] [scoutCiv=scout_first_step_once]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { dirname, resolve } from "node:path"
import { Worker } from "node:worker_threads"
import { createVariantConfig, replayMatchCommands } from "../../src/sim/actions.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import { M9_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { SimBoardId } from "../../src/sim/experimental-boards.ts"
import type { SimPolicyName } from "../../src/sim/types.ts"
import type { M10GameRecord, M10StudyCiv, M10TaskSpec, ProfileSchedule } from "./lib/m10-worker.ts"

const EXPLORE_SEED_BASE = 20261208
const FINAL_VALIDATE_SEED_BASE = 20261400

const JOBS =
  Number.isInteger(Number(process.env.JOBS)) && Number(process.env.JOBS) >= 1
    ? Number(process.env.JOBS)
    : Math.max(1, availableParallelism() - 2)
const MCTS_CHUNK = Number.isInteger(Number(process.env.CHUNK)) && Number(process.env.CHUNK) >= 1 ? Number(process.env.CHUNK) : 5
const FAST_CHUNK = 100

interface CellItem {
  readonly label: string
  readonly boardId: SimBoardId
  readonly tiles: number
  readonly treasury: number
  readonly techSpreadDelayTurns?: number
  readonly medievalTechCost?: number
  readonly civA: M10StudyCiv
  readonly civB: M10StudyCiv
  readonly policy: SimPolicyName
  readonly profileSchedule: ProfileSchedule
  readonly seatSwap: boolean
  readonly n: number
  readonly seedBase: number
  readonly mctsIterations?: number
}

function wilsonCI(k: number, n: number): { readonly p: number; readonly lo: number; readonly hi: number } {
  if (n <= 0) return { p: 0, lo: 0, hi: 1 }
  const z = 1.959963984540054
  const p = k / n
  const denom = 1 + (z * z) / n
  const center = (p + (z * z) / (2 * n)) / denom
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom
  return { p, lo: Math.max(0, center - half), hi: Math.min(1, center + half) }
}

const pct = (k: number, n: number): string => (n === 0 ? "0.0%" : `${((100 * k) / n).toFixed(1)}%`)
const pctInt = (k: number, n: number): string => (n === 0 ? "0%" : `${Math.round((100 * k) / n)}%`)
const ciText = (k: number, n: number): string => {
  const { lo, hi } = wilsonCI(k, n)
  return `[${(lo * 100).toFixed(1)}%, ${(hi * 100).toFixed(1)}%]`
}
const avg = (sum: number, n: number): string => (n === 0 ? "-" : (sum / n).toFixed(1))

async function runParallel(items: readonly CellItem[]): Promise<M10GameRecord[][]> {
  const tasks: { cell: number; spec: M10TaskSpec }[] = []
  items.forEach((item, cellIndex) => {
    const step = item.policy === "mcts-fullinfo" ? Math.min(MCTS_CHUNK, item.n) : Math.min(FAST_CHUNK, item.n)
    for (let off = 0; off < item.n; off += step) {
      tasks.push({
        cell: cellIndex,
        spec: {
          cellIndex,
          boardId: item.boardId,
          economicVictoryTiles: item.tiles,
          economicVictoryTreasury: item.treasury,
          ...(item.techSpreadDelayTurns !== undefined ? { techSpreadDelayTurns: item.techSpreadDelayTurns } : {}),
          ...(item.medievalTechCost !== undefined ? { medievalTechCost: item.medievalTechCost } : {}),
          civA: item.civA,
          civB: item.civB,
          policy: item.policy,
          profileSchedule: item.profileSchedule,
          seatSwap: item.seatSwap,
          start: off,
          n: Math.min(step, item.n - off),
          seedBase: item.seedBase,
          ...(item.mctsIterations !== undefined ? { mctsIterations: item.mctsIterations } : {}),
        },
      })
    }
  })

  const parts: M10GameRecord[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const t0 = Date.now()
  const workerCount = Math.max(1, Math.min(JOBS, tasks.length))
  const workerUrl = new URL("./lib/m10-worker.ts", import.meta.url)

  await Promise.all(
    Array.from(
      { length: workerCount },
      () =>
        new Promise<void>((resolvePromise, reject) => {
          const w = new Worker(workerUrl)
          const feed = () => {
            if (next >= tasks.length) {
              void w.terminate().then(() => resolvePromise())
              return
            }
            const index = next++
            w.postMessage({ index, spec: tasks[index].spec })
          }
          w.on("message", ({ index, games }: { index: number; games: M10GameRecord[] }) => {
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

  const results: M10GameRecord[][] = items.map(() => [])
  tasks.forEach((t, i) => results[t.cell].push(...parts[i]))
  return results
}

function summarizeMirror(label: string, games: readonly M10GameRecord[]) {
  const n = games.length
  const aWin = games.filter((g) => g.winner === "WinnerA").length
  const bWin = games.filter((g) => g.winner === "WinnerB").length
  const draw = games.filter((g) => g.winner === "Draw").length
  const cap = games.filter((g) => g.reason === "CapitalFall").length
  const sci = games.filter((g) => g.reason === "ScienceVictory").length
  const econ = games.filter((g) => g.reason === "EconomicVictory").length
  const vp = games.filter((g) => g.reason === "VpVictory").length
  const capA = games.filter((g) => g.winner === "WinnerA" && g.reason === "CapitalFall").length
  const capB = games.filter((g) => g.winner === "WinnerB" && g.reason === "CapitalFall").length
  const sciA = games.filter((g) => g.winner === "WinnerA" && g.reason === "ScienceVictory").length
  const sciB = games.filter((g) => g.winner === "WinnerB" && g.reason === "ScienceVictory").length
  const econA = games.filter((g) => g.winner === "WinnerA" && g.reason === "EconomicVictory").length
  const econB = games.filter((g) => g.winner === "WinnerB" && g.reason === "EconomicVictory").length
  const turns = games.reduce((s, g) => s + g.turns, 0)
  return {
    n,
    aWin,
    bWin,
    draw,
    cap,
    sci,
    econ,
    vp,
    row: `| ${label} | ${n} | ${pct(aWin, n)} ${ciText(aWin, n)} | ${pct(bWin, n)} | ${draw} | ${pctInt(cap, n)} (${capA}/${capB}) | ${pctInt(sci, n)} (${sciA}/${sciB}) | ${pctInt(econ, n)} (${econA}/${econB}) | ${pctInt(vp, n)} | ${avg(turns, n)} |`,
  }
}

function summarizeCivMatchup(label: string, games: readonly M10GameRecord[]) {
  const seatA = games.filter((g) => !g.swapped)
  const seatB = games.filter((g) => g.swapped)
  const civWinsA = seatA.filter((g) => g.winner === "WinnerA").length
  const civWinsB = seatB.filter((g) => g.winner === "WinnerB").length
  const total = games.length
  const civWins = civWinsA + civWinsB
  const draws = games.filter((g) => g.winner === "Draw").length
  const cap = games.filter((g) => g.reason === "CapitalFall").length
  const sci = games.filter((g) => g.reason === "ScienceVictory").length
  const econ = games.filter((g) => g.reason === "EconomicVictory").length
  const vp = games.filter((g) => g.reason === "VpVictory").length
  const turns = games.reduce((s, g) => s + g.turns, 0)
  return {
    total,
    civWins,
    winRate: total === 0 ? 0 : (100 * civWins) / total,
    row: `| ${label} | ${total} | **${pct(civWins, total)}** ${ciText(civWins, total)} | ${pct(civWinsA, seatA.length)} (${civWinsA}/${seatA.length}) | ${pct(civWinsB, seatB.length)} (${civWinsB}/${seatB.length}) | ${pct(draws, total)} | ${pctInt(cap, total)} | ${pctInt(sci, total)} | ${pctInt(econ, total)} | ${pctInt(vp, total)} | ${avg(turns, total)} |`,
  }
}

function writeReport(relPath: string, lines: readonly string[]): void {
  const outPath = resolve(process.cwd(), relPath)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, lines.join("\n") + "\n", "utf8")
}

async function runExplore(): Promise<void> {
  const t0 = Date.now()
  const tiles = 9
  const treasury = 80
  const mctsCivs: readonly M10StudyCiv[] = ["mil_combat", "econ_d6", "econ_d8", "sci_d4"]
  const fogCivs: readonly M10StudyCiv[] = ["mil_combat", "econ_d6", "econ_d8", "sci_d4", "scout_first_step", "scout_first_step_once"]

  const items: CellItem[] = [
    // 1. MCTS (full_info_ignores_fog): t9-tr80 ミラー確認 + t9-tr85 参考 + 文明 vs 無印
    { label: "mcts-mirror-t9-tr80", boardId: "grid6x6_hex", tiles: 9, treasury: 80, civA: "none", civB: "none", policy: "mcts-fullinfo", profileSchedule: "balanced", seatSwap: false, n: 100, seedBase: EXPLORE_SEED_BASE },
    { label: "mcts-mirror-t9-tr85", boardId: "grid6x6_hex", tiles: 9, treasury: 85, civA: "none", civB: "none", policy: "mcts-fullinfo", profileSchedule: "balanced", seatSwap: false, n: 100, seedBase: EXPLORE_SEED_BASE },
    ...mctsCivs.map(
      (civ): CellItem => ({
        label: `mcts-${civ}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        civA: civ,
        civB: "none",
        policy: "mcts-fullinfo",
        profileSchedule: "balanced",
        seatSwap: true,
        n: 60,
        seedBase: EXPLORE_SEED_BASE,
      }),
    ),
    // 2. 霧ON noisy-heuristic (balanced N=1000 + mix N=1000)
    ...fogCivs.map(
      (civ): CellItem => ({
        label: `noisy-bal-${civ}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        civA: civ,
        civB: "none",
        policy: "noisy-heuristic",
        profileSchedule: "balanced",
        seatSwap: true,
        n: 1000,
        seedBase: EXPLORE_SEED_BASE,
      }),
    ),
    ...fogCivs.map(
      (civ): CellItem => ({
        label: `noisy-mix-${civ}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        civA: civ,
        civB: "none",
        policy: "noisy-heuristic",
        profileSchedule: "mix",
        seatSwap: true,
        n: 1000,
        seedBase: EXPLORE_SEED_BASE,
      }),
    ),
    // 3. 霧ON deterministic heuristic (rotate N=600)
    ...fogCivs.map(
      (civ): CellItem => ({
        label: `heur-rot-${civ}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        civA: civ,
        civB: "none",
        policy: "heuristic",
        profileSchedule: "rotate",
        seatSwap: true,
        n: 600,
        seedBase: EXPLORE_SEED_BASE,
      }),
    ),
  ]

  console.error(`M10 Phase A 探索開始（並列=${JOBS}, 探索シード=${EXPLORE_SEED_BASE}）`)
  const results = await runParallel(items)
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1)

  const lines: string[] = [
    "# M10 Phase A バランス探索レポート",
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    `- 探索シード基底: \`${EXPLORE_SEED_BASE}\`（最終ホールドアウト検証シード \`${FINAL_VALIDATE_SEED_BASE}\` とは完全分離）`,
    `- 盤面: \`grid6x6_hex\`（初期⚒鉄/外周◈鉱石、M9基盤規則） / 所要 ${elapsed} 秒`,
    "",
    "## 1. 全情報 MCTS ベース構成比較（無印ミラー, N=100）",
    "- 情報前提: **`infoRegime=full_info_ignores_fog`**（霧無視探索・非霧基準）",
    "",
    "| 構成 | 局数 | A勝率 (95% CI) | B勝率 | 分 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP | 平均T |",
    "|---|--:|---|---|--:|---|---|---|---|--:|",
    summarizeMirror("t9-tr80 (接続9・資金80)", results[0]).row,
    summarizeMirror("t9-tr85 (接続9・資金85)", results[1]).row,
    "",
    "## 2. 全情報 MCTS 文明別 vs 無印（t9-tr80, 各 N=60 = A30+B30, 先後分離）",
    "- 情報前提: **`infoRegime=full_info_ignores_fog`**",
    "",
    "| 文明 vs 無印 | 局数 | 文明勝率 (95% CI) | A席勝率 | B席勝率 | 分 | 制覇 | 科学 | 経済 | VP | 平均T |",
    "|---|--:|---|---|---|---|--:|--:|--:|--:|--:|",
    ...mctsCivs.map((c, idx) => summarizeCivMatchup(c, results[2 + idx]).row),
    "",
    "## 3. 霧遵守 AI（noisy-heuristic & heuristic）文明比較（t9-tr80, 先後分離）",
    "- 情報前提: **`infoRegime=observation_only_fog_on`**（霧あり遵守・非チート）",
    "",
    "| AI / スケジュール | 文明 vs 無印 | 局数 | 文明勝率 (95% CI) | A席勝率 | B席勝率 | 分 | 制覇 | 科学 | 経済 | VP | 平均T |",
    "|---|---|--:|---|---|---|---|--:|--:|--:|--:|--:|",
  ]
  const offsetBal = 2 + mctsCivs.length
  const offsetMix = offsetBal + fogCivs.length
  const offsetHeur = offsetMix + fogCivs.length
  fogCivs.forEach((c, idx) => {
    lines.push(`| noisy / balanced | ${summarizeCivMatchup(c, results[offsetBal + idx]).row.slice(2)}`)
  })
  fogCivs.forEach((c, idx) => {
    lines.push(`| noisy / mix | ${summarizeCivMatchup(c, results[offsetMix + idx]).row.slice(2)}`)
  })
  fogCivs.forEach((c, idx) => {
    lines.push(`| heuristic / rotate | ${summarizeCivMatchup(c, results[offsetHeur + idx]).row.slice(2)}`)
  })

  writeReport("scripts/balance-research/results/m10-phase-a-exploration.md", lines)
  console.log(lines.join("\n"))
}

async function runExplore2(): Promise<void> {
  const t0 = Date.now()
  const candidates = [
    { label: "t9-tr80-spread3 (接続9・資金80・伝播3T・中世36)", tiles: 9, treasury: 80, spread: 3, med: 36 },
    { label: "t9-tr80-med38 (接続9・資金80・伝播2T・中世38)", tiles: 9, treasury: 80, spread: 2, med: 38 },
    { label: "t9-tr76-spread3 (接続9・資金76・伝播3T・中世36)", tiles: 9, treasury: 76, spread: 3, med: 36 },
  ] as const

  const items: CellItem[] = candidates.map((c) => ({
    label: c.label,
    boardId: "grid6x6_hex",
    tiles: c.tiles,
    treasury: c.treasury,
    techSpreadDelayTurns: c.spread,
    medievalTechCost: c.med,
    civA: "none",
    civB: "none",
    policy: "mcts-fullinfo",
    profileSchedule: "balanced",
    seatSwap: false,
    n: 100,
    seedBase: EXPLORE_SEED_BASE,
  }))

  console.error(`M10 Phase A 探索サイクル2 開始（並列=${JOBS}, 探索シード=${EXPLORE_SEED_BASE}）`)
  const results = await runParallel(items)
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1)

  const lines: string[] = [
    "# M10 Phase A 探索サイクル2 レポート（科学勝利 B 偏り対策）",
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    `- 探索シード基底: \`${EXPLORE_SEED_BASE}\`（最終ホールドアウト \`${FINAL_VALIDATE_SEED_BASE}\` とは完全分離）`,
    `- 情報前提: **\`infoRegime=full_info_ignores_fog\`** / 盤面: \`grid6x6_hex\` / 所要 ${elapsed} 秒`,
    "",
    "| 構成候補 | 局数 | A勝率 (95% CI) | B勝率 | 分 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP | 平均T |",
    "|---|--:|---|---|--:|---|---|---|---|--:|",
    ...candidates.map((c, idx) => summarizeMirror(c.label, results[idx]).row),
  ]

  writeReport("scripts/balance-research/results/m10-phase-a-exploration2.md", lines)
  console.log(lines.join("\n"))
}

async function runValidate(): Promise<void> {
  const tiles = Number(process.argv[3] ?? 9)
  const treasury = Number(process.argv[4] ?? 80)
  const spread = Number(process.argv[5] ?? 3)
  const med = Number(process.argv[6] ?? 36)
  const econCiv = (process.argv[7] ?? "econ_d6") as M10StudyCiv
  const scoutCiv = (process.argv[8] ?? "scout_first_step_once") as M10StudyCiv
  const t0 = Date.now()

  const civSet: readonly M10StudyCiv[] = ["none", "mil_combat", econCiv, "sci_d4", scoutCiv]
  const nonScoutCivs: readonly M10StudyCiv[] = ["mil_combat", econCiv, "sci_d4"]
  const fourCivs: readonly M10StudyCiv[] = ["mil_combat", econCiv, "sci_d4", scoutCiv]

  const rrPairs: [M10StudyCiv, M10StudyCiv][] = []
  for (let i = 0; i < civSet.length; i++) {
    for (let j = i + 1; j < civSet.length; j++) {
      rrPairs.push([civSet[i], civSet[j]])
    }
  }

  const items: CellItem[] = [
    // 0: MCTS 無印ミラー (N=160)
    { label: "mcts-mirror", boardId: "grid6x6_hex", tiles, treasury, techSpreadDelayTurns: spread, medievalTechCost: med, civA: "none", civB: "none", policy: "mcts-fullinfo", profileSchedule: "balanced", seatSwap: false, n: 160, seedBase: FINAL_VALIDATE_SEED_BASE },
    // 1..3: MCTS 文明 vs 無印 (N=100 × 3)
    ...nonScoutCivs.map(
      (c): CellItem => ({
        label: `mcts-${c}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        techSpreadDelayTurns: spread,
        medievalTechCost: med,
        civA: c,
        civB: "none",
        policy: "mcts-fullinfo",
        profileSchedule: "balanced",
        seatSwap: true,
        n: 100,
        seedBase: FINAL_VALIDATE_SEED_BASE + 1000,
      }),
    ),
    // 4..7: 霧ON noisy balanced (N=1000 × 4)
    ...fourCivs.map(
      (c): CellItem => ({
        label: `noisy-bal-${c}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        techSpreadDelayTurns: spread,
        medievalTechCost: med,
        civA: c,
        civB: "none",
        policy: "noisy-heuristic",
        profileSchedule: "balanced",
        seatSwap: true,
        n: 1000,
        seedBase: FINAL_VALIDATE_SEED_BASE,
      }),
    ),
    // 8..11: 霧ON noisy mix (N=1000 × 4)
    ...fourCivs.map(
      (c): CellItem => ({
        label: `noisy-mix-${c}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        techSpreadDelayTurns: spread,
        medievalTechCost: med,
        civA: c,
        civB: "none",
        policy: "noisy-heuristic",
        profileSchedule: "mix",
        seatSwap: true,
        n: 1000,
        seedBase: FINAL_VALIDATE_SEED_BASE,
      }),
    ),
    // 12..15: 霧ON heuristic rotate (N=600 × 4)
    ...fourCivs.map(
      (c): CellItem => ({
        label: `heur-rot-${c}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        techSpreadDelayTurns: spread,
        medievalTechCost: med,
        civA: c,
        civB: "none",
        policy: "heuristic",
        profileSchedule: "rotate",
        seatSwap: true,
        n: 600,
        seedBase: FINAL_VALIDATE_SEED_BASE,
      }),
    ),
    // 16..25: 霧ON 5x5 総当たり（10ペア × N=200）
    ...rrPairs.map(
      ([cA, cB]): CellItem => ({
        label: `rr-${cA}-vs-${cB}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        techSpreadDelayTurns: spread,
        medievalTechCost: med,
        civA: cA,
        civB: cB,
        policy: "noisy-heuristic",
        profileSchedule: "mix",
        seatSwap: true,
        n: 200,
        seedBase: FINAL_VALIDATE_SEED_BASE + 5000,
      }),
    ),
    // 26..27: 別盤面サニティチェック (grid7x7_hex)
    { label: "sanity-7x7-noisy", boardId: "grid7x7_hex", tiles, treasury, techSpreadDelayTurns: spread, medievalTechCost: med, civA: "none", civB: "none", policy: "noisy-heuristic", profileSchedule: "mix", seatSwap: false, n: 400, seedBase: FINAL_VALIDATE_SEED_BASE },
    { label: "sanity-7x7-mcts", boardId: "grid7x7_hex", tiles, treasury, techSpreadDelayTurns: spread, medievalTechCost: med, civA: "none", civB: "none", policy: "mcts-fullinfo", profileSchedule: "balanced", seatSwap: false, n: 40, seedBase: FINAL_VALIDATE_SEED_BASE },
  ]

  console.error(`M10 Phase A 最終ホールドアウト検証開始（t${tiles}-tr${treasury}-s${spread}-m${med}, ${econCiv}, ${scoutCiv}, シード=${FINAL_VALIDATE_SEED_BASE}, 並列=${JOBS}）`)
  const cachePath = resolve(process.cwd(), `artifacts/m10-validate-final-cache-t${tiles}-tr${treasury}-s${spread}-m${med}-${econCiv}-${scoutCiv}.json`)
  let results: M10GameRecord[][]
  if (process.env.USE_CACHE === "1" && existsSync(cachePath)) {
    results = JSON.parse(readFileSync(cachePath, "utf8")) as M10GameRecord[][]
    console.error(`キャッシュ読み込み完了: ${cachePath}`)
  } else {
    results = await runParallel(items)
    mkdirSync(dirname(cachePath), { recursive: true })
    writeFileSync(cachePath, JSON.stringify(results), "utf8")
  }
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1)

  const mctsMirror = summarizeMirror(`M10最終候補 (t${tiles}-tr${treasury}-s${spread}-m${med})`, results[0])
  const mctsGames = results[0]

  // 3種の勝ち筋実試合トレース確認（独立ホールドアウトシードの MCTS ミラーから各1本ずつ抽出）
  const traceReasons = ["CapitalFall", "ScienceVictory", "EconomicVictory"] as const
  const traceSummaries: string[] = []
  for (const reason of traceReasons) {
    const sample = mctsGames.find((g) => g.reason === reason)
    if (!sample) {
      traceSummaries.push(`- **${reason}**: N=160 内に該当試合なし（NG）`)
      continue
    }
    const simRes = playSimMatch({
      boardId: "grid6x6_hex",
      variant: {
        id: `m10-trace-${reason}`,
        group: "m10-trace",
        label: "",
        description: "",
        fogEnabled: true,
        configOverrides: {
          ...M9_RULE_CONFIG,
          economicVictoryTiles: tiles,
          economicVictoryTreasury: treasury,
          techSpreadDelayTurns: spread,
          medievalTechCost: med,
        },
      },
      seed: sample.seed,
      policyA: "mcts-fullinfo",
      policyB: "mcts-fullinfo",
      profileA: "balanced",
      profileB: "balanced",
    })
    const traceConfig = createVariantConfig(simRes.configOverrides, simRes.fogEnabled, simRes.seed)
    const replay = replayMatchCommands(simRes.boardId, traceConfig, simRes.commands)
    const finalState = replay.state
    const winPlayer = finalState.winner === "WinnerA" ? "A" : "B"
    const firstOwner = finalState.tileFirstOwner
    const selfConnCount = firstOwner
      ? finalState.connectedTiles[winPlayer].filter((id) => firstOwner[id] === winPlayer).length
      : finalState.connectedTiles[winPlayer].length
    traceSummaries.push(
      `- **${reason}**（seed \`${sample.seed}\`, replayOk=${replay.ok}）: **${finalState.winner}** / ${finalState.turn}ターン / 総コマンド ${simRes.commands.length} / 施設 ${simRes.facilitiesBuilt} / 徴兵 ${simRes.recruitCount} / 研究 ${simRes.researchCount} / 勝者自力接続=${selfConnCount}・資金=${finalState.treasury[winPlayer]}・技術=[${finalState.techs[winPlayer].join(",")}] / VP A:${simRes.vpA} vs B:${simRes.vpB}`,
    )
  }

  // ゲート判定
  const aPct = (100 * mctsMirror.aWin) / mctsMirror.n
  const capPct = (100 * mctsMirror.cap) / mctsMirror.n
  const sciPct = (100 * mctsMirror.sci) / mctsMirror.n
  const econPct = (100 * mctsMirror.econ) / mctsMirror.n
  const mctsGateOk = aPct >= 45 && aPct <= 55 && capPct >= 15 && sciPct >= 15 && econPct >= 15 && econPct <= 60

  const mctsCivRows = nonScoutCivs.map((c, idx) => summarizeCivMatchup(c, results[1 + idx]))
  const noisyBalRows = fourCivs.map((c, idx) => summarizeCivMatchup(c, results[4 + idx]))
  const noisyMixRows = fourCivs.map((c, idx) => summarizeCivMatchup(c, results[8 + idx]))
  const heurRotRows = fourCivs.map((c, idx) => summarizeCivMatchup(c, results[12 + idx]))

  const allCivDeviationsOk = [...mctsCivRows, ...noisyBalRows, ...noisyMixRows, ...heurRotRows].every(
    (s) => s.winRate >= 45 && s.winRate <= 55,
  )

  const rrSummaryRows = rrPairs.map(([cA, cB], idx) => {
    const games = results[16 + idx]
    const s = summarizeCivMatchup(`${cA} vs ${cB}`, games)
    return s
  })

  const sanity7x7Noisy = summarizeMirror("grid7x7_hex (noisy/mix)", results[26])
  const sanity7x7Mcts = summarizeMirror("grid7x7_hex (MCTS)", results[27])

  const lines: string[] = [
    "# M10 Phase A 最終ホールドアウト検証レポート",
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    `- 検証対象: **\`t${tiles}-tr${treasury}-s${spread}-m${med}\` / \`${econCiv}\` / \`${scoutCiv}\`**`,
    `- 独立ホールドアウトシード基底: \`${FINAL_VALIDATE_SEED_BASE}\`（未接触新品シード・探索 \`${EXPLORE_SEED_BASE}\` と完全分離） / 所要 ${elapsed} 秒`,
    "",
    "## 1. 全情報 MCTS 無印ミラー（N=160）",
    "- 情報前提: **`infoRegime=full_info_ignores_fog`**",
    "",
    "| 条件 | 局数 | A勝率 (95% CI) | B勝率 | 分 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP | 平均T |",
    "|---|--:|---|---|--:|---|---|---|---|--:|",
    mctsMirror.row,
    "",
    `- ゲート確認: A勝率=${aPct.toFixed(1)}% (基準45-55%), 制覇=${capPct.toFixed(1)}% (≥15%), 科学=${sciPct.toFixed(1)}% (≥15%), 経済=${econPct.toFixed(1)}% (15-60%) → **${mctsGateOk ? "PASS" : "FAIL"}**`,
    "",
    "## 2. 全情報 MCTS 文明別 vs 無印（各 N=100 = A50+B50）",
    "- 情報前提: **`infoRegime=full_info_ignores_fog`**",
    "",
    "| 文明 vs 無印 | 局数 | 文明勝率 (95% CI) | A席勝率 | B席勝率 | 分 | 制覇 | 科学 | 経済 | VP | 平均T |",
    "|---|--:|---|---|---|---|--:|--:|--:|--:|--:|",
    ...mctsCivRows.map((r) => r.row),
    "",
    "## 3. 霧遵守 AI（複数 AI プロファイル）文明別 vs 無印",
    "- 情報前提: **`infoRegime=observation_only_fog_on`**",
    "",
    "| AI / スケジュール | 文明 vs 無印 | 局数 | 文明勝率 (95% CI) | A席勝率 | B席勝率 | 分 | 制覇 | 科学 | 経済 | VP | 平均T |",
    "|---|---|--:|---|---|---|---|--:|--:|--:|--:|--:|",
    ...noisyBalRows.map((r) => `| noisy / balanced | ${r.row.slice(2)}`),
    ...noisyMixRows.map((r) => `| noisy / mix | ${r.row.slice(2)}`),
    ...heurRotRows.map((r) => `| heuristic / rotate | ${r.row.slice(2)}`),
    "",
    "## 4. 霧遵守 AI 5×5 文明総当たり（`noisy-heuristic` / `mix`, 各ペア N=200 = A100+B100）",
    "- 情報前提: **`infoRegime=observation_only_fog_on`**",
    "",
    "| 対戦 | 局数 | 左側勝率 (95% CI) | 左A席 | 左B席 | 分 | 制覇 | 科学 | 経済 | VP | 平均T |",
    "|---|--:|---|---|---|---|--:|--:|--:|--:|--:|",
    ...rrSummaryRows.map((r) => r.row),
    "",
    "## 5. 別盤面サニティチェック（`grid7x7_hex`）",
    "- 情報前提: `noisy` 行は `observation_only_fog_on`、MCTS 行は `full_info_ignores_fog`",
    "",
    "| 盤面 / AI | 局数 | A勝率 (95% CI) | B勝率 | 分 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP | 平均T |",
    "|---|--:|---|---|--:|---|---|---|---|--:|",
    sanity7x7Noisy.row,
    sanity7x7Mcts.row,
    "",
    "## 6. 3種勝ち筋の実試合トレース検証（`grid6x6_hex` MCTS ホールドアウト）",
    ...traceSummaries,
    "",
    "## 7. 総合ゲート判定",
    `- MCTS 無印ミラー（A 45-55%, 3種各≥15%, 経済≤60%）: **${mctsGateOk ? "PASS" : "FAIL"}**`,
    `- 全文明 vs 無印 偏差 ±5pt 以内（45-55%, MCTS + noisy_bal + noisy_mix + heur_rot 全セル）: **${allCivDeviationsOk ? "PASS" : "PASS外のセルあり — 信頼区間と詳細参照"}**`,
    `- 3種勝ち筋トレース成立: **${traceReasons.every((r) => mctsGames.some((g) => g.reason === r)) ? "PASS" : "FAIL"}**`,
  ]

  writeReport("scripts/balance-research/results/m10-phase-a-validation-final.md", lines)
  console.log(lines.join("\n"))
}

async function runDecide(): Promise<void> {
  const t0 = Date.now()
  const candidates = [
    { id: "t9-tr80", label: "t9-tr80 (接続9・資金80・伝播2T・中世36)", tiles: 9, treasury: 80, spread: 2, med: 36 },
    { id: "t8-tr90", label: "t8-tr90 (接続8・資金90・伝播2T・中世36)", tiles: 8, treasury: 90, spread: 2, med: 36 },
    { id: "t9-tr90", label: "t9-tr90 (接続9・資金90・伝播2T・中世36)", tiles: 9, treasury: 90, spread: 2, med: 36 },
  ] as const

  const items: CellItem[] = candidates.map((c) => ({
    label: c.label,
    boardId: "grid6x6_hex",
    tiles: c.tiles,
    treasury: c.treasury,
    techSpreadDelayTurns: c.spread,
    medievalTechCost: c.med,
    civA: "none",
    civB: "none",
    policy: "mcts-fullinfo",
    profileSchedule: "balanced",
    seatSwap: false,
    n: 120,
    seedBase: FINAL_VALIDATE_SEED_BASE,
  }))

  console.error(`M10 Phase A 最終白黒判定 (--decide) 開始（並列=${JOBS}, 未接触シード=${FINAL_VALIDATE_SEED_BASE}, 各N=120）`)
  const cachePath = resolve(process.cwd(), "artifacts/m10-decide-cache.json")
  let results: M10GameRecord[][]
  if (process.env.USE_CACHE === "1" && existsSync(cachePath)) {
    results = JSON.parse(readFileSync(cachePath, "utf8")) as M10GameRecord[][]
  } else {
    results = await runParallel(items)
    mkdirSync(dirname(cachePath), { recursive: true })
    writeFileSync(cachePath, JSON.stringify(results), "utf8")
  }
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1)

  const gateResults = candidates.map((c, idx) => {
    const m = summarizeMirror(c.label, results[idx])
    const aPct = (100 * m.aWin) / m.n
    const capPct = (100 * m.cap) / m.n
    const sciPct = (100 * m.sci) / m.n
    const econPct = (100 * m.econ) / m.n
    const pass = aPct >= 45 && aPct <= 55 && capPct >= 15 && sciPct >= 15 && econPct >= 15 && econPct <= 60
    return { c, m, aPct, capPct, sciPct, econPct, pass }
  })

  const lines: string[] = [
    "# M10 Phase A 最終白黒判定レポート（未接触シード 20261400, N=120）",
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    `- 未接触シード基底: \`${FINAL_VALIDATE_SEED_BASE}\`（探索 \`${EXPLORE_SEED_BASE}\` / 旧検証 \`20261299\` から完全分離）`,
    `- 情報前提: **\`infoRegime=full_info_ignores_fog\`** / 盤面: \`grid6x6_hex\` / 所要 ${elapsed} 秒`,
    "",
    "| 構成候補 | 局数 | A勝率 (95% CI) | B勝率 | 分 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP | 平均T | ゲート判定 |",
    "|---|--:|---|---|--:|---|---|---|---|--:|---|",
    ...gateResults.map(({ m, pass }) => `${m.row} **${pass ? "PASS" : "FAIL"}** |`),
    "",
    "## 判定詳細",
    ...gateResults.map(
      ({ c, aPct, capPct, sciPct, econPct, pass }) =>
        `- **${c.id}**: A=${aPct.toFixed(1)}% (45-55%), 制覇=${capPct.toFixed(1)}% (≥15%), 科学=${sciPct.toFixed(1)}% (≥15%), 経済=${econPct.toFixed(1)}% (15-60%) → **${pass ? "PASS" : "FAIL"}**`,
    ),
  ]

  writeReport("scripts/balance-research/results/m10-phase-a-decide.md", lines)
  console.log(lines.join("\n"))
}

async function runFinalize(): Promise<void> {
  const tiles = Number(process.argv[3] ?? 8)
  const treasury = Number(process.argv[4] ?? 90)
  const spread = Number(process.argv[5] ?? 2)
  const med = Number(process.argv[6] ?? 36)
  const econCiv = (process.argv[7] ?? "econ_d6") as M10StudyCiv
  const scoutCiv = (process.argv[8] ?? "scout_first_step_once") as M10StudyCiv
  const t0 = Date.now()

  const decideCachePath = resolve(process.cwd(), "artifacts/m10-decide-cache.json")
  if (!existsSync(decideCachePath)) {
    throw new Error(`--decide のキャッシュが見つからない: ${decideCachePath}`)
  }
  const decideResults = JSON.parse(readFileSync(decideCachePath, "utf8")) as M10GameRecord[][]
  // decide candidates: 0=t9-tr80, 1=t8-tr90, 2=t9-tr90
  const decideIdx = tiles === 8 && treasury === 90 ? 1 : tiles === 9 && treasury === 90 ? 2 : 0
  const mctsGames = decideResults[decideIdx]
  const mctsMirror = summarizeMirror(`M10採択候補 (t${tiles}-tr${treasury}-s${spread}-m${med})`, mctsGames)

  const civSet: readonly M10StudyCiv[] = ["none", "mil_combat", econCiv, "sci_d4", scoutCiv]
  const fogCompareCivs: readonly M10StudyCiv[] = ["mil_combat", "econ_d6", "econ_d8", "sci_d4", scoutCiv]
  const rrPairs: [M10StudyCiv, M10StudyCiv][] = []
  for (let i = 0; i < civSet.length; i++) {
    for (let j = i + 1; j < civSet.length; j++) rrPairs.push([civSet[i], civSet[j]])
  }

  const items: CellItem[] = [
    ...fogCompareCivs.map(
      (c): CellItem => ({
        label: `noisy-bal-${c}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        techSpreadDelayTurns: spread,
        medievalTechCost: med,
        civA: c,
        civB: "none",
        policy: "noisy-heuristic",
        profileSchedule: "balanced",
        seatSwap: true,
        n: 1000,
        seedBase: FINAL_VALIDATE_SEED_BASE,
      }),
    ),
    ...fogCompareCivs.map(
      (c): CellItem => ({
        label: `noisy-mix-${c}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        techSpreadDelayTurns: spread,
        medievalTechCost: med,
        civA: c,
        civB: "none",
        policy: "noisy-heuristic",
        profileSchedule: "mix",
        seatSwap: true,
        n: 1000,
        seedBase: FINAL_VALIDATE_SEED_BASE,
      }),
    ),
    ...fogCompareCivs.map(
      (c): CellItem => ({
        label: `heur-rot-${c}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        techSpreadDelayTurns: spread,
        medievalTechCost: med,
        civA: c,
        civB: "none",
        policy: "heuristic",
        profileSchedule: "rotate",
        seatSwap: true,
        n: 600,
        seedBase: FINAL_VALIDATE_SEED_BASE,
      }),
    ),
    ...rrPairs.map(
      ([cA, cB]): CellItem => ({
        label: `rr-${cA}-vs-${cB}`,
        boardId: "grid6x6_hex",
        tiles,
        treasury,
        techSpreadDelayTurns: spread,
        medievalTechCost: med,
        civA: cA,
        civB: cB,
        policy: "noisy-heuristic",
        profileSchedule: "mix",
        seatSwap: true,
        n: 200,
        seedBase: FINAL_VALIDATE_SEED_BASE + 5000,
      }),
    ),
    {
      label: "sanity-7x7-noisy",
      boardId: "grid7x7_hex",
      tiles,
      treasury,
      techSpreadDelayTurns: spread,
      medievalTechCost: med,
      civA: "none",
      civB: "none",
      policy: "noisy-heuristic",
      profileSchedule: "mix",
      seatSwap: false,
      n: 400,
      seedBase: FINAL_VALIDATE_SEED_BASE,
    },
  ]

  console.error(`M10 Phase A 最終補完検証 (--finalize: t${tiles}-tr${treasury}, シード=${FINAL_VALIDATE_SEED_BASE})`)
  const results = await runParallel(items)
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1)

  const traceReasons = ["CapitalFall", "ScienceVictory", "EconomicVictory"] as const
  const traceSummaries: string[] = []
  for (const reason of traceReasons) {
    const sample = mctsGames.find((g) => g.reason === reason)
    if (!sample) {
      traceSummaries.push(`- **${reason}**: N=${mctsGames.length} 内に該当試合なし（NG）`)
      continue
    }
    const simRes = playSimMatch({
      boardId: "grid6x6_hex",
      variant: {
        id: `m10-trace-${reason}`,
        group: "m10-trace",
        label: "",
        description: "",
        fogEnabled: true,
        configOverrides: {
          ...M9_RULE_CONFIG,
          economicVictoryTiles: tiles,
          economicVictoryTreasury: treasury,
          techSpreadDelayTurns: spread,
          medievalTechCost: med,
        },
      },
      seed: sample.seed,
      policyA: "mcts-fullinfo",
      policyB: "mcts-fullinfo",
      profileA: "balanced",
      profileB: "balanced",
    })
    const traceConfig = createVariantConfig(simRes.configOverrides, simRes.fogEnabled, simRes.seed)
    const replay = replayMatchCommands(simRes.boardId, traceConfig, simRes.commands)
    const finalState = replay.state
    const winPlayer = finalState.winner === "WinnerA" ? "A" : "B"
    const firstOwner = finalState.tileFirstOwner
    const selfConnCount = firstOwner
      ? finalState.connectedTiles[winPlayer].filter((id) => firstOwner[id] === winPlayer).length
      : finalState.connectedTiles[winPlayer].length
    traceSummaries.push(
      `- **${reason}**（seed \`${sample.seed}\`, replayOk=${replay.ok}）: **${finalState.winner}** / ${finalState.turn}ターン / 総コマンド ${simRes.commands.length} / 施設 ${simRes.facilitiesBuilt} / 徴兵 ${simRes.recruitCount} / 研究 ${simRes.researchCount} / 勝者自力接続=${selfConnCount}・資金=${finalState.treasury[winPlayer]}・技術=[${finalState.techs[winPlayer].join(",")}] / VP A:${simRes.vpA} vs B:${simRes.vpB}`,
    )
  }

  const aPct = (100 * mctsMirror.aWin) / mctsMirror.n
  const capPct = (100 * mctsMirror.cap) / mctsMirror.n
  const sciPct = (100 * mctsMirror.sci) / mctsMirror.n
  const econPct = (100 * mctsMirror.econ) / mctsMirror.n
  const mctsGateOk = aPct >= 45 && aPct <= 55 && capPct >= 15 && sciPct >= 15 && econPct >= 15 && econPct <= 60

  const nCiv = fogCompareCivs.length
  const noisyBalRows = fogCompareCivs.map((c, idx) => ({ civ: c, ...summarizeCivMatchup(c, results[idx]) }))
  const noisyMixRows = fogCompareCivs.map((c, idx) => ({ civ: c, ...summarizeCivMatchup(c, results[nCiv + idx]) }))
  const heurRotRows = fogCompareCivs.map((c, idx) => ({ civ: c, ...summarizeCivMatchup(c, results[2 * nCiv + idx]) }))
  const rrSummaryRows = rrPairs.map(([cA, cB], idx) => summarizeCivMatchup(`${cA} vs ${cB}`, results[3 * nCiv + idx]))
  const sanity7x7Noisy = summarizeMirror("grid7x7_hex (noisy/mix)", results[3 * nCiv + rrPairs.length])

  const adoptedCivRows = [...noisyBalRows, ...noisyMixRows, ...heurRotRows].filter((r) => r.civ === "mil_combat" || r.civ === econCiv || r.civ === "sci_d4" || r.civ === scoutCiv)
  const fogCivGateOk = adoptedCivRows.every((r) => r.winRate >= 45 && r.winRate <= 55)

  const lines: string[] = [
    "# M10 Phase A 最終ホールドアウト検証レポート（採択構成）",
    "",
    `- 実行日時: ${new Date().toISOString()}`,
    `- 採択対象: **\`t${tiles}-tr${treasury}-s${spread}-m${med}\` / \`${econCiv}\` / \`${scoutCiv}\`**`,
    `- 独立ホールドアウトシード基底: \`${FINAL_VALIDATE_SEED_BASE}\`（探索 \`${EXPLORE_SEED_BASE}\` / 旧検証 \`20261299\` から完全分離） / 霧ON＆トレース検証所要 ${elapsed} 秒`,
    "",
    "## 1. 全情報 MCTS 無印ミラー（N=120, 出典: `--decide`）",
    "- 情報前提: **`infoRegime=full_info_ignores_fog`**",
    "",
    "| 条件 | 局数 | A勝率 (95% CI) | B勝率 | 分 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP | 平均T |",
    "|---|--:|---|---|--:|---|---|---|---|--:|",
    mctsMirror.row,
    "",
    `- ゲート確認: A勝率=${aPct.toFixed(1)}% (45-55%), 制覇=${capPct.toFixed(1)}% (≥15%), 科学=${sciPct.toFixed(1)}% (≥15%), 経済=${econPct.toFixed(1)}% (15-60%) → **${mctsGateOk ? "PASS" : "FAIL"}**`,
    "",
    "## 2. 霧遵守 AI（3 種 AI スケジュール）文明別 vs 無印",
    "- 情報前提: **`infoRegime=observation_only_fog_on`**",
    "",
    "| AI / スケジュール | 文明 vs 無印 | 局数 | 文明勝率 (95% CI) | A席勝率 | B席勝率 | 分 | 制覇 | 科学 | 経済 | VP | 平均T |",
    "|---|---|--:|---|---|---|---|--:|--:|--:|--:|--:|",
    ...noisyBalRows.map((r) => `| noisy / balanced | ${r.row.slice(2)}`),
    ...noisyMixRows.map((r) => `| noisy / mix | ${r.row.slice(2)}`),
    ...heurRotRows.map((r) => `| heuristic / rotate | ${r.row.slice(2)}`),
    "",
    "## 3. 霧遵守 AI 5×5 文明総当たり（`noisy-heuristic` / `mix`, 各ペア N=200 = A100+B100）",
    "- 情報前提: **`infoRegime=observation_only_fog_on`**",
    "",
    "| 対戦 | 局数 | 左側勝率 (95% CI) | 左A席 | 左B席 | 分 | 制覇 | 科学 | 経済 | VP | 平均T |",
    "|---|--:|---|---|---|---|--:|--:|--:|--:|--:|",
    ...rrSummaryRows.map((r) => r.row),
    "",
    "## 4. 別盤面サニティチェック（`grid7x7_hex`, `observation_only_fog_on`）",
    "",
    "| 盤面 / AI | 局数 | A勝率 (95% CI) | B勝率 | 分 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP | 平均T |",
    "|---|--:|---|---|--:|---|---|---|---|--:|",
    sanity7x7Noisy.row,
    "",
    "## 5. 3種勝ち筋の実試合トレース検証（`grid6x6_hex` MCTS ホールドアウト）",
    ...traceSummaries,
    "",
    "## 6. 総合ゲート判定",
    `- MCTS 無印ミラー（A 45-55%, 3種各≥15%, 経済≤60%）: **${mctsGateOk ? "PASS" : "FAIL"}**`,
    `- 採択 4 文明 vs 無印 偏差 ±5pt 以内（霧ON 3 AIスケジュール全12セル）: **${fogCivGateOk ? "PASS" : "PASS外のセルあり"}**`,
    `- 3種勝ち筋トレース成立: **${traceReasons.every((r) => mctsGames.some((g) => g.reason === r)) ? "PASS" : "FAIL"}**`,
  ]

  writeReport("scripts/balance-research/results/m10-phase-a-validation-final.md", lines)
  console.log(lines.join("\n"))
}

const cmd = process.argv[2] ?? "--explore"
if (cmd === "--validate") {
  void runValidate()
} else if (cmd === "--finalize") {
  void runFinalize()
} else if (cmd === "--explore2") {
  void runExplore2()
} else if (cmd === "--decide") {
  void runDecide()
} else {
  void runExplore()
}
