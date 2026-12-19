// M14: 閉じた効果語彙（18 プリミティブ）と 4 レイヤー決定論解決（docs/spec/extension-architecture-and-effects.md §4）。
// 純粋モジュール: 状態・乱数・DOM・IO に依存しない。効果は指定フックで1回だけ評価し、他の効果を再発火させない（0連鎖）。
// 乱数（Mulberry32）は一切消費しない。入力の順序に依存しない（全順序で並べ替えてから評価する）。
import type { LandFeature, TechId } from "./types.ts"

// ---- 18 効果プリミティブ ----

export type CombatAtkAppliesTo = "melee_first" | "melee_all" | "ranged_first" | "all_first"
export type CombatAtkCondition = "always" | "stationedAtTurnStart" | "stationedHill"
export type ModifierScope = "tile" | "connectedEmpire" | "faction"
export type YieldScope = "tile" | "capital" | "connectedEmpire"
export type Currency = "treasury" | "science"

export interface CombatAtkModSpec {
  readonly kind: "CombatAtkMod"
  readonly delta: number
  readonly appliesTo: CombatAtkAppliesTo
  readonly condition?: CombatAtkCondition
  readonly scope?: ModifierScope
  readonly stackKey: string
}
/** delta は被ダメージ軽減量（正値で軽減）。 */
export interface CombatDefModSpec {
  readonly kind: "CombatDefMod"
  readonly delta: number
  readonly appliesTo?: "all" | "first_and_ranged_counter"
  readonly scope?: ModifierScope
  readonly stackKey: string
}
export interface CounterAtkModSpec {
  readonly kind: "CounterAtkMod"
  readonly delta: number
  readonly stackKey: string
}
export interface IgnoreTerrainDefenseSpec {
  readonly kind: "IgnoreTerrainDefense"
  readonly amount: number
  readonly stackKey: string
}
export interface YieldModSpec {
  readonly kind: "YieldMod"
  readonly currency: Currency
  readonly connected: number
  readonly enclave: number
  readonly scope: YieldScope
  readonly stackKey: string
}
export interface FirstArrivalYieldModSpec {
  readonly kind: "FirstArrivalYieldMod"
  readonly currency: Currency
  readonly amount: number
  readonly scope?: YieldScope
  readonly stackKey: string
}
export interface ConnectedCostDiscountSpec {
  readonly kind: "ConnectedCostDiscount"
  readonly target: "recruit" | "facility"
  readonly discount: number
  readonly stackKey: string
}
export interface VictoryThresholdModSpec {
  readonly kind: "VictoryThresholdMod"
  readonly target: "econTreasury" | "finalTechCost"
  readonly delta: number
  readonly stackKey: string
}
export interface RoadThresholdOverrideSpec {
  readonly kind: "RoadThresholdOverride"
  readonly threshold: number
  readonly stackKey: string
}
export interface AutoHealModSpec {
  readonly kind: "AutoHealMod"
  readonly delta: number
  readonly scope?: ModifierScope
  readonly stackKey: string
}

export type StaticModifierSpec =
  | CombatAtkModSpec
  | CombatDefModSpec
  | CounterAtkModSpec
  | IgnoreTerrainDefenseSpec
  | YieldModSpec
  | FirstArrivalYieldModSpec
  | ConnectedCostDiscountSpec
  | VictoryThresholdModSpec
  | RoadThresholdOverrideSpec
  | AutoHealModSpec

export interface FirstStepScoutSpec {
  readonly kind: "FirstStepScout"
  readonly mode: "first_step" | "first_step_once" | "every_step" | "range2"
}
export interface TerrainRegenerateSpec {
  readonly kind: "TerrainRegenerate"
  readonly feature: LandFeature
  readonly amount: number
}
export interface InitialTechSpec {
  readonly kind: "InitialTech"
  readonly tech: TechId
}
export interface CaptureHealSpec {
  readonly kind: "CaptureHeal"
  readonly amount: number
}
export type KeywordSpec = FirstStepScoutSpec | TerrainRegenerateSpec | InitialTechSpec | CaptureHealSpec

