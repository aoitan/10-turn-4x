// Q4（経済勝利定義）＋ Q1（ロックイン・同時達成裁定）計測用 worker / チャンク実行モジュール。
import { parentPort } from "node:worker_threads"
import type { SimBoardId } from "../../../src/sim/experimental-boards.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { SimPolicyName } from "../../../src/sim/types.ts"

export interface Q4TaskSpec {
  readonly cellIndex: number
  readonly boardId: SimBoardId
  readonly variantId: string
  readonly overrides: Record<string, unknown>
  readonly policy: SimPolicyName
  readonly profile: "balanced" | "mix"
  readonly start: number
  readonly n: number
  readonly seedBase: number
}

export interface Q4GameRecord {
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly aggSide: "A" | "B" | null
  readonly researchCount: number
  readonly facilitiesBuilt: number
}

export function runQ4Chunk(spec: Q4TaskSpec): Q4GameRecord[] {
  const variant = {
    id: spec.variantId,
    group: "q4",
    label: spec.variantId,
    description: "",
    fogEnabled: true,
    configOverrides: spec.overrides,
  }
  const out: Q4GameRecord[] = []
  for (let i = spec.start; i < spec.start + spec.n; i++) {
    const seed = spec.seedBase + i
    const aggA = i % 2 === 0
    const profileA = spec.profile === "mix" ? (aggA ? "aggressive" : "balanced") : "balanced"
    const profileB = spec.profile === "mix" ? (aggA ? "balanced" : "aggressive") : "balanced"
    const r = playSimMatch({
      boardId: spec.boardId,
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
    })
  }
  return out
}

if (parentPort !== null) {
  parentPort.on("message", ({ index, spec }: { index: number; spec: Q4TaskSpec }) => {
    parentPort!.postMessage({ index, games: runQ4Chunk(spec) })
  })
}
