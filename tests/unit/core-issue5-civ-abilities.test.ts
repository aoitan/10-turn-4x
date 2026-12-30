// Issue #5（M16）: 文明能力5種・ドロップ表・装備3/手持ち5・図鑑・共通プロフィール保存・シム対応の検証。
import { describe, expect, it } from "vitest"
import {
  ABILITY_DROP_TABLES,
  CIV_ABILITIES,
  CIV_ABILITY_IDS,
  DROP_ISLAND_IDS,
  DROP_VICTORY_REASONS,
  MAX_EQUIPPED_ABILITIES,
  MAX_INVENTORY_ABILITIES,
  PROFILE_SCHEMA_VERSION,
  countDiscoveredCodex,
  createEmptyPlayerProfile,
  getDropTable,
  getEquippedAbilityIds,
  getIslandDropBiasSummary,
  parsePlayerProfile,
  recordDropToProfile,
  renameCivilization,
  resolveOverflowDiscardNew,
  resolveOverflowReplaceItem,
  rollAbilityDrop,
  serializePlayerProfile,
  toggleEquipAbility,
  validatePlayerAbilities,
} from "../../src/core/civ-abilities.ts"
import { EFFECT_KINDS } from "../../src/core/effects.ts"
import { createInitialStateFromIsland, replayRecord, resolveEconomicVictoryTreasuryFor } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { getEffectiveFacilityCost } from "../../src/core/economy.ts"
import { getTechCost } from "../../src/core/ruleset.ts"
import { factionSources } from "../../src/core/effect-sources.ts"
import { playSimMatch, toSimReplayRecord } from "../../src/sim/policies.ts"
import { BALANCE_SWEEP_VARIANTS } from "../../src/sim/sweep.ts"
import { enumerateObservationLegalCommands } from "../../src/sim/ismcts.ts"
import { buildAiDecisionContext } from "../../src/core/engine.ts"
import { freezeState } from "../../src/core/resolver.ts"
import type { EngineState } from "../../src/core/engine.ts"

describe("Issue #5: 仮5能力の定義と検証", () => {
  it("5能力すべてが既存18効果プリミティブのみで構成され、stackKey が重複しない", () => {
    expect(CIV_ABILITIES).toHaveLength(5)
    const effectKindSet = new Set<string>(EFFECT_KINDS)
    const stackKeys = new Set<string>()
    for (const ab of CIV_ABILITIES) {
      expect(ab.effects.length).toBeGreaterThanOrEqual(1)
      expect(ab.effects.length).toBeLessThanOrEqual(2)
      for (const e of ab.effects) {
        expect(effectKindSet.has(e.kind)).toBe(true)
        if ("stackKey" in e) {
          expect(stackKeys.has(e.stackKey)).toBe(false)
          stackKeys.add(e.stackKey)
        }
      }
    }
  })

  it("validatePlayerAbilities は上限3・既知 ID・重複禁止を強制する", () => {
    expect(validatePlayerAbilities([])).toEqual([])
    expect(validatePlayerAbilities(["pioneer_march", "guild_charter", "arcane_archive"])).toHaveLength(3)
    expect(() => validatePlayerAbilities(["pioneer_march", "guild_charter", "arcane_archive", "forest_breaker"])).toThrow(RangeError)
    expect(() => validatePlayerAbilities(["pioneer_march", "pioneer_march"])).toThrow(RangeError)
    expect(() => validatePlayerAbilities(["unknown_ability"])).toThrow(RangeError)
  })
})

describe("Issue #5: 3島(+互換枠) × 4勝ち方 ドロップ表と抽選", () => {
  it("全島 × 全勝ち方のドロップ表が定義され、確率合計がほぼ100%、同じシードで決定論一致", () => {
    for (const islandId of DROP_ISLAND_IDS) {
      for (const reason of DROP_VICTORY_REASONS) {
        expect(ABILITY_DROP_TABLES[islandId][reason]).toBeDefined()
        const table = getDropTable(islandId, reason)
        expect(table).toHaveLength(CIV_ABILITY_IDS.length)
        const totalPct = table.reduce((s, e) => s + e.percent, 0)
        expect(totalPct).toBeGreaterThan(99)
        expect(totalPct).toBeLessThan(101)
        const d1 = rollAbilityDrop(islandId, reason, 123456)
        const d2 = rollAbilityDrop(islandId, reason, 123456)
        expect(d1).toEqual(d2)
      }
    }
  })

  it("島の偏りと勝ち方の偏り（VP判定は汎用寄り）が反映されている", () => {
    const astralBias = getIslandDropBiasSummary("astral_sanctuary").map((a) => a.id)
    const sporeBias = getIslandDropBiasSummary("spore_veins").map((a) => a.id)
    expect(astralBias).toContain("arcane_archive")
    expect(sporeBias).toContain("forest_breaker")
    expect(getIslandDropBiasSummary("classic_mediterranean")).toEqual([])

    const vpTable = getDropTable("classic_mediterranean", "VpVictory")
    const pct = (id: string) => vpTable.find((e) => e.abilityId === id)!.percent
    expect(pct("pioneer_march")).toBeGreaterThan(pct("forest_breaker"))
    expect(pct("field_logistics")).toBeGreaterThan(pct("arcane_archive"))
  })
})

