// M5a-T02a: ハイブリッド霧（3段階可視性・再暗転スナップショット・1歩外の敵視認・経済秘匿・決着時全公開・イベントフィルタ）の TS コア。
// 根拠: formal/f6_hybrid_fog.qnt（f6_types の visibleFromMaps・unitSightOf・observationOf、f6_machine の fogInit・fogSync）、
// docs/decisions/decision-log.md §10（M5a-02〜M5a-06）、docs/handoffs/tasks/M5a-T02a-core-observation-fog.md。
// 盤面は 7×7（grid7x7_hex）。A は 2・3・9 を領有し A0@3・A1@2、B は 37・44・45 を領有し B0@45・B1@44。
//   A の初期視界 = {2,3,9} とその隣接 = {1,2,3,4,8,9,10,16,17}。0・7・14 は A から未探索、45（B 首都）は探索済み。
import { describe, expect, it } from "vitest"
import {
  computeUnitSightTiles,
  computeVisibleTiles,
  createInitialState,
  endPlayerTurn,
  attackUnit,
  isEventObservableBy,
  projectEventForViewer,
  projectEventsForPlayer,
  projectObservation,
  rangedAttackUnit,
  stepUnit,
  unlockTech,
} from "../../src/core/engine.ts"
import type { EngineState, PlayerObservation, TileVisibility } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { createInitialFogState, snapshotOfTile, syncFogState, TILE_VISIBILITIES } from "../../src/core/observation.ts"
import {
  DEFAULT_RULE_CONFIG,
  M3_RULE_CONFIG,
  M4A_RULE_CONFIG,
  M4B_RULE_CONFIG,
  M5A_RULE_CONFIG,
  M5C_RULE_CONFIG,
  M8_RULE_CONFIG,
  M9_RULE_CONFIG,
  M10_RULE_CONFIG,
  M15_RULE_CONFIG,
  M16_RULE_CONFIG,
  createRuleConfig,
} from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { PlayerId, TileId, TileState } from "../../src/core/types.ts"
import { craftB, ok } from "./helpers/m4b-craft.ts"

// M5a の霧の検査は M5A_RULE_CONFIG 基準（遺跡の選択なし）で行う。遺跡の選択フェーズの霧秘匿は core-m5c-*.test.ts で検査する。
const init = (overrides: Partial<RuleConfig> = {}): EngineState =>
  createInitialState("grid7x7_hex", createRuleConfig({ ...M5A_RULE_CONFIG, ...overrides }))

/** 書き換えた状態の霧を、書き換え後の盤面・部隊で同期し直す（エンジンの毎操作後の同期と同じ）。 */
const synced = (s: EngineState): EngineState => ({
  ...s,
  fog: syncFogState(s.fog, s.board, s.tiles, s.units, s.status, s.config),
})

const vis = (o: PlayerObservation, t: TileId): TileVisibility => o.tiles[t].visibility
const range = (n: number): TileId[] => Array.from({ length: n }, (_, i) => i)

/** タイルを書き換える（凍結しない）。 */
function patchTile(s: EngineState, id: TileId, patch: Partial<TileState>): EngineState {
  return { ...s, tiles: { ...s.tiles, [id]: { ...s.tiles[id], ...patch } } }
}

describe("M5a-T02a: fogEnabled と M4B_RULE_CONFIG（M5a-06）", () => {
  it("fogConfigPresetTest: DEFAULT・M5A は霧あり、M4B・M4A・M3 は霧なしで、M5A は M4B に fogEnabled だけを重ねた値（DEFAULT は M5A に遺跡の選択を重ねた値、M5c-02）", () => {
    expect(DEFAULT_RULE_CONFIG.fogEnabled).toBe(true)
    expect(M4B_RULE_CONFIG.fogEnabled).toBe(false)
    expect(M4A_RULE_CONFIG.fogEnabled).toBe(false)
    expect(M3_RULE_CONFIG.fogEnabled).toBe(false)
    expect({ ...M4B_RULE_CONFIG, fogEnabled: true, ruinsChoiceEnabled: false, ruinsCandidateCount: 1 }).toEqual(M5A_RULE_CONFIG)
    expect({ ...M5A_RULE_CONFIG, ruinsChoiceEnabled: true }).toEqual(M5C_RULE_CONFIG)
    expect(DEFAULT_RULE_CONFIG).toBe(M16_RULE_CONFIG)
    expect(M9_RULE_CONFIG.fogEnabled).toBe(true)
    expect(M8_RULE_CONFIG.fogEnabled).toBe(true)
    expect(Object.isFrozen(M4B_RULE_CONFIG)).toBe(true)
    expect(M4B_RULE_CONFIG.techEnabled).toBe(true)
    expect(M4B_RULE_CONFIG.vpPerTech).toBe(5)
  })

  it("fogConfigValidationTest: createRuleConfig は fogEnabled を既定 true で持ち、真偽値以外は RangeError", () => {
    expect(createRuleConfig().fogEnabled).toBe(true)
    expect(createRuleConfig({ fogEnabled: false }).fogEnabled).toBe(false)
    expect(() => createRuleConfig({ fogEnabled: 1 as unknown as boolean })).toThrow(RangeError)
    expect(() => createRuleConfig({ fogEnabled: "yes" as unknown as boolean })).toThrow(RangeError)
  })
})

