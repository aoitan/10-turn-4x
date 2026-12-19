// M5b-T01: 決定論ヒューリスティック AI（観測射影ベース・非チート）と手番実行ランナーの単体テスト。
// 根拠: docs/handoffs/tasks/M5b-T01-core-ai.md、docs/m5b-ai-plan.md、docs/decisions/decision-log.md §11（M5b-01〜M5b-06）。
// 7×7 盤面（grid7x7_hex）: A 首都 3（A0@3・A1@2、A 領 2・3・9）、B 首都 45（B0@45・B1@44、B 領 37・44・45）。
//   45 の隣接 = 37・38(海)・44・46。30 は丘、16 は丘で 16 と 30 は距離 2（22 経由）。15 は山。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  AI_PROFILES,
  MAX_AI_STEPS_PER_TURN,
  buildAiDecisionContext,
  buildTopology,
  createInitialState,
  decideAiCommand,
  rankAiCandidates,
  runAiTurn,
  simulateAiMatch,
  stepAiPlayer,
  stepUnit,
} from "../../src/core/engine.ts"
import type { AiDecision, AiDecisionContext, AiProfile, EngineState } from "../../src/core/engine.ts"
import { BOARD_PRESETS, buildCustomGraph } from "../../src/core/map-graph.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { M5A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { BoardId, PlayerId, Terrain, TileId, TurnUnit, UnitId } from "../../src/core/types.ts"
import { craftB, ok } from "./helpers/m4b-craft.ts"
import type { PatchB } from "./helpers/m4b-craft.ts"

const AI_SOURCE = new URL("../../src/core/ai.ts", import.meta.url)
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")

/** 7×7・霧なし（全公開・M5a 基準）の初期状態に、M4a/M4b の craft で書き換えを重ねる。 */
const open7 = (patch: PatchB = {}, overrides: Partial<RuleConfig> = {}): EngineState =>
  craftB(createInitialState("grid7x7_hex", createRuleConfig({ ...M5A_RULE_CONFIG, fogEnabled: false, ...overrides })), patch)

/** 部隊の手番中の項目を直接書き換える（凍結しない）。 */
function withUnits(s: EngineState, patch: Readonly<Record<UnitId, Partial<TurnUnit>>>): EngineState {
  const units = { ...s.units }
  for (const [id, p] of Object.entries(patch)) units[id] = { ...units[id], ...p }
  return { ...s, units }
}

const decide = (s: EngineState, profile: AiProfile = "balanced"): AiDecision =>
  decideAiCommand(buildAiDecisionContext(s), profile)

/** 一列の盤面 0-1-2-3-4-5-6-7（A 首都 0・B 首都 7）。マス 3 の地形だけを差し替える。 */
function lineBoard(middle: Terrain): BoardPreset {
  const terrain: Terrain[] = ["Land", "Land", "Land", middle, "Land", "Land", "Land", "Land"]
  return {
    boardId: "grid4x5_hex",
    label: "line",
    graph: buildCustomGraph({ terrain, edges: terrain.slice(1).map((_, i) => [i, i + 1] as const) }),
    capitals: { A: 0, B: 7 },
    initialOwners: new Map<TileId, PlayerId | null>(terrain.map((_, i) => [i, i === 0 ? "A" : i === 7 ? "B" : null])),
    initialUnits: { A0: 0, A1: 1, B0: 7, B1: 6 },
    mirrorMap: null,
  }
}

/** 一列の盤面で A1 を 1→2 へ歩かせ、行動枠を 0 にした状態（A1 は 2 歩目だけ打てる。隣接 3 は未探索）。 */
function lineAfterFirstStep(middle: Terrain, patch: Partial<EngineState> = {}): EngineState {
  const s0 = createInitialState("grid4x5_hex", createRuleConfig(), lineBoard(middle))
  const s1 = ok(stepUnit(s0, "A1", 2)).state
  return { ...s1, remainingSlots: 0, ...patch }
}

