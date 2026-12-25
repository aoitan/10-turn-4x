// M14-WP3: COM AI と M13 SIM の効果メタデータ対応（非チート厳守）。
//   1. 3 島（astral_sanctuary・ferro_cogs・spore_veins）で heuristic / noisy-heuristic / ismcts が進行不能なく決着し、ReplayRecord で完全再現できる。
//   2. 公開観測と PublicRulesetView が同一で、霧内の資源スロット（甲殻菌床など）・敵の非公開紋章・resourceVariants・rngSeed だけが違う
//      2 状態で、AI 入力・decideAiCommand・rankAiCandidates・ISMCTS の候補と優先度・決定論化粒子・探索結果が完全一致する（非干渉）。
//   3. 文明の VictoryThresholdMod と、タイル種・資源・紋章の効果（18 プリミティブ）が AI 評価に効き、M10 までの AI・SIM の挙動は不変。
import { describe, expect, it } from "vitest"
import { AI_PROFILES, decideAiCommand, hasExtendedScoringEffects, rankAiCandidates, scoreRuinsRewardOption } from "../../src/core/ai.ts"
import type { AiDecision, AiDecisionContext, AiOwnUnitDetail } from "../../src/core/ai.ts"
import { buildAiDecisionContext, simulateAiMatch, stepAiPlayer } from "../../src/core/ai-runner.ts"
import { applyCivilizationsToConfig, CIVILIZATION_IDS } from "../../src/core/civilizations.ts"
import type { CivilizationId } from "../../src/core/civilizations.ts"
import type { EffectSpec, FactionEmblem, GrantFactionEmblemSpec, InstantEffectSpec } from "../../src/core/effects.ts"
import { applyCommand, createInitialState, createInitialStateFromIsland, projectObservation, replayRecord } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { computeFnv1a32Hex, facilitySpecId, featureSpecId, projectPublicRuleset } from "../../src/core/extension-types.ts"
import type { CoreIslandManifest, PublicRulesetView } from "../../src/core/extension-types.ts"
import { ASTRAL_CIVILIZATION_OF_CLASSIC } from "../../src/core/islands/astral-sanctuary.ts"
import { M10_RULE_CONFIG, M16_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { createVariantConfig } from "../../src/sim/actions.ts"
import { getSimBoardPreset } from "../../src/sim/experimental-boards.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { ObservedTile, ObservedUnit, PlayerObservation } from "../../src/core/observation.ts"
import { freezeState } from "../../src/core/resolver.ts"
import type { RuinsRewardOption, TechId, TileId, TileState } from "../../src/core/types.ts"
import { SPREADABLE_TECHS } from "../../src/core/types.ts"
import { sampleDeterminizedState, sanitizeAiDecisionContext } from "../../src/sim/determinize.ts"
import { decideImperfectMctsCommand, enumerateObservationLegalCommands } from "../../src/sim/ismcts.ts"
import { observationCommandPriority } from "../../src/sim/objectives.ts"
import { playSimMatch, toSimReplayRecord } from "../../src/sim/policies.ts"
import type { RuleSweepVariant, SimIslandSpec } from "../../src/sim/types.ts"

const ISLANDS = ["astral_sanctuary", "ferro_cogs", "spore_veins"] as const
const BASELINE: RuleSweepVariant = { id: "baseline", group: "baseline", label: "基準", description: "", fogEnabled: true, configOverrides: {} }
const FAST_ISMCTS = { iterations: 6, maxRolloutSteps: 8 } as const

const civIdsOf = (m: CoreIslandManifest): string[] => Object.keys(m.ruleset.civilizations)
/** 文明 ID のうち、効果に kind を持つ最初のもの。 */
const civWith = (m: CoreIslandManifest, pred: (kinds: readonly string[]) => boolean): string => {
  const id = civIdsOf(m).find((c) => pred(m.ruleset.civilizations[c].effects.map((e) => e.kind)))
  if (id === undefined) throw new Error("条件に合う文明がない")
  return id
}
const noneCiv = (m: CoreIslandManifest): string => civWith(m, (k) => k.length === 0)
const scienceCiv = (m: CoreIslandManifest): string =>
  civIdsOf(m).find((c) => m.ruleset.civilizations[c].effects.some((e) => e.kind === "VictoryThresholdMod" && e.target === "finalTechCost")) as string
const econCiv = (m: CoreIslandManifest): string =>
  civIdsOf(m).find((c) => m.ruleset.civilizations[c].effects.some((e) => e.kind === "VictoryThresholdMod" && e.target === "econTreasury")) as string

const craft = (s: EngineState, patch: Partial<EngineState>): EngineState => freezeState({ ...s, ...patch })

/** 仮想状態の比較用（盤面グラフはクロージャを持つので、地形・特徴・隣接の値に展開する）。 */
function comparableState(s: EngineState): unknown {
  const { board, ...rest } = s
  const g = board.graph
  return {
    ...rest,
    board: {
      boardId: board.boardId,
      capitals: board.capitals,
      tiles: g.tileIds.map((t) => [t, g.getTerrain(t), g.getLandFeature(t), [...g.neighbors(t)]]),
    },
  }
}

/** 手番 A の通常フェーズで止まるまで AI を steps 手進める。 */
function advance(state: EngineState, steps: number): EngineState {
  let s = state
  for (let i = 0; i < steps && s.status === "Playing"; i++) {
    const out = stepAiPlayer(s, { profile: i % 2 === 0 ? "balanced" : "science" })
    if (!out.advanced) break
    s = out.state
  }
  for (let i = 0; i < 64 && s.status === "Playing" && (s.activePlayer !== "A" || s.phase !== "PlayerTurn"); i++) {
    const out = stepAiPlayer(s, { profile: "balanced" })
    if (!out.advanced) break
    s = out.state
  }
  return s
}

/** 公開 Ruleset 由来の紋章（三択プールの GrantFactionEmblem）。 */
function emblemsOf(m: CoreIslandManifest): GrantFactionEmblemSpec[] {
  return m.ruleset.ruinsPool.flatMap((o) => o.effects.filter((e): e is GrantFactionEmblemSpec => e.kind === "GrantFactionEmblem"))
}
const toEmblem = (e: GrantFactionEmblemSpec): FactionEmblem => ({ emblemId: e.emblemId, labelKey: e.labelKey, effect: e.effect })

// ---- 観測の合成（評価の単体確認用。AI が観測だけを読むことを利用する） ----

type MutableObs = { -readonly [K in keyof PlayerObservation]: PlayerObservation[K] }
function withObs(ctx: AiDecisionContext, patch: (obs: MutableObs) => void, extra: Partial<AiDecisionContext> = {}): AiDecisionContext {
  const obs = structuredClone(ctx.observation) as MutableObs
  patch(obs)
  return { ...ctx, ...extra, observation: obs }
}
const setTile = (obs: MutableObs, t: TileId, patch: Partial<ObservedTile>): void => {
  ;(obs.tiles as Record<TileId, ObservedTile>)[t] = { ...obs.tiles[t], ...patch }
}
const setUnit = (obs: MutableObs, unit: ObservedUnit): void => {
  ;(obs.units as Record<string, ObservedUnit>)[unit.id] = unit
}
const setOwn = (ctx: AiDecisionContext, id: string, patch: Partial<AiOwnUnitDetail>): AiDecisionContext => ({
  ...ctx,
  ownUnits: { ...ctx.ownUnits, [id]: { ...ctx.ownUnits[id], ...patch } },
})
const scoreOf = (decisions: readonly AiDecision[], pred: (d: AiDecision) => boolean): number | undefined => decisions.find(pred)?.score
const isMoveTo = (unitId: string, t: TileId) => (d: AiDecision): boolean =>
  d.command.kind === "StepMove" && d.command.unitId === unitId && d.command.toTile === t
const isMeleeOn = (unitId: string, t: TileId) => (d: AiDecision): boolean =>
  d.command.kind === "MeleeAttack" && d.command.unitId === unitId && d.command.targetTile === t

/** 自軍部隊 A0 の隣接する、観測で見えている空きの中立陸マス（首都でない）。 */
function freeNeighbor(ctx: AiDecisionContext, unitId = "A0"): TileId {
  const pos = ctx.ownUnits[unitId].pos
  const occupied = new Set(Object.values(ctx.observation.units).map((u) => u.pos))
  const t = (ctx.topology.neighborsByTile[pos] ?? []).find((n) => {
    const tile = ctx.observation.tiles[n]
    return (
      tile?.visibility === "Visible" &&
      tile.terrain === "Land" &&
      tile.snapshot?.owner === null &&
      tile.capitalOf === null &&
      !occupied.has(n)
    )
  })
  if (t === undefined) throw new Error("空きの隣接陸マスがない")
  return t
}

// ---- 1. 3 島の全対局 ----

describe("M14-WP3: 3 島で heuristic / noisy-heuristic / ismcts が進行不能なく決着する", () => {
  for (const islandId of ISLANDS) {
    const manifest = getCoreIslandManifest(islandId)
    const civs = civIdsOf(manifest)

    it(`${islandId}: simulateAiMatch（heuristic、全プロファイル）がフォールバックなしで決着する`, () => {
      for (const [i, profile] of AI_PROFILES.entries()) {
        const r = simulateAiMatch({
          island: { manifest, civA: civs[i % civs.length], civB: civs[(i + 2) % civs.length], rngSeed: 100 + i },
          profiles: { A: profile, B: AI_PROFILES[(i + 1) % AI_PROFILES.length] },
        })
        expect(r.finished, profile).toBe(true)
        expect(r.state.winner, profile).not.toBe("None")
        expect(r.fallbacks, profile).toBe(0)
        // 拒否は未探索マスの地形拒否（再選択）だけ。
        expect(r.rejections.every((x) => x.reason === "ImpassableTerrain"), profile).toBe(true)
        expect(r.state.islandId).toBe(islandId)
      }
    })

    it(`${islandId}: simulateAiMatch の判断関数を noisy に差し替えても決着する`, () => {
      let rng = 7
      const noisy = (ctx: AiDecisionContext, profile: (typeof AI_PROFILES)[number]): AiDecision => {
        const top = rankAiCandidates(ctx, profile).slice(0, 3)
        rng = (rng * 1103515245 + 12345) >>> 0
        return top[rng % top.length]
      }
      const r = simulateAiMatch({ island: { manifest, civA: civs[2], civB: civs[3], rngSeed: 5 }, decide: { A: noisy, B: noisy } })
      expect(r.finished).toBe(true)
      expect(r.state.winner).not.toBe("None")
    })

    it(`${islandId}: playSimMatch（noisy-heuristic・ismcts）が強制終了なしで決着し、ReplayRecord の再生が終局状態と完全一致する`, () => {
      const island: SimIslandSpec = { manifest, civA: scienceCiv(manifest), civB: econCiv(manifest) }
      const noisy = playSimMatch({
        island,
        variant: BASELINE,
        seed: 31,
        policyA: "noisy-heuristic",
        policyB: "noisy-heuristic",
        profileA: "science",
        profileB: "economic",
        collectStats: true,
      })
      const ismcts = playSimMatch({
        island,
        variant: BASELINE,
        seed: 32,
        policyA: "ismcts",
        policyB: "heuristic",
        profileA: "aggressive",
        ismctsOptions: { ...FAST_ISMCTS, verifyDeterminization: true },
        collectStats: true,
      })
      for (const [label, r] of [["noisy", noisy], ["ismcts", ismcts]] as const) {
        expect(r.islandId, label).toBe(islandId)
        expect(r.winner, label).not.toBe("None")
        expect(r.forcedClosingSteps, label).toBe(0)
        expect(r.decisionStats?.unexpectedRejectionsA, label).toBe(0)
        expect(r.decisionStats?.unexpectedRejectionsB, label).toBe(0)
        expect(r.decisionStats?.inconsistentDeterminizationsA, label).toBe(0)
        const record = toSimReplayRecord(r, island)
        const replayed = replayRecord(record, getCoreIslandManifest).state
        expect(replayed.status, label).toBe("Finished")
        expect(replayed.winner, label).toBe(r.winner)
        expect(replayed.victoryReason, label).toBe(r.victoryReason)
        expect(replayed.turn, label).toBe(r.turns)
        expect(replayed.vpBreakdown?.A.total ?? 0, label).toBe(r.vpA)
        expect(replayed.vpBreakdown?.B.total ?? 0, label).toBe(r.vpB)
      }
      // 同じ指定の再実行はビット完全に一致する（決定論）。
      const again = playSimMatch({
        island,
        variant: BASELINE,
        seed: 31,
        policyA: "noisy-heuristic",
        policyB: "noisy-heuristic",
        profileA: "science",
        profileB: "economic",
        collectStats: true,
      })
      expect(again.commands).toEqual(noisy.commands)
    })

    it(`${islandId}: ismcts 同士（両席）も決着する`, () => {
      const r = playSimMatch({
        island: { manifest, civA: civs[1], civB: civs[4 % civs.length] },
        variant: BASELINE,
        seed: 41,
        policyA: "ismcts",
        policyB: "ismcts",
        profileA: "science",
        profileB: "economic",
        ismctsOptions: FAST_ISMCTS,
        collectStats: true,
      })
      expect(r.winner).not.toBe("None")
      expect(r.forcedClosingSteps).toBe(0)
      expect(r.decisionStats?.inconsistentDeterminizationsA).toBe(0)
      expect(r.decisionStats?.inconsistentDeterminizationsB).toBe(0)
    })
  }
})

// ---- 2. 非干渉（霧内の非公開情報が AI・決定論化・ISMCTS に漏れない） ----

describe("M14-WP3: 霧内の非公開情報（資源スロット・敵紋章・resourceVariants・rngSeed）の非干渉", () => {
  const manifest = getCoreIslandManifest("spore_veins")
  const slotIds = [...new Set(Object.values(manifest.scenario.resourceSlots))].sort()

  /** A 視点で未探索の陸の資源スロットを入れ替え、B に非公開の紋章を持たせ、非公開設定（resourceVariants・rngSeed）を変える。 */
  function tamper(s: EngineState): { readonly s2: EngineState; readonly swapped: readonly TileId[] } {
    const obs = projectObservation(s, "A")
    const tiles: Record<TileId, TileState> = { ...s.tiles }
    const swapped: TileId[] = []
    const variants: Record<TileId, string> = {}
    for (const t of Object.keys(s.tiles).map(Number)) {
      if (obs.tiles[t]?.visibility !== "Unexplored") continue
      const tile = s.tiles[t]
      variants[t] = "iron_atk"
      if (tile.terrain !== "Land" || tile.resourceSlotId == null) continue
      const next = slotIds[(slotIds.indexOf(tile.resourceSlotId) + 1) % slotIds.length]
      tiles[t] = { ...tile, resourceSlotId: next }
      swapped.push(t)
    }
    const emblems = emblemsOf(manifest).map(toEmblem)
    const rulesetDef = s.rulesetDef
    if (rulesetDef === undefined) throw new Error("島の状態ではない")
    const s2 = craft(s, {
      tiles,
      factionEmblems: { A: s.factionEmblems?.A ?? [], B: emblems.slice(0, 3) },
      config: { ...s.config, rngSeed: (s.config.rngSeed + 99991) >>> 0, resourceVariants: { ...s.config.resourceVariants, ...variants } } as EngineState["config"],
      rngState: (s.rngState ^ 0x5a5a5a5a) >>> 0,
      rulesetDef: {
        ...rulesetDef,
        baseConfig: { ...rulesetDef.baseConfig, rngSeed: 424242, resourceVariants: variants } as typeof rulesetDef.baseConfig,
        revision: "tampered",
      },
    })
    return { s2, swapped }
  }

  const scenarios: readonly [string, () => EngineState][] = [
    ["序盤（手番 A・初手）", () => createInitialStateFromIsland(manifest, { civA: "spore_science", civB: "spore_military", rngSeed: 11 })],
    ["中盤（数手番進めた手番 A）", () => advance(createInitialStateFromIsland(manifest, { civA: "spore_military", civB: "spore_economic", rngSeed: 12 }), 28)],
  ]

  for (const [label, make] of scenarios) {
    it(`${label}: 公開観測・公開 Ruleset が同一なら AI 入力と全プロファイルの判断・候補順位が完全一致する`, () => {
      const s1 = make()
      expect(s1.status).toBe("Playing")
      expect(s1.activePlayer).toBe("A")
      const { s2, swapped } = tamper(s1)
      // 前提: 真の状態は違う（霧内の資源スロット・敵紋章・非公開設定）が、A の観測と公開 Ruleset は同じ。
      expect(swapped.length).toBeGreaterThan(0)
      expect(s2.factionEmblems?.B.length).toBe(3)
      expect(projectObservation(s2, "A")).toEqual(projectObservation(s1, "A"))
      expect(projectObservation(s1, "A").opponentEmblems).toBeNull()
      expect(projectPublicRuleset(s2.rulesetDef as NonNullable<EngineState["rulesetDef"]>)).toEqual(
        projectPublicRuleset(s1.rulesetDef as NonNullable<EngineState["rulesetDef"]>),
      )
      const c1 = buildAiDecisionContext(s1, "A")
      const c2 = buildAiDecisionContext(s2, "A")
      expect(c2).toEqual(c1)
      // AI 入力に非公開の設定項目・定義の改訂ハッシュを含めない。
      expect("resourceVariants" in c1.config).toBe(false)
      expect("rngSeed" in c1.config).toBe(false)
      expect(c1.ruleset).toBeDefined()
      expect("resourceVariants" in (c1.ruleset?.baseConfig ?? {})).toBe(false)
      expect("rngSeed" in (c1.ruleset?.baseConfig ?? {})).toBe(false)
      expect("revision" in (c1.ruleset ?? {})).toBe(false)
      for (const profile of AI_PROFILES) {
        expect(rankAiCandidates(c2, profile), profile).toEqual(rankAiCandidates(c1, profile))
        expect(decideAiCommand(c2, profile), profile).toEqual(decideAiCommand(c1, profile))
      }
    })

    it(`${label}: ISMCTS の候補・優先度・決定論化粒子・探索結果が完全一致する`, () => {
      const s1 = make()
      const { s2 } = tamper(s1)
      const c1 = buildAiDecisionContext(s1, "A")
      const c2 = buildAiDecisionContext(s2, "A")
      const z1 = sanitizeAiDecisionContext(c1)
      const z2 = sanitizeAiDecisionContext(c2)
      expect(z2).toEqual(z1)
      const legal1 = enumerateObservationLegalCommands(c1)
      expect(enumerateObservationLegalCommands(c2)).toEqual(legal1)
      expect(legal1.length).toBeGreaterThan(1)
      for (const profile of AI_PROFILES) {
        const p1 = legal1.map((cmd) => observationCommandPriority(z1, cmd, profile))
        const p2 = legal1.map((cmd) => observationCommandPriority(z2, cmd, profile))
        expect(p2, profile).toEqual(p1)
      }
      for (const rng of [1, 77, 0xdeadbeef]) {
        const d1 = sampleDeterminizedState(c1, rng)
        const d2 = sampleDeterminizedState(c2, rng)
        expect(d1.consistent, String(rng)).toBe(true)
        expect(comparableState(d2.state)).toEqual(comparableState(d1.state))
        expect(d2.nextRngState).toBe(d1.nextRngState)
        // 決定論化した仮想世界は真の非公開値を写さない（相手紋章・未探索スロットは公開 Ruleset からの仮説）。
        expect(d1.state.rulesetDef?.revision).toBe("determinized")
      }
      for (const profile of ["balanced", "science"] as const) {
        const r1 = decideImperfectMctsCommand(c1, { ...FAST_ISMCTS, iterations: 10, profile, rngSeed: 9, verifyDeterminization: true })
        const r2 = decideImperfectMctsCommand(c2, { ...FAST_ISMCTS, iterations: 10, profile, rngSeed: 9, verifyDeterminization: true })
        expect(r2, profile).toEqual(r1)
        expect(r1.inconsistentDeterminizations).toBe(0)
      }
    })
  }

  it("遺跡報酬の選択フェーズでも、相手の非公開紋章・霧内スロットは三択評価に影響しない", () => {
    const base = createInitialStateFromIsland(manifest, { civA: "spore_none", civB: "spore_none", rngSeed: 3 })
    const pool = manifest.ruleset.ruinsPool.slice(0, 3)
    const candidates: RuinsRewardOption[] = pool.map((o) => ({
      id: o.id,
      label: o.labelKey,
      effects: {
        treasury: o.effects.reduce((n, e) => n + (e.kind === "GrantTreasury" ? e.amount : 0), 0),
        science: o.effects.reduce((n, e) => n + (e.kind === "GrantScience" ? e.amount : 0), 0),
        heal: o.effects.reduce((n, e) => n + (e.kind === "HealActorUnit" ? e.amount : 0), 0),
      },
      instantEffects: o.effects,
    }))
    const s1 = craft(base, {
      phase: "RuinsRewardChoice",
      pendingRuinsChoices: [{ unitId: "A0", tileId: base.units.A0.pos, candidates }],
      factionEmblems: { A: [toEmblem(emblemsOf(manifest)[0])], B: [] },
    })
    const { s2 } = tamper(s1)
    const c1 = buildAiDecisionContext(s1, "A")
    const c2 = buildAiDecisionContext(s2, "A")
    expect(c2).toEqual(c1)
    for (const profile of AI_PROFILES) expect(decideAiCommand(c2, profile)).toEqual(decideAiCommand(c1, profile))
  })
})

// ---- 3. 効果メタデータが AI 評価に効く ----

describe("M14-WP3: 文明の VictoryThresholdMod が AI の技術・勝利閾値の評価に効く（エンジンの検証と一致）", () => {
  for (const islandId of ISLANDS) {
    const manifest = getCoreIslandManifest(islandId)
    it(`${islandId}: 科学文明（finalTechCost -4）は、無補正文明では届かない科学で中世を解禁する手を最優先にする`, () => {
      const required = manifest.ruleset.techOverrides.medievalRequiredTechs
      const base = manifest.ruleset.techOverrides.costs.Medieval
      const delta = manifest.ruleset.civilizations[scienceCiv(manifest)].effects.find((e) => e.kind === "VictoryThresholdMod")
      expect(delta?.kind === "VictoryThresholdMod" && delta.delta < 0).toBe(true)
      const discounted = base + (delta?.kind === "VictoryThresholdMod" ? delta.delta : 0)
      const prepare = (civA: string): EngineState => {
        const s = createInitialStateFromIsland(manifest, { civA, civB: noneCiv(manifest), rngSeed: 1 })
        const techs: TechId[] = [...SPREADABLE_TECHS.slice(0, required)]
        return craft(s, { techs: { ...s.techs, A: techs }, science: { ...s.science, A: discounted } })
      }
      const sci = prepare(scienceCiv(manifest))
      const none = prepare(noneCiv(manifest))
      const medieval: TechId = "Medieval"
      const unlock = { kind: "UnlockTech" as const, tech: medieval }
      // エンジンの検証: 科学文明だけが解禁できる。
      expect(applyCommand(sci, unlock).ok).toBe(true)
      expect(applyCommand(none, unlock).ok).toBe(false)
      // AI: 同じ判断（観測・公開 Ruleset・公開文明 ID だけから）。
      for (const profile of AI_PROFILES) {
        expect(decideAiCommand(buildAiDecisionContext(sci, "A"), profile).command, profile).toEqual(unlock)
        const ranked = rankAiCandidates(buildAiDecisionContext(none, "A"), profile)
        expect(ranked.some((d) => d.command.kind === "UnlockTech" && d.command.tech === "Medieval"), profile).toBe(false)
      }
    })
  }

  it("経済文明（econTreasury 減）は、遺跡の資金報酬で経済勝利の資金に届く評価を観測だけから加点する", () => {
    const manifest = getCoreIslandManifest("ferro_cogs")
    const econ = manifest.ruleset.civilizations[econCiv(manifest)].effects.find((e) => e.kind === "VictoryThresholdMod")
    const discount = econ?.kind === "VictoryThresholdMod" ? -econ.delta : 0
    expect(discount).toBeGreaterThan(0)
    const target = manifest.ruleset.baseConfig.economicVictoryTreasury
    const option: RuinsRewardOption = { id: "vault", label: "vault", effects: { treasury: 4 } }
    const ctxFor = (civA: string): AiDecisionContext => {
      const s = createInitialStateFromIsland(manifest, { civA, civB: noneCiv(manifest), rngSeed: 1 })
      return withObs(buildAiDecisionContext(s, "A"), (obs) => {
        obs.economy = { ...obs.economy, A: { ...(obs.economy.A as object), shown: true, treasury: target - discount - 2 } as PlayerObservation["economy"]["A"] }
        obs.economicConnectedCounts = { ...obs.economicConnectedCounts, A: manifest.ruleset.baseConfig.economicVictoryTiles }
      })
    }
    const withCiv = scoreRuinsRewardOption(option, ctxFor(econCiv(manifest)), "economic")
    const without = scoreRuinsRewardOption(option, ctxFor(noneCiv(manifest)), "economic")
    expect(withCiv.reason).toContain("経済勝利の資金に届く")
    expect(without.reason).not.toContain("経済勝利の資金に届く")
    expect(withCiv.score).toBeGreaterThan(without.score)
  })
})

describe("M14-WP3: タイル種・資源・紋章の効果が AI 評価に効く（観測した効果だけ）", () => {
  const spore = getCoreIslandManifest("spore_veins")
  const initial = (civA = "spore_none"): EngineState => createInitialStateFromIsland(spore, { civA, civB: "spore_none", rngSeed: 2 })

  it("ConnectedCostDiscount: 接続領の甲殻菌床（観測済み）だけが徴兵費を下げ、割引後の資金で徴兵候補が現れる", () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const recruitCost = ctx.config.recruitCost
    const connected = ctx.observation.economy.A.connectedTiles
    const tile = connected.find((t) => t !== ctx.topology.capitals.A && ctx.observation.tiles[t]?.terrain === "Land") ?? ctx.topology.capitals.A
    const withSlot = (slot: string): AiDecisionContext =>
      withObs(ctx, (obs) => {
        setTile(obs, tile, { feature: "Resource", resourceSlotId: slot })
        obs.economy = { ...obs.economy, A: { ...(obs.economy.A as object), treasury: recruitCost - 2 } as PlayerObservation["economy"]["A"] }
      })
    const hasRecruit = (c: AiDecisionContext): boolean => rankAiCandidates(c, "balanced").some((d) => d.command.kind === "Recruit")
    expect(hasRecruit(withSlot("spore_chitin"))).toBe(true)
    expect(hasRecruit(withSlot("spore_nectar"))).toBe(false)
  })

  it("YieldMod / FirstArrivalYieldMod: 経済プロファイルは資金の蜜露茸を、科学プロファイルは効果のない資源より光胞子嚢を高く評価する", () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const t = freeNeighbor(ctx)
    const moveScore = (slot: string | null, profile: (typeof AI_PROFILES)[number]): number =>
      scoreOf(
        rankAiCandidates(withObs(ctx, (obs) => setTile(obs, t, { feature: "Resource", ...(slot === null ? {} : { resourceSlotId: slot }) })), profile),
        isMoveTo("A0", t),
      ) ?? 0
    expect(moveScore("spore_nectar", "economic")).toBeGreaterThan(moveScore("spore_sac", "economic"))
    expect(moveScore("spore_sac", "science")).toBeGreaterThan(moveScore(null, "science"))
    expect(moveScore("spore_nectar", "balanced")).toBeGreaterThan(moveScore(null, "balanced"))
  })

  it("TerrainRegenerate・CaptureHeal・RoadThresholdOverride: 損傷した部隊は回復できる森・新領土をより高く評価する", () => {
    const ctx = buildAiDecisionContext(initial(), "A")
    const t = freeNeighbor(ctx)
    const score = (feature: "Forest" | "Plain", hp: number): number =>
      scoreOf(rankAiCandidates(setOwn(withObs(ctx, (obs) => setTile(obs, t, { feature })), "A0", { hp }), "balanced"), isMoveTo("A0", t)) ?? 0
    const maxHp = ctx.config.initialHp
    // RoadThresholdOverride（胞子森は 1 回の通行で道路）: 無傷でも森の方が高い。
    expect(score("Forest", maxHp)).toBeGreaterThan(score("Plain", maxHp))
    // TerrainRegenerate（森で回復）: 損傷時は森の優位がさらに広がる。
    expect(score("Forest", maxHp - 2) - score("Plain", maxHp - 2)).toBeGreaterThan(score("Forest", maxHp) - score("Plain", maxHp))
    // CaptureHeal（新領土で回復）: 中立の平地でも損傷時の方が高い。
    expect(score("Plain", maxHp - 2)).toBeGreaterThan(score("Plain", maxHp))
  })

  it("CombatAtkMod / CombatDefMod / IgnoreTerrainDefense: 自軍・公開された相手の紋章と文明が近接の予測ダメージと評価を変える", () => {
    const emblems = emblemsOf(spore)
    const fang = emblems.find((e) => e.effect.kind === "CombatAtkMod") as GrantFactionEmblemSpec
    const shell = emblems.find((e) => e.effect.kind === "CombatDefMod") as GrantFactionEmblemSpec
    const meleeScore = (civA: string, feature: "Forest" | "Plain", own: FactionEmblem[], foe: FactionEmblem[] | null): number => {
      const ctx = buildAiDecisionContext(initial(civA), "A")
      const t = freeNeighbor(ctx)
      const c = withObs(ctx, (obs) => {
        setTile(obs, t, { feature })
        setUnit(obs, { id: "B0", owner: "B", pos: t, hp: 10, newlyRecruited: false })
        // 相手の経済を公開扱いにして、紋章の公開／秘匿だけが不確実性を決めるようにする。
        obs.economy = { ...obs.economy, B: { shown: true, treasury: 0, science: 0, connectedTiles: [], exploredRuinsCount: 0 } }
        obs.ownEmblems = own
        obs.opponentEmblems = foe
      })
      return scoreOf(rankAiCandidates(c, "aggressive"), isMeleeOn("A0", t)) ?? 0
    }
    const base = meleeScore("spore_none", "Plain", [], [])
    expect(base).toBeGreaterThan(0)
    expect(meleeScore("spore_none", "Plain", [toEmblem(fang)], [])).toBeGreaterThan(base)
    expect(meleeScore("spore_none", "Plain", [], [toEmblem(shell)])).toBeLessThan(base)
    // 相手の紋章が秘匿（null）なら、公開プールの戦闘紋章による不確実性で控えめに評価する（真の紋章は読まない）。
    expect(meleeScore("spore_none", "Plain", [], null)).toBeLessThan(base)
    // IgnoreTerrainDefense（猛毒文明）: 森の防御軽減を打ち消す。
    const military = civWith(spore, (k) => k.includes("IgnoreTerrainDefense"))
    expect(meleeScore(military, "Forest", [], [])).toBeGreaterThan(meleeScore("spore_none", "Forest", [], []))
  })

  it("GrantFactionEmblem: 紋章の常在効果を残りターンで加点し、上限 3 または重複なら emblemOverflowFallback の期待値で評価する", () => {
    const pool = spore.ruleset.ruinsPool
    const optionOf = (i: number): RuinsRewardOption => {
      const o = pool[i]
      const sum = (kind: InstantEffectSpec["kind"]): number =>
        o.effects.reduce((n, e) => n + (e.kind === kind && "amount" in e ? e.amount : 0), 0)
      return {
        id: o.id,
        label: o.labelKey,
        effects: { treasury: sum("GrantTreasury"), science: sum("GrantScience"), heal: sum("HealActorUnit") },
        instantEffects: o.effects,
      }
    }
    const ctx = buildAiDecisionContext(initial(), "A")
    const withEmblems = (own: FactionEmblem[]): AiDecisionContext => withObs(ctx, (obs) => (obs.ownEmblems = own))
    const option = optionOf(1)
    const emblem = option.instantEffects?.find((e): e is GrantFactionEmblemSpec => e.kind === "GrantFactionEmblem") as GrantFactionEmblemSpec
    const plain: RuinsRewardOption = { id: option.id, label: option.label, effects: option.effects }
    for (const profile of AI_PROFILES) {
      // 新しい紋章は加点。
      expect(scoreRuinsRewardOption(option, withEmblems([]), profile).score, profile).toBeGreaterThan(scoreRuinsRewardOption(plain, withEmblems([]), profile).score)
      // 重複・上限: 代替ボーナス（spore: 資金 +4・科学 +4）を足した候補と同じ点。
      const fallback = spore.ruleset.emblemOverflowFallback
      const add = (kind: string): number => fallback.reduce((n, e) => n + (e.kind === kind ? e.amount : 0), 0)
      const expected: RuinsRewardOption = {
        id: option.id,
        label: option.label,
        effects: {
          treasury: (option.effects.treasury ?? 0) + add("GrantTreasury"),
          science: (option.effects.science ?? 0) + add("GrantScience"),
          heal: (option.effects.heal ?? 0) + add("HealActorUnit"),
        },
      }
      const others = emblemsOf(spore).filter((e) => e.emblemId !== emblem.emblemId).slice(0, 3).map(toEmblem)
      const dup = scoreRuinsRewardOption(option, withEmblems([toEmblem(emblem)]), profile)
      const full = scoreRuinsRewardOption(option, withEmblems(others), profile)
      const ref = scoreRuinsRewardOption(expected, withEmblems(others), profile)
      expect(dup.score, profile).toBe(scoreRuinsRewardOption(expected, withEmblems([toEmblem(emblem)]), profile).score)
      expect(full.score, profile).toBe(ref.score)
      expect(full.reason, profile).toContain("代替ボーナス")
    }
  })

  it("AutoHealMod: 接続回復の紋章は防衛寄りのプロファイルほど高く評価される", () => {
    const pulse = emblemsOf(spore).find((e) => e.effect.kind === "AutoHealMod") as GrantFactionEmblemSpec
    const option: RuinsRewardOption = { id: "pulse", label: "pulse", effects: {}, instantEffects: [pulse] }
    const ctx = buildAiDecisionContext(initial(), "A")
    expect(scoreRuinsRewardOption(option, ctx, "economic").score).toBeGreaterThan(0)
    expect(scoreRuinsRewardOption(option, ctx, "economic").score).toBeGreaterThan(scoreRuinsRewardOption(option, ctx, "aggressive").score)
  })
})

