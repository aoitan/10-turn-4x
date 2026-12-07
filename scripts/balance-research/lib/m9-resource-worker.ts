// M9 フェーズ2（4 資源マス固定での資源バリエーション比較＆文明相互作用）計測用 worker モジュール。
import { parentPort } from "node:worker_threads"
import { createInitialState } from "../../../src/core/engine.ts"
import type { EngineState } from "../../../src/core/engine.ts"
import { DEFAULT_RULE_CONFIG } from "../../../src/core/ruleset.ts"
import type { ResourceVariant, ScoutVisionMode } from "../../../src/core/ruleset.ts"
import type { PlayerId, TileId } from "../../../src/core/types.ts"
import { applyAiCommand, createVariantConfig } from "../../../src/sim/actions.ts"
import { getSimBoardPreset } from "../../../src/sim/experimental-boards.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { SimPolicyName } from "../../../src/sim/types.ts"

export type M9CivName = "none" | "mil_combat" | "econ_d8" | "sci_d4" | "scout_step1"

function buildM9ConfigOverrides(civA: M9CivName, civB: M9CivName): Record<string, unknown> {
  return {
    ...DEFAULT_RULE_CONFIG,
    playerEconomicTreasuryDiscount: {
      A: civA === "econ_d8" ? 8 : 0,
      B: civB === "econ_d8" ? 8 : 0,
    },
    playerMedievalCostDiscount: {
      A: civA === "sci_d4" ? 4 : 0,
      B: civB === "sci_d4" ? 4 : 0,
    },
    playerScoutVisionMode: {
      A: (civA === "scout_step1" ? "first_step" : "standard") as ScoutVisionMode,
      B: (civB === "scout_step1" ? "first_step" : "standard") as ScoutVisionMode,
    },
  }
}

function applyM9CivInitialState(state: EngineState, player: PlayerId, civ: M9CivName): EngineState {
  if (civ !== "mil_combat") return state
  const cur = state.techs[player]
  if (cur.includes("Combat")) return state
  return {
    ...state,
    techs: {
      ...state.techs,
      [player]: ["Combat", ...cur] as EngineState["techs"][PlayerId],
    },
  }
}

export interface M9ResTaskSpec {
  readonly cellIndex: number
  readonly variantId: string
  readonly resourceVariants: Readonly<Record<TileId, ResourceVariant>>
  readonly civA: M9CivName
  readonly civB: M9CivName
  readonly policy: SimPolicyName
  readonly profile: "balanced" | "mix"
  readonly trackResources: boolean
  readonly start: number
  readonly n: number
  readonly seedBase: number
}

export interface M9ResTileCapture {
  readonly everA: boolean
  readonly everB: boolean
  readonly finalOwner: PlayerId | null
}

export interface M9ResGameRecord {
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly aggSide: "A" | "B" | null
  readonly researchCount: number
  readonly facilitiesBuilt: number
  readonly recruitCount: number
  readonly tileCaptures: Readonly<Record<number, M9ResTileCapture>>
}

const OUTER_RESOURCE_TILES: readonly TileId[] = [11, 24]

export function runM9ResChunk(spec: M9ResTaskSpec): M9ResGameRecord[] {
  const preset = getSimBoardPreset("grid6x6_hex")
  const configOverrides = {
    ...buildM9ConfigOverrides(spec.civA, spec.civB),
    resourceVariants: spec.resourceVariants,
  }
  const variant = {
    id: `m9-res-${spec.variantId}-${spec.civA}-vs-${spec.civB}`,
    group: "m9-resource",
    label: `${spec.variantId} (${spec.civA} vs ${spec.civB})`,
    description: "",
    fogEnabled: true,
    configOverrides,
  }
  const needsTransform =
    spec.civA.startsWith("mil_") ||
    spec.civA.startsWith("mar_") ||
    spec.civB.startsWith("mil_") ||
    spec.civB.startsWith("mar_")
  const transformInitialState = needsTransform
    ? (s: EngineState) => applyM9CivInitialState(applyM9CivInitialState(s, "A", spec.civA), "B", spec.civB)
    : undefined

  const out: M9ResGameRecord[] = []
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

    const tileCaptures: Record<number, M9ResTileCapture> = {}
    if (spec.trackResources) {
      const mutable: Record<number, { everA: boolean; everB: boolean; finalOwner: PlayerId | null }> = {}
      for (const t of OUTER_RESOURCE_TILES) mutable[t] = { everA: false, everB: false, finalOwner: null }
      let s = createInitialState("grid6x6_hex", createVariantConfig(configOverrides, true, seed), preset)
      if (transformInitialState) s = transformInitialState(s)
      for (const cmd of r.commands) {
        s = applyAiCommand(s, cmd).state
        for (const t of OUTER_RESOURCE_TILES) {
          const owner = s.tiles[t]?.owner ?? null
          if (owner === "A") mutable[t].everA = true
          else if (owner === "B") mutable[t].everB = true
          mutable[t].finalOwner = owner
        }
      }
      if (s.winner !== r.winner || s.victoryReason !== r.victoryReason) {
        throw new Error(`M9-Res リプレイ不一致 seed=${seed}: ${s.winner}/${s.victoryReason} !== ${r.winner}/${r.victoryReason}`)
      }
      for (const t of OUTER_RESOURCE_TILES) tileCaptures[t] = mutable[t]
    }

    out.push({
      winner: r.winner,
      reason: r.victoryReason,
      turns: r.turns,
      aggSide: spec.profile === "mix" ? (aggA ? "A" : "B") : null,
      researchCount: r.researchCount,
      facilitiesBuilt: r.facilitiesBuilt,
      recruitCount: r.recruitCount,
      tileCaptures,
    })
  }
  return out
}

if (parentPort !== null) {
  parentPort.on("message", ({ index, spec }: { index: number; spec: M9ResTaskSpec }) => {
    parentPort!.postMessage({ index, games: runM9ResChunk(spec) })
  })
}
