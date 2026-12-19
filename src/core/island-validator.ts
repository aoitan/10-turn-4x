// M14: 静的な定義検証（docs/spec/extension-architecture-and-effects.md §4.4 ①）。定義を読むだけの同期純粋関数で、違反は RangeError。
// 実行時の紋章上限3は検出しない（実行時不変条件の責務）。各勝ち筋の成立は Witness で別途確認する（ここは必要条件のみ）。
import {
  EFFECT_KINDS,
  MAX_MODS_PER_ENTITY,
  isInstantEffect,
  isKeyword,
  isStaticModifier,
} from "./effects.ts"
import type { EffectSpec, StaticModifierSpec } from "./effects.ts"
import { isTileSpecPassable, ownTileSources } from "./effect-sources.ts"
import type { EffectTile } from "./effect-sources.ts"
import { resolveRoadThreshold } from "./effects.ts"
import { DEFAULT_RESOURCE_SLOT_ID, computeDefinitionRevision, featureSpecId } from "./extension-types.ts"
import type { CoreIslandManifest, RulesetDefinition, ScenarioDefinition } from "./extension-types.ts"
import { createRuleConfig } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import { LAND_FEATURES, PLAYER_IDS, TECH_IDS } from "./types.ts"
import type { LandFeature, TileId } from "./types.ts"

type EntityKind = "unit" | "tile" | "civ" | "ruins" | "emblem" | "fallback"

const fail = (message: string): never => {
  throw new RangeError(message)
}

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v)
function intIn(v: unknown, min: number, max: number, where: string): void {
  if (!isInt(v) || v < min || v > max) fail(`${where} は ${min}..${max} の整数でなければならない: ${String(v)}`)
}
function oneOf(v: unknown, allowed: readonly string[], where: string): void {
  if (typeof v !== "string" || !allowed.includes(v)) fail(`${where} は ${allowed.join("|")} のいずれか: ${String(v)}`)
}
function optionalOneOf(v: unknown, allowed: readonly string[], where: string): void {
  if (v !== undefined) oneOf(v, allowed, where)
}

const COMBAT = [-2, 4] as const
const DISCOUNT = [-8, 4] as const
const YIELD = [0, 4] as const
const GRANT = [0, 12] as const
const HEAL = [0, 6] as const
const ROAD = [1, 3] as const
const KNOWN_KINDS: ReadonlySet<string> = new Set(EFFECT_KINDS)
const MOD_SCOPES = ["tile", "connectedEmpire", "faction"]
const YIELD_SCOPES = ["tile", "capital", "connectedEmpire"]

function validateStatic(e: StaticModifierSpec, where: string): void {
  if (typeof e.stackKey !== "string" || e.stackKey.length === 0) fail(`${where}.stackKey は空でない文字列`)
  switch (e.kind) {
    case "CombatAtkMod":
      intIn(e.delta, ...COMBAT, `${where}.delta`)
      oneOf(e.appliesTo, ["melee_first", "melee_all", "ranged_first", "all_first"], `${where}.appliesTo`)
      optionalOneOf(e.condition, ["always", "stationedAtTurnStart", "stationedHill"], `${where}.condition`)
      optionalOneOf(e.scope, MOD_SCOPES, `${where}.scope`)
      return
    case "CombatDefMod":
      intIn(e.delta, ...COMBAT, `${where}.delta`)
      optionalOneOf(e.appliesTo, ["all", "first_and_ranged_counter"], `${where}.appliesTo`)
      optionalOneOf(e.scope, MOD_SCOPES, `${where}.scope`)
      return
    case "CounterAtkMod":
      intIn(e.delta, ...COMBAT, `${where}.delta`)
      return
    case "IgnoreTerrainDefense":
      intIn(e.amount, 0, COMBAT[1], `${where}.amount`)
      return
    case "YieldMod":
      oneOf(e.currency, ["treasury", "science"], `${where}.currency`)
      intIn(e.connected, ...YIELD, `${where}.connected`)
      intIn(e.enclave, ...YIELD, `${where}.enclave`)
      oneOf(e.scope, YIELD_SCOPES, `${where}.scope`)
      return
    case "FirstArrivalYieldMod":
      oneOf(e.currency, ["treasury", "science"], `${where}.currency`)
      intIn(e.amount, ...YIELD, `${where}.amount`)
      optionalOneOf(e.scope, YIELD_SCOPES, `${where}.scope`)
      return
    case "ConnectedCostDiscount":
      oneOf(e.target, ["recruit", "facility"], `${where}.target`)
      intIn(e.discount, ...DISCOUNT, `${where}.discount`)
      return
    case "VictoryThresholdMod":
      oneOf(e.target, ["econTreasury", "finalTechCost"], `${where}.target`)
      intIn(e.delta, ...DISCOUNT, `${where}.delta`)
      return
    case "RoadThresholdOverride":
      intIn(e.threshold, ...ROAD, `${where}.threshold`)
      return
    case "AutoHealMod":
      intIn(e.delta, ...HEAL, `${where}.delta`)
      optionalOneOf(e.scope, MOD_SCOPES, `${where}.scope`)
      return
  }
}

