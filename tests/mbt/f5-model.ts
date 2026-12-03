// M4b F5（formal/f5_tech_ranged.qnt）の定数を TS 側に写したものと、.qnt のソースから同じ定数を読み出す小さなパーサー。
// 値がソースと一致することは tests/mbt/f5-model.test.ts で確かめる（M4b-T01-report.md §6 の換算表）。
//
// - BOARD_2X6_F5（F5_BOARD）は TS の盤面プリセットにないので、BoardPreset をここで組み立てて createInitialState の第3引数に渡す
//   （boardId は型のためのラベルで、規則は board だけを読む）。山 2・9、航海可能な海 5・6 を持つ。
// - F5_MODEL_CONFIG は M4b の値（M4B_RULE_CONFIG。M5a で DEFAULT_RULE_CONFIG が霧ありになったため霧なしの M4b 値に固定する）に、モデル用に縮めた13項目と MAX_TURNS を重ねた RuleConfig になる。
//   会心（近接）とファンブル（追加研究）は形式モデルでは非決定なので、既定の critRatePercent・researchFumbleRatePercent は 0 にしておき、
//   照合時に1回の操作だけ 0 か 100 に差し替える。
import { buildHexGrid } from "../../src/core/map-graph.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { M4B_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { BoardId, LandFeature, PlayerId, TechId, Terrain, TileId } from "../../src/core/types.ts"
import { blockOf } from "./f4-model.ts"

/** 形式モデルの部隊 ID 枠（1陣営3体: 初期2体＋徴兵の予備1体）。 */
export const F5_UNIT_IDS = ["A0", "A1", "A2", "B0", "B1", "B2"] as const
export const F5_PLAYERS = ["A", "B"] as const
/** 形式モデルの TECH_IDS（TS の TechId と同じ文字列）。 */
export const F5_TECH_IDS = ["Combat", "Navigation", "Domestic", "Medieval"] as const satisfies readonly TechId[]
/** 形式モデルの NO_TURN（世界初解禁ターンが未設定）。TS では null。 */
export const NO_TURN = 0

/** createInitialState に渡すラベル（BoardId 型のため。規則は board だけを読む）。 */
export const F5_BOARD_LABEL: BoardId = "grid2x4_hex"

const TERRAIN: readonly Terrain[] = ["Land", "Land", "Mountain", "Land", "Land", "Sea", "Sea", "Land", "Land", "Mountain", "Land", "Land"]
const FEATURES: readonly LandFeature[] = [
  "Resource", "Hill", "Plain", "Ruins", "Forest", "Plain", "Plain", "Forest", "Ruins", "Plain", "Hill", "Resource",
]

/** formal BOARD_2X6_F5（2行×6列 odd-r。辺は BOARD_2X6_F4 と同じ）。 */
export const F5_BOARD: BoardPreset = Object.freeze({
  boardId: F5_BOARD_LABEL,
  label: "MBT 用 2×6（formal BOARD_2X6_F5）",
  graph: buildHexGrid({ rows: 2, cols: 6, terrain: TERRAIN, landFeatures: FEATURES, offset: "odd-r" }),
  capitals: Object.freeze({ A: 0, B: 11 }),
  initialOwners: new Map(
    Array.from({ length: 12 }, (_, id): [TileId, PlayerId | null] => [id, id <= 1 ? "A" : id >= 10 ? "B" : null]),
  ),
  initialUnits: Object.freeze({ A0: 0, A1: 1, B0: 11, B1: 10 }),
  mirrorMap: new Map(Array.from({ length: 12 }, (_, id) => [id, 11 - id])),
})
/** formal と同じ名前の別名。 */
export const BOARD_2X6_F5 = F5_BOARD

/** F5Config のキー → RuleConfig のキー（M4b-T01-report.md §6）。F4 の40キー＋ M4b の17キー。 */
export const F5_CONFIG_KEY_TO_RULE = {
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
  // ---- M4b ----
  techEnabled: "techEnabled",
  defenseRequiresCombatTech: "defenseRequiresCombatTech",
  rangedRequiresCombatTech: "rangedRequiresCombatTech",
  seaPassable: "seaPassable",
  combatTechCost: "combatTechCost",
  navigationTechCost: "navigationTechCost",
  domesticTechCost: "domesticTechCost",
  medievalTechCost: "medievalTechCost",
  medievalRequiredTechs: "medievalRequiredTechs",
  techSpreadDelayTurns: "techSpreadDelayTurns",
  domesticFacilityBonus: "domesticFacilityBonus",
  additionalResearchCost: "additionalResearchCost",
  additionalResearchSuccessScience: "additionalResearchSuccessScience",
  additionalResearchFumbleScience: "additionalResearchFumbleScience",
  rangedAttackPower: "rangedAttackPower",
  rangedCounterPower: "rangedCounterPower",
  vpPerTech: "vpPerTech",
} as const satisfies Record<string, keyof RuleConfig>

