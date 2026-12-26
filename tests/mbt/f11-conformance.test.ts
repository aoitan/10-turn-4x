// M16 F11（formal/f11_war_prep_and_abilities.qnt・formal/witnesses/f11_witnesses.qnt）の MBT 適合テスト。
// Quint --mbt トレースと TLC Witness フィクスチャを実 TypeScript エンジン／観測射影／戦闘予測と照合する。
//
// 局所状態を再構成する範囲（M16-A01-M02・M03）:
//   - 戦支度マシン: 初期盤面（A0・B0 の2部隊、配置・HP・B の戦支度・forest_breaker・標的の森）だけを作り、以後の手番・行動済み・
//     位置・HP・戦支度は実エンジンの attackUnit / rangedAttackUnit / endPlayerTurn の結果をそのまま引き継ぐ（状態の書き戻しはしない）。
//     例外は遺跡報酬の発生だけで、モデルの「この手番に未探索の遺跡へ進入していた」を、A0 の今のマスを未領有・未探索の遺跡に
//     置き換える形で再構成し、実エンジンの endPlayerTurn（手番終了①の領有確定）に報酬キューを作らせる。候補の抽選結果だけは
//     回復付き報酬（tribe_expedition）1枚に差し替える。実行前にエンジンが A の手番・PlayerTurn・A0 未攻撃・両部隊生存であることを確かめる。
//   - 霧マシン: 世界ごとに観測用の盤面を作り、戦闘イベント・遺跡イベントは実際の attackUnit / chooseRuinsReward の前後状態と
//     projectEventsForPlayer で射影する（人工イベントは使わない）。決着後の射影は、同じ操作の後状態を Finished にして求める。
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  attackUnit,
  chooseRuinsReward,
  createInitialState,
  endPlayerTurn,
  getRuinsRewardPool,
  projectEventsForPlayer,
  projectObservation,
  rangedAttackUnit,
} from "../../src/core/engine.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import { predictCombatFromObservation, publicRulesetForGame } from "../../src/web/controller.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import type { RuinsRewardOption } from "../../src/core/types.ts"

const ROOT = new URL("../..", import.meta.url).pathname
const TRACES_DIR = join(ROOT, "artifacts/f11-traces")
const FIXTURES_DIR = join(ROOT, "tests/mbt/fixtures/f11-witnesses")
const REQUIRE_TRACES = process.env["F11_FRESH"] === "1" || process.env["F11_REQUIRE_TRACES"] === "1"

const EXPEDITION: RuinsRewardOption = getRuinsRewardPool({
  ruinsExploreTreasury: 0,
  ruinsExploreScience: 0,
  ruinsTribePoolEnabled: true,
}).find((o) => o.id === "tribe_expedition")!

function plain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plain)
  if (v !== null && typeof v === "object") {
    const obj = v as Record<string, unknown>
    if (Object.keys(obj).length === 1 && "#bigint" in obj) return Number(obj["#bigint"])
    return Object.fromEntries(Object.entries(obj).map(([k, x]) => [k, plain(x)]))
  }
  return v
}

function loadStates(file: string): Record<string, unknown>[] {
  const raw = JSON.parse(readFileSync(file, "utf8")) as { states: Record<string, unknown>[] }
  return raw.states.map((s) => {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(s)) {
      if (k === "#meta") continue
      out[k] = plain(v)
    }
    return out
  })
}

type CombatEvent = Extract<GameEvent, { kind: "MeleeCombatResolved" | "RangedCombatResolved" }>
const combatOf = (events: readonly GameEvent[], kind: CombatEvent["kind"]): CombatEvent => {
  const ev = events.find((e): e is CombatEvent => e.kind === kind)
  if (ev === undefined) throw new Error(`${kind} がありません`)
  return ev
}

// ===== 1. 戦支度マシン =====

const A_POS = { adjacent: 8, range2: 0 } as const
const B_POS = 7

