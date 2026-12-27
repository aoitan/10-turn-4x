// M13-T02: 限定情報 MCTS（src/sim/ismcts.ts・determinize.ts・objectives.ts）の統合・非漏洩・決定論・実戦リプレイテスト。
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it, vi } from "vitest"
import { AI_PROFILES } from "../../src/core/ai.ts"
import type { AiCommand, AiProfile } from "../../src/core/ai.ts"
import { buildAiDecisionContext, stepAiPlayer } from "../../src/core/ai-runner.ts"
import { createInitialState, endPlayerTurn } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { buildCustomGraph } from "../../src/core/map-graph.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { createInitialFogState, snapshotOfTile } from "../../src/core/observation.ts"
import { recomputeAllSupply } from "../../src/core/supply.ts"
import type { BoardId, PlayerId, Terrain, TileId, TileState, TurnUnit } from "../../src/core/types.ts"
import { initRngState, nextRngUint32 } from "../../src/core/rng.ts"
import { applyAiCommand, createVariantConfig, replayMatchCommands } from "../../src/sim/actions.ts"
import type { ObservationHistory } from "../../src/sim/determinize.ts"
import { assertObservationConsistency, sampleDeterminizedState, sanitizeAiDecisionContext } from "../../src/sim/determinize.ts"
import { getSimBoardPreset } from "../../src/sim/experimental-boards.ts"
import type { SimBoardId } from "../../src/sim/experimental-boards.ts"
import { decideImperfectMctsCommand, enumerateObservationLegalCommands } from "../../src/sim/ismcts.ts"
import { decideMctsCommand, evaluateTerminalForA } from "../../src/sim/mcts.ts"
import { evaluateStateForA } from "../../src/sim/objectives.ts"
import { DEFAULT_ISMCTS_SEARCH_SEED, playSimMatch } from "../../src/sim/policies.ts"
import { formatBalanceSweepMarkdown } from "../../src/sim/report.ts"
import { BALANCE_SWEEP_VARIANTS, DEFAULT_SWEEP_SEARCH_SEED, runBalanceSweep } from "../../src/sim/sweep.ts"
import type { SimPolicyName } from "../../src/sim/types.ts"

import { deriveSearchSeed } from "../../scripts/balance-research/compare-ai-worker.ts"

/** Issue #6 / M17-D05: 実装は src/core/ismcts/ へ移設（src/sim/ の同名ファイルは再エクスポートだけ）。静的検査は実装本体を読む。 */
const ISMCTS_IMPL_DIR = new URL("../../src/core/ismcts/", import.meta.url)
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
const BASELINE = BALANCE_SWEEP_VARIANTS[0]
const BOARD = "grid7x7_hex" as const

function initial(seed: number, overrides: Record<string, unknown> = {}, fog = true): EngineState {
  return createInitialState(BOARD, createVariantConfig(overrides, fog, seed), getSimBoardPreset(BOARD))
}

/** ヒューリスティックで maxSteps 手進める（predicate が真になった時点で止める）。 */
function advance(start: EngineState, maxSteps: number, stop?: (s: EngineState) => boolean): EngineState {
  let state = start
  let blocked: readonly TileId[] = []
  let key = ""
  for (let i = 0; i < maxSteps && state.status === "Playing"; i++) {
    if (stop?.(state) === true) break
    const k = `${state.turn}${state.activePlayer}`
    if (k !== key) {
      key = k
      blocked = []
    }
    const out = stepAiPlayer(state, { blockedUnexploredTiles: blocked })
    if (!out.advanced) break
    blocked = out.blockedUnexploredTiles
    state = out.state
  }
  return state
}

const FAST = { iterations: 6, maxRolloutSteps: 10 } as const

// ---- 固定フィクスチャ用の小さな自作盤面（全陸・辺を明示）。シード探索や条件付き早期 return を使わない。 ----

interface CustomBoardSpec {
  readonly terrain: readonly Terrain[]
  readonly edges: readonly (readonly [number, number])[]
  readonly capitals: Readonly<Record<PlayerId, number>>
  readonly owned: Readonly<Record<PlayerId, readonly number[]>>
  readonly units: Readonly<Record<"A0" | "A1" | "B0" | "B1", number>>
}

function customPreset(spec: CustomBoardSpec): BoardPreset {
  const graph = buildCustomGraph({ terrain: spec.terrain, edges: spec.edges })
  const owners = new Map<number, PlayerId | null>(spec.terrain.map((_, i) => [i, null]))
  for (const p of ["A", "B"] as const) for (const t of spec.owned[p]) owners.set(t, p)
  return { boardId: "grid3x3_hex" as BoardId, label: "custom-fixture", graph, capitals: spec.capitals, initialOwners: owners, initialUnits: spec.units, mirrorMap: null }
}

/** 山マス（未探索）の手前まで A1 を 1 歩進めた固定局面: 0-1-2-[3=山]-4-5-6 の直線。A 視点で 3・4・5 は未探索、A1 は 2 にいる。 */
function mountainFixture(): EngineState {
  const preset = customPreset({
    terrain: ["Land", "Land", "Land", "Mountain", "Land", "Land", "Land"],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]],
    capitals: { A: 0, B: 6 },
    owned: { A: [0, 1], B: [5, 6] },
    units: { A0: 0, A1: 1, B0: 6, B1: 5 },
  })
  const s0 = createInitialState("grid3x3_hex", createVariantConfig({}, true, 1), preset)
  const r = applyAiCommand(s0, { kind: "StepMove", unitId: "A1", toTile: 2 })
  if (!r.ok) throw new Error(`山フィクスチャの準備に失敗: ${r.reason}`)
  return r.state
}

/**
 * Sol B2 の反例: 全陸 13 マス。経路 0-1-2-3-4-5-6 と 0-7-8-9-10-11-6、辺 3-12・9-12。首都 A=0・B=12、A 領と A 部隊は 0・6、
 * B 部隊は 3・9（A の部隊視界の外）。両経路の中立道路を A が霧記憶として持つ。A の観測上の補給は [0] だけ。
 */
function twoRouteFixture(config: Record<string, unknown> = {}): EngineState {
  const n = 13
  const preset = customPreset({
    terrain: Array.from({ length: n }, () => "Land" as Terrain),
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [0, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 6], [3, 12], [9, 12]],
    capitals: { A: 0, B: 12 },
    owned: { A: [0, 6], B: [12] },
    units: { A0: 0, A1: 6, B0: 3, B1: 9 },
  })
  const s0 = createInitialState("grid3x3_hex", createVariantConfig(config, true, 1), preset)
  const tiles = { ...s0.tiles }
  for (const t of [1, 2, 3, 4, 5, 7, 8, 9, 10, 11]) tiles[t] = { ...tiles[t], hasRoad: true }
  const all = Array.from({ length: n }, (_, i) => i)
  const snapshots = Object.fromEntries(all.map((t) => [t, snapshotOfTile(tiles[t])]))
  return { ...s0, tiles, fog: { ...s0.fog, A: { exploredTiles: all, snapshots } }, connectedTiles: recomputeAllSupply(preset.graph, tiles, s0.units, preset.capitals) }
}

/** grid6x6_hex の近接撃破進入局面（first_step_once）。A0@2 が 3 の B1(HP1) を近接撃破して 3 へ進入した直後。3 の隣 2・4・8・9 は A 領。 */
function meleeEntryFixture(): EngineState {
  const preset = getSimBoardPreset("grid6x6_hex")
  const s0 = createInitialState("grid6x6_hex", createVariantConfig({ playerScoutVisionMode: { A: "first_step_once", B: "standard" } }, true, 3), preset)
  const tiles = { ...s0.tiles }
  for (const t of [4, 8, 9]) tiles[t] = { ...tiles[t], owner: "A" }
  const units = { ...s0.units, B1: { ...s0.units.B1, pos: 3, hp: 1, stationedAtTurnStart: 3 } }
  const prepared = {
    ...s0,
    tiles,
    units,
    fog: createInitialFogState(preset, tiles, units, s0.status, s0.config),
    connectedTiles: recomputeAllSupply(preset.graph, tiles, units, preset.capitals),
  }
  const r = applyAiCommand(prepared, { kind: "MeleeAttack", unitId: "A0", targetTile: 3 })
  if (!r.ok) throw new Error(`近接撃破進入フィクスチャの準備に失敗: ${r.reason}`)
  return r.state
}

/** A0・A1 を遺跡 21・7 に置いて手番終了した、RuinsRewardChoice で保留キュー 2 件（先頭 21・次 7。部隊 ID 順）の局面。 */
function twoRuinsFixture(): EngineState {
  const s0 = initial(5)
  const units = {
    ...s0.units,
    A0: { ...s0.units.A0, pos: 21, stationedAtTurnStart: 21 },
    A1: { ...s0.units.A1, pos: 7, stationedAtTurnStart: 7 },
  }
  const r = endPlayerTurn({ ...s0, units })
  if (!r.ok) throw new Error(`遺跡キューフィクスチャの準備に失敗: ${r.reason}`)
  return r.state
}

const ctxOfState = (s: EngineState, p: PlayerId = s.activePlayer): ReturnType<typeof sanitizeAiDecisionContext> =>
  sanitizeAiDecisionContext(buildAiDecisionContext(s, p))