export interface GrantTreasurySpec {
  readonly kind: "GrantTreasury"
  readonly amount: number
}
export interface GrantScienceSpec {
  readonly kind: "GrantScience"
  readonly amount: number
}
export interface HealActorUnitSpec {
  readonly kind: "HealActorUnit"
  readonly amount: number
}
export interface GrantFactionEmblemSpec {
  readonly kind: "GrantFactionEmblem"
  readonly emblemId: string
  readonly labelKey: string
  readonly effect: StaticModifierSpec
}
export type InstantEffectSpec = GrantTreasurySpec | GrantScienceSpec | HealActorUnitSpec | GrantFactionEmblemSpec
export type NonEmblemInstantEffectSpec = Exclude<InstantEffectSpec, { kind: "GrantFactionEmblem" }>

export type EffectSpec = StaticModifierSpec | KeywordSpec | InstantEffectSpec
export type EffectKind = EffectSpec["kind"]

export const STATIC_MODIFIER_KINDS = Object.freeze([
  "CombatAtkMod",
  "CombatDefMod",
  "CounterAtkMod",
  "IgnoreTerrainDefense",
  "YieldMod",
  "FirstArrivalYieldMod",
  "ConnectedCostDiscount",
  "VictoryThresholdMod",
  "RoadThresholdOverride",
  "AutoHealMod",
] as const satisfies readonly StaticModifierSpec["kind"][])
export const KEYWORD_KINDS = Object.freeze([
  "FirstStepScout",
  "TerrainRegenerate",
  "InitialTech",
  "CaptureHeal",
] as const satisfies readonly KeywordSpec["kind"][])
export const INSTANT_EFFECT_KINDS = Object.freeze([
  "GrantTreasury",
  "GrantScience",
  "HealActorUnit",
  "GrantFactionEmblem",
] as const satisfies readonly InstantEffectSpec["kind"][])
export const EFFECT_KINDS: readonly EffectKind[] = Object.freeze([...STATIC_MODIFIER_KINDS, ...KEYWORD_KINDS, ...INSTANT_EFFECT_KINDS])

/** 各エンティティ（ユニット種・タイル種・文明・三択カード）の効果数上限。 */
export const MAX_MODS_PER_ENTITY = 2
/** 1勢力の永続紋章の上限。 */
export const MAX_FACTION_EMBLEMS = 3

const STATIC_SET: ReadonlySet<string> = new Set(STATIC_MODIFIER_KINDS)
const KEYWORD_SET: ReadonlySet<string> = new Set(KEYWORD_KINDS)
const INSTANT_SET: ReadonlySet<string> = new Set(INSTANT_EFFECT_KINDS)

export const isStaticModifier = (e: { readonly kind: string }): e is StaticModifierSpec => STATIC_SET.has(e.kind)
export const isKeyword = (e: { readonly kind: string }): e is KeywordSpec => KEYWORD_SET.has(e.kind)
export const isInstantEffect = (e: { readonly kind: string }): e is InstantEffectSpec => INSTANT_SET.has(e.kind)

// ---- 発生元と内訳 ----

/** 発生元の種類。並びが L3 の固定優先順（小さい側が優先）と内訳の出力順。clamp は L4 専用。 */
export const SOURCE_KINDS = Object.freeze([
  "base",
  "terrain",
  "feature",
  "resource",
  "facility",
  "unit",
  "civ",
  "emblem",
  "tech",
  "clamp",
] as const)
export type SourceKind = (typeof SOURCE_KINDS)[number]
export const sourceKindRank = (kind: SourceKind): number => SOURCE_KINDS.indexOf(kind)

export type BreakdownStatus = "applied" | "suppressed" | "overridden" | "clamped"

