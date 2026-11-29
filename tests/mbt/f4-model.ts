// M4a F4（formal/f4_domestic_combat.qnt）の定数を TS 側に写したものと、.qnt のソースから同じ定数を読み出す小さなパーサー。
// 値がソースと一致することは tests/mbt/f4-model.test.ts で確かめる（M4a-T01-report.md §6 の換算表）。
//
// - BOARD_2X6_F4 は TS の盤面プリセットにないので、BoardPreset をここで組み立てて createInitialState の第3引数に渡す
//   （boardId は型のためのラベルで、規則は board だけを読む）。
// - F4_MODEL_CONFIG は M4a の値（M4A_RULE_CONFIG。M4b で DEFAULT_RULE_CONFIG が M4b 値になったため固定する）に、モデル用に縮めた8項目と MAX_TURNS を重ねた RuleConfig になる。
//   会心は形式モデルでは非決定なので、既定の critRatePercent は 0 にしておき、照合時に1回の攻撃だけ 0 か 100 に差し替える。
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { buildHexGrid } from "../../src/core/map-graph.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { M4A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { BoardId, LandFeature, PlayerId, Terrain, TileId } from "../../src/core/types.ts"

/** 形式モデルの部隊 ID 枠（1陣営3体: 初期2体＋徴兵の予備1体）。 */
export const F4_UNIT_IDS = ["A0", "A1", "A2", "B0", "B1", "B2"] as const
export const F4_PLAYERS = ["A", "B"] as const

/** createInitialState に渡すラベル（BoardId 型のため。規則は board だけを読む）。 */
export const F4_BOARD_LABEL: BoardId = "grid2x4_hex"

const TERRAIN: readonly Terrain[] = ["Land", "Land", "Land", "Land", "Land", "Sea", "Sea", "Land", "Land", "Land", "Land", "Land"]
const FEATURES: readonly LandFeature[] = [
  "Plain", "Resource", "Hill", "Ruins", "Forest", "Plain", "Plain", "Forest", "Ruins", "Hill", "Resource", "Plain",
]

/** formal BOARD_2X6_F4（2行×6列 odd-r）。 */
export const F4_BOARD: BoardPreset = Object.freeze({
  boardId: F4_BOARD_LABEL,
  label: "MBT 用 2×6（formal BOARD_2X6_F4）",
  graph: buildHexGrid({ rows: 2, cols: 6, terrain: TERRAIN, landFeatures: FEATURES, offset: "odd-r" }),
  capitals: Object.freeze({ A: 0, B: 11 }),
  initialOwners: new Map(
    Array.from({ length: 12 }, (_, id): [TileId, PlayerId | null] => [id, id <= 1 ? "A" : id >= 10 ? "B" : null]),
  ),
  initialUnits: Object.freeze({ A0: 0, A1: 1, B0: 11, B1: 10 }),
  mirrorMap: new Map(Array.from({ length: 12 }, (_, id) => [id, 11 - id])),
})

/** F4Config のキー → RuleConfig のキー（M4a-T01-report.md §6）。 */
export const F4_CONFIG_KEY_TO_RULE = {
  slotsPerTurn: "slotsPerTurn",
  slotThresholds: "treasurySlotThresholds",
  initialTreasury: "initialTreasury",
  initialScience: "initialScience",
  connectedIncome: "connectedIncome",
  enclaveIncome: "enclaveIncome",
  firstArrivalIncome: "firstArrivalIncome",
  healAmount: "healAmount",
  capitalScience: "capitalScienceIncome",
  forestReduce: "forestDefenseReduction",
  hillBonus: "hillAttackBonus",
  defenseReduce: "defenseFacilityReduction",
  critBonus: "critBonusDamage",
  resFirstT: "resourceFirstArrivalTreasury",
  resConnT: "resourceBonusTreasury",
  resEncT: "resourceEnclaveBonusTreasury",
  resFirstS: "resourceFirstArrivalScience",
  resConnS: "resourceScienceConnected",
  resEncS: "resourceScienceEnclave",
  ruinsT: "ruinsExploreTreasury",
  ruinsS: "ruinsExploreScience",
  ecoCost: "economicFacilityCost",
  sciCost: "scienceFacilityCost",
  defCost: "defenseFacilityCost",
  ecoConn: "economicFacilityIncome",
  ecoEnc: "economicFacilityEnclaveIncome",
  sciConn: "scienceFacilityOutput",
  sciEnc: "scienceFacilityEnclaveOutput",
  recruitCost: "recruitCost",
  misfireT: "recruitMisfireTreasuryBonus",
  misfireS: "recruitMisfireScienceBonus",
  vpConnected: "vpPerConnectedTile",
  vpEnclave: "vpPerEnclaveTile",
  vpTreasury: "vpPerTreasury",
  vpDefeat: "vpPerDefeat",
  vpFacility: "vpPerFacility",
  vpScience: "vpPerScience",
  vpRuins: "vpPerRuins",
  economicTiles: "economicVictoryTiles",
  economicTreasury: "economicVictoryTreasury",
} as const satisfies Record<string, keyof RuleConfig>

