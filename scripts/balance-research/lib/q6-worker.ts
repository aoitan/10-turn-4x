// Q6（資源バリエーション比較）計測用 worker モジュール。
import { parentPort } from "node:worker_threads"
import { createInitialState } from "../../../src/core/engine.ts"
import type { EngineState } from "../../../src/core/engine.ts"
import type { PlayerId, TileId } from "../../../src/core/types.ts"
import { applyAiCommand, createVariantConfig } from "../../../src/sim/actions.ts"
import { getSimBoardPreset } from "../../../src/sim/experimental-boards.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { SimPolicyName } from "../../../src/sim/types.ts"

export type Q6BoardVariant = "grid6x6_hex" | "grid6x6_3res"

export interface Q6TaskSpec {
  readonly cellIndex: number
  readonly variantId: string
  readonly boardVariant: Q6BoardVariant
  readonly overrides: Record<string, unknown>
  readonly policy: SimPolicyName
  readonly profile: "balanced" | "mix"
  readonly trackResources: boolean
  readonly start: number
  readonly n: number
  readonly seedBase: number
}

export interface Q6TileCapture {
  readonly everA: boolean
  readonly everB: boolean
  readonly finalOwner: PlayerId | null
}

export interface Q6GameRecord {
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly aggSide: "A" | "B" | null
  readonly researchCount: number
  readonly facilitiesBuilt: number
  readonly recruitCount: number
  readonly tileCaptures: Readonly<Record<number, Q6TileCapture>>
}

const THREE_RES_EXTRA_TILES: readonly TileId[] = [4, 31]

function apply3ResBoard(state: EngineState): EngineState {
  const nextTiles: Record<TileId, EngineState["tiles"][TileId]> = { ...state.tiles }
  for (const tileId of THREE_RES_EXTRA_TILES) {
    const prev = nextTiles[tileId]
    if (prev === undefined) continue
    nextTiles[tileId] = Object.freeze({ ...prev, feature: "Resource" as const })
  }
  return Object.freeze({ ...state, tiles: Object.freeze(nextTiles) })
}

export function runQ6Chunk(spec: Q6TaskSpec): Q6GameRecord[] {
  const preset = getSimBoardPreset("grid6x6_hex")
  const variant = {
    id: spec.variantId,
    group: "q6",
    label: spec.variantId,
    description: "",
    fogEnabled: true,
    configOverrides: spec.overrides,
  }
  const transformInitialState = spec.boardVariant === "grid6x6_3res" ? apply3ResBoard : undefined
  const trackedTiles: readonly TileId[] = spec.boardVariant === "grid6x6_3res" ? [4, 11, 24, 31] : [11, 24]

  const out: Q6GameRecord[] = []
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

    const tileCaptures: Record<number, Q6TileCapture> = {}
    if (spec.trackResources) {
      const mutable: Record<number, { everA: boolean; everB: boolean; finalOwner: PlayerId | null }> = {}
      for (const t of trackedTiles) mutable[t] = { everA: false, everB: false, finalOwner: null }
      let s = createInitialState("grid6x6_hex", createVariantConfig(spec.overrides, true, seed), preset)
      if (transformInitialState) s = transformInitialState(s)
      for (const cmd of r.commands) {
        s = applyAiCommand(s, cmd).state
        for (const t of trackedTiles) {
          const owner = s.tiles[t]?.owner ?? null
          if (owner === "A") mutable[t].everA = true
          else if (owner === "B") mutable[t].everB = true
          mutable[t].finalOwner = owner
        }
      }
      if (s.winner !== r.winner || s.victoryReason !== r.victoryReason) {
        throw new Error(`Q6 リプレイ不一致 seed=${seed}: ${s.winner}/${s.victoryReason} !== ${r.winner}/${r.victoryReason}`)
      }
      for (const t of trackedTiles) tileCaptures[t] = mutable[t]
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
  parentPort.on("message", ({ index, spec }: { index: number; spec: Q6TaskSpec }) => {
    parentPort!.postMessage({ index, games: runQ6Chunk(spec) })
  })
}