export interface BreakdownEntry {
  readonly layer: 1 | 2 | 3 | 4
  readonly sourceKind: SourceKind
  readonly sourceId: string
  readonly labelKey: string
  readonly delta: number
  readonly stackKey?: string
  readonly status?: BreakdownStatus
  /** 同一発生元内の効果の添字（全順序の最終キー）。 */
  readonly effectIndex?: number
}

/** 勢力の永続紋章（GrantFactionEmblem で獲得、上限 MAX_FACTION_EMBLEMS）。 */
export interface FactionEmblem {
  readonly emblemId: string
  readonly labelKey: string
  readonly effect: StaticModifierSpec
}

export interface EffectOrigin {
  readonly sourceKind: SourceKind
  /** タイル由来は `tile:${tileId}:${specId}`、それ以外は `${entityKind}:${entityId}`。 */
  readonly sourceId: string
  readonly labelKey: string
}

/** 効果を持つ発生元（ユニット種・タイル種・文明・紋章など）。 */
export interface EffectSource extends EffectOrigin {
  readonly effects: readonly EffectSpec[]
  /** effects を元の定義から絞り込んだときの、各効果の元の添字（effectIndex に使う）。省略時は配列の添字。 */
  readonly effectIndices?: readonly number[]
}

export interface BaseInput extends EffectOrigin {
  readonly value: number
}
export interface ModifierInput extends EffectOrigin {
  readonly stackKey: string
  readonly delta: number
  readonly effectIndex: number
  /** 非累積の比較範囲（既定は stackKey）。攻撃側・防御側を分けるなど、同じ stackKey を別群として扱うときに使う。 */
  readonly groupKey?: string
}
export interface OverrideInput extends EffectOrigin {
  readonly stackKey: string
  readonly value: number
  readonly effectIndex: number
}

export interface LayeredInput {
  /** L1 基礎値（数値なら発生元 base の1件）。 */
  readonly base: number | readonly BaseInput[]
  readonly baseLabelKey?: string
  readonly overrides?: readonly OverrideInput[]
  readonly modifiers?: readonly ModifierInput[]
  readonly clamp?: { readonly min?: number; readonly max?: number }
}

export interface LayeredResolution {
  readonly value: number
  readonly breakdown: readonly BreakdownEntry[]
}

/** Unicode コードポイント順の比較（localeCompare は使わない）。 */
export const compareCodePoints = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const compareOrigin = (a: EffectOrigin & { effectIndex?: number }, b: EffectOrigin & { effectIndex?: number }): number =>
  sourceKindRank(a.sourceKind) - sourceKindRank(b.sourceKind) ||
  compareCodePoints(a.sourceId, b.sourceId) ||
  (a.effectIndex ?? 0) - (b.effectIndex ?? 0)

/** L3 の代表選択の全順序（先頭が代表）: |delta| 最大 → 符号付き delta 最大 → sourceKind → sourceId → effectIndex。 */
const compareRepresentative = (a: ModifierInput, b: ModifierInput): number =>
  Math.abs(b.delta) - Math.abs(a.delta) || b.delta - a.delta || compareOrigin(a, b)

/** 内訳の出力全順序 (layer, sourceKindRank, sourceId, stackKey, effectIndex)。 */
const compareEntry = (a: BreakdownEntry, b: BreakdownEntry): number =>
  a.layer - b.layer ||
  sourceKindRank(a.sourceKind) - sourceKindRank(b.sourceKind) ||
  compareCodePoints(a.sourceId, b.sourceId) ||
  compareCodePoints(a.stackKey ?? "", b.stackKey ?? "") ||
  (a.effectIndex ?? 0) - (b.effectIndex ?? 0)

const entry = (
  layer: BreakdownEntry["layer"],
  origin: EffectOrigin,
  delta: number,
  status: BreakdownStatus,
  stackKey?: string,
  effectIndex?: number,
): BreakdownEntry =>
  Object.freeze({
    layer,
    sourceKind: origin.sourceKind,
    sourceId: origin.sourceId,
    labelKey: origin.labelKey,
    delta,
    ...(stackKey !== undefined ? { stackKey } : {}),
    status,
    ...(effectIndex !== undefined ? { effectIndex } : {}),
  })

