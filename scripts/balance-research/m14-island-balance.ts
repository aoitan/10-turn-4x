// M14-WP5: 島2『黒煙の歯車要塞島』・島3『胞子回廊の菌糸島』の二段階バランス検証（ロードマップ §4.3 の 4 対戦セル）と、
// 島1『星冠の白亜神域』の M10_RULE_CONFIG 決定論一致スモーク。
//
// 使い方（リポジトリの根から。Node 24）:
//   探索（調整用。--patch でパラメータ候補を試せる）:
//     node scripts/balance-research/m14-island-balance.ts --phase search --island ferro_cogs [--cells 1,2,3,4] [--patch <json>] [--n1 60 --n2 400 --n3 100 --n4 20]
//   ホールドアウト（ロック済みソースのみ。--patch は拒否）:
//     node scripts/balance-research/m14-island-balance.ts --phase holdout --island both --out docs/reports/... --json ...
//   島1 決定論一致:
//     node scripts/balance-research/m14-island-balance.ts --phase parity
//
// シード: 探索は SEARCH_SEED_START から SEARCH_SEED_SPAN 個、ホールドアウトは HOLDOUT_SEED_START から HOLDOUT_SEED_SPAN 個の
// 互いに素な範囲だけを使う（起動時に重なりがないこと、要求局数が範囲に収まることを検査し、違反なら終了コード 2）。
// 探索乱数（MCTS / ISMCTS / noisy の手選択）は局 seed とフェーズ別ソルトから導出する独立ストリーム（対局 seed の PRNG とは別系列）。
//
// 情報前提（InfoRegime）: セル1 は mcts-fullinfo 同士（full_info_ignores_fog: ルール上は fogEnabled=true だが探索は霧を無視）、
// セル2・3 は noisy-heuristic 同士（observation_only_fog_on: fogEnabled=true の観測射影のみ）、
// セル4 は ismcts（imperfect_info_fog_on）vs noisy-heuristic（observation_only_fog_on）。各局の席別 InfoRegime を実測で記録・検査する。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { dirname } from "node:path"
import { Worker } from "node:worker_threads"
import { applyCivilizationsToConfig, CIVILIZATION_IDS } from "../../src/core/civilizations.ts"
import { computeDefinitionRevision } from "../../src/core/extension-types.ts"
import { ASTRAL_CIVILIZATION_OF_CLASSIC } from "../../src/core/islands/astral-sanctuary.ts"
import { FERRO_BRIDGE_TILES } from "../../src/core/islands/ferro-cogs.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { M10_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { createInitialState, createInitialStateFromIsland } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { applyAiCommand, createVariantConfig } from "../../src/sim/actions.ts"
import { getSimBoardPreset } from "../../src/sim/experimental-boards.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import type { SimMatchResult, SimPolicyName } from "../../src/sim/types.ts"
import type { Contestant, IslandGame, IslandPatch, IslandTask } from "./lib/m14-island-worker.ts"
import { applyIslandPatch, deriveSearchSeed } from "./lib/m14-island-worker.ts"

// ---- シード範囲（探索とホールドアウトは互いに素） ----
export const SEARCH_SEED_START = 20271500
export const SEARCH_SEED_SPAN = 5000
export const HOLDOUT_SEED_START = 20291500
export const HOLDOUT_SEED_SPAN = 5000
/** 島1 パリティ専用（探索・ホールドアウトとも重ならない）。 */
export const PARITY_SEED_START = 20311500
const SEARCH_SALT = 0x5ea4c401
const HOLDOUT_SALT_VALUE = 0x401d0e7

type Phase = "search" | "holdout" | "parity"
const ISLANDS = ["ferro_cogs", "spore_veins"] as const
type IslandId = (typeof ISLANDS)[number]

const CIV_PREFIX: Record<IslandId, string> = { ferro_cogs: "ferro", spore_veins: "spore" }
const SPECIALIZED = ["military", "economic", "science", "scout"] as const
/** 平均決着ターンの許容範囲（ロードマップ §4.3 セル1）。 */
const TURN_RANGE: Record<IslandId, readonly [number, number]> = { ferro_cogs: [6.5, 9.5], spore_veins: [6.0, 9.0] }

interface Args {
  phase: Phase
  islands: IslandId[]
  cells: number[]
  n1: number
  n2: number
  n3: number
  n4: number
  mctsIterations: number
  ismctsIterations: number | undefined
  patch: Record<IslandId, IslandPatch | null>
  patchPath: string | null
  out: string | null
  json: string | null
  jobs: number
  paritySeeds: number
  /** 探索フェーズ専用: 探索範囲の先頭からのずらし（別スライスでの再確認用）。ホールドアウトでは 0 固定。 */
  seedOffset: number
}

function fail(message: string): never {
  process.stderr.write(`m14-island-balance: ${message}\n`)
  process.exit(2)
}

