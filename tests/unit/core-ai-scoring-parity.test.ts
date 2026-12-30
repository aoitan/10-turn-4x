// Issue #27（M17-D01）: AI の採点式は 2 経路を残す（M10 互換の旧式経路 / 汎用評価経路）。
// 旧式経路は戦闘ダメージを ai.ts 内の式で独自に見積もるため、エンジン側に攻撃修飾が増えると片側だけ漏れる（#5 の戦支度 +1 の前例）。
// ここでは攻撃修飾ごとに、エンジンが実際に与える先制ダメージ（クリティカルなし）を正解にして、
// 各経路の AI が「ちょうど倒せる HP なら撃破」「1 多ければ撃破しない」と判断するかを確かめ、見積もりのずれを自動検出する。
import { describe, expect, it } from "vitest"
import { hasExtendedScoringEffects, rankAiCandidates } from "../../src/core/ai.ts"
import type { AiDecisionContext } from "../../src/core/ai.ts"
import { buildAiDecisionContext } from "../../src/core/ai-runner.ts"
import type { CivAbilityId } from "../../src/core/civ-abilities.ts"
import { applyCommand, createInitialStateFromIsland } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { STATIC_MODIFIER_KINDS } from "../../src/core/effects.ts"
import type { PublicRulesetView } from "../../src/core/extension-types.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { IslandId } from "../../src/core/islands/index.ts"
import { freezeState } from "../../src/core/resolver.ts"
import type { TileId } from "../../src/core/types.ts"

/** 旧式経路の対象島（拡張効果なし）。 */
const LEGACY_ISLANDS = ["astral_sanctuary", "classic_mediterranean"] as const satisfies readonly IslandId[]
const ATTACKER_TILE = 8
const MELEE_TARGET = 7

/** stripped: ruleset を省いた文脈。buildView が必ず M10 の旧式採点（ruleset=null）に落ちる（修飾の取りこぼしを示す対照）。 */
type Path = "legacy" | "generic" | "stripped"
type AttackKind = "melee" | "ranged"
/** 先制ダメージに効く修飾（設定値・効果種）。新しい修飾を足したら、下の SCENARIOS にも対応する行を足す。 */
type Modifier =
  | "hillAttackBonus"
  | "forestDefenseReduction"
  | "defenseFacilityReduction"
  | "warPrepAttackBonus"
  | "CombatAtkMod"
  | "CombatDefMod"
  | "IgnoreTerrainDefense"

interface Scenario {
  readonly label: string
  readonly attack: AttackKind
  readonly covers: readonly Modifier[]
  readonly attackerHill?: boolean
  readonly targetForest?: boolean
  readonly targetDefense?: boolean
  readonly warPrep?: number
  /** 自軍の接続領に「鉄（近接攻撃 +1）」の資源スロットを置く（CombatAtkMod melee_all・connectedEmpire）。 */
  readonly ironAttack?: boolean
  /** 相手の接続領に「甲殻菌床（防御 +1。CombatDefMod connectedEmpire）」の資源スロットを置く（spore_veins 用）。 */
  readonly targetChitin?: boolean
  readonly abilities?: readonly CivAbilityId[]
  /** エンジンが与える先制ダメージ（シナリオが意図どおり修飾を効かせていることの確認）。 */
  readonly expectedDamage: number
}