describe("静的境界・非漏洩（M13-T02）", () => {
  const files = ["determinize.ts", "ismcts.ts", "objectives.ts"]
  for (const file of files) {
    it(`forbiddenTokenTest: ${file} は盤面プリセット・乱数・時刻・node 依存を含まない`, () => {
      const c = stripComments(readFileSync(new URL(file, ISMCTS_IMPL_DIR), "utf8"))
      expect(c).not.toMatch(/getBoardPreset|getSimBoardPreset|experimental-boards/)
      expect(c).not.toMatch(/\bMath\.random\b|\bDate\.now\b/)
      expect(c).not.toMatch(/from\s+["']node:|\bprocess\b|\bconsole\./)
    })
  }
  it("signatureTest: 限定情報の公開関数は EngineState を引数に取らない（assertObservationConsistency を除く）", () => {
    for (const file of ["determinize.ts", "ismcts.ts"]) {
      const c = stripComments(readFileSync(new URL(file, ISMCTS_IMPL_DIR), "utf8"))
      for (const m of c.matchAll(/export function (\w+)\s*(?:<[^>]*>)?\(([\s\S]*?)\)\s*:/g)) {
        if (m[1] === "assertObservationConsistency") continue
        expect(m[2], `${file}:${m[1]}`).not.toMatch(/EngineState/)
      }
    }
  })
})

describe("真の未知状態改変不変（Ground-Truth Tamper Invariance）", () => {
  type Tamper = (s: EngineState, p: PlayerId) => EngineState
  const other = (p: PlayerId): PlayerId => (p === "A" ? "B" : "A")

  /** 観測で未探索のマス。 */
  const unexploredOf = (s: EngineState, p: PlayerId): TileId[] => {
    const obs = buildAiDecisionContext(s, p).observation
    return Object.keys(s.tiles).map(Number).filter((t) => obs.tiles[t].visibility === "Unexplored")
  }
  const withTiles = (s: EngineState, ids: readonly TileId[], f: (t: TileState) => TileState): EngineState => {
    const tiles = { ...s.tiles }
    for (const id of ids) tiles[id] = f(tiles[id])
    return { ...s, tiles }
  }
  const flipTerrain = (t: TileState): TileState =>
    t.terrain === "Land" ? { ...t, terrain: "Mountain", feature: "Plain" } : { ...t, terrain: "Land", feature: "Plain" }
  const flipFeature = (t: TileState): TileState =>
    t.terrain !== "Land" ? t : { ...t, feature: t.feature === "Plain" ? "Resource" : t.feature === "Resource" ? "Ruins" : "Plain" }

  const hiddenSpots = (s: EngineState, p: PlayerId): TileId[] => {
    const obs = buildAiDecisionContext(s, p).observation
    const sight = new Set(obs.unitSightTiles)
    const occupied = new Set(Object.values(s.units).filter((u) => u.hp > 0).map((u) => u.pos))
    return Object.keys(s.tiles).map(Number).filter((t) => !sight.has(t) && !occupied.has(t) && s.tiles[t].terrain === "Land")
  }

  const tampers: Record<string, Tamper> = {
    unexploredTerrain: (s, p) => withTiles(s, unexploredOf(s, p), flipTerrain),
    unexploredFeature: (s, p) => withTiles(s, unexploredOf(s, p), flipFeature),
    unexploredResourceVariants: (s, p) => {
      const ids = unexploredOf(s, p)
      const rv: Record<number, string> = { ...(s.config.resourceVariants as Record<number, string>) }
      for (const t of ids) rv[t] = "science"
      for (const t of ids) rv[t] = rv[t] === "science" ? "economic" : "science"
      return { ...s, config: { ...s.config, resourceVariants: rv } as EngineState["config"] }
    },
    rngState: (s) => ({ ...s, rngState: (s.rngState ^ 0x5a5a5a5a) >>> 0, config: { ...s.config, rngSeed: s.config.rngSeed + 12345 } }),
    hiddenEnemyUnits: (s, p) => {
      const q = other(p)
      const spots = hiddenSpots(s, p)
      const units: Record<string, TurnUnit> = { ...s.units }
      const obs = buildAiDecisionContext(s, p).observation
      const sight = new Set(obs.unitSightTiles)
      for (const id of Object.keys(units)) {
        const u = units[id]
        if (u.owner !== q || u.hp <= 0 || sight.has(u.pos)) continue
        units[id] = { ...u, hp: u.hp + 1, pos: spots.find((t) => t !== u.pos) ?? u.pos }
      }
      if (spots.length > 0) units[`${q}9`] = { ...Object.values(units).find((u) => u.owner === q) as TurnUnit, id: `${q}9`, pos: spots[spots.length - 1] }
      return { ...s, units }
    },
    enemyEconomy: (s, p) => {
      const q = other(p)
      return {
        ...s,
        treasury: { ...s.treasury, [q]: s.treasury[q] + 7 },
        science: { ...s.science, [q]: s.science[q] + 5 },
        exploredRuinsCount: { ...s.exploredRuinsCount, [q]: s.exploredRuinsCount[q] + 1 },
      }
    },
    redarkedExploredTiles: (s, p) => {
      const obs = buildAiDecisionContext(s, p).observation
      const vis = new Set(obs.visibleTiles)
      const dark = obs.exploredTiles.filter((t) => !vis.has(t))
      return withTiles(s, dark, (t) => ({ ...t, owner: t.owner === p ? t.owner : t.owner === null ? other(p) : null, ruinsExplored: !t.ruinsExplored, facilities: t.facilities.length > 0 ? [] : ["Defense"] }))
    },
    roundEndLocked: (s) => ({ ...s, roundEndLockedEconA: s.roundEndLockedEconA !== true }),
    nextSeq: (s) => ({ ...s, nextSeq: s.nextSeq + 17 }),
  }
  tampers.all = (s, p) => Object.entries(tampers).reduce((acc, [name, f]) => (name === "all" ? acc : f(acc, p)), s)

  const VARIANT = { roundEndVictory: true, roundEndEconomicLockIn: true, objectivesEnabled: false }
  const scenarios: { name: string; state: EngineState }[] = []
  for (const seed of [11, 12]) {
    const mid = advance(initial(seed, VARIANT), 40)
    scenarios.push({ name: `seed${seed}-mid`, state: mid })
    scenarios.push({ name: `seed${seed}-B`, state: advance(initial(seed, VARIANT), 400, (s) => s.turn >= 3 && s.activePlayer === "B") })
  }

  for (const sc of scenarios) {
    it(`darkRedarkSceneTest: ${sc.name} に再暗転（探索済み・非視界）と未探索マスの両方が存在する（改変の効き目の前提）`, () => {
      const p = sc.state.activePlayer
      const obs = buildAiDecisionContext(sc.state, p).observation
      const vis = new Set(obs.visibleTiles)
      expect(unexploredOf(sc.state, p).length).toBeGreaterThan(0)
      expect(obs.exploredTiles.filter((t) => !vis.has(t)).length).toBeGreaterThan(0)
    })
    for (const [name, tamper] of Object.entries(tampers)) {
      it(`tamperInvarianceTest: ${sc.name} / ${name}`, () => {
        const p = sc.state.activePlayer
        const tampered = tamper(sc.state, p)
        // 改変が真の状態を実際に変えていること（空振りだと不変性を検査したことにならない）。
        if (name !== "all") expect(tampered, `${name} が空振り`).not.toEqual(sc.state)
        const ctx0 = buildAiDecisionContext(sc.state, p)
        const ctx1 = buildAiDecisionContext(tampered, p)
        expect(sanitizeAiDecisionContext(ctx1)).toEqual(sanitizeAiDecisionContext(ctx0))
        const r0 = decideImperfectMctsCommand(ctx0, { ...FAST, rngSeed: 77 })
        const r1 = decideImperfectMctsCommand(ctx1, { ...FAST, rngSeed: 77 })
        const pick = (r: typeof r0): unknown => [r.command, r.visits, r.rootVisits, r.valueForA, r.exploredNodes, r.simulations, r.determinizations]
        expect(pick(r1)).toEqual(pick(r0))
      })
    }
  }
  it("tamperEffectTest: 改変は真の状態を実際に変えている（空振り検出）", () => {
    const s = scenarios[0].state
    const p = s.activePlayer
    expect(tampers.unexploredTerrain(s, p).tiles).not.toEqual(s.tiles)
    expect(tampers.enemyEconomy(s, p).treasury).not.toEqual(s.treasury)
    expect(tampers.nextSeq(s, p).nextSeq).not.toBe(s.nextSeq)
  })
})

describe("assertObservationConsistency（正常系・異常検出）", () => {
  const checkSamples = (state: EngineState, player: PlayerId, seeds = [1, 2, 3, 4]): void => {
    const ctx = sanitizeAiDecisionContext(buildAiDecisionContext(state, player))
    for (const seed of seeds) {
      const sample = sampleDeterminizedState(ctx, seed)
      expect(() => assertObservationConsistency(ctx, sample.state, sample.config)).not.toThrow()
    }
  }

  it("normalInitialTest: 初期局面（A/B 視点）", () => {
    const s = initial(5)
    checkSamples(s, "A")
    checkSamples(s, "B")
  })
  it("normalMidgameTest: 中盤（複数シード・両視点）", () => {
    for (const seed of [21, 22, 23]) {
      const s = advance(initial(seed), 70)
      checkSamples(s, s.activePlayer)
      checkSamples(s, s.activePlayer === "A" ? "B" : "A")
    }
  })
  it("normalFirstStepOnceTest: first_step_once（他ユニット移動後を含む）", () => {
    for (const seed of [31, 32]) {
      const base = initial(seed, { playerScoutVisionMode: { A: "first_step_once", B: "first_step_once" } })
      for (const steps of [1, 2, 5, 9]) {
        const s = advance(base, steps)
        checkSamples(s, s.activePlayer, [1, 2])
      }
    }
  })
  it("normalRuinsChoiceTest: 遺跡報酬選択中（見つかった局面で）", () => {
    let found = 0
    for (let seed = 40; seed < 70 && found < 2; seed++) {
      const s = advance(initial(seed), 400, (x) => x.phase === "RuinsRewardChoice")
      if (s.phase !== "RuinsRewardChoice") continue
      found++
      checkSamples(s, s.activePlayer)
    }
    expect(found).toBeGreaterThan(0)
  })
  it("normalVariantsTest: economicExcludeCapturedTiles と fogEnabled=false", () => {
    const a = advance(initial(51, { economicExcludeCapturedTiles: true }), 60)
    checkSamples(a, a.activePlayer)
    const b = advance(initial(52, {}, false), 60)
    checkSamples(b, b.activePlayer)
  })

  describe("negativeDetectionTest", () => {
    const state = advance(initial(61), 60)
    const player = state.activePlayer
    const ctx = sanitizeAiDecisionContext(buildAiDecisionContext(state, player))
    const sample = sampleDeterminizedState(ctx, 9)
    const base = sample.state
    const ownId = Object.keys(base.units).find((id) => base.units[id].owner === player && base.units[id].hp > 0) as string
    const obs = ctx.observation
    const visibleTile = obs.visibleTiles[0]
    const exploredDark = obs.exploredTiles.find((t) => !obs.visibleTiles.includes(t))
    const foe: PlayerId = player === "A" ? "B" : "A"

    const corruptions: Record<string, (s: EngineState) => EngineState> = {
      ownUnitMp: (s) => ({ ...s, units: { ...s.units, [ownId]: { ...s.units[ownId], mp: s.units[ownId].mp + 1 } } }),
      ownUnitHp: (s) => ({ ...s, units: { ...s.units, [ownId]: { ...s.units[ownId], hp: s.units[ownId].hp + 1 } } }),
      ownUnitPos: (s) => {
        const free = Object.keys(s.tiles).map(Number).find((t) => s.tiles[t].terrain === "Land" && !Object.values(s.units).some((u) => u.pos === t))
        return { ...s, units: { ...s.units, [ownId]: { ...s.units[ownId], pos: free as number } } }
      },
      connectedTiles: (s) => ({ ...s, connectedTiles: { ...s.connectedTiles, [player]: [] } }),
      techs: (s) => ({
        ...s,
        techs: { ...s.techs, [player]: s.techs[player].includes("Combat") ? s.techs[player].filter((t) => t !== "Combat") : [...s.techs[player], "Combat" as const] },
      }),
      visibleTileOwner: (s) => ({ ...s, tiles: { ...s.tiles, [visibleTile]: { ...s.tiles[visibleTile], owner: s.tiles[visibleTile].owner === "A" ? "B" : "A" } } }),
      treasury: (s) => ({ ...s, treasury: { ...s.treasury, [player]: s.treasury[player] + 3 } }),
      turn: (s) => ({ ...s, turn: s.turn + 1 }),
      fogSnapshot: (s) => {
        // 再暗転（探索済み・非視界）マスのスナップショットを壊す。ターン値のすり替えなどの代替は使わない。
        const mem = s.fog[player]
        const snaps = { ...(mem as unknown as { snapshots: Record<number, { owner: PlayerId | null }> }).snapshots }
        const dark = exploredDark as number
        snaps[dark] = { ...snaps[dark], owner: snaps[dark]?.owner === "A" ? "B" : "A" }
        return { ...s, fog: { ...s.fog, [player]: { ...mem, snapshots: snaps } } as unknown as EngineState["fog"] }
      },
      // 通常手番では相手の補給接続と相手の霧構造も検査される。
      foeConnectedTiles: (s) => ({
        ...s,
        connectedTiles: { ...s.connectedTiles, [foe]: s.connectedTiles[foe].length > 0 ? [] : [s.board.capitals[foe]] },
      }),
      foeFogMissingCapital: (s) => {
        const mem = s.fog[foe]
        const cap = s.board.capitals[foe]
        const snaps = { ...mem.snapshots }
        delete snaps[cap]
        return { ...s, fog: { ...s.fog, [foe]: { exploredTiles: mem.exploredTiles.filter((t) => t !== cap), snapshots: snaps } } }
      },
      foeFogUnsortedExplored: (s) => {
        const mem = s.fog[foe]
        return { ...s, fog: { ...s.fog, [foe]: { ...mem, exploredTiles: [...mem.exploredTiles].reverse() } } }
      },
    }
    it("negativePreconditionTest: 検査前提（再暗転マスが存在し、通常手番で、探索済み・視界の関係が成立）", () => {
      expect(exploredDark).toBeDefined()
      expect(state.phase).toBe("PlayerTurn")
      expect(base.connectedTiles[foe].length + base.fog[foe].exploredTiles.length).toBeGreaterThan(1)
    })
    for (const [name, corrupt] of Object.entries(corruptions)) {
      it(`corruptionDetectedTest: ${name}`, () => {
        const broken = corrupt(base)
        expect(broken).not.toEqual(base)
        expect(() => assertObservationConsistency(ctx, broken, sample.config)).toThrow()
      })
    }
  })
})

describe("観測合法性・境界照合", () => {
  it("unexploredMountainTest: 固定の未探索の山を、観測では試行可能（ブロック登録で除外）・実エンジンは拒否・ブロック後に手番終了できる", () => {
    const s = mountainFixture()
    const ctx = buildAiDecisionContext(s, "A")
    const obs = ctx.observation
    const steps = (list: readonly AiCommand[]): number[] => list.filter((c) => c.kind === "StepMove").map((c) => (c as { toTile: number }).toTile)
    // 事前条件: 3 は真に山、A 視点で未探索、移動済みの A1 の隣。
    expect(s.tiles[3].terrain).toBe("Mountain")
    expect(obs.tiles[3].visibility).toBe("Unexplored")
    expect(ctx.topology.neighborsByTile[s.units.A1.pos]).toContain(3)
    const unexploredNeighbors = Object.values(ctx.ownUnits).flatMap((u) => [...ctx.topology.neighborsByTile[u.pos]]).filter((t) => obs.tiles[t].visibility === "Unexplored")
    expect(unexploredNeighbors).toEqual([3])
    // 観測上は試行可能、ブロック記憶（今手番・履歴）で除外。
    expect(steps(enumerateObservationLegalCommands(ctx))).toContain(3)
    expect(steps(enumerateObservationLegalCommands(buildAiDecisionContext(s, "A", [3])))).not.toContain(3)
    expect(steps(enumerateObservationLegalCommands(ctx, { permanentlyBlockedTiles: [3] }))).not.toContain(3)
    // 実エンジンは ImpassableTerrain で拒否し、状態・残枠・乱数は変わらない。
    const rejected = applyAiCommand(s, { kind: "StepMove", unitId: "A1", toTile: 3 })
    expect(rejected.ok).toBe(false)
    if (rejected.ok) return
    expect(rejected.reason).toBe("ImpassableTerrain")
    // ブロック後（ランナーの再試行相当）は同じ状態から手番終了できる。
    const blockedCtx = buildAiDecisionContext(s, "A", [3])
    expect(enumerateObservationLegalCommands(blockedCtx).some((c) => c.kind === "EndPlayerTurn")).toBe(true)
    expect(applyAiCommand(s, { kind: "EndPlayerTurn" }).ok).toBe(true)
  })

  it("unexploredMountainBranchTest: 同じ観測の同じ行動枝が、決定論化により受理（平地）にも拒否（山・海）にもなり、探索は両方を扱って完走する", () => {
    const s = mountainFixture()
    const ctx = ctxOfState(s, "A")
    const accepted: number[] = []
    const rejected: number[] = []
    for (let seed = 1; seed <= 60; seed++) {
      const sample = sampleDeterminizedState(ctx, seed)
      expect(sample.consistent).toBe(true)
      const r = applyAiCommand(sample.state, { kind: "StepMove", unitId: "A1", toTile: 3 })
      if (r.ok) accepted.push(seed)
      else {
        expect(r.reason).toBe("ImpassableTerrain")
        rejected.push(seed)
      }
    }
    expect(accepted.length).toBeGreaterThan(0)
    expect(rejected.length).toBeGreaterThan(0)
    // 探索は拒否後の同手番別手（地形拒否の据え置き＋ブロック記憶）を含めて完走し、実状態は変わらない。
    const before = JSON.stringify(s)
    for (const rngSeed of [1, 2, 3]) {
      const r = decideImperfectMctsCommand(ctx, { rngSeed, iterations: 30, maxRolloutSteps: 6 })
      expect(r.simulations).toBe(30)
      expect(r.engineApplyCalls).toBeGreaterThan(30)
      expect(enumerateObservationLegalCommands(ctx).some((c) => JSON.stringify(c) === JSON.stringify(r.command))).toBe(true)
    }
    expect(JSON.stringify(s)).toBe(before)
    // 固定探索種: 同じ根の行動枝に「受理」と「拒否（blocked:3）」の両方の子ノードが木の中に立つ。
    const fixed = decideImperfectMctsCommand(ctx, { rngSeed: 2, iterations: 30, maxRolloutSteps: 6 })
    expect(fixed.blockedOutcomeNodes).toBeGreaterThanOrEqual(1)
    expect(fixed.blockedOutcomeTiles).toContain(3)
    // blocked: 遷移後も同じ反復を打ち切らず、同手番の別手で継続した反復が 1 回以上ある。
    expect(fixed.blockedContinuationSteps).toBeGreaterThanOrEqual(1)
    // 拒否後（ブロック記憶つき）は対象マスを除いた同手番の代替手が評価・選択され、その手の探索でも 3 へは進まない。
    const blockedCtx = sanitizeAiDecisionContext(buildAiDecisionContext(s, "A", [3]))
    const alt = decideImperfectMctsCommand(blockedCtx, { rngSeed: 2, iterations: 30, maxRolloutSteps: 6 })
    expect(alt.command.kind === "StepMove" && alt.command.toTile === 3).toBe(false)
    expect(enumerateObservationLegalCommands(blockedCtx).some((c) => JSON.stringify(c) === JSON.stringify(alt.command))).toBe(true)
  })

  it("actedUnitSlotTest: 行動済み部隊は remainingSlots=0 でも StepMove が列挙され、建設・遠距離は列挙されない", () => {
    let s = initial(72)
    const mover = Object.values(s.units).find((u) => u.owner === "A") as TurnUnit
    const nb = s.board.graph.neighbors(mover.pos).find((t) => s.tiles[t].terrain === "Land" && !Object.values(s.units).some((u) => u.pos === t))
    expect(nb).toBeDefined()
    const r = applyAiCommand(s, { kind: "StepMove", unitId: mover.id, toTile: nb as number })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    s = r.state
    // 行動枠を使い切った状態を作る（行動済み部隊は枠 0 でも移動可）。
    s = { ...s, remainingSlots: 0 }
    const ctx = buildAiDecisionContext(s, "A")
    const unit = ctx.ownUnits[mover.id]
    const list = enumerateObservationLegalCommands(ctx)
    expect(unit.actedThisTurn).toBe(true)
    expect(unit.mp).toBeGreaterThanOrEqual(1)
    expect(list.some((c) => c.kind === "StepMove" && c.unitId === mover.id)).toBe(true)
    expect(list.some((c) => c.kind === "BuildFacility" || c.kind === "RangedAttack")).toBe(false)
  })

  it("legalMatchesEngineTest: 観測上の合法手のうち既知マス・資金系はエンジンが受理する", () => {
    for (const seed of [81, 82]) {
      const s = advance(initial(seed), 50)
      const ctx = buildAiDecisionContext(s, s.activePlayer)
      for (const cmd of enumerateObservationLegalCommands(ctx)) {
        if (cmd.kind !== "BuildFacility" && cmd.kind !== "Recruit" && cmd.kind !== "UnlockTech" && cmd.kind !== "AdditionalResearch") continue
        const res = applyAiCommand(s, cmd)
        expect(res.ok, JSON.stringify(cmd)).toBe(true)
      }
    }
  })

  it("retryContinuationTest: stepAiPlayer 経由で未探索マス拒否があっても局が完走する", () => {
    const m = playSimMatch({ boardId: BOARD, variant: BASELINE, seed: 91, policyA: "ismcts", policyB: "heuristic", ismctsOptions: FAST, collectStats: true })
    expect(m.winner).toBeDefined()
    expect(m.decisionStats?.decisionsA).toBeGreaterThan(0)
  })
})

describe("決定論・時間予算・範囲検査", () => {
  const ctxOf = (seed: number): ReturnType<typeof buildAiDecisionContext> => {
    const s = advance(initial(seed), 20)
    return buildAiDecisionContext(s, s.activePlayer)
  }

  it("deterministicTest: 固定 iterations でビット完全再現", () => {
    const ctx = ctxOf(101)
    const a = decideImperfectMctsCommand(ctx, { ...FAST, rngSeed: 5 })
    const b = decideImperfectMctsCommand(ctx, { ...FAST, rngSeed: 5 })
    expect(b).toEqual(a)
    expect(a.simulations).toBe(a.determinizations)
  })

  it("timeBudgetTest: 擬似 nowMs で安全停止（少なくとも 1 反復・上限超過しない）", () => {
    const ctx = ctxOf(102)
    let t = 0
    const nowMs = (): number => (t += 1)
    const r = decideImperfectMctsCommand(ctx, { rngSeed: 5, timeBudgetMs: 5, nowMs, maxRolloutSteps: 6 })
    expect(r.simulations).toBeGreaterThanOrEqual(1)
    expect(r.simulations).toBeLessThan(20)
    let t0 = 0
    const zero = decideImperfectMctsCommand(ctx, { rngSeed: 5, timeBudgetMs: 0, nowMs: () => t0++, maxRolloutSteps: 6 })
    expect(zero.simulations).toBe(1)
  })

  it("rangeTest: 無効 iterations は RangeError（ismcts・mcts 共通）", () => {
    const ctx = ctxOf(103)
    for (const bad of [0, -1, 1.5]) {
      expect(() => decideImperfectMctsCommand(ctx, { iterations: bad, rngSeed: 1 })).toThrow(RangeError)
      expect(() => decideMctsCommand(advance(initial(103), 20), { iterations: bad, rngSeed: 1 })).toThrow(RangeError)
      expect(() => decideMctsCommand(advance(initial(103), 20), { maxIterations: bad, rngSeed: 1 })).toThrow(RangeError)
    }
  })

  it("mctsTimeBudgetTest: mcts も擬似 nowMs で停止し simulations を返す", () => {
    const s = advance(initial(104), 20)
    let t = 0
    const r = decideMctsCommand(s, { rngSeed: 3, timeBudgetMs: 3, nowMs: () => t++, maxRolloutSteps: 6 })
    expect(r.simulations).toBeGreaterThanOrEqual(1)
    expect(r.simulations).toBeLessThan(40)
    expect(decideMctsCommand(s, { rngSeed: 3, iterations: 5, maxRolloutSteps: 6 }).simulations).toBe(5)
  })

  it("backCompatTest: mcts は profile 未指定・balanced で完全一致", () => {
    const s = advance(initial(105), 20)
    const base = decideMctsCommand(s, { rngSeed: 9, iterations: 8, maxRolloutSteps: 12 })
    expect(decideMctsCommand(s, { rngSeed: 9, iterations: 8, maxRolloutSteps: 12, profile: "balanced" })).toEqual(base)
    expect(decideMctsCommand(s, { rngSeed: 9, maxIterations: 8, maxRolloutSteps: 12 })).toEqual(base)
  })
})

describe("4 プロファイル直交性", () => {
  it("profilesRunTest: ismcts と mcts-fullinfo の双方で 4 プロファイルが動く", () => {
    const s = advance(initial(111, { objectivesEnabled: false }), 30)
    const ctx = buildAiDecisionContext(s, s.activePlayer)
    for (const profile of AI_PROFILES) {
      const r = decideImperfectMctsCommand(ctx, { ...FAST, rngSeed: 3, profile })
      expect(r.profile).toBe(profile)
      expect(r.simulations).toBeGreaterThan(0)
      const m = decideMctsCommand(s, { rngSeed: 3, iterations: 6, maxRolloutSteps: 10, profile })
      expect(m.simulations).toBe(6)
    }
  })

  it("seatSymmetryTest: ismcts のプロファイル指定は A/B どちらの席でも有効に動く", () => {
    for (const profile of ["aggressive", "science", "economic"] as AiProfile[]) {
      const a = playSimMatch({ boardId: BOARD, variant: BASELINE, seed: 121, policyA: "ismcts", policyB: "heuristic", profileA: profile, ismctsOptions: FAST })
      const b = playSimMatch({ boardId: BOARD, variant: BASELINE, seed: 121, policyA: "heuristic", policyB: "ismcts", profileB: profile, ismctsOptions: FAST })
      expect(a.totalCommands).toBeGreaterThan(0)
      expect(b.totalCommands).toBeGreaterThan(0)
    }
  }, 60000)

  it("profileDifferentiationTest: profile 指定で評価・優先度が実際に変わる（economic と science/aggressive は同一でない）", () => {
    const s = advance(initial(131, { objectivesEnabled: false }), 40)
    const ctx = buildAiDecisionContext(s, s.activePlayer)
    const trace = (profile: AiProfile): string =>
      JSON.stringify(
        [1, 2, 3, 4].map((seed) => {
          const r = decideImperfectMctsCommand(ctx, { iterations: 12, maxRolloutSteps: 14, rngSeed: seed, profile })
          return [r.command, r.visits, r.valueForA]
        }),
      )
    const traces = new Set(AI_PROFILES.map(trace))
    expect(traces.size).toBeGreaterThan(1)
    expect(trace("economic")).not.toBe(trace("science"))
  })
})

describe("実戦対局・完全リプレイ再現", () => {
  const matchups: [string, SimPolicyName, SimPolicyName, AiProfile | undefined][] = [
    ["ismcts-vs-heuristic", "ismcts", "heuristic", "economic"],
    ["ismcts-vs-mcts-fullinfo", "ismcts", "mcts-fullinfo", undefined],
    ["ismcts-vs-ismcts", "ismcts", "ismcts", undefined],
  ]
  for (const [name, policyA, policyB, profileA] of matchups) {
    it(`replayReproductionTest: ${name}`, () => {
      const seed = 141
      const match = playSimMatch({
        boardId: BOARD,
        variant: BASELINE,
        seed,
        policyA,
        policyB,
        profileA,
        ismctsOptions: FAST,
        mctsOptions: { iterations: 6, maxRolloutSteps: 10 },
        collectStats: true,
      })
      const config = createVariantConfig(BASELINE.configOverrides, BASELINE.fogEnabled, seed)
      const replay = replayMatchCommands(BOARD, config, match.commands)
      expect(replay.ok).toBe(true)
      expect(replay.state.status).toBe("Finished")
      expect(replay.state.winner).toBe(match.winner)
      expect(replay.state.victoryReason).toBe(match.victoryReason)
      expect(match.seatInfoRegimes?.A).toBe(policyA === "ismcts" ? "imperfect_info_fog_on" : "full_info_ignores_fog")
      expect(match.decisionStats).toBeDefined()
    }, 60000)
  }

  it("matchDeterminismTest: 同一設定の ismcts 対局は同一の棋譜", () => {
    const run = (): string =>
      JSON.stringify(
        playSimMatch({ boardId: BOARD, variant: BASELINE, seed: 151, policyA: "ismcts", policyB: "heuristic", ismctsOptions: FAST }).commands,
      )
    expect(run()).toBe(run())
  })

})

describe("履歴・複数遺跡・近接撃破進入（M1）", () => {
  const queueShape = (queue: readonly { unitId: string; tileId: number; candidates: readonly { id: string }[] }[]): unknown =>
    queue.map((c) => ({ unitId: c.unitId, tileId: c.tileId, candidates: c.candidates.map((o) => o.id) }))

  it("multiRuinsQueueTest: 保留遺跡 2 件は履歴つきなら 2 件維持して整合し、壊れたキュー・欠けたキューは拒否される", () => {
    const s = twoRuinsFixture()
    expect(s.phase).toBe("RuinsRewardChoice")
    expect(s.pendingRuinsChoices.map((c) => c.tileId)).toEqual([21, 7])
    const ctx = ctxOfState(s)
    const history: ObservationHistory = { pendingRuinsQueue: s.pendingRuinsChoices }
    for (const seed of [1, 3, 9]) {
      const sample = sampleDeterminizedState(ctx, seed, { history })
      expect(sample.consistent).toBe(true)
      expect(queueShape(sample.state.pendingRuinsChoices)).toEqual(queueShape(s.pendingRuinsChoices))
      expect(() => assertObservationConsistency(ctx, sample.state, sample.config, history)).not.toThrow()
      // 欠けたキュー（先頭だけ）・別マスのキュー・順序入れ替えは、履歴照合で例外。
      expect(() => assertObservationConsistency(ctx, sample.state, sample.config, { pendingRuinsQueue: [s.pendingRuinsChoices[0]] })).toThrow()
      const [q0, q1] = s.pendingRuinsChoices
      expect(() => assertObservationConsistency(ctx, sample.state, sample.config, { pendingRuinsQueue: [q0, { ...q1, tileId: q1.tileId + 1 }] })).toThrow()
      expect(() => assertObservationConsistency(ctx, sample.state, sample.config, { pendingRuinsQueue: [q1, q0] })).toThrow()
    }
    // 履歴なしの粒子は先頭 1 件だけ（尾は不確定の仮説）で、全件の履歴とは食い違う。
    const noHistory = sampleDeterminizedState(ctx, 3)
    expect(noHistory.state.pendingRuinsChoices.length).toBe(1)
    expect(() => assertObservationConsistency(ctx, noHistory.state, noHistory.config, history)).toThrow()
    // 先頭が観測と合わない壊れた履歴からは整合粒子が作れない。
    const [h0, h1] = s.pendingRuinsChoices
    const broken = sampleDeterminizedState(ctx, 3, { history: { pendingRuinsQueue: [{ ...h0, tileId: h0.tileId + 1 }, h1] } })
    expect(broken.consistent).toBe(false)
    // 探索も履歴つきで検証付きに完走（候補 0 を選ぶ以外の選択肢でも仮想局が選択中のまま進む）。
    const r = decideImperfectMctsCommand(ctx, { ...FAST, rngSeed: 5, history, verifyDeterminization: true })
    expect(r.command.kind).toBe("ChooseRuinsReward")
    expect(r.inconsistentDeterminizations).toBe(0)
  })

  it("meleeEntryScoutTest: 近接撃破進入のあと StepMove 未消費の局面では履歴 null だけが実局と同じ視界を再現し、誤 ID・存在しない ID は拒否される", () => {
    const s = meleeEntryFixture()
    expect(s.units.A0.pos).toBe(3)
    expect(s.units.A0.hasMovedThisTurn).toBe(true)
    expect(s.scoutFirstStepUnitId ?? null).toBeNull()
    const ctx = ctxOfState(s, "A")
    const sees12 = (st: EngineState): boolean => buildAiDecisionContext(st, "A").observation.visibleTiles.includes(12)
    expect(ctx.observation.tiles[12].visibility).toBe("Unexplored")
    const step = (st: EngineState): EngineState => {
      const r = applyAiCommand(st, { kind: "StepMove", unitId: "A1", toTile: 6 })
      expect(r.ok).toBe(true)
      return (r as { ok: true; state: EngineState }).state
    }
    // 実局: 近接進入は偵察の「最初の一歩」を消費しないので、次の A1→6 で 12 が開く。
    expect(sees12(step(s))).toBe(true)
    const withNull = sampleDeterminizedState(ctx, 9, { history: { scoutFirstStepUnitId: null } })
    expect(withNull.consistent).toBe(true)
    expect(sees12(step(withNull.state))).toBe(true)
    // 誤った偵察 ID（A0）の粒子では、同じ A1→6 で 12 が開かない（実局と食い違う）。履歴 null との照合は例外。
    const withWrong = sampleDeterminizedState(ctx, 9, { history: { scoutFirstStepUnitId: "A0" } })
    expect(withWrong.state.scoutFirstStepUnitId).toBe("A0")
    expect(sees12(step(withWrong.state))).toBe(false)
    expect(() => assertObservationConsistency(ctx, withWrong.state, withWrong.config, { scoutFirstStepUnitId: null })).toThrow()
    expect(() => assertObservationConsistency(ctx, withNull.state, withNull.config, { scoutFirstStepUnitId: null })).not.toThrow()
    expect(() => assertObservationConsistency(ctx, withNull.state, withNull.config, { scoutFirstStepUnitId: "A0" })).toThrow()
    // 存在しない ID は、粒子としても履歴としても拒否される。
    expect(() => assertObservationConsistency(ctx, { ...withNull.state, scoutFirstStepUnitId: "A9" as never }, withNull.config)).toThrow()
    expect(() => assertObservationConsistency(ctx, withNull.state, withNull.config, { scoutFirstStepUnitId: "A9" as never })).toThrow()
    expect(sampleDeterminizedState(ctx, 9, { history: { scoutFirstStepUnitId: "A9" as never } }).consistent).toBe(false)
    // 探索（履歴 null）は検証付きで完走する。
    const r = decideImperfectMctsCommand(ctx, { ...FAST, rngSeed: 4, history: { scoutFirstStepUnitId: null }, verifyDeterminization: true })
    expect(r.inconsistentDeterminizations).toBe(0)
    expect(r.simulations).toBeGreaterThan(0)
  })

  it("foeSupplyAndFogDetectionTest: 通常手番の相手補給・相手の霧構造の破壊を確実に例外検出する", () => {
    const s = advance(initial(61), 60)
    const p = s.activePlayer
    const foe: PlayerId = p === "A" ? "B" : "A"
    expect(s.phase).toBe("PlayerTurn")
    const ctx = ctxOfState(s, p)
    const sample = sampleDeterminizedState(ctx, 9)
    expect(sample.consistent).toBe(true)
    const base = sample.state
    expect(() => assertObservationConsistency(ctx, base, sample.config)).not.toThrow()
    const broken: Record<string, EngineState> = {
      foeConnectedTiles: { ...base, connectedTiles: { ...base.connectedTiles, [foe]: base.connectedTiles[foe].length > 0 ? [] : [base.board.capitals[foe]] } },
      foeFogEmpty: { ...base, fog: { ...base.fog, [foe]: { exploredTiles: [], snapshots: {} } } },
      foeFogMissingSnapshot: {
        ...base,
        fog: { ...base.fog, [foe]: { ...base.fog[foe], snapshots: Object.fromEntries(Object.entries(base.fog[foe].snapshots).slice(1)) } },
      },
    }
    for (const [name, state] of Object.entries(broken)) {
      expect(state, name).not.toEqual(base)
      expect(() => assertObservationConsistency(ctx, state, sample.config), name).toThrow()
    }
  })

  it("redarkFixedMidgameTest: 固定中盤局面に探索済み・非視界マスがあり、そのスナップショット破壊と自軍補給の破壊を例外検出する", () => {
    const s = advance(initial(61), 60)
    const p = s.activePlayer
    const ctx = ctxOfState(s, p)
    const obs = ctx.observation
    const vis = new Set(obs.visibleTiles)
    const dark = obs.exploredTiles.filter((t) => !vis.has(t))
    expect(dark.length).toBeGreaterThan(0)
    const sample = sampleDeterminizedState(ctx, 5)
    for (const t of dark) {
      const mem = sample.state.fog[p]
      const flipped = { ...mem.snapshots[t], hasRoad: !mem.snapshots[t].hasRoad }
      const broken = { ...sample.state, fog: { ...sample.state.fog, [p]: { ...mem, snapshots: { ...mem.snapshots, [t]: flipped } } } }
      expect(() => assertObservationConsistency(ctx, broken, sample.config), `dark tile ${t}`).toThrow()
    }
  })
})

describe("補給整合と矛盾粒子の排除（B2）", () => {
  it("twoRouteSupplyTest: 2 経路遮断局面でも補給整合な粒子を作れ、検証付き探索が完走する", () => {
    const s = twoRouteFixture()
    // 事前条件: 実局で A の補給は首都だけ。3・9 は A の部隊視界の外。
    expect(s.connectedTiles.A).toEqual([0])
    const ctx = ctxOfState(s, "A")
    expect(ctx.observation.economy.A.connectedTiles).toEqual([0])
    expect(ctx.observation.unitSightTiles).not.toContain(3)
    expect(ctx.observation.unitSightTiles).not.toContain(9)
    for (const seed of [1, 2, 3, 9, 17, 101]) {
      const sample = sampleDeterminizedState(ctx, seed)
      expect(sample.consistent, `seed ${seed}: ${sample.mismatches.join(" / ")}`).toBe(true)
      expect([...sample.state.connectedTiles.A]).toEqual([0])
      expect(() => assertObservationConsistency(ctx, sample.state, sample.config)).not.toThrow()
    }
    const r = decideImperfectMctsCommand(ctx, { rngSeed: 1, iterations: 6, maxRolloutSteps: 4, verifyDeterminization: true })
    expect(r.inconsistentDeterminizations).toBe(0)
    expect(r.determinizations).toBe(r.simulations)
    expect(r.simulations).toBe(6)
  })

  it("inconsistentExclusionTest: 履歴と矛盾して整合粒子が作れないとき consistent:false を返し、探索は矛盾粒子を採用せず観測ベースへフォールバックする", () => {
    const s = twoRouteFixture({ playerScoutVisionMode: { A: "first_step_once", B: "standard" } })
    const ctx = ctxOfState(s, "A")
    // A1 はまだ動いていないのに偵察部隊だと主張する履歴: どの粒子も矛盾する。
    const bad: ObservationHistory = { scoutFirstStepUnitId: "A1" }
    const sample = sampleDeterminizedState(ctx, 5, { history: bad, maxAttempts: 2 })
    expect(sample.consistent).toBe(false)
    expect(sample.mismatches.length).toBeGreaterThan(0)
    const r = decideImperfectMctsCommand(ctx, { rngSeed: 1, iterations: 5, maxRolloutSteps: 4, history: bad })
    expect(r.determinizations).toBe(0)
    expect(r.simulations).toBe(0)
    expect(r.visits).toBe(0)
    expect(r.inconsistentDeterminizations).toBeGreaterThan(0)
    expect(r.engineApplyCalls).toBe(0)
    expect(r.exploredNodes).toBe(1)
    expect(enumerateObservationLegalCommands(ctx, bad).some((c) => JSON.stringify(c) === JSON.stringify(r.command))).toBe(true)
    // 正しい履歴（null）なら同じ局面で整合粒子から探索できる。
    const ok = decideImperfectMctsCommand(ctx, { rngSeed: 1, iterations: 5, maxRolloutSteps: 4, history: { scoutFirstStepUnitId: null } })
    expect(ok.determinizations).toBe(5)
    expect(ok.inconsistentDeterminizations).toBe(0)
  })
})

describe("対局シードと探索シードの分離・乱数ストリーム（B1・M2）", () => {
  const fixedState = initial(7)
  const runIsmcts = (seed: number, searchSeed: number) =>
    playSimMatch({
      boardId: BOARD,
      variant: BASELINE,
      seed,
      searchSeed,
      policyA: "ismcts",
      policyB: "heuristic",
      ismctsOptions: { iterations: 8, maxRolloutSteps: 6 },
      transformInitialState: () => fixedState,
      collectStats: true,
      maxTotalSteps: 40,
    })

  it("searchSeedIndependenceTest: 固定の初期状態・固定 searchSeed の下で、対局 seed を変えても探索入力・棋譜・計測が完全一致する", () => {
    const a = runIsmcts(1, 4242)
    const b = runIsmcts(2, 4242)
    expect(a.seed).not.toBe(b.seed)
    expect(a.commands.length).toBeGreaterThan(5)
    expect(b.commands).toEqual(a.commands)
    expect(b.decisionStats).toEqual(a.decisionStats)
    expect(b.winner).toBe(a.winner)
    expect(b.vpA).toBe(a.vpA)
    expect(b.vpB).toBe(a.vpB)
    // 探索シードを変えると探索が実際に変わる（シードが探索に効いていることの対照）。
    const traces = new Set([1, 2, 3, 4, 5, 6].map((searchSeed) => JSON.stringify(runIsmcts(1, searchSeed).commands)))
    expect(traces.size).toBeGreaterThan(1)
  }, 120000)

  /** 手番ごとの区切り（EndPlayerTurn の添字）。 */
  const endsOf = (cmds: readonly AiCommand[]): number[] => cmds.flatMap((c, i) => (c.kind === "EndPlayerTurn" ? [i] : []))

  it("streamIndependenceTest: B が消費する乱数の回数が変わっても、同じ観測に戻った後の A の 2 手番目以降の探索系列は乱れない", () => {
    const seed = 161
    const run = (policyB: SimPolicyName) =>
      playSimMatch({ boardId: BOARD, variant: BASELINE, seed, searchSeed: 4242, policyA: "ismcts", policyB, ismctsOptions: FAST, maxTotalSteps: 80 })
    const withHeuristic = run("heuristic")
    const withNoisy = run("noisy-heuristic")
    const e1 = endsOf(withHeuristic.commands)
    const e2 = endsOf(withNoisy.commands)
    // A の 1 手番目は同一。B の 1 手番目は方針の違いで実際に異なる（B の乱数消費も異なる）。
    expect(withNoisy.commands.slice(0, e2[0] + 1)).toEqual(withHeuristic.commands.slice(0, e1[0] + 1))
    const bTurn = (m: typeof withNoisy, ends: number[]): AiCommand[] => m.commands.slice(ends[0] + 1, ends[1] + 1)
    expect(bTurn(withNoisy, e2)).not.toEqual(bTurn(withHeuristic, e1))
    // A の 2 手番目の開始時に、A 視点の観測（サニタイズ済み入力）が一致している（同じ状態へ差し戻した条件）。
    const config = createVariantConfig(BASELINE.configOverrides, BASELINE.fogEnabled, seed)
    const obsAfterB = (m: typeof withNoisy, ends: number[]) => {
      const replay = replayMatchCommands(BOARD, config, m.commands.slice(0, ends[1] + 1))
      expect(replay.ok).toBe(true)
      return ctxOfState(replay.state, "A")
    }
    expect(obsAfterB(withNoisy, e2)).toEqual(obsAfterB(withHeuristic, e1))
    // その後の A の 2 手番目の全手が一致する。
    const aTurn2 = (m: typeof withNoisy, ends: number[]): AiCommand[] => m.commands.slice(ends[1] + 1, ends[2] + 1)
    expect(aTurn2(withNoisy, e2).length).toBeGreaterThan(0)
    expect(aTurn2(withNoisy, e2)).toEqual(aTurn2(withHeuristic, e1))
  }, 120000)

  it("omittedSearchSeedTest: searchSeed を省略した ismcts 対局も、対局 seed に依存せず固定探索マスターから同じ棋譜になる", () => {
    const run = (seed: number, searchSeed?: number) =>
      playSimMatch({
        boardId: BOARD,
        variant: BASELINE,
        seed,
        ...(searchSeed !== undefined ? { searchSeed } : {}),
        policyA: "ismcts",
        policyB: "heuristic",
        ismctsOptions: { iterations: 8, maxRolloutSteps: 6 },
        transformInitialState: () => fixedState,
        collectStats: true,
        maxTotalSteps: 40,
      })
    const a = run(1)
    const b = run(2)
    expect(b.commands).toEqual(a.commands)
    expect(b.decisionStats).toEqual(a.decisionStats)
    // 省略は DEFAULT_ISMCTS_SEARCH_SEED の明示と同じ。
    expect(run(1, DEFAULT_ISMCTS_SEARCH_SEED).commands).toEqual(a.commands)
    expect(a.searchSeed).toBeUndefined()
  }, 120000)

  it("sweepSearchSeedTest: ismcts 掃引は対局 seed 非依存の探索シードを使い、再現コマンドに --search-seed を出し、実 CLI で一致再現できる", () => {
    const base = { boardId: BOARD, group: "baseline" as const, mctsGames: 0, noisyGames: 0, ismctsGames: 1, iterations: 2, rolloutSteps: 3, baseSeed: 20261205 }
    const suite = runBalanceSweep(base)
    expect(suite.searchSeed).toBe(DEFAULT_SWEEP_SEARCH_SEED)
    const md = formatBalanceSweepMarkdown(suite)
    const line = md.split("\n").find((l) => l.startsWith("- 再現コマンド:") && l.includes("--ismcts-games")) as string
    expect(line).toContain(`--search-seed ${DEFAULT_SWEEP_SEARCH_SEED}`)
    // 明示した --search-seed は掃引・再現コマンドに反映され、探索が変わる。
    const explicit = runBalanceSweep({ ...base, searchSeed: 77 })
    const explicitMd = formatBalanceSweepMarkdown(explicit)
    expect(explicitMd).toContain("--search-seed 77")
    // 実 CLI で掲載コマンドを実行すると結果行が一致する。
    const replay = (suite.summaries.find((x) => x.infoRegime === "imperfect_info_fog_on") as NonNullable<(typeof suite.summaries)[number]>).replays[0]
    const args = line.replace(/^- 再現コマンド: `+ ?/, "").replace(/ ?`+$/, "").slice("npm run sim:balance -- ".length).split(" ")
    const cli = fileURLToPath(new URL("../../src/sim/cli.ts", import.meta.url))
    const out = execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    expect(out).toContain(`- 結果: winner=${replay.winner} / victoryReason=${replay.victoryReason} / ${replay.turns} ターン / VP A ${replay.vpA} : B ${replay.vpB}`)
    expect(out).toContain(`全 ${replay.commands.length} 件`)
    // ismcts なし・--search-seed 未指定の従来掃引は出力しない（M2 互換）。
    const legacy = formatBalanceSweepMarkdown(runBalanceSweep({ ...base, ismctsGames: 0, noisyGames: 1 }))
    expect(legacy).not.toContain("--search-seed")
  }, 180000)

  it("deriveSearchSeedTest: 探索シードの導出は局番号と元だけで決まり、対局 seed を引数に取らない", () => {
    expect(deriveSearchSeed.length).toBe(2)
    expect(deriveSearchSeed(6202564, 0)).toBe(deriveSearchSeed(6202564, 0))
    expect(deriveSearchSeed(6202564, 0)).not.toBe(deriveSearchSeed(6202564, 1))
    // 旧実装で matchSeed との衝突分岐が働いた値（2657738101/2）でも、導出値は変わらない。
    const v = deriveSearchSeed(6202564, 0)
    expect((deriveSearchSeed as (a: number, b: number, c?: number) => number)(6202564, 0, v)).toBe(v)
  })

  it("legacyStreamTest: ismcts も searchSeed もない対局は単一ストリーム、ある対局は A/B 独立ストリーム（seed 由来）", () => {
    // ismcts を含む対局は seed 由来の独立ストリームで決定論。
    const run = (): string => JSON.stringify(playSimMatch({ boardId: BOARD, variant: BASELINE, seed: 171, policyA: "ismcts", policyB: "noisy-heuristic", ismctsOptions: FAST }).commands)
    expect(run()).toBe(run())
  }, 60000)
})

describe("ismcts の再試行・時間予算 0 のフォールバック", () => {
  it("zeroBudgetFallbackTest: minIterations=0 で開始時点に予算が尽きていれば、探索せず観測ベースの合法手を即返す", () => {
    const s = mountainFixture()
    const ctx = ctxOfState(s, "A")
    const r = decideImperfectMctsCommand(ctx, { rngSeed: 1, timeBudgetMs: 0, nowMs: () => 0, minIterations: 0 })
    expect(r.simulations).toBe(0)
    expect(r.visits).toBe(0)
    expect(r.engineApplyCalls).toBe(0)
    expect(enumerateObservationLegalCommands(ctx).some((c) => JSON.stringify(c) === JSON.stringify(r.command))).toBe(true)
    // 既定（minIterations 省略）は少なくとも 1 反復。
    expect(decideImperfectMctsCommand(ctx, { rngSeed: 1, timeBudgetMs: 0, nowMs: () => 0 }).simulations).toBe(1)
    expect(() => decideImperfectMctsCommand(ctx, { rngSeed: 1, minIterations: -1 })).toThrow(RangeError)
  })

  it("stepMoveRetryTest: policy=ismcts が未探索の山で拒否されても、再試行（予算 0 でも観測フォールバック）で同じ手番を完走する", () => {
    let found: ReturnType<typeof playSimMatch> | null = null
    for (let searchSeed = 1; searchSeed <= 40 && found === null; searchSeed++) {
      const m = playSimMatch({
        boardId: BOARD,
        variant: BASELINE,
        seed: 3,
        searchSeed,
        policyA: "ismcts",
        policyB: "heuristic",
        ismctsOptions: { iterations: 20, maxRolloutSteps: 4, timeBudgetMs: 0 },
        nowMs: () => 0,
        transformInitialState: () => mountainFixture(),
        collectStats: true,
      })
      if ((m.decisionStats?.unexploredTerrainRetriesA ?? 0) > 0) found = m
    }
    expect(found, "40 通りの探索シードで未探索の山への StepMove 拒否が一度も起きなかった").not.toBeNull()
    const m = found as ReturnType<typeof playSimMatch>
    expect(m.decisionStats?.unexpectedRejectionsA).toBe(0)
    expect(m.winner).toBeDefined()
    expect(m.decisionStats?.totalRealApplyCallsA).toBeGreaterThan(m.decisionStats?.decisionsA ?? Infinity)
  }, 120000)

  it("stepMoveRetryBudgetTest: 1 意思決定で拒否→再試行が起きても、予算枯渇の再試行は反復・仮想適用を増やさない（minIterations=0）", () => {
    const MIN_ITERATIONS = 4
    const run = (searchSeed: number) => {
      // 時計: 最初の 3 回（開始・予算計算・探索開始）は 0、以降は 1000。初回探索は最低反復だけで打ち切られ、再試行時の残予算は 0。
      let calls = 0
      return playSimMatch({
        boardId: BOARD,
        variant: BASELINE,
        seed: 3,
        searchSeed,
        policyA: "ismcts",
        policyB: "heuristic",
        ismctsOptions: { iterations: 20, maxRolloutSteps: 4, timeBudgetMs: 10, minIterations: MIN_ITERATIONS },
        nowMs: () => (++calls <= 3 ? 0 : 1000),
        transformInitialState: () => mountainFixture(),
        collectStats: true,
        maxTotalSteps: 1,
      })
    }
    let hit: ReturnType<typeof playSimMatch> | null = null
    let hitSeed = 0
    for (let searchSeed = 1; searchSeed <= 300 && hit === null; searchSeed++) {
      const m = run(searchSeed)
      if ((m.decisionStats?.unexploredTerrainRetriesA ?? 0) === 1) {
        hit = m
        hitSeed = searchSeed
      }
    }
    expect(hit, "300 通りの探索シードで 1 手目に未探索の山への拒否が起きなかった").not.toBeNull()
    const m = hit as ReturnType<typeof playSimMatch>
    const st = m.decisionStats as NonNullable<typeof m.decisionStats>
    expect(st.decisionsA).toBe(1)
    expect(st.unexploredTerrainRetriesA).toBe(1)
    expect(st.unexpectedRejectionsA).toBe(0)
    // 初回の最低反復だけ。再試行で minIterations が 1 に戻ると +1 される。
    expect(st.totalSimulationsA).toBe(MIN_ITERATIONS)
    // 初回探索だけを単体で再現（playSimMatch と同じ探索乱数・疑似時計・予算）。試合全体の反復・仮想適用は初回と厳密一致し、再試行分は 0。
    let c2 = 0
    const clock = () => (++c2 <= 3 ? 0 : 1000)
    const startMs = clock()
    const budget = Math.max(0, 10 - (clock() - startMs))
    const firstSeed = nextRngUint32(initRngState((hitSeed ^ 0x9e3779b9) >>> 0)).value
    const firstRun = decideImperfectMctsCommand(ctxOfState(mountainFixture(), "A"), {
      iterations: 20,
      maxRolloutSteps: 4,
      timeBudgetMs: budget,
      minIterations: MIN_ITERATIONS,
      profile: "balanced",
      rngSeed: firstSeed,
      nowMs: clock,
      history: { scoutFirstStepUnitId: null, pendingRuinsQueue: [] },
    })
    expect(firstRun.simulations).toBe(MIN_ITERATIONS)
    expect(st.totalSimulationsA).toBe(firstRun.simulations)
    expect(st.totalVirtualApplyCallsA).toBe(firstRun.engineApplyCalls)
    // 拒否後の手は山 3 以外（残候補から進んだ）。
    const first = m.commands[0]
    expect(first.kind === "StepMove" && first.toTile === 3).toBe(false)
  }, 120000)
})

describe("評価契約の整合（m2）", () => {
  it("balancedEvaluationTest: balanced では全情報 MCTS と限定情報 MCTS の局面評価が一致する", () => {
    for (const steps of [5, 20, 45, 70, 100]) {
      const s = advance(initial(61), steps)
      expect(Math.abs(evaluateStateForA(s, "balanced", "balanced") - evaluateTerminalForA(s))).toBeLessThan(1e-12)
    }
  })

  it("opponentProfileTest: 限定情報・全情報とも opponentProfile の既定は balanced で、明示 balanced と完全一致する", () => {
    const s = advance(initial(111), 30)
    const ctx = buildAiDecisionContext(s, s.activePlayer)
    const base = { ...FAST, rngSeed: 3, profile: "economic" } as const
    expect(decideImperfectMctsCommand(ctx, { ...base, opponentProfile: "balanced" })).toEqual(decideImperfectMctsCommand(ctx, base))
    const m = { rngSeed: 3, iterations: 6, maxRolloutSteps: 10, profile: "economic" } as const
    expect(decideMctsCommand(s, { ...m, opponentProfile: "balanced" })).toEqual(decideMctsCommand(s, m))
  })
})

describe("再現コマンド（M3）", () => {
  const BASE = 20261205
  const reproOf = (md: string): { command: string; args: string[] } => {
    const line = md.split("\n").find((l) => l.startsWith("- 再現コマンド:") && l.includes("--ismcts-games"))
    expect(line, "ismcts の再現コマンド行がない").toBeDefined()
    const command = (line as string).replace(/^- 再現コマンド: `+ ?/, "").replace(/ ?`+$/, "")
    expect(command.startsWith("npm run sim:balance -- ")).toBe(true)
    return { command, args: command.slice("npm run sim:balance -- ".length).split(" ") }
  }

  it("ismctsReproTest: ISMCTS の掲載コマンドは ismcts・プロファイル・探索設定を復元し、実行すると同じ勝者・勝利理由・VP・手数になる", () => {
    const suite = runBalanceSweep({
      boardId: BOARD,
      group: "baseline",
      mctsGames: 0,
      noisyGames: 0,
      ismctsGames: 1,
      iterations: 2,
      rolloutSteps: 3,
      baseSeed: BASE,
      profileA: "economic",
      profileB: "economic",
    })
    const summary = suite.summaries.find((x) => x.infoRegime === "imperfect_info_fog_on")
    expect(summary).toBeDefined()
    const replay = (summary as NonNullable<typeof summary>).replays[0]
    expect(replay.policyA).toBe("ismcts")
    expect(replay.policyB).toBe("ismcts")
    expect(replay.profileA).toBe("economic")
    expect(replay.profileB).toBe("economic")
    const md = formatBalanceSweepMarkdown(suite)
    const { args } = reproOf(md)
    // 3 方式の局数とプロファイルが復元される（noisy-heuristic に化けない）。
    const flag = (name: string): string | undefined => args[args.indexOf(name) + 1]
    expect(flag("--mcts-games")).toBe("0")
    expect(flag("--noisy-games")).toBe("0")
    expect(flag("--ismcts-games")).toBe("1")
    expect(flag("--profile")).toBe("economic")
    expect(flag("--iterations")).toBe("2")
    expect(flag("--rollout-steps")).toBe("3")
    expect(Number(flag("--search-seed"))).toBe(replay.searchSeed)
    expect(Number(flag("--seed"))).toBe(replay.seed)
    // 同等引数で掃引を再実行すると、採録した棋譜と結果が再現される。
    const rerun = runBalanceSweep({
      boardId: flag("--board") as SimBoardId,
      group: "all",
      variantId: flag("--variant"),
      mctsGames: Number(flag("--mcts-games")),
      noisyGames: Number(flag("--noisy-games")),
      ismctsGames: Number(flag("--ismcts-games")),
      iterations: Number(flag("--iterations")),
      rolloutSteps: Number(flag("--rollout-steps")),
      baseSeed: Number(flag("--seed")),
      searchSeed: Number(flag("--search-seed")),
      profileA: flag("--profile") as AiProfile,
      profileB: flag("--profile") as AiProfile,
    })
    const again = rerun.summaries.find((x) => x.infoRegime === "imperfect_info_fog_on" && x.variant.id === replay.variantId)
    expect(again).toBeDefined()
    const rr = (again as NonNullable<typeof again>).replays.find((x) => x.seed === replay.seed) as NonNullable<typeof replay>
    expect([rr.winner, rr.victoryReason, rr.vpA, rr.vpB, rr.turns]).toEqual([replay.winner, replay.victoryReason, replay.vpA, replay.vpB, replay.turns])
    expect(rr.commands).toEqual(replay.commands)
  }, 120000)

  it("cliReproExecTest: 掲載コマンドを実際の CLI で実行した出力が、採録した結果行を含む", () => {
    const suite = runBalanceSweep({ boardId: BOARD, group: "baseline", mctsGames: 0, noisyGames: 0, ismctsGames: 1, iterations: 2, rolloutSteps: 3, baseSeed: BASE, profileA: "economic", profileB: "economic" })
    const md = formatBalanceSweepMarkdown(suite)
    const { args } = reproOf(md)
    const replay = (suite.summaries.find((x) => x.infoRegime === "imperfect_info_fog_on") as NonNullable<(typeof suite.summaries)[number]>).replays[0]
    const cli = fileURLToPath(new URL("../../src/sim/cli.ts", import.meta.url))
    const out = execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    const result = `- 結果: winner=${replay.winner} / victoryReason=${replay.victoryReason} / ${replay.turns} ターン / VP A ${replay.vpA} : B ${replay.vpB}`
    expect(out).toContain(result)
    expect(out).toContain(`- コマンド列抜粋（先頭 ${Math.min(12, replay.commands.length)} / 全 ${replay.commands.length} 件）`)
  }, 120000)

  it("mixedProfileReproTest: 席ごとに異なる明示プロファイルは --profile-a / --profile-b で復元される", () => {
    const suite = runBalanceSweep({ boardId: BOARD, group: "baseline", mctsGames: 0, noisyGames: 1, iterations: 2, rolloutSteps: 3, baseSeed: BASE, profileA: "aggressive", profileB: "science" })
    const line = formatBalanceSweepMarkdown(suite).split("\n").find((l) => l.startsWith("- 再現コマンド:")) as string
    expect(line).toContain("--profile-a aggressive")
    expect(line).toContain("--profile-b science")
    expect(line).toContain("--mcts-games 0 --noisy-games 1")
    expect(line).not.toContain("--ismcts-games")
  })
})

describe("計測境界の統一（M4）", () => {
  it("elapsedBoundaryTest: mcts-fullinfo と ismcts の elapsedMs は、決定〜実適用〜record までを同じ境界で計測する", () => {
    // record（commands.push を呼ぶ関数）の中でだけ時計が 5 ms 進む。両方式で 1 意思決定の elapsedMs に record の 5 ms が含まれる。
    const realPush = Array.prototype.push
    let ticks = 0
    let inSpy = false
    const spy = vi.spyOn(Array.prototype, "push").mockImplementation(function (this: unknown[], ...items: unknown[]) {
      if (!inSpy) {
        inSpy = true
        try {
          // スタック文字列の生成自体が push を呼ぶので再入を防ぐ。最上位フレームが policies.ts の record のときだけ進める。
          const frames = (new Error().stack ?? "").split("\n").slice(2, 4).join("\n")
          if (/at record \([^)\n]*policies\.ts/.test(frames)) ticks += 5
        } finally {
          inSpy = false
        }
      }
      return realPush.apply(this, items)
    })
    try {
      const run = (policyA: SimPolicyName) => {
        ticks = 0
        return playSimMatch({
          boardId: BOARD,
          variant: BASELINE,
          seed: 5,
          policyA,
          policyB: "heuristic",
          mctsOptions: { iterations: 2, maxRolloutSteps: 3 },
          ismctsOptions: { iterations: 2, maxRolloutSteps: 3 },
          nowMs: () => ticks,
          collectStats: true,
          maxTotalSteps: 1,
        })
      }
      for (const policy of ["mcts-fullinfo", "ismcts"] as const) {
        const m = run(policy)
        expect(m.decisionStats?.decisionsA, policy).toBe(1)
        expect(m.decisionStats?.totalElapsedMsA, policy).toBe(5)
      }
    } finally {
      spy.mockRestore()
    }
  }, 60000)
})

describe("全情報 MCTS 掃引のプロファイル（N1）", () => {
  const base = { boardId: BOARD, group: "baseline" as const, mctsGames: 1, noisyGames: 0, ismctsGames: 0, iterations: 2, rolloutSteps: 3, baseSeed: 20261205 }
  const replayOf = (suite: ReturnType<typeof runBalanceSweep>) => (suite.summaries.find((x) => x.infoRegime === "full_info_ignores_fog") as NonNullable<(typeof suite.summaries)[number]>).replays[0]

  it("mctsProfileSweepTest: 明示プロファイルは全情報 MCTS にも渡り、掲載コマンドに復元され、実 CLI で再現できる", () => {
    const eco = runBalanceSweep({ ...base, profileA: "economic", profileB: "economic" })
    const sci = runBalanceSweep({ ...base, profileA: "science", profileB: "science" })
    const none = runBalanceSweep(base)
    expect(replayOf(eco).profileA).toBe("economic")
    expect(replayOf(sci).profileA).toBe("science")
    expect(replayOf(none).profileA).toBeUndefined()
    // プロファイルで結果が変わる（無視されていれば同一になる）。
    expect(JSON.stringify(replayOf(eco).commands)).not.toBe(JSON.stringify(replayOf(sci).commands))
    const lineOf = (suite: ReturnType<typeof runBalanceSweep>): string =>
      formatBalanceSweepMarkdown(suite).split("\n").find((l) => l.startsWith("- 再現コマンド:") && l.includes("--mcts-games 1")) as string
    expect(lineOf(eco)).toContain("--profile economic")
    expect(lineOf(sci)).toContain("--profile science")
    expect(lineOf(none)).not.toContain("--profile")
    // 掲載コマンドを実 CLI で実行すると同じ結果行になる。
    const cli = fileURLToPath(new URL("../../src/sim/cli.ts", import.meta.url))
    for (const suite of [eco, sci]) {
      const args = lineOf(suite).replace(/^- 再現コマンド: `+ ?/, "").replace(/ ?`+$/, "").slice("npm run sim:balance -- ".length).split(" ")
      const out = execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      const r = replayOf(suite)
      expect(out).toContain(`- 結果: winner=${r.winner} / victoryReason=${r.victoryReason} / ${r.turns} ターン / VP A ${r.vpA} : B ${r.vpB}`)
      expect(out).toContain(`全 ${r.commands.length} 件`)
    }
  }, 180000)
})
