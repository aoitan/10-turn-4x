// Q3/Q2 計測用 worker / チャンク実行モジュール。
// playSimMatch を実行し、勝者・勝因・ターン数・攻撃側勝敗・追加研究回数・施設数を返す。
import { parentPort } from "node:worker_threads"
import type { SimBoardId } from "../../../src/sim/experimental-boards.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { SimPolicyName } from "../../../src/sim/types.ts"

export interface Q3TaskSpec {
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

export interface Q3GameRecord {
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly aggSide: "A" | "B" | null
  readonly researchCount: number
  readonly facilitiesBuilt: number
  readonly attacks: number
}

export function runQ3Chunk(spec: Q3TaskSpec): Q3GameRecord[] {
  const variant = {
    id: spec.variantId,
    group: "q3",
    label: spec.variantId,
    description: "",
    fogEnabled: true,
    configOverrides: spec.overrides,
  }
  const out: Q3GameRecord[] = []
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
      attacks: r.commands.filter((c) => c.kind === "MeleeAttack" || c.kind === "RangedAttack").length,
    })
  }
  return out
}

if (parentPort !== null) {
  parentPort.on("message", ({ index, spec }: { index: number; spec: Q3TaskSpec }) => {
    parentPort!.postMessage({ index, games: runQ3Chunk(spec) })
  })
}