const BASE_ORIGIN = (labelKey: string): EffectOrigin => ({ sourceKind: "base", sourceId: "base", labelKey })

function baseEntriesOf(input: LayeredInput): { readonly entries: BaseInput[]; readonly total: number } {
  const entries: BaseInput[] =
    typeof input.base === "number" ? [{ ...BASE_ORIGIN(input.baseLabelKey ?? "base"), value: input.base }] : [...input.base]
  return { entries, total: entries.reduce((s, e) => s + e.value, 0) }
}

/** L3 の非累積解決: groupKey（既定 stackKey）ごとに代表1件を applied、残りを suppressed（delta 0）。 */
export function resolveStackGroups(modifiers: readonly ModifierInput[]): { readonly entries: BreakdownEntry[]; readonly total: number } {
  const groups = new Map<string, ModifierInput[]>()
  for (const m of modifiers) {
    const key = m.groupKey ?? m.stackKey
    const list = groups.get(key)
    if (list === undefined) groups.set(key, [m])
    else list.push(m)
  }
  const entries: BreakdownEntry[] = []
  let total = 0
  for (const list of groups.values()) {
    const sorted = [...list].sort(compareRepresentative)
    sorted.forEach((m, i) => {
      if (i === 0) total += m.delta
      entries.push(entry(3, m, i === 0 ? m.delta : 0, i === 0 ? "applied" : "suppressed", m.stackKey, m.effectIndex))
    })
  }
  return { entries, total }
}

function assemble(
  baseTotal: number,
  baseEntries: readonly BaseInput[],
  overrides: readonly OverrideInput[],
  l3: { readonly entries: readonly BreakdownEntry[]; readonly total: number },
  clamp: LayeredInput["clamp"],
): LayeredResolution {
  const entries: BreakdownEntry[] = []
  let value = baseTotal
  const overridden = overrides.length > 0
  baseEntries.forEach((b, i) => entries.push(entry(1, b, b.value, overridden ? "overridden" : "applied", undefined, i)))
  if (overridden) {
    // L2: 最小値で置換。同値は sourceKind → sourceId → effectIndex の先頭を採る（入力順に非依存）。
    const sorted = [...overrides].sort((a, b) => a.value - b.value || compareOrigin(a, b))
    const winner = sorted[0]
    for (const o of sorted) {
      const applied = o === winner
      entries.push(entry(2, o, applied ? winner.value - baseTotal : 0, applied ? "applied" : "suppressed", o.stackKey, o.effectIndex))
    }
    value = winner.value
  }
  entries.push(...l3.entries)
  value += l3.total
  const min = clamp?.min
  const max = clamp?.max
  let clamped = value
  if (min !== undefined && clamped < min) clamped = min
  if (max !== undefined && clamped > max) clamped = max
  if (clamped !== value) {
    entries.push(entry(4, { sourceKind: "clamp", sourceId: "clamp", labelKey: clamped > value ? "clamp.min" : "clamp.max" }, clamped - value, "clamped"))
  }
  return Object.freeze({ value: clamped, breakdown: Object.freeze(entries.sort(compareEntry)) })
}

/**
 * 4 レイヤー決定論解決: L1 基礎値 → L2 上書き（0件なら維持、複数なら min） → L3 加減算（stackKey 非累積・異種全加算） → L4 クランプ。
 * 内訳の delta の合計は常に最終値に一致する（L1 の overridden 分は L2 の applied の delta で相殺される）。
 */
export function resolveNumericWithLayers(input: LayeredInput): LayeredResolution {
  const { entries, total } = baseEntriesOf(input)
  return assemble(total, entries, input.overrides ?? [], resolveStackGroups(input.modifiers ?? []), input.clamp)
}

// ---- 効果の抽出 ----

