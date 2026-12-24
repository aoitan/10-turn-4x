// M7a-T01: ルール値比較つきモンテカルロ探索シミュレータ（src/sim/）の単体・境界・情報非干渉テスト。
// docs/decisions/decision-log.md §15（M7a-01〜M7a-06）。
import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { AiCommand } from "../../src/core/ai.ts"
import { buildAiDecisionContext } from "../../src/core/ai-runner.ts"
import { DEFAULT_RULE_CONFIG, M5C_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { createInitialState, endPlayerTurn, getAvailableRecruitTiles } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { TileState, TurnUnit } from "../../src/core/types.ts"
import {
  applyAiCommand,
  commandKey,
  enumerateLegalCommands,
  formatCommandShort,
  replayMatchCommands,
} from "../../src/sim/actions.ts"
import { decideMctsCommand, evaluateTerminalForA } from "../../src/sim/mcts.ts"
import { decideNoisyHeuristicCommand, playSimMatch, resolvePolicyInfoRegime } from "../../src/sim/policies.ts"
import { formatBalanceSweepMarkdown } from "../../src/sim/report.ts"
import { BALANCE_SWEEP_VARIANTS, runBalanceSweep } from "../../src/sim/sweep.ts"
import { INFO_REGIMES, SIM_POLICY_NAMES, formatInfoRegimeJa } from "../../src/sim/types.ts"
import type { SimPolicyName } from "../../src/sim/types.ts"

const SIM_DIR = new URL("../../src/sim/", import.meta.url)
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
const BASELINE = BALANCE_SWEEP_VARIANTS[0]
const LABEL_FULL = "全情報 MCTS（霧無視・EngineState 直接探索）"
const LABEL_FOG_ON = "観測のみ（霧あり遵守・非チート）"
const LABEL_FOG_OFF = "観測のみ（霧なし公開盤面）"

function freshState(boardId: "grid7x7_hex" | "grid3x3_hex" = "grid7x7_hex", overrides: Parameters<typeof createRuleConfig>[0] = {}): EngineState {
  return createInitialState(boardId, createRuleConfig({ ...M5C_RULE_CONFIG, fogEnabled: true, ...overrides }))
}

/** 先頭部隊の複製を空き候補マスに置き、徴兵の出現候補を 0 にした状態。 */
function fullRecruitState(): EngineState {
  const s = freshState()
  const tiles = getAvailableRecruitTiles(s)
  const units: Record<string, TurnUnit> = { ...s.units }
  tiles.forEach((t, i) => {
    const id = `A${2 + i}`
    units[id] = { ...s.units.A0, id, pos: t, stationedAtTurnStart: t }
  })
  return { ...s, units, treasury: { A: 100, B: 0 } }
}

describe("types（M7a-01）", () => {
  it("infoRegimeTest: 情報前提 4 種と日本語ラベル", () => {
    expect([...INFO_REGIMES]).toEqual([
      "full_info_ignores_fog",
      "observation_only_fog_on",
      "observation_only_fog_off",
      "imperfect_info_fog_on",
    ])
    expect(formatInfoRegimeJa("full_info_ignores_fog")).toBe(LABEL_FULL)
    expect(formatInfoRegimeJa("observation_only_fog_on")).toBe(LABEL_FOG_ON)
    expect(formatInfoRegimeJa("observation_only_fog_off")).toBe(LABEL_FOG_OFF)
    expect([...SIM_POLICY_NAMES]).toEqual(["heuristic", "noisy-heuristic", "mcts-fullinfo", "ismcts"])
  })

  it("resolvePolicyInfoRegimeTest: 方針と霧設定から情報前提が決まる", () => {
    expect(resolvePolicyInfoRegime("mcts-fullinfo", true)).toBe("full_info_ignores_fog")
    expect(resolvePolicyInfoRegime("mcts-fullinfo", false)).toBe("full_info_ignores_fog")
    expect(resolvePolicyInfoRegime("heuristic", true)).toBe("observation_only_fog_on")
    expect(resolvePolicyInfoRegime("noisy-heuristic", true)).toBe("observation_only_fog_on")
    expect(resolvePolicyInfoRegime("noisy-heuristic", false)).toBe("observation_only_fog_off")
    expect(resolvePolicyInfoRegime("ismcts", true)).toBe("imperfect_info_fog_on")
    expect(resolvePolicyInfoRegime("ismcts", false)).toBe("observation_only_fog_off")
  })
})

describe("actions（M7a-02）", () => {
  it("enumerateTest: 初期状態の合法手は決定論で、すべて適用できる", () => {
    const s = freshState()
    const a = enumerateLegalCommands(s)
    const b = enumerateLegalCommands(s)
    expect(a).toEqual(b)
    expect(a.length).toBeGreaterThan(2)
    expect(a.some((c) => c.kind === "EndPlayerTurn")).toBe(true)
    expect(a.some((c) => c.kind === "StepMove")).toBe(true)
    const keys = a.map(commandKey)
    expect(new Set(keys).size).toBe(keys.length)
    for (const cmd of a) {
      const r = applyAiCommand(s, cmd)
      expect(r.ok, `${formatCommandShort(cmd)} が拒否された`).toBe(true)
    }
  })

  it("finishedTest: 決着済みの状態では空", () => {
    const s = freshState()
    expect(enumerateLegalCommands({ ...s, status: "Finished", phase: "GameOver", winner: "WinnerA" })).toEqual([])
  })

  it("ruinsChoiceTest: RuinsRewardChoice では先頭保留候補の添字だけを列挙する", () => {
    const s = freshState()
    const option = (id: string) => ({ id, label: id, effects: { treasury: 1 } })
    const choice = { ...s, phase: "RuinsRewardChoice" as const, pendingRuinsChoices: [{ unitId: "A0", tileId: s.units.A0.pos, candidates: [option("x"), option("y"), option("z")] }] }
    expect(enumerateLegalCommands(choice)).toEqual([
      { kind: "ChooseRuinsReward", choiceIndex: 0 },
      { kind: "ChooseRuinsReward", choiceIndex: 1 },
      { kind: "ChooseRuinsReward", choiceIndex: 2 },
    ])
  })

  it("fullRecruitTest: 満杯徴兵は targetTile なしの Recruit を 1 件だけ列挙し、適用できる", () => {
    const s = fullRecruitState()
    expect(getAvailableRecruitTiles(s)).toEqual([])
    const recruits = enumerateLegalCommands(s).filter((c) => c.kind === "Recruit")
    expect(recruits).toEqual([{ kind: "Recruit" }])
    expect(Object.hasOwn(recruits[0], "targetTile")).toBe(false)
    const r = applyAiCommand(s, recruits[0])
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.events.some((e) => e.kind === "RecruitMisfired")).toBe(true)
  })

  it("recruitTilesTest: 空きがあれば各候補マスの Recruit だけを列挙する", () => {
    const s = { ...freshState(), treasury: { A: 100, B: 0 } }
    const tiles = [...getAvailableRecruitTiles(s)].sort((x, y) => x - y)
    expect(tiles.length).toBeGreaterThan(0)
    const recruits = enumerateLegalCommands(s).filter((c) => c.kind === "Recruit")
    expect(recruits.map((c) => (c.kind === "Recruit" ? c.targetTile : -1))).toEqual(tiles)
  })

  it("applyAndReplayTest: replayMatchCommands が手順を完全再現する", () => {
    const config = createRuleConfig({ fogEnabled: true })
    let s = createInitialState("grid3x3_hex", config)
    const commands: AiCommand[] = []
    for (let i = 0; i < 12 && s.status === "Playing"; i++) {
      const legal = enumerateLegalCommands(s)
      const cmd = legal[i % legal.length]
      const r = applyAiCommand(s, cmd)
      expect(r.ok).toBe(true)
      if (!r.ok) return
      commands.push(cmd)
      s = r.state
    }
    const replay = replayMatchCommands("grid3x3_hex", config, commands)
    expect(replay.ok).toBe(true)
    expect(replay.rejectedAt).toBeNull()
    expect(replay.state.turn).toBe(s.turn)
    expect(replay.state.treasury).toEqual(s.treasury)
    const bad = replayMatchCommands("grid3x3_hex", config, [{ kind: "StepMove", unitId: "B0", toTile: 0 }])
    expect(bad.ok).toBe(false)
    expect(bad.rejectedAt).toBe(0)
  })
})

