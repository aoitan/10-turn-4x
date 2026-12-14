// M14-WP5: 島2『黒煙の歯車要塞島』・島3『胞子回廊の菌糸島』の二段階バランス検証（ロードマップ §4.3 の 4 対戦セル）と、
// 島1『星冠の白亜神域』の M10_RULE_CONFIG 決定論一致スモーク。
//
// 使い方（リポジトリの根から。Node 24）:
//   探索（調整用。--patch でパラメータ候補を試せる）:
//     node scripts/balance-research/m14-island-balance.ts --phase search --island ferro_cogs [--cells 1,2,3,4] [--patch <json>] [--n1 60 --n2 400 --n3 100 --n4 20]
//   ホールドアウト（ロック済みソースのみ。--patch は拒否）:
//     node scripts/balance-research/m14-island-balance.ts --phase holdout --island both --out docs/reports/... --json ...
//   島1 決定論一致（4 部構成。全部 PASS でなければ終了コード 1）:
//     node scripts/balance-research/m14-island-balance.ts --phase parity [--out <md>]
//
// シード: 探索は SEARCH_SEED_START から SEARCH_SEED_SPAN 個、ホールドアウトは HOLDOUT_SEED_START（v3）から HOLDOUT_SEED_SPAN 個の
// 互いに素な範囲だけを使う。使用済みの旧ホールドアウト v1（20291500〜20296499）・v2（20331500〜20336499）は RETIRED_HOLDOUT_V1 / V2 として登録し、どのフェーズからも使わない。
// 起動時に 探索 / 廃止 v1 / 廃止 v2 / v3 / パリティ / M10 保存実績 の範囲が互いに素であること、派生探索シードの衝突が 0 件であること、
// 要求局数が範囲に収まることを検査し、違反なら終了コード 2。
// 探索乱数（MCTS / ISMCTS / noisy の手選択）は局 seed とフェーズ別ソルトから導出する独立ストリーム（対局 seed の PRNG とは別系列）。
//
// 全セルで席交換の対（同一 seed を x=A / x=B。x=B の局は探索ストリームも入れ替える swapSearchStreams）。セル1・2 は A席スコアで判定する。
// 情報前提（InfoRegime）: セル1 は mcts-fullinfo 同士（full_info_ignores_fog: ルール上は fogEnabled=true だが探索は霧を無視）、
// セル2・3 は noisy-heuristic 同士（observation_only_fog_on: fogEnabled=true の観測射影のみ）、
// セル4 は ismcts（imperfect_info_fog_on）vs noisy-heuristic（observation_only_fog_on）。各局の席別 InfoRegime を実測で記録・検査する。
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { dirname } from "node:path"
import { Worker } from "node:worker_threads"
import { CIVILIZATION_IDS } from "../../src/core/civilizations.ts"
import { computeDefinitionRevision } from "../../src/core/extension-types.ts"
import { FERRO_BRIDGE_TILES } from "../../src/core/islands/ferro-cogs.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { SimPolicyName } from "../../src/sim/types.ts"
import { ROTATE_PAIRS } from "./lib/m10-game-setup.ts"
import { ISLANDS, OFFICIAL_OUTCOMES, checksFor, countDerivedSeedCollisions, deriveSearchSeed, findRangeOverlap, inRange, pct1, rangeEnd, stats } from "./lib/m14-balance-stats.ts"
import type { CellDef, CellStats, Check, IslandId, SeedRange } from "./lib/m14-balance-stats.ts"
import type { Contestant, IslandGame, IslandPatch, IslandTask } from "./lib/m14-island-worker.ts"
import { applyIslandPatch } from "./lib/m14-island-worker.ts"
import { ISLAND_ONLY_KEYS, M10_CELL1_SPEC, M10_CELL2_SPEC, M10_SAVED_SEED_BASE } from "./lib/m14-parity-worker.ts"
import type { ParityGame, ParityTask } from "./lib/m14-parity-worker.ts"

// ---- シード範囲（探索・廃止 v1・廃止 v2・ホールドアウト v3・パリティは互いに素） ----
export const SEARCH_SEED_START = 20271500
export const SEARCH_SEED_SPAN = 5000
/**
 * 廃止: 旧ホールドアウト v1（20291500〜20296499、ソルト 0x401d0e7）。M14-A2 監査前の席交換なしセル1・2で 1 回使用済み。
 * 席交換ありの再検証では再利用せず、どのフェーズも使わない（重なり・派生衝突の検査対象としてだけ登録する）。
 */