/** 1 回目は A1 を tile へ歩かせ、2 回目以降は手番終了を返す不正な判断関数。渡された記憶を手ごとに残す（M5b-T02-fix1 S02）。 */
function scriptedStepInto(tile: TileId): { decide: (ctx: AiDecisionContext, profile: AiProfile) => AiDecision; seen: TileId[][] } {
  const seen: TileId[][] = []
  const decide = (ctx: AiDecisionContext, profile: AiProfile): AiDecision => {
    seen.push([...(ctx.blockedUnexploredTiles ?? [])])
    return seen.length === 1
      ? { command: { kind: "StepMove", unitId: "A1", toTile: tile }, score: 1, reason: "テスト用の不正な手", profile }
      : { command: { kind: "EndPlayerTurn" }, score: 0, reason: "テスト用の手番終了", profile }
  }
  return { decide, seen }
}

/** player の霧の記憶に tile を探索済みとして加える（視界外なら Explored になる）。 */
function exploreFor(s: EngineState, player: PlayerId, tile: TileId): EngineState {
  const memory = s.fog[player]
  const t = s.tiles[tile]
  const snapshot = { owner: t.owner, traffic: t.traffic, hasRoad: t.hasRoad, harvestedThisTurn: t.harvestedThisTurn, ruinsExplored: t.ruinsExplored, facilities: [...t.facilities] }
  const exploredTiles = [...new Set([...memory.exploredTiles, tile])].sort((a, b) => a - b)
  return { ...s, fog: { ...s.fog, [player]: { exploredTiles, snapshots: { ...memory.snapshots, [tile]: snapshot } } } }
}

describe("M5b-T01: 非チートの静的検証（M5b-01）", () => {
  it("aiSourceNoCheatImportTest: ai.ts は validation・resolver・map-graph を import せず、EngineState・MapGraph を参照しない", () => {
    const code = stripComments(readFileSync(AI_SOURCE, "utf8"))
    const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1])
    expect(imports.length).toBeGreaterThan(0)
    for (const forbidden of ["validation", "resolver", "map-graph", "engine", "ai-runner", "supply", "economy", "victory", "rng"]) {
      expect(imports.filter((path) => path.includes(forbidden))).toEqual([])
    }
    expect(code).not.toMatch(/\bEngineState\b/)
    expect(code).not.toMatch(/\bMapGraph\b/)
  })

  it("aiTopologyHasNoTerrainTest: AiBoardTopology は地形・特徴を持たず、隣接と首都だけを写す", () => {
    for (const boardId of ["grid4x5_hex", "grid7x7_hex"] as const) {
      const board = BOARD_PRESETS[boardId]
      const topology = buildTopology(board)
      expect(Object.keys(topology).sort()).toEqual(["boardId", "capitals", "neighborsByTile", "tileIds"])
      const json = JSON.stringify(topology)
      for (const word of ["terrain", "landFeatures", "Mountain", "Sea", "Forest", "Hill", "Ruins", "Resource"]) {
        expect(json).not.toContain(word)
      }
      expect(topology.tileIds).toEqual(board.graph.tileIds)
      for (const t of board.graph.tileIds) expect(topology.neighborsByTile[t]).toEqual(board.graph.neighbors(t))
      expect(topology.capitals).toEqual(board.capitals)
    }
  })

  it("aiContextIsObservationOnlyTest: buildAiDecisionContext は観測射影と生存自軍部隊だけを渡し、相手の秘匿経済と状態本体を含まない", () => {
    const s = createInitialState("grid7x7_hex", createRuleConfig())
    const ctx = buildAiDecisionContext(s)
    expect(Object.keys(ctx).sort()).toEqual(["blockedUnexploredTiles", "config", "observation", "ownUnits", "player", "topology"])
    expect(ctx.player).toBe("A")
    expect(Object.keys(ctx.ownUnits).sort()).toEqual(["A0", "A1"])
    expect(ctx.observation.economy.B.shown).toBe(false)
    expect(ctx.observation.tiles[45].visibility).toBe("Explored")
    expect(ctx.observation.tiles[0].visibility).toBe("Unexplored")
    expect(ctx.blockedUnexploredTiles).toEqual([])
    const json = JSON.stringify(ctx)
    expect(json).not.toContain("rngState")
    expect(json).not.toContain("nextUnitSeq")
    expect(json).not.toContain("fog\"")
  })

  it("aiContextExcludesDeadOwnUnitsTest: 消滅した自軍部隊は ownUnits に含めない", () => {
    const s = open7({ units: { A1: { hp: 0 } } })
    expect(Object.keys(buildAiDecisionContext(s).ownUnits)).toEqual(["A0"])
  })
})

