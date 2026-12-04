// M5a-T02b: fast-check によるハイブリッド霧の性質検査。M5a の規定設定（DEFAULT_RULE_CONFIG、fogEnabled = true）で、
// 技術解禁・追加研究・長距離攻撃を含むランダム操作列に対し、霧の不変条件・観測の非干渉性（情報漏洩ゼロ）・鏡映対称を確かめる。
// 根拠: docs/decisions/decision-log.md §10（M5a-02〜M5a-05）、formal/f6_hybrid_fog.qnt（f6_neg_leaks_* の否定性質）。
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  applyCommand,
  canBuildFacility,
  computeUnitSightTiles,
  computeVisibleTiles,
  createInitialState,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRangedTargets,
  getAvailableRecruitTiles,
  projectObservation,
  validateAdditionalResearch,
  validateRecruitUnit,
  validateUnlockTech,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState, PlayerObservation, TileSnapshot } from "../../src/core/engine.ts"
import { BOARD_PRESETS, isMirrorSymmetric } from "../../src/core/map-graph.ts"
import { snapshotOfTile } from "../../src/core/observation.ts"
import { DEFAULT_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { FACILITY_TYPES, PLAYER_IDS, TECH_IDS, otherPlayer, sortedUnitIds } from "../../src/core/types.ts"
import type { BoardId, PlayerId, TileId, UnitCommand, UnitId } from "../../src/core/types.ts"
import { mirrorCommand, mirrorState as mirrorBase, swapUnit } from "./helpers/core-mirror.ts"

const NUM_RUNS = 120
const ALL_BOARDS: readonly BoardId[] = ["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid7x7_hex"]
const SYMMETRIC: readonly BoardId[] = ALL_BOARDS.filter((id) => isMirrorSymmetric(BOARD_PRESETS[id]))

type Command = UnitCommand | { readonly kind: "End" }

function legalCommands(state: EngineState): Command[] {
  // M5c: 遺跡報酬の選択フェーズ（既定設定で起こる）では、選択だけが合法手。
  if (state.phase === "RuinsRewardChoice") return [{ kind: "ChooseRuinsReward", choiceIndex: 0 }]
  const commands: Command[] = []
  for (const unitId of sortedUnitIds(state.units)) {
    for (const toTile of getAvailableMoves(state, unitId)) commands.push({ kind: "StepMove", unitId, toTile })
    for (const targetTile of getAvailableAttacks(state, unitId)) commands.push({ kind: "MeleeAttack", unitId, targetTile })
    for (const targetTile of getAvailableRangedTargets(state, unitId)) commands.push({ kind: "RangedAttack", unitId, targetTile })
    for (const facility of FACILITY_TYPES) {
      if (canBuildFacility(state, unitId, facility)) commands.push({ kind: "BuildFacility", unitId, facility })
    }
  }
  for (const tech of TECH_IDS) if (validateUnlockTech(state, tech).ok) commands.push({ kind: "UnlockTech", tech })
  if (validateAdditionalResearch(state).ok) commands.push({ kind: "AdditionalResearch" })
  if (validateRecruitUnit(state).ok) {
    const tiles = getAvailableRecruitTiles(state)
    if (tiles.length === 0) commands.push({ kind: "Recruit" })
    for (const targetTile of tiles) commands.push({ kind: "Recruit", targetTile })
  }
  commands.push({ kind: "End" }, { kind: "End" })
  return commands
}

const apply = (state: EngineState, command: Command): CommandResult =>
  command.kind === "End" ? endPlayerTurn(state) : applyCommand(state, command)

/** 初期状態を含め、各操作の後の状態を順に返す（合法手だけを選ぶ）。 */
function trajectory(board: BoardId, choices: readonly number[]): EngineState[] {
  let state = createInitialState(board, DEFAULT_RULE_CONFIG)
  const states = [state]
  for (const choice of choices) {
    if (state.status === "Finished") break
    const legal = legalCommands(state)
    const command = choice < 0 ? ({ kind: "End" } as const) : legal[choice % legal.length]
    state = apply(state, command).state
    states.push(state)
  }
  return states
}

const choicesArb = fc.array(fc.integer({ min: -1, max: 400 }), { minLength: 1, maxLength: 160 })
const boardArb = fc.constantFrom(...ALL_BOARDS)
const symmetricArb = fc.constantFrom(...SYMMETRIC)
const subsetOf = (xs: readonly TileId[], ys: readonly TileId[]): boolean => xs.every((x) => ys.includes(x))

/** 観測 o（観測者 p）の不変条件。違反の説明を返す（空なら満たす）。 */
function observationViolations(s: EngineState, p: PlayerId, o: PlayerObservation): string[] {
  const out: string[] = []
  const g = s.board.graph
  const finished = s.status === "Finished"
  const label = `${p}@T${s.turn}${s.activePlayer}`
  if (!subsetOf(o.visibleTiles, o.exploredTiles)) out.push(`${label} visibleTiles が exploredTiles に含まれない`)
  for (const q of PLAYER_IDS) if (!o.exploredTiles.includes(s.board.capitals[q])) out.push(`${label} 首都 ${q} が探索済みでない`)
  if (!subsetOf(o.exploredTiles, s.fog[p].exploredTiles) || !subsetOf(s.fog[p].exploredTiles, o.exploredTiles)) {
    if (!finished) out.push(`${label} exploredTiles が fog と食い違う`)
  }
  if (JSON.stringify(Object.keys(s.fog[p].snapshots).map(Number).sort((a, b) => a - b)) !== JSON.stringify(s.fog[p].exploredTiles)) {
    out.push(`${label} snapshots のキーが exploredTiles と一致しない`)
  }
  const computed = computeVisibleTiles(s.board, s.tiles, s.units, s.status, s.config, p)
  if (JSON.stringify(computed) !== JSON.stringify(o.visibleTiles)) out.push(`${label} visibleTiles が計算値と違う`)
  if (JSON.stringify(computeUnitSightTiles(g, o.visibleTiles)) !== JSON.stringify(o.unitSightTiles)) out.push(`${label} unitSightTiles が違う`)
  for (const t of g.tileIds) {
    const tile = o.tiles[t]
    if (tile.visibility === "Unexplored") {
      if (tile.terrain !== null || tile.feature !== null || tile.capitalOf !== null || tile.snapshot !== null) out.push(`${label} Unexplored の ${t} が情報を返す`)
      if (o.exploredTiles.includes(t)) out.push(`${label} Unexplored の ${t} が探索済みに入っている`)
    } else if (tile.snapshot === null) {
      out.push(`${label} ${tile.visibility} の ${t} にスナップショットがない`)
    }
    if (tile.visibility === "Visible") {
      if (JSON.stringify(tile.snapshot) !== JSON.stringify(snapshotOfTile(s.tiles[t]))) out.push(`${label} Visible の ${t} のスナップショットが真状態と違う`)
      if (!o.visibleTiles.includes(t)) out.push(`${label} Visible の ${t} が visibleTiles にない`)
    }
  }
  // 敵部隊: unitSightTiles 内の生存敵部隊は観測に含まれ、観測内の敵部隊は必ず unitSightTiles 内にいる（全公開を除く）。
  const sight = new Set(o.unitSightTiles)
  for (const u of Object.values(s.units)) {
    if (u.hp <= 0) {
      if (o.units[u.id] !== undefined) out.push(`${label} 消滅した ${u.id} が観測に載る`)
      continue
    }
    const seen = o.units[u.id]
    if (u.owner === p || sight.has(u.pos)) {
      if (seen === undefined || seen.pos !== u.pos || seen.hp !== u.hp) out.push(`${label} 見えるはずの ${u.id} が観測にない／違う`)
    } else if (seen !== undefined) {
      out.push(`${label} 見えない ${u.id} が観測に載る`)
    }
  }
  for (const u of Object.values(o.units)) if (u.owner !== p && !sight.has(u.pos)) out.push(`${label} 観測の敵 ${u.id} が unitSight 外`)
  // 長距離攻撃の対象は観測の部隊に必ず含まれる（手番勢力の視点）。
  if (p === s.activePlayer && !finished) {
    for (const id of sortedUnitIds(s.units)) {
      if (s.units[id].owner !== p) continue
      for (const t of getAvailableRangedTargets(s, id)) {
        if (!Object.values(o.units).some((u) => u.owner !== p && u.pos === t)) out.push(`${label} ${id} の射撃対象 ${t} が観測にない`)
      }
    }
  }
  // 経済・行動枠・VP。
  const q = otherPlayer(p)
  if (!finished) {
    if (JSON.stringify(o.economy[q]) !== JSON.stringify({ shown: false, treasury: null, science: null, connectedTiles: [], exploredRuinsCount: null })) out.push(`${label} 相手経済が秘匿されていない`)
    if (!o.economy[p].shown) out.push(`${label} 自軍経済が見えない`)
    if (o.vpBreakdown !== null) out.push(`${label} 進行中に vpBreakdown が見える`)
    if (s.activePlayer !== p && (o.remainingSlots !== null || o.maxSlotsThisTurn !== null)) out.push(`${label} 相手手番の行動枠が見える`)
    if (s.activePlayer === p && (o.remainingSlots !== s.remainingSlots || o.maxSlotsThisTurn !== s.maxSlotsThisTurn)) out.push(`${label} 自手番の行動枠が違う`)
  } else {
    if (o.visibleTiles.length !== g.tileIds.length) out.push(`${label} 決着後に全マス Visible でない`)
    if (o.vpBreakdown === null) out.push(`${label} 決着後に vpBreakdown がない`)
    if (!o.economy[q].shown) out.push(`${label} 決着後に相手経済が秘匿されている`)
    const alive = Object.values(s.units).filter((u) => u.hp > 0).length
    if (Object.keys(o.units).length !== alive) out.push(`${label} 決着後に全部隊が見えない`)
  }
  return out
}

describe("M5a-T02b: 霧の不変条件（全ステップ）", () => {
  it("m5aFogInvariantsPropertyTest: どの操作列でも visible ⊆ explored・首都探索済み・Unexplored 無情報・敵部隊の視認・経済秘匿を満たす", () => {
    fc.assert(
      fc.property(boardArb, choicesArb, (board, choices) => {
        const states = trajectory(board, choices)
        const violations = states.flatMap((s) => PLAYER_IDS.flatMap((p) => observationViolations(s, p, projectObservation(s, p))))
        expect(violations).toEqual([])
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("m5aFogMonotoneAndStalePropertyTest: 探索は単調で、Explored のスナップショットは最後に Visible だった時点の値から変わらない", () => {
    fc.assert(
      fc.property(boardArb, choicesArb, (board, choices) => {
        const states = trajectory(board, choices)
        const lastSeen: Record<PlayerId, Map<TileId, TileSnapshot>> = { A: new Map(), B: new Map() }
        for (const p of PLAYER_IDS) for (const t of states[0].fog[p].exploredTiles) lastSeen[p].set(t, states[0].fog[p].snapshots[t])
        for (let i = 0; i < states.length; i++) {
          const s = states[i]
          for (const p of PLAYER_IDS) {
            if (i > 0) expect(subsetOf(states[i - 1].fog[p].exploredTiles, s.fog[p].exploredTiles), `${p}@${i}`).toBe(true)
            const o = projectObservation(s, p)
            for (const t of o.visibleTiles) lastSeen[p].set(t, snapshotOfTile(s.tiles[t]))
            if (s.status === "Finished") continue
            for (const tile of Object.values(o.tiles)) {
              if (tile.visibility !== "Explored") continue
              expect(tile.snapshot, `${p}@${i} tile ${tile.id}`).toEqual(lastSeen[p].get(tile.id))
            }
          }
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })
})

/** p から見て秘匿されている真状態の情報だけを改変した状態（霧の記憶 fog[p] と観測者側の情報は変えない）。 */
function tamperHidden(s: EngineState, p: PlayerId, noise: readonly number[]): EngineState {
  const g = s.board.graph
  const q = otherPlayer(p)
  const vis = new Set(computeVisibleTiles(s.board, s.tiles, s.units, s.status, s.config, p))
  const sight = new Set(computeUnitSightTiles(g, [...vis]))
  const n = (i: number): number => Math.abs(noise[i % noise.length])
  const tiles = Object.fromEntries(
    g.tileIds.map((t) => {
      const tile = s.tiles[t]
      if (vis.has(t)) return [t, tile]
      const k = n(t)
      return [
        t,
        {
          ...tile,
          // 視界外のマスは p の領有ではない（p の領有陸マスは常に視界内）。p の領有にすると視界が変わるので、中立と相手領だけを入れ替える。
          owner: tile.owner === null ? q : null,
          facilities: k % 2 === 0 ? [...tile.facilities, "Economic" as const] : [],
          traffic: tile.traffic + (k % 5) + 1,
          hasRoad: !tile.hasRoad,
          harvestedThisTurn: !tile.harvestedThisTurn,
          ruinsExplored: !tile.ruinsExplored,
        },
      ]
    }),
  )
  const hiddenTiles = g.tileIds.filter((t) => !sight.has(t))
  const units = Object.fromEntries(
    Object.values(s.units).map((u) => {
      if (u.owner === p) return [u.id, u]
      if (u.hp > 0 && sight.has(u.pos)) return [u.id, u]
      const k = n(u.pos + 7)
      if (hiddenTiles.length === 0) return [u.id, u]
      if (u.hp > 0) {
        // 視界外の生存敵部隊: 位置・HP を変え、ときに消滅させる（いずれも unitSight 外のまま）。
        return k % 4 === 0
          ? [u.id, { ...u, hp: 0, pos: s.config.offBoardTileId }]
          : [u.id, { ...u, pos: hiddenTiles[k % hiddenTiles.length], hp: 1 + (k % Math.max(1, u.hp)) }]
      }
      // 消滅済みの敵部隊を視界外の盤上に生き返らせる。
      return k % 2 === 0 ? [u.id, { ...u, hp: 1, pos: hiddenTiles[k % hiddenTiles.length] }] : [u.id, u]
    }),
  ) as EngineState["units"]
  const slotsHidden = s.activePlayer !== p
  return {
    ...s,
    tiles,
    units,
    treasury: { ...s.treasury, [q]: s.treasury[q] + 1 + n(1) },
    science: { ...s.science, [q]: s.science[q] + 2 + n(2) },
    exploredRuinsCount: { ...s.exploredRuinsCount, [q]: s.exploredRuinsCount[q] + 1 },
    connectedTiles: { ...s.connectedTiles, [q]: hiddenTiles.slice(0, 2 + (n(3) % 3)) },
    remainingSlots: slotsHidden ? s.remainingSlots + 1 + n(4) : s.remainingSlots,
    maxSlotsThisTurn: slotsHidden ? s.maxSlotsThisTurn + 1 + n(5) : s.maxSlotsThisTurn,
    fog: { ...s.fog, [q]: { exploredTiles: [], snapshots: {} } },
  }
}

describe("M5a-T02b: 情報漏洩ゼロ（観測の非干渉性）", () => {
  const noiseArb = fc.array(fc.integer({ min: 0, max: 1000 }), { minLength: 8, maxLength: 8 })

  it("m5aNonInterferencePropertyTest: 視界・unitSight 外の真状態と相手の経済・手番外の行動枠だけを変えても projectObservation は不変", () => {
    fc.assert(
      fc.property(boardArb, choicesArb, noiseArb, (board, choices, noise) => {
        for (const s of trajectory(board, choices)) {
          if (s.status === "Finished") continue
          for (const p of PLAYER_IDS) {
            expect(projectObservation(tamperHidden(s, p, noise), p), `${p}@T${s.turn}${s.activePlayer}`).toEqual(projectObservation(s, p))
          }
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("m5aNonInterferenceNegativeControlTest: 視界内の真状態を変えれば観測は変わる（検査が空振りでないことの対照）", () => {
    fc.assert(
      fc.property(boardArb, choicesArb, (board, choices) => {
        const s = trajectory(board, choices).at(-1) as EngineState
        if (s.status === "Finished") return
        const p = s.activePlayer
        const own = projectObservation(s, p).visibleTiles[0]
        const changed = { ...s, tiles: { ...s.tiles, [own]: { ...s.tiles[own], traffic: s.tiles[own].traffic + 1 } } }
        expect(projectObservation(changed, p)).not.toEqual(projectObservation(s, p))
        const mine = { ...s, treasury: { ...s.treasury, [p]: s.treasury[p] + 1 } }
        expect(projectObservation(mine, p)).not.toEqual(projectObservation(s, p))
      }),
      { numRuns: 40 },
    )
  })

  it("m5aRedarkTamperPropertyTest: 再暗転マス（Explored で Visible でない）の真状態だけを書き換えてもスナップショットは変わらない", () => {
    fc.assert(
      fc.property(boardArb, choicesArb, (board, choices) => {
        for (const s of trajectory(board, choices)) {
          if (s.status === "Finished") continue
          for (const p of PLAYER_IDS) {
            const o = projectObservation(s, p)
            const dark = Object.values(o.tiles).filter((t) => t.visibility === "Explored")
            const tiles = { ...s.tiles }
            for (const t of dark) tiles[t.id] = { ...tiles[t.id], owner: otherPlayer(p), facilities: ["Defense"], traffic: 9, hasRoad: true }
            const after = projectObservation({ ...s, tiles }, p)
            for (const t of dark) expect(after.tiles[t.id].snapshot).toEqual(t.snapshot)
            expect(after).toEqual(o)
          }
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })
})

/** core-mirror の mirrorState は初期4部隊だけを写すので、徴兵した部隊（A2 など）も写す。 */
function mirrorState(s: EngineState): EngineState {
  const base = mirrorBase(s)
  const mirror = s.board.mirrorMap as ReadonlyMap<number, number>
  const m = (t: number): number => (t < 0 ? t : (mirror.get(t) as number))
  const units = { ...base.units } as Record<UnitId, EngineState["units"][UnitId]>
  for (const src of Object.values(s.units)) {
    const id = swapUnit(src.id)
    units[id] = {
      ...src,
      id,
      owner: otherPlayer(src.owner),
      pos: m(src.pos),
      stationedAtTurnStart: m(src.stationedAtTurnStart),
      visitedThisTurn: src.visitedThisTurn.map(m),
    }
  }
  return { ...base, units }
}

describe("M5a-T02b: 鏡映対称性", () => {
  // 収穫済みは B の手番終了だけが解除する（A の手番終了では解除されない）ので、鏡映では比べない（core-mirror の withoutHarvest と同じ扱い）。
  const noHarvest = (snap: TileSnapshot): Omit<TileSnapshot, "harvestedThisTurn"> => {
    const { harvestedThisTurn: _omit, ...rest } = snap
    void _omit
    return rest
  }
  /** 観測を、勢力入れ替え・マス鏡映で写す。 */
  function mirrored(o: PlayerObservation, s: EngineState): unknown {
    const mirror = s.board.mirrorMap as ReadonlyMap<number, number>
    const m = (t: number): number => mirror.get(t) as number
    const sortTiles = (xs: readonly TileId[]): TileId[] => xs.map(m).sort((a, b) => a - b)
    const swapOwner = (x: PlayerId | null): PlayerId | null => (x === null ? null : otherPlayer(x))
    return {
      viewer: o.viewer === "A" ? "B" : "A",
      visibleTiles: sortTiles(o.visibleTiles),
      unitSightTiles: sortTiles(o.unitSightTiles),
      exploredTiles: sortTiles(o.exploredTiles),
      tiles: Object.fromEntries(
        Object.values(o.tiles).map((t) => [
          m(t.id),
          { visibility: t.visibility, terrain: t.terrain, feature: t.feature, capitalOf: swapOwner(t.capitalOf), snapshot: t.snapshot === null ? null : { ...noHarvest(t.snapshot), owner: swapOwner(t.snapshot.owner) } },
        ]),
      ),
      units: Object.fromEntries(Object.values(o.units).map((u) => [swapUnit(u.id), { owner: otherPlayer(u.owner), pos: m(u.pos), hp: u.hp }])),
      economyShown: { A: o.economy.B.shown, B: o.economy.A.shown },
      remainingSlots: o.remainingSlots,
      maxSlotsThisTurn: o.maxSlotsThisTurn,
      vpHidden: o.vpBreakdown === null,
    }
  }
  const plain = (o: PlayerObservation): unknown => ({
    viewer: o.viewer,
    visibleTiles: o.visibleTiles,
    unitSightTiles: o.unitSightTiles,
    exploredTiles: o.exploredTiles,
    tiles: Object.fromEntries(Object.values(o.tiles).map((t) => [t.id, { visibility: t.visibility, terrain: t.terrain, feature: t.feature, capitalOf: t.capitalOf, snapshot: t.snapshot === null ? null : noHarvest(t.snapshot) }])),
    units: Object.fromEntries(Object.values(o.units).map((u) => [u.id, { owner: u.owner, pos: u.pos, hp: u.hp }])),
    economyShown: { A: o.economy.A.shown, B: o.economy.B.shown },
    remainingSlots: o.remainingSlots,
    maxSlotsThisTurn: o.maxSlotsThisTurn,
    vpHidden: o.vpBreakdown === null,
  })

  it("m5aMirrorObservationPropertyTest: 鏡映した状態の A 観測は、元の B 観測を鏡映したものと一致する（逆も同様）", () => {
    fc.assert(
      fc.property(symmetricArb, choicesArb, (board, choices) => {
        for (const s of trajectory(board, choices)) {
          const ms = mirrorState(s)
          for (const p of PLAYER_IDS) {
            const q = otherPlayer(p)
            expect(plain(projectObservation(ms, q)), `${p}->${q}@T${s.turn}${s.activePlayer}`).toEqual(mirrored(projectObservation(s, p), s))
          }
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("m5aMirrorInitialSymmetryTest: 初期状態の A 観測を鏡映すると、鏡映した状態の B 観測に等しい（初期探索・首都の対称）", () => {
    for (const board of SYMMETRIC) {
      const s = createInitialState(board, DEFAULT_RULE_CONFIG)
      expect(plain(projectObservation(mirrorState(s), "B"))).toEqual(mirrored(projectObservation(s, "A"), s))
      expect(plain(projectObservation(mirrorState(s), "A"))).toEqual(mirrored(projectObservation(s, "B"), s))
    }
  })

  it("m5aMirrorCommandKeepsFogTest: 鏡映した操作は鏡映した状態に同じ霧の結果をもたらす（観測が操作後も対称）", () => {
    fc.assert(
      fc.property(symmetricArb, choicesArb, (board, choices) => {
        let s = createInitialState(board, DEFAULT_RULE_CONFIG)
        for (const choice of choices) {
          if (s.status === "Finished") break
          const moves = sortedUnitIds(s.units).flatMap((unitId): { kind: "step"; unitId: UnitId; tile: number }[] =>
            getAvailableMoves(s, unitId).map((tile) => ({ kind: "step", unitId, tile })),
          )
          const command = choice < 0 || moves.length === 0 ? ({ kind: "end" } as const) : moves[choice % moves.length]
          // M5c: 遺跡報酬の選択フェーズでは、両方の状態で候補 0 番を選ぶ（選択は勢力・マスに依らない）。
          const choose = { kind: "ChooseRuinsReward", choiceIndex: 0 } as const
          const inChoice = s.phase === "RuinsRewardChoice"
          const next = inChoice
            ? applyCommand(s, choose)
            : command.kind === "end" ? endPlayerTurn(s) : applyCommand(s, { kind: "StepMove", unitId: command.unitId, toTile: command.tile })
          const mc = mirrorCommand(s, command)
          const mnext = inChoice
            ? applyCommand(mirrorState(s), choose)
            : mc.kind === "end" ? endPlayerTurn(mirrorState(s)) : applyCommand(mirrorState(s), { kind: "StepMove", unitId: mc.unitId, toTile: mc.tile })
          expect(mnext.ok).toBe(next.ok)
          for (const p of PLAYER_IDS) {
            expect(plain(projectObservation(mnext.state, otherPlayer(p)))).toEqual(mirrored(projectObservation(next.state, p), s))
          }
          s = next.state
        }
      }),
      { numRuns: 60 },
    )
  })
})