describe("mcts（M7a-03）", () => {
  const options = { iterations: 24, rolloutEpsilon: 0.25, maxRolloutSteps: 12, rngSeed: 7 }

  it("terminalTest: 終端評価は勝敗で単調かつ [0,1]", () => {
    const s = freshState()
    const a = evaluateTerminalForA({ ...s, status: "Finished", winner: "WinnerA", turn: 3 })
    const b = evaluateTerminalForA({ ...s, status: "Finished", winner: "WinnerB", turn: 3 })
    const d = evaluateTerminalForA({ ...s, status: "Finished", winner: "Draw", turn: 3 })
    expect(a).toBeGreaterThan(0.95)
    expect(b).toBeLessThan(0.05)
    expect(d).toBe(0.5)
    const early = evaluateTerminalForA({ ...s, status: "Finished", winner: "WinnerA", turn: 2 })
    expect(early).toBeGreaterThan(a)
    const open = evaluateTerminalForA(s)
    expect(open).toBeGreaterThanOrEqual(0.12)
    expect(open).toBeLessThanOrEqual(0.88)
  })

  it("determinismTest: 同一シードで同一結果", () => {
    const s = freshState("grid3x3_hex")
    const r1 = decideMctsCommand(s, options)
    const r2 = decideMctsCommand(s, options)
    expect(r1).toEqual(r2)
    expect(r1.infoRegime).toBe("full_info_ignores_fog")
    expect(r1.valueForA).toBeGreaterThanOrEqual(0)
    expect(r1.valueForA).toBeLessThanOrEqual(1)
    expect(enumerateLegalCommands(s).map(commandKey)).toContain(commandKey(r1.command))
  })

  it("singleLegalFastPathTest: 合法手が 1 つなら探索せず即返す", () => {
    const s = freshState()
    const option = { id: "only", label: "only", effects: { treasury: 1 } }
    const choice = { ...s, phase: "RuinsRewardChoice" as const, pendingRuinsChoices: [{ unitId: "A0", tileId: s.units.A0.pos, candidates: [option] }] }
    const r = decideMctsCommand(choice, options)
    expect(r.command).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 0 })
    expect(r.exploredNodes).toBe(0)
  })

  it("multiActionValueForATest: 先手 A が即勝利できる局面で A 視点価値が高く、手を取り違えない", () => {
    const s = freshState()
    const win = { ...s, techs: { A: ["Combat", "Navigation"] as const, B: [] }, science: { A: 20, B: 0 } } as unknown as EngineState
    const r = decideMctsCommand(win, { ...options, iterations: 60 })
    // 技術解禁は行動枠 0 なので、他の手の後でも同手番内に中世を解禁できる（どの手も勝ちに繋がる）。手番終了で勝ちを捨てないことと、A 視点価値が高いことを確かめる。
    expect(r.command.kind).not.toBe("EndPlayerTurn")
    expect(r.valueForA).toBeGreaterThan(0.9)
    expect(r.valueForA).toBeLessThanOrEqual(1)
  })

  it("multiActionValueForBTest: 後手 B が即勝利できる局面でも符号反転せず、valueForA は低い（A 視点で一貫）", () => {
    const afterA = endPlayerTurn(freshState())
    expect(afterA.ok).toBe(true)
    if (!afterA.ok) return
    expect(afterA.state.activePlayer).toBe("B")
    const win = { ...afterA.state, techs: { A: [], B: ["Combat", "Navigation"] as const }, science: { A: 0, B: 20 } } as unknown as EngineState
    const r = decideMctsCommand(win, { ...options, iterations: 60 })
    // 符号が反転していると B の勝ちを避ける方向へ探索し、valueForA が高くなる。A 視点で一貫していれば B の勝ち筋は valueForA が低い。
    expect(r.command.kind).not.toBe("EndPlayerTurn")
    expect(r.valueForA).toBeLessThan(0.1)
    expect(r.valueForA).toBeGreaterThanOrEqual(0)
  })
})

