import { describe, expect, it } from "vitest"
import { DEFAULT_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { OFF_BOARD } from "../../src/core/types.ts"
import { f1Source, parseIntVal } from "./helpers/formal-source.ts"

describe("core/ruleset: 既定値", () => {
  it("defaultValuesTest: 既定値は指示書 3.2 のとおり", () => {
    expect(DEFAULT_RULE_CONFIG).toEqual({
      initialHp: 4,
      attackPower: 2,
      slotsPerTurn: 2,
      maxTurns: 10,
      roadThreshold: 2,
      seaPassable: false,
      maxMoveSteps: 2,
      offBoardTileId: -1,
    })
  })

  it("defaultsMatchFormalTest: 既定値は f1_rules の INITIAL_HP・ATK・SLOTS_PER_TURN・ROAD_THRESHOLD・OFF_BOARD と一致する", () => {
    const source = f1Source()
    expect(DEFAULT_RULE_CONFIG.initialHp).toBe(parseIntVal(source, "INITIAL_HP"))
    expect(DEFAULT_RULE_CONFIG.attackPower).toBe(parseIntVal(source, "ATK"))
    expect(DEFAULT_RULE_CONFIG.slotsPerTurn).toBe(parseIntVal(source, "SLOTS_PER_TURN"))
    expect(DEFAULT_RULE_CONFIG.roadThreshold).toBe(parseIntVal(source, "ROAD_THRESHOLD"))
    expect(DEFAULT_RULE_CONFIG.offBoardTileId).toBe(parseIntVal(source, "OFF_BOARD"))
  })

  it("offBoardAgreesWithTypesTest: offBoardTileId は types の OFF_BOARD と同じ値", () => {
    expect(DEFAULT_RULE_CONFIG.offBoardTileId).toBe(OFF_BOARD)
  })

  it("defaultIsFrozenTest: 既定値は凍結され、書き換えられない", () => {
    expect(Object.isFrozen(DEFAULT_RULE_CONFIG)).toBe(true)
    expect(() => {
      ;(DEFAULT_RULE_CONFIG as { initialHp: number }).initialHp = 99
    }).toThrow(TypeError)
    expect(DEFAULT_RULE_CONFIG.initialHp).toBe(4)
  })
})

describe("core/ruleset: createRuleConfig", () => {
  it("createWithoutOverridesTest: 引数なしは既定値と等しい内容を返す", () => {
    expect(createRuleConfig()).toEqual(DEFAULT_RULE_CONFIG)
  })

  it("createWithOverridesTest: 指定した項目だけを上書きし、他は既定値のまま", () => {
    const config = createRuleConfig({ seaPassable: true, maxTurns: 3 })
    expect(config.seaPassable).toBe(true)
    expect(config.maxTurns).toBe(3)
    expect(config.initialHp).toBe(4)
    expect(config.attackPower).toBe(2)
  })

  it("createIsFrozenAndDoesNotMutateDefaultTest: 結果は凍結され、既定値は変わらない", () => {
    const config = createRuleConfig({ roadThreshold: 3 })
    expect(Object.isFrozen(config)).toBe(true)
    expect(DEFAULT_RULE_CONFIG.roadThreshold).toBe(2)
  })

  it("createIgnoresUndefinedOverrideTest: undefined の上書きは既定値を消さない", () => {
    expect(createRuleConfig({ initialHp: undefined }).initialHp).toBe(4)
  })

  it("createRejectsInvalidValuesTest: 正の整数でない値と、非負の盤外IDを拒否する", () => {
    expect(() => createRuleConfig({ initialHp: 0 })).toThrow(RangeError)
    expect(() => createRuleConfig({ attackPower: 1.5 })).toThrow(RangeError)
    expect(() => createRuleConfig({ slotsPerTurn: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ maxTurns: Number.NaN })).toThrow(RangeError)
    expect(() => createRuleConfig({ roadThreshold: 0 })).toThrow(RangeError)
    expect(() => createRuleConfig({ maxMoveSteps: 0 })).toThrow(RangeError)
    expect(() => createRuleConfig({ offBoardTileId: 0 })).toThrow(RangeError)
  })
})
