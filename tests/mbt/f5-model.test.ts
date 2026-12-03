// M4b F5 の TS 側の定数（tests/mbt/f5-model.ts）が formal/f5_tech_ranged.qnt のソースと一致すること、
// F5 の状態射影（tests/mbt/f5-state-projection.ts）と、非決定性の差し替え（会心・ファンブル。tests/mbt/f5-replay-runner.ts）の単体の振る舞い。
import { describe, expect, it } from "vitest"
import { createInitialState, endPlayerTurn, stepUnit, unlockTech } from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import { nextRngUint32 } from "../../src/core/rng.ts"
import { M4B_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { F5_INSTANCES as CHECKER_INSTANCES } from "../../scripts/f5-tech-ranged-witness.mjs"
import { blockOf, pureInt, pureStringSet, readSource } from "./f4-model.ts"
import {
  BOARD_2X6_F5,
  F5_BOARD,
  F5_BOARD_LABEL,
  F5_CONFIG_KEY_TO_RULE,
  F5_INSTANCES,
  F5_MACHINE_CONSTANTS,
  F5_MODEL_CONFIG,
  F5_MODEL_RULE_OVERRIDES,
  F5_TECH_IDS,
  F5_UNIT_IDS,
  f5MachineParamsOf,
  f5RuleConfig,
  f5StringSetValue,
  parseF5Board,
  parseF5ConfigRecord,
} from "./f5-model.ts"
import { CORE_F5_ENGINE, attackWithCrit, loadF5Trace, researchWithFumble } from "./f5-replay-runner.ts"
import { F5ProjectionError, decodeF5ModelState, diffF5, projectF5EngineState } from "./f5-state-projection.ts"

const MODEL = readSource("formal/f5_tech_ranged.qnt")
const root = (path: string): string => new URL(`../../${path}`, import.meta.url).pathname
const ok = (r: CommandResult): EngineState => {
  if (!r.ok) throw new Error(`拒否された: ${r.reason}`)
  return r.state
}

/** F5Config（ソースの値）を RuleConfig のキーへ写す。 */
function ruleValuesOf(record: Record<string, number | number[] | boolean>): Partial<Record<keyof RuleConfig, unknown>> {
  const keys = Object.keys(record)
  expect(keys.sort()).toEqual(Object.keys(F5_CONFIG_KEY_TO_RULE).sort())
  return Object.fromEntries(keys.map((k) => [F5_CONFIG_KEY_TO_RULE[k as keyof typeof F5_CONFIG_KEY_TO_RULE], record[k]]))
}
const pick = (config: RuleConfig, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(keys.map((k) => [k, (config as unknown as Record<string, unknown>)[k]]))

describe("BOARD_2X6_F5 と F5_MODEL_CONFIG の照合（ソースの定数と TS 側の定義）", () => {
  it("f5BoardSourceTest: 盤面の辺・地形（山・海）・陸の特徴・首都・初期領有・初期配置が formal の BOARD_2X6_F5 と一致する", () => {
    expect(BOARD_2X6_F5).toBe(F5_BOARD)
    const parsed = parseF5Board(MODEL)
    const { graph } = F5_BOARD
    expect([parsed.rows, parsed.cols]).toEqual([2, 6])
    const norm = (edges: readonly (readonly [number, number])[]): string[] =>
      edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`).sort()
    expect(norm(graph.edges)).toEqual(norm(parsed.edges))
    expect(parsed.edges).toHaveLength(21)
    expect(graph.tileIds.map((t) => graph.getTerrain(t))).toEqual(graph.tileIds.map((t) => parsed.terrain[t]))
    expect(graph.tileIds.filter((t) => graph.getTerrain(t) === "Mountain")).toEqual([2, 9])
    expect(graph.tileIds.filter((t) => graph.getTerrain(t) === "Sea")).toEqual([5, 6])
    expect(graph.tileIds.map((t) => graph.getLandFeature(t))).toEqual(graph.tileIds.map((t) => parsed.feature[t]))
    expect(F5_BOARD.capitals).toEqual(parsed.capitals)
    expect(graph.tileIds.map((t) => F5_BOARD.initialOwners.get(t) ?? null)).toEqual(graph.tileIds.map((t) => parsed.territory[t]))
    expect(F5_BOARD.initialUnits).toEqual(parsed.placement)
    // 山越しの距離2（1↔3、10↔8）と、距離2の全組がモデルの atRange2 の run テスト（boardTest）と一致する。
    expect(graph.tileIds.filter((t) => graph.isDistanceTwo(1, t))).toEqual([3, 8])
    expect(graph.tileIds.filter((t) => graph.isDistanceTwo(10, t))).toEqual([3, 8])
    expect(graph.tileIds.filter((t) => graph.isDistanceTwo(0, t))).toEqual([2, 7])
  })

  it("f5UnitIdsSourceTest: 部隊 ID 枠・技術 ID・機械の定数（HP・攻撃・移動力・道路閾値・盤外・NO_TURN）が RuleConfig と一致する", () => {
    expect(pureStringSet(MODEL, "UNIT_IDS")).toEqual([...F5_UNIT_IDS].sort())
    expect(pureStringSet(MODEL, "TECH_IDS")).toEqual([...F5_TECH_IDS].sort())
    expect(pureStringSet(MODEL, "EARLY_TECHS")).toEqual(["Combat", "Domestic", "Navigation"])
    expect(pureInt(MODEL, "MAX_UNITS_PER_PLAYER")).toBe(3)
    expect(pureInt(MODEL, "NO_TURN")).toBe(0)
    const config = f5RuleConfig(3)
    for (const [name, [key, value]] of Object.entries(F5_MACHINE_CONSTANTS)) {
      expect(pureInt(MODEL, name), name).toBe(value)
      expect(config[key], key).toBe(value)
    }
  })

  it("f5DefaultConfigSourceTest: F5_M4B_DEFAULT_CONFIG を換算表で写すと M4B_RULE_CONFIG と1対1で一致する", () => {
    const values = ruleValuesOf(parseF5ConfigRecord(blockOf(MODEL, "pure val F5_M4B_DEFAULT_CONFIG: F5Config = {")))
    expect(Object.keys(values)).toHaveLength(Object.keys(F5_CONFIG_KEY_TO_RULE).length)
    expect(new Set(Object.values(F5_CONFIG_KEY_TO_RULE)).size).toBe(Object.keys(F5_CONFIG_KEY_TO_RULE).length)
    expect(pick(M4B_RULE_CONFIG, Object.keys(values))).toEqual(values)
  })

  it("f5ModelConfigSourceTest: F5_MODEL_CONFIG（既定値＋縮めた13項目）を換算表で写すと f5RuleConfig と一致する（会心・ファンブルは照合時に差し替え）", () => {
    const defaults = parseF5ConfigRecord(blockOf(MODEL, "pure val F5_M4B_DEFAULT_CONFIG: F5Config = {"))
    const body = blockOf(MODEL, "pure val F5_MODEL_CONFIG: F5Config = {")
    expect(body).toContain("...F5_M4B_DEFAULT_CONFIG")
    const overrides = parseF5ConfigRecord(body)
    expect(Object.keys(overrides).sort()).toEqual(
      [
        "initialTreasury", "ecoCost", "sciCost", "defCost", "recruitCost", "slotThresholds", "economicTiles", "economicTreasury",
        "initialScience", "combatTechCost", "navigationTechCost", "domesticTechCost", "medievalTechCost",
      ].sort(),
    )
    expect(Object.keys(F5_MODEL_RULE_OVERRIDES).sort()).toEqual(
      Object.keys(overrides).map((k) => F5_CONFIG_KEY_TO_RULE[k as keyof typeof F5_CONFIG_KEY_TO_RULE]).sort(),
    )
    const values = ruleValuesOf({ ...defaults, ...overrides })
    for (const maxTurns of [2, 3]) {
      const config = f5RuleConfig(maxTurns)
      expect(pick(config, Object.keys(values))).toEqual(values)
      expect(config.maxTurns).toBe(maxTurns)
      expect(config.critRatePercent).toBe(0)
      expect(config.researchFumbleRatePercent).toBe(0)
    }
    expect(F5_MODEL_CONFIG).toEqual(f5RuleConfig(3))
  })

  it.each(Object.entries(F5_INSTANCES))("f5InstanceSourceTest: %s の f5_machine の定数がソースと独立チェッカーに一致する", (name, inst) => {
    const params = f5MachineParamsOf(readSource(inst.source), name)
    expect(params).toMatchObject({
      BOARD: "BOARD_2X6_F5", TRACK_SNAPSHOT: "true", TRAFFIC_CAP: "NO_TRAFFIC_CAP", CFG: "F5_MODEL_CONFIG",
      MAX_TURNS: String(inst.maxTurns), ALLOW_CRIT: String(inst.allowCrit), ALLOW_FUMBLE: String(inst.allowFumble),
    })
    const sets = { PLOTTABLE: inst.plottable, RECRUITERS: inst.recruiters, UNLOCKERS: inst.unlockers, UNLOCKABLE: inst.unlockable, RESEARCHERS: inst.researchers }
    for (const [key, expected] of Object.entries(sets)) expect(f5StringSetValue(params[key] as string), key).toEqual([...expected].sort())
    const checker = (CHECKER_INSTANCES as Record<string, Record<string, unknown>>)[name]
    expect(checker, `scripts/f5-tech-ranged-witness.mjs の F5_INSTANCES に ${name} がない`).toBeDefined()
    expect(checker).toMatchObject({
      maxTurns: inst.maxTurns, allowCrit: inst.allowCrit, allowFumble: inst.allowFumble, trafficCap: 0,
    })
    for (const [key, expected] of Object.entries(sets)) {
      expect([...(checker?.[key.toLowerCase()] as string[])].sort(), key).toEqual([...expected].sort())
    }
  })
})

describe("F5 の状態射影（観測18項目）", () => {
  const init = (): EngineState => CORE_F5_ENGINE.createInitialState(f5RuleConfig(3))

  it("f5InitialProjectionTest: TS の初期状態の射影が、モデルの初期状態（予備の A2・B2 は未配置、技術なし・世界初解禁ターン 0）と一致する", () => {
    const trace = loadF5Trace(root("tests/mbt/fixtures/m4b-witnesses/W5-01.itf.json"))
    const model = decodeF5ModelState(trace.trace.states[0] as never)
    const engine = projectF5EngineState(createInitialState(F5_BOARD_LABEL, f5RuleConfig(3), F5_BOARD))
    expect(Object.keys(model.units).sort()).toEqual(["A0", "A1", "B0", "B1"])
    expect(model.techs).toEqual({ A: [], B: [] })
    expect(model.techFirstUnlockedTurn).toEqual({ Combat: 0, Domestic: 0, Medieval: 0, Navigation: 0 })
    expect(diffF5(model, engine)).toEqual([])
  })

  it("f5TechProjectionTest: 技術は整列した集合、世界初解禁ターンは TS の null をモデルの NO_TURN = 0 に写し、正の整数はそのまま比べる", () => {
    const s = ok(unlockTech(ok(unlockTech(ok(CORE_F5_ENGINE.additionalResearch(init())), "Navigation")), "Combat"))
    const projected = projectF5EngineState(s)
    expect(projected.techs).toEqual({ A: ["Combat", "Navigation"], B: [] })
    expect(projected.techFirstUnlockedTurn).toEqual({ Combat: 1, Domestic: 0, Medieval: 0, Navigation: 1 })
    expect(projected.tiles["0"]?.defenseFacility).toBe(true)
  })

  it("f5ProjectionStrictTest: 知らない技術・技術の重複・世界初解禁ターン 0 / 負数・枠外の部隊・知らない項目は射影できない", () => {
    const s = init()
    const unknownTech = { ...s, techs: { ...s.techs, A: ["Steam"] } } as unknown as EngineState
    expect(() => projectF5EngineState(unknownTech)).toThrow(F5ProjectionError)
    const dupTech = { ...s, techs: { ...s.techs, A: ["Combat", "Combat"] } } as unknown as EngineState
    expect(() => projectF5EngineState(dupTech)).toThrow(/重複/)
    const zeroTurn = { ...s, techFirstUnlockedTurn: { ...s.techFirstUnlockedTurn, Combat: 0 } } as unknown as EngineState
    expect(() => projectF5EngineState(zeroTurn)).toThrow(/techFirstUnlockedTurn/)
    const negTurn = { ...s, techFirstUnlockedTurn: { ...s.techFirstUnlockedTurn, Combat: -1 } } as unknown as EngineState
    expect(() => projectF5EngineState(negTurn)).toThrow(/techFirstUnlockedTurn/)
    const extra = { ...s, units: { ...s.units, A3: { ...s.units["A0"], id: "A3" } } } as unknown as EngineState
    expect(() => projectF5EngineState(extra)).toThrow(F5ProjectionError)
    const unknown = { ...s, surprise: 1 } as unknown as EngineState
    expect(() => projectF5EngineState(unknown)).toThrow(/知らない項目/)
  })

  it("f5FogEnabledRejectTest: F5 の射影は霧の記憶 fog を落とすが、霧ありの設定（fogEnabled = true）の状態は例外にする", () => {
    const s = init()
    expect(s.config.fogEnabled).toBe(false)
    const foggy = { ...s, config: { ...s.config, fogEnabled: true } } as EngineState
    expect(() => projectF5EngineState(foggy)).toThrow(F5ProjectionError)
    expect(() => projectF5EngineState(foggy)).toThrow(/fogEnabled/)
  })

  it("f5VpProjectionTest: VP 内訳は技術 VP（techs）を含む9項目で写す", () => {
    let s = ok(unlockTech(init(), "Combat"))
    for (let i = 0; i < 6; i++) s = ok(endPlayerTurn(s))
    expect(s.status).toBe("Finished")
    const vp = projectF5EngineState(s).vpBreakdown
    expect(Object.keys(vp?.["A"] ?? {}).sort()).toEqual(
      ["connectedTiles", "defeatedEnemies", "enclaveTiles", "facilities", "ruins", "science", "techs", "total", "treasury"].sort(),
    )
    expect(vp?.["A"]?.techs).toBe(5)
    expect(vp?.["B"]?.techs).toBe(5)
  })
})

describe("非決定性の差し替え（src/core にテスト用の分岐を入れない）", () => {
  // A は戦闘技術、B1 10→4→3。T2 の A の手番で、丘 1 の A1 が山越しに 3 を撃てる（近接はできない）。
  const rangedReady = (config: RuleConfig = f5RuleConfig(3)): EngineState => {
    let s = ok(unlockTech(CORE_F5_ENGINE.createInitialState(config), "Combat"))
    s = ok(endPlayerTurn(s))
    s = ok(stepUnit(ok(stepUnit(s, "B1", 4)), "B1", 3))
    return ok(endPlayerTurn(s))
  }

  it("f5CritAdapterTest: 近接の crit=true は critRatePercent=100、false は 0 で通常の attackUnit を呼び、結果の設定は元に戻す", () => {
    // T1 A: A1 1→7→8。T1 B: B1 10→4→3（8 に隣接）。T2 A: 8 の A1 が 3（遺跡: 地形補正なし）を攻撃する。
    let s = CORE_F5_ENGINE.createInitialState(f5RuleConfig(3))
    s = ok(endPlayerTurn(ok(stepUnit(ok(stepUnit(s, "A1", 7)), "A1", 8))))
    s = ok(endPlayerTurn(ok(stepUnit(ok(stepUnit(s, "B1", 4)), "B1", 3))))
    const hit = attackWithCrit(CORE_F5_ENGINE, s, "A1", 3, true)
    const miss = attackWithCrit(CORE_F5_ENGINE, s, "A1", 3, false)
    expect(hit.ok && miss.ok).toBe(true)
    expect(hit.state.units["B1"]?.hp).toBe(1)
    expect(miss.state.units["B1"]?.hp).toBe(2)
    expect(hit.state.config).toBe(s.config)
    expect(miss.state.config).toBe(s.config)
  })

  it("f5FumbleAdapterTest: 追加研究の fumble=true は researchFumbleRatePercent=100（+2）、false は 0（+4）で呼び、PRNG は1回だけ進み、設定は元に戻す", () => {
    const s = CORE_F5_ENGINE.createInitialState(f5RuleConfig(3))
    const fumble = researchWithFumble(CORE_F5_ENGINE, s, true)
    const normal = researchWithFumble(CORE_F5_ENGINE, s, false)
    expect(fumble.ok && normal.ok).toBe(true)
    expect(fumble.state.science["A"]).toBe(s.science["A"] + 2)
    expect(normal.state.science["A"]).toBe(s.science["A"] + 4)
    expect(eventsOfKind(fumble.events, "AdditionalResearchCompleted")[0]?.isFumble).toBe(true)
    expect(eventsOfKind(normal.events, "AdditionalResearchCompleted")[0]?.isFumble).toBe(false)
    const once = nextRngUint32(s.rngState).nextState
    expect(fumble.state.rngState).toBe(once)
    expect(normal.state.rngState).toBe(once)
    expect(fumble.state.config).toBe(s.config)
    expect(normal.state.config).toBe(s.config)
    // 通常実行（researchFumbleRatePercent = 0）でも PRNG はちょうど1回進む。
    const plain = CORE_F5_ENGINE.additionalResearch(s)
    expect(plain.ok && plain.state.rngState === once).toBe(true)
  })

  it("f5RangedNoCritNoRngTest: 長距離攻撃は会心を乗せず（critRatePercent = 100 でも同じダメージ）、PRNG を進めない", () => {
    const base = rangedReady()
    const always = rangedReady(createRuleConfig({ ...f5RuleConfig(3), critRatePercent: 100 }))
    const r0 = CORE_F5_ENGINE.rangedAttackUnit(base, "A1", 3)
    const r1 = CORE_F5_ENGINE.rangedAttackUnit(always, "A1", 3)
    expect(r0.ok && r1.ok).toBe(true)
    expect(r0.state.units["B1"]?.hp).toBe(1)
    expect(r1.state.units["B1"]?.hp).toBe(1)
    expect(r0.state.rngState).toBe(base.rngState)
    expect(r1.state.rngState).toBe(always.rngState)
    expect(eventsOfKind(r1.events, "MeleeCombatResolved")).toHaveLength(0)
  })
})
