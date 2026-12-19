// M10 Phase A バランス評価用 worker（自己完結: 他 worker モジュールは import しない。局設定は純粋モジュール m10-game-setup.ts）。
import { parentPort } from "node:worker_threads"
import { playSimMatch } from "../../../src/sim/policies.ts"
import { m10GameSetup } from "./m10-game-setup.ts"
import type { M10TaskSpec } from "./m10-game-setup.ts"

export { M10_STUDY_CIVS, ROTATE_PAIRS, m10GameSetup, pickProfiles } from "./m10-game-setup.ts"
export type { M10GameSetup, M10StudyCiv, M10TaskSpec, ProfileSchedule } from "./m10-game-setup.ts"

export interface M10GameRecord {
  readonly seed: number
  readonly swapped: boolean
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly researchCount: number
  readonly facilitiesBuilt: number
  readonly recruitCount: number
  readonly vpA: number
  readonly vpB: number
}

export function runM10Chunk(spec: M10TaskSpec): M10GameRecord[] {
  const out: M10GameRecord[] = []
  for (let i = spec.start; i < spec.start + spec.n; i++) {
    const { seed, swapped, profileA, profileB, variant } = m10GameSetup(spec, i)
    const r = playSimMatch({
      boardId: spec.boardId,
      variant,
      seed,
      policyA: spec.policy,
      policyB: spec.policy,
      profileA,
      profileB,
      ...(spec.mctsIterations !== undefined ? { mctsOptions: { iterations: spec.mctsIterations } } : {}),
    })
    out.push({
      seed,
      swapped,
      winner: r.winner,
      reason: r.victoryReason,
      turns: r.turns,
      researchCount: r.researchCount,
      facilitiesBuilt: r.facilitiesBuilt,
      recruitCount: r.recruitCount,
      vpA: r.vpA,
      vpB: r.vpB,
    })
  }
  return out
}

if (parentPort !== null) {
  parentPort.on("message", ({ index, spec }: { index: number; spec: M10TaskSpec }) => {
    parentPort!.postMessage({ index, games: runM10Chunk(spec) })
  })
}