function parseArgs(argv: readonly string[]): Args {
  const envJobs = Number(process.env.JOBS)
  const a: Args = {
    phase: "search",
    islands: [...ISLANDS],
    cells: [1, 2, 3, 4],
    // 局数の下限はセル1 100・セル3 各 100。点推定 45〜55% の判定の標本誤差を抑えるため、ホールドアウト実行前に
    // 既定をセル1 400（400 seed 連番）・セル3 各 400（200 seed × 席交換）へ固定した（WP-5）。
    n1: 400,
    n2: 1000,
    n3: 400,
    n4: 60,
    mctsIterations: 40,
    ismctsIterations: undefined,
    patch: { ferro_cogs: null, spore_veins: null },
    patchPath: null,
    out: null,
    json: null,
    jobs: Number.isInteger(envJobs) && envJobs >= 1 ? envJobs : Math.max(1, availableParallelism() - 2),
    paritySeeds: 8,
    seedOffset: 0,
  }
  const int = (flag: string, v: string | undefined, min: number): number => {
    const x = Number(v)
    if (v === undefined || !Number.isInteger(x) || x < min) fail(`${flag} には ${min} 以上の整数が必要: ${String(v)}`)
    return x
  }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    const value = argv[++i]
    switch (flag) {
      case "--phase":
        if (value !== "search" && value !== "holdout" && value !== "parity") fail(`--phase は search|holdout|parity: ${String(value)}`)
        a.phase = value
        break
      case "--island":
        if (value === "both") a.islands = [...ISLANDS]
        else if ((ISLANDS as readonly string[]).includes(value ?? "")) a.islands = [value as IslandId]
        else fail(`--island は ferro_cogs|spore_veins|both: ${String(value)}`)
        break
      case "--cells":
        a.cells = (value ?? "").split(",").map((s) => int("--cells", s.trim(), 1))
        if (a.cells.some((c) => c > 4)) fail("--cells は 1..4")
        break
      case "--n1":
        a.n1 = int(flag, value, 1)
        break
      case "--n2":
        a.n2 = int(flag, value, 1)
        break
      case "--n3":
        a.n3 = int(flag, value, 2)
        break
      case "--n4":
        a.n4 = int(flag, value, 2)
        break
      case "--mcts-iter":
        a.mctsIterations = int(flag, value, 1)
        break
      case "--ismcts-iter":
        a.ismctsIterations = int(flag, value, 1)
        break
      case "--jobs":
        a.jobs = int(flag, value, 1)
        break
      case "--parity-seeds":
        a.paritySeeds = int(flag, value, 1)
        break
      case "--seed-offset":
        a.seedOffset = int(flag, value, 0)
        break
      case "--patch": {
        if (value === undefined) fail("--patch には JSON パスが必要")
        a.patchPath = value
        const parsed = JSON.parse(readFileSync(value, "utf8")) as Partial<Record<IslandId, IslandPatch>>
        for (const id of ISLANDS) a.patch[id] = parsed[id] ?? null
        break
      }
      case "--out":
        if (value === undefined) fail("--out にはパスが必要")
        a.out = value
        break
      case "--json":
        if (value === undefined) fail("--json にはパスが必要")
        a.json = value
        break
      default:
        fail(`不明な引数: ${String(flag)}`)
    }
  }
  if (a.phase === "holdout" && a.patchPath !== null) fail("ホールドアウトでは --patch を使えない（ロック済みソースだけを検証する）")
  if (a.phase !== "search" && a.seedOffset !== 0) fail("--seed-offset は探索フェーズ専用（ホールドアウトは範囲先頭から固定）")
  if (a.n3 % 2 !== 0 || a.n4 % 2 !== 0) fail("--n3・--n4 は席交換の対にするため偶数")
  return a
}

// ---- シード割り当て ----

interface SeedRange {
  readonly start: number
  readonly span: number
}
const SEARCH_RANGE: SeedRange = { start: SEARCH_SEED_START, span: SEARCH_SEED_SPAN }
const HOLDOUT_RANGE: SeedRange = { start: HOLDOUT_SEED_START, span: HOLDOUT_SEED_SPAN }

function assertDisjointRanges(): void {
  const endS = SEARCH_RANGE.start + SEARCH_RANGE.span
  const endH = HOLDOUT_RANGE.start + HOLDOUT_RANGE.span
  if (!(endS <= HOLDOUT_RANGE.start || endH <= SEARCH_RANGE.start)) fail("探索とホールドアウトのシード範囲が重なっている")
  if (PARITY_SEED_START < Math.max(endS, endH)) fail("パリティ用シードが探索・ホールドアウトと重なっている")
}

/** 範囲先頭（+offset）から count 個の連番（範囲超過は終了）。全セルで共通の連番を使う（共通乱数による横並び比較）。 */
function seedsFrom(range: SeedRange, count: number, offset = 0): number[] {
  if (offset + count > range.span) fail(`要求シード ${offset}+${count} が範囲 ${range.span} を超える`)
  return Array.from({ length: count }, (_, i) => range.start + offset + i)
}

function inRange(seed: number, range: SeedRange): boolean {
  return seed >= range.start && seed < range.start + range.span
}

// ---- 並列実行 ----

const MCTS_CHUNK = 4
const ISMCTS_CHUNK = 2
const FAST_CHUNK = 100

async function runTasks(tasks: readonly IslandTask[], jobs: number): Promise<IslandGame[][]> {
  const parts: IslandGame[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const started = Date.now()
  const workerCount = Math.max(1, Math.min(jobs, tasks.length))
  await Promise.all(
    Array.from(
      { length: workerCount },
      () =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(new URL("./lib/m14-island-worker.ts", import.meta.url))
          const feed = (): void => {
            if (next >= tasks.length) {
              void worker.terminate().then(() => resolve())
              return
            }
            const index = next++
            worker.postMessage({ index, task: tasks[index] })
          }
          worker.on("message", (msg: { index: number; games?: IslandGame[]; error?: string }) => {
            if (msg.error !== undefined) {
              reject(new Error(msg.error))
              return
            }
            parts[msg.index] = msg.games!
            done++
            process.stderr.write(`\r  ${done}/${tasks.length} 塊（${workerCount} 並列、${((Date.now() - started) / 1000).toFixed(0)} 秒）`)
            feed()
          })
          worker.on("error", reject)
          feed()
        }),
    ),
  )
  process.stderr.write("\n")
  return parts
}

