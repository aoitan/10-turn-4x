// M5a F6 の TS 側の定数（tests/mbt/f6-model.ts）が formal/f6_hybrid_fog.qnt・formal/witnesses/f6_witnesses.qnt・
// tests/mbt/models/f6_fog_mbt.qnt のソースと一致すること、F6 の状態射影（tests/mbt/f6-state-projection.ts）の単体の振る舞い、
// 非決定性の差し替え（会心・ファンブル）が霧の同期を壊さないこと、イベントフィルタの漏れ検査（tests/mbt/f6-replay-runner.ts）の単体の振る舞い。
import { describe, expect, it } from "vitest"
import {
  createInitialState,
  endPlayerTurn,
  projectEventsForPlayer,
  projectObservation,
  stepUnit,
  unlockTech,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { DEFAULT_RULE_CONFIG, M5A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { TILE_VISIBILITIES } from "../../src/core/observation.ts"
import type { PlayerObservation } from "../../src/core/observation.ts"
import { F6_INSTANCES as CHECKER_INSTANCES } from "../../scripts/f6-hybrid-fog-witness.mjs"
import { readSource, pureStringSet } from "./f4-model.ts"
import { F5_BOARD, F5_MODEL_CONFIG, F5_MODEL_RULE_OVERRIDES, F5_TECH_IDS, F5_UNIT_IDS } from "./f5-model.ts"
import {
  F6_BOARD,
  F6_HIDDEN_ECONOMY,
  F6_HIDDEN_TILE,
  F6_HIDDEN_UNIT,
  F6_INSTANCES,
  F6_MODEL_CONFIG,
  F6_MODEL_CONFIG_NO_FOG,
  F6_TECH_IDS,
  F6_UNIT_IDS,
  F6_VISIBILITIES,
  f6MachineParamsOf,
  f6RuleConfig,
} from "./f6-model.ts"
import { CORE_F6_ENGINE, f6EventLeaks, loadF6Trace, attackWithCrit, researchWithFumble } from "./f6-replay-runner.ts"
import {
  F6ProjectionError,
  checkF6ObservationExtensions,
  decodeF6ModelState,
  diffF6,
  projectF6EngineState,
  projectF6Observation,
} from "./f6-state-projection.ts"

const F6 = readSource("formal/f6_hybrid_fog.qnt")
const root = (path: string): string => new URL(`../../${path}`, import.meta.url).pathname
const ok = (r: CommandResult): EngineState => {
  if (!r.ok) throw new Error(`拒否された: ${r.reason}`)
  return r.state
}
const init = (fog = true): EngineState => CORE_F6_ENGINE.createInitialState(f6RuleConfig(3, fog))

describe("F6 の定数の照合（ソースの定数と TS 側の定義）", () => {
  it("f6BoardSourceTest: F6 のどのインスタンスも BOARD_2X6_F5 を使い、TS の F6_BOARD は F5_BOARD そのもの", () => {
    expect(F6_BOARD).toBe(F5_BOARD)
    for (const [name, inst] of Object.entries(F6_INSTANCES)) {
      expect(f6MachineParamsOf(readSource(inst.source), name)["BOARD"], name).toBe("BOARD_2X6_F5")
    }
    expect(F6).toContain('import f5_types.* from "./f5_tech_ranged"')
  })

  it("f6UnitIdsSourceTest: 部隊 ID 枠・技術 ID は F5 と同じで、可視性3段階はモデルの Visibility と TS の TILE_VISIBILITIES に一致する", () => {
    expect([...F6_UNIT_IDS]).toEqual([...F5_UNIT_IDS])
    expect([...F6_TECH_IDS]).toEqual([...F5_TECH_IDS])
    expect(pureStringSet(readSource("formal/f5_tech_ranged.qnt"), "UNIT_IDS")).toEqual([...F6_UNIT_IDS].sort())
    const m = /type Visibility = (\w+) \| (\w+) \| (\w+)/.exec(F6)
    expect(m?.slice(1)).toEqual([...F6_VISIBILITIES])
    expect([...TILE_VISIBILITIES]).toEqual([...F6_VISIBILITIES])
  })

  it("f6ModelConfigSourceTest: F6_MODEL_CONFIG = F5_MODEL_CONFIG（コア）＋ fogEnabled（M5A_RULE_CONFIG 基準で true・遺跡の選択なし）。霧なし版は F5 の照合設定と一致する", () => {
    expect(F6).toMatch(/pure val F6_MODEL_CONFIG: F5Config = F5_MODEL_CONFIG\b/)
    expect(M5A_RULE_CONFIG.fogEnabled).toBe(true)
    expect(M5A_RULE_CONFIG.ruinsChoiceEnabled).toBe(false)
    expect(DEFAULT_RULE_CONFIG.fogEnabled).toBe(true)
    expect(DEFAULT_RULE_CONFIG.ruinsChoiceEnabled).toBe(true)
    expect(F6_MODEL_CONFIG.ruinsChoiceEnabled).toBe(false)
    expect(F6_MODEL_CONFIG).toEqual(f6RuleConfig(3, true))
    expect(F6_MODEL_CONFIG).toEqual({ ...F5_MODEL_CONFIG, fogEnabled: true })
    expect(F6_MODEL_CONFIG).toEqual(
      createRuleConfig({ ...M5A_RULE_CONFIG, ...F5_MODEL_RULE_OVERRIDES, maxTurns: 3, critRatePercent: 0, researchFumbleRatePercent: 0 }),
    )
    expect(F6_MODEL_CONFIG_NO_FOG).toEqual(F5_MODEL_CONFIG)
    expect(F6_MODEL_CONFIG_NO_FOG.fogEnabled).toBe(false)
  })

  it("f6HiddenConstantsSourceTest: HIDDEN_TILE・HIDDEN_UNIT・HIDDEN_ECONOMY がソースの値と一致する", () => {
    const record = (name: string): string => {
      const m = new RegExp(`pure val ${name}: \\w+ = \\{([^}]*)\\}`, "s").exec(F6)
      if (m === null) throw new Error(`${name} がありません`)
      return (m[1] as string).replace(/\s+/g, " ").trim()
    }
    expect(record("HIDDEN_TILE")).toBe(
      "owner: None, traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false, economicFacility: false, scienceFacility: false, defenseFacility: false,",
    )
    expect(F6_HIDDEN_TILE).toEqual({
      owner: null, traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false, economicFacility: false, scienceFacility: false,
      defenseFacility: false,
    })
    expect(record("HIDDEN_UNIT")).toBe("seen: false, pos: OFF_BOARD, hp: 0")
    expect(F6_HIDDEN_UNIT).toEqual({ seen: false, pos: -1, hp: 0 })
    expect(record("HIDDEN_ECONOMY")).toBe("shown: false, treasury: 0, science: 0, connectedTiles: Set(), exploredRuinsCount: 0")
    expect(F6_HIDDEN_ECONOMY).toEqual({ shown: false, treasury: 0, science: 0, connectedTiles: [], exploredRuinsCount: 0 })
  })

  it.each(Object.entries(F6_INSTANCES))("f6InstanceSourceTest: %s の f6_machine の定数がソースと独立チェッカーに一致する", (name, inst) => {
    const params = f6MachineParamsOf(readSource(inst.source), name)
    expect(params).toMatchObject({
      BOARD: "BOARD_2X6_F5", TRACK_SNAPSHOT: "true", TRAFFIC_CAP: "NO_TRAFFIC_CAP", CFG: "F6_MODEL_CONFIG", FOG_BUG: "NoBug",
      MAX_TURNS: String(inst.maxTurns), ALLOW_CRIT: String(inst.allowCrit), ALLOW_FUMBLE: String(inst.allowFumble),
      FOG_ENABLED: String(inst.fogEnabled),
    })
    const sets = { PLOTTABLE: inst.plottable, RECRUITERS: inst.recruiters, UNLOCKERS: inst.unlockers, UNLOCKABLE: inst.unlockable, RESEARCHERS: inst.researchers }
    const named = (raw: string): string[] =>
      raw === "UNIT_IDS" ? [...F6_UNIT_IDS].sort() : raw === "PLAYERS" ? ["A", "B"] : raw === "TECH_IDS" ? [...F6_TECH_IDS].sort()
        : [...raw.matchAll(/"(\w+)"/g)].map((x) => x[1] as string).sort()
    for (const [key, expected] of Object.entries(sets)) expect(named(params[key] as string), key).toEqual([...expected].sort())
    const checker = (CHECKER_INSTANCES as Record<string, Record<string, unknown>>)[name]
    expect(checker, `scripts/f6-hybrid-fog-witness.mjs の F6_INSTANCES に ${name} がない`).toBeDefined()
    expect(checker).toMatchObject({ maxTurns: inst.maxTurns, allowCrit: inst.allowCrit, allowFumble: inst.allowFumble, fogEnabled: inst.fogEnabled })
    for (const [key, expected] of Object.entries(sets)) {
      expect([...(checker?.[key.toLowerCase()] as string[])].sort(), key).toEqual([...expected].sort())
    }
  })
})

describe("F6 の状態射影（観測18項目＋ explored・snapshots・observation）", () => {
  it("f6InitialProjectionTest: TS の初期状態の射影が、Witness（霧あり・霧なし）の状態0と霧・両勢力の観測まで完全一致する", () => {
    const fog = decodeF6ModelState(loadF6Trace(root("tests/mbt/fixtures/m5a-witnesses/W6-01.itf.json")).trace.states[0] as never)
    expect(diffF6(fog, projectF6EngineState(createInitialState("grid2x4_hex", f6RuleConfig(3, true), F6_BOARD)))).toEqual([])
    expect(fog.explored).toEqual({ A: [0, 1, 2, 6, 7, 11], B: [0, 4, 5, 9, 10, 11] })
    expect(fog.observation["A"]?.tiles["3"]).toEqual({ visibility: "Unexplored", tile: F6_HIDDEN_TILE })
    expect(fog.observation["A"]?.units["B0"]).toEqual(F6_HIDDEN_UNIT)
    expect(fog.observation["A"]?.economy["B"]).toEqual(F6_HIDDEN_ECONOMY)
    expect(fog.observation["A"]?.vp).toBeNull()
    const noFog = decodeF6ModelState(loadF6Trace(root("tests/mbt/fixtures/m5a-witnesses/W6-06.itf.json")).trace.states[0] as never)
    expect(diffF6(noFog, projectF6EngineState(init(false)))).toEqual([])
    expect(noFog.observation["A"]?.units["B0"]?.seen).toBe(true)
  })

  it("f6ObservationProjectionStrictTest: Unexplored のマスの地形・特徴・首都・スナップショットの漏れ、秘匿経済の数値の漏れ、枠外の部隊は丸めずに射影エラー", () => {
    const s = init()
    const base = projectObservation(s, "A")
    const withTile = (patch: object): PlayerObservation =>
      ({ ...base, tiles: { ...base.tiles, 3: { ...base.tiles[3], ...patch } } }) as PlayerObservation
    expect(base.tiles[3]?.visibility).toBe("Unexplored")
    for (const leak of [{ terrain: "Land" }, { feature: "Ruins" }, { capitalOf: "B" }, { snapshot: { ...F6_HIDDEN_TILE, facilities: [] } }]) {
      expect(() => projectF6Observation(s, "A", withTile(leak)), JSON.stringify(leak)).toThrow(F6ProjectionError)
      expect(() => projectF6Observation(s, "A", withTile(leak))).toThrow(/Unexplored/)
    }
    for (const field of ["treasury", "science", "exploredRuinsCount"]) {
      const leaked = { ...base, economy: { ...base.economy, B: { ...base.economy.B, [field]: 4 } } } as PlayerObservation
      expect(() => projectF6Observation(s, "A", leaked), field).toThrow(new RegExp(`economy\\.B\\.${field}`))
    }
    const conn = { ...base, economy: { ...base.economy, B: { ...base.economy.B, connectedTiles: [10, 11] } } } as unknown as PlayerObservation
    expect(() => projectF6Observation(s, "A", conn)).toThrow(/economy\.B\.connectedTiles/)
    const outside = { ...base, units: { ...base.units, A9: { id: "A9", owner: "A", pos: 0, hp: 4, newlyRecruited: false } } } as PlayerObservation
    expect(() => projectF6Observation(s, "A", outside)).toThrow(F6ProjectionError)
    const explored = projectObservation(s, "A").tiles[11]
    expect(explored?.visibility).toBe("Explored")
    const lost = { ...base, tiles: { ...base.tiles, 11: { ...explored, snapshot: null } } } as PlayerObservation
    expect(() => projectF6Observation(s, "A", lost)).toThrow(/snapshot/)
  })

  it("f6ResourceSlotIdProjectionTest: Visible / Explored の資源マスの resourceSlotId は、そのマスの既知スロットと一致しなければ射影エラー（M14-A1-m2）", () => {
    const s = init(false)
    const base = projectObservation(s, "A")
    const resources = Object.values(base.tiles).filter((t) => t.visibility !== "Unexplored" && t.feature === "Resource")
    expect(resources.length).toBeGreaterThan(0)
    // 正しい射影は通る。
    expect(() => projectF6Observation(s, "A", base)).not.toThrow()
    const target = resources[0]
    expect(target.resourceSlotId).toEqual(expect.any(String))
    const withSlot = (slot: unknown): PlayerObservation =>
      ({ ...base, tiles: { ...base.tiles, [target.id]: { ...target, resourceSlotId: slot } } }) as PlayerObservation
    // 別マスのスロット ID・空文字・null を明示した値は不一致で射影エラー。
    const other = resources.find((r) => r.resourceSlotId !== target.resourceSlotId)?.resourceSlotId ?? "iron_atk_wrong_tile"
    for (const wrong of [other, "", "grain_other", null]) {
      expect(() => projectF6Observation(s, "A", withSlot(wrong)), String(wrong)).toThrow(/既知スロット/)
    }
    // 省略は情報を増やさないので許す（F6 の変異ヘルパーは観測マスを作り直す）。
    const { resourceSlotId: _omit, ...withoutSlot } = target
    const omitted = { ...base, tiles: { ...base.tiles, [target.id]: withoutSlot } } as PlayerObservation
    expect(() => projectF6Observation(s, "A", omitted)).not.toThrow()
  })

  it("f6RecruitFlagHiddenProjectionTest: 霧ありの進行中、視界外（Unexplored / Explored）の敵部隊の newlyRecruited は null 必須で、真偽値なら漏洩として射影エラー（M5a-T04-fix1 S01）", () => {
    const s = init()
    const base = projectObservation(s, "A")
    expect(base.tiles[3]?.visibility).toBe("Unexplored")
    const enemyAt = (flag: boolean | null): PlayerObservation =>
      ({ ...base, units: { ...base.units, B0: { id: "B0", owner: "B", pos: 3, hp: s.units["B0"]!.hp, newlyRecruited: flag } } }) as PlayerObservation
    expect(() => projectF6Observation(s, "A", enemyAt(false))).toThrow(/newlyRecruited/)
    expect(() => projectF6Observation(s, "A", enemyAt(true))).toThrow(/newlyRecruited/)
    expect(projectF6Observation(s, "A", enemyAt(null)).units["B0"]).toEqual({ seen: true, pos: 3, hp: s.units["B0"]!.hp })
    // 自軍の部隊は真値が必須（null は射影エラー）。
    const ownId = Object.keys(base.units).find((id) => base.units[id]!.owner === "A")!
    const ownNull = { ...base, units: { ...base.units, [ownId]: { ...base.units[ownId]!, newlyRecruited: null } } } as PlayerObservation
    expect(() => projectF6Observation(s, "A", ownNull)).toThrow(/newlyRecruited/)
  })

  it("f6DeadUnitProjectionTest: 消滅した部隊（HP 0）が観測に残れば、HIDDEN_UNIT と食い違う差分として現れる（丸めない）", () => {
    const s = init()
    const base = projectObservation(s, "A")
    // 視界外の敵部隊の徴兵直後フラグは null（M5a-T04-fix1 S01）。ここでは HP 0 の丸めだけを確かめる。
    const dead = { ...base, units: { ...base.units, B1: { id: "B1", owner: "B", pos: 10, hp: 0, newlyRecruited: null } } } as PlayerObservation
    expect(projectF6Observation(s, "A", dead).units["B1"]).toEqual({ seen: true, pos: 10, hp: 0 })
  })

  it("f6SlotsAndExtensionsTest: 霧ありの進行中は相手手番の行動枠が null で、偽った値・公開情報の食い違い・視界の配列の食い違いは拡張検査で拒否する", () => {
    const s = ok(endPlayerTurn(init()))
    const obsA = projectObservation(s, "A")
    expect(obsA.remainingSlots).toBeNull()
    expect(obsA.maxSlotsThisTurn).toBeNull()
    expect(() => checkF6ObservationExtensions(s, "A", obsA)).not.toThrow()
    expect(() => checkF6ObservationExtensions(s, "A", { ...obsA, remainingSlots: 3 })).toThrow(/remainingSlots/)
    expect(() => checkF6ObservationExtensions(s, "A", { ...obsA, maxSlotsThisTurn: 3 })).toThrow(/maxSlotsThisTurn/)
    expect(() => checkF6ObservationExtensions(s, "A", { ...obsA, turn: 9 })).toThrow(/turn/)
    expect(() => checkF6ObservationExtensions(s, "A", { ...obsA, visibleTiles: [0] })).toThrow(/visibleTiles/)
    expect(() => checkF6ObservationExtensions(s, "A", { ...obsA, unitSightTiles: [0] })).toThrow(/unitSightTiles/)
    expect(() => checkF6ObservationExtensions(s, "A", { ...obsA, exploredTiles: [0] })).toThrow(/exploredTiles/)
    const obsB = projectObservation(s, "B")
    expect(obsB.remainingSlots).toBe(s.remainingSlots)
    expect(() => checkF6ObservationExtensions(s, "B", { ...obsB, remainingSlots: null })).toThrow(/remainingSlots/)
    const noFog = ok(endPlayerTurn(init(false)))
    expect(projectObservation(noFog, "A").remainingSlots).toBe(noFog.remainingSlots)
  })

  it("f6FogProjectionTest: 霧の記憶は state.fog を写し、知らない勢力・スナップショットのキーの不一致は丸めずに差分か射影エラーにする", () => {
    const s = ok(stepUnit(ok(stepUnit(init(), "A1", 7)), "A1", 8))
    const projected = projectF6EngineState(s)
    expect(projected.explored["A"]).toEqual([0, 1, 2, 6, 7, 8, 11])
    expect(Object.keys(projected.snapshots["A"] ?? {}).map(Number).sort((a, b) => a - b)).toEqual([0, 1, 2, 6, 7, 8, 11])
    expect(projected.observation["A"]?.tiles["3"]?.visibility).toBe("Unexplored")
    const extra = { ...s, fog: { ...s.fog, C: s.fog.A } } as unknown as EngineState
    expect(() => projectF6EngineState(extra)).toThrow(F6ProjectionError)
    const dup = { ...s, fog: { ...s.fog, A: { ...s.fog.A, exploredTiles: [0, 0, 1] } } } as unknown as EngineState
    expect(() => projectF6EngineState(dup)).toThrow(/重複/)
  })
})

describe("非決定性の差し替えと霧（src/core にテスト用の分岐を入れない）", () => {
  it("f6CritAdapterTest: 近接の会心の差し替えは設定を元に戻し、霧の同期（fogEnabled）も通常の呼び出しと同じになる", () => {
    let s = init()
    s = ok(endPlayerTurn(ok(stepUnit(ok(stepUnit(s, "A1", 7)), "A1", 8))))
    s = ok(endPlayerTurn(ok(stepUnit(ok(stepUnit(s, "B1", 4)), "B1", 3))))
    const hit = attackWithCrit(CORE_F6_ENGINE, s, "A1", 3, true)
    const miss = attackWithCrit(CORE_F6_ENGINE, s, "A1", 3, false)
    expect(hit.ok && miss.ok).toBe(true)
    expect(hit.state.config).toBe(s.config)
    expect(miss.state.config.fogEnabled).toBe(true)
    expect(miss.state.fog).toEqual(ok(CORE_F6_ENGINE.attackUnit(s, "A1", 3)).fog)
  })

  it("f6FumbleAdapterTest: 追加研究のファンブルの差し替えは設定を元に戻し、相手の観測の経済は秘匿のまま", () => {
    const s = ok(endPlayerTurn(init()))
    const fumble = researchWithFumble(CORE_F6_ENGINE, s, true)
    expect(fumble.ok).toBe(true)
    expect(fumble.state.config).toBe(s.config)
    expect(fumble.state.science["B"]).toBe(s.science["B"] + 2)
    expect(projectObservation(fumble.state, "A").economy.B.shown).toBe(false)
    expect(diffF6(projectF6EngineState(s).observation["A"], projectF6EngineState(fumble.state).observation["A"])).toEqual([])
  })
})

describe("イベントフィルタの漏れ検査（projectEventsForPlayer）", () => {
  it("f6EventLeakCheckTest: 正しいフィルタは漏れなし。視界外の相手の移動・相手の解禁（科学の数値）を残すと漏れとして検出する", () => {
    let s = ok(unlockTech(init(), "Combat"))
    s = ok(endPlayerTurn(s))
    const before = s
    const moved = CORE_F6_ENGINE.stepUnit(before, "B1", 4)
    expect(moved.ok).toBe(true)
    const after = (moved as { state: EngineState }).state
    const exp = (st: EngineState) => projectF6EngineState(st)
    const kept = projectEventsForPlayer(moved.events, "A", before, after)
    expect(f6EventLeaks(moved.events, kept, "A", before, after, exp(before), exp(after))).toEqual([])
    expect(f6EventLeaks(moved.events, moved.events, "A", before, after, exp(before), exp(after)).join("\n")).toMatch(/UnitStepped/)
    const unlocked = CORE_F6_ENGINE.unlockTech(before, "Combat")
    const after2 = (unlocked as { state: EngineState }).state
    expect(f6EventLeaks(unlocked.events, unlocked.events, "A", before, after2, exp(before), exp(after2)).join("\n")).toMatch(/TechUnlocked/)
    expect(f6EventLeaks(unlocked.events, [], "B", before, after2, exp(before), exp(after2)).join("\n")).toMatch(/自軍/)
  })

  it("f6PublicSeqContractTest: 霧ありの進行中は可視イベントだけの 0 始まりの seq を必須とし、生の seq・内容の書き換え・順序の入れ替えを検出する（M14-A1-M1）", () => {
    let s = ok(unlockTech(init(), "Combat"))
    s = ok(endPlayerTurn(s))
    const before = s
    const ended = CORE_F6_ENGINE.endPlayerTurn(before)
    expect(ended.ok).toBe(true)
    const after = (ended as { state: EngineState }).state
    const exp = (st: EngineState) => projectF6EngineState(st)
    expect(ended.events[0].seq).toBeGreaterThan(0)
    for (const p of ["A", "B"] as const) {
      const kept = projectEventsForPlayer(ended.events, p, before, after)
      expect(kept.length).toBeGreaterThan(1)
      expect(kept.map((e) => e.seq)).toEqual(kept.map((_, i) => i))
      expect(f6EventLeaks(ended.events, kept, p, before, after, exp(before), exp(after))).toEqual([])
      // 選別・内容は正しくても生の seq を残せば漏れ。
      const raw = kept.map((e) => ended.events.find((o) => o.kind === e.kind && JSON.stringify({ ...o, seq: 0 }) === JSON.stringify({ ...e, seq: 0 })) ?? e)
      expect(f6EventLeaks(ended.events, raw, p, before, after, exp(before), exp(after)).join("\n")).toMatch(/公開 seq/)
      // 連番は正しくても順序を入れ替えれば検出する。
      const swapped = [kept[1], kept[0], ...kept.slice(2)].map((e, i) => ({ ...e, seq: i }))
      expect(f6EventLeaks(ended.events, swapped, p, before, after, exp(before), exp(after)).join("\n")).toMatch(/順序/)
      // 連番は正しくても内容（ターン）を書き換えれば検出する。
      const edited = kept.map((e, i) => (i === 0 ? { ...e, turn: e.turn + 1 } : e))
      expect(f6EventLeaks(ended.events, edited, p, before, after, exp(before), exp(after)).join("\n")).toMatch(/書き換えた/)
    }
    // God・霧なし・決着後は元の seq のまま。
    expect(projectEventsForPlayer(ended.events, "God", before, after)).toEqual(ended.events)
  })

  describe("f6OpponentHealContractTest: 相手の回復は部隊ごとの合計1件だけを期待し、段階の追加・合計量の差し替え・欠落を検出する（M14-A1-M1）", () => {
    // B の手番終了で B0・B1 が回復する盤面を、A の視界内（B1 はマス 2、B0 はマス 7）へ置き直す。B1 は森相当の2段階回復
    // （接続回復 +2 → 地形再生 +1、合計 +3）、B0 は1段階回復（+1）の生イベント列を組み立てる（生の並びは B1 → B0）。
    const scenario = () => {
      let s = ok(unlockTech(init(), "Combat"))
      s = ok(endPlayerTurn(s))
      const place = (st: EngineState, hp: Record<string, number>): EngineState => ({
        ...st,
        units: {
          ...st.units,
          B0: { ...st.units["B0"], pos: 7, hp: hp["B0"] },
          B1: { ...st.units["B1"], pos: 2, hp: hp["B1"] },
        },
      })
      const before = place(s, { B0: 2, B1: 1 })
      const ended = CORE_F6_ENGINE.endPlayerTurn(before)
      expect(ended.ok).toBe(true)
      const after = place((ended as { state: EngineState }).state, { B0: 3, B1: 4 })
      const base = ended.events.filter((e) => e.kind !== "UnitAutoHealed")
      const at = base.findIndex((e) => e.kind === "PlayerTurnEnded")
      const seq0 = ended.events[0].seq
      const heals: GameEvent[] = [
        { kind: "UnitAutoHealed", unitId: "B1", owner: "B", tileId: 2, amount: 2, newHp: 3, sourceKind: "connected_heal", seq: 0, turn: before.turn },
        { kind: "UnitAutoHealed", unitId: "B1", owner: "B", tileId: 2, amount: 1, newHp: 4, sourceKind: "terrain_regenerate", seq: 0, turn: before.turn },
        { kind: "UnitAutoHealed", unitId: "B0", owner: "B", tileId: 7, amount: 1, newHp: 3, seq: 0, turn: before.turn },
      ]
      const events = [...base.slice(0, at), ...heals, ...base.slice(at)].map((e, i) => ({ ...e, seq: seq0 + i }) as GameEvent)
      const exp = (st: EngineState) => projectF6EngineState(st)
      const kept = projectEventsForPlayer(events, "A", before, after)
      const leaks = (shown: readonly GameEvent[]) =>
        f6EventLeaks(events, shown.map((e, i) => ({ ...e, seq: i }) as GameEvent), "A", before, after, exp(before), exp(after))
      return { events, kept, leaks }
    }
    const healsOf = (es: readonly GameEvent[]) => es.filter((e) => e.kind === "UnitAutoHealed")

    it("正しいフィルタ: B0・B1 とも合計1件（段階なし・部隊 ID 順・B1 は合計 +3）で、漏れなし", () => {
      const { kept, leaks } = scenario()
      expect(healsOf(kept)).toEqual([
        expect.objectContaining({ unitId: "B0", amount: 1, newHp: 3 }),
        expect.objectContaining({ unitId: "B1", amount: 3, newHp: 4 }),
      ])
      expect(healsOf(kept).some((e) => "sourceKind" in e)).toBe(false)
      expect(leaks(kept)).toEqual([])
      // 並びを生の順（B1 → B0）へ戻すと部隊 ID 順の違反として検出する。
      const i0 = kept.findIndex((e) => e.kind === "UnitAutoHealed" && e.unitId === "B0")
      const i1 = kept.findIndex((e) => e.kind === "UnitAutoHealed" && e.unitId === "B1")
      const swapped = kept.map((e, i) => (i === i0 ? kept[i1] : i === i1 ? kept[i0] : e))
      expect(leaks(swapped).join("\n")).toMatch(/順序/)
    })

    it("Sol 1: sourceKind を消した中間回復（B1 の接続回復 +2 → HP 3）を追加すると、件数過剰として検出する", () => {
      const { kept, leaks } = scenario()
      const at = kept.findIndex((e) => e.kind === "UnitAutoHealed" && e.unitId === "B1")
      const stage: GameEvent = { kind: "UnitAutoHealed", unitId: "B1", owner: "B", tileId: 2, amount: 2, newHp: 3, seq: 0, turn: kept[at].turn }
      const tampered = [...kept.slice(0, at), stage, ...kept.slice(at)]
      expect(tampered.some((e) => "sourceKind" in e)).toBe(false)
      const problems = leaks(tampered)
      expect(problems).not.toEqual([])
      expect(problems.join("\n")).toMatch(/B1|回復/)
    })

    it("Sol 2: 合計回復 +3 を最終段階の +1 へ差し替えると、合計量の不一致として検出する", () => {
      const { kept, leaks } = scenario()
      const tampered = kept.map((e) => (e.kind === "UnitAutoHealed" && e.unitId === "B1" ? ({ ...e, amount: 1 } as GameEvent) : e))
      const problems = leaks(tampered)
      expect(problems).not.toEqual([])
      expect(problems.join("\n")).toMatch(/書き換えた|合計量/)
    })

    it("Sol 3: 可視の集約回復（B1）を削除すると、欠落として検出する", () => {
      const { kept, leaks } = scenario()
      const tampered = kept.filter((e) => !(e.kind === "UnitAutoHealed" && e.unitId === "B1"))
      expect(tampered.length).toBe(kept.length - 1)
      const problems = leaks(tampered)
      expect(problems).not.toEqual([])
      expect(problems.join("\n")).toMatch(/欠落|伏せた/)
    })

    it("Sol 4: 相手の集約回復2件（部隊 ID 順）を TurnAdvanced の後ろ、または先行する可視イベントの前へ動かすと、順序違反として検出する", () => {
      const { kept, leaks } = scenario()
      const isHeal = (e: GameEvent) => e.kind === "UnitAutoHealed"
      const heals = kept.filter(isHeal)
      expect(heals.length).toBe(2)
      const rest = kept.filter((e) => !isHeal(e))
      const turnAt = rest.findIndex((e) => e.kind === "TurnAdvanced")
      expect(turnAt).toBeGreaterThanOrEqual(0)
      // 後ろへ: TurnAdvanced の後ろへ回復2件を移す。
      expect(leaks([...rest.slice(0, turnAt + 1), ...heals, ...rest.slice(turnAt + 1)]).join("\n")).toMatch(/順序/)
      // 前へ: 元は先行する可視イベントの後ろにある回復2件を、先頭へ移す。
      const firstHeal = kept.findIndex(isHeal)
      expect(firstHeal).toBeGreaterThan(0)
      expect(leaks([...heals, ...rest]).join("\n")).toMatch(/順序/)
    })
  })
})
