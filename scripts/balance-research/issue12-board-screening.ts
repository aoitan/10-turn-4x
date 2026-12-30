// Issue #12（M17-D06）: 生成盤面の100盤面生成・検品。
//
// 使い方（リポジトリの根から。Node 24。逐次実行）:
//   node scripts/balance-research/issue12-board-screening.ts                       # 標準（主型 chokepoint_archipelago、100盤面 × 40局）
//   node scripts/balance-research/issue12-board-screening.ts --archetype all       # 参考: 3型すべて
//   node scripts/balance-research/issue12-board-screening.ts --boards 10 --games 5 # 試運転
//   node scripts/balance-research/issue12-board-screening.ts --out scripts/balance-research/results/issue-12-board-screening.md
//
// 盤面シード: 20460000〜20460099（既存帯 〜20459999 と重ならない新規帯）。
// 対局シード: 20461000〜20461019（全盤面で共通。各シードを席交換対で2局 = 各盤面 40局）。
// 情報前提（InfoRegime）: observation_only_fog_on（霧あり・観測射影のみ）。両席 noisy-heuristic（balanced）、無印文明（astral_none）ミラー。
// 標準の対戦条件（#7 / M17-D02）: searchSeed = deriveSearchSeed(SEARCH_SALT, seed)、2局目は swapSearchStreams（M14 型の席交換）。
//   A は先手のままなので、ミラーの A席スコアは先手優位を含む。生成盤面の合格帯は 40.0〜60.0%（M17-D02）。
// 島: astral_sanctuary（拡張効果のない基準島。#7 の固定盤面の基準線 56.5%、N=400）。比較のため固定 6×6 盤面も同じ対局シードで回す。
//
// 検品:
//   1) 構造: 全盤面で measureBoardStructure の違反0件と validateCoreIslandManifest の通過、試行回数 < MAX_GENERATION_ATTEMPTS。
//   2) 席の偏り: 各盤面 40局の A席スコア（勝ち1・引分0.5）が 40.0〜60.0% なら合格。外れたら「A席優勢 / B席優勢」。
//   3) 盤面の特徴（陸マス・首都間距離・行列数）別の合格率と、決着理由の内訳。
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import {
  BOARD_ARCHETYPES,
  BOARD_ARCHETYPE_IDS,
  DEFAULT_BOARD_ARCHETYPE_ID,
  MAX_GENERATION_ATTEMPTS,
  generateBoardWithInfo,
  measureBoardStructure,
} from "../../src/core/board-generator.ts"
import type { BoardArchetypeId, BoardStructureReport } from "../../src/core/board-generator.ts"
import type { CoreIslandManifest } from "../../src/core/extension-types.ts"
import { validateCoreIslandManifest } from "../../src/core/island-validator.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { VictoryReason } from "../../src/core/types.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import type { RuleSweepVariant } from "../../src/sim/types.ts"
import { deriveSearchSeed } from "./lib/m14-balance-stats.ts"

export const DEFAULT_BOARD_SEED = 20460000
export const DEFAULT_BOARDS = 100
export const DEFAULT_GAME_SEED = 20461000
export const DEFAULT_GAME_SEEDS = 20
export const SEARCH_SALT = 0x9b1e0012
export const ISLAND_ID = "astral_sanctuary"
export const CIV = "astral_none"
/** 生成盤面の合格帯（M17-D02）。 */
export const PASS_BAND = Object.freeze({ min: 40, max: 60 })
/** #7（M17-D02）の固定盤面の基準線（astral、席交換対 N=400）。 */
export const FIXED_BASELINE_PCT = 56.5

const VARIANT: RuleSweepVariant = Object.freeze({
  id: "issue12",
  group: "custom",
  label: "issue12",
  description: "島マニフェスト標準ルール（霧あり）",
  fogEnabled: true,
  configOverrides: {},
})

export interface BoardResult {
  readonly seed: number
  readonly scenarioId: string
  readonly revision: string
  readonly attempt: number
  readonly structure: BoardStructureReport
  readonly validatorOk: boolean
  readonly games: number
  readonly aScorePct: number
  readonly reasons: Readonly<Partial<Record<VictoryReason, number>>>
  readonly verdict: "pass" | "structure" | "seatA" | "seatB"
}

function playBoard(manifest: CoreIslandManifest, gameSeeds: readonly number[]): { aScorePct: number; reasons: Partial<Record<VictoryReason, number>> } {
  let score = 0
  let n = 0
  const reasons: Partial<Record<VictoryReason, number>> = {}
  for (const seed of gameSeeds) {
    for (const swap of [false, true]) {
      const r = playSimMatch({
        island: { manifest, civA: CIV, civB: CIV },
        variant: VARIANT,
        seed,
        policyA: "noisy-heuristic",
        policyB: "noisy-heuristic",
        profileA: "balanced",
        profileB: "balanced",
        searchSeed: deriveSearchSeed(SEARCH_SALT, seed),
        swapSearchStreams: swap,
      })
      if (r.infoRegime !== "observation_only_fog_on") throw new Error(`情報前提が違う: ${r.infoRegime}`)
      score += r.winner === "WinnerA" ? 1 : r.winner === "WinnerB" ? 0 : 0.5
      n++
      reasons[r.victoryReason] = (reasons[r.victoryReason] ?? 0) + 1
    }
  }
  return { aScorePct: (100 * score) / n, reasons }
}

