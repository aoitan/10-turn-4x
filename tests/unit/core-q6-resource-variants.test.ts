// M7c Q6 実験用資源バリエーション（resourceVariants）の仕様検証:
// - 既定値は全 5 プリセットで {}（凍結済み）であり、従来挙動と完全互換。
// - grain / ore1 / ore2 / iron_recruit / iron_heal / iron_atk の産出・局所非累積ボーナス・霧境界 AI 連携を検証する。
import { describe, expect, it } from "vitest"
import {
  attackUnit,
  buildAiDecisionContext,
  endPlayerTurn,
  rankAiCandidates,
  recruitUnit,
  validateRecruitUnit,
} from "../../src/core/engine.ts"
import {
  applyAutoHeal,
  firstArrivalScienceOf,
  firstArrivalTreasuryOf,
  getEffectiveMeleeAttackPower,
  getEffectiveRecruitCost,
  stableScienceOf,
  stableTreasuryOf,
} from "../../src/core/economy.ts"
import type { EventSink } from "../../src/core/events.ts"
import {
  DEFAULT_RULE_CONFIG,
  M3_RULE_CONFIG,
  M4A_RULE_CONFIG,
  M4B_RULE_CONFIG,
  M5A_RULE_CONFIG,
  M8_RULE_CONFIG,
  M9_RULE_CONFIG,
  RESOURCE_VARIANTS,
  createRuleConfig,
} from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { PlayerId, TileId, TileState } from "../../src/core/types.ts"
import { craftB, init7b, ok } from "./helpers/m4b-craft.ts"

function findPathTo(state: ReturnType<typeof init7b>, start: TileId, goal: TileId): TileId[] {
  const queue: TileId[] = [start]
  const prev = new Map<TileId, TileId | null>([[start, null]])
  while (queue.length > 0) {
    const cur = queue.shift()!
    if (cur === goal) break
    for (const next of state.board.graph.neighbors(cur)) {
      if (prev.has(next)) continue
      if (state.board.graph.getTerrain(next) !== "Land") continue
      prev.set(next, cur)
      queue.push(next)
    }
  }
  const path: TileId[] = []
  for (let cur: TileId | null | undefined = goal; cur !== null && cur !== undefined; cur = prev.get(cur)) {
    path.push(cur)
  }
  return path.reverse()
}

function connectOwners(base: ReturnType<typeof init7b>, player: PlayerId, target: TileId, init: Record<TileId, PlayerId | null> = {}): Record<TileId, PlayerId | null> {
  const out = { ...init }
  for (const t of findPathTo(base, base.board.capitals[player], target)) {
    out[t] = player
  }
  return out
}

const makeResourceTile = (id: TileId): TileState => ({
  id,
  terrain: "Land",
  feature: "Resource",
  owner: "A",
  traffic: 1,
  hasRoad: false,
  harvestedThisTurn: false,
  ruinsExplored: false,
  facilities: [],
})