/** f5_types の機械定数 → RuleConfig のキー。 */
export const F5_MACHINE_CONSTANTS = {
  INITIAL_HP: ["initialHp", 4],
  ATK: ["attackPower", 2],
  MOVE_LIMIT: ["moveLimit", 2],
  ROAD_THRESHOLD: ["roadThreshold", 2],
  OFF_BOARD: ["offBoardTileId", -1],
} as const satisfies Record<string, readonly [keyof RuleConfig, number]>

/** F5_MODEL_CONFIG が M4b の既定値から縮めた項目（RuleConfig のキーで書く）。 */
export const F5_MODEL_RULE_OVERRIDES: Partial<RuleConfig> = Object.freeze({
  initialTreasury: 4,
  economicFacilityCost: 4,
  scienceFacilityCost: 4,
  defenseFacilityCost: 4,
  recruitCost: 4,
  treasurySlotThresholds: Object.freeze([6, 12]),
  economicVictoryTiles: 5,
  economicVictoryTreasury: 20,
  initialScience: 3,
  combatTechCost: 3,
  navigationTechCost: 3,
  domesticTechCost: 3,
  medievalTechCost: 5,
})

/** インスタンスの RuleConfig。会心・ファンブルは照合時に1回ずつ差し替えるので、ここでは 0（なし）。 */
export function f5RuleConfig(maxTurns: number): RuleConfig {
  return createRuleConfig({
    ...M4B_RULE_CONFIG, ...F5_MODEL_RULE_OVERRIDES, maxTurns, critRatePercent: 0, researchFumbleRatePercent: 0,
  })
}

/** f5_mbt（MAX_TURNS = 3）の RuleConfig。 */
export const F5_MODEL_CONFIG: RuleConfig = f5RuleConfig(3)

export interface F5Instance {
  /** モジュールを定義しているファイル（リポジトリ相対）。 */
  readonly source: string
  readonly maxTurns: number
  readonly plottable: readonly string[]
  readonly recruiters: readonly string[]
  readonly unlockers: readonly string[]
  readonly unlockable: readonly TechId[]
  readonly researchers: readonly string[]
  readonly allowCrit: boolean
  readonly allowFumble: boolean
}

const ALL = {
  plottable: F5_UNIT_IDS, recruiters: F5_PLAYERS, unlockers: F5_PLAYERS, unlockable: F5_TECH_IDS, researchers: F5_PLAYERS,
} as const

/**
 * TS と照合する f5_machine のインスタンス（どれも BOARD_2X6_F5・CFG = F5_MODEL_CONFIG・TRACK_SNAPSHOT = true・TRAFFIC_CAP = NO_TRAFFIC_CAP）。
 * 値はソースと、独立チェッカー scripts/f5-tech-ranged-witness.mjs の F5_INSTANCES に一致することをテストで確かめる。
 * f5_ten_turns は通行回数を頭打ちにし要約も持たない縮約なので照合しない。
 */