/** 発生元の効果のうち pick が値を返したものを L3 の入力にする（pick は null で除外）。 */
export function modifiersFrom(
  sources: readonly EffectSource[],
  pick: (effect: EffectSpec) => { readonly delta: number; readonly stackKey: string; readonly groupKey?: string } | null,
): ModifierInput[] {
  const out: ModifierInput[] = []
  for (const source of sources) {
    source.effects.forEach((effect, i) => {
      const effectIndex = source.effectIndices?.[i] ?? i
      const picked = pick(effect)
      if (picked === null) return
      out.push({
        sourceKind: source.sourceKind,
        sourceId: source.sourceId,
        labelKey: source.labelKey,
        stackKey: picked.stackKey,
        delta: picked.delta,
        effectIndex,
        ...(picked.groupKey !== undefined ? { groupKey: picked.groupKey } : {}),
      })
    })
  }
  return out
}

// ---- ドメイン別の解決（いずれも 4 レイヤー経由） ----

/** 道路化の必要通行回数（L2 RoadThresholdOverride、L4 >= 1）。 */
export function resolveRoadThreshold(base: number, sources: readonly EffectSource[]): LayeredResolution {
  const overrides: OverrideInput[] = []
  for (const source of sources) {
    source.effects.forEach((e, i) => {
      const effectIndex = source.effectIndices?.[i] ?? i
      if (e.kind === "RoadThresholdOverride") overrides.push({ ...origin(source), stackKey: e.stackKey, value: e.threshold, effectIndex })
    })
  }
  return resolveNumericWithLayers({ base, baseLabelKey: "base.roadThreshold", overrides, clamp: { min: 1 } })
}

const origin = (s: EffectOrigin): EffectOrigin => ({ sourceKind: s.sourceKind, sourceId: s.sourceId, labelKey: s.labelKey })

function resolveCostBreakdown(base: number, sources: readonly EffectSource[], target: "recruit" | "facility"): LayeredResolution {
  const modifiers = modifiersFrom(sources, (e) =>
    e.kind === "ConnectedCostDiscount" && e.target === target ? { delta: 0 - e.discount, stackKey: e.stackKey } : null,
  )
  return resolveNumericWithLayers({ base, baseLabelKey: `base.${target}Cost`, modifiers, clamp: { min: 0 } })
}

/** 実効徴兵費（ConnectedCostDiscount(recruit)、L4 >= 0）。 */
export const resolveRecruitCostBreakdown = (base: number, sources: readonly EffectSource[]): LayeredResolution =>
  resolveCostBreakdown(base, sources, "recruit")
/** 実効施設建設費（ConnectedCostDiscount(facility)、L4 >= 0）。 */
export const resolveFacilityCostBreakdown = (base: number, sources: readonly EffectSource[]): LayeredResolution =>
  resolveCostBreakdown(base, sources, "facility")

/** 手番末の安定産出（YieldMod、接続/飛び地別、L4 >= 0）。発生元の scope の絞り込みは呼び出し側で済ませる。 */
export function resolveStableYieldBreakdown(input: {
  readonly currency: Currency
  readonly connected: boolean
  readonly base: readonly BaseInput[]
  readonly sources: readonly EffectSource[]
}): LayeredResolution {
  const modifiers = modifiersFrom(input.sources, (e) =>
    e.kind === "YieldMod" && e.currency === input.currency ? { delta: input.connected ? e.connected : e.enclave, stackKey: e.stackKey } : null,
  )
  return resolveNumericWithLayers({ base: input.base, modifiers, clamp: { min: 0 } })
}

/** 新規領有時の先着産出（FirstArrivalYieldMod、L4 >= 0）。 */
export function resolveFirstArrivalYieldBreakdown(input: {
  readonly currency: Currency
  readonly base: readonly BaseInput[]
  readonly sources: readonly EffectSource[]
}): LayeredResolution {
  const modifiers = modifiersFrom(input.sources, (e) =>
    e.kind === "FirstArrivalYieldMod" && e.currency === input.currency ? { delta: e.amount, stackKey: e.stackKey } : null,
  )
  return resolveNumericWithLayers({ base: input.base, modifiers, clamp: { min: 0 } })
}