export const RETIRED_HOLDOUT_V1_START = 20291500
export const RETIRED_HOLDOUT_V1_SPAN = 5000
const RETIRED_HOLDOUT_V1_SALT = 0x401d0e7
/**
 * 廃止: 旧ホールドアウト v2（20331500〜20336499、ソルト 0x401d0e9）。席交換あり再検証で n3=400 を 1 回使用済み（軍事 55.1%/55.3% で FAIL）。
 * どのフェーズも使わない（重なり・派生衝突の検査対象としてだけ登録する）。
 */
export const RETIRED_HOLDOUT_V2_START = 20331500
export const RETIRED_HOLDOUT_V2_SPAN = 5000
const RETIRED_HOLDOUT_V2_SALT = 0x401d0e9
/** ホールドアウト v3（完全未使用の新規帯。事前固定の増量局数で 1 回だけ使う）。 */
export const HOLDOUT_SEED_START = 20351500
export const HOLDOUT_SEED_SPAN = 5000
/** 島1 パリティ専用（探索・ホールドアウトとも重ならない）。 */
export const PARITY_SEED_START = 20311500
export const PARITY_SEED_SPAN = 1000
const PARITY_SALT = 0x7a11
const SEARCH_SALT = 0x5ea4c401
const HOLDOUT_SALT_VALUE = 0x401d0eb

type Phase = "search" | "holdout" | "parity"

const CIV_PREFIX: Record<IslandId, string> = { ferro_cogs: "ferro", spore_veins: "spore" }
const SPECIALIZED = ["military", "economic", "science", "scout"] as const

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
  gamesOut: string | null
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
    // 既定をセル1 400・セル3 各 400 へ固定した（WP-5）。M14-A2 以降は全セル席交換の対（セル1 200 seed × 2 席・セル2 500 seed × 2 席）。
    n1: 400,
    n2: 2000,
    n3: 2000,
    n4: 60,
    mctsIterations: 40,
    ismctsIterations: undefined,
    patch: { ferro_cogs: null, spore_veins: null },
    patchPath: null,
    out: null,
    json: null,
    gamesOut: null,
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
      case "--games-out":
        if (value === undefined) fail("--games-out にはパスが必要")
        a.gamesOut = value
        break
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
        a.n1 = int(flag, value, 2)
        break
      case "--n2":
        a.n2 = int(flag, value, 2)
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
  if (a.n1 % 2 !== 0 || a.n2 % 2 !== 0 || a.n3 % 2 !== 0 || a.n4 % 2 !== 0) fail("--n1〜--n4 は席交換の対にするため偶数")
  return a
}

// ---- シード割り当て ----

const SEARCH_RANGE: SeedRange = { name: "探索", start: SEARCH_SEED_START, span: SEARCH_SEED_SPAN }
const RETIRED_HOLDOUT_V1: SeedRange = { name: "廃止ホールドアウト v1", start: RETIRED_HOLDOUT_V1_START, span: RETIRED_HOLDOUT_V1_SPAN }
const RETIRED_HOLDOUT_V2: SeedRange = { name: "廃止ホールドアウト v2", start: RETIRED_HOLDOUT_V2_START, span: RETIRED_HOLDOUT_V2_SPAN }
const HOLDOUT_RANGE: SeedRange = { name: "ホールドアウト v3", start: HOLDOUT_SEED_START, span: HOLDOUT_SEED_SPAN }
const PARITY_RANGE: SeedRange = { name: "パリティ", start: PARITY_SEED_START, span: PARITY_SEED_SPAN }
/** M10 保存実績パリティ（Part 1・2）が使う M10 のホールドアウト seed（M10 Phase A 由来。M14 の各範囲と交わらないこと）。 */
const M10_SAVED_RANGE: SeedRange = { name: "M10 保存実績", start: M10_SAVED_SEED_BASE, span: Math.max(M10_CELL1_SPEC.n, M10_CELL2_SPEC.n / 2) }
const ALL_RANGES: readonly SeedRange[] = [SEARCH_RANGE, RETIRED_HOLDOUT_V1, RETIRED_HOLDOUT_V2, HOLDOUT_RANGE, PARITY_RANGE, M10_SAVED_RANGE]