describe("M5a-T02a: 初期状態の霧（M5a-03・M5a-04）", () => {
  it("initialVisibilityTest: 自領と未移動部隊の周囲1マスが Visible、相手首都は Explored、遠方は Unexplored", () => {
    const s = init()
    expect(computeVisibleTiles(s.board, s.tiles, s.units, s.status, s.config, "A")).toEqual([1, 2, 3, 4, 8, 9, 10, 16, 17])
    const o = projectObservation(s, "A")
    expect(o.viewer).toBe("A")
    expect(o.fogEnabled).toBe(true)
    expect(o.visibleTiles).toEqual([1, 2, 3, 4, 8, 9, 10, 16, 17])
    expect(o.exploredTiles).toEqual([1, 2, 3, 4, 8, 9, 10, 16, 17, 45])
    expect(vis(o, 3)).toBe("Visible")
    expect(vis(o, 45)).toBe("Explored")
    expect(o.tiles[45].capitalOf).toBe("B")
    expect(o.tiles[45].terrain).toBe("Land")
    expect(o.tiles[45].snapshot).toEqual(snapshotOfTile(s.tiles[45]))
    for (const t of [0, 7, 14, 44, 37]) expect(vis(o, t), String(t)).toBe("Unexplored")
  })

  it("unexploredHidesEverythingTest: Unexplored のマスは地形・特徴・首都・スナップショットを一切返さない", () => {
    const o = projectObservation(init(), "A")
    for (const tile of Object.values(o.tiles)) {
      if (tile.visibility !== "Unexplored") continue
      expect(tile).toEqual({ id: tile.id, visibility: "Unexplored", terrain: null, feature: null, capitalOf: null, snapshot: null })
    }
    expect(TILE_VISIBILITIES).toEqual(["Unexplored", "Explored", "Visible"])
  })

  it("initialFogStateTest: 両勢力の探索済みは視界と両首都の和で、スナップショットは探索済みのマスだけ", () => {
    const s = init()
    const fog = createInitialFogState(s.board, s.tiles, s.units, s.status, s.config)
    expect(fog).toEqual(s.fog)
    expect(fog.B.exploredTiles).toEqual([3, 30, 31, 36, 37, 38, 43, 44, 45, 46])
    expect(Object.keys(fog.A.snapshots).map(Number).sort((a, b) => a - b)).toEqual(fog.A.exploredTiles)
    expect(Object.isFrozen(s.fog)).toBe(true)
    expect(Object.isFrozen(s.fog.A.exploredTiles)).toBe(true)
    expect(Object.isFrozen(s.fog.A.snapshots[3].facilities)).toBe(true)
  })

  it("initialEnemyUnitsHiddenTest: 開始時の相手部隊は1歩外の外なので観測に載らず、相手首都を起点にした視認もしない", () => {
    const o = projectObservation(init(), "A")
    expect(Object.keys(o.units).sort()).toEqual(["A0", "A1"])
    expect(o.unitSightTiles).not.toContain(44)
    expect(o.unitSightTiles).not.toContain(45)
  })
})

describe("M5a-T02a: 通過と到着の差（M5a-03 / W6-01）", () => {
  it("passDoesNotRevealNeighborsTest: 移動中は通過マス自身だけ Visible、周囲1マスは Unexplored のまま", () => {
    let s = init()
    s = ok(stepUnit(s, "A1", 8)).state
    s = ok(stepUnit(s, "A1", 7)).state
    expect(s.units.A1.hasMovedThisTurn).toBe(true)
    const o = projectObservation(s, "A")
    expect(vis(o, 7)).toBe("Visible")
    expect(vis(o, 0)).toBe("Unexplored")
    expect(vis(o, 14)).toBe("Unexplored")
    expect(s.fog.A.exploredTiles).toContain(7)
    expect(s.fog.A.exploredTiles).not.toContain(14)
  })

  it("endTurnRevealsArrivalNeighborsTest: 手番終了で最終滞在マスの周囲1マスが開き、スナップショットが記録される", () => {
    let s = init()
    s = ok(stepUnit(s, "A1", 8)).state
    s = ok(stepUnit(s, "A1", 7)).state
    s = ok(endPlayerTurn(s)).state
    expect(s.units.A1.hasMovedThisTurn).toBe(false)
    const o = projectObservation(s, "A")
    for (const t of [0, 1, 7, 8, 14, 15]) expect(vis(o, t), String(t)).toBe("Visible")
    expect(s.fog.A.exploredTiles).toContain(14)
    expect(s.fog.A.snapshots[14]).toEqual(snapshotOfTile(s.tiles[14]))
  })

  it("oneStepStopVsTwoStepPassTest: 1歩で止まると 8 の周囲が開き、8 を通過して 7 へ行くと 8 の周囲は開かず 7 の周囲が開く", () => {
    const stop = ok(endPlayerTurn(ok(stepUnit(init(), "A1", 8)).state)).state
    const pass = ok(endPlayerTurn(ok(stepUnit(ok(stepUnit(init(), "A1", 8)).state, "A1", 7)).state)).state
    expect(stop.fog.A.exploredTiles).toContain(7)
    expect(stop.fog.A.exploredTiles).not.toContain(14)
    expect(pass.fog.A.exploredTiles).toContain(14)
    expect(pass.fog.A.exploredTiles).toContain(0)
  })
})