describe("policies（M7a-04）", () => {
  it("noisyDeterminismTest: 同一シードで同一の決定と次状態", () => {
    const s = freshState()
    const ctx = buildAiDecisionContext(s, "A")
    const x = decideNoisyHeuristicCommand(ctx, "balanced", 12345)
    const y = decideNoisyHeuristicCommand(ctx, "balanced", 12345)
    expect(x).toEqual(y)
    expect(x.nextRngState).not.toBe(12345)
    const seeds = new Set<string>()
    for (let seed = 1; seed <= 40; seed++) {
      seeds.add(commandKey(decideNoisyHeuristicCommand(ctx, "balanced", seed, { topK: 5, temperature: 1 }).decision.command))
    }
    expect(seeds.size).toBeGreaterThan(1)
  })

  it("noisyInfoIsolationTest: 霧の外（非公開）の盤面・相手経済を変えても、同じシードで決定が完全一致する", () => {
    const s = freshState()
    const ctx1 = buildAiDecisionContext(s, "A")
    const hidden = Object.values(ctx1.observation.tiles)
      .filter((t) => t.visibility === "Unexplored")
      .map((t) => t.id)
    expect(hidden.length).toBeGreaterThan(5)
    const tiles: Record<number, TileState> = { ...s.tiles }
    for (const id of hidden) {
      const t = tiles[id]
      if (t.terrain !== "Land") continue
      tiles[id] = { ...t, owner: "B", traffic: t.traffic + 5, hasRoad: true, feature: t.feature === "Plain" ? "Resource" : "Plain", facilities: ["Economic"] }
    }
    const altered: EngineState = { ...s, tiles, treasury: { A: s.treasury.A, B: s.treasury.B + 7 }, science: { A: s.science.A, B: s.science.B + 5 } }
    expect(altered.tiles).not.toEqual(s.tiles)
    const ctx2 = buildAiDecisionContext(altered, "A")
    expect(ctx2.observation).toEqual(ctx1.observation)
    for (const seed of [1, 2, 3, 99, 4242]) {
      expect(decideNoisyHeuristicCommand(ctx2, "balanced", seed)).toEqual(decideNoisyHeuristicCommand(ctx1, "balanced", seed))
    }
  })

  const tinyMcts = { iterations: 2, maxRolloutSteps: 4 }

  it("playMatchDeterminismTest: 同一シードで局全体が一致し、情報前提・霧設定を保持する", () => {
    const run = () => playSimMatch({ boardId: "grid3x3_hex", variant: BASELINE, seed: 11, policyA: "noisy-heuristic", policyB: "noisy-heuristic" })
    const a = run()
    const b = run()
    expect(a).toEqual(b)
    expect(a.fogEnabled).toBe(true)
    expect(a.infoRegime).toBe("observation_only_fog_on")
    expect(a.variantId).toBe("baseline")
    expect(a.commands.length).toBeGreaterThan(0)
    expect(a.commands.length).toBeLessThanOrEqual(320 + 40)
    const off = playSimMatch({ boardId: "grid3x3_hex", variant: { ...BASELINE, fogEnabled: false }, seed: 11, policyA: "heuristic", policyB: "heuristic" })
    expect(off.fogEnabled).toBe(false)
    expect(off.infoRegime).toBe("observation_only_fog_off")
  })

  it("mctsMatchTest: mcts-fullinfo の局も決定論で、霧設定に関わらず全情報前提になる", () => {
    const run = () => playSimMatch({ boardId: "grid3x3_hex", variant: BASELINE, seed: 5, policyA: "mcts-fullinfo", policyB: "mcts-fullinfo", mctsOptions: tinyMcts })
    const a = run()
    expect(a).toEqual(run())
    expect(a.infoRegime).toBe("full_info_ignores_fog")
    expect(a.fogEnabled).toBe(true)
    expect(["WinnerA", "WinnerB", "Draw"]).toContain(a.winner)
  })

  it("replayAllMatchesTest: 生成した全ゲームの全コマンドが 0 拒否で再生でき、最終状態の勝者・VP が一致する", () => {
    const matches = [
      playSimMatch({ boardId: "grid3x3_hex", variant: BASELINE, seed: 1, policyA: "heuristic", policyB: "heuristic" }),
      playSimMatch({ boardId: "grid3x3_hex", variant: BASELINE, seed: 2, policyA: "noisy-heuristic", policyB: "noisy-heuristic" }),
      playSimMatch({ boardId: "grid3x3_hex", variant: BASELINE, seed: 3, policyA: "mcts-fullinfo", policyB: "mcts-fullinfo", mctsOptions: tinyMcts }),
      playSimMatch({ boardId: "grid7x7_hex", variant: BALANCE_SWEEP_VARIANTS[3], seed: 4, policyA: "noisy-heuristic", policyB: "noisy-heuristic" }),
    ]
    for (const m of matches) {
      const config = createRuleConfig({ ...m.configOverrides, fogEnabled: m.fogEnabled, rngSeed: m.seed })
      const replay = replayMatchCommands(m.boardId, config, m.commands)
      expect(replay.rejectedAt).toBeNull()
      expect(replay.state.winner).toBe(m.winner)
      expect(replay.state.victoryReason).toBe(m.victoryReason)
      expect(replay.state.vpBreakdown?.A.total ?? 0).toBe(m.vpA)
      expect(replay.state.vpBreakdown?.B.total ?? 0).toBe(m.vpB)
      expect(replay.state.status).toBe("Finished")
    }
  }, 60_000)

  it("longMatchCompletionTest: 上限到達後も強制終了で必ず Finished になり、全コマンドが再生一致する（M7a-fix1）", () => {
    const longOverrides = { maxTurns: 100, economicVictoryTiles: 1000, initialHp: 10000, techEnabled: false }
    const cases = [
      { overrides: longOverrides, maxTotalSteps: 320 },
      { overrides: { ...longOverrides, maxTurns: 30 }, maxTotalSteps: 320 },
      { overrides: { ...longOverrides, maxTurns: 100 }, maxTotalSteps: 5 },
      { overrides: { ...longOverrides, maxTurns: 100 }, maxTotalSteps: 1 },
    ]
    for (const c of cases) {
      const m = playSimMatch({
        boardId: "grid7x7_hex",
        variant: { ...BASELINE, configOverrides: c.overrides },
        seed: 20261205,
        policyA: "noisy-heuristic",
        policyB: "noisy-heuristic",
        maxTotalSteps: c.maxTotalSteps,
      })
      expect(m.winner).not.toBe("NoWinner")
      expect(m.turns).toBe(c.overrides.maxTurns)
      expect(m.vpA + m.vpB).toBeGreaterThan(0)
      const config = createRuleConfig({ ...m.configOverrides, fogEnabled: m.fogEnabled, rngSeed: m.seed })
      const replay = replayMatchCommands(m.boardId, config, m.commands)
      expect(replay.rejectedAt).toBeNull()
      expect(replay.state.status).toBe("Finished")
      expect(replay.state.winner).toBe(m.winner)
      expect(replay.state.vpBreakdown?.A.total ?? 0).toBe(m.vpA)
      expect(replay.state.vpBreakdown?.B.total ?? 0).toBe(m.vpB)
    }
  }, 120_000)

  it("autoRecruitFormatTest: 配置先省略の徴兵は結果を断定せず、自動配置の成功では不発に数えない（M7a-fix1）", () => {
    expect(formatCommandShort({ kind: "Recruit" })).toBe("徴兵(配置先自動)")
    expect(formatCommandShort({ kind: "Recruit" })).not.toContain("満杯不発")
    expect(formatCommandShort({ kind: "Recruit", targetTile: 3 })).toBe("徴兵@3")
    const m = playSimMatch({ boardId: "grid7x7_hex", variant: BASELINE, seed: 20261225, policyA: "noisy-heuristic", policyB: "noisy-heuristic" })
    expect(m.recruitCount).toBeGreaterThan(0)
    expect(m.recruitMisfireCount).toBe(0)
  }, 60_000)
})

