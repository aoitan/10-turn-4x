// M5a-T02b: 7×7 ヘクス（grid7x7_hex）上のハイブリッド霧の実戦シナリオと設定の互換。
// 根拠: docs/decisions/decision-log.md §10（M5a-02〜M5a-06）、docs/handoffs/tasks/M5a-T02b-core-fog-tests.md。
// 初期配置: A は 2・3・9 を領有し A0@3・A1@2、B は 37・44・45 を領有し B0@45・B1@44。海は 10・22〜26・38、山は 15・19・29・33。
import { describe, expect, it } from "vitest"
import {
  additionalResearch,
  buildFacility,
  createInitialState,
  endPlayerTurn,
  getAvailableRangedTargets,
  projectEventsForPlayer,
  projectObservation,
  recruitUnit,
  stepUnit,
  unlockTech,
} from "../../src/core/engine.ts"
import type { EngineState, PlayerObservation, TileVisibility } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { syncFogState } from "../../src/core/observation.ts"
import { DEFAULT_RULE_CONFIG, M3_RULE_CONFIG, M4A_RULE_CONFIG, M4B_RULE_CONFIG, M5A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { TileId, TileState } from "../../src/core/types.ts"
import { craftB, ok } from "./helpers/m4b-craft.ts"

const init = (overrides: Partial<RuleConfig> = {}): EngineState =>
  createInitialState("grid7x7_hex", createRuleConfig({ ...M5A_RULE_CONFIG, ...overrides }))
const synced = (s: EngineState): EngineState => ({ ...s, fog: syncFogState(s.fog, s.board, s.tiles, s.units, s.status, s.config) })
const vis = (o: PlayerObservation, t: TileId): TileVisibility => o.tiles[t].visibility
const range = (n: number): TileId[] => Array.from({ length: n }, (_, i) => i)
const patchTile = (s: EngineState, id: TileId, patch: Partial<TileState>): EngineState => ({
  ...s,
  tiles: { ...s.tiles, [id]: { ...s.tiles[id], ...patch } },
})
const sorted = (xs: Iterable<TileId>): TileId[] => [...new Set(xs)].sort((a, b) => a - b)
const HIDDEN = { shown: false, treasury: null, science: null, connectedTiles: [], exploredRuinsCount: null }

describe("M5a-T02b: 初期視界と両首都の初期公開（M5a-04）", () => {
  it("m5aInitialViewTest: A は自領と周囲1マスが Visible、B 首都は Explored で駐留部隊は見えず、遠方は完全に Unexplored", () => {
    const s = init()
    const o = projectObservation(s, "A")
    for (const t of [2, 3, 9, 1, 4, 8, 10, 16, 17]) expect(vis(o, t), String(t)).toBe("Visible")
    expect(vis(o, 45)).toBe("Explored")
    expect(o.tiles[45].capitalOf).toBe("B")
    expect(o.tiles[45].snapshot?.owner).toBe("B")
    expect(o.tiles[45].snapshot?.facilities).toEqual([])
    expect(o.units.B0).toBeUndefined()
    expect(o.units.B1).toBeUndefined()
    for (const t of [0, 7, 14, 37, 44, 30, 48]) {
      expect(o.tiles[t], String(t)).toEqual({ id: t, visibility: "Unexplored", terrain: null, feature: null, capitalOf: null, snapshot: null })
    }
  })

  it("m5aSymmetricInitialViewTest: B 視点も対称で、A 首都 3 が Explored になり A 部隊は見えない", () => {
    const o = projectObservation(init(), "B")
    expect(vis(o, 3)).toBe("Explored")
    expect(vis(o, 45)).toBe("Visible")
    expect(o.units.A0).toBeUndefined()
    expect(o.units.A1).toBeUndefined()
  })
})

describe("M5a-T02b: 通過と到着の戦略差（M5a-03）", () => {
  it("m5aPassStepRevealsOnlyPassedTileTest: 1歩進んだ直後は通ったマス自身だけ Visible で、外隣は Unexplored のまま", () => {
    const s = ok(stepUnit(init(), "A1", 8)).state
    const o = projectObservation(s, "A")
    expect(vis(o, 8)).toBe("Visible")
    // A1 が離れた 2 の周囲は自領の 2 から Visible のまま。8 だけが隣接で新しく Explored になる。
    expect(vis(o, 7)).toBe("Unexplored")
    expect(vis(o, 15)).toBe("Unexplored")
    expect(o.tiles[7].terrain).toBeNull()
  })

  it("m5aStopOneStepVsPassTwoStepsTest: 1歩止めは 8 の周囲を、2歩通過は 7 の周囲だけを開き、通過した 8 の外隣は開かない", () => {
    const g = init().board.graph
    const stop = ok(endPlayerTurn(ok(stepUnit(init(), "A1", 8)).state)).state
    const pass = ok(endPlayerTurn(ok(stepUnit(ok(stepUnit(init(), "A1", 8)).state, "A1", 7)).state)).state
    const around8 = sorted([8, ...g.neighbors(8)])
    const around7 = sorted([7, ...g.neighbors(7)])
    const oStop = projectObservation(stop, "A")
    const oPass = projectObservation(pass, "A")
    for (const t of around8) expect(vis(oStop, t), `stop ${t}`).toBe("Visible")
    for (const t of around7) expect(vis(oPass, t), `pass ${t}`).toBe("Visible")
    // 1歩止めなら 7 の先の 0・14 は開かず、2歩通過なら開く。
    expect(vis(oStop, 14)).toBe("Unexplored")
    expect(vis(oStop, 0)).toBe("Unexplored")
    expect(pass.fog.A.exploredTiles).toContain(0)
    expect(stop.fog.A.exploredTiles).not.toContain(0)
    expect(vis(oPass, 14)).toBe("Visible")
  })

  it("m5aOneStepOutsideEnemyTest: 1歩止めなら 7 の先の敵を unitSight で視認でき、2歩通過で 8 に戻れない位置の敵は見えない", () => {
    const stop = ok(endPlayerTurn(ok(stepUnit(init(), "A1", 8)).state)).state
    // 手番は B。A 視点の観測を作るため、敵 B1 を 8 の周囲 1 マスの外隣（14）に置く。
    const withEnemy = synced(craftB(stop, { units: { B1: { pos: 14 } } }))
    const o = projectObservation(withEnemy, "A")
    expect(vis(o, 14)).toBe("Unexplored")
    expect(o.unitSightTiles).toContain(14)
    expect(o.units.B1).toMatchObject({ id: "B1", owner: "B", pos: 14, hp: withEnemy.units.B1.hp })
    expect(o.tiles[14].snapshot).toBeNull()
  })
})

describe("M5a-T02b: 再暗転スナップショットの情報漏洩ゼロ（D-10 / M5a-02）", () => {
  it("m5aRedarkCenterNoLeakTest: 中央付近を開いて退去した後、視界外の占領・建設・通行増は Explored に出ず、再接近で最新へ更新される", () => {
    const base = synced(craftB(init(), { units: { A1: { pos: 18 } } }))
    const open = projectObservation(base, "A")
    expect(vis(open, 18)).toBe("Visible")
    const old = open.tiles[18].snapshot
    expect(old?.owner).toBeNull()
    // A1 が 2 へ退去（領有はしていないので 18 は視界外へ）し、敵が 18 を占領・施設建設・通行増。
    let s = synced(craftB(base, { units: { A1: { pos: 2 } } }))
    expect(vis(projectObservation(s, "A"), 18)).toBe("Explored")
    s = synced(patchTile(s, 18, { owner: "B", facilities: ["Economic", "Defense"], traffic: 5, hasRoad: true }))
    const dark = projectObservation(s, "A")
    expect(vis(dark, 18)).toBe("Explored")
    expect(dark.tiles[18].snapshot).toEqual(old)
    expect(dark.tiles[18].snapshot?.owner).toBeNull()
    expect(JSON.stringify(dark.tiles[18])).not.toContain("Defense")
    // 再接近した瞬間に最新状態へ。
    const lit = projectObservation(synced(craftB(s, { units: { A1: { pos: 18 } } })), "A")
    expect(vis(lit, 18)).toBe("Visible")
    expect(lit.tiles[18].snapshot).toMatchObject({ owner: "B", traffic: 5, hasRoad: true, facilities: ["Economic", "Defense"] })
  })
})

describe("M5a-T02b: 長距離攻撃と航海（M5a-03 / M4b-07）", () => {
  it("m5aRangedTargetsInObservationTest: Combat 解禁後の歩行前の距離2射撃対象は、必ず観測 units に含まれる", () => {
    const g = init().board.graph
    for (const [pos, enemy] of [[2, 16], [8, 0], [9, 4], [17, 31]] as const) {
      const near = g.tilesAtDistanceTwo(pos).find((t) => t === enemy) ?? g.tilesAtDistanceTwo(pos)[0]
      const s = synced(craftB(init(), { techs: { A: ["Combat"] }, units: { A1: { pos }, B1: { pos: near } } }))
      const targets = getAvailableRangedTargets(s, "A1")
      const o = projectObservation(s, "A")
      for (const t of targets) {
        const target = Object.values(o.units).find((u) => u.owner === "B" && u.pos === t)
        expect(target, `A1@${pos} -> ${t}`).toBeDefined()
      }
      expect(Object.values(o.units).filter((u) => u.owner === "B").map((u) => u.pos)).toEqual(
        o.unitSightTiles.includes(near) ? [near] : [],
      )
    }
  })

  it("m5aNavigationSeaStayRevealsTest: 海への進入は通過中は周囲を開かず、手番終了で海上滞在の部隊の周囲1マスが開く（海は非領有）", () => {
    for (const config of [{ seaPassable: true }, {}] as const) {
      let s = init(config)
      if (Object.keys(config).length === 0) s = craftB(s, { techs: { A: ["Navigation"] } })
      s = ok(stepUnit(s, "A0", 10)).state
      const g = s.board.graph
      const mid = projectObservation(s, "A")
      expect(vis(mid, 10)).toBe("Visible")
      expect(s.tiles[10].owner).toBeNull()
      s = ok(endPlayerTurn(s)).state
      s = ok(endPlayerTurn(s)).state
      expect(s.units.A0.pos).toBe(10)
      expect(s.units.A0.hasMovedThisTurn).toBe(false)
      const o = projectObservation(s, "A")
      for (const t of [10, ...g.neighbors(10)]) expect(vis(o, t), `${t}`).toBe("Visible")
      expect(s.tiles[10].owner).toBeNull()
    }
  })
})

describe("M5a-T02b: 経済・行動枠の秘匿とイベントフィルタ（M5a-05）", () => {
  it("m5aEconomyAndSlotsHiddenTest: 進行中は相手経済・VP 内訳を秘匿し、相手手番中は行動枠も null", () => {
    const s = ok(endPlayerTurn(craftB(init(), { treasury: { B: 33 }, science: { B: 8 }, exploredRuinsCount: { B: 2 } }))).state
    expect(s.activePlayer).toBe("B")
    const o = projectObservation(s, "A")
    expect(o.economy.B).toEqual(HIDDEN)
    expect(o.economy.A.shown).toBe(true)
    expect(o.remainingSlots).toBeNull()
    expect(o.maxSlotsThisTurn).toBeNull()
    expect(o.vpBreakdown).toBeNull()
    const self = projectObservation(s, "B")
    expect(self.economy.B).toMatchObject({ shown: true, treasury: s.treasury.B, science: s.science.B })
    expect(self.remainingSlots).toBe(s.remainingSlots)
    expect(self.maxSlotsThisTurn).toBe(s.maxSlotsThisTurn)
  })

  it("m5aEnemyActionsFilteredTest: B の視界外の移動・建設・徴兵・遺跡探索・技術解禁・追加研究は A のイベントに漏れない", () => {
    let s = ok(endPlayerTurn(craftB(init(), { treasury: { B: 60 }, science: { B: 40 } }))).state
    expect(s.activePlayer).toBe("B")
    const leaked: string[] = []
    const run = (r: ReturnType<typeof stepUnit>): void => {
      const before = s
      const res = ok(r)
      s = res.state
      for (const e of projectEventsForPlayer(res.events, "A", before, res.state)) {
        if (e.kind !== "PlayerTurnEnded" && e.kind !== "TurnAdvanced" && e.kind !== "GameEnded") leaked.push(e.kind)
      }
    }
    run(stepUnit(s, "B1", 43))
    run(buildFacility(s, "B0", "Economic"))
    run(recruitUnit(s))
    run(unlockTech(s, "Combat"))
    run(additionalResearch(s))
    expect(leaked).toEqual([])
  })

  it("m5aTechSpreadCapitalDefenseHiddenTest: B 首都が A の視界外のとき、自動防衛付きの技術伝播（B 側）は B 視点でだけ残り A 視点には出ない", () => {
    const before = craftB(init(), { science: { A: 40 } })
    let unlocked = ok(unlockTech(before, "Combat")).state
    // 伝播は firstUnlockedTurn + 2 ターン後の A の手番終了で B へ届く（B の手番開始時）。
    for (let i = 0; i < 4; i++) unlocked = ok(endPlayerTurn(unlocked)).state
    expect(unlocked.turn).toBe(3)
    expect(unlocked.activePlayer).toBe("A")
    const res = ok(endPlayerTurn(unlocked))
    const spreads = res.events.filter((e) => e.kind === "TechSpread")
    expect(spreads.length).toBeGreaterThan(0)
    const toB = spreads.filter((e) => e.player === "B" && e.capitalDefenseGranted)
    expect(toB.length).toBeGreaterThan(0)
    expect(projectObservation(res.state, "A").tiles[45].visibility).toBe("Explored")
    const forA = projectEventsForPlayer(res.events, "A", unlocked, res.state)
    const forB = projectEventsForPlayer(res.events, "B", unlocked, res.state)
    // 霧ありの進行中の勢力視点は seq を可視イベントだけから付け直すので、seq を除いた内容で比べる（M14-A1-M1）。
    const body = (e: GameEvent): Omit<GameEvent, "seq"> => {
      const { seq: _seq, ...rest } = e
      return rest
    }
    expect(forB.map((e) => e.seq)).toEqual(forB.map((_, i) => i))
    for (const e of toB) {
      expect(forA.map(body), JSON.stringify(e)).not.toContainEqual(body(e))
      expect(forB.map(body), JSON.stringify(e)).toContainEqual(body(e))
    }
  })

  it("m5aFinishRevealsAllTest: 首都陥落・科学勝利・10T の VP 決着・引き分けは決着時点で全公開する", () => {
    const fall = ok(endPlayerTurn(craftB(init(), { units: { A0: { pos: 45 }, B0: { pos: 36 } } }))).state
    const science = ok(unlockTech(craftB(init(), { techs: { A: ["Combat", "Navigation"] }, science: { A: 50 } }), "Medieval")).state
    let ten = craftB(init(), { turn: 10 })
    ten = ok(endPlayerTurn(ok(endPlayerTurn(ten)).state)).state
    expect(fall.victoryReason).toBe("CapitalFall")
    expect(science.victoryReason).toBe("ScienceVictory")
    expect(ten.status).toBe("Finished")
    expect(["VpVictory", "Draw"]).toContain(ten.victoryReason)
    for (const s of [fall, science, ten]) {
      for (const viewer of ["A", "B"] as const) {
        const o = projectObservation(s, viewer)
        expect(o.visibleTiles).toEqual(range(49))
        for (const t of range(49)) expect(vis(o, t)).toBe("Visible")
        expect(o.economy.A.shown && o.economy.B.shown).toBe(true)
        expect(o.vpBreakdown).not.toBeNull()
        expect(Object.keys(o.units).sort()).toEqual(
          Object.values(s.units).filter((u) => u.hp > 0).map((u) => u.id).sort(),
        )
      }
    }
  })
})

describe("M5a-T02b: 設定の伝播と互換（M5a-06）", () => {
  it("m5aFogDisabledConfigsTest: fogEnabled が false の M4B・M4A・M3 の設定は全マス Visible・全経済公開・全イベント透過で10Tまで動く", () => {
    for (const config of [M4B_RULE_CONFIG, M4A_RULE_CONFIG, M3_RULE_CONFIG]) {
      let s = createInitialState("grid7x7_hex", config)
      expect(s.config.fogEnabled).toBe(false)
      let guard = 0
      while (s.status === "Playing" && guard++ < 100) {
        const before = s
        const res = ok(endPlayerTurn(s))
        s = res.state
        expect(projectEventsForPlayer(res.events, "A", before, s)).toEqual(res.events)
        if (s.status === "Playing") {
          const o = projectObservation(s, "A")
          expect(o.visibleTiles).toEqual(range(49))
          expect(o.economy.B.shown).toBe(true)
          expect(Object.keys(o.units)).toHaveLength(4)
        }
      }
      expect(s.status).toBe("Finished")
      expect(s.turn).toBe(config.maxTurns)
    }
  })

  it("m5aFogEnabledValidationTest: fogEnabled の真偽値以外は RangeError、既定は DEFAULT で霧あり", () => {
    for (const bad of [0, 1, "true", null, {}]) {
      expect(() => createRuleConfig({ fogEnabled: bad as unknown as boolean }), String(bad)).toThrow(RangeError)
    }
    expect(createRuleConfig().fogEnabled).toBe(DEFAULT_RULE_CONFIG.fogEnabled)
    expect(createRuleConfig({ fogEnabled: false }).fogEnabled).toBe(false)
  })
})