describe("M5a-T02a: 再暗転スナップショット（M5a-02 / W6-02）", () => {
  it("redarkKeepsStaleSnapshotTest: 視界外の敵の占領・建設・通行増は再接近まで Explored に出ず、再接近で最新へ同期する", () => {
    // A1 を 7 に止めて手番を終えると 14 が Visible になる。
    let s = ok(endPlayerTurn(ok(stepUnit(ok(stepUnit(init(), "A1", 8)).state, "A1", 7)).state)).state
    const before = s.fog.A.snapshots[14]
    expect(before.owner).toBeNull()
    // A1 を 2 に戻し（7 は A 領のまま残るが 14 は 7 の隣なので、7 を手放させて視界から外す）、14 を B が占領・建設・通行増。
    s = craftB(s, { units: { A1: { pos: 2 } }, owners: { 7: null } })
    s = patchTile(s, 14, { owner: "B", facilities: ["Economic"], traffic: 3, hasRoad: true })
    s = synced(s)
    const dark = projectObservation(s, "A")
    expect(vis(dark, 14)).toBe("Explored")
    expect(dark.tiles[14].snapshot).toEqual(before)
    expect(dark.tiles[14].terrain).toBe("Land")
    expect(dark.tiles[14].feature).toBe("Forest")
    // 再接近（A1 を 7 に未移動で置く）。
    s = synced(craftB(s, { units: { A1: { pos: 7 } } }))
    const lit = projectObservation(s, "A")
    expect(vis(lit, 14)).toBe("Visible")
    expect(lit.tiles[14].snapshot).toEqual({
      owner: "B",
      traffic: 3,
      hasRoad: true,
      harvestedThisTurn: false,
      ruinsExplored: false,
      facilities: ["Economic"],
    })
    expect(s.fog.A.snapshots[14]).toEqual(lit.tiles[14].snapshot)
  })

  it("capitalSnapshotStaleTest: 相手首都への視界外の建設は、探索済みスナップショットへ漏れない", () => {
    let s = init()
    const initialSnap = s.fog.A.snapshots[45]
    s = synced(patchTile(s, 45, { facilities: ["Defense"] }))
    expect(projectObservation(s, "A").tiles[45].snapshot).toEqual(initialSnap)
    expect(projectObservation(s, "B").tiles[45].snapshot?.facilities).toEqual(["Defense"])
  })

  it("syncFogMonotoneTest: 同期で探索済みは減らず、視界内のスナップショットは真の値", () => {
    const s0 = init()
    const s1 = synced(craftB(s0, { units: { A1: { pos: 7 } } }))
    for (const t of s0.fog.A.exploredTiles) expect(s1.fog.A.exploredTiles).toContain(t)
    for (const t of computeVisibleTiles(s1.board, s1.tiles, s1.units, s1.status, s1.config, "A")) {
      expect(s1.fog.A.snapshots[t]).toEqual(snapshotOfTile(s1.tiles[t]))
    }
  })
})