// ---- セル定義 ----

interface CellDef {
  readonly cell: number
  readonly key: string
  readonly label: string
  readonly x: Contestant
  readonly y: Contestant
  /** 席交換の対（同一 seed を x=A / x=B の両方で回す）か、ミラーの連番か。 */
  readonly paired: boolean
  readonly n: number
  readonly expectedInfoRegime: { readonly x: string; readonly y: string }
}

function cellDefs(island: IslandId, args: Args): CellDef[] {
  const p = CIV_PREFIX[island]
  const none = `${p}_none`
  const out: CellDef[] = []
  const C = (policy: SimPolicyName, civ: string): Contestant => ({ policy, civ })
  if (args.cells.includes(1))
    out.push({
      cell: 1,
      key: "cell1",
      label: "セル1 mcts-fullinfo ミラー（無印）",
      x: C("mcts-fullinfo", none),
      y: C("mcts-fullinfo", none),
      paired: false,
      n: args.n1,
      expectedInfoRegime: { x: "full_info_ignores_fog", y: "full_info_ignores_fog" },
    })
  if (args.cells.includes(2))
    out.push({
      cell: 2,
      key: "cell2",
      label: "セル2 noisy-heuristic ミラー（無印・霧ON）",
      x: C("noisy-heuristic", none),
      y: C("noisy-heuristic", none),
      paired: false,
      n: args.n2,
      expectedInfoRegime: { x: "observation_only_fog_on", y: "observation_only_fog_on" },
    })
  if (args.cells.includes(3))
    for (const civ of SPECIALIZED)
      out.push({
        cell: 3,
        key: `cell3-${civ}`,
        label: `セル3 noisy-heuristic ${p}_${civ} vs ${none}（霧ON）`,
        x: C("noisy-heuristic", `${p}_${civ}`),
        y: C("noisy-heuristic", none),
        paired: true,
        n: args.n3,
        expectedInfoRegime: { x: "observation_only_fog_on", y: "observation_only_fog_on" },
      })
  if (args.cells.includes(4))
    out.push({
      cell: 4,
      key: "cell4",
      label: "セル4 ismcts vs noisy-heuristic（無印・霧ON）",
      x: C("ismcts", none),
      y: C("noisy-heuristic", none),
      paired: true,
      n: args.n4,
      expectedInfoRegime: { x: "imperfect_info_fog_on", y: "observation_only_fog_on" },
    })
  return out
}

function buildTasks(island: IslandId, def: CellDef, args: Args, range: SeedRange, salt: number): IslandTask[] {
  const seedCount = def.paired ? def.n / 2 : def.n
  const seeds = seedsFrom(range, seedCount, args.seedOffset)
  const chunk = def.x.policy === "mcts-fullinfo" ? MCTS_CHUNK : def.x.policy === "ismcts" ? ISMCTS_CHUNK : FAST_CHUNK
  const seats: ("A" | "B")[] = def.paired ? ["A", "B"] : ["A"]
  const tasks: IslandTask[] = []
  for (const xSeat of seats) {
    for (let off = 0; off < seeds.length; off += chunk) {
      tasks.push({
        islandId: island,
        patch: args.patch[island],
        x: def.x,
        y: def.y,
        xSeat,
        seeds: seeds.slice(off, off + chunk),
        searchSalt: salt,
        mctsIterations: args.mctsIterations,
        ...(args.ismctsIterations !== undefined ? { ismctsIterations: args.ismctsIterations } : {}),
        bridgeTiles: island === "ferro_cogs" ? [...FERRO_BRIDGE_TILES] : [],
      })
    }
  }
  return tasks
}

// ---- 集計 ----

const INSTANT = ["CapitalFall", "ScienceVictory", "EconomicVictory"] as const

interface CellStats {
  readonly n: number
  readonly s: number
  readonly sd: number
  readonly ciLo: number
  readonly ciHi: number
  readonly seatAScore: number
  readonly winsX: number
  readonly winsY: number
  readonly draws: number
  readonly forcedCloseCount: number
  readonly reasons: Record<string, number>
  readonly meanTurns: number
  /** 決着理由ごとの平均決着ターン（どの勝ち筋が試合を短くしているかの診断用）。 */
  readonly meanTurnsByReason: Record<string, number>
  readonly infoRegimes: Record<string, number>
  readonly seeds: { readonly min: number; readonly max: number; readonly count: number }
}

