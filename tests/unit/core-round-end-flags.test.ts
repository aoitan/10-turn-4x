// M7b-T01: 実験用ラウンド末判定フラグ roundEndVictory / roundEndCapitalFall（decision-log §16 M7b-02）。
// 既定はすべて false で、既存挙動を変えない。true のときだけ、科学・経済・首都陥落を B の手番終了へ遅延する。
import { describe, expect, it } from "vitest"
import { attackUnit, endPlayerTurn, stepUnit, unlockTech } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import {
  DEFAULT_RULE_CONFIG,
  M3_RULE_CONFIG,
  M4A_RULE_CONFIG,
  M4B_RULE_CONFIG,
  M5A_RULE_CONFIG,
  M5C_RULE_CONFIG,
  M8_RULE_CONFIG,
  createRuleConfig,
} from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { craftB, init7b, ok } from "./helpers/m4b-craft.ts"
import type { PatchB } from "./helpers/m4b-craft.ts"

const FLAGS = ["roundEndVictory", "roundEndCapitalFall"] as const

describe("既定値と検証", () => {
  const legacyPresets: ReadonlyArray<readonly [string, RuleConfig]> = [
    ["M5C_RULE_CONFIG", M5C_RULE_CONFIG],
    ["M5A_RULE_CONFIG", M5A_RULE_CONFIG],
    ["M4B_RULE_CONFIG", M4B_RULE_CONFIG],
    ["M4A_RULE_CONFIG", M4A_RULE_CONFIG],
    ["M3_RULE_CONFIG", M3_RULE_CONFIG],
  ]
  for (const [name, config] of legacyPresets) {
    it(`${name} は両フラグとも false`, () => {
      for (const flag of FLAGS) expect(config[flag]).toBe(false)
    })
  }
  it("M8_RULE_CONFIG（DEFAULT_RULE_CONFIG）は roundEndVictory=true・roundEndCapitalFall=false", () => {
    expect(M8_RULE_CONFIG.roundEndVictory).toBe(true)
    expect(M8_RULE_CONFIG.roundEndCapitalFall).toBe(false)
    expect(DEFAULT_RULE_CONFIG.roundEndVictory).toBe(true)
    expect(DEFAULT_RULE_CONFIG.roundEndCapitalFall).toBe(false)
  })

  for (const flag of FLAGS) {
    it(`${flag} に boolean 以外を渡すと RangeError`, () => {
      expect(() => createRuleConfig({ [flag]: "yes" } as unknown as Partial<RuleConfig>)).toThrow(RangeError)
      expect(() => createRuleConfig({ [flag]: 1 } as unknown as Partial<RuleConfig>)).toThrow(RangeError)
    })
    it(`${flag}: undefined は省略扱いで DEFAULT_RULE_CONFIG を継承し、不正値は RangeError`, () => {
      expect(createRuleConfig({ [flag]: undefined } as Partial<RuleConfig>)[flag]).toBe(DEFAULT_RULE_CONFIG[flag])
      const brokenToString = { toString: null, valueOf: null }
      for (const bad of [null, 0, 1, "yes", {}, [], 1n, Symbol("flag"), Object.create(null), brokenToString]) {
        expect(() => createRuleConfig({ [flag]: bad } as unknown as Partial<RuleConfig>)).toThrow(RangeError)
      }
    })
    it(`${flag}: true/false を受け付け、他のキーは変えない`, () => {
      const cTrue = createRuleConfig({ [flag]: true })
      expect(cTrue[flag]).toBe(true)
      expect(cTrue.economicVictoryTreasury).toBe(DEFAULT_RULE_CONFIG.economicVictoryTreasury)
      const cFalse = createRuleConfig({ [flag]: false })
      expect(cFalse[flag]).toBe(false)
    })
  }
})

/** 勝利条件を緩め（接続 1 マス・資金 50）、必要な達成だけを craft で与える。 */
const cfg = (overrides: Partial<RuleConfig> = {}): Partial<RuleConfig> => ({
  economicVictoryTiles: 1,
  economicVictoryTreasury: 50,
  ...overrides,
})
const MEDIEVAL_A: PatchB = { techs: { A: ["Combat", "Navigation"] }, science: { A: 10 } }
const A_ECON: PatchB = { treasury: { A: 100 } }
const B_ECON: PatchB = { treasury: { B: 100 } }
const merge = (...patches: PatchB[]): PatchB =>
  patches.reduce<PatchB>((acc, p) => ({ ...acc, ...p, treasury: { ...acc.treasury, ...p.treasury }, science: { ...acc.science, ...p.science } }), {})

const endTurn = (s: EngineState): EngineState => ok(endPlayerTurn(s)).state