describe("M5a-T02a: 1歩外の敵視認と長距離攻撃（M5a-03 / W6-03）", () => {
  it("enemyOnUnexploredSeenTest: 未探索マスの上の1歩外の敵は位置・HP だけ見え、タイルは秘匿され、離脱で消える", () => {
    let s = synced(craftB(init(), { units: { B1: { pos: 0 } } }))
    const o = projectObservation(s, "A")
    expect(o.unitSightTiles).toContain(0)
    expect(vis(o, 0)).toBe("Unexplored")
    expect(o.tiles[0].terrain).toBeNull()
    expect(o.units.B1).toEqual({ id: "B1", owner: "B", pos: 0, hp: s.units.B1.hp, newlyRecruited: null })
    s = synced(craftB(s, { units: { B1: { pos: 14 } } }))
    const gone = projectObservation(s, "A")
    expect(gone.unitSightTiles).not.toContain(14)
    expect(Object.hasOwn(gone.units, "B1")).toBe(false)
  })

  it("unitSightIsNeighborhoodTest: unitSightTiles は visibleTiles とその隣接の和（昇順）", () => {
    const s = init()
    const v = computeVisibleTiles(s.board, s.tiles, s.units, s.status, s.config, "A")
    const sight = computeUnitSightTiles(s.board.graph, v)
    const expected = [...new Set([...v, ...v.flatMap((t) => s.board.graph.neighbors(t))])].sort((a, b) => a - b)
    expect(sight).toEqual(expected)
  })

  it("rangedTargetsWithinSightTest: 歩く前の部隊の距離2のマスは常に unitSightTiles に入る", () => {
    for (const pos of [2, 7, 12, 20, 28, 36]) {
      const s = synced(craftB(init(), { units: { A1: { pos } } }))
      const o = projectObservation(s, "A")
      for (const t of s.board.graph.tilesAtDistanceTwo(pos)) expect(o.unitSightTiles, `${pos}->${t}`).toContain(t)
    }
  })
})

describe("M5a-T02a: 経済の秘匿と決着時の全公開（M5a-05 / W6-04・W6-05）", () => {
  it("economyHiddenWhilePlayingTest: 進行中は相手の資金・科学・接続・遺跡数・VP を秘匿し、自軍は公開", () => {
    const s = craftB(init(), { treasury: { B: 30 }, science: { B: 7 } })
    const o = projectObservation(s, "A")
    expect(o.economy.A).toEqual({
      shown: true,
      treasury: s.treasury.A,
      science: s.science.A,
      connectedTiles: s.connectedTiles.A,
      exploredRuinsCount: 0,
    })
    expect(o.economy.B).toEqual({ shown: false, treasury: null, science: null, connectedTiles: [], exploredRuinsCount: null })
    expect(o.vpBreakdown).toBeNull()
    expect(o.techs).toEqual(s.techs)
    expect(o.defeatedEnemyCount).toEqual(s.defeatedEnemyCount)
  })

  it("scienceVictoryRevealsAllTest: 科学勝利で決着した瞬間、全マス Visible・両経済・VP・全部隊を公開する", () => {
    const base = craftB(init(), { techs: { A: ["Combat", "Navigation"] }, science: { A: 50, B: 9 } })
    const s = ok(unlockTech(base, "Medieval")).state
    expect(s.status).toBe("Finished")
    expect(s.victoryReason).toBe("ScienceVictory")
    const o = projectObservation(s, "A")
    expect(o.visibleTiles).toEqual(range(49))
    for (const t of range(49)) expect(vis(o, t)).toBe("Visible")
    expect(o.economy.B.shown).toBe(true)
    expect(o.economy.B.science).toBe(9)
    expect(o.vpBreakdown).toEqual(s.vpBreakdown)
    expect(Object.keys(o.units).sort()).toEqual(["A0", "A1", "B0", "B1"])
    expect(s.fog.A.exploredTiles).toEqual(range(49))
    expect(s.fog.B.snapshots[3]).toEqual(snapshotOfTile(s.tiles[3]))
  })

  it("capitalFallRevealsAllTest: 首都陥落で決着した瞬間も全公開する", () => {
    const base = craftB(init(), { units: { A0: { pos: 45 }, B0: { pos: 36 } } })
    const s = ok(endPlayerTurn(base)).state
    expect(s.status).toBe("Finished")
    expect(s.victoryReason).toBe("CapitalFall")
    const o = projectObservation(s, "B")
    for (const t of range(49)) expect(vis(o, t)).toBe("Visible")
    expect(o.economy.A.shown).toBe(true)
    expect(o.vpBreakdown).not.toBeNull()
  })

  it("enemyTurnSlotsHiddenTest: 霧ありの進行中、相手手番の行動枠（資金から決まる）は秘匿し、自手番は公開", () => {
    const s = init()
    expect(projectObservation(s, "A").maxSlotsThisTurn).toBe(s.maxSlotsThisTurn)
    expect(projectObservation(s, "A").remainingSlots).toBe(s.remainingSlots)
    expect(projectObservation(s, "B").maxSlotsThisTurn).toBeNull()
    expect(projectObservation(s, "B").remainingSlots).toBeNull()
    expect(projectObservation(s, "God").maxSlotsThisTurn).toBe(s.maxSlotsThisTurn)
  })
})

// 霧ありの進行中の勢力視点の公開イベント列（可視イベントだけから 0 始まりの seq。M14-A1-M1）。
const publicSeq = (events: readonly GameEvent[]): GameEvent[] => events.map((e, i) => ({ ...e, seq: i }))
const withoutSeq = (e: GameEvent): Omit<GameEvent, "seq"> => {
  const { seq: _seq, ...rest } = e
  return rest
}