describe("M5b-T01: 決定論（M5b-02）", () => {
  it("aiDeterminismTest: 同じコンテキストには常にバイト同一の AiDecision を返し、入力を書き換えない", () => {
    for (const boardId of ["grid4x5_hex", "grid7x7_hex"] as const) {
      const ctx = buildAiDecisionContext(createInitialState(boardId, createRuleConfig({ initialTreasury: 12 })))
      const before = JSON.stringify(ctx)
      for (const profile of AI_PROFILES) {
        const first = decideAiCommand(ctx, profile)
        const clone = JSON.parse(before) as AiDecisionContext
        expect(JSON.stringify(decideAiCommand(ctx, profile))).toBe(JSON.stringify(first))
        expect(JSON.stringify(decideAiCommand(clone, profile))).toBe(JSON.stringify(first))
        expect(first.profile).toBe(profile)
        expect(typeof first.reason).toBe("string")
        expect(first.reason.length).toBeGreaterThan(0)
      }
      expect(JSON.stringify(ctx)).toBe(before)
    }
  })

  it("aiDefaultProfileTest: プロファイル省略時は balanced", () => {
    const ctx = buildAiDecisionContext(createInitialState("grid7x7_hex", createRuleConfig()))
    expect(decideAiCommand(ctx)).toEqual(decideAiCommand(ctx, "balanced"))
    expect(AI_PROFILES).toEqual(["balanced", "aggressive", "science", "economic", "naval", "naval_hybrid"])
    expect(MAX_AI_STEPS_PER_TURN).toBe(64)
  })

  it("aiNotMyTurnTest: 決着後・相手手番の観測には EndPlayerTurn を返す", () => {
    const s = createInitialState("grid7x7_hex", createRuleConfig())
    const ctx = buildAiDecisionContext(s)
    expect(decideAiCommand({ ...ctx, player: "B" }).command).toEqual({ kind: "EndPlayerTurn" })
    const finished = { ...ctx, observation: { ...ctx.observation, status: "Finished" as const } }
    expect(decideAiCommand(finished).command).toEqual({ kind: "EndPlayerTurn" })
  })
})