describe("既存対局の HEAD 互換・計測（M13-A01 fix1 / M2・M4・m2）", () => {
  const fnv = (text: string): number => {
    let x = 2166136261
    for (const c of text) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0
    return x
  }
  // HEAD 1acc610 で実測した固定フィクスチャ（grid7x7_hex・baseline・mcts は iterations 2 / rollout 3）。
  const HEAD_FIXTURES: readonly (readonly [SimPolicyName, SimPolicyName, number, string, string, number, number, number, number, number])[] = [
    ["mcts-fullinfo", "mcts-fullinfo", 20261205, "WinnerA", "ScienceVictory", 245, 184, 9, 114, 4230690062],
    ["noisy-heuristic", "noisy-heuristic", 20261205, "WinnerA", "CapitalFall", 84, 74, 6, 69, 3924303894],
    ["noisy-heuristic", "mcts-fullinfo", 20261206, "WinnerA", "EconomicVictory", 208, 170, 7, 99, 241262458],
  ]
  // HEAD 互換フィクスチャは M15 お題導入前（objectivesEnabled: false）の単一乱数ストリームを検証する。
  const HEAD_COMPAT_VARIANT = { ...BASELINE, configOverrides: { ...BASELINE.configOverrides, objectivesEnabled: false } }
  for (const [a, b, seed, winner, reason, vpA, vpB, turns, total, hash] of HEAD_FIXTURES) {
    it(`headCompatTest: ${a} vs ${b}（seed ${seed}）は HEAD と棋譜・結果が完全一致（単一乱数ストリーム維持）`, () => {
      const r = playSimMatch({ boardId: "grid7x7_hex", variant: HEAD_COMPAT_VARIANT, seed, policyA: a, policyB: b, mctsOptions: { iterations: 2, maxRolloutSteps: 3 } })
      expect([r.winner, r.victoryReason, r.vpA, r.vpB, r.turns, r.totalCommands]).toEqual([winner, reason, vpA, vpB, turns, total])
      expect(fnv(JSON.stringify(r.commands))).toBe(hash)
    }, 60_000)
  }

  it("searchSeedTest: searchSeed 指定時は独立ストリームになり、seed を変えても探索乱数の元は変わらない", () => {
    const run = (seed: number, searchSeed: number | undefined) =>
      playSimMatch({
        boardId: "grid7x7_hex",
        variant: BASELINE,
        seed,
        ...(searchSeed !== undefined ? { searchSeed } : {}),
        policyA: "noisy-heuristic",
        policyB: "noisy-heuristic",
        maxTotalSteps: 1,
        transformInitialState: (st) => st,
      })
    const legacy = run(31, undefined)
    const sepA = run(31, 777)
    const sepB = run(32, 777)
    // searchSeed 指定の最初の 1 手は seed に依存せず、同じ状態が同じ探索乱数で選ばれる（両対局は同じ初期状態＝同じ盤面 preset）。
    expect(JSON.stringify(sepA.commands.slice(0, 1))).toBe(JSON.stringify(sepB.commands.slice(0, 1)))
    expect(legacy.commands.length).toBeGreaterThan(0)
  })

  it("applyCallsTest: mcts の engineApplyCalls は探索内の適用回数で、1 手パスは 0、反復を増やすと増える", () => {
    const s = freshState()
    const few = decideMctsCommand(s, { rngSeed: 1, iterations: 2, maxRolloutSteps: 3 })
    const many = decideMctsCommand(s, { rngSeed: 1, iterations: 8, maxRolloutSteps: 3 })
    expect(few.engineApplyCalls).toBeGreaterThan(0)
    expect(many.engineApplyCalls).toBeGreaterThan(few.engineApplyCalls)
    expect(few.simulations).toBe(2)
  })

  it("decisionStatsTest: collectStats の内訳（仮想・実適用・矛盾粒子）が席別に出て、totalEngineApplyCalls はその和", () => {
    let t = 0
    const r = playSimMatch({
      boardId: "grid7x7_hex",
      variant: BASELINE,
      seed: 5,
      policyA: "mcts-fullinfo",
      policyB: "heuristic",
      mctsOptions: { iterations: 2, maxRolloutSteps: 3 },
      nowMs: () => (t += 1),
      collectStats: true,
    })
    const d = r.decisionStats!
    expect(d.totalVirtualApplyCallsA).toBeGreaterThan(0)
    expect(d.totalRealApplyCallsA).toBe(d.decisionsA)
    expect(d.totalVirtualApplyCallsB).toBe(0)
    expect(d.totalRealApplyCallsB).toBeGreaterThanOrEqual(d.decisionsB)
    expect(d.totalEngineApplyCallsA).toBe(d.totalVirtualApplyCallsA + d.totalRealApplyCallsA)
    expect(d.totalEngineApplyCallsB).toBe(d.totalVirtualApplyCallsB + d.totalRealApplyCallsB)
    expect(d.inconsistentDeterminizationsA).toBe(0)
    // 計測範囲は実局適用まで含む（疑似時計が単調に進む → 0 より大きい）。
    expect(d.totalElapsedMsA).toBeGreaterThan(0)
  })

  it("opponentProfileContractTest: mcts の非 balanced 評価は根の席に固定され、balanced では opponentProfile が無影響", () => {
    const s = freshState()
    const base = { rngSeed: 3, iterations: 10, maxRolloutSteps: 12 } as const
    const eco = decideMctsCommand(s, { ...base, profile: "economic" })
    expect(decideMctsCommand(s, { ...base, profile: "economic", opponentProfile: "balanced" })).toEqual(eco)
    // balanced / 未指定なら従来と完全に同一（opponentProfile は使われない）。
    const plain = decideMctsCommand(s, base)
    expect(decideMctsCommand(s, { ...base, profile: "balanced", opponentProfile: "aggressive" })).toEqual(plain)
    expect(decideMctsCommand(s, { ...base, opponentProfile: "science" })).toEqual(plain)
  })
})

