// M9 本番（4 資源分化済み）上での経済勝利締め付け＆文明割引幅検証用 worker モジュール。
import { parentPort } from "node:worker_threads"
import { M9_RULE_CONFIG } from "../../../src/core/ruleset.ts"
import type { ScoutVisionMode } from "../../../src/core/ruleset.ts"
import type { TechId } from "../../../src/core/types.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { SimPolicyName } from "../../../src/sim/types.ts"

export const ECON_STUDY_CIVS = [
  "none",
  "mil_combat",
  "econ_d4",
  "econ_d6",
  "econ_d8",
  "econ_d10",
  "sci_d4",
  "scout_step1",
] as const

export type EconStudyCiv = (typeof ECON_STUDY_CIVS)[number]

const ECON_DISCOUNT: Readonly<Record<EconStudyCiv, number>> = {
  none: 0,
  mil_combat: 0,
  econ_d4: 4,
  econ_d6: 6,
  econ_d8: 8,
  econ_d10: 10,
  sci_d4: 0,
  scout_step1: 0,
}

const INITIAL_TECHS: Readonly<Record<EconStudyCiv, readonly TechId[]>> = {
  none: [],
  mil_combat: ["Combat"],
  econ_d4: [],
  econ_d6: [],
  econ_d8: [],
  econ_d10: [],
  sci_d4: [],
  scout_step1: [],
}

const MEDIEVAL_DISCOUNT: Readonly<Record<EconStudyCiv, number>> = {
  none: 0,
  mil_combat: 0,
  econ_d4: 0,
  econ_d6: 0,
  econ_d8: 0,
  econ_d10: 0,
  sci_d4: 4,
  scout_step1: 0,
}

const SCOUT_MODE: Readonly<Record<EconStudyCiv, ScoutVisionMode>> = {
  none: "standard",
  mil_combat: "standard",
  econ_d4: "standard",
  econ_d6: "standard",
  econ_d8: "standard",
  econ_d10: "standard",
  sci_d4: "standard",
  scout_step1: "first_step",
}

export interface M9EconTaskSpec {
  readonly cellIndex: number
  readonly condId: string
  readonly economicVictoryTiles: number
  readonly economicVictoryTreasury: number
  readonly civA: EconStudyCiv
  readonly civB: EconStudyCiv
  readonly policy: SimPolicyName
  readonly profile: "balanced" | "mix"
  readonly start: number
  readonly n: number
  readonly seedBase: number
}

export interface M9EconGameRecord {
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly aggSide: "A" | "B" | null
  readonly researchCount: number
  readonly facilitiesBuilt: number
  readonly recruitCount: number
}

export function runM9EconChunk(spec: M9EconTaskSpec): M9EconGameRecord[] {
  const variant = {
    id: `m9-econ-${spec.condId}-${spec.civA}-vs-${spec.civB}`,
    group: "m9-econ",
    label: `${spec.condId} (${spec.civA} vs ${spec.civB})`,
    description: "",
    fogEnabled: true,
    configOverrides: {
      ...M9_RULE_CONFIG,
      economicVictoryTiles: spec.economicVictoryTiles,
      economicVictoryTreasury: spec.economicVictoryTreasury,
      playerInitialTechs: { A: INITIAL_TECHS[spec.civA], B: INITIAL_TECHS[spec.civB] },
      playerEconomicTreasuryDiscount: { A: ECON_DISCOUNT[spec.civA], B: ECON_DISCOUNT[spec.civB] },
      playerMedievalCostDiscount: { A: MEDIEVAL_DISCOUNT[spec.civA], B: MEDIEVAL_DISCOUNT[spec.civB] },
      playerScoutVisionMode: { A: SCOUT_MODE[spec.civA], B: SCOUT_MODE[spec.civB] },
    },
  }

  const out: M9EconGameRecord[] = []
  for (let i = spec.start; i < spec.start + spec.n; i++) {
    const seed = spec.seedBase + i
    const aggA = i % 2 === 0
    const profileA = spec.profile === "mix" ? (aggA ? "aggressive" : "balanced") : "balanced"
    const profileB = spec.profile === "mix" ? (aggA ? "balanced" : "aggressive") : "balanced"
    const r = playSimMatch({
      boardId: "grid6x6_hex",
      variant,
      seed,
      policyA: spec.policy,
      policyB: spec.policy,
      profileA,
      profileB,
    })
    out.push({
      winner: r.winner,
      reason: r.victoryReason,
      turns: r.turns,
      aggSide: spec.profile === "mix" ? (aggA ? "A" : "B") : null,
      researchCount: r.researchCount,
      facilitiesBuilt: r.facilitiesBuilt,
      recruitCount: r.recruitCount,
    })
  }
  return out
}

if (parentPort !== null) {
  parentPort.on("message", ({ index, spec }: { index: number; spec: M9EconTaskSpec }) => {
    parentPort!.postMessage({ index, games: runM9EconChunk(spec) })
  })
}