function baseWarPrepState(s0: Record<string, unknown>): EngineState {
  const layout = s0["layout"] as keyof typeof A_POS
  const aPos = A_POS[layout]
  const config = createRuleConfig({
    critRatePercent: 0,
    warPrepAttackBonus: 1,
    healAmount: 0,
    objectivesEnabled: false,
    fogEnabled: true,
    playerInitialTechs: { A: ["Combat"], B: [] },
  })
  const base = createInitialState("grid6x6_hex", config)
  const warPrepB = s0["warPrepB"] as number
  return freezeState({
    ...base,
    playerAbilities: { A: s0["forestBreakerA"] ? ["forest_breaker"] : [], B: [] },
    tiles: {
      ...base.tiles,
      8: { ...base.tiles[8], feature: "Plain", facilities: [] },
      0: { ...base.tiles[0], feature: "Plain", facilities: [] },
      [B_POS]: { ...base.tiles[B_POS], feature: s0["targetForest"] ? "Forest" : "Plain", facilities: [] },
    },
    units: {
      A0: {
        ...base.units.A0,
        pos: aPos,
        hp: s0["hpA"] as number,
        mp: 3,
        actedThisTurn: false,
        hasMovedThisTurn: false,
        visitedThisTurn: [aPos],
        stationedAtTurnStart: aPos,
        warPrepBonus: undefined,
      },
      B0: {
        ...base.units.B0,
        pos: B_POS,
        hp: s0["hpB"] as number,
        mp: 3,
        actedThisTurn: false,
        hasMovedThisTurn: false,
        visitedThisTurn: [B_POS],
        stationedAtTurnStart: B_POS,
        warPrepBonus: warPrepB > 0 ? warPrepB : undefined,
      },
    },
  })
}

const hpOf = (e: EngineState, id: "A0" | "B0"): number => Math.max(0, e.units[id]?.hp ?? 0)
const wpOf = (e: EngineState, id: "A0" | "B0"): number => e.units[id]?.warPrepBonus ?? 0

/** モデルの共有部分（手番・ターン・HP・戦支度）とエンジンを照合する。 */
function expectSameCore(engine: EngineState, cur: Record<string, unknown>, label: string): void {
  expect(engine.activePlayer, `${label}: active`).toBe(cur["active"])
  expect(engine.turn, `${label}: turn`).toBe(cur["turn"])
  expect(hpOf(engine, "A0"), `${label}: hpA`).toBe(cur["hpA"])
  expect(hpOf(engine, "B0"), `${label}: hpB`).toBe(cur["hpB"])
  expect(wpOf(engine, "A0"), `${label}: warPrepA`).toBe(cur["warPrepA"])
  expect(wpOf(engine, "B0"), `${label}: warPrepB`).toBe(cur["warPrepB"])
  if (hpOf(engine, "A0") > 0) {
    expect(engine.units.A0.actedThisTurn && engine.activePlayer === "A", `${label}: actedA`).toBe(
      Boolean(cur["actedA"]) && cur["active"] === "A",
    )
  }
}

function expectCombat(ev: CombatEvent, cur: Record<string, unknown>): void {
  expect(ev.attackerDamageDealt).toBe(cur["lastFirstDamage"])
  expect(ev.defenderCounterDamage).toBe(cur["lastCounterDamage"])
  expect(ev.warPrepBonus ?? 0).toBe(cur["lastWarPrepUsed"])
  // 戦支度なしの攻撃は warPrepBonus キーを持たない（M16-A01-M01 の前提）
  expect("warPrepBonus" in ev).toBe((cur["lastWarPrepUsed"] as number) > 0)
}

/** 撃破・再攻撃の拒否: 同じ手番の再攻撃と、撃破後の攻撃はエンジンが受け付けない。 */
function expectFurtherAttacksRejected(engine: EngineState, layout: keyof typeof A_POS): void {
  if (engine.activePlayer === "A" && hpOf(engine, "A0") > 0) {
    expect(attackUnit(engine, "A0", B_POS).ok).toBe(false)
    expect(rangedAttackUnit(engine, "A0", B_POS).ok).toBe(false)
  }
  if (engine.activePlayer === "B" && hpOf(engine, "B0") > 0 && layout === "adjacent") {
    expect(attackUnit(engine, "B0", A_POS.adjacent).ok).toBe(false)
  }
}