describe("roundEndVictory", () => {
  it("false（既定）: 中世解禁で即時に科学勝利する", () => {
    const r = ok(unlockTech(craftB(init7b(cfg()), MEDIEVAL_A), "Medieval")).state
    expect(r.status).toBe("Finished")
    expect(r.winner).toBe("WinnerA")
    expect(r.victoryReason).toBe("ScienceVictory")
  })

  it("false（既定）: A の手番終了で経済勝利が即時に決まる", () => {
    const r = endTurn(craftB(init7b(cfg()), A_ECON))
    expect(r.status).toBe("Finished")
    expect(r.winner).toBe("WinnerA")
    expect(r.victoryReason).toBe("EconomicVictory")
  })

  it("true: A の中世解禁では決着せず、A の手番末でも終わらず、B の手番終了で科学勝利", () => {
    const afterUnlock = ok(unlockTech(craftB(init7b(cfg({ roundEndVictory: true })), MEDIEVAL_A), "Medieval")).state
    expect(afterUnlock.status).toBe("Playing")
    expect(afterUnlock.techs.A).toContain("Medieval")
    const afterA = endTurn(afterUnlock)
    expect(afterA.status).toBe("Playing")
    expect(afterA.activePlayer).toBe("B")
    const afterB = endTurn(afterA)
    expect(afterB.status).toBe("Finished")
    expect(afterB.winner).toBe("WinnerA")
    expect(afterB.victoryReason).toBe("ScienceVictory")
  })

  it("true: A の経済達成も A の手番末では終わらず、B の手番終了で単独達成の勝ち", () => {
    const afterA = endTurn(craftB(init7b(cfg({ roundEndVictory: true })), A_ECON))
    expect(afterA.status).toBe("Playing")
    const afterB = endTurn(afterA)
    expect(afterB.status).toBe("Finished")
    expect(afterB.winner).toBe("WinnerA")
    expect(afterB.victoryReason).toBe("EconomicVictory")
  })

  it("true: B だけが経済達成なら B の手番終了で B の勝ち", () => {
    const afterB = endTurn(endTurn(craftB(init7b(cfg({ roundEndVictory: true })), B_ECON)))
    expect(afterB.winner).toBe("WinnerB")
    expect(afterB.victoryReason).toBe("EconomicVictory")
  })

  it("true: 同ラウンドの同時達成は VP の高い側が勝つ（A 科学 −19 差し引きでも B の資金保持が上回る）", () => {
    const s = craftB(init7b(cfg({ roundEndVictory: true })), merge(MEDIEVAL_A, B_ECON))
    const afterB = endTurn(endTurn(ok(unlockTech(s, "Medieval")).state))
    expect(afterB.status).toBe("Finished")
    expect(afterB.winner).toBe("WinnerB")
    expect(afterB.victoryReason).toBe("EconomicVictory")
  })

  it("true: 同時達成で A の VP が高ければ A の勝ち（勝因は A 側の達成種別）", () => {
    const s = craftB(init7b(cfg({ roundEndVictory: true })), merge(MEDIEVAL_A, { treasury: { A: 300, B: 100 } }))
    const afterB = endTurn(endTurn(ok(unlockTech(s, "Medieval")).state))
    expect(afterB.winner).toBe("WinnerA")
    expect(afterB.victoryReason).toBe("ScienceVictory")
  })

  it("true: 同時達成で VP が同点なら Draw", () => {
    const zeroVp = {
      vpPerConnectedTile: 0,
      vpPerEnclaveTile: 0,
      vpPerTreasury: 0,
      vpPerDefeat: 0,
      vpPerFacility: 0,
      vpPerScience: 0,
      vpPerRuins: 0,
      vpPerTech: 0,
    } as Partial<RuleConfig>
    const afterB = endTurn(endTurn(craftB(init7b(cfg({ roundEndVictory: true, ...zeroVp })), merge(A_ECON, B_ECON))))
    expect(afterB.status).toBe("Finished")
    expect(afterB.winner).toBe("Draw")
  })
})

describe("roundEndCapitalFall", () => {
  // 7×7: B 首都 45。B 部隊を遠ざけ、A0（HP1）を首都の隣へ置いて A の手番で首都へ入る。
  const prepare = (flag: boolean): { s: EngineState; capital: number; around: number } => {
    const base = init7b({ roundEndCapitalFall: flag, techEnabled: false })
    const capital = base.board.capitals.B
    const [around, other] = base.board.graph.neighbors(capital).filter((t) => base.board.graph.getTerrain(t) === "Land")
    const s = craftB(base, { units: { A0: { pos: around, hp: 1 }, A1: { pos: 0 }, B0: { pos: other }, B1: { pos: 6 } } })
    return { s, capital, around }
  }

  it("false（既定）: A が B 首都を占領した手番末で CapitalFall", () => {
    const { s, capital } = prepare(false)
    const r = endTurn(ok(stepUnit(s, "A0", capital)).state)
    expect(r.status).toBe("Finished")
    expect(r.winner).toBe("WinnerA")
    expect(r.victoryReason).toBe("CapitalFall")
  })

  it("true: A の手番末では決着せず B に 1 手番残る。B が奪還できなければ B の手番末で WinnerA (CapitalFall)", () => {
    const { s, capital } = prepare(true)
    const afterA = endTurn(ok(stepUnit(s, "A0", capital)).state)
    expect(afterA.status).toBe("Playing")
    expect(afterA.activePlayer).toBe("B")
    const afterB = endTurn(afterA)
    expect(afterB.status).toBe("Finished")
    expect(afterB.winner).toBe("WinnerA")
    expect(afterB.victoryReason).toBe("CapitalFall")
  })

  it("true: B が首都を奪還すれば続行する", () => {
    const { s, capital } = prepare(true)
    const afterA = endTurn(ok(stepUnit(s, "A0", capital)).state)
    // B0 を首都の隣へ置いて、HP1 の A0 を撃破して首都へ入る。
    const neighbor = afterA.board.graph.neighbors(capital).find((t) => afterA.board.graph.getTerrain(t) === "Land" && afterA.units.B1.pos !== t) as number
    const ready = craftB(afterA, { units: { B0: { pos: neighbor }, A0: { pos: capital, hp: 1 } } })
    const afterAttack = ok(attackUnit(ready, "B0", capital)).state
    expect(afterAttack.units.B0.pos).toBe(capital)
    const afterB = endTurn(afterAttack)
    expect(afterB.status).toBe("Playing")
    expect(afterB.tiles[capital].owner).toBe("B")
  })
})
