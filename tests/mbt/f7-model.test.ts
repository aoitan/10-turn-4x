// M5c F7 の TS 側の定数（tests/mbt/f7-model.ts）が formal/f7_ruins_choice.qnt・formal/witnesses/f7_witnesses.qnt・
// tests/mbt/models/f7_ruins_choice_mbt.qnt のソースと一致すること、F7 の状態射影（tests/mbt/f7-state-projection.ts）の単体の振る舞い
// （選択フェーズの2変数・観測の phase・保留の秘匿と、TS だけの拡張検査）、イベントフィルタの漏れ検査（tests/mbt/f7-replay-runner.ts）。
import { describe, expect, it } from "vitest"
import { endPlayerTurn, projectEventsForPlayer, projectObservation, stepUnit } from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import { DEFAULT_RULE_CONFIG, M5A_RULE_CONFIG, M5C_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { getRuinsRewardPool } from "../../src/core/ruins.ts"
import type { PlayerObservation } from "../../src/core/observation.ts"
import { F7_INSTANCES as CHECKER_INSTANCES, F7_CANDIDATES as CHECKER_CANDIDATES } from "../../scripts/f7-ruins-choice-witness.mjs"
import { readSource } from "./f4-model.ts"
import { F5_BOARD, F5_TECH_IDS, F5_UNIT_IDS } from "./f5-model.ts"
import { F6_MODEL_CONFIG } from "./f6-model.ts"
import {
  BOARD_F7_FALL,
  F7_BOARD,
  F7_CANDIDATES,
  F7_HIDDEN_PHASE_VIEW,
  F7_INSTANCES,
  F7_MODEL_CONFIG,
  F7_PHASES,
  f7BoardOf,
  f7MachineParamsOf,
  f7RuleConfig,
} from "./f7-model.ts"
import { CORE_F7_ENGINE, f7EventLeaks, loadF7Trace } from "./f7-replay-runner.ts"
import {
  F7ProjectionError,
  checkF7ObservationExtensions,
  decodeF7ModelState,
  diffF7,
  projectF7EngineState,
} from "./f7-state-projection.ts"

const F7 = readSource("formal/f7_ruins_choice.qnt")
const root = (path: string): string => new URL(`../../${path}`, import.meta.url).pathname
const ok = (r: CommandResult): EngineState => {
  if (!r.ok) throw new Error(`拒否された: ${r.reason}`)
  return r.state
}
const init = (fog = true, choice = true): EngineState => CORE_F7_ENGINE.createInitialState(f7RuleConfig(3, fog, choice))
/** A1 が 1→7→8 で手番終了し、遺跡 8 の選択フェーズに入った状態。 */
const inChoice = (fog = true): EngineState => ok(endPlayerTurn(ok(stepUnit(ok(stepUnit(init(fog), "A1", 7)), "A1", 8))))
const fixture = (name: string) => loadF7Trace(root(`tests/mbt/fixtures/m5c-witnesses/${name}.itf.json`))

describe("F7 の定数の照合（ソースの定数と TS 側の定義）", () => {
  it("f7BoardSourceTest: F7 のインスタンスは BOARD_2X6_F5 か BOARD_F7_FALL を使い、TS の F7_BOARD は F5_BOARD そのもの", () => {
    expect(F7_BOARD).toBe(F5_BOARD)
    for (const [name, inst] of Object.entries(F7_INSTANCES)) {
      expect(f7MachineParamsOf(readSource(inst.source), name)["BOARD"], name).toBe(inst.board)
      expect(f7BoardOf(inst.board), name).toBe(inst.board === "BOARD_F7_FALL" ? BOARD_F7_FALL : F7_BOARD)
    }
  })

  it("f7FallBoardSourceTest: BOARD_F7_FALL の初期の領有と配置がソースと一致し、グラフ・首都は BOARD_2X6_F5 と同じ", () => {
    const m = /pure val BOARD_F7_FALL: F5Board = \{(.*?)\n  \}/s.exec(F7)
    expect(m).not.toBeNull()
    const body = (m?.[1] ?? "").replace(/\s+/g, " ")
    const territory = Object.fromEntries([...body.matchAll(/(\d+) -> (None|Some\("(\w)"\))/g)].map((x) => [Number(x[1]), x[3] ?? null]))
    const placement = Object.fromEntries([...body.matchAll(/"(\w\d)" -> (\d+)/g)].map((x) => [x[1], Number(x[2])]))
    expect(Object.fromEntries([...BOARD_F7_FALL.initialOwners])).toEqual(territory)
    expect({ ...BOARD_F7_FALL.initialUnits }).toEqual(placement)
    expect(placement).toEqual({ A0: 10, A1: 8, B0: 4, B1: 7 })
    expect(BOARD_F7_FALL.graph).toBe(F5_BOARD.graph)
    expect(BOARD_F7_FALL.capitals).toEqual(F5_BOARD.capitals)
  })

  it("f7ModelConfigSourceTest: F7_MODEL_CONFIG = F6_MODEL_CONFIG（コア・霧あり）＋ ruinsChoiceEnabled = true・候補数1（M5C_RULE_CONFIG 基準）", () => {
    expect(F7).toMatch(/pure val F7_MODEL_CONFIG: F5Config = F6_MODEL_CONFIG\b/)
    expect(F7).toMatch(/pure val F6_MODEL_CONFIG: F5Config = F5_MODEL_CONFIG\b/)
    expect(M5C_RULE_CONFIG.ruinsChoiceEnabled).toBe(true)
    expect(M5C_RULE_CONFIG.ruinsCandidateCount).toBe(1)
    expect(DEFAULT_RULE_CONFIG.ruinsChoiceEnabled).toBe(true)
    expect(M5A_RULE_CONFIG.ruinsChoiceEnabled).toBe(false)
    expect(F7_MODEL_CONFIG).toEqual({ ...F6_MODEL_CONFIG, ruinsChoiceEnabled: true, ruinsCandidateCount: 1 })
    expect(f7RuleConfig(3, true, false)).toEqual(F6_MODEL_CONFIG)
    expect(f7RuleConfig(3, false, true).fogEnabled).toBe(false)
  })

  it("f7CandidatesSourceTest: 候補プール（classic_ruins_cache・資金 ruinsT・科学 ruinsS・回復0）がソース・TS の getRuinsRewardPool・独立チェッカーと一致する", () => {
    expect(F7).toMatch(/List\(\{ id: CLASSIC_RUINS_CACHE, treasury: cfg\.ruinsT, science: cfg\.ruinsS, heal: 0 \}\)/)
    expect(F7).toMatch(/pure val CLASSIC_RUINS_CACHE: str = "classic_ruins_cache"/)
    expect(F7_CANDIDATES).toEqual([{ id: "classic_ruins_cache", treasury: 4, science: 4, heal: 0 }])
    expect([...CHECKER_CANDIDATES]).toEqual(F7_CANDIDATES)
    const pool = getRuinsRewardPool(F7_MODEL_CONFIG)
    expect(pool.map((o) => ({ id: o.id, treasury: o.effects.treasury ?? 0, science: o.effects.science ?? 0, heal: o.effects.heal ?? 0 })))
      .toEqual(F7_CANDIDATES)
  })

  it("f7PhaseSourceTest: F7Phase の宣言順と HIDDEN_PHASE_VIEW がソースと一致する", () => {
    expect(/type F7Phase = (\w+) \| (\w+) \| (\w+)/.exec(F7)?.slice(1)).toEqual([...F7_PHASES])
    const m = /pure val HIDDEN_PHASE_VIEW: F7PhaseView = \{([^}]*)\}/s.exec(F7)
    expect((m?.[1] ?? "").replace(/\s+/g, " ").trim()).toBe(
      "phase: F7PlayerTurn, hasPendingChoice: false, pendingTile: OFF_BOARD, candidateCount: 0, candidates: List(),",
    )
    expect(F7_HIDDEN_PHASE_VIEW).toEqual({ phase: "F7PlayerTurn", hasPendingChoice: false, pendingTile: -1, candidateCount: 0, candidates: [] })
  })

  it.each(Object.entries(F7_INSTANCES))("f7InstanceSourceTest: %s の f7_machine の定数がソースと独立チェッカーに一致する", (name, inst) => {
    const params = f7MachineParamsOf(readSource(inst.source), name)
    expect(params).toMatchObject({
      BOARD: inst.board, TRACK_SNAPSHOT: "true", TRAFFIC_CAP: "NO_TRAFFIC_CAP", CFG: "F7_MODEL_CONFIG", RUINS_CANDIDATE_COUNT: "1",
      MAX_TURNS: String(inst.maxTurns), ALLOW_CRIT: String(inst.allowCrit), ALLOW_FUMBLE: String(inst.allowFumble),
      FOG_ENABLED: String(inst.fogEnabled), RUINS_CHOICE_ENABLED: String(inst.choiceEnabled), TRACK_HISTORY: String(inst.trackHistory),
    })
    const sets = { PLOTTABLE: inst.plottable, RECRUITERS: inst.recruiters, UNLOCKERS: inst.unlockers, UNLOCKABLE: inst.unlockable, RESEARCHERS: inst.researchers }
    const named = (raw: string): string[] =>
      raw === "UNIT_IDS" ? [...F5_UNIT_IDS].sort() : raw === "PLAYERS" ? ["A", "B"] : raw === "TECH_IDS" ? [...F5_TECH_IDS].sort()
        : [...raw.matchAll(/"(\w+)"/g)].map((x) => x[1] as string).sort()
    for (const [key, expected] of Object.entries(sets)) expect(named(params[key] as string), key).toEqual([...expected].sort())
    const checker = (CHECKER_INSTANCES as Record<string, Record<string, unknown>>)[name]
    if (inst.source.startsWith("tests/")) {
      // ガイド付きモデルは独立チェッカーの対象外（TLC の反例を出さない）。f7_mbt と同じ定数であることを確かめる。
      expect(checker).toBeUndefined()
      return
    }
    expect(checker, `scripts/f7-ruins-choice-witness.mjs の F7_INSTANCES に ${name} がない`).toBeDefined()
    expect(checker).toMatchObject({
      board: inst.board, maxTurns: inst.maxTurns, allowCrit: inst.allowCrit, allowFumble: inst.allowFumble, fogEnabled: inst.fogEnabled,
      choiceEnabled: inst.choiceEnabled,
    })
    for (const [key, expected] of Object.entries(sets)) {
      expect([...(checker?.[key.toLowerCase()] as string[])].sort(), key).toEqual([...expected].sort())
    }
  })

  it("f7GuidedInstancesTest: ガイド付きモデルは f7_mbt と同じ盤面・ターン・全操作で、霧なし・選択なしの境界インスタンスを1つずつ持つ", () => {
    const guided = Object.entries(F7_INSTANCES).filter(([, i]) => i.source === "tests/mbt/models/f7_ruins_choice_mbt.qnt")
    expect(guided.map(([n]) => n).sort()).toEqual(["f7_choice_mbt", "f7_choice_mbt_nochoice", "f7_choice_mbt_nofog"])
    for (const [, inst] of guided) {
      expect({ ...inst, fogEnabled: true, choiceEnabled: true, source: "formal/f7_ruins_choice.qnt" }).toEqual(F7_INSTANCES.f7_mbt)
    }
    expect(F7_INSTANCES.f7_choice_mbt_nofog).toMatchObject({ fogEnabled: false, choiceEnabled: true })
    expect(F7_INSTANCES.f7_choice_mbt_nochoice).toMatchObject({ fogEnabled: true, choiceEnabled: false })
  })
})