/** 効果1件の種類・パラメータ・配置先を検証する。 */
function validateEffect(e: EffectSpec, entity: EntityKind, where: string): void {
  if (e === null || typeof e !== "object" || typeof e.kind !== "string" || !KNOWN_KINDS.has(e.kind)) {
    fail(`${where}: 未知の効果プリミティブ ${String((e as { kind?: unknown })?.kind)}`)
  }
  if (isStaticModifier(e)) {
    if (entity === "ruins" || entity === "fallback") fail(`${where}: 常在修飾 ${e.kind} は三択カード・代替ボーナスに置けない`)
    validateStatic(e, where)
    return
  }
  if (isKeyword(e)) {
    const allowed: Readonly<Record<string, readonly EntityKind[]>> = {
      FirstStepScout: ["civ", "unit"],
      TerrainRegenerate: ["unit"],
      InitialTech: ["civ"],
      CaptureHeal: ["unit"],
    }
    if (!allowed[e.kind].includes(entity)) fail(`${where}: キーワード ${e.kind} は ${entity} に置けない`)
    switch (e.kind) {
      case "FirstStepScout":
        oneOf(e.mode, ["first_step", "first_step_once", "every_step", "range2"], `${where}.mode`)
        return
      case "TerrainRegenerate":
        oneOf(e.feature, LAND_FEATURES, `${where}.feature`)
        intIn(e.amount, ...HEAL, `${where}.amount`)
        return
      case "InitialTech":
        oneOf(e.tech, TECH_IDS, `${where}.tech`)
        return
      case "CaptureHeal":
        intIn(e.amount, ...HEAL, `${where}.amount`)
        return
    }
  }
  if (isInstantEffect(e)) {
    if (entity !== "ruins" && entity !== "fallback") fail(`${where}: 即時効果 ${e.kind} は三択カード以外に置けない`)
    switch (e.kind) {
      case "GrantTreasury":
      case "GrantScience":
        intIn(e.amount, ...GRANT, `${where}.amount`)
        return
      case "HealActorUnit":
        intIn(e.amount, ...HEAL, `${where}.amount`)
        return
      case "GrantFactionEmblem":
        if (entity === "fallback") fail(`${where}: 代替ボーナスに GrantFactionEmblem は置けない（無限再帰防止）`)
        if (typeof e.emblemId !== "string" || e.emblemId.length === 0) fail(`${where}.emblemId は空でない文字列`)
        if (typeof e.labelKey !== "string") fail(`${where}.labelKey は文字列`)
        if (e.effect === null || typeof e.effect !== "object" || !isStaticModifier(e.effect)) fail(`${where}.effect は常在修飾`)
        validateStatic(e.effect, `${where}.effect`)
        return
    }
  }
}

/** エンティティの効果列: 上限2・各効果の妥当性・(kind, stackKey) 重複禁止。 */
function validateEffectList(effects: readonly EffectSpec[], entity: EntityKind, where: string): void {
  if (!Array.isArray(effects)) fail(`${where}.effects は配列`)
  if (effects.length > MAX_MODS_PER_ENTITY) fail(`${where}: 効果数 ${effects.length} が上限 ${MAX_MODS_PER_ENTITY} を超える`)
  const keys = new Set<string>()
  effects.forEach((e, i) => {
    validateEffect(e, entity, `${where}.effects[${i}]`)
    if (isStaticModifier(e)) {
      const key = `${e.kind}\u0000${e.stackKey}`
      if (keys.has(key)) fail(`${where}: (${e.kind}, ${e.stackKey}) が重複`)
      keys.add(key)
    }
  })
}