describe("RESOURCE_VARIANTS と RuleConfig.resourceVariants 境界検証", () => {
  const presets: ReadonlyArray<readonly [string, RuleConfig]> = [
    ["DEFAULT_RULE_CONFIG", DEFAULT_RULE_CONFIG],
    ["M9_RULE_CONFIG", M9_RULE_CONFIG],
    ["M8_RULE_CONFIG", M8_RULE_CONFIG],
    ["M5A_RULE_CONFIG", M5A_RULE_CONFIG],
    ["M4B_RULE_CONFIG", M4B_RULE_CONFIG],
    ["M4A_RULE_CONFIG", M4A_RULE_CONFIG],
    ["M3_RULE_CONFIG", M3_RULE_CONFIG],
  ]

  it("RESOURCE_VARIANTS が 11 種の凍結タプルであり、全 7 プリセットの resourceVariants が空の凍結オブジェクト", () => {
    expect(RESOURCE_VARIANTS).toEqual([
      "grain",
      "ore1",
      "ore2",
      "iron_recruit",
      "iron_heal",
      "iron_atk",
      "iron_recruit_0t",
      "iron_heal_0t",
      "iron_fac_0t",
      "ore_front",
      "iron_rec_sci",
    ])
    expect(Object.isFrozen(RESOURCE_VARIANTS)).toBe(true)
    for (const [name, config] of presets) {
      expect(config.resourceVariants, name).toEqual({})
      expect(Object.isFrozen(config.resourceVariants), name).toBe(true)
    }
  })

  it("undefined は {} を継承し、正常値は凍結・防御的コピーされ、不正値は RangeError", () => {
    const inherited = createRuleConfig({ resourceVariants: undefined })
    expect(inherited.resourceVariants).toEqual({})
    expect(Object.isFrozen(inherited.resourceVariants)).toBe(true)

    const input: Record<number, "grain" | "ore1" | "iron_recruit"> = { 1: "grain", 11: "ore1", 24: "iron_recruit" }
    const created = createRuleConfig({ resourceVariants: input })
    input[1] = "ore1"
    expect(created.resourceVariants).toEqual({ 1: "grain", 11: "ore1", 24: "iron_recruit" })
    expect(Object.isFrozen(created.resourceVariants)).toBe(true)

    const badValues: unknown[] = [
      null,
      [],
      ["grain"],
      "grain",
      123,
      true,
      { "-1": "grain" },
      { "1.5": "grain" },
      { abc: "grain" },
      { "01": "grain" },
      { 1: "gold" },
      { 1: 123 },
      { 1: null },
    ]
    for (const bad of badValues) {
      expect(() => createRuleConfig({ resourceVariants: bad } as unknown as Partial<RuleConfig>)).toThrow(RangeError)
    }
  })
})

describe("資源バリアント別の先着・安定産出と後方互換", () => {
  it("grain（麦）は資金ボーナスを維持し、科学は resourceScienceConnected > 0 でも常に 0", () => {
    const config = createRuleConfig({
      resourceScienceConnected: 2,
      resourceScienceEnclave: 1,
      resourceFirstArrivalScience: 1,
      resourceVariants: { 10: "grain" },
    })
    const tile = makeResourceTile(10)
    expect(firstArrivalTreasuryOf(tile, config)).toBe(config.firstArrivalIncome + config.resourceFirstArrivalTreasury)
    expect(firstArrivalScienceOf(tile, config)).toBe(0)
    expect(stableTreasuryOf(tile, true, config)).toBe(config.connectedIncome + config.resourceBonusTreasury)
    expect(stableTreasuryOf(tile, false, config)).toBe(config.enclaveIncome + config.resourceEnclaveBonusTreasury)
    expect(stableScienceOf(tile, true, false, config)).toBe(0)
    expect(stableScienceOf(tile, false, false, config)).toBe(0)
  })

  it("ore1 / ore2（鉱石）は資金ボーナス 0・科学は先着+1 / 接続+1または+2 / 飛地+1", () => {
    const config = createRuleConfig({
      resourceFirstArrivalTreasury: 3,
      resourceBonusTreasury: 4,
      resourceEnclaveBonusTreasury: 2,
      resourceScienceConnected: 0,
      resourceScienceEnclave: 0,
      resourceFirstArrivalScience: 0,
      resourceVariants: { 10: "ore1", 11: "ore2" },
    })
    const t1 = makeResourceTile(10)
    const t2 = makeResourceTile(11)
    for (const tile of [t1, t2]) {
      expect(firstArrivalTreasuryOf(tile, config)).toBe(config.firstArrivalIncome)
      expect(firstArrivalScienceOf(tile, config)).toBe(1)
      expect(stableTreasuryOf(tile, true, config)).toBe(config.connectedIncome)
      expect(stableTreasuryOf(tile, false, config)).toBe(config.enclaveIncome)
      expect(stableScienceOf(tile, false, false, config)).toBe(1)
    }
    expect(stableScienceOf(t1, true, false, config)).toBe(1)
    expect(stableScienceOf(t2, true, false, config)).toBe(2)
  })

  it("iron_recruit / iron_heal は資金先着+1・接続+1・飛地0・科学0、iron_atk は資金・科学とも 0", () => {
    const config = createRuleConfig({
      resourceFirstArrivalTreasury: 2,
      resourceBonusTreasury: 3,
      resourceEnclaveBonusTreasury: 2,
      resourceScienceConnected: 2,
      resourceFirstArrivalScience: 2,
      resourceVariants: { 10: "iron_recruit", 11: "iron_heal", 12: "iron_atk" },
    })
    for (const id of [10, 11] as const) {
      const tile = makeResourceTile(id)
      expect(firstArrivalTreasuryOf(tile, config)).toBe(config.firstArrivalIncome + 1)
      expect(firstArrivalScienceOf(tile, config)).toBe(0)
      expect(stableTreasuryOf(tile, true, config)).toBe(config.connectedIncome + 1)
      expect(stableTreasuryOf(tile, false, config)).toBe(config.enclaveIncome)
      expect(stableScienceOf(tile, true, false, config)).toBe(0)
      expect(stableScienceOf(tile, false, false, config)).toBe(0)
    }
    const atkTile = makeResourceTile(12)
    expect(firstArrivalTreasuryOf(atkTile, config)).toBe(config.firstArrivalIncome)
    expect(firstArrivalScienceOf(atkTile, config)).toBe(0)
    expect(stableTreasuryOf(atkTile, true, config)).toBe(config.connectedIncome)
    expect(stableTreasuryOf(atkTile, false, config)).toBe(config.enclaveIncome)
    expect(stableScienceOf(atkTile, true, false, config)).toBe(0)
    expect(stableScienceOf(atkTile, false, false, config)).toBe(0)
  })

  it("resourceVariants: {}（後方互換）では従来の RuleConfig 値がそのまま使われる", () => {
    const config = createRuleConfig({
      resourceScienceConnected: 2,
      resourceScienceEnclave: 1,
      resourceFirstArrivalScience: 1,
      resourceVariants: {},
    })
    const tile = makeResourceTile(10)
    expect(firstArrivalTreasuryOf(tile, config)).toBe(config.firstArrivalIncome + config.resourceFirstArrivalTreasury)
    expect(firstArrivalScienceOf(tile, config)).toBe(1)
    expect(stableTreasuryOf(tile, true, config)).toBe(config.connectedIncome + config.resourceBonusTreasury)
    expect(stableScienceOf(tile, true, false, config)).toBe(2)
    expect(stableScienceOf(tile, false, false, config)).toBe(1)
  })
})

