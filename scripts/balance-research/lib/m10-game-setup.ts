// M10 Phase A の局設定（席・文明・seed・プロファイル・variant）。m10-worker.ts（runM10Chunk）と M14 の島1パリティ（m14-parity-worker.ts）が共有する純粋モジュール。
// worker の message リスナーを持たないので、他の worker からも import できる。内容は M10 Phase A 実行時の m10-worker.ts と同一。
import type { AiProfile } from "../../../src/core/ai.ts"
import { M9_RULE_CONFIG } from "../../../src/core/ruleset.ts"
import type { ScoutVisionMode } from "../../../src/core/ruleset.ts"
import type { TechId } from "../../../src/core/types.ts"
import type { SimBoardId } from "../../../src/sim/experimental-boards.ts"
import type { RuleSweepVariant, SimPolicyName } from "../../../src/sim/types.ts"

export const M10_STUDY_CIVS = [
  "none",
  "mil_combat",
  "econ_d4",
  "econ_d6",
  "econ_d7",
  "econ_d8",
  "sci_d4",
  "scout_first_step",
  "scout_first_step_once",
] as const

export type M10StudyCiv = (typeof M10_STUDY_CIVS)[number]

const ECON_DISCOUNT: Readonly<Record<M10StudyCiv, number>> = {
  none: 0,
  mil_combat: 0,
  econ_d4: 4,
  econ_d6: 6,
  econ_d7: 7,
  econ_d8: 8,
  sci_d4: 0,
  scout_first_step: 0,
  scout_first_step_once: 0,
}

const INITIAL_TECHS: Readonly<Record<M10StudyCiv, readonly TechId[]>> = {
  none: [],
  mil_combat: ["Combat"],
  econ_d4: [],
  econ_d6: [],
  econ_d7: [],
  econ_d8: [],
  sci_d4: [],
  scout_first_step: [],
  scout_first_step_once: [],
}

const MEDIEVAL_DISCOUNT: Readonly<Record<M10StudyCiv, number>> = {
  none: 0,
  mil_combat: 0,
  econ_d4: 0,
  econ_d6: 0,
  econ_d7: 0,
  econ_d8: 0,
  sci_d4: 4,
  scout_first_step: 0,
  scout_first_step_once: 0,
}

const SCOUT_MODE: Readonly<Record<M10StudyCiv, ScoutVisionMode>> = {
  none: "standard",
  mil_combat: "standard",
  econ_d4: "standard",
  econ_d6: "standard",
  econ_d7: "standard",
  econ_d8: "standard",
  sci_d4: "standard",
  scout_first_step: "first_step",
  scout_first_step_once: "first_step_once",
}

export type ProfileSchedule = "balanced" | "mix" | "rotate"

export interface M10TaskSpec {
  readonly cellIndex: number
  readonly boardId: SimBoardId
  readonly economicVictoryTiles: number
  readonly economicVictoryTreasury: number
  readonly techSpreadDelayTurns?: number
  readonly medievalTechCost?: number
  readonly civA: M10StudyCiv
  readonly civB: M10StudyCiv
  readonly policy: SimPolicyName
  readonly profileSchedule: ProfileSchedule
  readonly seatSwap: boolean
  readonly start: number
  readonly n: number
  readonly seedBase: number
  readonly mctsIterations?: number
}


export const ROTATE_PAIRS: readonly (readonly [AiProfile, AiProfile])[] = [
  ["balanced", "balanced"],
  ["balanced", "aggressive"],
  ["aggressive", "balanced"],
  ["balanced", "science"],
  ["science", "balanced"],
  ["aggressive", "science"],
]

export function pickProfiles(schedule: ProfileSchedule, index: number): readonly [AiProfile, AiProfile] {
  if (schedule === "balanced") return ["balanced", "balanced"]
  if (schedule === "mix") return index % 2 === 0 ? ["aggressive", "balanced"] : ["balanced", "aggressive"]
  return ROTATE_PAIRS[index % ROTATE_PAIRS.length]
}

/** 1 局の席・文明・seed・プロファイル・variant（runM10Chunk と M14 の島1パリティが共有する。M10 保存実績の再現用）。 */
export interface M10GameSetup {
  readonly seed: number
  readonly swapped: boolean
  readonly effA: M10StudyCiv
  readonly effB: M10StudyCiv
  readonly profileA: AiProfile
  readonly profileB: AiProfile
  readonly variant: RuleSweepVariant
}

export function m10GameSetup(spec: M10TaskSpec, i: number): M10GameSetup {
  const swapped = spec.seatSwap && i % 2 === 1
  const effA = swapped ? spec.civB : spec.civA
  const effB = swapped ? spec.civA : spec.civB
  // 先後対称評価では同じ種ペアを反転側にも当てやすいよう i//2 で共通シードを使い、完全分離は seedBase で行う。
  const seedOffset = spec.seatSwap ? Math.floor(i / 2) : i
  const seed = spec.seedBase + seedOffset
  const [profileA, profileB] = pickProfiles(spec.profileSchedule, Math.floor(i / (spec.seatSwap ? 2 : 1)))

  const variant: RuleSweepVariant = {
    id: `m10-t${spec.economicVictoryTiles}-tr${spec.economicVictoryTreasury}-${effA}-vs-${effB}`,
    group: "m10-phase-a",
    label: "",
    description: "",
    fogEnabled: true,
    configOverrides: {
      ...M9_RULE_CONFIG,
      economicVictoryTiles: spec.economicVictoryTiles,
      economicVictoryTreasury: spec.economicVictoryTreasury,
      ...(spec.techSpreadDelayTurns !== undefined ? { techSpreadDelayTurns: spec.techSpreadDelayTurns } : {}),
      ...(spec.medievalTechCost !== undefined ? { medievalTechCost: spec.medievalTechCost } : {}),
      playerInitialTechs: { A: INITIAL_TECHS[effA], B: INITIAL_TECHS[effB] },
      playerEconomicTreasuryDiscount: { A: ECON_DISCOUNT[effA], B: ECON_DISCOUNT[effB] },
      playerMedievalCostDiscount: { A: MEDIEVAL_DISCOUNT[effA], B: MEDIEVAL_DISCOUNT[effB] },
      playerScoutVisionMode: { A: SCOUT_MODE[effA], B: SCOUT_MODE[effB] },
    },
  }
  return { seed, swapped, effA, effB, profileA, profileB, variant }
}