function stats(games: readonly IslandGame[]): CellStats {
  const n = games.length
  const scores = games.map((g) => g.xScore)
  const s = scores.reduce((a, b) => a + b, 0) / n
  const sd = n > 1 ? Math.sqrt(scores.reduce((a, b) => a + (b - s) ** 2, 0) / (n - 1)) : 0
  const half = (1.96 * sd) / Math.sqrt(n)
  const reasons: Record<string, number> = {}
  const infoRegimes: Record<string, number> = {}
  for (const g of games) {
    const r = g.winner === "Draw" ? "Draw" : g.reason
    reasons[r] = (reasons[r] ?? 0) + 1
    const ir = `A=${g.infoRegimeA}/B=${g.infoRegimeB}/fog=${g.fogEnabled}`
    infoRegimes[ir] = (infoRegimes[ir] ?? 0) + 1
  }
  const seeds = games.map((g) => g.seed)
  const meanTurnsByReason: Record<string, number> = {}
  for (const r of Object.keys(reasons)) {
    const gs = games.filter((g) => (g.winner === "Draw" ? "Draw" : g.reason) === r)
    meanTurnsByReason[r] = gs.reduce((a, g) => a + g.turns, 0) / gs.length
  }
  return {
    n,
    s,
    sd,
    ciLo: s - half,
    ciHi: s + half,
    seatAScore: games.reduce((a, g) => a + (g.winner === "A" ? 1 : g.winner === "Draw" ? 0.5 : 0), 0) / n,
    winsX: games.filter((g) => g.xScore === 1).length,
    winsY: games.filter((g) => g.xScore === 0).length,
    draws: games.filter((g) => g.winner === "Draw").length,
    forcedCloseCount: games.filter((g) => g.forced).length,
    reasons,
    meanTurns: games.reduce((a, g) => a + g.turns, 0) / n,
    meanTurnsByReason,
    infoRegimes,
    seeds: { min: Math.min(...seeds), max: Math.max(...seeds), count: new Set(seeds).size },
  }
}

interface Check {
  readonly name: string
  readonly value: string
  readonly pass: boolean
}

const pct1 = (x: number): string => `${(100 * x).toFixed(1)}%`

function checksFor(island: IslandId, def: CellDef, st: CellStats, games: readonly IslandGame[]): Check[] {
  const checks: Check[] = []
  const inBand = st.s >= 0.45 && st.s <= 0.55
  // 席別 InfoRegime の実測が期待どおり（x/y の席に応じて）
  const regimeOk = games.every((g) => {
    const xr = g.xSeat === "A" ? g.infoRegimeA : g.infoRegimeB
    const yr = g.xSeat === "A" ? g.infoRegimeB : g.infoRegimeA
    return xr === def.expectedInfoRegime.x && yr === def.expectedInfoRegime.y && g.fogEnabled
  })
  checks.push({ name: "InfoRegime・fogEnabled=true が全局で期待どおり", value: `${def.expectedInfoRegime.x} / ${def.expectedInfoRegime.y}`, pass: regimeOk })
  checks.push({ name: "forcedCloseCount === 0", value: String(st.forcedCloseCount), pass: st.forcedCloseCount === 0 })
  if (def.cell === 1 || def.cell === 2) {
    checks.push({ name: `N >= ${def.cell === 1 ? 100 : 500}`, value: String(st.n), pass: st.n >= (def.cell === 1 ? 100 : 500) })
    checks.push({ name: "S（A席スコア）45.0〜55.0%", value: pct1(st.s), pass: inBand })
    checks.push({ name: "95%CI ⊂ [35%, 65%]", value: `[${pct1(st.ciLo)}, ${pct1(st.ciHi)}]`, pass: st.ciLo >= 0.35 && st.ciHi <= 0.65 })
  }
  if (def.cell === 1) {
    const N = st.n
    const inst = INSTANT.map((r) => st.reasons[r] ?? 0)
    const instTotal = inst.reduce((a, b) => a + b, 0)
    INSTANT.forEach((r, i) => {
      checks.push({ name: `${r} >= 12%（全決着局分母）`, value: pct1(inst[i] / N), pass: inst[i] / N >= 0.12 })
      checks.push({ name: `${r} >= 15%（即時3種計分母）`, value: instTotal === 0 ? "-" : pct1(inst[i] / instTotal), pass: instTotal > 0 && inst[i] / instTotal >= 0.15 })
    })
    const vpDraw = (st.reasons.VpVictory ?? 0) + (st.reasons.Draw ?? 0)
    checks.push({ name: "VpVictory + Draw <= 40%", value: pct1(vpDraw / N), pass: vpDraw / N <= 0.4 })
    const [lo, hi] = TURN_RANGE[island]
    checks.push({ name: `平均決着ターン ${lo}〜${hi}T`, value: st.meanTurns.toFixed(2), pass: st.meanTurns >= lo && st.meanTurns <= hi })
    const total = Object.values(st.reasons).reduce((a, b) => a + b, 0)
    checks.push({ name: "全決着局 = N（Draw 含む）", value: `${total}/${N}`, pass: total === N })
  }
  if (def.cell === 3) {
    checks.push({ name: "N >= 100", value: String(st.n), pass: st.n >= 100 })
    checks.push({ name: "特化文明スコア 45.0〜55.0%（点推定）", value: pct1(st.s), pass: inBand })
  }
  if (def.cell === 4) {
    checks.push({ name: "N >= 40", value: String(st.n), pass: st.n >= 40 })
    checks.push({ name: "ismcts スコア >= 50.0%（点推定）", value: pct1(st.s), pass: st.s >= 0.5 })
  }
  return checks
}

// ---- メカニズム ----

interface MechSummary {
  readonly games: number
  readonly decisive: number
  readonly winsWithBridgeStep: number
  readonly winsWithBridgeConnected: number
  readonly bridgeStepsPerGame: number
  readonly gamesWithCaptureHeal: number
  readonly gamesWithTerrainRegen: number
  readonly winsWithCaptureHeal: number
  readonly winsWithTerrainRegen: number
  readonly emblemsGranted: number
  readonly emblemFallbacks: number
  readonly gamesWithEmblem3: number
  readonly winsWithEmblem3: number
  readonly example: { readonly bridgeWin?: string; readonly regenWin?: string; readonly emblem3?: string }
}

