// M4a F4 の TS 側の定数（tests/mbt/f4-model.ts）が formal/f4_domestic_combat.qnt のソースと一致すること、
// F4 の状態射影（tests/mbt/f4-state-projection.ts）と会心の差し替え（tests/mbt/f4-replay-runner.ts）の単体の振る舞い。
import { describe, expect, it } from "vitest"
import { attackUnit, createInitialState, endPlayerTurn, recruitUnit, stepUnit } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { M4A_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import {
  F4_BOARD,
  F4_BOARD_LABEL,
  F4_CONFIG_KEY_TO_RULE,
  F4_INSTANCES,
  F4_MACHINE_CONSTANTS,
  F4_UNIT_IDS,
  blockOf,
  f4RuleConfig,
  machineParamsOf,
  parseConfigRecord,
  parseF4Board,
  pureInt,
  pureStringSet,
  readSource,
  stringSetValue,
} from "./f4-model.ts"
import { CORE_F4_ENGINE, attackWithCrit, loadF4Trace } from "./f4-replay-runner.ts"
import { F4ProjectionError, decodeF4ModelState, diffF4, projectF4EngineState } from "./f4-state-projection.ts"

const MODEL = readSource("formal/f4_domestic_combat.qnt")
const fixture = (name: string): string => `tests/mbt/fixtures/m4a-witnesses/${name}.itf.json`
const root = (path: string): string => new URL(`../../${path}`, import.meta.url).pathname

/** F4Config（ソースの値）を RuleConfig のキーへ写す。 */
function ruleValuesOf(record: Record<string, number | number[]>): Partial<Record<keyof RuleConfig, unknown>> {
  const keys = Object.keys(record)
  expect(keys.sort()).toEqual(Object.keys(F4_CONFIG_KEY_TO_RULE).sort())
  return Object.fromEntries(keys.map((k) => [F4_CONFIG_KEY_TO_RULE[k as keyof typeof F4_CONFIG_KEY_TO_RULE], record[k]]))
}
const pick = (config: RuleConfig, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(keys.map((k) => [k, (config as unknown as Record<string, unknown>)[k]]))

describe("BOARD_2X6_F4 と F4_MODEL_CONFIG の照合（ソースの定数と TS 側の定義）", () => {
  it("f4BoardSourceTest: 盤面の辺・地形・陸の特徴・首都・初期領有・初期配置が formal の BOARD_2X6_F4 と一致する", () => {
    const parsed = parseF4Board(MODEL)
    const { graph } = F4_BOARD
    expect([parsed.rows, parsed.cols]).toEqual([2, 6])
    const norm = (edges: readonly (readonly [number, number])[]): string[] =>
      edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`).sort()
    expect(norm(graph.edges)).toEqual(norm(parsed.edges))
    expect(parsed.edges).toHaveLength(21)
    expect(graph.tileIds.map((t) => graph.getTerrain(t))).toEqual(graph.tileIds.map((t) => parsed.terrain[t]))
    expect(graph.tileIds.map((t) => graph.getLandFeature(t))).toEqual(graph.tileIds.map((t) => parsed.feature[t]))
    expect(F4_BOARD.capitals).toEqual(parsed.capitals)
    expect(graph.tileIds.map((t) => F4_BOARD.initialOwners.get(t) ?? null)).toEqual(graph.tileIds.map((t) => parsed.territory[t]))
    expect(F4_BOARD.initialUnits).toEqual(parsed.placement)
  })

  it("f4UnitIdsSourceTest: 部隊 ID 枠（予備1体まで）と機械の定数（HP・攻撃・移動力・道路閾値・盤外）が RuleConfig と一致する", () => {
    expect(pureStringSet(MODEL, "UNIT_IDS")).toEqual([...F4_UNIT_IDS].sort())
    expect(pureInt(MODEL, "MAX_UNITS_PER_PLAYER")).toBe(3)
    const config = f4RuleConfig(2)
    for (const [name, [key, value]] of Object.entries(F4_MACHINE_CONSTANTS)) {
      expect(pureInt(MODEL, name), name).toBe(value)
      expect(config[key], key).toBe(value)
    }
    expect(config.seaPassable).toBe(false)
  })

  it("f4DefaultConfigSourceTest: F4_M4A_DEFAULT_CONFIG を換算表で写すと M4A_RULE_CONFIG と一致する", () => {
    const values = ruleValuesOf(parseConfigRecord(blockOf(MODEL, "pure val F4_M4A_DEFAULT_CONFIG: F4Config = {")))
    expect(pick(M4A_RULE_CONFIG, Object.keys(values))).toEqual(values)
  })

  it("f4ModelConfigSourceTest: F4_MODEL_CONFIG（既定値＋縮めた8項目）を換算表で写すと f4RuleConfig と一致する（会心は照合時に差し替え）", () => {
    const defaults = parseConfigRecord(blockOf(MODEL, "pure val F4_M4A_DEFAULT_CONFIG: F4Config = {"))
    const body = blockOf(MODEL, "pure val F4_MODEL_CONFIG: F4Config = {")
    expect(body).toContain("...F4_M4A_DEFAULT_CONFIG")
    const overrides = parseConfigRecord(body)
    expect(Object.keys(overrides).sort()).toEqual(
      ["initialTreasury", "ecoCost", "sciCost", "defCost", "recruitCost", "slotThresholds", "economicTiles", "economicTreasury"].sort(),
    )
    const values = ruleValuesOf({ ...defaults, ...overrides })
    for (const maxTurns of [1, 2, 3, 4]) {
      const config = f4RuleConfig(maxTurns)
      expect(pick(config, Object.keys(values))).toEqual(values)
      expect(config.maxTurns).toBe(maxTurns)
      expect(config.critRatePercent).toBe(0)
    }
  })

  it.each(Object.entries(F4_INSTANCES))("f4InstanceSourceTest: %s の f4_machine の定数がソースと一致する", (name, inst) => {
    const params = machineParamsOf(readSource(inst.source), name)
    expect(params).toMatchObject({
      BOARD: "BOARD_2X6_F4", TRACK_SNAPSHOT: "true", TRAFFIC_CAP: "NO_TRAFFIC_CAP", CFG: "F4_MODEL_CONFIG",
      MAX_TURNS: String(inst.maxTurns), ALLOW_CRIT: String(inst.allowCrit),
    })
    expect(stringSetValue(params["PLOTTABLE"] as string)).toEqual([...inst.plottable].sort())
    expect(stringSetValue(params["RECRUITERS"] as string)).toEqual([...inst.recruiters].sort())
  })
})

describe("F4 の状態射影", () => {
  const init = (): EngineState => CORE_F4_ENGINE.createInitialState(f4RuleConfig(2))

  it("f4InitialProjectionTest: TS の初期状態の射影が、モデルの初期状態（予備の A2・B2 は未配置なので units に出ない）と一致する", () => {
    const trace = loadF4Trace(root(fixture("W4-05")))
    const model = decodeF4ModelState(trace.trace.states[0] as never)
    const engine = projectF4EngineState(createInitialState(F4_BOARD_LABEL, f4RuleConfig(3), F4_BOARD))
    expect(Object.keys(model.units).sort()).toEqual(["A0", "A1", "B0", "B1"])
    expect(diffF4(model, engine)).toEqual([])
  })

  it("f4RecruitProjectionTest: 徴兵で出た A2 は units に現れ、newlyRecruited を比べる", () => {
    let state = init()
    state = (stepUnit(state, "A1", 2) as { state: EngineState }).state
    const r = recruitUnit(state)
    expect(r.ok).toBe(true)
    const projected = projectF4EngineState(r.state)
    expect(projected.units["A2"]).toMatchObject({ pos: 1, newlyRecruited: true, mp: 0, actedThisTurn: true })
  })

  it("f4ProjectionStrictTest: 枠外の部隊（A3）・施設の重複・知らない項目は射影できない", () => {
    const s = init()
    const extra = { ...s, units: { ...s.units, A3: { ...s.units["A0"], id: "A3" } } } as unknown as EngineState
    expect(() => projectF4EngineState(extra)).toThrow(F4ProjectionError)
    const dup = { ...s, tiles: { ...s.tiles, 0: { ...s.tiles[0], facilities: ["Economic", "Economic"] } } } as unknown as EngineState
    expect(() => projectF4EngineState(dup)).toThrow(/重複/)
    const unknown = { ...s, surprise: 1 } as unknown as EngineState
    expect(() => projectF4EngineState(unknown)).toThrow(/知らない項目/)
  })

  it("f4FogEnabledRejectTest: F4 の射影は霧の記憶 fog を落とすが、霧ありの設定（fogEnabled = true）の状態は例外にする", () => {
    const s = init()
    expect(s.config.fogEnabled).toBe(false)
    const foggy = { ...s, config: { ...s.config, fogEnabled: true } } as EngineState
    expect(() => projectF4EngineState(foggy)).toThrow(F4ProjectionError)
    expect(() => projectF4EngineState(foggy)).toThrow(/fogEnabled/)
  })

  it("f4NextUnitSeqTest: 次の徴兵の添字が、配置済みの部隊と食い違えば射影できない", () => {
    const s = init()
    const broken = { ...s, nextUnitSeq: { A: 3, B: 2 } } as unknown as EngineState
    expect(() => projectF4EngineState(broken)).toThrow(/nextUnitSeq/)
  })
})

describe("会心の差し替え（src/core にテスト用の分岐を入れない）", () => {
  // A1 1→2→3、B1 10→4（3 に隣接）。B の手番で 3 を攻撃する。
  const ready = (): EngineState => {
    let s = CORE_F4_ENGINE.createInitialState(f4RuleConfig(2))
    for (const [u, t] of [["A1", 2], ["A1", 3]] as const) s = (stepUnit(s, u, t) as { state: EngineState }).state
    s = (endPlayerTurn(s) as { state: EngineState }).state
    return (stepUnit(s, "B1", 4) as { state: EngineState }).state
  }

  it("f4CritAdapterTest: crit=true は critRatePercent=100、false は 0 で通常の attackUnit を呼び、結果の設定は元に戻す", () => {
    const s = ready()
    const hit = attackWithCrit(CORE_F4_ENGINE, s, "B1", 3, true)
    const miss = attackWithCrit(CORE_F4_ENGINE, s, "B1", 3, false)
    expect(hit.ok && miss.ok).toBe(true)
    expect(hit.state.units["A1"]?.hp).toBe(1)
    expect(miss.state.units["A1"]?.hp).toBe(2)
    expect(hit.state.config).toBe(s.config)
    expect(miss.state.config).toBe(s.config)
    // 素の attackUnit（critRatePercent=0）は会心なしと同じ。
    expect(attackUnit(s, "B1", 3).state.units["A1"]?.hp).toBe(2)
  })
})