describe("iron_recruit（徴兵コスト -2・非累積）と AI 連携", () => {
  it("接続領有中の iron_recruit で徴兵費が 6（非累積）、飛地や相手領有では 8、AI 候補とも整合する", () => {
    const probe = init7b()
    const resources = probe.board.graph.tileIds
      .filter((t) => probe.tiles[t]?.feature === "Resource")
      .sort((a, b) => findPathTo(probe, probe.board.capitals.A, a).length - findPathTo(probe, probe.board.capitals.A, b).length)
    const r0 = resources[0]!
    const r1 = resources[1]!
    const farResource = resources[resources.length - 1]!

    // 1) 接続 iron_recruit 1マス: 徴兵費 6・資金 6 で徴兵成功・2マスでも同じく 6（非累積）
    const baseConnected = init7b({
      fogEnabled: true,
      recruitCost: 8,
      resourceVariants: { [r0]: "iron_recruit", [r1]: "iron_recruit" },
    })
    const oneIron = craftB(baseConnected, {
      treasury: { A: 6, B: 6 },
      owners: connectOwners(baseConnected, "A", r0),
      units: { A0: { pos: probe.board.capitals.A } },
    })
    expect(getEffectiveRecruitCost(oneIron, "A")).toBe(6)
    expect(getEffectiveRecruitCost(oneIron, "B")).toBe(8)
    expect(validateRecruitUnit(oneIron).ok).toBe(true)

    const recruited = ok(recruitUnit(oneIron))
    expect(recruited.state.treasury.A).toBe(0)
    expect(recruited.events).toContainEqual(expect.objectContaining({ kind: "UnitRecruited", cost: 6, newTreasury: 0 }))

    const twoIrons = craftB(baseConnected, {
      treasury: { A: 6 },
      owners: connectOwners(baseConnected, "A", r1, connectOwners(baseConnected, "A", r0)),
    })
    expect(getEffectiveRecruitCost(twoIrons, "A")).toBe(6)

    // 霧あり AI も資金 6 で徴兵候補を出す
    const aiWithIron = rankAiCandidates(buildAiDecisionContext(oneIron, "A"), "balanced")
    expect(aiWithIron.some((c) => c.command.kind === "Recruit")).toBe(true)

    // 2) 飛地 iron_recruit は無効（コスト 8・資金 6 なら拒否・AI も候補に出さない）
    const baseEnclave = init7b({
      fogEnabled: true,
      recruitCost: 8,
      resourceVariants: { [farResource]: "iron_recruit" },
    })
    const enclaveState = craftB(baseEnclave, {
      treasury: { A: 6 },
      owners: { [farResource]: "A" },
    })
    expect(enclaveState.connectedTiles.A.includes(farResource)).toBe(false)
    expect(getEffectiveRecruitCost(enclaveState, "A")).toBe(8)
    const validation = validateRecruitUnit(enclaveState)
    expect(validation.ok).toBe(false)
    if (!validation.ok) expect(validation.reason).toBe("InsufficientTreasury")
    const aiNoIron = rankAiCandidates(buildAiDecisionContext(enclaveState, "A"), "balanced")
    expect(aiNoIron.some((c) => c.command.kind === "Recruit")).toBe(false)
  })
})