describe("M5b-T01: 戦術判断（M5b-02）", () => {
  it("aiMedievalVictoryTest: Medieval を解禁できるなら全プロファイルが即時科学勝利を選ぶ（行動枠 0 でも）", () => {
    const s = open7({ techs: { A: ["Combat", "Navigation"] }, science: { A: 10 }, remainingSlots: 0 })
    for (const profile of AI_PROFILES) {
      expect(decide(s, profile).command).toEqual({ kind: "UnlockTech", tech: "Medieval" })
    }
  })

  it("aiCapitalKillTest: 敵首都の部隊を撃破できるなら全プロファイルが近接攻撃で首都へ進入する", () => {
    const s = open7({ units: { A0: { pos: 37 }, B0: { pos: 45, hp: 2 }, B1: { pos: 48 } } })
    for (const profile of AI_PROFILES) {
      expect(decide(s, profile).command).toEqual({ kind: "MeleeAttack", unitId: "A0", targetTile: 45 })
    }
  })

  it("aiEmptyCapitalTest: 空いた敵首都の隣にいるなら全プロファイルが首都へ歩いて占領を狙う", () => {
    const s = open7({ units: { A0: { pos: 37 }, B0: { pos: 47 }, B1: { pos: 48 } } })
    for (const profile of AI_PROFILES) {
      expect(decide(s, profile).command).toEqual({ kind: "StepMove", unitId: "A0", toTile: 45 })
    }
  })

  it("aiFavorableMeleeTest: 丘から隣の弱った敵を撃破できるなら近接攻撃（攻）を選ぶ", () => {
    const s = open7({ units: { A0: { pos: 30 }, B1: { pos: 31, hp: 2 } } })
    expect(decide(s).command).toEqual({ kind: "MeleeAttack", unitId: "A0", targetTile: 31 })
  })

  it("aiAvoidSuicideMeleeTest: 反撃で自滅するだけの近接攻撃（森＋防衛施設の敵）は選ばない", () => {
    const s = open7({
      owners: { 36: "B" },
      facilities: { 36: ["Defense"] },
      units: { A0: { pos: 30, hp: 2, stationedAtTurnStart: 29 }, B1: { pos: 36 } },
    })
    const command = decide(s).command
    expect(command).not.toEqual({ kind: "MeleeAttack", unitId: "A0", targetTile: 36 })
  })

  it("aiRangedAttackTest: 戦闘技術があり距離 2 の敵を撃てるなら長距離攻撃（射）を選ぶ", () => {
    const s = open7({ techs: { A: ["Combat"] }, units: { A0: { pos: 16 }, B1: { pos: 30, hp: 2 } } })
    expect(decide(s).command).toEqual({ kind: "RangedAttack", unitId: "A0", targetTile: 30 })
  })

  it("aiNoRangedWithoutCombatTest: 戦闘技術がなければ長距離攻撃を候補にしない", () => {
    const s = open7({ units: { A0: { pos: 16 }, B1: { pos: 30, hp: 2 } } })
    for (const profile of AI_PROFILES) expect(decide(s, profile).command.kind).not.toBe("RangedAttack")
  })

  it("aiSecondStepWithoutSlotsTest: 行動枠 0 でも移動済み部隊の 2 歩目（無料）を打ち、未行動部隊は動かさない", () => {
    const s0 = createInitialState("grid7x7_hex", createRuleConfig())
    const s1 = { ...ok(stepUnit(s0, "A1", 8)).state, remainingSlots: 0 }
    const decision = decide(s1)
    expect(decision.command.kind).toBe("StepMove")
    if (decision.command.kind !== "StepMove") return
    expect(decision.command.unitId).toBe("A1")
    expect([1, 7, 9, 15, 16]).toContain(decision.command.toTile)
  })

  it("aiExploreUnexploredTest: 霧の中では未探索の隣接マスへの開拓を既知の平凡なマスより優先する", () => {
    const s0 = createInitialState("grid7x7_hex", createRuleConfig())
    const s1 = { ...ok(stepUnit(s0, "A1", 8)).state, remainingSlots: 0 }
    const ctx = buildAiDecisionContext(s1)
    expect(ctx.observation.tiles[7].visibility).toBe("Unexplored")
    expect(ctx.observation.tiles[15].visibility).toBe("Unexplored")
    const decision = decideAiCommand(ctx, "balanced")
    expect(decision.command).toMatchObject({ kind: "StepMove", unitId: "A1" })
    if (decision.command.kind === "StepMove") expect([7, 15]).toContain(decision.command.toTile)
  })

  it("aiTechContinueWithoutSlotsTest: 行動枠 0 でも技術解禁（枠不要）は続けて打てる", () => {
    const s = open7({ science: { A: 6 }, remainingSlots: 0 })
    expect(decide(s).command.kind).toBe("UnlockTech")
  })

  it("aiNoSlotNoUnitActionTest: 行動枠 0・科学不足・移動済み部隊なしなら EndPlayerTurn", () => {
    const s = open7({ remainingSlots: 0, treasury: { A: 20 } })
    expect(decide(s).command).toEqual({ kind: "EndPlayerTurn" })
  })

  it("aiRecruitTest: 動ける部隊がなく部隊不足で資金と空き候補があれば徴兵する", () => {
    const s = withUnits(open7({ units: { A1: { hp: 0 } }, treasury: { A: 8 } }), {
      A0: { mp: 0, actedThisTurn: true, hasMovedThisTurn: true },
    })
    expect(decide(s, "balanced").command.kind).toBe("Recruit")
    expect(decide(s, "aggressive").command.kind).toBe("Recruit")
  })

  it("aiFacilityTest: science は首都の未行動部隊で科学施設を建てる", () => {
    const s = open7({ units: { A1: { hp: 0 } }, treasury: { A: 6 } })
    expect(decide(s, "science").command).toEqual({ kind: "BuildFacility", unitId: "A0", facility: "Science" })
  })

  it("aiResearchTest: science は動ける部隊がなく資金が研究費だけあれば追加研究する", () => {
    const s = withUnits(open7({ units: { A1: { hp: 0 } }, treasury: { A: 4 } }), {
      A0: { mp: 0, actedThisTurn: true, hasMovedThisTurn: true },
    })
    expect(decide(s, "science").command).toEqual({ kind: "AdditionalResearch" })
  })

  it("aiTieBreakTest: 候補はスコア降順、同値なら種別→部隊→マス→施設→技術の順で全順序に並び、先頭を選ぶ", () => {
    const KIND_ORDER = ["UnlockTech", "MeleeAttack", "RangedAttack", "StepMove", "BuildFacility", "Recruit", "AdditionalResearch", "EndPlayerTurn"]
    for (const s of [open7({ treasury: { A: 20 }, science: { A: 6 } }), createInitialState("grid4x5_hex", createRuleConfig())]) {
      const ctx = buildAiDecisionContext(s)
      for (const profile of AI_PROFILES) {
        const ranked = rankAiCandidates(ctx, profile)
        expect(ranked.length).toBeGreaterThan(1)
        expect(ranked[0]).toEqual(decideAiCommand(ctx, profile))
        const keys = ranked.map((d) => JSON.stringify(d.command))
        expect(new Set(keys).size).toBe(keys.length)
        for (let i = 1; i < ranked.length; i++) {
          const prev = ranked[i - 1]
          const cur = ranked[i]
          expect(prev.score).toBeGreaterThanOrEqual(cur.score)
          if (prev.score === cur.score) {
            expect(KIND_ORDER.indexOf(prev.command.kind)).toBeLessThanOrEqual(KIND_ORDER.indexOf(cur.command.kind))
          }
        }
        expect(ranked.some((d) => d.command.kind === "EndPlayerTurn")).toBe(true)
      }
    }
  })
})