/** 範囲の互いに素と、派生探索シードの衝突 0 件を起動時に検査する（違反は終了コード 2）。 */
function assertDisjointRanges(): void {
  const overlap = findRangeOverlap(ALL_RANGES)
  if (overlap !== null) fail(`シード範囲が重なっている: ${overlap}`)
  if (new Set([SEARCH_SALT, RETIRED_HOLDOUT_V1_SALT, RETIRED_HOLDOUT_V2_SALT, HOLDOUT_SALT_VALUE, PARITY_SALT]).size !== 5) fail("探索・廃止 v1・廃止 v2・v3・パリティのソルトが重複している")
  const collisions = countDerivedSeedCollisions(
    [
      { range: SEARCH_RANGE, salt: SEARCH_SALT },
      { range: RETIRED_HOLDOUT_V1, salt: RETIRED_HOLDOUT_V1_SALT },
      { range: RETIRED_HOLDOUT_V2, salt: RETIRED_HOLDOUT_V2_SALT },
      { range: HOLDOUT_RANGE, salt: HOLDOUT_SALT_VALUE },
      { range: PARITY_RANGE, salt: PARITY_SALT },
    ],
    deriveSearchSeed,
  )
  if (collisions !== 0) fail(`派生探索シードの衝突 ${collisions} 件`)
}

/** 範囲先頭（+offset）から count 個の連番（範囲超過は終了）。全セルで共通の連番を使う（共通乱数による横並び比較）。 */
function seedsFrom(range: SeedRange, count: number, offset = 0): number[] {
  if (offset + count > range.span) fail(`要求シード ${offset}+${count} が範囲 ${range.span} を超える`)
  return Array.from({ length: count }, (_, i) => range.start + offset + i)
}

// ---- 並列実行 ----

const MCTS_CHUNK = 4
const ISMCTS_CHUNK = 2
const FAST_CHUNK = 100