describe("M5a-T02a: イベントフィルタ（M5a-05）", () => {
  const ev = <E extends GameEvent>(e: E): E => e

  it("hiddenEnemyMoveFilteredTest: 視界外の敵の移動は相手視点から隠れ、自軍視点と God には残る", () => {
    const before = synced(craftB(ok(endPlayerTurn(init())).state, {}))
    const r = ok(stepUnit(before, "B1", 43))
    expect(before.activePlayer).toBe("B")
    expect(projectEventsForPlayer(r.events, "A", before, r.state)).toEqual([])
    // M14-A1-M1: 霧ありの進行中の勢力視点は、可視イベントだけから 0 始まりの seq を付け直す。God は元の seq のまま。
    expect(r.events[0].seq).toBeGreaterThan(0)
    expect(projectEventsForPlayer(r.events, "B", before, r.state)).toEqual(publicSeq(r.events))
    expect(projectEventsForPlayer(r.events, "God", before, r.state)).toEqual(r.events)
  })

  it("visibleEnemyMoveShownTest: 移動先が観測側の視界内なら敵の移動は見える", () => {
    const before = craftB(ok(endPlayerTurn(init())).state, { units: { B1: { pos: 16 } } })
    const r = ok(stepUnit(synced(before), "B1", 17))
    const stepped = r.events.filter((e) => e.kind === "UnitStepped")
    expect(stepped).toHaveLength(1)
    const forA = projectEventsForPlayer(r.events, "A", synced(before), r.state)
    expect(forA.map((e) => e.seq)).toEqual(forA.map((_, i) => i))
    expect(forA.map(withoutSeq)).toContainEqual(withoutSeq(stepped[0]))
  })

  it("economyEventsHiddenTest: 相手の経済収支・追加研究・不発・建設・徴兵・遺跡探索は相手視点で false、公開イベントは true", () => {
    const s = init()
    const base = { seq: 0, turn: 1 }
    const hidden: GameEvent[] = [
      ev({ ...base, kind: "StableProductionCollected", player: "B", connectedCount: 1, enclaveCount: 0, connectedTileIds: [45], enclaveTileIds: [], totalAmount: 2, newTreasury: 2 }),
      ev({ ...base, kind: "FirstArrivalIncomeGranted", player: "B", tileId: 3, unitId: "B0", amount: 1, newTreasury: 3 }),
      ev({ ...base, kind: "AdditionalResearchCompleted", player: "B", cost: 4, scienceGained: 4, isFumble: false, newTreasury: 1, newScience: 5 }),
      ev({ ...base, kind: "RecruitMisfired", player: "B", treasuryBonus: 2, scienceBonus: 2, newTreasury: 4, newScience: 4 }),
      ev({ ...base, kind: "FacilityBuilt", player: "B", tileId: 3, unitId: "B0", facility: "Economic", cost: 6, newTreasury: 0 }),
      ev({ ...base, kind: "UnitRecruited", player: "B", unitId: "B2", tileId: 45, cost: 8, newTreasury: 0 }),
      ev({ ...base, kind: "RuinsExplored", player: "B", tileId: 7, unitId: "B1", treasuryBonus: 4, scienceBonus: 4, newTreasury: 4, newScience: 4 }),
      ev({ ...base, kind: "TechUnlocked", player: "B", tech: "Combat", cost: 6, newScience: 0, capitalDefenseGranted: true }),
      ev({ ...base, kind: "RoadBuilt", tileId: 44, newTraffic: 2 }),
      ev({ ...base, kind: "TilesCapturedAtTurnEnd", player: "B", tileId: 36, unitId: "B1", previousOwner: null, captured: false }),
    ]
    for (const e of hidden) expect(isEventObservableBy(e, "A", s, s), e.kind).toBe(false)
    for (const e of hidden) expect(isEventObservableBy(e, "B", s, s), e.kind).toBe(true)
    for (const e of hidden) expect(isEventObservableBy(e, "God", s, s), e.kind).toBe(true)
    const shown: GameEvent[] = [
      ev({ ...base, kind: "PlayerTurnEnded", player: "B" }),
      ev({ ...base, kind: "TurnAdvanced", nextTurn: 2, nextPlayer: "A" }),
      ev({ ...base, kind: "TechSpread", player: "B", tech: "Combat", firstUnlockedTurn: 1, capitalDefenseGranted: false }),
      ev({ ...base, kind: "RoadBuilt", tileId: 9, newTraffic: 2 }),
      ev({ ...base, kind: "TilesCapturedAtTurnEnd", player: "B", tileId: 9, unitId: "B1", previousOwner: "A", captured: true }),
    ]
    for (const e of shown) expect(isEventObservableBy(e, "A", s, s), e.kind).toBe(true)
  })

  it("noFogShowsAllEventsTest: 霧なし（M4B_RULE_CONFIG）では相手のイベントもすべて見える", () => {
    const s = createInitialState("grid7x7_hex", M4B_RULE_CONFIG)
    const e = ev({ seq: 0, turn: 1, kind: "AdditionalResearchCompleted", player: "B", cost: 4, scienceGained: 4, isFumble: false, newTreasury: 1, newScience: 5 })
    expect(isEventObservableBy(e, "A", s, s)).toBe(true)
  })

  it("noLeakInShownEventsTest: 相手視点に残したイベントは、視界外の敵位置・相手の秘匿経済の数値を含まない", () => {
    let s = init()
    const all: { e: GameEvent; before: EngineState; after: EngineState }[] = []
    const play = (st: EngineState, f: (st: EngineState) => ReturnType<typeof stepUnit>): EngineState => {
      const r = ok(f(st))
      for (const e of r.events) all.push({ e, before: st, after: r.state })
      return r.state
    }
    s = play(s, (st) => stepUnit(st, "A1", 8))
    s = play(s, endPlayerTurn)
    s = play(s, (st) => stepUnit(st, "B1", 43))
    s = play(s, (st) => stepUnit(st, "B1", 36))
    s = play(s, endPlayerTurn)
    for (const { e, before, after } of all) {
      if (!isEventObservableBy(e, "A", before, after)) continue
      const owner = "player" in e ? e.player : "owner" in e ? e.owner : null
      if (owner !== "B") continue
      expect(e.kind, JSON.stringify(e)).not.toMatch(/Production|FirstArrival|Research|Misfired|Recruited|Ruins|FacilityBuilt/)
      if (e.kind === "UnitStepped") {
        const sight = computeVisibleTiles(after.board, after.tiles, after.units, after.status, after.config, "A")
        expect(sight).toContain(e.to)
      }
    }
  })
})