const SCENARIOS: readonly Scenario[] = [
  { label: "近接・修飾なし", attack: "melee", covers: [], expectedDamage: 3 },
  { label: "近接・丘（駐留）", attack: "melee", covers: ["hillAttackBonus", "CombatAtkMod"], attackerHill: true, expectedDamage: 4 },
  { label: "近接・相手が森", attack: "melee", covers: ["forestDefenseReduction", "CombatDefMod"], targetForest: true, expectedDamage: 2 },
  { label: "近接・相手が防衛施設", attack: "melee", covers: ["defenseFacilityReduction", "CombatDefMod"], targetDefense: true, expectedDamage: 2 },
  { label: "近接・戦支度", attack: "melee", covers: ["warPrepAttackBonus"], warPrep: 1, expectedDamage: 4 },
  { label: "近接・鉄（接続領の攻撃 +1）", attack: "melee", covers: ["CombatAtkMod"], ironAttack: true, expectedDamage: 4 },
  { label: "近接・森＋森裂き", attack: "melee", covers: ["IgnoreTerrainDefense"], targetForest: true, abilities: ["forest_breaker"], expectedDamage: 3 },
  {
    label: "近接・全部（丘＋戦支度＋鉄、相手は森＋防衛施設）",
    attack: "melee",
    covers: ["hillAttackBonus", "warPrepAttackBonus", "CombatAtkMod", "forestDefenseReduction", "defenseFacilityReduction"],
    attackerHill: true,
    warPrep: 1,
    ironAttack: true,
    targetForest: true,
    targetDefense: true,
    expectedDamage: 4,
  },
  { label: "射撃・修飾なし", attack: "ranged", covers: [], expectedDamage: 2 },
  { label: "射撃・丘（駐留）", attack: "ranged", covers: ["hillAttackBonus"], attackerHill: true, expectedDamage: 3 },
  { label: "射撃・戦支度", attack: "ranged", covers: ["warPrepAttackBonus"], warPrep: 1, expectedDamage: 3 },
  { label: "射撃・相手が森", attack: "ranged", covers: ["forestDefenseReduction"], targetForest: true, expectedDamage: 1 },
  { label: "射撃・相手が防衛施設", attack: "ranged", covers: ["defenseFacilityReduction"], targetDefense: true, expectedDamage: 1 },
  { label: "射撃・鉄は近接専用で効かない", attack: "ranged", covers: [], ironAttack: true, expectedDamage: 2 },
  // 能力装備時は buildView が ctx.playerAbilities を見て汎用経路を選ぶので、legacy/generic の両方が同じ汎用経路になる（下の「能力装備時の経路」の検査で確認する）。
  { label: "射撃・森＋森裂き", attack: "ranged", covers: ["IgnoreTerrainDefense"], targetForest: true, abilities: ["forest_breaker"], expectedDamage: 2 },
  { label: "射撃・丘＋戦支度＋相手が森", attack: "ranged", covers: ["hillAttackBonus", "warPrepAttackBonus", "forestDefenseReduction"], attackerHill: true, warPrep: 1, targetForest: true, expectedDamage: 3 },
]

/** 拡張効果を持つ島（spore_veins）は常に汎用経路。接続領由来の防御修飾（CombatDefMod connectedEmpire）を近接・射撃で確かめる。 */
const SPORE_ISLAND = "spore_veins" as const satisfies IslandId
const SPORE_SCENARIOS: readonly Scenario[] = [
  { label: "近接・修飾なし", attack: "melee", covers: [], expectedDamage: 3 },
  { label: "近接・相手の接続領に甲殻菌床（防御 +1）", attack: "melee", covers: ["CombatDefMod"], targetChitin: true, expectedDamage: 2 },
  { label: "射撃・修飾なし", attack: "ranged", covers: [], expectedDamage: 2 },
  { label: "射撃・相手の接続領に甲殻菌床（防御 +1）", attack: "ranged", covers: ["CombatDefMod"], targetChitin: true, expectedDamage: 1 },
]

// ---- 盤面 ----

function rangedTarget(state: EngineState): TileId {
  const g = state.board.graph
  const near = new Set<TileId>([ATTACKER_TILE, ...g.neighbors(ATTACKER_TILE)])
  const two = [...new Set(g.neighbors(ATTACKER_TILE).flatMap((n) => [...g.neighbors(n)]))]
    .filter((t) => !near.has(t) && state.tiles[t].terrain === "Land" && !Object.values(state.units).some((u) => u.pos === t))
    .sort((a, b) => a - b)
  if (two.length === 0) throw new Error("距離 2 の陸マスがない")
  return two[0]
}