/** f4_types の機械定数 → RuleConfig のキー。 */
export const F4_MACHINE_CONSTANTS = {
  INITIAL_HP: ["initialHp", 4],
  ATK: ["attackPower", 2],
  MOVE_LIMIT: ["moveLimit", 2],
  ROAD_THRESHOLD: ["roadThreshold", 2],
  OFF_BOARD: ["offBoardTileId", -1],
} as const satisfies Record<string, readonly [keyof RuleConfig, number]>

/** F4_MODEL_CONFIG が M4a の既定値から縮めた項目（RuleConfig のキーで書く）。 */
export const F4_MODEL_RULE_OVERRIDES: Partial<RuleConfig> = Object.freeze({
  initialTreasury: 4,
  economicFacilityCost: 4,
  scienceFacilityCost: 4,
  defenseFacilityCost: 4,
  recruitCost: 4,
  treasurySlotThresholds: Object.freeze([6, 12]),
  economicVictoryTiles: 5,
  economicVictoryTreasury: 20,
})

/** インスタンスの RuleConfig。会心は照合時に1回ずつ差し替えるので、ここでは 0（会心なし）。 */
export function f4RuleConfig(maxTurns: number): RuleConfig {
  return createRuleConfig({ ...M4A_RULE_CONFIG, ...F4_MODEL_RULE_OVERRIDES, maxTurns, critRatePercent: 0 })
}

export interface F4Instance {
  /** モジュールを定義しているファイル（リポジトリ相対）。 */
  readonly source: string
  readonly maxTurns: number
  readonly plottable: readonly string[]
  readonly recruiters: readonly string[]
  readonly allowCrit: boolean
}

/**
 * TS と照合する f4_machine のインスタンス（どれも BOARD_2X6_F4・CFG = F4_MODEL_CONFIG・TRACK_SNAPSHOT = true・TRAFFIC_CAP = NO_TRAFFIC_CAP）。
 * 値はソースと一致することをテストで確かめる。f4_ten_turns は通行回数を頭打ちにし要約も持たない縮約なので照合しない。
 */
export const F4_INSTANCES = {
  f4_mbt: { source: "formal/f4_domestic_combat.qnt", maxTurns: 2, plottable: F4_UNIT_IDS, recruiters: F4_PLAYERS, allowCrit: true },
  f4_main: { source: "formal/f4_domestic_combat.qnt", maxTurns: 1, plottable: F4_UNIT_IDS, recruiters: F4_PLAYERS, allowCrit: true },
  f4_two_turns: { source: "formal/f4_domestic_combat.qnt", maxTurns: 2, plottable: ["A1", "B1"], recruiters: [], allowCrit: true },
  f4_recruit: { source: "formal/f4_domestic_combat.qnt", maxTurns: 2, plottable: ["A1", "A2"], recruiters: ["A"], allowCrit: false },
  f4_witnesses_main: {
    source: "formal/witnesses/f4_witnesses.qnt", maxTurns: 3, plottable: ["A0", "A1", "A2", "B1"], recruiters: F4_PLAYERS, allowCrit: false,
  },
  f4_witnesses_facility: { source: "formal/witnesses/f4_witnesses.qnt", maxTurns: 4, plottable: ["A1", "B1"], recruiters: [], allowCrit: false },
  f4_witnesses_crit: { source: "formal/witnesses/f4_witnesses.qnt", maxTurns: 1, plottable: ["A1", "B1"], recruiters: [], allowCrit: true },
  f4_combat_mbt: { source: "tests/mbt/models/f4_combat_mbt.qnt", maxTurns: 3, plottable: F4_UNIT_IDS, recruiters: [], allowCrit: true },
} as const satisfies Readonly<Record<string, F4Instance>>
export type F4InstanceName = keyof typeof F4_INSTANCES

// ---- .qnt ソースの読み出し（照合テスト用） ----

const ROOT = fileURLToPath(new URL("../../", import.meta.url))
export const readSource = (path: string): string => readFileSync(`${ROOT}${path}`, "utf8")

/** `pure val NAME ... = {` から対応する `}` までの本文。 */
export function blockOf(text: string, header: string): string {
  const start = text.indexOf(header)
  if (start < 0) throw new Error(`${header} が見つかりません`)
  const open = text.indexOf("{", start + header.length - 1)
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++
    else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i)
  }
  throw new Error(`${header} の本文が閉じていません`)
}

const setOfInts = (text: string): number[] =>
  text.trim() === "" ? [] : text.split(",").map((s) => Number(s.trim())).sort((a, b) => a - b)