/** Ruleset の静的検証。 */
export function validateRuleset(ruleset: RulesetDefinition): void {
  if (ruleset.schemaVersion !== 1) fail(`Ruleset.schemaVersion は 1: ${String(ruleset.schemaVersion)}`)
  if (typeof ruleset.id !== "string" || ruleset.id.length === 0) fail("Ruleset.id は空でない文字列")
  const config = createRuleConfig(ruleset.baseConfig)
  for (const key of ["economicVictoryTiles", "economicVictoryTreasury", "medievalTechCost", "roadThreshold"] as const) {
    if (config[key] < 1) fail(`基礎勝利閾値 baseConfig.${key} は 1 以上: ${config[key]}`)
  }
  const archetypes = Object.entries(ruleset.unitArchetypes)
  if (archetypes.length === 0) fail("unitArchetypes が空")
  for (const [id, a] of archetypes) {
    const where = `unitArchetypes.${id}`
    if (a.id !== id) fail(`${where}.id がキーと一致しない`)
    for (const k of ["maxHp", "attackPower", "moveLimit", "rangedAttackPower", "rangedCounterPower"] as const) {
      if (!isInt(a[k]) || a[k] < 1) fail(`${where}.${k} は 1 以上の整数`)
    }
    if (!isInt(a.recruitCost) || a.recruitCost < 0) fail(`${where}.recruitCost は 0 以上の整数`)
    validateEffectList(a.effects, "unit", where)
  }
  for (const [id, spec] of Object.entries(ruleset.tileSpecs)) {
    const where = `tileSpecs.${id}`
    if (spec.id !== id) fail(`${where}.id がキーと一致しない`)
    for (const [k, v] of Object.entries(spec.firstArrivalYield ?? {})) intIn(v, 0, 99, `${where}.firstArrivalYield.${k}`)
    for (const [k, v] of Object.entries(spec.stableYield ?? {})) intIn(v, 0, 99, `${where}.stableYield.${k}`)
    validateEffectList(spec.effects, "tile", where)
  }
  for (const [id, civ] of Object.entries(ruleset.civilizations)) {
    if (civ.id !== id) fail(`civilizations.${id}.id がキーと一致しない`)
    validateEffectList(civ.effects, "civ", `civilizations.${id}`)
  }
  const ruinsIds = new Set<string>()
  ruleset.ruinsPool.forEach((option, i) => {
    if (ruinsIds.has(option.id)) fail(`ruinsPool の候補 ID ${option.id} が重複`)
    ruinsIds.add(option.id)
    validateEffectList(option.effects, "ruins", `ruinsPool[${i}]`)
  })
  const fallback = ruleset.emblemOverflowFallback
  if (!Array.isArray(fallback) || fallback.length < 1 || fallback.length > 2) fail("emblemOverflowFallback は 1〜2 件")
  fallback.forEach((e, i) => validateEffect(e, "fallback", `emblemOverflowFallback[${i}]`))
  const tech = ruleset.techOverrides
  intIn(tech.medievalRequiredTechs, 0, 3, "techOverrides.medievalRequiredTechs")
  if (!isInt(tech.spreadDelayTurns) || tech.spreadDelayTurns < 0) fail("techOverrides.spreadDelayTurns は 0 以上の整数")
  for (const t of TECH_IDS) {
    const cost = tech.costs[t]
    if (!isInt(cost) || cost < 0) fail(`techOverrides.costs.${t} は 0 以上の整数`)
  }
  if (tech.costs.Medieval < 1) fail("techOverrides.costs.Medieval は 1 以上（基礎勝利閾値）")
  if (ruleset.revision !== computeDefinitionRevision(ruleset)) fail(`Ruleset.revision ${ruleset.revision} が内容ハッシュと一致しない`)
}