function scenarioState(islandId: IslandId, sc: Scenario, defenderHp: number): { readonly state: EngineState; readonly target: TileId } {
  const manifest = getCoreIslandManifest(islandId)
  const civ = Object.keys(manifest.ruleset.civilizations)[0]
  const base = createInitialStateFromIsland(manifest, { civA: civ, civB: civ, rngSeed: 20409999 })
  const target = sc.attack === "melee" ? MELEE_TARGET : rangedTarget(base)
  const tiles = { ...base.tiles }
  tiles[ATTACKER_TILE] = { ...tiles[ATTACKER_TILE], feature: sc.attackerHill === true ? "Hill" : "Plain", facilities: [], resourceSlotId: null }
  tiles[target] = {
    ...tiles[target],
    feature: sc.targetForest === true ? "Forest" : "Plain",
    resourceSlotId: null,
    owner: sc.targetDefense === true ? "B" : null,
    facilities: sc.targetDefense === true ? ["Defense"] : [],
  }
  const ironTile = base.connectedTiles.A.find((t) => tiles[t].feature === "Resource")
  if (ironTile === undefined) throw new Error("自軍の接続領に資源スロットがない")
  if (sc.ironAttack === true) tiles[ironTile] = { ...tiles[ironTile], resourceSlotId: "iron_atk" }
  if (sc.targetChitin === true) {
    const chitinTile = base.connectedTiles.B.find((t) => tiles[t].feature === "Resource")
    if (chitinTile === undefined) throw new Error("相手の接続領に資源スロットがない")
    tiles[chitinTile] = { ...tiles[chitinTile], resourceSlotId: "spore_chitin" }
  }
  const state = freezeState({
    ...base,
    // クリティカルを切り、霧を外して（両部隊が常に見える）見積もりだけを比べる。
    config: { ...base.config, critRatePercent: 0, fogEnabled: false },
    tiles,
    techs: { ...base.techs, A: sc.attack === "ranged" ? [...new Set([...base.techs.A, "Combat" as const])] : base.techs.A },
    units: {
      ...base.units,
      A0: {
        ...base.units.A0,
        pos: ATTACKER_TILE,
        stationedAtTurnStart: ATTACKER_TILE,
        visitedThisTurn: [ATTACKER_TILE],
        hp: base.config.initialHp,
        ...(sc.warPrep !== undefined ? { warPrepBonus: sc.warPrep } : {}),
      },
      B0: { ...base.units.B0, pos: target, stationedAtTurnStart: target, hp: defenderHp },
    },
    ...(sc.abilities !== undefined ? { playerAbilities: { A: sc.abilities, B: [] } } : {}),
  })
  return { state, target }
}

function engineDamage(islandId: IslandId, sc: Scenario): number {
  const { state, target } = scenarioState(islandId, sc, 99)
  const res = applyCommand(state, { kind: sc.attack === "melee" ? "MeleeAttack" : "RangedAttack", unitId: "A0", targetTile: target })
  if (!res.ok) throw new Error(`攻撃が拒否された: ${res.reason}`)
  const ev = res.events.find((e) => e.kind === "MeleeCombatResolved" || e.kind === "RangedCombatResolved")
  if (ev === undefined || !("attackerDamageDealt" in ev)) throw new Error("戦闘イベントがない")
  return ev.attackerDamageDealt
}

// ---- 経路 ----

/** 誰も装備しない非標準効果の文明を足して、M10 互換島でも汎用評価経路を通す（Issue #27 の A/B 計測と同じ手段）。 */
function withGenericProbe(ctx: AiDecisionContext): AiDecisionContext {
  const ruleset = ctx.ruleset as PublicRulesetView
  const probe = { id: "__parity_probe", labelKey: "parity.probe", effects: [{ kind: "AutoHealMod", delta: 1, scope: "connectedEmpire", stackKey: "parity-probe" }] }
  return { ...ctx, ruleset: { ...ruleset, civilizations: { ...ruleset.civilizations, __parity_probe: probe } } as unknown as PublicRulesetView }
}