// ---- M10 までの AI・SIM の挙動不変（HEAD 4d60bcc で採取した棋譜ダイジェスト） ----

describe("M14-WP3: 従来盤面（M3〜M10 プリセット・BOARD_IDS）の AI・SIM の挙動は不変", () => {
  const digest = (cmds: readonly unknown[]): string => `${cmds.length}:${computeFnv1a32Hex(JSON.stringify(cmds))}`
  // WP-3 着手前（HEAD 4d60bcc）の同じ呼び出しで採取した値。従来経路の評価式・乱数消費が 1 手でも変われば不一致になる。
  const GOLDEN: Readonly<Record<string, string>> = {
    "sim:grid7x7_hex:balanced": "141:91b6ee0b",
    "simrv:grid7x7_hex:balanced": "141:91b6ee0b",
    "sim:grid6x6_hex:balanced": "132:999a4e64",
    "simrv:grid6x6_hex:balanced": "132:999a4e64",
    "sim:grid7x7_hex:aggressive": "127:0ebf6f04",
    "simrv:grid7x7_hex:aggressive": "69:f6f89c4b",
    "sim:grid6x6_hex:aggressive": "154:33ecccad",
    "simrv:grid6x6_hex:aggressive": "45:05647754",
    "sim:grid7x7_hex:science": "108:0e9c83f1",
    "simrv:grid7x7_hex:science": "120:ef97243d",
    "sim:grid6x6_hex:science": "109:e7ddf122",
    "simrv:grid6x6_hex:science": "117:6ab4e878",
    "sim:grid7x7_hex:economic": "86:a5fbaa6e",
    "simrv:grid7x7_hex:economic": "86:9b41fdd6",
    "sim:grid6x6_hex:economic": "110:2b55379e",
    "simrv:grid6x6_hex:economic": "127:22c1819f",
    "noisy:11": "107:929d5f2a",
    "noisy:12": "90:a2aaf3da",
    "ismcts:5": "71:84f1d8c6",
    "ismcts-rv:6": "71:8f88cdec",
  }

  it("heuristic（4 プロファイル × 2 盤面 × 資源バリアント有無）の棋譜が WP-3 前と完全一致する", () => {
    // HEAD 4d60bcc（WP-3 着手前・M15 お題導入前）に存在した 4 プロファイルの棋譜のみをゴールデン照合する。
    for (const profile of ["balanced", "aggressive", "science", "economic"] as const) {
      for (const boardId of ["grid7x7_hex", "grid6x6_hex"] as const) {
        const r = simulateAiMatch({ boardId, profiles: { A: profile, B: profile }, config: { objectivesEnabled: false, warPrepAttackBonus: 0 } })
        expect(digest(r.decisions.map((d) => d.command)), `sim:${boardId}:${profile}`).toBe(GOLDEN[`sim:${boardId}:${profile}`])
        const rv = simulateAiMatch({ boardId, profiles: { A: profile, B: "balanced" }, config: { useBoardDefaultResourceVariants: true, objectivesEnabled: false, warPrepAttackBonus: 0 } })
        expect(digest(rv.decisions.map((d) => d.command)), `simrv:${boardId}:${profile}`).toBe(GOLDEN[`simrv:${boardId}:${profile}`])
      }
    }
  })

  it("noisy-heuristic・ismcts の SIM 対局の棋譜が WP-3 前と完全一致する", () => {
    const legacyBaseline = { ...BASELINE, configOverrides: { ...BASELINE.configOverrides, objectivesEnabled: false, warPrepAttackBonus: 0 } }
    for (const seed of [11, 12]) {
      const n = playSimMatch({ boardId: "grid6x6_hex", variant: legacyBaseline, seed, policyA: "noisy-heuristic", policyB: "noisy-heuristic", profileA: "science", profileB: "economic" })
      expect(digest(n.commands), `noisy:${seed}`).toBe(GOLDEN[`noisy:${seed}`])
      expect(n.islandId).toBeUndefined()
    }
    const i = playSimMatch({ boardId: "grid6x6_hex", variant: legacyBaseline, seed: 5, policyA: "ismcts", policyB: "heuristic", ismctsOptions: FAST_ISMCTS, maxTotalSteps: 60 })
    expect(digest(i.commands)).toBe(GOLDEN["ismcts:5"])
    const i2 = playSimMatch({
      boardId: "grid6x6_hex",
      variant: { ...legacyBaseline, configOverrides: { ...legacyBaseline.configOverrides, useBoardDefaultResourceVariants: true } },
      seed: 6,
      policyA: "heuristic",
      policyB: "ismcts",
      profileB: "science",
      ismctsOptions: FAST_ISMCTS,
      maxTotalSteps: 60,
    })
    expect(digest(i2.commands)).toBe(GOLDEN["ismcts-rv:6"])
  })

  it("従来盤面の AI 入力は公開設定だけを持ち（ruleset・文明 ID なし）、既知マスの資源バリアントは観測から復元される", () => {
    const r = simulateAiMatch({ boardId: "grid6x6_hex", config: { useBoardDefaultResourceVariants: true }, maxTotalSteps: 30 })
    const ctx = buildAiDecisionContext(r.state, r.state.activePlayer)
    expect(ctx.ruleset).toBeUndefined()
    expect(ctx.civilizationIds).toBeUndefined()
    expect("resourceVariants" in ctx.config).toBe(false)
    expect("rngSeed" in ctx.config).toBe(false)
    const sanitized = sanitizeAiDecisionContext(ctx)
    const known = Object.keys(sanitized.config.resourceVariants).map(Number)
    expect(known.length).toBeGreaterThan(0)
    for (const t of known) {
      expect(ctx.observation.tiles[t].visibility).not.toBe("Unexplored")
      expect(sanitized.config.resourceVariants[t]).toBe(r.state.config.resourceVariants[t])
    }
  })
})