describe("M5a-T02a: 霧なし（M4B_RULE_CONFIG）と God 視点", () => {
  it("noFogAllVisibleTest: fogEnabled = false では進行中でも全マス Visible・相手の経済と全部隊を公開", () => {
    const s = createInitialState("grid7x7_hex", M4B_RULE_CONFIG)
    for (const p of ["A", "B"] as const satisfies readonly PlayerId[]) {
      const o = projectObservation(s, p)
      expect(o.fogEnabled).toBe(false)
      expect(o.visibleTiles).toEqual(range(49))
      expect(o.exploredTiles).toEqual(range(49))
      for (const t of range(49)) expect(vis(o, t)).toBe("Visible")
      expect(Object.keys(o.units).sort()).toEqual(["A0", "A1", "B0", "B1"])
      expect(o.economy.A.shown && o.economy.B.shown).toBe(true)
    }
    expect(s.fog.A.exploredTiles).toEqual(range(49))
  })

  it("godViewTest: God は霧ありでも全マス Visible・全部隊・全経済を見る", () => {
    const s = init()
    const o = projectObservation(s, "God")
    for (const t of range(49)) expect(vis(o, t)).toBe("Visible")
    expect(Object.keys(o.units).sort()).toEqual(["A0", "A1", "B0", "B1"])
    expect(o.economy.B.shown).toBe(true)
    expect(o.tiles[44].snapshot).toEqual(snapshotOfTile(s.tiles[44]))
  })

  it("fogFrozenAfterResolveTest: どの操作の後も fog は深く凍結され、入力の fog は書き換えない", () => {
    const s0 = init()
    const fogBefore = JSON.stringify(s0.fog)
    const s1 = ok(stepUnit(s0, "A1", 8)).state
    expect(JSON.stringify(s0.fog)).toBe(fogBefore)
    expect(Object.isFrozen(s1.fog)).toBe(true)
    expect(Object.isFrozen(s1.fog.A)).toBe(true)
    expect(Object.isFrozen(s1.fog.A.snapshots)).toBe(true)
    expect(Object.isFrozen(s1.fog.A.snapshots[8])).toBe(true)
  })
})