function contextOf(state: EngineState, path: Path): AiDecisionContext {
  const ctx = buildAiDecisionContext(state, "A")
  if (path === "stripped") {
    const { ruleset: _omit, ...rest } = ctx
    return rest
  }
  return path === "generic" ? withGenericProbe(ctx) : ctx
}

/** 経路 path の AI が、その攻撃を撃破と見るか（候補に無ければ null）。 */
function aiPredictsKill(islandId: IslandId, sc: Scenario, path: Path, defenderHp: number): boolean | null {
  const { state, target } = scenarioState(islandId, sc, defenderHp)
  const kind = sc.attack === "melee" ? "MeleeAttack" : "RangedAttack"
  const cand = rankAiCandidates(contextOf(state, path), "balanced").find(
    (d) => d.command.kind === kind && "unitId" in d.command && d.command.unitId === "A0" && d.command.targetTile === target,
  )
  return cand === undefined ? null : cand.reason.includes("撃破")
}

describe("Issue #27: 攻撃修飾が旧式・汎用の両採点経路へ漏れなく反映される", () => {
  it("シナリオ表が先制ダメージに効く修飾（設定値・戦闘効果種）をすべて覆う", () => {
    // 先制の与ダメージを動かす効果種（CounterAtkMod は反撃側だけに効くので対象外）。
    const firstStrikeKinds = STATIC_MODIFIER_KINDS.filter((k) => k === "CombatAtkMod" || k === "CombatDefMod" || k === "IgnoreTerrainDefense")
    const required: readonly Modifier[] = [
      "hillAttackBonus",
      "forestDefenseReduction",
      "defenseFacilityReduction",
      "warPrepAttackBonus",
      ...firstStrikeKinds,
    ]
    const covered = new Set(SCENARIOS.flatMap((s) => s.covers))
    for (const m of required) expect(covered.has(m), m).toBe(true)
  })

  for (const islandId of LEGACY_ISLANDS) {
    describe(islandId, () => {
      it("既定の文脈は旧式経路（拡張効果なし）、探針つきは汎用評価経路になる", () => {
        const { state } = scenarioState(islandId, SCENARIOS[0], 4)
        const legacy = contextOf(state, "legacy")
        const generic = contextOf(state, "generic")
        expect(hasExtendedScoringEffects(legacy.ruleset!, legacy.config, legacy.observation)).toBe(false)
        expect(hasExtendedScoringEffects(generic.ruleset!, generic.config, generic.observation)).toBe(true)
      })

      for (const sc of SCENARIOS) {
        it(`${sc.label}: エンジンの先制ダメージ ${sc.expectedDamage} を両経路が同じく見積もる`, () => {
          const damage = engineDamage(islandId, sc)
          expect(damage).toBe(sc.expectedDamage)
          for (const path of ["legacy", "generic"] as const) {
            expect(aiPredictsKill(islandId, sc, path, damage), `${path}: HP ${damage} は撃破`).toBe(true)
            expect(aiPredictsKill(islandId, sc, path, damage + 1), `${path}: HP ${damage + 1} は撃破しない`).toBe(false)
          }
        })
      }
    })
  }

  describe("能力装備時の経路（Major 1: 射撃・近接の IgnoreTerrainDefense）", () => {
    const withAbility = SCENARIOS.filter((sc) => sc.abilities !== undefined)
    it("能力を装備するシナリオが近接・射撃の両方にある", () => {
      expect(new Set(withAbility.map((sc) => sc.attack))).toEqual(new Set(["melee", "ranged"]))
    })
    for (const islandId of LEGACY_ISLANDS) {
      for (const sc of withAbility) {
        it(`${islandId} ${sc.label}: playerAbilities だけで汎用経路に切り替わり、ruleset を省くと森裂きが効かず見積もりが変わる`, () => {
          const { state, target } = scenarioState(islandId, sc, 99)
          const legacy = contextOf(state, "legacy")
          // 拡張効果は無い（hasExtendedScoringEffects=false）のに、能力装備だけで ruleset を採点に使う経路になる。
          expect(hasExtendedScoringEffects(legacy.ruleset!, legacy.config, legacy.observation)).toBe(false)
          expect(legacy.playerAbilities?.A).toEqual(sc.abilities)
          const damage = engineDamage(islandId, sc)
          // legacy（既定の文脈）＝ generic：どちらも森裂きを含めた正しい境界で撃破を判定する。
          expect(aiPredictsKill(islandId, sc, "legacy", damage), "legacy は能力装備で汎用経路").toBe(true)
          expect(aiPredictsKill(islandId, sc, "generic", damage)).toBe(true)
          expect(aiPredictsKill(islandId, sc, "legacy", damage + 1)).toBe(false)
          // 対照: ruleset を省くと旧式採点になり、森防御を打ち消せずダメージを 1 少なく見積もる（HP=damage で撃破と見ない）。
          expect(aiPredictsKill(islandId, sc, "stripped", damage), "stripped は森裂きを知らない").toBe(false)
          expect(target).toBeGreaterThanOrEqual(0)
        })
      }
    }
  })

  describe("接続領由来の CombatDefMod と候補生成（Minor 3）", () => {
    it("spore_veins は拡張効果を持ち、既定の文脈が汎用経路になる", () => {
      const { state } = scenarioState(SPORE_ISLAND, SPORE_SCENARIOS[0], 4)
      const ctx = contextOf(state, "legacy")
      expect(hasExtendedScoringEffects(ctx.ruleset!, ctx.config, ctx.observation)).toBe(true)
    })

    for (const sc of SPORE_SCENARIOS) {
      it(`spore_veins ${sc.label}: エンジンの先制ダメージ ${sc.expectedDamage} を汎用経路が正確に見積もる`, () => {
        const damage = engineDamage(SPORE_ISLAND, sc)
        expect(damage).toBe(sc.expectedDamage)
        expect(aiPredictsKill(SPORE_ISLAND, sc, "generic", damage), `HP ${damage} は撃破`).toBe(true)
        expect(aiPredictsKill(SPORE_ISLAND, sc, "generic", damage + 1), `HP ${damage + 1} は撃破しない`).toBe(false)
        if (sc.targetChitin === true) {
          // 対照: 旧式採点（ruleset なし）は接続領由来の防御 +1 を知らず、HP=damage+1 を撃破と誤る。
          expect(aiPredictsKill(SPORE_ISLAND, sc, "stripped", damage + 1), "旧式採点は防御 +1 を取りこぼす").toBe(true)
        }
      })
    }

    it("未領有の資源マスの StepMove 採点が経路で変わる（汎用経路だけが islandTileOwnershipValue を足す）", () => {
      const sc = SPORE_SCENARIOS.find((s) => s.attack === "ranged" && s.targetChitin !== true)!
      const { state } = scenarioState(SPORE_ISLAND, sc, 4)
      const tiles = { ...state.tiles }
      // A0 の隣（7）を未領有の光胞子嚢（科学）にする。盤面の他の部分は同じ。
      tiles[MELEE_TARGET] = { ...tiles[MELEE_TARGET], feature: "Resource", resourceSlotId: "spore_sac", owner: null, facilities: [] }
      const moved = freezeState({ ...state, tiles })
      const scoreOf = (path: Path): number | undefined =>
        rankAiCandidates(contextOf(moved, path), "balanced").find(
          (d) => d.command.kind === "StepMove" && d.command.unitId === "A0" && d.command.toTile === MELEE_TARGET,
        )?.score
      const generic = scoreOf("generic")
      const stripped = scoreOf("stripped")
      expect(generic).toBeDefined()
      expect(stripped).toBeDefined()
      // 向き（高い・低い）は旧式の資源評価との差し引きで決まるので主張しない。経路の切替が候補生成の採点へ届くことだけを確かめる。
      expect(generic, "経路によって採点が異なる（汎用は資源スペック由来の価値で評価）").not.toBe(stripped)
    })
  })
})