describe("iron_heal（自動回復 +1・非累積）", () => {
  it("接続領有中の iron_heal で自動回復量が healAmount + 1（非累積・上限 initialHp）、飛地は無効", () => {
    const probe = init7b()
    const resources = probe.board.graph.tileIds
      .filter((t) => probe.tiles[t]?.feature === "Resource")
      .sort((a, b) => findPathTo(probe, probe.board.capitals.A, a).length - findPathTo(probe, probe.board.capitals.A, b).length)
    const r0 = resources[0]!
    const r1 = resources[1]!
    const farResource = resources[resources.length - 1]!

    // applyAutoHeal 直接検証（2マス接続でも +1 のみ、上限 initialHp）
    const twoIronConfig = createRuleConfig({
      initialHp: 4,
      healAmount: 1,
      resourceVariants: { [r0]: "iron_heal", [r1]: "iron_heal" },
    })
    const twoBase = init7b({ initialHp: 4, healAmount: 1, resourceVariants: twoIronConfig.resourceVariants })
    const healedState = craftB(twoBase, {
      owners: connectOwners(twoBase, "A", r1, connectOwners(twoBase, "A", r0)),
      units: { A0: { pos: probe.board.capitals.A, hp: 1 }, A1: { pos: probe.board.capitals.A + 1, hp: 3 } },
    })
    const sink: EventSink = { push() {} }
    const healedUnits = applyAutoHeal(healedState.units, healedState.connectedTiles, "A", twoIronConfig, sink, healedState.tiles)
    expect(healedUnits.A0.hp).toBe(3)
    expect(healedUnits.A1.hp).toBe(4)

    // endPlayerTurn 経由（1マス接続）
    const base = init7b({
      initialHp: 4,
      healAmount: 1,
      resourceVariants: { [r0]: "iron_heal" },
    })
    const turnState = craftB(base, {
      owners: connectOwners(base, "A", r0),
      units: { A0: { pos: probe.board.capitals.A, hp: 1 } },
    })
    const ended = ok(endPlayerTurn(turnState))
    expect(ended.state.units.A0.hp).toBe(3)

    // 飛地の iron_heal は回復増なし（+1 のみ）
    const enclaveBase = init7b({ initialHp: 4, healAmount: 1, resourceVariants: { [farResource]: "iron_heal" } })
    const enclaveState = craftB(enclaveBase, {
      owners: { [farResource]: "A" },
      units: { A0: { pos: probe.board.capitals.A, hp: 1 } },
    })
    expect(enclaveState.connectedTiles.A.includes(farResource)).toBe(false)
    const enclaveEnded = ok(endPlayerTurn(enclaveState))
    expect(enclaveEnded.state.units.A0.hp).toBe(2)
  })
})