// M5a-T04-fix1: M5a-A01 の S01（視界外の敵の徴兵直後フラグ）・S03（視界外の戦闘補正内訳）の回帰。
describe("M5a-T04-fix1: 視界外の敵部隊の newlyRecruited 秘匿（S01）", () => {
  /** B の部隊の徴兵直後フラグだけを書き換える（位置・HP は同じ）。 */
  const withRecruitFlag = (s: EngineState, id: string, flag: boolean): EngineState => ({
    ...s,
    units: { ...s.units, [id]: { ...s.units[id], newlyRecruited: flag, mp: 0, actedThisTurn: flag } },
  })

  it("newlyRecruitedHiddenOnUnexploredTest: 未探索の1歩外の敵新兵は newlyRecruited が null で、真値を反転しても観測が完全一致する", () => {
    const base = synced(craftB(init(), { units: { B2: { pos: 0, hp: 4 } } }))
    const recruited = withRecruitFlag(base, "B2", true)
    const veteran = withRecruitFlag(base, "B2", false)
    const o = projectObservation(recruited, "A")
    expect(vis(o, 0)).toBe("Unexplored")
    expect(o.units.B2).toEqual({ id: "B2", owner: "B", pos: 0, hp: 4, newlyRecruited: null })
    expect(JSON.stringify(projectObservation(veteran, "A"))).toBe(JSON.stringify(o))
    // God と自軍（B）からは真値が見える。
    expect(projectObservation(recruited, "God").units.B2.newlyRecruited).toBe(true)
    expect(projectObservation(recruited, "B").units.B2.newlyRecruited).toBe(true)
  })

  it("newlyRecruitedHiddenOnExploredTest: 探索済み（記憶・視界外）の1歩外の敵新兵も newlyRecruited が null で、真値を反転しても観測が完全一致する", () => {
    let s = ok(endPlayerTurn(ok(stepUnit(ok(stepUnit(init(), "A1", 8)).state, "A1", 7)).state)).state
    s = ok(endPlayerTurn(s)).state
    s = synced(craftB(s, { units: { A1: { pos: 2 }, B2: { pos: 7, hp: 3 } }, owners: { 7: null } }))
    const recruited = withRecruitFlag(s, "B2", true)
    const o = projectObservation(recruited, "A")
    expect(vis(o, 7)).toBe("Explored")
    expect(o.units.B2).toEqual({ id: "B2", owner: "B", pos: 7, hp: 3, newlyRecruited: null })
    expect(JSON.stringify(projectObservation(withRecruitFlag(s, "B2", false), "A"))).toBe(JSON.stringify(o))
  })

  it("newlyRecruitedShownWhenVisibleTest: 視界内の敵・霧なし・決着後は newlyRecruited の真値を返す", () => {
    const visible = withRecruitFlag(synced(craftB(init(), { units: { B2: { pos: 9, hp: 4 } } })), "B2", true)
    expect(vis(projectObservation(visible, "A"), 9)).toBe("Visible")
    expect(projectObservation(visible, "A").units.B2.newlyRecruited).toBe(true)
    const noFog = withRecruitFlag(craftB(createInitialState("grid7x7_hex", M4B_RULE_CONFIG), { units: { B2: { pos: 0, hp: 4 } } }), "B2", true)
    expect(projectObservation(noFog, "A").units.B2.newlyRecruited).toBe(true)
    const finished: EngineState = { ...withRecruitFlag(synced(craftB(init(), { units: { B2: { pos: 0, hp: 4 } } })), "B2", true), status: "Finished" }
    expect(projectObservation(finished, "A").units.B2.newlyRecruited).toBe(true)
  })
})