describe("Issue #5: 装備3・手持ち5・満杯破棄・図鑑・共通プロフィール保存", () => {
  it("手持ち5上限・装備3上限・同一能力重複装備不可・満杯時の破棄と入替でも図鑑に残る", () => {
    let profile = createEmptyPlayerProfile("星渡りの民")
    expect(profile.schemaVersion).toBe(PROFILE_SCHEMA_VERSION)
    expect(profile.civilization.inventory).toHaveLength(0)
    expect(countDiscoveredCodex(profile)).toBe(0)

    // 5件獲得して手持ち満杯
    const sampleDrops = [
      { abilityId: "pioneer_march", islandId: "spore_veins", victoryReason: "VpVictory", seed: 1 },
      { abilityId: "pioneer_march", islandId: "astral_sanctuary", victoryReason: "CapitalFall", seed: 2 },
      { abilityId: "guild_charter", islandId: "ferro_cogs", victoryReason: "EconomicVictory", seed: 3 },
      { abilityId: "arcane_archive", islandId: "astral_sanctuary", victoryReason: "ScienceVictory", seed: 4 },
      { abilityId: "field_logistics", islandId: "ferro_cogs", victoryReason: "VpVictory", seed: 5 },
    ] as const
    for (const d of sampleDrops) {
      const r = recordDropToProfile(profile, d)
      expect(r.status).toBe("added")
      profile = r.profile
    }
    expect(profile.civilization.inventory).toHaveLength(MAX_INVENTORY_ABILITIES)
    expect(countDiscoveredCodex(profile)).toBe(4)

    // 装備テスト（同一能力重複不可・上限3）
    const [u1, u2, u3, u4, u5] = profile.civilization.inventory.map((i) => i.uid)
    expect(toggleEquipAbility(profile, u1).ok).toBe(true)
    profile = (toggleEquipAbility(profile, u1) as { ok: true; profile: typeof profile }).profile
    const dupRes = toggleEquipAbility(profile, u2)
    expect(dupRes.ok).toBe(false)
    if (!dupRes.ok) expect(dupRes.reason).toBe("DuplicateAbility")

    profile = (toggleEquipAbility(profile, u3) as { ok: true; profile: typeof profile }).profile
    profile = (toggleEquipAbility(profile, u4) as { ok: true; profile: typeof profile }).profile
    expect(profile.civilization.equippedUids).toHaveLength(MAX_EQUIPPED_ABILITIES)
    const maxRes = toggleEquipAbility(profile, u5)
    expect(maxRes.ok).toBe(false)
    if (!maxRes.ok) expect(maxRes.reason).toBe("MaxEquipped")

    // 6件目でオーバーフロー（未発見の forest_breaker）。図鑑には即記録される。
    const overflow = recordDropToProfile(profile, {
      abilityId: "forest_breaker",
      islandId: "spore_veins",
      victoryReason: "CapitalFall",
      seed: 6,
    })
    expect(overflow.status).toBe("overflow")
    if (overflow.status !== "overflow") return
    expect(overflow.isNewToCodex).toBe(true)
    profile = overflow.profile
    expect(profile.civilization.codex.forest_breaker.discovered).toBe(true)
    expect(profile.civilization.codex.forest_breaker.obtainedCount).toBe(1)
    expect(profile.civilization.codex.forest_breaker.foundIslands).toEqual(["spore_veins"])
    expect(profile.civilization.codex.forest_breaker.foundVictories).toEqual(["CapitalFall"])

    // 新ドロップを捨てても図鑑に残る
    const discarded = resolveOverflowDiscardNew(profile)
    expect(discarded.civilization.inventory).toHaveLength(5)
    expect(discarded.civilization.codex.forest_breaker.discovered).toBe(true)

    // 装備中 u1 を捨てて入れ替えると装備枠からも外れ、u1 の図鑑記録は残る
    const replaced = resolveOverflowReplaceItem(profile, u1, overflow.pendingItem)
    expect(replaced.civilization.inventory).toHaveLength(5)
    expect(replaced.civilization.equippedUids).not.toContain(u1)
    expect(replaced.civilization.inventory.some((i) => i.abilityId === "forest_breaker")).toBe(true)
    expect(replaced.civilization.codex.pioneer_march.obtainedCount).toBe(2)
    expect(replaced.civilization.codex.pioneer_march.foundIslands).toEqual(["spore_veins", "astral_sanctuary"])
    expect(getEquippedAbilityIds(replaced)).toEqual(["guild_charter", "arcane_archive"])
  })

  it("共通プロフィールは schemaVersion: 2 で保存往復でき、未知拡張（#17用）を保持し、壊れた JSON から安全復旧する", () => {
    let profile = renameCivilization(createEmptyPlayerProfile(), "新星連合")
    const drop = recordDropToProfile(profile, {
      abilityId: "guild_charter",
      islandId: "astral_sanctuary",
      victoryReason: "EconomicVictory",
      seed: 99,
    })
    profile = {
      ...drop.profile,
      extensions: { achievements: ["ach_first_win"], leaderboard: [{ vp: 42 }] },
    }
    const raw = serializePlayerProfile(profile)
    const restored = parsePlayerProfile(raw)
    expect(restored.schemaVersion).toBe(2)
    expect(restored.civilization.name).toBe("新星連合")
    expect(restored.civilization.inventory).toHaveLength(1)
    expect(restored.extensions).toEqual({ achievements: ["ach_first_win"], leaderboard: [{ vp: 42 }] })

    expect(parsePlayerProfile("{broken").civilization.inventory).toEqual([])
    expect(parsePlayerProfile(JSON.stringify({ schemaVersion: 999 })).civilization.inventory).toEqual([])
  })

  describe("M16-A01-m02: 破損・超過した連番から同一 UID を発行しない", () => {
    const DROP = { abilityId: "guild_charter", islandId: "astral_sanctuary", victoryReason: "EconomicVictory", seed: 1 } as const
    const rawProfile = (nextItemSeq: unknown, uids: readonly string[]): string =>
      JSON.stringify({
        schemaVersion: 1,
        civilization: {
          name: "破損",
          nextItemSeq,
          equippedUids: [],
          inventory: uids.map((uid) => ({
            uid,
            abilityId: "arcane_archive",
            obtainedIslandId: "astral_sanctuary",
            obtainedVictoryReason: "VpVictory",
          })),
          codex: {},
          totalDrops: uids.length,
        },
      })

    // 復元 → 連続採番 → 保存 → 再読込 → さらに採番で、UID が一意かつ安全整数の範囲に収まる
    function dropTwiceAndReload(raw: string): string[] {
      let profile = parsePlayerProfile(raw)
      const uids = profile.civilization.inventory.map((i) => i.uid)
      for (let k = 0; k < 2; k++) {
        const r = recordDropToProfile(profile, DROP)
        profile = r.profile
        uids.push(r.status === "added" ? r.item.uid : r.pendingItem.uid)
      }
      const reloaded = parsePlayerProfile(serializePlayerProfile(profile))
      expect(reloaded.civilization.inventory.map((i) => i.uid)).toEqual(profile.civilization.inventory.map((i) => i.uid))
      const after = recordDropToProfile(reloaded, DROP)
      uids.push(after.status === "added" ? after.item.uid : after.pendingItem.uid)
      for (const p of [profile, reloaded, after.profile]) {
        expect(Number.isSafeInteger(p.civilization.nextItemSeq)).toBe(true)
        expect(p.civilization.nextItemSeq).toBeGreaterThanOrEqual(1)
        expect(p.civilization.nextItemSeq).toBeLessThan(Number.MAX_SAFE_INTEGER)
      }
      return uids
    }

    it.each([
      ["nextItemSeq が 2^53", 9007199254740992, [] as string[]],
      ["nextItemSeq が MAX_SAFE_INTEGER", Number.MAX_SAFE_INTEGER, []],
      ["nextItemSeq が 0・負・小数", -3.5, ["ab_1", "ab_2"]],
      ["巨大 UID を含む", 1, ["ab_9007199254740992", "ab_99999999999999999999"]],
      ["MAX_SAFE_INTEGER - 1 の UID を含む", 1, ["ab_9007199254740990", "ab_2"]],
    ])("%s", (_label, seq, existing) => {
      const uids = dropTwiceAndReload(rawProfile(seq, existing))
      expect(new Set(uids).size).toBe(uids.length)
      for (const uid of uids.slice(existing.length)) {
        const n = Number(/^ab_(\d+)$/.exec(uid)?.[1])
        expect(Number.isSafeInteger(n) && n >= 1 && n < Number.MAX_SAFE_INTEGER).toBe(true)
      }
    })

    it("正常な連番はそのまま +1 で採番される（従来互換）", () => {
      const uids = dropTwiceAndReload(rawProfile(7, ["ab_3"]))
      expect(uids).toEqual(["ab_3", "ab_7", "ab_8", "ab_9"])
    })
  })
})