// ---- M14-A2 Major 2: 拡張効果のない島（M10 と等価）は採点も M10 の評価式に戻る ----

describe("M14-A2: hasExtendedScoringEffects と M10 互換島の採点一致", () => {
  const M10_EQUIVALENT = [
    { islandId: "astral_sanctuary", civOf: (c: CivilizationId): string => ASTRAL_CIVILIZATION_OF_CLASSIC[c] },
    { islandId: "classic_mediterranean", civOf: (c: CivilizationId): string => c },
  ] as const

  const legacyState = (a: CivilizationId, b: CivilizationId, seed: number): EngineState =>
    createInitialState(
      "grid6x6_hex",
      createVariantConfig(applyCivilizationsToConfig(M16_RULE_CONFIG, { A: a, B: b }), true, seed),
      getSimBoardPreset("grid6x6_hex"),
    )
  const islandState = (m: CoreIslandManifest, civA: string, civB: string, seed: number): EngineState =>
    createInitialStateFromIsland(m, { civA, civB, rngSeed: seed })
  const initialObs = (s: EngineState): PlayerObservation => buildAiDecisionContext(s, "A").observation

  it("classic_mediterranean・astral_sanctuary は false、ferro_cogs（通行不能）・spore_veins（アーキタイプ効果・紋章）は true", () => {
    for (const id of ["classic_mediterranean", "astral_sanctuary", "ferro_cogs", "spore_veins"] as const) {
      const m = getCoreIslandManifest(id)
      const civs = civIdsOf(m)
      const s = islandState(m, civs[0], civs[0], 1)
      const view = projectPublicRuleset(m.ruleset)
      const ctx = buildAiDecisionContext(s, "A")
      expect(hasExtendedScoringEffects(view, ctx.config, ctx.observation), id).toBe(id === "ferro_cogs" || id === "spore_veins")
    }
  })

  /** 旧経路と島経路を同じコマンド列で進め、各手の前に全プロファイルの rankAiCandidates（スコア・候補順・reason）を比べる。 */
  function lockstep(m: CoreIslandManifest, civOf: (c: CivilizationId) => string, a: CivilizationId, b: CivilizationId, seed: number): number {
    let ls = legacyState(a, b, seed)
    let is = islandState(m, civOf(a), civOf(b), seed)
    let steps = 0
    for (let i = 0; i < 600 && ls.status === "Playing"; i++) {
      const lctx = buildAiDecisionContext(ls, ls.activePlayer)
      const ictx = buildAiDecisionContext(is, is.activePlayer)
      expect(ictx.ruleset).toBeDefined()
      expect(hasExtendedScoringEffects(ictx.ruleset!, ictx.config, ictx.observation)).toBe(false)
      for (const profile of AI_PROFILES) {
        expect(rankAiCandidates(ictx, profile), `${m.islandId} ${a}×${b} step ${i} ${profile}`).toEqual(rankAiCandidates(lctx, profile))
      }
      const profile = AI_PROFILES[i % AI_PROFILES.length]
      const lo = stepAiPlayer(ls, { profile })
      const io = stepAiPlayer(is, { profile })
      expect(io.decision?.command).toEqual(lo.decision?.command)
      if (!lo.advanced) break
      ls = lo.state
      is = io.state
      steps++
    }
    expect(is.status).toBe(ls.status)
    expect(is.winner).toBe(ls.winner)
    return steps
  }

  for (const { islandId, civOf } of M10_EQUIVALENT) {
    it(`${islandId}: 全文明 × 全プロファイルで rankAiCandidates が M10_RULE_CONFIG 経路と同一（スコア・候補順・reason）`, () => {
      const m = getCoreIslandManifest(islandId)
      let steps = 0
      for (const civ of CIVILIZATION_IDS) {
        steps += lockstep(m, civOf, civ, "none", 3)
        steps += lockstep(m, civOf, "none", civ, 4)
      }
      expect(steps).toBeGreaterThan(500)
    })

    it(`${islandId}: heuristic / noisy-heuristic 対局が M10_RULE_CONFIG 経路と完全一致する（全文明・全プロファイル）`, () => {
      const islandVariant = { ...BASELINE, id: "island" }
      const comparable = (r: ReturnType<typeof playSimMatch>) => ({ w: r.winner, v: r.victoryReason, t: r.turns, a: r.vpA, b: r.vpB, c: r.commands })
      for (const civ of CIVILIZATION_IDS) {
        for (const [k, profile] of AI_PROFILES.entries()) {
          const other = AI_PROFILES[(k + 1) % AI_PROFILES.length]
          for (const policy of ["heuristic", "noisy-heuristic"] as const) {
            const seed = 40 + k
            const common = { seed, policyA: policy, policyB: policy, profileA: profile, profileB: other, ...(policy === "noisy-heuristic" ? { searchSeed: 900 + k } : {}) }
            const legacy = playSimMatch({ ...common, boardId: "grid6x6_hex", variant: { ...BASELINE, configOverrides: applyCivilizationsToConfig(M16_RULE_CONFIG, { A: civ, B: "none" }) } })
            const island = playSimMatch({ ...common, island: { manifest: m(islandId), civA: civOf(civ), civB: civOf("none") }, variant: islandVariant })
            expect(comparable(island), `${islandId} ${policy} ${civ} ${profile}/${other}`).toEqual(comparable(legacy))
          }
        }
      }
    })
  }
  function m(id: string): CoreIslandManifest {
    return getCoreIslandManifest(id)
  }

  describe("拡張効果をデータ定義に加えると自動的に拡張評価になる", () => {
    const astral = getCoreIslandManifest("astral_sanctuary")
    const base = projectPublicRuleset(astral.ruleset)
    const obs = initialObs(islandState(astral, "astral_none", "astral_none", 1))
    const cfg = buildAiDecisionContext(islandState(astral, "astral_none", "astral_none", 1), "A").config
    const withTileSpec = (id: string, patch: Partial<PublicRulesetView["tileSpecs"][string]>): PublicRulesetView => ({
      ...base,
      tileSpecs: { ...base.tileSpecs, [id]: { ...base.tileSpecs[id], id, passable: true, effects: [], ...patch } },
    })
    const resourceSlot = Object.keys(base.tileSpecs).find((k) => !k.includes(":") && base.tileSpecs[k].effects.some((e) => e.kind === "ConnectedCostDiscount")) as string
    const forest = featureSpecId("Forest")
    const hill = featureSpecId("Hill")
    const defense = facilitySpecId("Defense")
    const forestDef = base.tileSpecs[forest].effects[0]

    const withStackKeysRenamed = (id: string): PublicRulesetView =>
      withTileSpec(id, { ...base.tileSpecs[id], effects: base.tileSpecs[id].effects.map((e, i) => ({ ...e, stackKey: `renamed_${i}` }) as EffectSpec) })
    const withEffectPatched = (kind: EffectSpec["kind"], patch: Record<string, unknown>): PublicRulesetView => {
      const id = Object.keys(base.tileSpecs).find((k) => base.tileSpecs[k].effects.some((e) => e.kind === kind)) as string
      expect(id, kind).toBeDefined()
      return withTileSpec(id, { ...base.tileSpecs[id], effects: base.tileSpecs[id].effects.map((e) => (e.kind === kind ? ({ ...e, ...patch } as EffectSpec) : e)) })
    }

    it("基準（島1そのもの）と、stackKey だけを変えた森・資源の M10 標準効果は false", () => {
      expect(hasExtendedScoringEffects(base, cfg, obs)).toBe(false)
      expect(hasExtendedScoringEffects(withTileSpec(forest, { effects: [{ ...forestDef, stackKey: "renamed" } as EffectSpec] }), cfg, obs)).toBe(false)
      // M14-A2 再監査: タイル種表は全キー完全一致で比べるため、既存スロットの stackKey 改名だけが許容される（余剰スロットは下の true 側）。
      for (const id of Object.keys(base.tileSpecs).filter((k) => base.tileSpecs[k].effects.length > 0)) {
        expect(hasExtendedScoringEffects(withStackKeysRenamed(id), cfg, obs), id).toBe(false)
      }
      expect(hasExtendedScoringEffects(withTileSpec("extra_slot", { effects: [{ kind: "AutoHealMod", delta: 1, scope: "connectedEmpire", stackKey: "x" }] }), cfg, obs)).toBe(true)
    })

    it("再監査 Sol Major-1: 基礎産出だけを変えた資源（ore_front の初到達科学 2 → 20）は true で、科学プロファイルの該当資源マスへの移動スコアが上がる", () => {
      expect(base.tileSpecs.ore_front?.firstArrivalYield?.science).toBe(2)
      const boosted = withTileSpec("ore_front", { ...base.tileSpecs.ore_front, firstArrivalYield: { ...base.tileSpecs.ore_front.firstArrivalYield, science: 20 } })
      expect(hasExtendedScoringEffects(boosted, cfg, obs)).toBe(true)
      const oreMoveScore = (ctx: AiDecisionContext): number | null => {
        const scores = rankAiCandidates(ctx, "science")
          .filter((d) => d.command.kind === "StepMove" && ctx.observation.tiles[d.command.toTile]?.resourceSlotId === "ore_front")
          .map((d) => d.score)
        return scores.length > 0 ? Math.max(...scores) : null
      }
      let s = islandState(astral, "astral_none", "astral_none", 5)
      let raised = 0
      for (let i = 0; i < 300 && s.status === "Playing"; i++) {
        const ctx = buildAiDecisionContext(s, s.activePlayer)
        const plain = oreMoveScore(ctx)
        const boostedScore = oreMoveScore({ ...ctx, ruleset: boosted })
        if (plain !== null && boostedScore !== null) {
          expect(boostedScore).toBeGreaterThanOrEqual(plain)
          if (boostedScore > plain) raised++
        }
        const out = stepAiPlayer(s, { profile: "science" })
        if (!out.advanced) break
        s = out.state
      }
      expect(raised).toBeGreaterThan(0)
    })

    it("再監査 Luna Medium-1: ConnectedCostDiscount の discount（2 → 3）・AutoHealMod の delta（1 → 2）の変更はそれぞれ true", () => {
      expect(hasExtendedScoringEffects(withEffectPatched("ConnectedCostDiscount", { discount: 3 }), cfg, obs)).toBe(true)
      expect(hasExtendedScoringEffects(withEffectPatched("AutoHealMod", { delta: 2 }), cfg, obs)).toBe(true)
    })

    it("再監査: 森・丘・防衛施設のいずれかのタイル種を削除（欠落）すると true", () => {
      for (const id of [forest, hill, defense]) {
        const rest = Object.fromEntries(Object.entries(base.tileSpecs).filter(([k]) => k !== id))
        expect(hasExtendedScoringEffects({ ...base, tileSpecs: rest }, cfg, obs), id).toBe(true)
      }
    })

    it("再監査: config.forestDefenseReduction と森の CombatDefMod.delta を同時に 1 → 3 へ変えても true", () => {
      expect(cfg.forestDefenseReduction).toBe(1)
      expect((forestDef as { delta: number }).delta).toBe(1)
      const both = withTileSpec(forest, { ...base.tileSpecs[forest], effects: [{ ...forestDef, delta: 3 } as EffectSpec] })
      expect(hasExtendedScoringEffects(both, { ...cfg, forestDefenseReduction: 3 }, obs)).toBe(true)
    })

    it("資源の CombatDefMod・passable: false・森/丘/防衛施設の値変更・アーキタイプ効果・紋章・文明の拡張効果は true", () => {
      const cases: [string, PublicRulesetView, PlayerObservation][] = [
        ["資源に CombatDefMod", withTileSpec(resourceSlot, { ...base.tileSpecs[resourceSlot], effects: [...base.tileSpecs[resourceSlot].effects, { kind: "CombatDefMod", delta: 1, stackKey: "x" }] }), obs],
        ["passable: false", withTileSpec("wall", { passable: false }), obs],
        ["森の軽減量", withTileSpec(forest, { effects: [{ ...forestDef, delta: (forestDef as { delta: number }).delta + 1 } as EffectSpec] }), obs],
        ["森の効果 2 件", withTileSpec(forest, { effects: [forestDef, { kind: "CounterAtkMod", delta: 1, stackKey: "y" }] }), obs],
        ["丘の条件", withTileSpec(hill, { effects: [{ ...base.tileSpecs[hill].effects[0], condition: "always" } as EffectSpec] }), obs],
        ["防衛施設の適用範囲", withTileSpec(defense, { effects: [{ ...base.tileSpecs[defense].effects[0], appliesTo: "all" } as EffectSpec] }), obs],
        ["資源に YieldMod", withTileSpec("extra_slot", { effects: [{ kind: "YieldMod", currency: "science", connected: 1, enclave: 0, scope: "tile", stackKey: "z" }] }), obs],
        [
          "アーキタイプの TerrainRegenerate",
          { ...base, unitArchetypes: Object.fromEntries(Object.entries(base.unitArchetypes).map(([k, a]) => [k, { ...a, effects: [{ kind: "TerrainRegenerate", feature: "Forest", amount: 1 }] }])) } as PublicRulesetView,
          obs,
        ],
        ["遺跡プールの紋章", { ...base, ruinsPool: [...base.ruinsPool, { id: "e", labelKey: "e", effects: [emblemsOf(getCoreIslandManifest("spore_veins"))[0]] }] }, obs],
        ["観測した自軍の紋章", base, { ...obs, ownEmblems: [toEmblem(emblemsOf(getCoreIslandManifest("spore_veins"))[0])] }],
        ["公開された相手の紋章", base, { ...obs, opponentEmblems: [toEmblem(emblemsOf(getCoreIslandManifest("spore_veins"))[0])] }],
        [
          "文明の CombatAtkMod",
          { ...base, civilizations: { ...base.civilizations, astral_none: { ...base.civilizations.astral_none, effects: [{ kind: "CombatAtkMod", delta: 1, appliesTo: "melee_first", stackKey: "c" }] } } },
          obs,
        ],
      ]
      for (const [label, ruleset, o] of cases) expect(hasExtendedScoringEffects(ruleset, cfg, o), label).toBe(true)
    })

    it("拡張効果を加えた Ruleset を AI 入力に渡すと、M10 経路と異なる拡張評価（島の採点）に切り替わる", () => {
      const extended = withTileSpec(resourceSlot, { ...base.tileSpecs[resourceSlot], effects: [...base.tileSpecs[resourceSlot].effects, { kind: "CombatDefMod", delta: 1, stackKey: "x" }] })
      const walled = withTileSpec("wall", { passable: false })
      let s = islandState(astral, "astral_none", "astral_none", 5)
      let diffExtended = 0
      let diffWalled = 0
      for (let i = 0; i < 300 && s.status === "Playing"; i++) {
        const ctx = buildAiDecisionContext(s, s.activePlayer)
        for (const profile of AI_PROFILES) {
          const plain = rankAiCandidates(ctx, profile)
          if (JSON.stringify(rankAiCandidates({ ...ctx, ruleset: extended }, profile)) !== JSON.stringify(plain)) diffExtended++
          if (JSON.stringify(rankAiCandidates({ ...ctx, ruleset: walled }, profile)) !== JSON.stringify(plain)) diffWalled++
        }
        const out = stepAiPlayer(s, { profile: AI_PROFILES[i % AI_PROFILES.length] })
        if (!out.advanced) break
        s = out.state
      }
      expect(diffExtended).toBeGreaterThan(0)
      expect(diffWalled).toBeGreaterThan(0)
    })
  })
})

