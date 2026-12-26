// M14: 状態（真状態または観測から組み立てた同形の入力）から、効果の発生元（EffectSource）を集める純粋関数。
// 発生元の種類と scope の規約（docs/spec/extension-architecture-and-effects.md §4.1・§4.3）:
//   - タイル由来（地形・特徴・資源スロット・施設）: sourceId は `tile:${tileId}:${specId}`。scope 未指定は "tile"（その上の部隊・そのマス）。
//     ConnectedCostDiscount・VictoryThresholdMod は scope を持たず、タイル由来なら接続領（connectedEmpire）で効く。
//   - 勢力由来（文明・紋章）: sourceId は `civ:${id}` / `emblem:${id}`。scope 未指定は "faction"。
//   - ユニット種由来: sourceId は `unit:${archetypeId}`。その部隊自身に効く。
// rulesetDef を持たない従来の状態は、RuleConfig から作った互換タイル種表（islands/classic-compat.ts）を使う。
import type { CivAbilityId } from "./civ-abilities.ts"
import type { EffectSource, EffectSpec, FactionEmblem, SourceKind } from "./effects.ts"
import { DEFAULT_RESOURCE_SLOT_ID, DEFAULT_UNIT_ARCHETYPE_ID, facilitySpecId, featureSpecId, terrainSpecId } from "./extension-types.ts"
import { CIV_ABILITY_BY_ID } from "./civ-abilities.ts"
import type { RulesetDefinition, TileSpecDefinition, UnitArchetypeDefinition } from "./extension-types.ts"
import { buildLegacyTileSpecs } from "./islands/classic-compat.ts"
import type { RuleConfig } from "./ruleset.ts"
import type { FacilityType, LandFeature, PlayerId, Terrain, TileId, TileState } from "./types.ts"

/** 効果の評価に必要な状態の一部（EngineState はこれを満たす）。 */
export interface EffectContext {
  readonly config: Partial<RuleConfig>
  readonly rulesetDef?: Pick<RulesetDefinition, "tileSpecs" | "civilizations" | "unitArchetypes">
  readonly factionEmblems?: Readonly<Record<PlayerId, readonly FactionEmblem[]>>
  readonly civilizationIds?: Readonly<Record<PlayerId, string>>
  readonly playerAbilities?: Readonly<Record<PlayerId, readonly CivAbilityId[]>>
}

/** 効果の評価に使うタイルの形（TileState・観測のどちらからも作れる）。 */
export interface EffectTile {
  readonly id: TileId
  readonly terrain: Terrain | null
  readonly feature: LandFeature | null
  readonly facilities: readonly FacilityType[]
  /** null は資源スロットなし。undefined は従来どおり feature と config.resourceVariants から解決する。 */
  readonly resourceSlotId?: string | null
}

export type EffectScope = "tile" | "connectedEmpire" | "faction" | "capital"

export function tileSpecsOf(ctx: Pick<EffectContext, "config" | "rulesetDef">): Readonly<Record<string, TileSpecDefinition>> {
  return ctx.rulesetDef?.tileSpecs ?? buildLegacyTileSpecs(ctx.config)
}

/** マスの資源スロット ID（明示値 → 従来の feature: Resource ＋ resourceVariants → 既定スロット）。 */
export function resourceSlotIdOf(
  tile: Pick<EffectTile, "id" | "feature" | "resourceSlotId">,
  config: Partial<Pick<RuleConfig, "resourceVariants">>,
): string | null {
  if (tile.resourceSlotId !== undefined) return tile.resourceSlotId
  if (tile.feature !== "Resource") return null
  return config.resourceVariants?.[tile.id] ?? DEFAULT_RESOURCE_SLOT_ID
}

/**
 * M14-A1-M4: タイル定義上の進入可否。陸マスに載る特徴（`feature:<LandFeature>`）または資源スロットのタイル種に
 * `passable === false` があれば進入不可。地形（陸・海・山）の可否は MapGraph.isPassableFor が別に判定する。
 * rulesetDef を持たない従来の状態は常に true（互換タイル種はすべて通行可）。観測から呼ぶときは、未探索マス（terrain null）は
 * 常に true になり、資源スロットは観測済みの ID（observedResourceSlotIdOf）だけを渡す（隠れた資源の通行可否を漏らさない）。
 */
export function isTileSpecPassable(
  tile: Pick<EffectTile, "id" | "terrain" | "feature" | "resourceSlotId">,
  ctx: { readonly config: Partial<Pick<RuleConfig, "resourceVariants">>; readonly rulesetDef?: Pick<RulesetDefinition, "tileSpecs"> },
): boolean {
  if (ctx.rulesetDef === undefined || tile.terrain !== "Land") return true
  const specs = ctx.rulesetDef.tileSpecs
  if (tile.feature !== null && specs[featureSpecId(tile.feature)]?.passable === false) return false
  const slot = resourceSlotIdOf(tile, ctx.config)
  return slot === null || specs[slot]?.passable !== false
}

/** マスの資源スロットのタイル種（なければ null）。 */
export function resourceSpecOf(tile: EffectTile, ctx: Pick<EffectContext, "config" | "rulesetDef">): TileSpecDefinition | null {
  const slot = resourceSlotIdOf(tile, ctx.config)
  if (slot === null) return null
  return tileSpecsOf(ctx)[slot] ?? null
}

/** 効果の実効 scope（未指定時は発生元の種類から決める）。 */
export function scopeOf(effect: EffectSpec, origin: "tile" | "faction" | "unit"): EffectScope {
  if (origin === "unit") return "tile"
  const explicit = "scope" in effect ? effect.scope : undefined
  if (explicit !== undefined) return explicit
  if (origin === "faction") return "faction"
  if (effect.kind === "ConnectedCostDiscount" || effect.kind === "VictoryThresholdMod") return "connectedEmpire"
  return "tile"
}