function mechSummary(island: IslandId, all: readonly { def: CellDef; games: readonly IslandGame[] }[]): MechSummary {
  const games = all.flatMap((c) => c.games.map((g) => ({ g, cell: c.def.key })))
  const decisive = games.filter(({ g }) => g.winner !== "Draw")
  const fmt = ({ g, cell }: { g: IslandGame; cell: string }): string =>
    `${cell} seed ${g.seed}（x=${g.xSeat}席）: 勝者 ${g.winner} ${g.reason} ${g.turns}T`
  const bridgeWin = decisive.find(({ g }) => g.mech.winnerBridgeSteps > 0 && g.mech.winnerBridgeConnected)
  const regenWin = decisive.find(({ g }) => g.mech.winnerTerrainRegen > 0 && g.mech.winnerCaptureHeal > 0)
  const emblem3 = games.find(({ g }) => g.mech.maxEmblems >= 3)
  return {
    games: games.length,
    decisive: decisive.length,
    winsWithBridgeStep: decisive.filter(({ g }) => g.mech.winnerBridgeSteps > 0).length,
    winsWithBridgeConnected: decisive.filter(({ g }) => g.mech.winnerBridgeConnected).length,
    bridgeStepsPerGame: games.reduce((a, { g }) => a + g.mech.bridgeStepsTotal, 0) / Math.max(1, games.length),
    gamesWithCaptureHeal: games.filter(({ g }) => g.mech.captureHealEvents > 0).length,
    gamesWithTerrainRegen: games.filter(({ g }) => g.mech.terrainRegenEvents > 0).length,
    winsWithCaptureHeal: decisive.filter(({ g }) => g.mech.winnerCaptureHeal > 0).length,
    winsWithTerrainRegen: decisive.filter(({ g }) => g.mech.winnerTerrainRegen > 0).length,
    emblemsGranted: games.reduce((a, { g }) => a + g.mech.emblemsGranted, 0),
    emblemFallbacks: games.reduce((a, { g }) => a + g.mech.emblemFallbacks, 0),
    gamesWithEmblem3: games.filter(({ g }) => g.mech.maxEmblems >= 3).length,
    winsWithEmblem3: decisive.filter(({ g }) => g.mech.winnerEmblems >= 3).length,
    example: {
      ...(island === "ferro_cogs" && bridgeWin ? { bridgeWin: fmt(bridgeWin) } : {}),
      ...(island === "spore_veins" && regenWin ? { regenWin: fmt(regenWin) } : {}),
      ...(island === "spore_veins" && emblem3 ? { emblem3: fmt(emblem3) } : {}),
    },
  }
}

// ---- 島1 パリティ ----
//
// 2 部構成で確認する（どちらも 25 文明組合せ全件、seed は PARITY_SEED_START〜）。
//  (a) mcts-fullinfo 自己対局の完全一致: 旧経路（grid6x6_hex + M10_RULE_CONFIG + 文明の RuleConfig 写像）と
//      島1 マニフェストでそれぞれ対局し、勝者・決着理由・ターン・VP・全コマンド列・終局技術・霧設定が一致すること。
//      全情報探索は EngineState を直接読むため、同一ルールなら探索木・乱数消費まで一致する。
//  (b) noisy-heuristic の旧コマンド列再生によるエンジン決定論一致: 旧経路の noisy-heuristic 対局で得たコマンド列を、
//      旧経路と島1 の両エンジンへ 1 手ずつ適用し、各手の受理・イベント列・状態ダイジェスト（文明 ID・定義参照を除く全状態）が
//      一致すること。
//      noisy-heuristic 自己対局そのものの比較にしないのは、AI 入力の PublicRulesetView が島経路では Ruleset の
//      常在効果（島1 の文明 iron_atk 等）を公開し、src/core/ai.ts の islandMeleeCandidates（predictObservedMeleeCombat の
//      hasHiddenUncertainty → uncertainty = 4 * caution）で次点以下の候補スコアが変わり、softmax の抽選確率が
//      ずれうるため（最上位候補は同一なので貪欲 heuristic の手は一致する）。これは AI の観測入力の差であってルール・
//      エンジンの差ではないため、エンジン決定論は (b) の再生一致で、探索 AI の一致は (a) で確認する。

interface ParityPart {
  readonly games: number
  readonly mismatches: number
  readonly commands: number
  readonly detail: string[]
}

interface ParityResult {
  readonly mcts: ParityPart
  readonly replay: ParityPart
  /** 参考: noisy-heuristic 自己対局を両経路で直接比べたときの一致局数（合否には使わない）。 */
  readonly noisyDirectMatches: number
}

/**
 * 島経路だけが持つ表現上のキー（ユニットの archetypeId = 既定アーキタイプ、タイルの resourceSlotId = 資源スロット参照、
 * 遺跡候補の instantEffects = 同じ候補の effects を効果プリミティブ列で表したもの、UnitAutoHealed の sourceKind = 回復の出所注記）。
 * 50 局の全手比較で、島経路にだけ現れ旧経路と値が食い違うキーはこの 4 種だけだった。いずれも旧経路では暗黙
 * （既定ユニット・RuleConfig の resourceVariants・effects の数値表現）で、ルール結果は状態の他の値とイベントに現れる。
 */
const ISLAND_ONLY_KEYS = new Set(["archetypeId", "resourceSlotId", "instantEffects", "sourceKind"])
function normalizedJson(value: unknown): string {
  return JSON.stringify(value, (k, v) => (ISLAND_ONLY_KEYS.has(k) ? undefined : v))
}