describe("Issue #5: 能力装備ありのエンジン効果・リプレイ・シム実行", () => {
  it("装備能力が経済閾値・中世コスト・施設割引・視界モードへ反映され、ReplayRecord で再現できる", () => {
    const manifest = getCoreIslandManifest("astral_sanctuary")
    const state = createInitialStateFromIsland(manifest, {
      civA: "astral_none",
      civB: "astral_none",
      abilitiesA: ["guild_charter", "arcane_archive", "field_logistics"],
    })
    expect(resolveEconomicVictoryTreasuryFor(state, "A").value).toBe(84)
    expect(resolveEconomicVictoryTreasuryFor(state, "B").value).toBe(90)
    expect(getTechCost(state.config, "Medieval", "A", factionSources(state, "A"))).toBe(32)
    expect(getTechCost(state.config, "Medieval", "B", factionSources(state, "B"))).toBe(36)
    expect(getEffectiveFacilityCost(state, "A", "Economic")).toBe(5)
    expect(getEffectiveFacilityCost(state, "B", "Economic")).toBe(6)

    const islandSpec = {
      manifest,
      civA: "astral_none",
      civB: "astral_none",
      abilitiesA: ["pioneer_march", "forest_breaker"] as const,
    }
    const match = playSimMatch({
      island: islandSpec,
      variant: BALANCE_SWEEP_VARIANTS[0],
      seed: 20261225,
      policyA: "heuristic",
      policyB: "heuristic",
    })
    expect(match.abilitiesA).toEqual(["pioneer_march", "forest_breaker"])
    const rec = toSimReplayRecord(match, islandSpec)
    expect(rec.abilitiesA).toEqual(["pioneer_march", "forest_breaker"])
    const replayed = replayRecord(rec, getCoreIslandManifest)
    expect(replayed.state.winner).toBe(match.winner)
    expect(replayed.state.victoryReason).toBe(match.victoryReason)
    expect(replayed.state.config.playerScoutVisionMode.A).toBe("first_step_once")
  })

  it("M16-A01-m04: ISMCTS の候補生成は装備による中世コスト・施設費の軽減を反映し、ちょうどなら含め1不足なら外す", () => {
    const manifest = getCoreIslandManifest("astral_sanctuary")
    const base = createInitialStateFromIsland(manifest, {
      civA: "astral_none",
      civB: "astral_none",
      abilitiesA: ["arcane_archive", "field_logistics"],
    })
    const medievalCost = getTechCost(base.config, "Medieval", "A", factionSources(base, "A"))
    const facilityCost = getEffectiveFacilityCost(base, "A", "Economic")
    // 軽減が効いている前提（無印 36・6 からそれぞれ -4・-1）
    expect(medievalCost).toBe(32)
    expect(facilityCost).toBe(5)
    const capital = base.board.capitals.A
    const a0 = Object.values(base.units).find((u) => u.owner === "A" && u.pos === capital) ?? base.units.A0

    const at = (science: number, treasury: number): EngineState =>
      freezeState({
        ...base,
        techs: { ...base.techs, A: ["Combat", "Navigation"] },
        science: { ...base.science, A: science },
        treasury: { ...base.treasury, A: treasury },
        tiles: { ...base.tiles, [capital]: { ...base.tiles[capital], facilities: [] } },
        units: {
          ...base.units,
          [a0.id]: { ...a0, pos: capital, mp: base.config.moveLimit, actedThisTurn: false, hasMovedThisTurn: false, newlyRecruited: false },
        },
      })
    const legal = (s: EngineState) => enumerateObservationLegalCommands(buildAiDecisionContext(s, "A"))
    const hasMedieval = (s: EngineState) => legal(s).some((c) => c.kind === "UnlockTech" && c.tech === "Medieval")
    const hasEconomic = (s: EngineState) =>
      legal(s).some((c) => c.kind === "BuildFacility" && c.unitId === a0.id && c.facility === "Economic")

    expect(hasMedieval(at(medievalCost, facilityCost))).toBe(true)
    expect(hasEconomic(at(medievalCost, facilityCost))).toBe(true)
    expect(hasMedieval(at(medievalCost - 1, facilityCost - 1))).toBe(false)
    expect(hasEconomic(at(medievalCost - 1, facilityCost - 1))).toBe(false)
  })
})