function tileCount(scenario: ScenarioDefinition): number {
  return scenario.graph.terrain.length
}

/** Scenario の初期マス t を効果評価用のタイルにする（初期施設なし。資源スロットは engine の初期化と同じ規則）。 */
export function scenarioEffectTile(scenario: ScenarioDefinition, t: TileId): EffectTile {
  const terrain = scenario.graph.terrain[t] ?? null
  const feature: LandFeature = scenario.graph.landFeatures?.[t] ?? "Plain"
  return {
    id: t,
    terrain,
    feature: terrain === "Land" ? feature : null,
    facilities: [],
    resourceSlotId: terrain === "Land" && feature === "Resource" ? (scenario.resourceSlots[t] ?? DEFAULT_RESOURCE_SLOT_ID) : null,
  }
}

/**
 * M14-A1-M2: Scenario の初期マス t の実効道路閾値（基礎 roadThreshold をタイル種の RoadThresholdOverride で L2 上書きし、L4 下限 1）。
 * 移動時の道路化（resolver の entered）と同じ resolveRoadThreshold・ownTileSources を使う。
 */
export function scenarioRoadThreshold(
  scenario: ScenarioDefinition,
  ruleset: Pick<RulesetDefinition, "tileSpecs" | "civilizations" | "unitArchetypes">,
  config: Pick<RuleConfig, "roadThreshold"> & Partial<RuleConfig>,
  t: TileId,
): number {
  return Math.max(1, resolveRoadThreshold(config.roadThreshold, ownTileSources(scenarioEffectTile(scenario, t), { config, rulesetDef: ruleset })).value)
}

/** Scenario の隣接（hex は odd-r / even-r の6近傍、custom は隣接リスト）。 */
function scenarioNeighbors(scenario: ScenarioDefinition): (t: TileId) => readonly TileId[] {
  const { graph } = scenario
  if (graph.kind === "custom") return (t) => graph.adjacency[t] ?? []
  const { rows, cols, offset } = graph
  return (t) => {
    const r = Math.floor(t / cols)
    const c = t % cols
    const shifted = offset === "odd-r" ? r % 2 === 1 : r % 2 === 0
    const deltas = shifted
      ? [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0], [1, 1]]
      : [[-1, -1], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 0]]
    const out: TileId[] = []
    for (const [dr, dc] of deltas) {
      const nr = r + dr
      const nc = c + dc
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) out.push(nr * cols + nc)
    }
    return out
  }
}