describe("M5b-T01: プロファイル差（M5b-02）", () => {
  it("aiProfileDifferenceTest: 代表局面で balanced・aggressive・science・economic がそれぞれ意図ある手を選ぶ", () => {
    const s = open7({ treasury: { A: 12 } })
    const byProfile = Object.fromEntries(AI_PROFILES.map((p) => [p, decide(s, p).command])) as Record<AiProfile, AiDecision["command"]>
    const keys = (["balanced", "aggressive", "science"] as const).map((p) => JSON.stringify(byProfile[p]))
    expect(new Set(keys).size).toBe(3)
    expect(["StepMove", "MeleeAttack", "RangedAttack", "Recruit"]).toContain(byProfile.aggressive.kind)
    const science = byProfile.science
    const scienceLike =
      science.kind === "UnlockTech" ||
      science.kind === "AdditionalResearch" ||
      (science.kind === "BuildFacility" && science.facility === "Science")
    expect(scienceLike).toBe(true)
    const econ = byProfile.economic
    const econLike =
      (econ.kind === "BuildFacility" && econ.facility === "Economic") || econ.kind === "StepMove"
    expect(econLike).toBe(true)
  })

  it("aiAggressiveAdvanceTest: 戦う手段のない平時でも aggressive は敵首都へ近づく移動を選ぶ", () => {
    const s = open7()
    const decision = decide(s, "aggressive")
    expect(decision.command.kind).toBe("StepMove")
  })
})