describe("M5a-T04-fix1: 視界外との戦闘イベントの補正内訳の秘匿（S03）", () => {
  /** 7×7: A1@2 が戦闘を解禁済み。B1 は A から未探索の #0（距離2）にいる。#0 は森・防衛施設・B 領有。 */
  const rangedScene = (fortified: boolean): EngineState => {
    let s = craftB(init(), { techs: { A: ["Combat"] }, units: { B1: { pos: 0 } }, owners: fortified ? { 0: "B" } : {}, facilities: fortified ? { 0: ["Defense"] } : {} })
    if (fortified) s = patchTile(s, 0, { feature: "Forest" })
    return synced(s)
  }
  /** 7×7: A1 が #2→#8 と歩いた後、未探索の隣接 #7 にいる B1（森・防衛施設・B 領有）を近接攻撃する。 */
  const meleeScene = (): { before: EngineState; result: ReturnType<typeof ok> } => {
    let s = craftB(init(), { units: { B1: { pos: 7 } }, owners: { 7: "B" }, facilities: { 7: ["Defense"] } })
    s = synced(patchTile(s, 7, { feature: "Forest" }))
    const before = ok(stepUnit(s, "A1", 8)).state
    expect(vis(projectObservation(before, "A"), 7)).not.toBe("Visible")
    return { before, result: ok(attackUnit(before, "A1", 7)) }
  }
  const combatOf = (events: readonly GameEvent[]): GameEvent => {
    const found = events.find((e) => e.kind === "RangedCombatResolved" || e.kind === "MeleeCombatResolved")
    if (found === undefined) throw new Error("戦闘イベントがない")
    return found
  }

  it("rangedHiddenModifiersMaskedTest: 未探索の森・防衛施設への射撃は、A 視点で forestReduction・defenseReduction を 0 にし、与ダメ・反撃は保つ", () => {
    const before = rangedScene(true)
    expect(vis(projectObservation(before, "A"), 0)).toBe("Unexplored")
    const r = ok(rangedAttackUnit(before, "A1", 0))
    const truth = combatOf(r.events)
    if (truth.kind !== "RangedCombatResolved") throw new Error("射撃ではない")
    expect(truth.forestReduction + truth.defenseReduction).toBeGreaterThan(0)
    const masked = projectEventForViewer(truth, "A", before, r.state)
    expect(masked).toMatchObject({
      kind: "RangedCombatResolved",
      forestReduction: 0,
      defenseReduction: 0,
      attackerDamageDealt: truth.attackerDamageDealt,
      defenderCounterDamage: truth.defenderCounterDamage,
      attackerDied: truth.attackerDied,
      defenderDied: truth.defenderDied,
      hillBonus: truth.hillBonus,
    })
    const list = projectEventsForPlayer(r.events, "A", before, r.state)
    const fromList = combatOf(list)
    expect(fromList).toEqual({ ...masked, seq: list.indexOf(fromList) })
    // 入力のイベントは書き換えない。
    expect(truth.forestReduction + truth.defenseReduction).toBeGreaterThan(0)
  })

  it("rangedDefenderSeesOwnTileTest: 防衛側 B は自軍のマスの補正を真値で見て、視界外の射撃元の補正（丘・森・防衛施設）は 0 にする", () => {
    const before = rangedScene(true)
    const r = ok(rangedAttackUnit(before, "A1", 0))
    const truth = combatOf(r.events)
    if (truth.kind !== "RangedCombatResolved") throw new Error("射撃ではない")
    const forB = projectEventForViewer(truth, "B", before, r.state)
    expect(forB).toMatchObject({ forestReduction: truth.forestReduction, defenseReduction: truth.defenseReduction, hillBonus: 0, attackerForestReduction: 0, attackerDefenseReduction: 0 })
  })

  it("rangedHiddenTargetIndistinguishableTest: 平地・施設なしと森・防衛施設の標的で、A 視点の射撃イベントの補正項目が同じになる", () => {
    const pick = (fortified: boolean) => {
      const before = rangedScene(fortified)
      const r = ok(rangedAttackUnit(before, "A1", 0))
      const e = combatOf(projectEventsForPlayer(r.events, "A", before, r.state))
      if (e.kind !== "RangedCombatResolved") throw new Error("射撃ではない")
      return [e.hillBonus, e.forestReduction, e.defenseReduction]
    }
    expect(pick(true)).toEqual(pick(false))
  })

  it("meleeHiddenModifiersMaskedTest: 歩いた後の未探索の隣接マス（森・防衛施設）への近接攻撃は、A 視点で forestReduction・defenseReduction を 0 にする", () => {
    const { before, result } = meleeScene()
    const truth = combatOf(result.events)
    if (truth.kind !== "MeleeCombatResolved") throw new Error("近接ではない")
    expect((truth.forestReduction ?? 0) + (truth.defenseReduction ?? 0)).toBeGreaterThan(0)
    expect(truth.defenderDied).toBe(false)
    const masked = projectEventForViewer(truth, "A", before, result.state)
    expect(masked).toMatchObject({ forestReduction: 0, defenseReduction: 0, attackerDamageDealt: truth.attackerDamageDealt, defenderCounterDamage: truth.defenderCounterDamage })
    // 一覧 API は霧ありの進行中、可視イベントだけから 0 始まりの seq を付け直す（M14-A1-M1）。
    const list = projectEventsForPlayer(result.events, "A", before, result.state)
    const fromList = combatOf(list)
    expect(list.map((e) => e.seq)).toEqual(list.map((_, i) => i))
    expect(fromList).toEqual({ ...masked, seq: list.indexOf(fromList) })
  })

  it("combatModifiersRevealedForGodAndFinishedTest: God・決着後・霧なしは真の補正値を返す", () => {
    const before = rangedScene(true)
    const r = ok(rangedAttackUnit(before, "A1", 0))
    const truth = combatOf(r.events)
    expect(projectEventForViewer(truth, "God", before, r.state)).toBe(truth)
    expect(projectEventForViewer(truth, "A", before, { ...r.state, status: "Finished" })).toBe(truth)
    expect(combatOf(projectEventsForPlayer(r.events, "A", before, { ...r.state, status: "Finished" }))).toBe(truth)
    const noFog = (s: EngineState): EngineState => ({ ...s, config: createRuleConfig({ ...s.config, fogEnabled: false }) })
    expect(projectEventForViewer(truth, "A", noFog(before), noFog(r.state))).toBe(truth)
  })

  it("nonCombatEventsUnchangedTest: 戦闘以外のイベントは同じオブジェクトのまま返す", () => {
    const before = init()
    const r = ok(stepUnit(before, "A1", 8))
    for (const e of r.events) expect(projectEventForViewer(e, "A", before, r.state)).toBe(e)
    expect(projectEventsForPlayer(r.events, "A", before, r.state)).toEqual(publicSeq(r.events.filter((e) => isEventObservableBy(e, "A", before, r.state))))
  })
})