describe("F7 の状態射影（観測18項目＋霧3変数＋選択フェーズ2変数）", () => {
  it("f7InitialProjectionTest: TS の初期状態の射影が W7-01（選択あり）・W7-05（選択なし）・W7-04（BOARD_F7_FALL）の状態0と完全一致する", () => {
    for (const [name, inst] of [["W7-01", "f7_witnesses_main"], ["W7-05", "f7_witnesses_nochoice"], ["W7-04", "f7_witnesses_fall"]] as const) {
      const model = decodeF7ModelState(fixture(name).trace.states[0] as never)
      const i = F7_INSTANCES[inst]
      const engine = CORE_F7_ENGINE.createInitialState(f7RuleConfig(i.maxTurns, i.fogEnabled, i.choiceEnabled), f7BoardOf(i.board))
      expect(diffF7(model, projectF7EngineState(engine)), name).toEqual([])
      expect(model.f7Phase).toBe("F7PlayerTurn")
      expect(model.pendingRuinsChoices).toEqual([])
      expect(model.observation["B"]).toMatchObject(F7_HIDDEN_PHASE_VIEW)
    }
  })

  it("f7ChoicePhaseProjectionTest: 選択フェーズでは f7Phase・キュー・手番側の観測が真値、霧ありの相手側は F7PlayerTurn・保留なしに正規化される", () => {
    const s = inChoice()
    expect(s.phase).toBe("RuinsRewardChoice")
    const projected = projectF7EngineState(s)
    expect(projected.phase).toBe("PlayerTurn")
    expect(projected.f7Phase).toBe("F7RuinsRewardChoice")
    expect(projected.pendingRuinsChoices).toEqual([{ unitId: "A1", tileId: 8, candidates: F7_CANDIDATES }])
    expect(projected.observation["A"]).toMatchObject({ phase: "F7RuinsRewardChoice", hasPendingChoice: true, pendingTile: 8, candidateCount: 1, candidates: F7_CANDIDATES })
    expect(projected.observation["B"]).toMatchObject(F7_HIDDEN_PHASE_VIEW)
    const noFog = projectF7EngineState(inChoice(false))
    expect(noFog.observation["B"]).toMatchObject({ phase: "F7RuinsRewardChoice", hasPendingChoice: true, pendingTile: 8 })
  })

  it("f7ChoiceProjectionStrictTest: 候補の効果の知らない項目・知らない局面は丸めずに射影エラー", () => {
    const s = inChoice()
    const head = s.pendingRuinsChoices[0]!
    const odd = { ...s, pendingRuinsChoices: [{ ...head, candidates: [{ ...head.candidates[0]!, effects: { treasury: 4, gold: 1 } }] }] } as unknown as EngineState
    expect(() => projectF7EngineState(odd)).toThrow(F7ProjectionError)
    const phase = { ...s, phase: "Paused" } as unknown as EngineState
    expect(() => projectF7EngineState(phase)).toThrow(/phase/)
  })

  it("f7ObservationExtensionsTest: 霧ありの進行中、相手側の phase・pendingRuinsChoice の漏れ、手番側の隠し・誤マスクは拡張検査で拒否する", () => {
    const s = inChoice()
    const a = projectObservation(s, "A")
    const b = projectObservation(s, "B")
    expect(b.phase).toBe("PlayerTurn")
    expect(b.pendingRuinsChoice).toBeNull()
    expect(() => checkF7ObservationExtensions(s, "A", a)).not.toThrow()
    expect(() => checkF7ObservationExtensions(s, "B", b)).not.toThrow()
    expect(() => checkF7ObservationExtensions(s, "B", { ...b, phase: "RuinsRewardChoice" })).toThrow(/phase/)
    expect(() => checkF7ObservationExtensions(s, "B", { ...b, pendingRuinsChoice: s.pendingRuinsChoices[0]! })).toThrow(/pendingRuinsChoice/)
    expect(() => checkF7ObservationExtensions(s, "A", { ...a, pendingRuinsChoice: null })).toThrow(/pendingRuinsChoice/)
    expect(() => checkF7ObservationExtensions(s, "A", { ...a, phase: "PlayerTurn" })).toThrow(/phase/)
    const forged: PlayerObservation = { ...a, pendingRuinsChoice: { ...s.pendingRuinsChoices[0]!, unitId: "A0" } }
    expect(() => checkF7ObservationExtensions(s, "A", forged)).toThrow(/pendingRuinsChoice/)
    // 公開情報（行動枠など）の検査は F6 と同じ。
    expect(() => checkF7ObservationExtensions(s, "B", { ...b, remainingSlots: s.remainingSlots })).toThrow(/remainingSlots/)
  })
})

