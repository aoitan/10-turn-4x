// M4b-T02c: 7×7 ヘクス（grid7x7_hex）の M4b 実戦シナリオ用の補助。M4a の craft に、技術と手番ターンの書き換えを足す。
import { createInitialState } from "../../../src/core/engine.ts"
import type { EngineState } from "../../../src/core/engine.ts"
import { M5C_RULE_CONFIG, createRuleConfig } from "../../../src/core/ruleset.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"
import type { PlayerId, TechId } from "../../../src/core/types.ts"
import { craft } from "./m4a-craft.ts"
import type { Patch } from "./m4a-craft.ts"

export { craft, ok, reasonOf } from "./m4a-craft.ts"
export type { Patch } from "./m4a-craft.ts"

/** 7×7 の既定盤面で、M5c 基準の設定（M5C_RULE_CONFIG）を一部だけ上書きした初期状態。 */
export const init7b = (overrides: Partial<RuleConfig> = {}): EngineState =>
  createInitialState("grid7x7_hex", createRuleConfig({ ...M5C_RULE_CONFIG, ...overrides }))

export interface PatchB extends Patch {
  readonly techs?: Partial<Record<PlayerId, readonly TechId[]>>
  readonly techFirstUnlockedTurn?: Partial<Record<TechId, number | null>>
  readonly turn?: number
}

/** M4a の craft に技術・世界初解禁ターン・ターンの書き換えを足す（凍結しない）。 */
export function craftB(base: EngineState, patch: PatchB): EngineState {
  const crafted = craft(base, patch)
  return {
    ...crafted,
    turn: patch.turn ?? crafted.turn,
    techs: { ...crafted.techs, ...patch.techs },
    techFirstUnlockedTurn: { ...crafted.techFirstUnlockedTurn, ...patch.techFirstUnlockedTurn },
  }
}
