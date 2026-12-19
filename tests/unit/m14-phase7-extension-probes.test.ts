import { describe, expect, it } from "vitest"
import { stepAiPlayer } from "../../src/core/ai-runner.ts"
import { createInitialStateFromIsland, replayRecord } from "../../src/core/engine.ts"
import { DEFAULT_UNIT_ARCHETYPE_ID, featureSpecId } from "../../src/core/extension-types.ts"
import type { CoreIslandManifest, ReplayRecord, RulesetDefinition } from "../../src/core/extension-types.ts"
import { validateCoreIslandManifest, validateRuleset, validateScenario } from "../../src/core/island-validator.ts"
import { buildLegacyTileSpecs, buildRulesetFromRuleConfig } from "../../src/core/islands/classic-compat.ts"
import {
  GRID6X6_CAPITALS,
  GRID6X6_EXTRA_RESOURCE_PAIR,
  GRID6X6_INITIAL_OWNERS,
  GRID6X6_INITIAL_UNITS,
  GRID6X6_TERRAIN,
  sealRuleset,
  sealScenario,
  withResourceTiles,
} from "../../src/core/islands/classic-mediterranean.ts"
import { M10_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { resolveAssetSlot } from "../../src/web/asset-pack.ts"
import { buildBoardView, renderBoardSvg } from "../../src/web/board.ts"
import { createAppState } from "../../src/web/controller.ts"

/**
 * 共通エンジン (`src/core/`) を1行も変えず、既存 EffectSpec とテーブル定義の組立てだけで
 * 最小構成の第4検証島 `probe_volcanic_archipelago` を定義する。
 */
function createProbeIslandManifest(): CoreIslandManifest {
  const baseConfig = createRuleConfig({
    ...M10_RULE_CONFIG,
    initialHp: 5,
    attackPower: 3,
    moveLimit: 2,
    economicVictoryTreasury: 95,
    economicVictoryTiles: 8,
    useBoardDefaultResourceVariants: false,
  })
  const legacyTiles = buildLegacyTileSpecs(baseConfig)
  const tileSpecs = Object.freeze({
    // 新規地形効果プローブ: 丘陵は1回通行で道路化＋防御+1
    [featureSpecId("Hill")]: {
      id: featureSpecId("Hill"),
      passable: true,
      effects: [
        { kind: "CombatDefMod" as const, delta: 1, appliesTo: "all" as const, scope: "tile" as const, stackKey: "probe_hill_def" },
        { kind: "RoadThresholdOverride" as const, threshold: 1, stackKey: "probe_hill_road" },
      ],
    },
    [featureSpecId("Forest")]: legacyTiles[featureSpecId("Forest")],
    [featureSpecId("Ruins")]: legacyTiles[featureSpecId("Ruins")],
    [featureSpecId("Resource")]: legacyTiles[featureSpecId("Resource")],
    // 新規資源スロットプローブ: 既存効果の組合わせ（科学初着+3 & 徴兵コスト-1）
    basalt_forge: {
      id: "basalt_forge",
      passable: true,
      effects: [
        { kind: "FirstArrivalYieldMod" as const, currency: "science" as const, amount: 3, scope: "tile" as const, stackKey: "probe_forge_sci" },
        { kind: "ConnectedCostDiscount" as const, target: "recruit" as const, discount: 1, stackKey: "probe_forge_recruit" },
      ],
    },
  })

  const ruleset = sealRuleset({
    id: "probe_volcanic_v1",
    schemaVersion: 1,
    baseConfig,
    unitArchetypes: {
      [DEFAULT_UNIT_ARCHETYPE_ID]: {
        id: DEFAULT_UNIT_ARCHETYPE_ID,
        maxHp: baseConfig.initialHp,
        attackPower: baseConfig.attackPower,
        moveLimit: baseConfig.moveLimit,
        rangedAttackPower: baseConfig.rangedAttackPower,
        rangedCounterPower: baseConfig.rangedCounterPower,
        recruitCost: baseConfig.recruitCost,
        effects: [{ kind: "TerrainRegenerate", feature: "Hill", amount: 1 }],
      },
    },
    tileSpecs,
    civilizations: {
      probe_ash: {
        id: "probe_ash",
        labelKey: "probe.civ.ash",
        effects: [{ kind: "CombatAtkMod", delta: 1, appliesTo: "melee_first", condition: "stationedHill", scope: "faction", stackKey: "probe_ash_atk" }],
      },
      probe_glass: {
        id: "probe_glass",
        labelKey: "probe.civ.glass",
        effects: [{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -6, stackKey: "probe_glass_econ" }],
      },
    },
    ruinsPool: [
      {
        id: "probe_relic",
        labelKey: "probe.ruins.relic",
        effects: [
          { kind: "GrantTreasury", amount: 4 },
          {
            kind: "GrantFactionEmblem",
            emblemId: "probe_emblem_ember",
            labelKey: "probe.emblem.ember",
            effect: { kind: "AutoHealMod", delta: 1, scope: "connectedEmpire", stackKey: "probe_ember_heal" },
          },
        ],
      },
      { id: "probe_scroll", labelKey: "probe.ruins.scroll", effects: [{ kind: "GrantScience", amount: 5 }] },
      { id: "probe_banner", labelKey: "probe.ruins.banner", effects: [{ kind: "HealActorUnit", amount: 2 }] },
    ],
    emblemOverflowFallback: [{ kind: "GrantTreasury", amount: 5 }],
    techOverrides: buildRulesetFromRuleConfig(baseConfig).techOverrides,
  })

  const scenario = sealScenario({
    id: "probe_volcanic_6x6",
    schemaVersion: 1,
    boardLabel: "grid6x6_hex",
    graph: {
      kind: "hex",
      rows: 6,
      cols: 6,
      offset: "odd-r",
      terrain: GRID6X6_TERRAIN,
      landFeatures: withResourceTiles(GRID6X6_EXTRA_RESOURCE_PAIR),
    },
    capitals: GRID6X6_CAPITALS,
    initialUnits: GRID6X6_INITIAL_UNITS,
    initialOwners: GRID6X6_INITIAL_OWNERS,
    initialRoads: [],
    resourceSlots: { 1: "basalt_forge", 4: "basalt_forge", 11: "basalt_forge", 24: "basalt_forge", 31: "basalt_forge", 34: "basalt_forge" },
  })

  return Object.freeze({
    islandId: "probe_volcanic_archipelago",
    ruleset,
    scenario,
  })
}

describe("M14 Phase 7: 共通エンジン無改変での拡張プローブ", () => {
  it("プローブ1: データ定義のみで新地形効果・新資源スロット・新文明・新遺跡紋章を持つ第4検証島を初期化・AI完走・リプレイ一致できる", () => {
    const manifest = createProbeIslandManifest()
    expect(() => validateCoreIslandManifest(manifest)).not.toThrow()

    let state = createInitialStateFromIsland(manifest, {
      civA: "probe_ash",
      civB: "probe_glass",
    })
    expect(state.config.initialHp).toBe(5)
    expect(state.tiles[1].resourceSlotId).toBe("basalt_forge")

    const commands = []
    let guard = 0
    while (state.status === "Playing" && guard < 1500) {
      const outcome = stepAiPlayer(state, { profile: "balanced" })
      if (!outcome.advanced) break
      if (outcome.decision !== null) commands.push(outcome.decision.command)
      state = outcome.state
      guard += 1
    }
    expect(state.status).toBe("Finished")
    expect(state.winner).not.toBeNull()

    const record: ReplayRecord = {
      schemaVersion: 1,
      islandId: manifest.islandId,
      rulesetId: manifest.ruleset.id,
      rulesetRevision: manifest.ruleset.revision,
      scenarioId: manifest.scenario.id,
      scenarioRevision: manifest.scenario.revision,
      civA: "probe_ash",
      civB: "probe_glass",
      rngSeed: state.config.rngSeed,
      commands,
    }
    const replayed = replayRecord(record, (id) => {
      if (id !== manifest.islandId) throw new RangeError(`unexpected id ${id}`)
      return manifest
    })
    expect(replayed.state.status).toBe("Finished")
    expect(replayed.state.winner).toBe(state.winner)
    expect(replayed.state.treasury).toEqual(state.treasury)
    expect(replayed.state.science).toEqual(state.science)
    expect(replayed.state.factionEmblems).toEqual(state.factionEmblems)
  })

  it("プローブ2: 不正なルール定義・参照不整合・revision 改ざんを静的検証が RangeError で拒否する", () => {
    const valid = createProbeIslandManifest()

    // 範囲外の戦闘補正 delta=99
    const outOfRange: RulesetDefinition = {
      ...valid.ruleset,
      civilizations: {
        ...valid.ruleset.civilizations,
        broken: { id: "broken", labelKey: "x", effects: [{ kind: "CombatAtkMod", delta: 99, appliesTo: "melee_first", stackKey: "k" }] },
      },
    }
    expect(() => validateRuleset(outOfRange)).toThrow(RangeError)

    // 1エンティティ効果数上限 (2) 超過
    const tooManyMods: RulesetDefinition = {
      ...valid.ruleset,
      civilizations: {
        ...valid.ruleset.civilizations,
        broken: {
          id: "broken",
          labelKey: "x",
          effects: [
            { kind: "InitialTech", tech: "Combat" },
            { kind: "InitialTech", tech: "Navigation" },
            { kind: "InitialTech", tech: "Domestic" },
          ],
        },
      },
    }
    expect(() => validateRuleset(tooManyMods)).toThrow(RangeError)

    // 未知の効果プリミティブ
    const unknownEffect: RulesetDefinition = {
      ...valid.ruleset,
      civilizations: {
        ...valid.ruleset.civilizations,
        broken: { id: "broken", labelKey: "x", effects: [{ kind: "TeleportAnywhere" } as never] },
      },
    }
    expect(() => validateRuleset(unknownEffect)).toThrow(RangeError)

    // シナリオ側の未定義資源スロット参照
    const badResourceScenario = { ...valid.scenario, resourceSlots: { 1: "non_existent_slot" } }
    expect(() => validateScenario(badResourceScenario, valid.ruleset)).toThrow(RangeError)

    // revision 改ざん検出
    const tamperedManifest: CoreIslandManifest = {
      ...valid,
      ruleset: { ...valid.ruleset, revision: "00000000" },
    }
    expect(() => validateCoreIslandManifest(tamperedManifest)).toThrow(RangeError)
  })

  it("プローブ3: 未登録島 ID や部分 AssetPack でも共通エンジンと盤面描画がベクター SVG へ安全フォールバックする", () => {
    expect(resolveAssetSlot("probe_volcanic_archipelago", "terrain.mountain")).toBeNull()
    const app = createAppState({ islandId: "astral_sanctuary", screen: "playing", viewMode: "God" })
    // board.ts のフォールバック契約確認: view.islandId を未登録値にしても描画が落ちず 36 ヘクス SVG を返す
    const fallbackView = { ...buildBoardView(app), islandId: null }
    const svg = renderBoardSvg(fallbackView)
    expect(svg.match(/role="button"/g)).toHaveLength(36)
    expect(svg).not.toContain("<image")
  })
})