/** F4Config のレコード本文（`key: 数値` と `key: Set(...)`、スプレッドは読み飛ばす）。 */
export function parseConfigRecord(body: string): Record<string, number | number[]> {
  const out: Record<string, number | number[]> = {}
  for (const m of body.matchAll(/(\w+):\s*(Set\(([^)]*)\)|-?\d+)/g)) {
    const [, key, raw, inner] = m as unknown as [string, string, string, string | undefined]
    out[key] = raw.startsWith("Set(") ? setOfInts(inner ?? "") : Number(raw)
  }
  return out
}

export interface ParsedBoard {
  readonly edges: [number, number][]
  readonly terrain: Record<number, string>
  readonly feature: Record<number, string>
  readonly capitals: Record<string, number>
  readonly territory: Record<number, string | null>
  readonly placement: Record<string, number>
  readonly rows: number
  readonly cols: number
}

/** `name: Set(...)` / `name: Map(...)` の括弧の中身（入れ子の括弧を数える）。 */
const sectionOf = (body: string, name: string): string => {
  const at = body.search(new RegExp(`\\b${name}:\\s*(?:Set|Map)\\(`))
  if (at < 0) throw new Error(`BOARD_2X6_F4 に ${name} がありません`)
  const open = body.indexOf("(", at)
  let depth = 0
  for (let i = open; i < body.length; i++) {
    if (body[i] === "(") depth++
    else if (body[i] === ")" && --depth === 0) return body.slice(open + 1, i)
  }
  throw new Error(`BOARD_2X6_F4 の ${name} が閉じていません`)
}

/** formal BOARD_2X6_F4 を読み出す。 */
export function parseF4Board(text: string): ParsedBoard {
  const body = blockOf(text, "pure val BOARD_2X6_F4: F4Board = {")
  const edges = [...sectionOf(body, "edges").matchAll(/\((\d+),\s*(\d+)\)/g)].map((m) => [Number(m[1]), Number(m[2])] as [number, number])
  const pairs = (section: string, value: string): Record<number, string> =>
    Object.fromEntries([...section.matchAll(new RegExp(`(\\d+)\\s*->\\s*(${value})`, "g"))].map((m) => [Number(m[1]), m[2] as string]))
  const territory = Object.fromEntries(
    [...sectionOf(body, "territory").matchAll(/(\d+)\s*->\s*(None|Some\("([AB])"\))/g)].map((m) => [Number(m[1]), m[3] ?? null]),
  )
  const named = (section: string): Record<string, number> =>
    Object.fromEntries([...section.matchAll(/"(\w+)"\s*->\s*(\d+)/g)].map((m) => [m[1] as string, Number(m[2])]))
  return {
    rows: Number(/rows:\s*(\d+)/.exec(body)?.[1]),
    cols: Number(/cols:\s*(\d+)/.exec(body)?.[1]),
    edges,
    terrain: pairs(sectionOf(body, "terrain"), "Land|Sea|Mountain"),
    feature: pairs(sectionOf(body, "feature"), "Plain|Forest|Hill|Resource|Ruins"),
    capitals: named(sectionOf(body, "capitals")),
    territory,
    placement: named(sectionOf(body, "placement")),
  }
}

/** `pure val NAME = 数値` の値。 */
export function pureInt(text: string, name: string): number {
  const m = new RegExp(`pure val ${name}(?::\\s*\\w+)?\\s*=\\s*(-?\\d+)`).exec(text)
  if (m === null) throw new Error(`pure val ${name} がありません`)
  return Number(m[1])
}

/** `pure val NAME: Set[...] = Set("A0", ...)` の文字列集合。 */
export function pureStringSet(text: string, name: string): string[] {
  const m = new RegExp(`pure val ${name}(?::\\s*[^=]+)?=\\s*Set\\(([^)]*)\\)`).exec(text)
  if (m === null) throw new Error(`pure val ${name} がありません`)
  return [...(m[1] as string).matchAll(/"(\w+)"/g)].map((x) => x[1] as string).sort()
}

/** モジュール `name` が f4_machine に渡す定数（`KEY = 値` の生テキスト）。 */
export function machineParamsOf(text: string, module: string): Record<string, string> {
  const start = text.indexOf(`module ${module} {`)
  if (start < 0) throw new Error(`module ${module} がありません`)
  const open = text.indexOf("import f4_machine(", start)
  const close = text.indexOf(").*", open)
  const body = text.slice(open + "import f4_machine(".length, close)
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(\w+)\s*=\s*(Set\([^)]*\)|[\w"]+)/g)) out[m[1] as string] = m[2] as string
  return out
}

/** Quint の `Set("A1", "B1")`・`UNIT_IDS`・`PLAYERS` を文字列の配列にする。 */
export function stringSetValue(raw: string): string[] {
  if (raw === "UNIT_IDS") return [...F4_UNIT_IDS].sort()
  if (raw === "PLAYERS") return [...F4_PLAYERS].sort()
  const m = /^Set\(([^)]*)\)$/.exec(raw)
  if (m === null) throw new Error(`集合ではありません: ${raw}`)
  return [...(m[1] as string).matchAll(/"(\w+)"/g)].map((x) => x[1] as string).sort()
}