/** 定義参照・文明 ID・盤面プリセット・config・島経路のみの表現キーを除いた状態ダイジェスト（ルール結果の比較用）。 */
function stateDigest(s: EngineState): string {
  return normalizedJson({
    turn: s.turn,
    activePlayer: s.activePlayer,
    phase: s.phase,
    remainingSlots: s.remainingSlots,
    maxSlotsThisTurn: s.maxSlotsThisTurn,
    status: s.status,
    winner: s.winner,
    victoryReason: s.victoryReason,
    units: s.units,
    tiles: s.tiles,
    treasury: s.treasury,
    science: s.science,
    exploredRuinsCount: s.exploredRuinsCount,
    nextUnitSeq: s.nextUnitSeq,
    rngState: s.rngState,
    connectedTiles: s.connectedTiles,
    defeatedEnemyCount: s.defeatedEnemyCount,
    vp: s.vpBreakdown === null ? null : { A: s.vpBreakdown.A.total, B: s.vpBreakdown.B.total },
    techs: s.techs,
    techFirstUnlockedTurn: s.techFirstUnlockedTurn,
    nextSeq: s.nextSeq,
    fog: s.fog,
    pendingRuinsChoices: s.pendingRuinsChoices,
  })
}

function runParity(seedCount: number): ParityResult {
  const astral = getCoreIslandManifest("astral_sanctuary")
  const classicVariantOf = (a: string, b: string) => ({
    id: "m10",
    group: "custom",
    label: "M10_RULE_CONFIG",
    description: "",
    fogEnabled: true,
    configOverrides: applyCivilizationsToConfig(M10_RULE_CONFIG, { A: a as never, B: b as never }),
  })
  const islandVariant = { id: "astral", group: "custom", label: "astral", description: "", fogEnabled: true, configOverrides: {} }
  const comparable = (r: SimMatchResult): string =>
    JSON.stringify({ w: r.winner, v: r.victoryReason, t: r.turns, a: r.vpA, b: r.vpB, c: r.commands, tech: r.techsUnlocked, fog: r.fogEnabled })
  const mctsDetail: string[] = []
  const replayDetail: string[] = []
  let mctsMismatches = 0
  let mctsCommands = 0
  let mctsGames = 0
  let replayMismatches = 0
  let replayCommands = 0
  let replayGames = 0
  let noisyDirectMatches = 0
  for (const a of CIVILIZATION_IDS) {
    for (const b of CIVILIZATION_IDS) {
      const civA = ASTRAL_CIVILIZATION_OF_CLASSIC[a]
      const civB = ASTRAL_CIVILIZATION_OF_CLASSIC[b]
      const classicVariant = classicVariantOf(a, b)
      // (a) mcts-fullinfo 自己対局
      {
        const seed = PARITY_SEED_START
        const common = { seed, searchSeed: deriveSearchSeed(0x7a11, seed), policyA: "mcts-fullinfo" as const, policyB: "mcts-fullinfo" as const, mctsOptions: { iterations: 20 } }
        const legacy = playSimMatch({ ...common, boardId: "grid6x6_hex", variant: classicVariant })
        const island = playSimMatch({ ...common, island: { manifest: astral, civA, civB }, variant: islandVariant })
        mctsGames++
        mctsCommands += legacy.commands.length
        if (comparable(legacy) !== comparable(island)) {
          mctsMismatches++
          if (mctsDetail.length < 10) mctsDetail.push(`${a}×${b} seed ${seed}`)
        }
      }
      // (b) noisy-heuristic の旧コマンド列を両エンジンで再生
      for (let i = 0; i < seedCount; i++) {
        const seed = PARITY_SEED_START + i
        const common = { seed, searchSeed: deriveSearchSeed(0x7a11, seed), policyA: "noisy-heuristic" as const, policyB: "noisy-heuristic" as const }
        const legacy = playSimMatch({ ...common, boardId: "grid6x6_hex", variant: classicVariant })
        const direct = playSimMatch({ ...common, island: { manifest: astral, civA, civB }, variant: islandVariant })
        if (comparable(legacy) === comparable(direct)) noisyDirectMatches++
        let ls: EngineState = createInitialState("grid6x6_hex", createVariantConfig(classicVariant.configOverrides, true, seed), getSimBoardPreset("grid6x6_hex"))
        let is: EngineState = createInitialStateFromIsland(astral, { civA, civB, rngSeed: seed })
        let diverged: string | null = stateDigest(ls) === stateDigest(is) ? null : "初期状態"
        for (let k = 0; k < legacy.commands.length && diverged === null; k++) {
          const lr = applyAiCommand(ls, legacy.commands[k])
          const ir = applyAiCommand(is, legacy.commands[k])
          replayCommands++
          if (!lr.ok || !ir.ok) {
            diverged = `コマンド ${k} の受理（旧 ${lr.ok ? "受理" : lr.reason} / 島1 ${ir.ok ? "受理" : ir.reason}）`
            break
          }
          if (normalizedJson(lr.events) !== normalizedJson(ir.events)) diverged = `コマンド ${k} のイベント列`
          else if (stateDigest(lr.state) !== stateDigest(ir.state)) diverged = `コマンド ${k} 後の状態`
          ls = lr.state
          is = ir.state
        }
        if (diverged === null && (ls.status !== "Finished" || ls.winner !== legacy.winner || ls.victoryReason !== legacy.victoryReason || ls.turn !== legacy.turns)) {
          diverged = "終局状態が旧経路の対局結果と不一致"
        }
        replayGames++
        if (diverged !== null) {
          replayMismatches++
          if (replayDetail.length < 10) replayDetail.push(`${a}×${b} seed ${seed}: ${diverged}`)
        }
      }
    }
  }
  return {
    mcts: { games: mctsGames, mismatches: mctsMismatches, commands: mctsCommands, detail: mctsDetail },
    replay: { games: replayGames, mismatches: replayMismatches, commands: replayCommands, detail: replayDetail },
    noisyDirectMatches,
  }
}