export function screenBoard(archetypeId: BoardArchetypeId, seed: number, gameSeeds: readonly number[]): BoardResult {
  const base = getCoreIslandManifest(ISLAND_ID)
  const { scenario, attempt } = generateBoardWithInfo(base, archetypeId, seed)
  const structure = measureBoardStructure(scenario)
  let validatorOk = true
  try {
    validateCoreIslandManifest({ ...base, scenario })
  } catch {
    validatorOk = false
  }
  const structural = structure.violations.length === 0 && validatorOk && attempt < MAX_GENERATION_ATTEMPTS
  const { aScorePct, reasons } = playBoard({ ...base, scenario }, gameSeeds)
  const verdict = !structural ? "structure" : aScorePct > PASS_BAND.max ? "seatA" : aScorePct < PASS_BAND.min ? "seatB" : "pass"
  return { seed, scenarioId: scenario.id, revision: scenario.revision, attempt, structure, validatorOk, games: gameSeeds.length * 2, aScorePct, reasons, verdict }
}

interface Options {
  readonly archetypes: readonly BoardArchetypeId[]
  readonly boards: number
  readonly boardSeed: number
  readonly games: number
  readonly gameSeed: number
  readonly out?: string
}

function parseArgs(argv: readonly string[]): Options {
  let archetypes: BoardArchetypeId[] = [DEFAULT_BOARD_ARCHETYPE_ID]
  let boards = DEFAULT_BOARDS
  let boardSeed = DEFAULT_BOARD_SEED
  let games = DEFAULT_GAME_SEEDS
  let gameSeed = DEFAULT_GAME_SEED
  let out: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--archetype") {
      const v = argv[++i]
      archetypes = v === "all" ? [...BOARD_ARCHETYPE_IDS] : [v as BoardArchetypeId]
      if (!archetypes.every((x) => (BOARD_ARCHETYPE_IDS as readonly string[]).includes(x))) throw new RangeError(`不明な型: ${v}`)
    } else if (a === "--boards") boards = Number(argv[++i])
    else if (a === "--board-seed") boardSeed = Number(argv[++i])
    else if (a === "--games") games = Number(argv[++i])
    else if (a === "--game-seed") gameSeed = Number(argv[++i])
    else if (a === "--out") out = argv[++i]
    else throw new RangeError(`不明な引数: ${a}`)
  }
  return { archetypes, boards, boardSeed, games, gameSeed, ...(out !== undefined ? { out } : {}) }
}

const fmt = (v: number): string => v.toFixed(1)
const pct = (k: number, n: number): string => `${k}/${n}（${fmt((100 * k) / Math.max(1, n))}%）`
const REASONS: readonly VictoryReason[] = ["CapitalFall", "EconomicVictory", "ScienceVictory", "VpVictory", "Draw"]

function groupPassRate(results: readonly BoardResult[], key: (r: BoardResult) => string): string {
  const groups = new Map<string, BoardResult[]>()
  for (const r of results) groups.set(key(r), [...(groups.get(key(r)) ?? []), r])
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, rs]) => {
      const mean = rs.reduce((s, r) => s + r.aScorePct, 0) / rs.length
      return `${k}: ${pct(rs.filter((r) => r.verdict === "pass").length, rs.length)}・平均A席 ${fmt(mean)}%`
    })
    .join(" ／ ")
}