function replayWarPrepTrace(states: Record<string, unknown>[]): void {
  const s0 = states[0]!
  const layout = s0["layout"] as keyof typeof A_POS
  let engine = baseWarPrepState(s0)
  expectSameCore(engine, s0, "init")

  for (let i = 1; i < states.length; i++) {
    const prev = states[i - 1]!
    const cur = states[i]!
    const action = cur["lastAction"] as string
    const label = `step${i}:${action}`
    if (action !== "Idle") {
      // 実行アクションは撃破後に起きない（モデルの終端条件とエンジンの前提を両方確かめる）
      expect(hpOf(engine, "A0") > 0 && hpOf(engine, "B0") > 0, `${label}: 両部隊生存`).toBe(true)
      expect(engine.phase, label).toBe("PlayerTurn")
      expect(engine.activePlayer, label).toBe(prev["active"])
    }
    if (action === "RuinsWounded" || action === "RuinsFullHp") {
      expect(engine.activePlayer).toBe("A")
      expect(engine.units.A0.actedThisTurn).toBe(false)
      const hpBefore = engine.units.A0.hp
      const aPos = engine.units.A0.pos
      // 再構成: A0 の今のマスを未領有・未探索の遺跡にする（この手番に遺跡へ進入していた状態）
      const onRuins = freezeState({
        ...engine,
        tiles: { ...engine.tiles, [aPos]: { ...engine.tiles[aPos], owner: null, feature: "Ruins", ruinsExplored: false } },
      })
      const ended = endPlayerTurn(onRuins)
      expect(ended.ok).toBe(true)
      if (!ended.ok) throw new Error("endPlayerTurn (ruins) failed")
      // 実エンジンが手番終了の領有確定で報酬キューを作り、選択待ちにする
      expect(ended.state.phase).toBe("RuinsRewardChoice")
      expect(ended.state.activePlayer).toBe("A")
      expect(ended.state.pendingRuinsChoices.map((c) => [c.unitId, c.tileId])).toEqual([["A0", aPos]])
      // 選択待ちのあいだは攻撃できない
      expect(attackUnit(ended.state, "A0", B_POS).ok).toBe(false)
      const pending = freezeState({
        ...ended.state,
        pendingRuinsChoices: [{ ...ended.state.pendingRuinsChoices[0], candidates: [EXPEDITION] }],
      })
      const res = chooseRuinsReward(pending, 0)
      expect(res.ok).toBe(true)
      if (!res.ok) throw new Error("chooseRuinsReward failed")
      engine = res.state
      const ev = res.events.find((e) => e.kind === "RuinsExplored")
      expect(engine.units.A0.hp - hpBefore).toBe(cur["lastHeal"])
      expect(ev?.warPrepGranted ?? 0).toBe(cur["lastWarPrepGranted"])
      // 選択で手番終了が完遂し、B の手番の PlayerTurn になる（モデルの active' = "B"）
      expect(engine.phase).toBe("PlayerTurn")
      expect(engine.tiles[aPos].ruinsExplored).toBe(true)
    } else if (action === "EndTurnA" || action === "EndTurnB") {
      expect(engine.activePlayer).toBe(action === "EndTurnA" ? "A" : "B")
      const r = endPlayerTurn(engine)
      expect(r.ok).toBe(true)
      if (!r.ok) throw new Error("endPlayerTurn failed")
      engine = r.state
    } else if (action === "MeleeA") {
      expect(layout).toBe("adjacent")
      const res = attackUnit(engine, "A0", B_POS)
      expect(res.ok).toBe(true)
      if (!res.ok) throw new Error("MeleeA failed")
      engine = res.state
      expectCombat(combatOf(res.events, "MeleeCombatResolved"), cur)
      expectFurtherAttacksRejected(engine, layout)
    } else if (action === "RangedA") {
      expect(layout).toBe("range2")
      const res = rangedAttackUnit(engine, "A0", B_POS)
      expect(res.ok).toBe(true)
      if (!res.ok) throw new Error("RangedA failed")
      engine = res.state
      expectCombat(combatOf(res.events, "RangedCombatResolved"), cur)
      expectFurtherAttacksRejected(engine, layout)
    } else if (action === "EnemyMeleeB") {
      expect(layout).toBe("adjacent")
      const res = attackUnit(engine, "B0", A_POS.adjacent)
      expect(res.ok).toBe(true)
      if (!res.ok) throw new Error("EnemyMeleeB failed")
      engine = res.state
      expectCombat(combatOf(res.events, "MeleeCombatResolved"), cur)
      expectFurtherAttacksRejected(engine, layout)
    } else if (action === "Idle") {
      // 終端 stutter は状態不変。撃破後は生存側からの攻撃（撃破済みの相手のマスへ）も成立しない。
      if (cur["hpB"] === 0) {
        expect(engine.units.B0.hp <= 0).toBe(true)
        if (engine.activePlayer === "A") {
          expect(attackUnit(engine, "A0", B_POS).ok).toBe(false)
          expect(rangedAttackUnit(engine, "A0", B_POS).ok).toBe(false)
        }
      }
      if (cur["hpA"] === 0) {
        expect(engine.units.A0.hp <= 0).toBe(true)
        if (engine.activePlayer === "B") expect(attackUnit(engine, "B0", A_POS.adjacent).ok).toBe(false)
      }
    } else {
      throw new Error(`未知のアクション: ${action}`)
    }
    expectSameCore(engine, cur, label)
  }
}