function filtered(source: EffectSource, keep: (e: EffectSpec) => boolean): EffectSource | null {
  const effects: EffectSpec[] = []
  const effectIndices: number[] = []
  source.effects.forEach((e, i) => {
    if (keep(e)) {
      effects.push(e)
      effectIndices.push(source.effectIndices?.[i] ?? i)
    }
  })
  if (effects.length === 0) return null
  return { sourceKind: source.sourceKind, sourceId: source.sourceId, labelKey: source.labelKey, effects, effectIndices }
}

/** マスに載っているタイル種（地形・特徴・資源スロット・施設）をすべて発生元にする（scope で絞らない）。 */
export function tileEffectSources(tile: EffectTile, ctx: Pick<EffectContext, "config" | "rulesetDef">): EffectSource[] {
  const specs = tileSpecsOf(ctx)
  const out: EffectSource[] = []
  const push = (sourceKind: SourceKind, specId: string | null): void => {
    if (specId === null) return
    const spec = specs[specId]
    if (spec === undefined || spec.effects.length === 0) return
    out.push({ sourceKind, sourceId: `tile:${tile.id}:${specId}`, labelKey: `tileSpec.${specId}`, effects: spec.effects })
  }
  if (tile.terrain !== null) push("terrain", terrainSpecId(tile.terrain))
  if (tile.terrain === "Land" && tile.feature !== null) push("feature", featureSpecId(tile.feature))
  if (tile.terrain === "Land") push("resource", resourceSlotIdOf(tile, ctx.config))
  for (const f of tile.facilities) push("facility", facilitySpecId(f))
  return out
}

/** そのマス自身（scope "tile"）に効く発生元。 */
export function ownTileSources(tile: EffectTile, ctx: Pick<EffectContext, "config" | "rulesetDef">): EffectSource[] {
  return tileEffectSources(tile, ctx).flatMap((s) => filtered(s, (e) => scopeOf(e, "tile") === "tile") ?? [])
}

/** 接続自領の各マスから、接続領全体（scope "connectedEmpire"）に効く発生元。tiles は昇順に走査する。 */
export function connectedEmpireSources(
  tiles: Readonly<Record<TileId, EffectTile>>,
  connectedTileIds: readonly TileId[],
  ctx: Pick<EffectContext, "config" | "rulesetDef">,
): EffectSource[] {
  const ids = [...connectedTileIds].sort((a, b) => a - b)
  const out: EffectSource[] = []
  for (const id of ids) {
    const tile = tiles[id]
    if (tile === undefined) continue
    for (const s of tileEffectSources(tile, ctx)) {
      const kept = filtered(s, (e) => scopeOf(e, "tile") === "connectedEmpire")
      if (kept !== null) out.push(kept)
    }
  }
  return out
}

/** 勢力（文明・装備能力・永続紋章）の発生元。rulesetDef と civilizationIds を持つ状態だけが文明効果を持つ。 */
export function factionSources(ctx: EffectContext, player: PlayerId, emblemsOverride?: readonly FactionEmblem[] | null): EffectSource[] {
  const out: EffectSource[] = []
  const civId = ctx.civilizationIds?.[player]
  const civ = civId === undefined ? undefined : ctx.rulesetDef?.civilizations[civId]
  if (civ !== undefined && civ.effects.length > 0) {
    out.push({ sourceKind: "civ", sourceId: `civ:${civ.id}`, labelKey: civ.labelKey, effects: civ.effects })
  }
  const abilities = ctx.playerAbilities?.[player] ?? []
  for (const abilityId of abilities) {
    const ability = CIV_ABILITY_BY_ID[abilityId]
    if (ability !== undefined && ability.effects.length > 0) {
      out.push({ sourceKind: "civ", sourceId: `ability:${ability.id}`, labelKey: ability.labelKey, effects: ability.effects })
    }
  }
  const emblems = emblemsOverride === undefined ? (ctx.factionEmblems?.[player] ?? []) : (emblemsOverride ?? [])
  for (const emblem of emblems) {
    out.push({ sourceKind: "emblem", sourceId: `emblem:${emblem.emblemId}`, labelKey: emblem.labelKey, effects: [emblem.effect] })
  }
  return out
}

/** 勢力由来の発生元のうち、指定 scope の効果だけを残す。 */
export function factionSourcesWithScope(sources: readonly EffectSource[], scopes: readonly EffectScope[]): EffectSource[] {
  return sources.flatMap((s) => filtered(s, (e) => scopes.includes(scopeOf(e, "faction"))) ?? [])
}

/** 部隊のユニット種（rulesetDef を持つ状態だけ）。 */
export function archetypeOf(
  ctx: Pick<EffectContext, "rulesetDef">,
  archetypeId: string | undefined,
): UnitArchetypeDefinition | null {
  const table = ctx.rulesetDef?.unitArchetypes
  if (table === undefined) return null
  return table[archetypeId ?? DEFAULT_UNIT_ARCHETYPE_ID] ?? null
}

export function unitSources(ctx: Pick<EffectContext, "rulesetDef">, archetypeId: string | undefined): EffectSource[] {
  const archetype = archetypeOf(ctx, archetypeId)
  if (archetype === null || archetype.effects.length === 0) return []
  return [{ sourceKind: "unit", sourceId: `unit:${archetype.id}`, labelKey: `unit.${archetype.id}`, effects: archetype.effects }]
}

/** TileState を効果評価用のタイルへ（同形なのでそのまま使える）。 */
export const effectTileOf = (tile: TileState): EffectTile => tile