// ---- M14-A2 Major 1: playSimMatch の swapSearchStreams ----

describe("M14-A2: playSimMatch の swapSearchStreams（席交換時の探索ストリーム入れ替え）", () => {
  const MASK_A = 0x9e3779b9
  const MASK_B = 0x85ebca6b
  const spore = getCoreIslandManifest("spore_veins")
  const island = { manifest: spore, civA: noneCiv(spore), civB: noneCiv(spore) }
  const run = (extra: Partial<Parameters<typeof playSimMatch>[0]>) =>
    playSimMatch({ island, variant: BASELINE, seed: 21, policyA: "noisy-heuristic", policyB: "noisy-heuristic", ...extra })
  const key = (r: ReturnType<typeof playSimMatch>) => JSON.stringify({ w: r.winner, v: r.victoryReason, t: r.turns, c: r.commands })

  it("決定論: 同じ入力（swapSearchStreams: true）は同じ棋譜を返す", () => {
    expect(key(run({ searchSeed: 777, swapSearchStreams: true }))).toBe(key(run({ searchSeed: 777, swapSearchStreams: true })))
  })

  it("後方互換: 省略時と false は同一。単一ストリーム（searchSeed なし・ismcts なし）では true も効果を持たない", () => {
    expect(key(run({ searchSeed: 777, swapSearchStreams: false }))).toBe(key(run({ searchSeed: 777 })))
    expect(key(run({ swapSearchStreams: true }))).toBe(key(run({})))
    const legacy = (extra: Partial<Parameters<typeof playSimMatch>[0]>) =>
      key(playSimMatch({ boardId: "grid6x6_hex", variant: BASELINE, seed: 11, policyA: "noisy-heuristic", policyB: "noisy-heuristic", profileA: "science", profileB: "economic", ...extra }))
    expect(legacy({ swapSearchStreams: true })).toBe(legacy({}))
  })

  it("true で A/B の探索ストリームが入れ替わる（searchSeed ^ MASK_A ^ MASK_B の未交換対局と同一）・未交換とは別の対局になる", () => {
    for (const searchSeed of [777, 0x12345678, 31]) {
      const swapped = run({ searchSeed, swapSearchStreams: true })
      const equivalent = run({ searchSeed: (searchSeed ^ MASK_A ^ MASK_B) >>> 0 })
      expect(key(swapped)).toBe(key(equivalent))
    }
    const differs = [777, 778, 779].some((searchSeed) => key(run({ searchSeed, swapSearchStreams: true })) !== key(run({ searchSeed })))
    expect(differs).toBe(true)
  })

  it("ismcts 対局（searchSeed 省略時の固定マスター）でも true で入れ替わり、決定論を保つ", () => {
    const opts = { island, variant: BASELINE, seed: 22, policyA: "ismcts" as const, policyB: "noisy-heuristic" as const, ismctsOptions: FAST_ISMCTS, maxTotalSteps: 40 }
    const a = playSimMatch({ ...opts, swapSearchStreams: true })
    const b = playSimMatch({ ...opts, swapSearchStreams: true })
    expect(key(a)).toBe(key(b))
    expect(key(playSimMatch({ ...opts, swapSearchStreams: false }))).toBe(key(playSimMatch(opts)))
  })
})
