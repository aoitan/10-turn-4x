// M5c-T02: 遺跡報酬の選択フェーズ（RuinsRewardChoice）は F0・F4・F5・F6 の形式モデルにない状態なので、
// MBT の状態射影は黙って写さずに明示的に拒否する（docs/handoffs/tasks/M5c-T02-core-ai.md §1-5）。
// 選択待ちのない手番中の状態は、従来どおり写せることを逆対照として確かめる。
import { describe, expect, it } from "vitest"
import { createInitialState, endPlayerTurn } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { M4A_RULE_CONFIG, M4B_RULE_CONFIG, M5A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { craft, ok } from "../unit/helpers/m4a-craft.ts"
import { F4ProjectionError, projectF4EngineState } from "./f4-state-projection.ts"
import { F5ProjectionError, projectF5EngineState } from "./f5-state-projection.ts"
import { F6ProjectionError, projectF6EngineState } from "./f6-state-projection.ts"
import { ProjectionError, projectEngineState } from "./state-projection.ts"

/** 7×7 の遺跡 7 に A1 を置いた A の手番（before）と、手番終了で選択フェーズに入った状態（choice）。 */
function choiceOf(preset: RuleConfig): { readonly before: EngineState; readonly choice: EngineState } {
  const before = craft(createInitialState("grid7x7_hex", createRuleConfig({ ...preset, ruinsChoiceEnabled: true })), {
    units: { A1: { pos: 7 } },
  })
  const choice = ok(endPlayerTurn(before)).state
  expect(choice.phase).toBe("RuinsRewardChoice")
  return { before, choice }
}

describe("M5c-T02: MBT 射影は選択フェーズを不正状態として拒否する", () => {
  it("ruinsChoiceProjectionRejectF0F4Test: F0・F4 の射影は選択フェーズの状態を例外にし、手番中の状態は写せる", () => {
    const { before, choice } = choiceOf(M4A_RULE_CONFIG)
    expect(() => projectEngineState(choice)).toThrow(ProjectionError)
    expect(() => projectEngineState(choice)).toThrow(/RuinsRewardChoice/)
    expect(() => projectF4EngineState(choice)).toThrow(F4ProjectionError)
    expect(() => projectF4EngineState(choice)).toThrow(/RuinsRewardChoice/)
    expect(projectEngineState(before).phase).toBe("PlayerTurn")
    expect(projectF4EngineState(before).phase).toBe("PlayerTurn")
  })

  it("ruinsChoiceProjectionRejectF5Test: F5 の射影は選択フェーズの状態・選択待ちだけ残った状態を例外にし、手番中の状態は写せる", () => {
    const { before, choice } = choiceOf(M4B_RULE_CONFIG)
    expect(() => projectF5EngineState(choice)).toThrow(F5ProjectionError)
    expect(() => projectF5EngineState(choice)).toThrow(/RuinsRewardChoice/)
    expect(() => projectF5EngineState({ ...choice, phase: "PlayerTurn" })).toThrow(F5ProjectionError)
    expect(projectF5EngineState(before).phase).toBe("PlayerTurn")
  })

  // F6 の射影は 2×6 の照合盤面専用なので、7×7 の手番中の状態は盤面の違いで拒否される。逆対照は「選択フェーズを理由には拒否しない」ことだけを見る。
  it("ruinsChoiceProjectionRejectF6Test: F6 の射影（霧あり）は選択フェーズの状態を盤面の検査より先に例外にし、手番中の状態は選択フェーズを理由に拒否しない", () => {
    const { before, choice } = choiceOf(M5A_RULE_CONFIG)
    expect(() => projectF6EngineState(choice)).toThrow(F6ProjectionError)
    expect(() => projectF6EngineState(choice)).toThrow(/RuinsRewardChoice/)
    expect(() => projectF6EngineState(before)).not.toThrow(/RuinsRewardChoice/)
  })
})