function reportArchetype(archetypeId: BoardArchetypeId, results: readonly BoardResult[], lines: string[]): void {
  const n = results.length
  const count = (v: BoardResult["verdict"]): number => results.filter((r) => r.verdict === v).length
  const structuralOk = results.filter((r) => r.structure.violations.length === 0 && r.validatorOk && r.attempt < MAX_GENERATION_ATTEMPTS).length
  const scores = results.map((r) => r.aScorePct).sort((a, b) => a - b)
  const mean = scores.reduce((s, v) => s + v, 0) / n
  const q = (p: number): number => scores[Math.min(n - 1, Math.floor(p * (n - 1)))]
  const allReasons: Partial<Record<VictoryReason, number>> = {}
  for (const r of results) for (const [k, v] of Object.entries(r.reasons)) allReasons[k as VictoryReason] = (allReasons[k as VictoryReason] ?? 0) + (v as number)
  const totalGames = results.reduce((s, r) => s + r.games, 0)
  lines.push(`## ${archetypeId}（${BOARD_ARCHETYPES[archetypeId].label}）`)
  lines.push("")
  lines.push(`- 構造制約＋validateCoreIslandManifest: ${pct(structuralOk, n)}（最大試行 ${Math.max(...results.map((r) => r.attempt)) + 1} 回）`)
  lines.push(`- **A席スコア 40.0〜60.0% の合格率: ${pct(count("pass"), n)}**`)
  lines.push(`- 不合格理由: A席優勢（>60%）${count("seatA")}・B席優勢（<40%）${count("seatB")}・構造 ${count("structure")}`)
  lines.push(`- A席スコア: 平均 ${fmt(mean)}%・最小 ${fmt(scores[0])}%・四分位 ${fmt(q(0.25))} / ${fmt(q(0.5))} / ${fmt(q(0.75))}%・最大 ${fmt(scores[n - 1])}%`)
  lines.push(`- 決着理由（${totalGames}局）: ${REASONS.map((k) => `${k} ${fmt((100 * (allReasons[k] ?? 0)) / totalGames)}%`).join("・")}`)
  lines.push(`- 首都間距離別: ${groupPassRate(results, (r) => `距離${String(r.structure.capitalDistance)}`)}`)
  lines.push(`- 陸マス別: ${groupPassRate(results, (r) => (r.structure.landTiles <= 21 ? "陸18〜21" : r.structure.landTiles <= 24 ? "陸22〜24" : "陸25〜28"))}`)
  lines.push(`- 行列数別: ${groupPassRate(results, (r) => `${r.structure.rows}×${r.structure.cols}`)}`)
  const passed = results.filter((r) => r.verdict === "pass").sort((a, b) => Math.abs(a.aScorePct - 50) - Math.abs(b.aScorePct - 50))
  const biased = results.filter((r) => r.verdict === "seatA" || r.verdict === "seatB").sort((a, b) => Math.abs(b.aScorePct - 50) - Math.abs(a.aScorePct - 50))
  const row = (r: BoardResult): string =>
    `| ${r.seed} | ${r.structure.rows}×${r.structure.cols} | ${r.structure.landTiles} | ${String(r.structure.capitalDistance)} | ${String(r.structure.landCapitalDistance)} | ${r.structure.ruins} | ${r.structure.resources} | ${fmt(r.aScorePct)}% | ${REASONS.map((k) => r.reasons[k] ?? 0).join("/")} | \`${r.revision}\` |`
  const header = "| 盤面シード | 行×列 | 陸 | 首都距離 | 陸路距離 | 遺跡 | 資源 | A席 | 陥落/経済/科学/VP/引分 | revision |\n|---|---|---|---|---|---|---|---|---|---|"
  lines.push("")
  lines.push("合格シード例（50% に近い順、最大8）:")
  lines.push("")
  lines.push(header)
  for (const r of passed.slice(0, 8)) lines.push(row(r))
  lines.push("")
  lines.push("比較用の偏りシード例（50% から遠い順、最大6）:")
  lines.push("")
  lines.push(header)
  for (const r of biased.slice(0, 6)) lines.push(row(r))
  lines.push("")
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2))
  const started = Date.now()
  const gameSeeds = Array.from({ length: opts.games }, (_, i) => opts.gameSeed + i)
  const lines: string[] = []
  lines.push("# Issue #12 生成盤面の検品")
  lines.push("")
  lines.push(
    `情報前提 \`observation_only_fog_on\`・両席 noisy-heuristic（balanced）・${ISLAND_ID} 無印（${CIV}）ミラー・席交換対（M14 型、探索塩 0x${SEARCH_SALT.toString(16)}）。` +
      `盤面シード ${opts.boardSeed}〜${opts.boardSeed + opts.boards - 1}、対局シード ${opts.gameSeed}〜${opts.gameSeed + opts.games - 1}（各盤面 ${opts.games * 2}局）。合格帯 ${PASS_BAND.min}.0〜${PASS_BAND.max}.0%（M17-D02）。`,
  )
  lines.push("")
  const fixed = playBoard(getCoreIslandManifest(ISLAND_ID), gameSeeds)
  lines.push(
    `比較: 固定 6×6 盤面（同じ対局シード、${opts.games * 2}局）の A席 ${fmt(fixed.aScorePct)}%（#7 の基準線 ${FIXED_BASELINE_PCT}%、N=400）。決着理由 ${REASONS.map((k) => `${k} ${fixed.reasons[k] ?? 0}`).join("・")}`,
  )
  lines.push("")
  for (const archetypeId of opts.archetypes) {
    const results: BoardResult[] = []
    for (let i = 0; i < opts.boards; i++) {
      results.push(screenBoard(archetypeId, opts.boardSeed + i, gameSeeds))
      process.stderr.write(`\r  ${archetypeId} ${i + 1}/${opts.boards}`)
    }
    process.stderr.write("\n")
    reportArchetype(archetypeId, results, lines)
  }
  lines.push(`所要: ${Math.round((Date.now() - started) / 1000)}s`)
  const text = lines.join("\n") + "\n"
  console.log(text)
  if (opts.out !== undefined) {
    mkdirSync(dirname(resolve(opts.out)), { recursive: true })
    writeFileSync(resolve(opts.out), text)
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) main()