/** worker プールで tasks を並列実行し、タスク順の結果配列を返す（worker は {index, task} を受けて {index, games|error} を返す）。 */
async function runPool<T, G>(workerUrl: URL, tasks: readonly T[], jobs: number): Promise<G[][]> {
  const parts: G[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const started = Date.now()
  const workerCount = Math.max(1, Math.min(jobs, tasks.length))
  await Promise.all(
    Array.from(
      { length: workerCount },
      () =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(workerUrl)
          const feed = (): void => {
            if (next >= tasks.length) {
              void worker.terminate().then(() => resolve())
              return
            }
            const index = next++
            worker.postMessage({ index, task: tasks[index] })
          }
          worker.on("message", (msg: { index: number; games?: G[]; error?: string }) => {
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

const runTasks = (tasks: readonly IslandTask[], jobs: number): Promise<IslandGame[][]> =>
  runPool<IslandTask, IslandGame>(new URL("./lib/m14-island-worker.ts", import.meta.url), tasks, jobs)

// ---- セル定義 ----

function cellDefs(island: IslandId, args: Args): CellDef[] {
  const p = CIV_PREFIX[island]
  const none = `${p}_none`
  const out: CellDef[] = []
  const C = (policy: SimPolicyName, civ: string): Contestant => ({ policy, civ })
  if (args.cells.includes(1))
    out.push({
      cell: 1,
      key: "cell1",
      label: "セル1 mcts-fullinfo ミラー（無印・席交換）",
      x: C("mcts-fullinfo", none),
      y: C("mcts-fullinfo", none),
      paired: true,
      n: args.n1,
      expectedInfoRegime: { x: "full_info_ignores_fog", y: "full_info_ignores_fog" },
    })
  if (args.cells.includes(2))
    out.push({
      cell: 2,
      key: "cell2",
      label: "セル2 noisy-heuristic ミラー（無印・霧ON・席交換）",
      x: C("noisy-heuristic", none),
      y: C("noisy-heuristic", none),
      paired: true,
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

// ---- 島1 パリティ（4 部構成） ----
//
// いずれも旧経路（grid6x6_hex + M10 の RuleConfig）と島1 マニフェスト（astral_sanctuary）で同じ条件の対局を回し、
// 勝者・決着理由・ターン・VP・全コマンド列・終局技術・霧設定の完全一致を数える（lib/m14-parity-worker.ts）。
//  Part 1: M10 保存実績セル1（mcts-fullinfo・none vs none・seedBase 20261400・N=120・席交換なし・searchSeed なし）。
//          0 不一致に加え、保存値 A勝率 54/120・制覇 26・科学 32・経済 62・VP 0・分 0 と完全一致すること。
//  Part 2: M10 保存実績セル2（heuristic / rotate・mil_combat vs none・seedBase 20261400・N=600・席交換あり。ROTATE_PAIRS は m10-worker と同一）。
//          0 不一致に加え、保存値 軍事 334/600・A席 156/300・B席 178/300 と完全一致すること。
//  Part 3: 25 文明組合せ mcts-fullinfo 自己対局（PARITY_SEED_START、iterations=20）で 0 不一致。
//  Part 4: 25 文明組合せ × paritySeeds の noisy-heuristic 独立自己対局の直接比較（noisyDirectMatches === 全局）と、
//          旧経路コマンド列の両エンジン再生（各手の受理・イベント列・状態ダイジェスト・終局）で 0 不一致。
// M14-A2 Major 2 の修正（src/core/ai.ts hasExtendedScoringEffects）で、拡張効果のない島1 は AI の採点も M10 の評価式に戻るため、
// Part 4 の独立自己対局（softmax 抽選）まで完全一致を合格条件にする。

interface ParityOutcomeCounts {
  readonly aWin: number
  readonly bWin: number
  readonly draw: number
  readonly cap: number
  readonly sci: number
  readonly econ: number
  readonly vp: number
}

interface ParityPartReport {
  readonly part: 1 | 2 | 3 | 4
  readonly title: string
  readonly games: number
  readonly commands: number
  readonly mismatches: number
  readonly detail: string[]
  /** 保存値との照合（Part 1・2 のみ）: 項目名 → { 期待, 旧経路, 島1 }。 */
  readonly saved: { readonly name: string; readonly expected: string; readonly legacy: string; readonly island: string; readonly pass: boolean }[]
  readonly extra: string[]
  readonly pass: boolean
}

const outcomeCounts = (gs: readonly ParityGame[], side: "legacy" | "island"): ParityOutcomeCounts => {
  const w = (g: ParityGame): string => (side === "legacy" ? g.winner : g.islandWinner)
  const r = (g: ParityGame): string => (side === "legacy" ? g.reason : g.islandReason)
  return {
    aWin: gs.filter((g) => w(g) === "WinnerA").length,
    bWin: gs.filter((g) => w(g) === "WinnerB").length,
    draw: gs.filter((g) => w(g) === "Draw").length,
    cap: gs.filter((g) => r(g) === "CapitalFall").length,
    sci: gs.filter((g) => r(g) === "ScienceVictory").length,
    econ: gs.filter((g) => r(g) === "EconomicVictory").length,
    vp: gs.filter((g) => r(g) === "VpVictory").length,
  }
}

/** Part 2 の軍事文明の勝数（席交換: swapped でない局は A 席、swapped の局は B 席が軍事文明）。 */
const civWins = (gs: readonly ParityGame[], side: "legacy" | "island"): { total: number; seatA: number; seatB: number } => {
  const w = (g: ParityGame): string => (side === "legacy" ? g.winner : g.islandWinner)
  const seatA = gs.filter((g) => !g.swapped && w(g) === "WinnerA").length
  const seatB = gs.filter((g) => g.swapped && w(g) === "WinnerB").length
  return { total: seatA + seatB, seatA, seatB }
}

const frac = (k: number, n: number): string => `${k}/${n}（${n === 0 ? "-" : `${((100 * k) / n).toFixed(1)}%`}）`

function partBase(part: 1 | 2 | 3 | 4, title: string, gs: readonly ParityGame[]) {
  const bad = gs.filter((g) => !g.match)
  return {
    part,
    title,
    games: gs.length,
    commands: gs.reduce((a, g) => a + g.commands, 0),
    mismatches: bad.length,
    detail: bad.slice(0, 10).map((g) => `${g.label} seed ${g.seed}${g.swapped ? "（席交換）" : ""}`),
  }
}

function savedCheck(name: string, expected: number, n: number, legacy: number, island: number) {
  return { name, expected: frac(expected, n), legacy: frac(legacy, n), island: frac(island, n), pass: legacy === expected && island === expected }
}

export function summarizeParity(all: readonly ParityGame[], paritySeeds: number): ParityPartReport[] {
  const p1 = all.filter((g) => g.part === 1)
  const p2 = all.filter((g) => g.part === 2)
  const p3 = all.filter((g) => g.part === 3)
  const p4 = all.filter((g) => g.part === 4)
  const out: ParityPartReport[] = []
  {
    const base = partBase(1, `M10 保存実績セル1: mcts-fullinfo 無印ミラー（seedBase ${M10_SAVED_SEED_BASE}・N=${M10_CELL1_SPEC.n}・席交換なし・searchSeed なし・既定 iterations）`, p1)
    const l = outcomeCounts(p1, "legacy")
    const i = outcomeCounts(p1, "island")
    const n = p1.length
    const saved = [
      savedCheck("A勝率", 54, n, l.aWin, i.aWin),
      savedCheck("制覇（CapitalFall）", 26, n, l.cap, i.cap),
      savedCheck("科学（ScienceVictory）", 32, n, l.sci, i.sci),
      savedCheck("経済（EconomicVictory）", 62, n, l.econ, i.econ),
      savedCheck("VP（VpVictory）", 0, n, l.vp, i.vp),
      savedCheck("分（Draw）", 0, n, l.draw, i.draw),
    ]
    const pass = n === M10_CELL1_SPEC.n && base.mismatches === 0 && saved.every((x) => x.pass)
    out.push({ ...base, saved, extra: [], pass })
  }
  {
    const base = partBase(
      2,
      `M10 保存実績セル2: heuristic / rotate・mil_combat vs none（seedBase ${M10_SAVED_SEED_BASE}・N=${M10_CELL2_SPEC.n}・席交換あり・ROTATE_PAIRS ${ROTATE_PAIRS.map(([a, b]) => `${a}/${b}`).join("・")}）`,
      p2,
    )
    const l = civWins(p2, "legacy")
    const i = civWins(p2, "island")
    const n = p2.length
    const half = p2.filter((g) => !g.swapped).length
    const saved = [
      savedCheck("軍事文明の勝数", 334, n, l.total, i.total),
      savedCheck("A席（軍事文明が A）", 156, half, l.seatA, i.seatA),
      savedCheck("B席（軍事文明が B）", 178, n - half, l.seatB, i.seatB),
    ]
    const pass = n === M10_CELL2_SPEC.n && half === n / 2 && base.mismatches === 0 && saved.every((x) => x.pass)
    out.push({ ...base, saved, extra: [], pass })
  }
  {
    const base = partBase(3, `25 文明組合せ mcts-fullinfo 自己対局（seed ${PARITY_SEED_START}・iterations=20・searchSeed あり）`, p3)
    out.push({ ...base, saved: [], extra: [], pass: p3.length === 25 && base.mismatches === 0 })
  }
  {
    const base = partBase(4, `25 文明組合せ noisy-heuristic 独立自己対局（各組合せ ${paritySeeds} seed、seed ${PARITY_SEED_START}〜）`, p4)
    const replayBad = p4.filter((g) => g.replayDiverged !== null)
    const replayCommands = p4.reduce((a, g) => a + (g.replayCommands ?? 0), 0)
    const direct = p4.filter((g) => g.match).length
    const expected = 25 * paritySeeds
    const extra = [
      `独立自己対局の直接比較 noisyDirectMatches = ${direct}/${expected}（${direct === expected ? "全局一致" : "不一致あり"}）`,
      `旧経路コマンド列の両エンジン再生: ${p4.length} 局（${replayCommands} 手）中 不一致 ${replayBad.length} 局${replayBad.length > 0 ? `（${replayBad.slice(0, 10).map((g) => `${g.label} seed ${g.seed}: ${g.replayDiverged}`).join(", ")}）` : ""}（島経路のみの表現キー ${[...ISLAND_ONLY_KEYS].join("・")} は除外）`,
    ]
    out.push({ ...base, saved: [], extra, pass: p4.length === expected && direct === expected && base.mismatches === 0 && replayBad.length === 0 })
  }
  return out
}

function buildParityTasks(paritySeeds: number): ParityTask[] {
  const tasks: ParityTask[] = []
  const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i)
  // 重い Part 1（既定 iterations の mcts-fullinfo）を先頭に置く。
  const p1 = range(M10_CELL1_SPEC.n)
  for (let off = 0; off < p1.length; off += 2) tasks.push({ kind: "m10", part: 1, indices: p1.slice(off, off + 2) })
  for (const a of CIVILIZATION_IDS) for (const b of CIVILIZATION_IDS) tasks.push({ kind: "mcts25", a, b, seed: PARITY_SEED_START })
  const p2 = range(M10_CELL2_SPEC.n)
  for (let off = 0; off < p2.length; off += 50) tasks.push({ kind: "m10", part: 2, indices: p2.slice(off, off + 50) })
  const seeds = Array.from({ length: paritySeeds }, (_, i) => PARITY_SEED_START + i)
  if (seeds.some((x) => !inRange(x, PARITY_RANGE))) fail("パリティ seed が範囲外")
  for (const a of CIVILIZATION_IDS) for (const b of CIVILIZATION_IDS) tasks.push({ kind: "noisy25", a, b, seeds })
  return tasks
}

function parityMarkdown(parts: readonly ParityPartReport[], paritySeeds: number, elapsedSec: number, jobs: number): string {
  const lines: string[] = []
  const pass = parts.every((p) => p.pass)
  lines.push("# 島1 astral_sanctuary と M10 旧経路（grid6x6_hex + M10 の RuleConfig）の決定論一致（4 部構成）", "")
  lines.push(`- 比較キー: 勝者・決着理由・ターン・VP・全コマンド列・終局技術・霧設定（各局で旧経路と島1 の SimMatchResult を比較）`)
  lines.push(`- seed: Part 1・2 は M10 保存実績の ${M10_SAVED_SEED_BASE}〜、Part 3・4 はパリティ専用 ${PARITY_SEED_START}〜（探索・ホールドアウト v1/v2/v3 と非重複）。Part 4 は各組合せ ${paritySeeds} seed`)
  lines.push(`- 所要 ${elapsedSec.toFixed(0)} 秒・${jobs} 並列`, "")
  lines.push("| Part | 内容 | 局数 | 手数（旧経路） | 不一致 | 判定 |")
  lines.push("| --- | --- | ---: | ---: | ---: | --- |")
  for (const p of parts) lines.push(`| ${p.part} | ${p.title} | ${p.games} | ${p.commands} | ${p.mismatches} | ${p.pass ? "PASS" : "FAIL"} |`)
  lines.push("")
  for (const p of parts) {
    lines.push(`## Part ${p.part}`, "", `- ${p.title}`)
    lines.push(`- 旧経路と島1 の対局比較: ${p.games} 局（${p.commands} 手）中 不一致 ${p.mismatches} 局${p.detail.length > 0 ? `（${p.detail.join(", ")}）` : ""}`)
    if (p.saved.length > 0) {
      lines.push("", "| 保存値との照合 | M10 保存値 | 旧経路（再実行） | 島1 | 判定 |", "| --- | ---: | ---: | ---: | --- |")
      for (const x of p.saved) lines.push(`| ${x.name} | ${x.expected} | ${x.legacy} | ${x.island} | ${x.pass ? "一致" : "不一致"} |`)
      lines.push("")
    }
    for (const e of p.extra) lines.push(`- ${e}`)
    lines.push(`- 判定: ${p.pass ? "PASS" : "FAIL"}`, "")
  }
  lines.push(`## 総合: ${pass ? "PASS（全 4 部・0 不一致）" : "FAIL"}`, "")
  return `${lines.join("\n")}\n`
}

async function runParityPhase(args: Args): Promise<boolean> {
  const started = Date.now()
  const tasks = buildParityTasks(args.paritySeeds)
  process.stderr.write(`parity: ${tasks.length} 塊\n`)
  const parts = await runPool<ParityTask, ParityGame>(new URL("./lib/m14-parity-worker.ts", import.meta.url), tasks, args.jobs)
  const summary = summarizeParity(parts.flat(), args.paritySeeds)
  const text = parityMarkdown(summary, args.paritySeeds, (Date.now() - started) / 1000, args.jobs)
  if (args.out !== null) {
    mkdirSync(dirname(args.out), { recursive: true })
    writeFileSync(args.out, text, "utf8")
  }
  if (args.json !== null) {
    mkdirSync(dirname(args.json), { recursive: true })
    writeFileSync(args.json, `${JSON.stringify({ paritySeeds: args.paritySeeds, parts: summary }, null, 2)}\n`, "utf8")
  }
  process.stdout.write(text)
  return summary.every((p) => p.pass)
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
  lines.push(
    `- シード範囲: ${range.name} ${range.start}〜${rangeEnd(range) - 1}（${ALL_RANGES.map((r) => `${r.name} ${r.start}〜${rangeEnd(r) - 1}`).join(" / ")} は互いに素。派生探索シードの衝突 0 件を起動時に検査）`,
  )
  lines.push(
    `- 廃止: 旧ホールドアウト v1 ${RETIRED_HOLDOUT_V1_START}〜${RETIRED_HOLDOUT_V1_START + RETIRED_HOLDOUT_V1_SPAN - 1}（ソルト 0x${RETIRED_HOLDOUT_V1_SALT.toString(16)}）は M14-A2 監査前の席交換なしセル1・2で使用済み、旧ホールドアウト v2 ${RETIRED_HOLDOUT_V2_START}〜${RETIRED_HOLDOUT_V2_START + RETIRED_HOLDOUT_V2_SPAN - 1}（ソルト 0x${RETIRED_HOLDOUT_V2_SALT.toString(16)}）は n3=400 で使用済み（軍事 55.1%/55.3% で FAIL）のため、いずれも再利用しない。ホールドアウトは完全未使用の v3（${HOLDOUT_SEED_START}〜、ソルト 0x${HOLDOUT_SALT_VALUE.toString(16)}）を使う`,
  )
  lines.push(`- 探索乱数: 局 seed とフェーズ別ソルト（${args.phase === "holdout" ? "HOLDOUT" : "SEARCH"}）から導出した独立ストリーム。mcts-fullinfo iterations=${args.mctsIterations}、ismcts ${args.ismctsIterations !== undefined ? `iterations=${args.ismctsIterations}` : "既定設定"}、プロファイル既定（balanced）`)
  lines.push(
    `- 局数: セル1 N=${args.n1}（${args.n1 / 2} seed × 席交換）/ セル2 N=${args.n2}（${args.n2 / 2} seed × 席交換）/ セル3 各 N=${args.n3}（${args.n3 / 2} seed × 席交換）/ セル4 N=${args.n4}（${args.n4 / 2} seed × 席交換）。x=B の局は A/B の探索ストリームを入れ替える（swapSearchStreams）`,
  )
  lines.push(
    `- 集計: 強制終了局は通常集計（N・S・CI・A席スコア・決着内訳・平均T）から外して forced 列に別集計。セル1・2 の合否は A席スコアとその 95%CI、セル1 の決着数は5分類（${OFFICIAL_OUTCOMES.join("・")}）の明示合算`,
  )
  lines.push(`- 所要 ${elapsedSec.toFixed(0)} 秒・${args.jobs} 並列${args.seedOffset !== 0 ? `・seed オフセット +${args.seedOffset}` : ""}${args.patchPath !== null ? `・パッチ ${args.patchPath}` : "・パッチなし（ソースどおり）"}`, "")
  for (const r of reports) {
    lines.push(`## ${r.island}（rulesetRevision ${r.rulesetRevision} / scenarioRevision ${r.scenarioRevision}）`, "")
    if (r.patch !== null) lines.push("```json", JSON.stringify(r.patch), "```", "")
    lines.push("| セル | N（通常/全実行） | x席 A/B | seed 範囲（件数） | InfoRegime（実測・局数） | x勝/分/y勝 | S（x）| 95%CI | A勝/分/B勝 | A席スコア | A席 95%CI | 決着内訳 | 平均T | forced | 判定 |")
    lines.push("| --- | ---: | --- | --- | --- | --- | ---: | --- | --- | ---: | --- | --- | ---: | ---: | --- |")
    for (const c of r.cells) {
      const st = c.stats
      const reasons = Object.entries(st.reasons)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k} ${v}（${pct1(v / st.n)}・${st.meanTurnsByReason[k].toFixed(1)}T）`)
        .join(" / ")
      const regimes = Object.entries(st.infoRegimes).map(([k, v]) => `${k}: ${v}`).join("; ")
      const allPass = c.checks.every((ch) => ch.pass)
      lines.push(
        `| ${c.def.label} | ${st.n}/${st.totalGames} | ${st.xSeatCounts.A}/${st.xSeatCounts.B} | ${st.seeds.min}〜${st.seeds.max}（${st.seeds.count}） | ${regimes} | ${st.winsX}/${st.draws}/${st.winsY} | ${pct1(st.s)} | [${pct1(st.ciLo)}, ${pct1(st.ciHi)}] | ${st.winsA}/${st.draws}/${st.winsB} | ${pct1(st.seatAScore)} | [${pct1(st.seatACiLo)}, ${pct1(st.seatACiHi)}] | ${reasons} | ${st.meanTurns.toFixed(2)} | ${st.forcedCloseCount} | ${allPass ? "PASS" : "FAIL"} |`,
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
    const pass = await runParityPhase(args)
    process.stderr.write(`パリティ総合判定: ${pass ? "PASS" : "FAIL"}\n`)
    if (!pass) process.exitCode = 1
    return
  }
  const range = args.phase === "holdout" ? HOLDOUT_RANGE : SEARCH_RANGE
  const others = ALL_RANGES.filter((r) => r !== range)
  const salt = args.phase === "holdout" ? HOLDOUT_SALT_VALUE : SEARCH_SALT
  const reports: IslandReport[] = []
  const gameLines: string[] = []
  for (const island of args.islands) {
    const defs = cellDefs(island, args)
    const tasks: IslandTask[] = []
    const owner: number[] = []
    defs.forEach((def, i) => {
      for (const t of buildTasks(island, def, args, range, salt)) {
        // 防御: 使う seed が自フェーズ範囲内で、他フェーズ範囲と交わらないこと
        if (t.seeds.some((s) => !inRange(s, range) || others.some((o) => inRange(s, o)))) fail("シード分離違反")
        tasks.push(t)
        owner.push(i)
      }
    })
    process.stderr.write(`${island}: ${defs.length} セル・${tasks.length} 塊\n`)
    const parts = await runTasks(tasks, args.jobs)
    const byCell: IslandGame[][] = defs.map(() => [])
    parts.forEach((games, i) => byCell[owner[i]].push(...games))
    defs.forEach((def, i) => {
      for (const g of byCell[i]) {
        gameLines.push(
          JSON.stringify({ island, cellKey: def.key, seed: g.seed, xSeat: g.xSeat, winner: g.winner, xScore: g.xScore, reason: g.reason, turns: g.turns, forced: g.forced, infoRegimeA: g.infoRegimeA, infoRegimeB: g.infoRegimeB, fogEnabled: g.fogEnabled }),
        )
      }
    })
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
  let gamesSha256: string | null = null
  if (args.gamesOut !== null) {
    const jsonl = gameLines.map((l) => `${l}\n`).join("")
    mkdirSync(dirname(args.gamesOut), { recursive: true })
    writeFileSync(args.gamesOut, jsonl, "utf8")
    gamesSha256 = createHash("sha256").update(jsonl, "utf8").digest("hex")
  }
  if (args.json !== null) {
    mkdirSync(dirname(args.json), { recursive: true })
    writeFileSync(
      args.json,
      `${JSON.stringify(
        {
          ...(args.gamesOut !== null ? { gamesPath: args.gamesOut, gamesSha256 } : {}),
          args: { ...args, patch: args.patch },
          seedRanges: { search: SEARCH_RANGE, retiredHoldoutV1: RETIRED_HOLDOUT_V1, retiredHoldoutV2: RETIRED_HOLDOUT_V2, holdout: HOLDOUT_RANGE, parity: PARITY_RANGE, m10Saved: M10_SAVED_RANGE },
          salts: { search: SEARCH_SALT, retiredHoldoutV1: RETIRED_HOLDOUT_V1_SALT, retiredHoldoutV2: RETIRED_HOLDOUT_V2_SALT, holdout: HOLDOUT_SALT_VALUE, parity: PARITY_SALT },
          elapsedSec: elapsed,
          reports,
        },
        null,
        2,
      )}\n`,
      "utf8",
    )
  }
  const allPass = reports.every((r) => r.cells.every((c) => c.checks.every((ch) => ch.pass)))
  process.stderr.write(`総合判定: ${allPass ? "PASS" : "FAIL"}\n`)
  if (args.phase === "holdout" && !allPass) process.exitCode = 1
}

await main()