describe("iron_atk（近接攻撃力 +1・非累積）", () => {
  it("接続領有中の iron_atk で攻撃側先制・防御側反撃がそれぞれ +1（非累積）、飛地は無効", () => {
    const probe = init7b()
    const resources = probe.board.graph.tileIds
      .filter((t) => probe.tiles[t]?.feature === "Resource")
      .sort((a, b) => findPathTo(probe, probe.board.capitals.A, a).length - findPathTo(probe, probe.board.capitals.A, b).length)
    const r0 = resources[0]!
    const r1 = resources[1]!
    const bFarResource = resources[resources.length - 1]!

    const plainTargets = probe.board.graph.tileIds.filter(
      (t) =>
        t !== probe.board.capitals.A &&
        t !== probe.board.capitals.B &&
        probe.board.graph.getTerrain(t) === "Land" &&
        probe.board.graph.getLandFeature(t) === "Plain",
    )
    const aTile = plainTargets.find((t) => probe.board.graph.neighbors(t).some((n) => plainTargets.includes(n)))!
    const bTile = probe.board.graph.neighbors(aTile).find((n) => plainTargets.includes(n))!

    // A は r0, r1 の 2マス接続 iron_atk、B は r0(初期遠い側=bFarResourceをA側飛地にするか、逆側を使う)。
    // ここでは r0 は A 首都の近く・B 首都からは遠いので、[r0]: "B" を B の飛地にする。
    const bEnclaveRes = r0
    const config = createRuleConfig({
      attackPower: 2,
      initialHp: 6,
      critRatePercent: 0,
      resourceVariants: { [r0]: "iron_atk", [r1]: "iron_atk", [bFarResource]: "iron_atk" },
    })
    const base = init7b(config)
    // A だけ r1, bFarResource? いいえ、r0, r1 が A に近い2つで、B には r0 が遠いとは限らないが、
    // A は [r0, r1] を接続所有し、B には何も繋げない状態でまず比較し、さらに bFarResource を別途飛地にしない場合は B=0マス。
    const s = craftB(base, {
      owners: connectOwners(base, "A", r1, connectOwners(base, "A", r0)),
      units: {
        A0: { pos: aTile, hp: 6 },
        B0: { pos: bTile, hp: 6 },
      },
    })
    expect(s.connectedTiles.B.some((t) => t === bEnclaveRes)).toBe(false)
    expect(getEffectiveMeleeAttackPower(s, "A")).toBe(3)
    expect(getEffectiveMeleeAttackPower(s, "B")).toBe(2)

    const res = ok(attackUnit(s, "A0", bTile))
    expect(res.events).toContainEqual(
      expect.objectContaining({ kind: "MeleeCombatResolved", attackerDamageDealt: 3, defenderCounterDamage: 2 }),
    )
    expect(res.state.units.B0.hp).toBe(3)
    expect(res.state.units.A0.hp).toBe(4)

    // B に A 近くの資源 r0 を 1マスだけ飛地として渡しても、B の反撃は 2 のまま（飛地は無効）
    const sEnclaveB = craftB(base, {
      owners: { ...connectOwners(base, "A", r1), [r0]: "B" },
      units: { A0: { pos: aTile, hp: 6 }, B0: { pos: bTile, hp: 6 } },
    })
    expect(sEnclaveB.connectedTiles.B.includes(r0)).toBe(false)
    expect(getEffectiveMeleeAttackPower(sEnclaveB, "B")).toBe(2)

    // B 側が接続 iron_atk を持つ場合は反撃も +1（=3）
    const sBoth = craftB(base, {
      owners: connectOwners(base, "B", bFarResource, connectOwners(base, "A", r0)),
      units: {
        A0: { pos: aTile, hp: 6 },
        B0: { pos: bTile, hp: 6 },
      },
    })
    const resBoth = ok(attackUnit(sBoth, "A0", bTile))
    expect(resBoth.events).toContainEqual(
      expect.objectContaining({ kind: "MeleeCombatResolved", attackerDamageDealt: 3, defenderCounterDamage: 3 }),
    )
  })
})