// ===== 2. 霧マシン =====

const fogConfig = () =>
  createRuleConfig({
    critRatePercent: 0,
    warPrepAttackBonus: 1,
    objectivesEnabled: false,
    fogEnabled: true,
    initialHp: 7,
    playerInitialTechs: { A: ["Combat"], B: [] },
  })

/** 観測用の盤面: B0 が視界内なら A0 #8・B0 #7（隣接）、視界外なら A0 #0・B0 #33。HP は 4。 */
function buildFogWorldState(w: Record<string, unknown>, finished: boolean): EngineState {
  const bVisible = Boolean(w["bVisible"])
  const aPos = bVisible ? 8 : 0
  const bPos = bVisible ? 7 : 33
  const base = createInitialState("grid6x6_hex", fogConfig())
  return freezeState({
    ...base,
    status: finished ? "Finished" : "Playing",
    phase: finished ? "GameOver" : "PlayerTurn",
    playerAbilities: {
      A: w["aForestBreaker"] ? ["forest_breaker"] : [],
      B: w["bForestBreaker"] ? ["forest_breaker"] : [],
    },
    tiles: {
      ...base.tiles,
      [aPos]: { ...base.tiles[aPos], feature: "Plain", facilities: [] },
      [bPos]: { ...base.tiles[bPos], feature: w["targetForest"] ? "Forest" : "Plain", facilities: [] },
    },
    units: {
      A0: {
        ...base.units.A0,
        pos: aPos,
        hp: 4,
        mp: 3,
        actedThisTurn: false,
        hasMovedThisTurn: false,
        visitedThisTurn: [aPos],
        stationedAtTurnStart: aPos,
        warPrepBonus: Number(w["aWarPrep"]) > 0 ? Number(w["aWarPrep"]) : undefined,
      },
      B0: {
        ...base.units.B0,
        pos: bPos,
        hp: 4,
        stationedAtTurnStart: bPos,
        warPrepBonus: Number(w["bWarPrep"]) > 0 ? Number(w["bWarPrep"]) : undefined,
      },
    },
  })
}

const ATTACK_A_POS = 31
const ATTACK_B_POS = 32

/**
 * B の手番に B0（#32）が A0（#31）を近接攻撃する実戦闘。attackerSeen が false なら A0 は移動済み（自マスだけが視界）で、
 * 攻撃元 #32 は A の視界外。true なら A0 は未移動で隣接マスまで見える。A0 は HP7 で生き残る。
 */