describe("イベントフィルタの漏れ検査（RuinsRewardOffered・RuinsExplored）", () => {
  it("f7EventLeakCheckTest: 正しいフィルタは漏れなし。霧ありの進行中に相手へ RuinsRewardOffered を残すと漏れ、自軍の提示を伏せると欠落として検出する", () => {
    const before = ok(stepUnit(ok(stepUnit(init(), "A1", 7)), "A1", 8))
    const r = endPlayerTurn(before)
    expect(r.ok).toBe(true)
    const after = ok(r)
    const offered = r.events.filter((e) => e.kind === "RuinsRewardOffered")
    expect(offered).toHaveLength(1)
    const exp = (st: EngineState) => projectF7EngineState(st)
    for (const p of ["A", "B"] as const) {
      const kept = projectEventsForPlayer(r.events, p, before, after)
      expect(f7EventLeaks(r.events, kept, p, before, after, exp(before), exp(after)), p).toEqual([])
    }
    expect(f7EventLeaks(r.events, r.events, "B", before, after, exp(before), exp(after)).join("\n")).toMatch(/RuinsRewardOffered/)
    const withoutOffer = projectEventsForPlayer(r.events, "A", before, after).filter((e) => e.kind !== "RuinsRewardOffered")
    expect(f7EventLeaks(r.events, withoutOffer, "A", before, after, exp(before), exp(after)).join("\n")).toMatch(/自軍/)
  })
})