// ---- 出力 ----

interface IslandReport {
  readonly island: IslandId
  readonly rulesetRevision: string
  readonly scenarioRevision: string
  readonly patch: IslandPatch | null
  readonly cells: { readonly def: CellDef; readonly stats: CellStats; readonly checks: Check[] }[]
  readonly mech: MechSummary
}

function toMarkdown(args: Args, range: SeedRange, reports: readonly IslandReport[], elapsedSec: number): string {
  const lines: string[] = []
  lines.push(`# M14 島バランス（phase=${args.phase}）`, "")
  lines.push(`- シード範囲: ${args.phase === "holdout" ? "ホールドアウト" : "探索"} ${range.start}〜${range.start + range.span - 1}（探索 ${SEARCH_SEED_START}〜${SEARCH_SEED_START + SEARCH_SEED_SPAN - 1} とホールドアウト ${HOLDOUT_SEED_START}〜${HOLDOUT_SEED_START + HOLDOUT_SEED_SPAN - 1} は互いに素）`)
  lines.push(`- 探索乱数: 局 seed とフェーズ別ソルト（${args.phase === "holdout" ? "HOLDOUT" : "SEARCH"}）から導出した独立ストリーム。mcts-fullinfo iterations=${args.mctsIterations}、ismcts ${args.ismctsIterations !== undefined ? `iterations=${args.ismctsIterations}` : "既定設定"}、プロファイル既定（balanced）`)
  lines.push(`- 局数: セル1 N=${args.n1}（ミラー連番）/ セル2 N=${args.n2}（ミラー連番）/ セル3 各 N=${args.n3}（${args.n3 / 2} seed × 席交換）/ セル4 N=${args.n4}（${args.n4 / 2} seed × 席交換）`)
  lines.push(`- 所要 ${elapsedSec.toFixed(0)} 秒・${args.jobs} 並列${args.seedOffset !== 0 ? `・seed オフセット +${args.seedOffset}` : ""}${args.patchPath !== null ? `・パッチ ${args.patchPath}` : "・パッチなし（ソースどおり）"}`, "")
  for (const r of reports) {
    lines.push(`## ${r.island}（rulesetRevision ${r.rulesetRevision} / scenarioRevision ${r.scenarioRevision}）`, "")
    if (r.patch !== null) lines.push("```json", JSON.stringify(r.patch), "```", "")
    lines.push("| セル | N | seed 範囲（件数） | InfoRegime（実測・局数） | x勝/分/y勝 | S（x）| 95%CI | A席スコア | 決着内訳 | 平均T | forced | 判定 |")
    lines.push("| --- | ---: | --- | --- | --- | ---: | --- | ---: | --- | ---: | ---: | --- |")
    for (const c of r.cells) {
      const st = c.stats
      const reasons = Object.entries(st.reasons)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k} ${v}（${pct1(v / st.n)}・${st.meanTurnsByReason[k].toFixed(1)}T）`)
        .join(" / ")
      const regimes = Object.entries(st.infoRegimes).map(([k, v]) => `${k}: ${v}`).join("; ")
      const allPass = c.checks.every((ch) => ch.pass)
      lines.push(
        `| ${c.def.label} | ${st.n} | ${st.seeds.min}〜${st.seeds.max}（${st.seeds.count}） | ${regimes} | ${st.winsX}/${st.draws}/${st.winsY} | ${pct1(st.s)} | [${pct1(st.ciLo)}, ${pct1(st.ciHi)}] | ${pct1(st.seatAScore)} | ${reasons} | ${st.meanTurns.toFixed(2)} | ${st.forcedCloseCount} | ${allPass ? "PASS" : "FAIL"} |`,
      )
    }
    lines.push("")
    for (const c of r.cells) {
      lines.push(`- ${c.def.label}: ${c.checks.map((ch) => `${ch.pass ? "✓" : "✗"} ${ch.name} = ${ch.value}`).join("、")}`)
    }
    const m = r.mech
    lines.push("", "### メカニズム計測（全セル合算・コマンド列の再生イベントから）", "")
    if (r.island === "ferro_cogs") {
      lines.push(`- 決着 ${m.decisive}/${m.games} 局。勝者が鉄橋（${FERRO_BRIDGE_TILES.join("・")}）へ進入した勝利 ${m.winsWithBridgeStep} 局、終局時に鉄橋が勝者の補給接続領に含まれる勝利 ${m.winsWithBridgeConnected} 局、鉄橋進入 平均 ${m.bridgeStepsPerGame.toFixed(2)} 回/局`)
      lines.push(`- 例: ${m.example.bridgeWin ?? "なし"}`)
    } else {
      lines.push(`- 決着 ${m.decisive}/${m.games} 局。CaptureHeal 発生局 ${m.gamesWithCaptureHeal}、TerrainRegenerate 発生局 ${m.gamesWithTerrainRegen}、勝者が CaptureHeal を得た勝利 ${m.winsWithCaptureHeal}、勝者が TerrainRegenerate を得た勝利 ${m.winsWithTerrainRegen}`)
      lines.push(`- 紋章獲得 ${m.emblemsGranted} 回、代替ボーナス変換 ${m.emblemFallbacks} 回、紋章3個到達局 ${m.gamesWithEmblem3}（うち勝者が3個 ${m.winsWithEmblem3}）`)
      lines.push(`- 例（森再生＋初領有回復の勝利）: ${m.example.regenWin ?? "なし"}／紋章3個: ${m.example.emblem3 ?? "なし（上限超過は専用小型フィクスチャで確認）"}`)
    }
    lines.push("")
  }
  return `${lines.join("\n")}\n`
}

async function main(): Promise<void> {
  assertDisjointRanges()
  const args = parseArgs(process.argv.slice(2))
  const started = Date.now()
  if (args.phase === "parity") {
    const r = runParity(args.paritySeeds)
    const pass = r.mcts.mismatches === 0 && r.replay.mismatches === 0
    const part = (p: ParityPart): string => `${p.games} 局（${p.commands} 手）中 不一致 ${p.mismatches} 局${p.detail.length > 0 ? `（${p.detail.join(", ")}）` : ""} → ${p.mismatches === 0 ? "PASS（100% 一致）" : "FAIL"}`
    const text = [
      "# 島1 astral_sanctuary と M10_RULE_CONFIG（grid6x6_hex 旧経路）の決定論一致",
      "",
      `- seed ${PARITY_SEED_START}〜（探索・ホールドアウトと非重複）、25 文明組合せ全件`,
      `- (a) mcts-fullinfo 自己対局（iterations=20、各組合せ 1 seed）: 勝者・決着理由・ターン・VP・全コマンド列・終局技術・霧設定を比較 — ${part(r.mcts)}`,
      `- (b) noisy-heuristic 旧経路コマンド列の両エンジン再生（各組合せ ${args.paritySeeds} seed）: 各手の受理・イベント列・状態ダイジェスト・終局を比較（島経路のみの表現キー ${[...ISLAND_ONLY_KEYS].join("・")} は除外） — ${part(r.replay)}`,
      `- 参考（合否外）: noisy-heuristic 自己対局を両経路で直接比べた一致 ${r.noisyDirectMatches}/${r.replay.games} 局。不一致は AI 観測入力の差（島経路の PublicRulesetView が文明常在効果 iron_atk を公開し、src/core/ai.ts islandMeleeCandidates の hasHiddenUncertainty 減点 4×caution が次点以下の softmax 確率を変える。最上位候補は同一）で、エンジン差ではない（(b) で確認）`,
      `- 総合: ${pass ? "PASS" : "FAIL"}`,
      "",
    ].join("\n")
    if (args.out !== null) {
      mkdirSync(dirname(args.out), { recursive: true })
      writeFileSync(args.out, text, "utf8")
    }
    process.stdout.write(text)
    if (!pass) process.exitCode = 1
    return
  }
  const range = args.phase === "holdout" ? HOLDOUT_RANGE : SEARCH_RANGE
  const other = args.phase === "holdout" ? SEARCH_RANGE : HOLDOUT_RANGE
  const salt = args.phase === "holdout" ? HOLDOUT_SALT_VALUE : SEARCH_SALT
  const reports: IslandReport[] = []
  for (const island of args.islands) {
    const defs = cellDefs(island, args)
    const tasks: IslandTask[] = []
    const owner: number[] = []
    defs.forEach((def, i) => {
      for (const t of buildTasks(island, def, args, range, salt)) {
        // 防御: 使う seed が自フェーズ範囲内で、他フェーズ範囲と交わらないこと
        if (t.seeds.some((s) => !inRange(s, range) || inRange(s, other))) fail("シード分離違反")
        tasks.push(t)
        owner.push(i)
      }
    })
    process.stderr.write(`${island}: ${defs.length} セル・${tasks.length} 塊\n`)
    const parts = await runTasks(tasks, args.jobs)
    const byCell: IslandGame[][] = defs.map(() => [])
    parts.forEach((games, i) => byCell[owner[i]].push(...games))
    const manifest = applyIslandPatch(getCoreIslandManifest(island), args.patch[island])
    const cells = defs.map((def, i) => {
      const st = stats(byCell[i])
      return { def, stats: st, checks: checksFor(island, def, st, byCell[i]) }
    })
    reports.push({
      island,
      rulesetRevision: computeDefinitionRevision(manifest.ruleset),
      scenarioRevision: computeDefinitionRevision(manifest.scenario),
      patch: args.patch[island],
      cells,
      mech: mechSummary(
        island,
        defs.map((def, i) => ({ def, games: byCell[i] })),
      ),
    })
  }
  const elapsed = (Date.now() - started) / 1000
  const md = toMarkdown(args, range, reports, elapsed)
  if (args.out !== null) {
    mkdirSync(dirname(args.out), { recursive: true })
    writeFileSync(args.out, md, "utf8")
  }
  process.stdout.write(md)
  if (args.json !== null) {
    mkdirSync(dirname(args.json), { recursive: true })
    writeFileSync(
      args.json,
      `${JSON.stringify({ args: { ...args, patch: args.patch }, seedRanges: { search: SEARCH_RANGE, holdout: HOLDOUT_RANGE, paritySeedStart: PARITY_SEED_START }, elapsedSec: elapsed, reports }, null, 2)}\n`,
      "utf8",
    )
  }
  const allPass = reports.every((r) => r.cells.every((c) => c.checks.every((ch) => ch.pass)))
  process.stderr.write(`総合判定: ${allPass ? "PASS" : "FAIL"}\n`)
  if (args.phase === "holdout" && !allPass) process.exitCode = 1
}

await main()
