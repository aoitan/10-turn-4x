// M8a-2 F8（formal/f8_round_end_balance.qnt・formal/witnesses/f8_witnesses.qnt）の定数・盤面・インスタンス定義とソース照合用パーサー。
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { M8_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { PlayerId, TileId } from "../../src/core/types.ts"
import { F5_BOARD, F5_PLAYERS, F5_TECH_IDS, F5_UNIT_IDS, NO_TURN } from "./f5-model.ts"

export const F8_PLAYERS = F5_PLAYERS
export const F8_UNIT_IDS = F5_UNIT_IDS
export const F8_TECH_IDS = F5_TECH_IDS
export const F8_NO_TURN = NO_TURN
export const F8_ATK = 3
export const F8_MOVE_LIMIT = 3
export const F8_PHASES = ["F8PlayerTurn", "F8RuinsRewardChoice", "F8GameOver"] as const

export interface F8ModelOption {
  readonly id: string
  readonly treasury: number
  readonly science: number
  readonly heal: number
}

export const F8_TRIBE_POOL: readonly F8ModelOption[] = Object.freeze([
  Object.freeze({ id: "tribe_merchant", treasury: 8, science: 0, heal: 0 }),
  Object.freeze({ id: "tribe_scholars", treasury: 0, science: 8, heal: 0 }),
  Object.freeze({ id: "tribe_vanguard", treasury: 4, science: 0, heal: 4 }),
  Object.freeze({ id: "tribe_balanced", treasury: 4, science: 4, heal: 0 }),
  Object.freeze({ id: "tribe_expedition", treasury: 6, science: 0, heal: 2 }),
])

export const F8_BOARD = F5_BOARD

const ownersMap = (map: Readonly<Partial<Record<TileId, PlayerId>>>): ReadonlyMap<TileId, PlayerId | null> =>
  new Map(Array.from({ length: 12 }, (_, t): [TileId, PlayerId | null] => [t, map[t] ?? null]))

/** formal BOARD_F8_ECON（BOARD_2X6_F5 と同じグラフ、7 が初期 B 領飛び地）。 */
export const BOARD_F8_ECON: BoardPreset = Object.freeze({
  ...F5_BOARD,
  label: "MBT 用 2×6（formal BOARD_F8_ECON）",
  initialOwners: ownersMap({ 0: "A", 1: "A", 7: "B", 10: "B", 11: "B" }),
  initialUnits: Object.freeze({ A0: 0, A1: 1, B0: 11, B1: 10 }),
})

/** formal BOARD_F8_FALL（BOARD_2X6_F5 と同じグラフ、A0=10 が B 首都 11 の隣）。 */
export const BOARD_F8_FALL: BoardPreset = Object.freeze({
  ...F5_BOARD,
  label: "MBT 用 2×6（formal BOARD_F8_FALL）",
  initialOwners: ownersMap({ 0: "A", 1: "A", 10: "A", 4: "B", 11: "B" }),
  initialUnits: Object.freeze({ A0: 10, A1: 1, B0: 4, B1: 7 }),
})

export function f8BoardOf(name: string): BoardPreset {
  if (name === "BOARD_F8_ECON") return BOARD_F8_ECON
  if (name === "BOARD_F8_FALL") return BOARD_F8_FALL
  if (name === "BOARD_2X6_F5") return F8_BOARD
  throw new Error(`未知の F8 盤面: ${name}`)
}

export const F8_MODEL_RULE_OVERRIDES: Partial<RuleConfig> = Object.freeze({
  initialTreasury: 6,
  initialScience: 4,
  economicFacilityCost: 4,
  scienceFacilityCost: 4,
  defenseFacilityCost: 4,
  recruitCost: 4,
  treasurySlotThresholds: Object.freeze([8, 12]),
  economicVictoryTiles: 3,
  economicVictoryTreasury: 14,
  combatTechCost: 2,
  navigationTechCost: 2,
  domesticTechCost: 2,
  medievalTechCost: 8,
  fogEnabled: false,
  critRatePercent: 0,
  researchFumbleRatePercent: 0,
})

export const F8_MODEL_CONFIG: RuleConfig = createRuleConfig({
  ...M8_RULE_CONFIG,
  ...F8_MODEL_RULE_OVERRIDES,
  maxTurns: 3,
})

export function f8RuleConfig(maxTurns: number, overrides: Partial<RuleConfig> = {}): RuleConfig {
  return createRuleConfig({ ...M8_RULE_CONFIG, ...F8_MODEL_RULE_OVERRIDES, maxTurns, ...overrides })
}

export interface F8Instance {
  readonly source: string
  readonly board: "BOARD_2X6_F5" | "BOARD_F8_ECON" | "BOARD_F8_FALL"
  readonly maxTurns: number
  readonly plottable: readonly string[]
  readonly builders: readonly string[]
  readonly recruiters: readonly string[]
  readonly unlockers: readonly string[]
  readonly unlockable: readonly string[]
  readonly researchers: readonly string[]
  readonly trafficCap: number | "NO_TRAFFIC_CAP"
  readonly allowCrit: boolean
  readonly allowFumble: boolean
}

export const F8_INSTANCES: Readonly<Record<string, F8Instance>> = Object.freeze({
  f8_mbt: {
    source: "formal/f8_round_end_balance.qnt",
    board: "BOARD_2X6_F5",
    maxTurns: 3,
    plottable: [...F8_UNIT_IDS],
    builders: ["A", "B"],
    recruiters: ["A", "B"],
    unlockers: ["A", "B"],
    unlockable: [...F8_TECH_IDS],
    researchers: ["A", "B"],
    trafficCap: "NO_TRAFFIC_CAP",
    allowCrit: true,
    allowFumble: true,
  },
  f8_round_end_medieval: {
    source: "formal/f8_round_end_balance.qnt",
    board: "BOARD_2X6_F5",
    maxTurns: 2,
    plottable: ["A1", "B1"],
    builders: [],
    recruiters: [],
    unlockers: ["A"],
    unlockable: ["Combat", "Domestic", "Medieval"],
    researchers: [],
    trafficCap: 2,
    allowCrit: false,
    allowFumble: false,
  },
  f8_econ_lockin_excl: {
    source: "formal/f8_round_end_balance.qnt",
    board: "BOARD_F8_ECON",
    maxTurns: 2,
    plottable: ["A1", "B1"],
    builders: [],
    recruiters: [],
    unlockers: [],
    unlockable: [],
    researchers: [],
    trafficCap: 2,
    allowCrit: false,
    allowFumble: false,
  },
  f8_capital_fall_immediate: {
    source: "formal/f8_round_end_balance.qnt",
    board: "BOARD_F8_FALL",
    maxTurns: 2,
    plottable: ["A0", "B0"],
    builders: [],
    recruiters: [],
    unlockers: [],
    unlockable: [],
    researchers: [],
    trafficCap: 2,
    allowCrit: false,
    allowFumble: false,
  },
  f8_tribe_choice: {
    source: "formal/f8_round_end_balance.qnt",
    board: "BOARD_2X6_F5",
    maxTurns: 1,
    plottable: ["A1", "B1"],
    builders: [],
    recruiters: [],
    unlockers: [],
    unlockable: [],
    researchers: [],
    trafficCap: 2,
    allowCrit: false,
    allowFumble: false,
  },
  f8_witnesses_main: {
    source: "formal/witnesses/f8_witnesses.qnt",
    board: "BOARD_2X6_F5",
    maxTurns: 3,
    plottable: ["A0", "A1", "B0", "B1"],
    builders: ["A", "B"],
    recruiters: [],
    unlockers: ["A", "B"],
    unlockable: ["Combat", "Navigation", "Medieval"],
    researchers: ["A", "B"],
    trafficCap: 2,
    allowCrit: false,
    allowFumble: false,
  },
  f8_witnesses_econ: {
    source: "formal/witnesses/f8_witnesses.qnt",
    board: "BOARD_F8_ECON",
    maxTurns: 3,
    plottable: ["A1", "B1"],
    builders: [],
    recruiters: [],
    unlockers: [],
    unlockable: [],
    researchers: [],
    trafficCap: 2,
    allowCrit: false,
    allowFumble: false,
  },
})

export type F8InstanceName = keyof typeof F8_INSTANCES

export function f8MachineParamsOf(text: string, module: string): Record<string, string> {
  const start = text.indexOf(`module ${module} {`)
  if (start < 0) throw new Error(`module ${module} がありません`)
  const open = text.indexOf("import f8_machine(", start)
  const close = text.indexOf(").*", open)
  if (open < 0 || close < 0) throw new Error(`module ${module} に import f8_machine(...) がありません`)
  const body = text.slice(open + "import f8_machine(".length, close)
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(\w+)\s*=\s*(Set\([^)]*\)|[^,\n]+)/g)) {
    out[m[1] as string] = (m[2] as string).trim()
  }
  return out
}
