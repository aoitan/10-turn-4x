// Q5（三択報酬＆必勝択チェック＋勝ち筋特化型 5 文明総当たり）計測用 worker モジュール。
import { parentPort } from "node:worker_threads"
import { createInitialState } from "../../../src/core/engine.ts"
import type { EngineState } from "../../../src/core/engine.ts"
import type { PlayerId } from "../../../src/core/types.ts"
import { applyAiCommand, createVariantConfig } from "../../../src/sim/actions.ts"
import { getSimBoardPreset } from "../../../src/sim/experimental-boards.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { SimPolicyName } from "../../../src/sim/types.ts"

export const Q5_CIV_NAMES = ["無印", "経済_商都", "科学_学都", "軍事_先鋒", "軍事_1体HP1"] as const
export type Q5CivName = (typeof Q5_CIV_NAMES)[number]

export function applyQ5Civ(state: EngineState, player: PlayerId, civ: Q5CivName): EngineState {
  if (civ === "無印") return state
  if (civ === "経済_商都" || civ === "科学_学都") {
    const cap = state.board.capitals[player]
    const fac = civ === "経済_商都" ? ("Economic" as const) : ("Science" as const)
    const tile = state.tiles[cap]!
    return {
      ...state,
      tiles: {
        ...state.tiles,
        [cap]: { ...tile, facilities: tile.facilities.includes(fac) ? tile.facilities : [...tile.facilities, fac] },
      },
    }
  }
  if (civ === "軍事_先鋒") {
    const cur = state.techs[player]
    return {
      ...state,
      techs: {
        ...state.techs,
        [player]: cur.includes("Combat") ? cur : (["Combat", ...cur] as EngineState["techs"][PlayerId]),
      },
    }
  }
  const unitId = `${player}0`
  const u = state.units[unitId]
  if (!u) return state
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: { ...u, hp: u.hp + 1 },
    },
  }
}

export interface Q5TaskSpec {
  readonly cellIndex: number
  readonly variantId: string
  readonly overrides: Record<string, unknown>
  readonly policy: SimPolicyName
  readonly profile: "balanced" | "mix"
  readonly civA: Q5CivName
  readonly civB: Q5CivName
  readonly trackChoices: boolean
  readonly start: number
  readonly n: number
  readonly seedBase: number
}

export interface Q5ChoicePick {
  readonly player: PlayerId
  readonly optionId: string
}

export interface Q5GameRecord {
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly aggSide: "A" | "B" | null
  readonly researchCount: number
  readonly facilitiesBuilt: number
  readonly offeredIds: readonly string[]
  readonly picks: readonly Q5ChoicePick[]
}

export function runQ5Chunk(spec: Q5TaskSpec): Q5GameRecord[] {
  const preset = getSimBoardPreset("grid6x6_hex")
  const variant = {
    id: spec.variantId,
    group: "q5",
    label: spec.variantId,
    description: "",
    fogEnabled: true,
    configOverrides: spec.overrides,
  }
  const transformInitialState =
    spec.civA === "無印" && spec.civB === "無印"
      ? undefined
      : (s: EngineState) => applyQ5Civ(applyQ5Civ(s, "A", spec.civA), "B", spec.civB)

  const out: Q5GameRecord[] = []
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

    const offeredIds: string[] = []
    const picks: Q5ChoicePick[] = []
    if (spec.trackChoices) {
      let s = createInitialState("grid6x6_hex", createVariantConfig(spec.overrides, true, seed), preset)
      if (transformInitialState) s = transformInitialState(s)
      for (const cmd of r.commands) {
        if (s.phase === "RuinsRewardChoice" && cmd.kind === "ChooseRuinsReward") {
          const candidates = s.pendingRuinsChoices[0]?.candidates ?? []
          for (const c of candidates) offeredIds.push(c.id)
          const picked = candidates[cmd.choiceIndex]
          if (picked) picks.push({ player: s.activePlayer, optionId: picked.id })
        }
        s = applyAiCommand(s, cmd).state
      }
      if (s.winner !== r.winner || s.victoryReason !== r.victoryReason) {
        throw new Error(`Q5 リプレイ不一致 seed=${seed}: ${s.winner}/${s.victoryReason} !== ${r.winner}/${r.victoryReason}`)
      }
    }

    out.push({
      winner: r.winner,
      reason: r.victoryReason,
      turns: r.turns,
      aggSide: spec.profile === "mix" ? (aggA ? "A" : "B") : null,
      researchCount: r.researchCount,
      facilitiesBuilt: r.facilitiesBuilt,
      offeredIds,
      picks,
    })
  }
  return out
}

if (parentPort !== null) {
  parentPort.on("message", ({ index, spec }: { index: number; spec: Q5TaskSpec }) => {
    parentPort!.postMessage({ index, games: runQ5Chunk(spec) })
  })
}