describe("M5b-T01: 手番実行ランナー（M5b-03）", () => {
  it("aiStepFinishedTest: 決着後は何もしない", () => {
    const s = { ...createInitialState("grid7x7_hex", createRuleConfig()), status: "Finished" as const }
    const outcome = stepAiPlayer(s)
    expect(outcome).toEqual({ advanced: false, state: s, events: [], decision: null, blockedUnexploredTiles: [], rejections: [], fallback: false })
  })

  it("aiStepAppliesDecisionTest: stepAiPlayer は decideAiCommand の手を合法に適用する", () => {
    const s = createInitialState("grid7x7_hex", createRuleConfig())
    const outcome = stepAiPlayer(s, { profile: "aggressive" })
    expect(outcome.advanced).toBe(true)
    expect(outcome.decision).toEqual(decideAiCommand(buildAiDecisionContext(s), "aggressive"))
    expect(outcome.rejections).toEqual([])
    expect(outcome.state).not.toBe(s)
    expect(outcome.events.length).toBeGreaterThan(0)
  })

  it("aiImpassableMountainRecoveryTest: 未探索の山へ踏み出して拒否されたら記憶し、別候補（手番終了）へ進む", () => {
    const s = lineAfterFirstStep("Mountain")
    expect(buildAiDecisionContext(s).observation.tiles[3].visibility).toBe("Unexplored")
    const outcome = stepAiPlayer(s)
    expect(outcome.advanced).toBe(true)
    expect(outcome.rejections).toEqual([{ command: { kind: "StepMove", unitId: "A1", toTile: 3 }, reason: "ImpassableTerrain" }])
    expect(outcome.blockedUnexploredTiles).toEqual([3])
    expect(outcome.decision?.command).toEqual({ kind: "EndPlayerTurn" })
    expect(outcome.fallback).toBe(false)
    expect(outcome.state.activePlayer).toBe("B")
  })

  it("aiImpassableSeaRecoveryTest: 未解禁の海も同様に記憶して停滞しない", () => {
    const s = lineAfterFirstStep("Sea")
    const outcome = stepAiPlayer(s)
    expect(outcome.blockedUnexploredTiles).toEqual([3])
    expect(outcome.state.activePlayer).toBe("B")
  })

  it("aiBlockedTilesSkippedTest: 記憶済みの通行不能マスは候補から外す", () => {
    const s = lineAfterFirstStep("Mountain")
    const ctx = buildAiDecisionContext(s, "A", [3])
    expect(ctx.blockedUnexploredTiles).toEqual([3])
    expect(decideAiCommand(ctx).command).toEqual({ kind: "EndPlayerTurn" })
  })

  it("aiNavigationReleasesSeaTest: Navigation 解禁に成功したら記憶をクリアし、次の手で海へ進める", () => {
    const s = lineAfterFirstStep("Sea", { science: { A: 6, B: 0 }, techs: { A: ["Combat", "Domestic"], B: [] } })
    const first = stepAiPlayer(s, { blockedUnexploredTiles: [3] })
    expect(first.decision?.command).toEqual({ kind: "UnlockTech", tech: "Navigation" })
    expect(first.blockedUnexploredTiles).toEqual([])
    const second = stepAiPlayer(first.state, { blockedUnexploredTiles: first.blockedUnexploredTiles })
    expect(second.decision?.command).toEqual({ kind: "StepMove", unitId: "A1", toTile: 3 })
    expect(second.rejections).toEqual([])
    expect(second.state.units.A1.pos).toBe(3)
  })

  it("aiFallbackOnUnexpectedRejectionTest: 予期しない拒否は EndPlayerTurn へフォールバックして停滞しない", () => {
    const s = createInitialState("grid7x7_hex", createRuleConfig())
    const outcome = stepAiPlayer(s, {
      decide: (_ctx, profile) => ({
        command: { kind: "MeleeAttack", unitId: "A0", targetTile: 4 },
        score: 1,
        reason: "テスト用の不正な手",
        profile,
      }),
    })
    expect(outcome.advanced).toBe(true)
    expect(outcome.fallback).toBe(true)
    expect(outcome.rejections.map((r) => r.reason)).toEqual(["NoEnemyAtTarget"])
    expect(outcome.state.activePlayer).toBe("B")
  })

  it("aiKnownImpassableVisibleFallbackTest: Visible の山へ ImpassableTerrain となる不正な手は記憶せず、再試行なしで fallback する（M5b-T02-fix1 S02）", () => {
    const base = lineAfterFirstStep("Mountain")
    const s: EngineState = { ...base, config: { ...base.config, fogEnabled: false } }
    expect(buildAiDecisionContext(s).observation.tiles[3].visibility).toBe("Visible")
    const { decide, seen } = scriptedStepInto(3)
    const outcome = stepAiPlayer(s, { decide })
    expect(seen).toEqual([[]])
    expect(outcome.rejections).toEqual([{ command: { kind: "StepMove", unitId: "A1", toTile: 3 }, reason: "ImpassableTerrain" }])
    expect(outcome.blockedUnexploredTiles).toEqual([])
    expect(outcome.fallback).toBe(true)
    expect(outcome.decision?.command).toEqual({ kind: "EndPlayerTurn" })
    expect(outcome.state.activePlayer).toBe("B")
  })

  it("aiKnownImpassableExploredFallbackTest: Explored の未解禁海・山へ ImpassableTerrain となる不正な手も記憶せず fallback する（M5b-T02-fix1 S02）", () => {
    for (const terrain of ["Sea", "Mountain"] as const) {
      const s = exploreFor(lineAfterFirstStep(terrain), "A", 3)
      expect(buildAiDecisionContext(s).observation.tiles[3].visibility, terrain).toBe("Explored")
      const { decide, seen } = scriptedStepInto(3)
      const outcome = stepAiPlayer(s, { decide, blockedUnexploredTiles: [] })
      expect(seen, terrain).toEqual([[]])
      expect(outcome.rejections.map((r) => r.reason), terrain).toEqual(["ImpassableTerrain"])
      expect(outcome.blockedUnexploredTiles, terrain).toEqual([])
      expect(outcome.fallback, terrain).toBe(true)
      expect(outcome.state.activePlayer, terrain).toBe("B")
    }
  })

  it("aiUnexploredImpassableStillRetriesTest: 対照として、Unexplored の山・海への同じ不正な手は従来どおり記憶して再試行する（M5b-T02-fix1 S02）", () => {
    for (const terrain of ["Sea", "Mountain"] as const) {
      const s = lineAfterFirstStep(terrain)
      expect(buildAiDecisionContext(s).observation.tiles[3].visibility, terrain).toBe("Unexplored")
      const { decide, seen } = scriptedStepInto(3)
      const outcome = stepAiPlayer(s, { decide })
      expect(seen, terrain).toEqual([[], [3]])
      expect(outcome.blockedUnexploredTiles, terrain).toEqual([3])
      expect(outcome.fallback, terrain).toBe(false)
      expect(outcome.decision?.command, terrain).toEqual({ kind: "EndPlayerTurn" })
      expect(outcome.state.activePlayer, terrain).toBe("B")
    }
  })

  it("aiRunTurnEndsTurnTest: runAiTurn は手番が交代するまで反復し、上限内で終わる（遺跡の選択フェーズは手番終了の後に同じ手番で選ぶ、M5c-04）", () => {
    const s = createInitialState("grid7x7_hex", createRuleConfig())
    const outcome = runAiTurn(s)
    expect(outcome.state.activePlayer).toBe("B")
    expect(outcome.steps.length).toBeGreaterThan(0)
    expect(outcome.steps.length).toBeLessThanOrEqual(MAX_AI_STEPS_PER_TURN)
    const offered = outcome.events.filter((e) => e.kind === "RuinsRewardOffered").length
    const kinds = outcome.steps.map((step) => step.decision?.command.kind)
    expect(kinds.filter((k) => k === "EndPlayerTurn")).toHaveLength(1)
    expect(kinds.slice(kinds.indexOf("EndPlayerTurn") + 1)).toEqual(Array.from({ length: offered }, () => "ChooseRuinsReward"))
    expect(outcome.forcedEnd).toBe(false)
    expect(outcome.events).toEqual(outcome.steps.flatMap((step) => step.events))
  })

  it("aiRunTurnMaxStepsTest: 上限に達しても手番が残っていれば強制的に手番を締める", () => {
    const s = createInitialState("grid7x7_hex", createRuleConfig({ initialTreasury: 30 }))
    const outcome = runAiTurn(s, { maxSteps: 1 })
    expect(outcome.steps.length).toBe(1)
    expect(outcome.forcedEnd).toBe(true)
    expect(outcome.state.activePlayer).toBe("B")
  })

  it("aiRunTurnFinishedTest: 決着後の runAiTurn は何もしない", () => {
    const s = { ...createInitialState("grid7x7_hex", createRuleConfig()), status: "Finished" as const }
    const outcome = runAiTurn(s)
    expect(outcome.state).toBe(s)
    expect(outcome.steps).toEqual([])
  })
})