/** Scenario の静的検証（盤面・首都・初期部隊・初期道路・陸マス数）。 */
export function validateScenario(scenario: ScenarioDefinition, ruleset: RulesetDefinition): void {
  if (scenario.schemaVersion !== 1) fail(`Scenario.schemaVersion は 1: ${String(scenario.schemaVersion)}`)
  const { graph } = scenario
  const count = tileCount(scenario)
  const inRange = (t: TileId): boolean => isInt(t) && t >= 0 && t < count
  const isLand = (t: TileId): boolean => inRange(t) && graph.terrain[t] === "Land"
  if (graph.kind === "hex") {
    if (!isInt(graph.rows) || !isInt(graph.cols) || graph.rows < 1 || graph.cols < 1 || graph.rows * graph.cols !== count) {
      fail("hex 盤面の行列数と地形配列の長さが一致しない")
    }
  } else {
    for (const [key, list] of Object.entries(graph.adjacency)) {
      const a = Number(key)
      if (!inRange(a)) fail(`隣接リストのタイル ${key} が範囲外`)
      for (const b of list) {
        if (!inRange(b)) fail(`辺 (${a}, ${b}) が範囲外`)
        if (a === b) fail(`自己ループ (${a}, ${b})`)
        if (!(graph.adjacency[b] ?? []).includes(a)) fail(`辺 (${a}, ${b}) が無向対称でない`)
      }
    }
  }
  const features = graph.landFeatures ?? []
  if (graph.landFeatures !== undefined && features.length !== count) fail("landFeatures の長さが地形配列と一致しない")
  features.forEach((f, t) => {
    oneOf(f, LAND_FEATURES, `landFeatures[${t}]`)
    if (graph.terrain[t] !== "Land" && f !== "Plain") fail(`陸以外のマス ${t} に特徴 ${f}`)
  })
  const capitals = PLAYER_IDS.map((p) => scenario.capitals[p])
  for (const p of PLAYER_IDS) if (!isLand(scenario.capitals[p])) fail(`${p} の首都 ${scenario.capitals[p]} は陸でなければならない`)
  if (capitals[0] === capitals[1]) fail("両首都が同じマス")
  const occupied = new Set<TileId>()
  for (const [id, pos] of Object.entries(scenario.initialUnits)) {
    if (!isLand(pos)) fail(`初期部隊 ${id} の位置 ${pos} は陸でなければならない（海・山・範囲外は不可）`)
    if (occupied.has(pos)) fail(`初期部隊 ${id} の位置 ${pos} が他の部隊と重なる`)
    occupied.add(pos)
  }
  for (const p of PLAYER_IDS) {
    for (const t of scenario.initialOwners?.[p] ?? []) if (!isLand(t)) fail(`${p} の初期領有 ${t} は陸でなければならない`)
  }
  const config = createRuleConfig(ruleset.baseConfig)
  for (const road of scenario.initialRoads) {
    if (!inRange(road.tileId)) fail(`初期道路 ${road.tileId} が範囲外`)
    if (!isLand(road.tileId)) fail(`初期道路 ${road.tileId} は陸（Land）でなければならない`)
    if (!isInt(road.traffic) || road.traffic < 0) fail(`初期道路 ${road.tileId} の traffic は 0 以上の整数`)
    // M14-A1-M2: 開通済みの初期道路は、そのマスの実効道路閾値（L2 上書き・L4 下限 1）以上の通行量でなければならない。
    const threshold = scenarioRoadThreshold(scenario, ruleset, config, road.tileId)
    if (road.traffic < threshold) fail(`初期道路 ${road.tileId} の traffic ${road.traffic} が実効道路閾値 ${threshold} に届かない`)
  }
  for (const key of Object.keys(scenario.resourceSlots)) {
    const t = Number(key)
    if (!isLand(t) || features[t] !== "Resource") fail(`資源スロット ${key} は Resource 特徴の陸マスでなければならない`)
  }
  const landCount = graph.terrain.filter((t) => t === "Land").length
  if (landCount < ruleset.baseConfig.economicVictoryTiles) {
    fail(`陸マス数 ${landCount} が経済勝利の必要接続数 ${ruleset.baseConfig.economicVictoryTiles} に届かない`)
  }
  // M14-A1-M3: 連結性は次の3項目を個別に検証する。
  //   ① グラフ全体の連結性（全タイルが隣接で1つにつながる。孤立タイル・非連結の島を拒否）。
  //   ② 移動規則に沿う到達性（通行可能な陸＝陸かつタイル種が passable: false でない、海は seaPassable のときだけ進める）で、
  //      首都 A から首都 B・全初期部隊・全初期領有に届く。両首都・初期部隊・初期領有は通行可能な陸でなければならない。
  //   ③ 首都ごとに、移動規則で届く通行可能な陸マスが経済勝利の必要接続数以上（山などで隔てた到達不能な陸を合算しない）。
  const neighbors = scenarioNeighbors(scenario)
  const reach = (from: TileId, canEnter: (t: TileId) => boolean): Set<TileId> => {
    const seen = new Set<TileId>([from])
    const queue: TileId[] = [from]
    for (let head = 0; head < queue.length; head++) {
      for (const n of neighbors(queue[head])) {
        if (seen.has(n) || !inRange(n) || !canEnter(n)) continue
        seen.add(n)
        queue.push(n)
      }
    }
    return seen
  }
  // ① グラフ全体の連結性。
  if (count > 0) {
    const all = reach(0, () => true)
    if (all.size !== count) {
      const isolated = Array.from({ length: count }, (_, t) => t).filter((t) => !all.has(t))
      fail(`盤面グラフ全体が連結していない（タイル 0 から届かないタイル: ${isolated.join(", ")}）`)
    }
  }
  // ② 移動規則に沿う首都間・初期配置の到達性。
  const specCtx = { config, rulesetDef: ruleset }
  const isPassableLand = (t: TileId): boolean => isLand(t) && isTileSpecPassable(scenarioEffectTile(scenario, t), specCtx)
  const canMove = (t: TileId): boolean => isPassableLand(t) || (inRange(t) && graph.terrain[t] === "Sea" && config.seaPassable)
  for (const p of PLAYER_IDS) {
    if (!isPassableLand(scenario.capitals[p])) fail(`${p} の首都 ${scenario.capitals[p]} が通行不能（passable: false）`)
  }
  for (const [id, pos] of Object.entries(scenario.initialUnits)) {
    if (!isPassableLand(pos)) fail(`初期部隊 ${id} の位置 ${pos} が通行不能（passable: false）`)
  }
  for (const p of PLAYER_IDS) {
    for (const t of scenario.initialOwners?.[p] ?? []) if (!isPassableLand(t)) fail(`${p} の初期領有 ${t} が通行不能（passable: false）`)
  }
  const fromA = reach(scenario.capitals.A, canMove)
  if (!fromA.has(scenario.capitals.B)) {
    fail(`両首都 ${scenario.capitals.A}・${scenario.capitals.B} が移動規則（通行可能な陸・seaPassable の海）で連結していない（分断グラフ）`)
  }
  for (const [id, pos] of Object.entries(scenario.initialUnits)) {
    if (!fromA.has(pos)) fail(`初期部隊 ${id} の位置 ${pos} に首都から移動規則で到達できない（分断グラフ）`)
  }
  for (const p of PLAYER_IDS) {
    for (const t of scenario.initialOwners?.[p] ?? []) {
      if (!fromA.has(t)) fail(`${p} の初期領有 ${t} に首都から移動規則で到達できない（分断グラフ）`)
    }
  }
  // ③ 首都ごとの経済勝利に必要な陸の接続数。
  for (const p of PLAYER_IDS) {
    const landReached = [...reach(scenario.capitals[p], canMove)].filter(isPassableLand).length
    if (landReached < config.economicVictoryTiles) {
      fail(`${p} の首都 ${scenario.capitals[p]} から移動規則で届く通行可能な陸 ${landReached} マスが経済勝利の必要接続数 ${config.economicVictoryTiles} に届かない`)
    }
  }
  if (scenario.revision !== computeDefinitionRevision(scenario)) fail(`Scenario.revision ${scenario.revision} が内容ハッシュと一致しない`)
}