describe("sweep・report（M7a-04・M7a-01）", () => {
  it("variantsTest: 基準＋4 軸の 10 条件で、基準は DEFAULT_RULE_CONFIG と一致する", () => {
    expect(BALANCE_SWEEP_VARIANTS.map((v) => v.id)).toEqual([
      "baseline",
      "resource-bonus-1",
      "resource-bonus-0",
      "ruins-treasury-only",
      "ruins-science-only",
      "ruins-none",
      "econ-treasury-48",
      "econ-treasury-60",
      "econ-tiles-12",
      "econ-tiles-16",
    ])
    expect(BALANCE_SWEEP_VARIANTS.every((v) => v.fogEnabled)).toBe(true)
    const base = createRuleConfig(BASELINE.configOverrides)
    expect(base.resourceBonusTreasury).toBe(DEFAULT_RULE_CONFIG.resourceBonusTreasury)
    expect(base.ruinsExploreTreasury).toBe(DEFAULT_RULE_CONFIG.ruinsExploreTreasury)
    expect(base.economicVictoryTreasury).toBe(DEFAULT_RULE_CONFIG.economicVictoryTreasury)
    expect(base.economicVictoryTiles).toBe(DEFAULT_RULE_CONFIG.economicVictoryTiles)
    for (const v of BALANCE_SWEEP_VARIANTS) expect(() => createRuleConfig(v.configOverrides)).not.toThrow()
    expect(BALANCE_SWEEP_VARIANTS.find((v) => v.id === "econ-tiles-16")?.configOverrides).toEqual({ economicVictoryTiles: 16 })
  })

  const suite = runBalanceSweep({
    boardId: "grid3x3_hex",
    group: "ruins",
    mctsGames: 1,
    noisyGames: 2,
    iterations: 2,
    rolloutSteps: 4,
    baseSeed: 100,
  })

  it("sweepSummaryTest: 全サマリが fogEnabled と infoRegime を保持し、基準が先頭に並ぶ", () => {
    expect(suite.summaries.length).toBe(2 * 4)
    for (const s of suite.summaries) {
      expect(typeof s.fogEnabled).toBe("boolean")
      expect(INFO_REGIMES).toContain(s.infoRegime)
      expect(s.games).toBe(s.infoRegime === "full_info_ignores_fog" ? 1 : 2)
      expect(s.winsA + s.winsB + s.draws).toBe(s.games)
      for (const r of s.replays) {
        expect(r.infoRegime).toBe(s.infoRegime)
        expect(r.fogEnabled).toBe(s.fogEnabled)
        expect(r.commands.length).toBeGreaterThan(0)
      }
    }
    const ids = suite.summaries.filter((s) => s.infoRegime === "full_info_ignores_fog").map((s) => s.variant.id)
    expect(ids).toEqual(["baseline", "ruins-treasury-only", "ruins-science-only", "ruins-none"])
  }, 120_000)

  it("threePlacesTest: 冒頭前提・比較表の各行・抽出リプレイの 3 箇所すべてに情報前提と fogEnabled を明記する", () => {
    const md = formatBalanceSweepMarkdown(suite)
    const sections = md.split(/\n(?=## )/)
    const intro = sections.find((s) => s.startsWith("## 前提"))
    expect(intro).toBeDefined()
    for (const label of [LABEL_FULL, LABEL_FOG_ON]) expect(intro).toContain(label)
    expect(intro).toContain("fogEnabled")

    const tables = sections.filter((s) => s.startsWith("## 比較表"))
    expect(tables.length).toBeGreaterThan(0)
    for (const section of tables) {
      expect(section.includes(LABEL_FULL) || section.includes(LABEL_FOG_ON)).toBe(true)
      expect(section).toContain("fogEnabled")
      const rows = section.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| ---") && !l.includes("情報前提 (infoRegime)"))
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) {
        expect(row.includes(LABEL_FULL) || row.includes(LABEL_FOG_ON), row).toBe(true)
        expect(row).toContain("fogEnabled=true")
      }
    }

    const replaySection = sections.find((s) => s.startsWith("## 注目リプレイ"))
    expect(replaySection).toBeDefined()
    const blocks = (replaySection ?? "").split(/\n(?=### )/).filter((b) => b.startsWith("### "))
    expect(blocks.length).toBeGreaterThan(0)
    for (const block of blocks) {
      expect(block.includes(LABEL_FULL) || block.includes(LABEL_FOG_ON)).toBe(true)
      expect(block).toContain("fogEnabled")
      expect(block).toContain("variantId")
      expect(block).toContain("seed")
      expect(block).toContain("npm run sim:balance")
    }
  })

  it("defaultReportCompatTest: --ismcts-games 0 相当の既定出力に限定情報の語・ラベルを出さない（M2）", () => {
    const md = formatBalanceSweepMarkdown(suite)
    expect(md).not.toContain("ismcts")
    expect(md).not.toContain("imperfect_info_fog_on")
    expect(md).not.toContain("限定情報")
    // 再現コマンドは従来どおり（プロファイル指定なしならプロファイル引数なし）。
    expect(md).not.toMatch(/--profile/)
  })

  it("reportDeterminismTest: 同一入力で同一の Markdown", () => {
    expect(formatBalanceSweepMarkdown(suite)).toBe(formatBalanceSweepMarkdown(suite))
  })
})

describe("src/sim の境界（M7a-05）", () => {
  const names = [
    "types.ts",
    "actions.ts",
    "mcts.ts",
    "policies.ts",
    "sweep.ts",
    "report.ts",
    "cli.ts",
    "objectives.ts",
    "determinize.ts",
    "ismcts.ts",
  ]
  const files = readdirSync(SIM_DIR).filter((n) => n.endsWith(".ts"))

  it("filesExistTest: 想定する 10 ファイルがある", () => {
    for (const n of names) expect(files).toContain(n)
  })

  for (const file of names) {
    const code = (): string => stripComments(readFileSync(new URL(file, SIM_DIR), "utf8"))
    it(`forbiddenApiTest: ${file} は Math.random・時刻・DOM・src/web に依存しない`, () => {
      const c = code()
      expect(c).not.toMatch(/\bMath\.random\b/)
      expect(c).not.toMatch(/\bDate\.now\b|\bnew\s+Date\b/)
      expect(c).not.toMatch(/\bdocument\b|\bwindow\b/)
      expect(c).not.toMatch(/from\s+["'][^"']*\/web\//)
    })

    it(`nativeNodeTest: ${file} は enum・parameter property を使わず、相対 import は .ts 拡張子つき`, () => {
      const c = code()
      expect(c).not.toMatch(/\benum\s+\w+/)
      expect(c).not.toMatch(/constructor\s*\([^)]*\b(?:public|private|protected|readonly)\s+\w+/)
      for (const m of c.matchAll(/from\s+["'](\.[^"']*)["']/g)) expect(m[1]).toMatch(/\.ts$/)
    })

    if (file !== "cli.ts") {
      it(`pureModuleTest: ${file} は node:fs・node:path・process に依存しない`, () => {
        const c = code()
        expect(c).not.toMatch(/from\s+["']node:/)
        expect(c).not.toMatch(/\bprocess\b/)
        expect(c).not.toMatch(/\bconsole\./)
      })
    }
  }
})