function enemyAttackProjection(w: Record<string, unknown>, finished: boolean) {
  const seen = Boolean(w["attackerSeen"])
  const base = createInitialState("grid6x6_hex", fogConfig())
  const bWp = Number(w["bWarPrep"])
  const before = freezeState({
    ...base,
    activePlayer: "B",
    tiles: {
      ...base.tiles,
      [ATTACK_A_POS]: { ...base.tiles[ATTACK_A_POS], feature: "Plain", facilities: [] },
      [ATTACK_B_POS]: { ...base.tiles[ATTACK_B_POS], feature: "Plain", facilities: [] },
    },
    units: {
      A0: {
        ...base.units.A0,
        pos: ATTACK_A_POS,
        hp: 7,
        mp: 3,
        actedThisTurn: false,
        hasMovedThisTurn: !seen,
        visitedThisTurn: [ATTACK_A_POS],
        stationedAtTurnStart: ATTACK_A_POS,
      },
      B0: {
        ...base.units.B0,
        pos: ATTACK_B_POS,
        hp: 7,
        mp: 3,
        actedThisTurn: false,
        hasMovedThisTurn: false,
        visitedThisTurn: [ATTACK_B_POS],
        stationedAtTurnStart: ATTACK_B_POS,
        warPrepBonus: bWp > 0 ? bWp : undefined,
      },
    },
  })
  expect(projectObservation(before, "A").visibleTiles.includes(ATTACK_B_POS)).toBe(seen)
  const res = attackUnit(before, "B0", ATTACK_A_POS)
  expect(res.ok).toBe(true)
  if (!res.ok) throw new Error("enemy attack failed")
  const real = combatOf(res.events, "MeleeCombatResolved")
  expect(real.attackerDamageDealt).toBe(3 + bWp)
  const after = finished ? freezeState({ ...res.state, status: "Finished", phase: "GameOver" }) : res.state
  const projected = projectEventsForPlayer(res.events, "A", before, after).find(
    (e): e is CombatEvent => e.kind === "MeleeCombatResolved",
  )
  if (projected === undefined) throw new Error("A 視点の戦闘イベントがありません")
  return projected
}

/** ruinsActor の部隊（HP 満タン）が回復付き遺跡報酬を選ぶ実イベントを、A 視点へ射影して RuinsExplored が残るか。 */
function ruinsEventVisibleToA(world: EngineState, actor: "A" | "B", finished: boolean): boolean {
  const unitId = actor === "A" ? "A0" : "B0"
  const playing = freezeState({ ...world, status: "Playing" })
  const before = freezeState({
    ...playing,
    activePlayer: actor,
    phase: "RuinsRewardChoice",
    pendingRuinsChoices: [{ unitId, tileId: playing.units[unitId].pos, candidates: [EXPEDITION] }],
  })
  const res = chooseRuinsReward(before, 0)
  expect(res.ok).toBe(true)
  if (!res.ok) throw new Error("chooseRuinsReward failed")
  expect(res.events.some((e) => e.kind === "RuinsExplored" && e.player === actor)).toBe(true)
  const after = finished ? freezeState({ ...res.state, status: "Finished", phase: "GameOver" }) : res.state
  return projectEventsForPlayer(res.events, "A", before, after).some((e) => e.kind === "RuinsExplored")
}

function expectObservation(w: Record<string, unknown>, o: Record<string, unknown>, finished: boolean, label: string) {
  const st = buildFogWorldState(w, finished)
  const obsA = projectObservation(st, "A")
  const enemy = obsA.units.B0
  // 敵部隊の有無と、表示された敵部隊の戦支度表示を分けて照合する
  expect(enemy !== undefined, `${label}: enemyUnitPresent`).toBe(o["enemyUnitPresent"])
  expect(enemy?.warPrepBonus ?? 0, `${label}: enemyWarPrepShown`).toBe(o["enemyWarPrepShown"])
  if (enemy !== undefined && !finished) expect("warPrepBonus" in enemy, `${label}: 進行中の敵戦支度キー`).toBe(false)
  expect(obsA.units.A0?.warPrepBonus ?? 0, `${label}: ownWarPrepShown`).toBe(o["ownWarPrepShown"])

  if (!finished && w["bVisible"]) {
    const pred = predictCombatFromObservation(obsA, publicRulesetForGame(st), "melee", "A0", 7, {
      attackerStationedAtTurnStart: 8,
      civilizationIds: { A: "none", B: "none" },
      playerAbilities: st.playerAbilities,
    })
    expect(pred?.firstStrike, `${label}: predictedFirstDmgByA`).toBe(o["predictedFirstDmgByA"])
    expect(pred?.counter ?? 0, `${label}: predictedCounterDmgByB`).toBe(o["predictedCounterDmgByB"])
    // 予測は実際の近接攻撃の結果と一致する（公開能力 forest_breaker の反映を実エンジンで確かめる）
    const real = attackUnit(st, "A0", 7)
    expect(real.ok).toBe(true)
    if (real.ok) {
      const ev = combatOf(real.events, "MeleeCombatResolved")
      expect(ev.attackerDamageDealt, `${label}: 実先制`).toBe(o["predictedFirstDmgByA"])
      expect(ev.defenderCounterDamage, `${label}: 実反撃`).toBe(o["predictedCounterDmgByB"])
    }
  }

  expect(ruinsEventVisibleToA(st, w["ruinsActor"] as "A" | "B", finished), `${label}: ruinsEventVisibleToA`).toBe(
    o["ruinsEventVisibleToA"],
  )

  const projected = enemyAttackProjection(w, finished)
  expect("warPrepBonus" in projected, `${label}: projectedEnemyAttackWarPrepKeyPresent`).toBe(
    o["projectedEnemyAttackWarPrepKeyPresent"],
  )
  expect(projected.warPrepBonus ?? 0, `${label}: projectedEnemyAttackWarPrep`).toBe(o["projectedEnemyAttackWarPrep"])
  return { obsA, projected }
}