/** Ruleset と Scenario の一括検証（参照整合・三択必須契約を含む唯一の入口）。 */
export function validateCoreIslandManifest(manifest: CoreIslandManifest): void {
  if (typeof manifest.islandId !== "string" || manifest.islandId.length === 0) fail("islandId は空でない文字列")
  const { ruleset, scenario } = manifest
  validateRuleset(ruleset)
  validateScenario(scenario, ruleset)
  const features = scenario.graph.landFeatures ?? []
  const used = new Set<LandFeature>(features.filter((f, t) => f !== "Plain" && scenario.graph.terrain[t] === "Land"))
  for (const f of used) if (ruleset.tileSpecs[featureSpecId(f)] === undefined) fail(`特徴 ${f} の tileSpecs（${featureSpecId(f)}）がない`)
  features.forEach((f, t) => {
    if (f !== "Resource") return
    const slot = scenario.resourceSlots[t] ?? DEFAULT_RESOURCE_SLOT_ID
    if (ruleset.tileSpecs[slot] === undefined) fail(`マス ${t} の資源スロット ${slot} が tileSpecs にない`)
  })
  const hasRuins = used.has("Ruins")
  const config = ruleset.baseConfig
  const required = manifest.requireThreeChoiceRuins ?? (hasRuins && config.ruinsChoiceEnabled === true)
  if (required && !(config.ruinsChoiceEnabled === true && config.ruinsCandidateCount === 3 && ruleset.ruinsPool.length >= 3)) {
    fail(
      `三択必須シナリオは ruinsChoiceEnabled=true・ruinsCandidateCount=3・ruinsPool>=3 でなければならない（${String(config.ruinsChoiceEnabled)}・${config.ruinsCandidateCount}・${ruleset.ruinsPool.length}）`,
    )
  }
}