/** 実行時の勝利閾値（VictoryThresholdMod、割引後 L4 >= 0。基礎値 >= 1 は validateRuleset の責務）。 */
export function resolveVictoryThresholdBreakdown(input: {
  readonly target: VictoryThresholdModSpec["target"]
  readonly base: number
  readonly sources: readonly EffectSource[]
}): LayeredResolution {
  const modifiers = modifiersFrom(input.sources, (e) =>
    e.kind === "VictoryThresholdMod" && e.target === input.target ? { delta: e.delta, stackKey: e.stackKey } : null,
  )
  return resolveNumericWithLayers({ base: input.base, baseLabelKey: `base.${input.target}`, modifiers, clamp: { min: 0 } })
}

/** 手番末の接続回復量（healAmount + AutoHealMod、L4 >= 0）。 */
export function resolveAutoHealBreakdown(base: number, sources: readonly EffectSource[]): LayeredResolution {
  const modifiers = modifiersFrom(sources, (e) => (e.kind === "AutoHealMod" ? { delta: e.delta, stackKey: e.stackKey } : null))
  return resolveNumericWithLayers({ base, baseLabelKey: "base.healAmount", modifiers, clamp: { min: 0 } })
}

/** HP の L4 クランプ（0..maxHp）。 */
export const clampHp = (hp: number, maxHp: number): number => Math.max(0, Math.min(maxHp, hp))

// ---- 戦闘 ----

/** 戦闘の打撃種別: 近接先制・近接反撃・遠距離先制・遠距離反撃。 */
export type CombatStrike = "melee_first" | "melee_counter" | "ranged_first" | "ranged_counter"

/** 戦闘の片側。sources はその部隊に適用されうる発生元（足元のタイル・接続領の資源・勢力・ユニット種）を scope で絞ったもの。 */
export interface CombatSide {
  readonly sources: readonly EffectSource[]
  readonly stationedAtTurnStart: boolean
  /** 部隊が立つマスの特徴（stationedHill の判定に使う）。未知・陸以外は null。 */
  readonly standingFeature: LandFeature | null
}

export interface CombatDamageInput {
  readonly strike: CombatStrike
  /** L1: 攻撃力（打撃側のユニット種の基礎値）。 */
  readonly basePower: number
  /** 打撃を与える側。 */
  readonly attacker: CombatSide
  /** 打撃を受ける側。 */
  readonly defender: CombatSide
  readonly critBonus?: number
}

export interface CombatDamageResolution extends LayeredResolution {
  /** 打撃側の地形・特徴由来の加算（旧イベントの hillBonus）。 */
  readonly terrainAttackBonus: number
  /** 受け側の地形・特徴由来の軽減（旧イベントの forestReduction）。 */
  readonly terrainDefenseReduction: number
  /** 受け側の施設由来の軽減（旧イベントの defenseReduction）。 */
  readonly facilityDefenseReduction: number
  /** IgnoreTerrainDefense で相殺した量。 */
  readonly ignoredTerrainDefense: number
}

const ATTACK_APPLIES: Readonly<Record<CombatStrike, readonly CombatAtkAppliesTo[]>> = {
  melee_first: ["melee_first", "melee_all", "all_first"],
  melee_counter: ["melee_all"],
  ranged_first: ["ranged_first", "all_first"],
  ranged_counter: [],
}
const isCounter = (strike: CombatStrike): boolean => strike === "melee_counter" || strike === "ranged_counter"
const defenseApplies = (spec: CombatDefModSpec, strike: CombatStrike): boolean =>
  (spec.appliesTo ?? "all") === "all" || strike !== "melee_counter"
const conditionHolds = (spec: CombatAtkModSpec, side: CombatSide): boolean => {
  switch (spec.condition ?? "always") {
    case "always":
      return true
    case "stationedAtTurnStart":
      return side.stationedAtTurnStart
    case "stationedHill":
      return side.stationedAtTurnStart && side.standingFeature === "Hill"
  }
}
const isTerrainKind = (kind: SourceKind): boolean => kind === "terrain" || kind === "feature"

