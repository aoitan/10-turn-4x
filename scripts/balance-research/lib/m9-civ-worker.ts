// M9 フェーズ 1（非累積・小規模 4 系統文明ボーナス）計測用 worker モジュール。
import { parentPort } from "node:worker_threads"
import { getBoardPreset } from "../../../src/core/map-graph.ts"
import { DEFAULT_RULE_CONFIG } from "../../../src/core/ruleset.ts"
import type { EngineState } from "../../../src/core/engine.ts"
import type { PlayerId } from "../../../src/core/types.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { SimPolicyName } from "../../../src/sim/types.ts"

export const M9_CIV_NAMES = [
  "none",
  "mil_combat",
  "mil_combat_def",
  "econ_d4",
  "econ_d6",
  "econ_d8",
  "econ_d10",
  "sci_d3",
  "sci_d4",
  "sci_d6",
  "sci_d8",
  "mar_nav",
  "mar_nav_t2",
] as const

export type M9CivName = (typeof M9_CIV_NAMES)[number]

const ECON_DISCOUNT: Readonly<Partial<Record<M9CivName, number>>> = {
  econ_d4: 4,
  econ_d6: 6,
  econ_d8: 8,
  econ_d10: 10,
}

const MEDIEVAL_DISCOUNT: Readonly<Partial<Record<M9CivName, number>>> = {
  sci_d3: 3,
  sci_d4: 4,
  sci_d6: 6,
  sci_d8: 8,
}

export function buildM9ConfigOverrides(civA: M9CivName, civB: M9CivName): Record<string, unknown> {
  return {
    ...DEFAULT_RULE_CONFIG,
    playerEconomicTreasuryDiscount: {
      A: ECON_DISCOUNT[civA] ?? 0,
      B: ECON_DISCOUNT[civB] ?? 0,
    },
    playerMedievalCostDiscount: {
      A: MEDIEVAL_DISCOUNT[civA] ?? 0,
      B: MEDIEVAL_DISCOUNT[civB] ?? 0,
    },
  }
}

export function applyM9CivInitialState(state: EngineState, player: PlayerId, civ: M9CivName): EngineState {
  if (civ === "mil_combat" || civ === "mil_combat_def") {
    const cur = state.techs[player]
    let next: EngineState = cur.includes("Combat")
      ? state
      : {
          ...state,
          techs: {
            ...state.techs,
            [player]: ["Combat", ...cur] as EngineState["techs"][PlayerId],
          },
        }
    if (civ === "mil_combat_def") {
      const cap = next.board.capitals[player]
      const tile = next.tiles[cap]!
      if (!tile.facilities.includes("Defense")) {
        next = {
          ...next,
          tiles: {
            ...next.tiles,
            [cap]: { ...tile, facilities: [...tile.facilities, "Defense"] },
          },
        }
      }
    }
    return next
  }
  if (civ === "mar_nav" || civ === "mar_nav_t2") {
    const cur = state.techs[player]
    let next: EngineState = cur.includes("Navigation")
      ? state
      : {
          ...state,
          techs: {
            ...state.techs,
            [player]: ["Navigation", ...cur] as EngineState["techs"][PlayerId],
          },
        }
    if (civ === "mar_nav_t2") {
      next = {
        ...next,
        treasury: {
          ...next.treasury,
          [player]: next.treasury[player] + 2,
        },
      }
    }
    return next
  }
  return state
}

export interface M9TaskSpec {
  readonly cellIndex: number
  readonly policy: SimPolicyName
  readonly profile: "balanced" | "mix"
  readonly civA: M9CivName
  readonly civB: M9CivName
  readonly start: number
  readonly n: number
  readonly seedBase: number
}

export interface M9GameRecord {
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly aggSide: "A" | "B" | null
  readonly researchCount: number
  readonly facilitiesBuilt: number
}

export function runM9Chunk(spec: M9TaskSpec): M9GameRecord[] {
  // 盤面プリセットが存在することを事前に確認する。
  getBoardPreset("grid6x6_hex")
  const variant = {
    id: `m9-${spec.civA}-vs-${spec.civB}`,
    group: "m9",
    label: `${spec.civA} vs ${spec.civB}`,
    description: "",
    fogEnabled: true,
    configOverrides: buildM9ConfigOverrides(spec.civA, spec.civB),
  }
  const needsTransform =
    spec.civA.startsWith("mil_") ||
    spec.civA.startsWith("mar_") ||
    spec.civB.startsWith("mil_") ||
    spec.civB.startsWith("mar_")
  const transformInitialState = needsTransform
    ? (s: EngineState) => applyM9CivInitialState(applyM9CivInitialState(s, "A", spec.civA), "B", spec.civB)
    : undefined

  const out: M9GameRecord[] = []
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
      transformInitialState,
    })
    out.push({
      winner: r.winner,
      reason: r.victoryReason,
      turns: r.turns,
      aggSide: spec.profile === "mix" ? (aggA ? "A" : "B") : null,
      researchCount: r.researchCount,
      facilitiesBuilt: r.facilitiesBuilt,
    })
  }
  return out
}

if (parentPort !== null) {
  parentPort.on("message", ({ index, spec }: { index: number; spec: M9TaskSpec }) => {
    parentPort!.postMessage({ index, games: runM9Chunk(spec) })
  })
}