describe("M5b-T01: AI 対 AI の完走（M5b-05）", () => {
  const boards: readonly BoardId[] = ["grid4x5_hex", "grid7x7_hex"]
  for (const boardId of boards) {
    for (const fogEnabled of [true, false]) {
      for (const a of AI_PROFILES) {
        for (const b of AI_PROFILES) {
          it(`aiMatchCompletesTest: ${boardId} 霧${fogEnabled ? "あり" : "なし"} A=${a} B=${b} が 10 ターン以内に合法完走する`, () => {
            const result = simulateAiMatch({ boardId, config: { fogEnabled }, profiles: { A: a, B: b } })
            expect(result.finished).toBe(true)
            expect(result.state.status).toBe("Finished")
            expect(result.state.turn).toBeLessThanOrEqual(10)
            expect(result.state.winner).not.toBe("NoWinner")
            // 拒否は未探索マスの通行不能だけ（霧なしでは 0）。
            for (const rejection of result.rejections) expect(rejection.reason).toBe("ImpassableTerrain")
            if (!fogEnabled) expect(result.rejections).toEqual([])
            expect(result.fallbacks).toBe(0)
            expect(result.totalSteps).toBeGreaterThan(0)
          })
        }
      }
    }
  }

  it("aiMatchDeterminismTest: 同じ設定の対局は同じ結末になる", () => {
    const run = () => simulateAiMatch({ boardId: "grid7x7_hex", profiles: { A: "aggressive", B: "science" } })
    const x = run()
    const y = run()
    expect(y.totalSteps).toBe(x.totalSteps)
    expect(y.state.winner).toBe(x.state.winner)
    expect(y.decisions).toEqual(x.decisions)
  })

  it("aiMatchMaxTotalStepsTest: maxTotalSteps で打ち切れる", () => {
    const result = simulateAiMatch({ boardId: "grid7x7_hex", maxTotalSteps: 3 })
    expect(result.totalSteps).toBeLessThanOrEqual(3)
    expect(result.finished).toBe(false)
  })
})