/**
 * 1打撃のダメージ（L1 攻撃力 → L3 攻撃修飾・防御修飾・地形防御相殺・クリティカル → L4 >= 1）。
 * 実行（真状態）と予測（観測＋公開 Ruleset）は同じこの関数を使い、渡す発生元だけが異なる。
 */
export function resolveCombatDamageBreakdown(input: CombatDamageInput): CombatDamageResolution {
  const { strike, attacker, defender } = input
  const attackMods = modifiersFrom(attacker.sources, (e) => {
    if (e.kind === "CombatAtkMod" && ATTACK_APPLIES[strike].includes(e.appliesTo) && conditionHolds(e, attacker)) {
      return { delta: e.delta, stackKey: e.stackKey, groupKey: `atk:${e.stackKey}` }
    }
    if (e.kind === "CounterAtkMod" && isCounter(strike)) return { delta: e.delta, stackKey: e.stackKey, groupKey: `counter:${e.stackKey}` }
    return null
  })
  const defenseMods = modifiersFrom(defender.sources, (e) =>
    e.kind === "CombatDefMod" && defenseApplies(e, strike) ? { delta: 0 - e.delta, stackKey: e.stackKey, groupKey: `def:${e.stackKey}` } : null,
  )
  const attackGroups = resolveStackGroups(attackMods)
  const defenseGroups = resolveStackGroups(defenseMods)
  // -0 を出さないよう、最後に + 0 で正規化する。
  const appliedSum = (entries: readonly BreakdownEntry[], keep: (e: BreakdownEntry) => boolean): number =>
    entries.filter((e) => e.status === "applied" && keep(e)).reduce((s, e) => s + e.delta, 0) + 0
  const terrainDefense = 0 - appliedSum(defenseGroups.entries, (e) => isTerrainKind(e.sourceKind))
  const facilityDefense = 0 - appliedSum(defenseGroups.entries, (e) => e.sourceKind === "facility")
  const terrainAttack = appliedSum(attackGroups.entries, (e) => isTerrainKind(e.sourceKind))

  // IgnoreTerrainDefense: 地形・特徴由来の防御軽減だけを、代表の合計 amount まで相殺する（施設・資源・紋章は残す）。
  const ignoreMods = modifiersFrom(attacker.sources, (e) =>
    e.kind === "IgnoreTerrainDefense" ? { delta: e.amount, stackKey: e.stackKey, groupKey: `ignore:${e.stackKey}` } : null,
  )
  const ignoreGroups = resolveStackGroups(ignoreMods)
  let remaining = terrainDefense
  const ignoreEntries = [...ignoreGroups.entries].sort(compareEntry).map((e) => {
    if (e.status !== "applied") return e
    const used = Math.max(0, Math.min(e.delta, remaining))
    remaining -= used
    return used === e.delta ? e : Object.freeze({ ...e, delta: used })
  })
  const ignored = terrainDefense - remaining

  const l3Entries = [...attackGroups.entries, ...defenseGroups.entries, ...ignoreEntries]
  let l3Total = attackGroups.total + defenseGroups.total + ignored
  const crit = input.critBonus ?? 0
  if (crit !== 0) {
    l3Entries.push(entry(3, { sourceKind: "base", sourceId: "crit", labelKey: "combat.crit" }, crit, "applied", "crit"))
    l3Total += crit
  }
  const resolved = assemble(
    input.basePower,
    [{ ...BASE_ORIGIN(`combat.${strike}`), value: input.basePower }],
    [],
    { entries: l3Entries, total: l3Total },
    { min: 1 },
  )
  return Object.freeze({
    ...resolved,
    terrainAttackBonus: terrainAttack,
    terrainDefenseReduction: terrainDefense,
    facilityDefenseReduction: facilityDefense,
    ignoredTerrainDefense: ignored,
  })
}