export const F5_INSTANCES = {
  f5_mbt: { source: "formal/f5_tech_ranged.qnt", maxTurns: 3, ...ALL, allowCrit: true, allowFumble: true },
  f5_ranged_combat: {
    source: "formal/f5_tech_ranged.qnt", maxTurns: 2, plottable: ["A1", "B1"], recruiters: [], unlockers: F5_PLAYERS, unlockable: ["Combat"],
    researchers: [], allowCrit: true, allowFumble: false,
  },
  f5_tech_spread: {
    source: "formal/f5_tech_ranged.qnt", maxTurns: 3, plottable: [], recruiters: [], unlockers: F5_PLAYERS, unlockable: F5_TECH_IDS,
    researchers: ["A"], allowCrit: false, allowFumble: true,
  },
  f5_domestic: {
    source: "formal/f5_tech_ranged.qnt", maxTurns: 2, plottable: ["A0", "A1"], recruiters: [], unlockers: ["A"], unlockable: ["Domestic"],
    researchers: [], allowCrit: false, allowFumble: false,
  },
  f5_navigation: {
    source: "formal/f5_tech_ranged.qnt", maxTurns: 2, plottable: ["A0", "A1"], recruiters: [], unlockers: ["A"], unlockable: ["Navigation"],
    researchers: [], allowCrit: false, allowFumble: false,
  },
  f5_medieval_victory: {
    source: "formal/f5_tech_ranged.qnt", maxTurns: 2, plottable: [], recruiters: [], unlockers: F5_PLAYERS, unlockable: F5_TECH_IDS,
    researchers: F5_PLAYERS, allowCrit: false, allowFumble: true,
  },
  f5_witnesses_ranged: {
    source: "formal/witnesses/f5_witnesses.qnt", maxTurns: 3, plottable: ["A1", "B1"], recruiters: [], unlockers: F5_PLAYERS,
    unlockable: ["Combat"], researchers: [], allowCrit: false, allowFumble: false,
  },
  f5_witnesses_tech: {
    source: "formal/witnesses/f5_witnesses.qnt", maxTurns: 3, plottable: ["A0", "A1"], recruiters: [], unlockers: F5_PLAYERS,
    unlockable: F5_TECH_IDS, researchers: F5_PLAYERS, allowCrit: false, allowFumble: true,
  },
  f5_ranged_mbt: { source: "tests/mbt/models/f5_ranged_mbt.qnt", maxTurns: 3, ...ALL, allowCrit: true, allowFumble: true },
} as const satisfies Readonly<Record<string, F5Instance>>
export type F5InstanceName = keyof typeof F5_INSTANCES

// ---- .qnt ソースの読み出し（照合テスト用） ----

const setOfInts = (text: string): number[] =>
  text.trim() === "" ? [] : text.split(",").map((s) => Number(s.trim())).sort((a, b) => a - b)

/** F5Config のレコード本文（`key: 数値`・`key: true/false`・`key: Set(...)`、スプレッドは読み飛ばす）。 */
export function parseF5ConfigRecord(body: string): Record<string, number | number[] | boolean> {
  const out: Record<string, number | number[] | boolean> = {}
  for (const m of body.matchAll(/(\w+):\s*(Set\(([^)]*)\)|true|false|-?\d+)/g)) {
    const [, key, raw, inner] = m as unknown as [string, string, string, string | undefined]
    out[key] = raw.startsWith("Set(") ? setOfInts(inner ?? "") : raw === "true" ? true : raw === "false" ? false : Number(raw)
  }
  return out
}

export interface ParsedF5Board {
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
  if (at < 0) throw new Error(`BOARD_2X6_F5 に ${name} がありません`)
  const open = body.indexOf("(", at)
  let depth = 0
  for (let i = open; i < body.length; i++) {
    if (body[i] === "(") depth++
    else if (body[i] === ")" && --depth === 0) return body.slice(open + 1, i)
  }
  throw new Error(`BOARD_2X6_F5 の ${name} が閉じていません`)
}

/** formal BOARD_2X6_F5 を読み出す。 */
export function parseF5Board(text: string): ParsedF5Board {
  const body = blockOf(text, "pure val BOARD_2X6_F5: F5Board = {")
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

/** モジュール `name` が f5_machine に渡す定数（`KEY = 値` の生テキスト）。 */
export function f5MachineParamsOf(text: string, module: string): Record<string, string> {
  const start = text.indexOf(`module ${module} {`)
  if (start < 0) throw new Error(`module ${module} がありません`)
  const open = text.indexOf("import f5_machine(", start)
  const close = text.indexOf(").*", open)
  if (open < 0 || close < 0) throw new Error(`module ${module} に import f5_machine(...) がありません`)
  const body = text.slice(open + "import f5_machine(".length, close)
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(\w+)\s*=\s*(Set\([^)]*\)|[\w"]+)/g)) out[m[1] as string] = m[2] as string
  return out
}

/** Quint の `Set("A1", "B1")`・`UNIT_IDS`・`PLAYERS`・`TECH_IDS` を文字列の配列にする。 */
export function f5StringSetValue(raw: string): string[] {
  if (raw === "UNIT_IDS") return [...F5_UNIT_IDS].sort()
  if (raw === "PLAYERS") return [...F5_PLAYERS].sort()
  if (raw === "TECH_IDS") return [...F5_TECH_IDS].sort()
  const m = /^Set\(([^)]*)\)$/.exec(raw)
  if (m === null) throw new Error(`集合ではありません: ${raw}`)
  return [...(m[1] as string).matchAll(/"(\w+)"/g)].map((x) => x[1] as string).sort()
}