function replayFogTrace(states: Record<string, unknown>[]): void {
  for (const s of states) {
    const finished = Boolean(s["finished"])
    const w1 = s["w1"] as Record<string, unknown>
    const w2 = s["w2"] as Record<string, unknown>
    const w3 = s["w3"] as Record<string, unknown>
    const r1 = expectObservation(w1, s["obs1"] as Record<string, unknown>, finished, "w1")
    const r2 = expectObservation(w2, s["obs2"] as Record<string, unknown>, finished, "w2")
    expectObservation(w3, s["obs3"] as Record<string, unknown>, finished, "w3")

    if (!finished) {
      // 進行中は秘匿値（B の戦支度）だけが異なる二世界の観測が一致する
      expect(r1.obsA).toEqual(r2.obsA)
      // 非視界の攻撃元の戦闘イベントは、キー集合と補正内訳が一致する（与ダメージは公開の戦闘結果）
      if (!w1["attackerSeen"]) {
        expect(Object.keys(r1.projected).sort()).toEqual(Object.keys(r2.projected).sort())
        const { attackerDamageDealt: _d1, seq: _s1, ...rest1 } = r1.projected
        const { attackerDamageDealt: _d2, seq: _s2, ...rest2 } = r2.projected
        expect(rest1).toEqual(rest2)
      }
    }
  }
}

describe("M16 F11 モデルベース適合テスト（MBT）", () => {
  const witnessMap: Record<string, (states: Record<string, unknown>[]) => void> = {
    "W11-01": replayWarPrepTrace,
    "W11-02": replayWarPrepTrace,
    "W11-03": replayWarPrepTrace,
    "W11-04": replayWarPrepTrace,
    "W11-05": replayFogTrace,
  }

  for (const [name, runner] of Object.entries(witnessMap)) {
    const file = join(FIXTURES_DIR, `${name}.itf.json`)
    it.runIf(existsSync(file) || REQUIRE_TRACES)(`TLC Witness ${name} を TS エンジンで完全再生する`, () => {
      expect(existsSync(file), `${file} が未生成です（npm run quint:verify:f11 で生成）`).toBe(true)
      runner(loadStates(file))
    })
  }

  const tracesPresent = existsSync(TRACES_DIR)
  it.runIf(tracesPresent || REQUIRE_TRACES)("Quint --mbt トレース群（artifacts/f11-traces）を TS エンジンで完全再生する", () => {
    expect(tracesPresent, `${TRACES_DIR} がありません（npm run mbt:f11:traces で生成）`).toBe(true)
    const files = readdirSync(TRACES_DIR).filter((f) => f.endsWith(".itf.json")).sort()
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const states = loadStates(join(TRACES_DIR, file))
      if (file.startsWith("f11_war_prep_machine-")) replayWarPrepTrace(states)
      else if (file.startsWith("f11_fog_machine-")) replayFogTrace(states)
      else throw new Error(`未知の F11 トレース: ${file}`)
    }
  })
})
