// M14: 5層＋IslandManifest のコア側データ型（Ruleset / Scenario / Manifest）・公開 Ruleset 射影・リプレイ記録・正規ハッシュ。
// 純粋モジュール（docs/spec/extension-architecture-and-effects.md §1.3・§2）。Flavor / AssetPack は src/web 側に置き、ここでは扱わない。
import type { BoardArchetypeId } from "./board-generator.ts"
import type { CivAbilityId } from "./civ-abilities.ts"
import type { EffectSpec, InstantEffectSpec, NonEmblemInstantEffectSpec } from "./effects.ts"
import type { RuleConfig } from "./ruleset.ts"
import type { BoardId, FacilityType, LandFeature, PlayerId, TechId, Terrain, TileId, UnitCommand } from "./types.ts"

// ---- Ruleset ----

/** 1島1アーキタイプ運用（M14 は既定1種）だが、将来の複数種へ拡張できるテーブル型。 */
export interface UnitArchetypeDefinition {
  readonly id: string
  readonly maxHp: number
  readonly attackPower: number
  readonly moveLimit: number
  readonly rangedAttackPower: number
  readonly rangedCounterPower: number
  readonly recruitCost: number
  /** 上限 2。 */
  readonly effects: readonly EffectSpec[]
}

/**
 * タイル種（地形・特徴・資源スロット・施設）の定義。基礎産出（firstArrivalYield / stableYield）は効果2枠と分離する。
 * tileSpecs のキーの規約: 地形 `terrain:<Terrain>`、特徴 `feature:<LandFeature>`、施設 `facility:<FacilityType>`、資源スロットはスロット ID。
 */
export interface TileSpecDefinition {
  readonly id: string
  readonly passable: boolean
  readonly firstArrivalYield?: { readonly treasury?: number; readonly science?: number }
  readonly stableYield?: {
    readonly treasury: number
    readonly enclaveTreasury: number
    readonly science: number
    readonly enclaveScience: number
  }
  /** 上限 2（基礎産出は含めない）。 */
  readonly effects: readonly EffectSpec[]
}

export interface CivilizationDefinition {
  readonly id: string
  readonly labelKey: string
  /** 上限 2。 */
  readonly effects: readonly EffectSpec[]
}

export interface RuinsOptionDefinition {
  readonly id: string
  readonly labelKey: string
  /** 上限 2。即時効果のみ。 */
  readonly effects: readonly InstantEffectSpec[]
  readonly tags?: readonly string[]
  readonly tier?: number
}

/** 3+1 固定枠の技術データ（先行3系統＋終端 Medieval）。 */
export interface TechMetadataDefinition {
  readonly costs: Readonly<Record<TechId, number>>
  readonly medievalRequiredTechs: number
  readonly spreadDelayTurns: number
}

export interface RulesetDefinition {
  readonly id: string
  readonly schemaVersion: 1
  readonly baseConfig: RuleConfig
  readonly unitArchetypes: Readonly<Record<string, UnitArchetypeDefinition>>
  readonly tileSpecs: Readonly<Record<string, TileSpecDefinition>>
  readonly civilizations: Readonly<Record<string, CivilizationDefinition>>
  readonly ruinsPool: readonly RuinsOptionDefinition[]
  /** 紋章上限・重複取得時の代替ボーナス（非紋章即時効果 1〜2 件）。 */
  readonly emblemOverflowFallback: readonly NonEmblemInstantEffectSpec[]
  readonly techOverrides: TechMetadataDefinition
  /** 内容ハッシュ（computeDefinitionRevision）。 */
  readonly revision: string
}

// ---- Scenario ----

export type ScenarioGraphDefinition =
  | {
      readonly kind: "hex"
      readonly rows: number
      readonly cols: number
      readonly offset: "odd-r" | "even-r"
      readonly terrain: readonly Terrain[]
      readonly landFeatures?: readonly LandFeature[]
    }
  | {
      readonly kind: "custom"
      readonly terrain: readonly Terrain[]
      readonly landFeatures?: readonly LandFeature[]
      /** 無向グラフの隣接リスト（対称・自己ループなし）。 */
      readonly adjacency: Readonly<Record<TileId, readonly TileId[]>>
      readonly layout?: readonly { readonly col: number; readonly row: number }[]
    }

export type InitialUnitId = "A0" | "A1" | "B0" | "B1"

export interface ScenarioDefinition {
  readonly id: string
  readonly schemaVersion: 1
  /** EngineState.boardId に入れる表示・AI 用のラベル（省略時 grid6x6_hex）。ロジックは参照しない。 */
  readonly boardLabel?: BoardId
  readonly graph: ScenarioGraphDefinition
  readonly capitals: Readonly<Record<PlayerId, TileId>>
  readonly initialUnits: Readonly<Record<InitialUnitId, TileId>>
  readonly initialOwners?: Readonly<Partial<Record<PlayerId, readonly TileId[]>>>
  /** 初期道路（陸のみ）。hasRoad: true で開通済みにする。 */
  readonly initialRoads: readonly { readonly tileId: TileId; readonly traffic: number }[]
  /** 資源スロット配置（TileId → tileSpecs のスロット ID）。Resource 特徴のマスで省略したものは既定スロット。 */
  readonly resourceSlots: Readonly<Record<TileId, string>>
  readonly revision: string
}

/** コア側の島マニフェスト（Flavor / AssetPack の束ねは src/web 側）。 */
export interface CoreIslandManifest {
  readonly islandId: string
  readonly ruleset: RulesetDefinition
  readonly scenario: ScenarioDefinition
  /** 三択必須の島か。省略時は「遺跡あり かつ ruinsChoiceEnabled」で判定する。 */
  readonly requireThreeChoiceRuins?: boolean
}

// ---- tileSpecs キーの規約 ----

export const terrainSpecId = (terrain: Terrain): string => `terrain:${terrain}`
export const featureSpecId = (feature: LandFeature): string => `feature:${feature}`
export const facilitySpecId = (facility: FacilityType): string => `facility:${facility}`
/** Resource 特徴のマスでスロット未指定のときの既定スロット ID。 */
export const DEFAULT_RESOURCE_SLOT_ID = "Resource"
export const DEFAULT_UNIT_ARCHETYPE_ID = "default"

/** 既定アーキタイプ（"default" があればそれ、なければ ID の UTF-16 コード単位順の先頭）。 */
export function resolveDefaultArchetype(ruleset: Pick<RulesetDefinition, "unitArchetypes">): UnitArchetypeDefinition {
  const direct = ruleset.unitArchetypes[DEFAULT_UNIT_ARCHETYPE_ID]
  if (direct !== undefined) return direct
  const ids = Object.keys(ruleset.unitArchetypes).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  if (ids.length === 0) throw new RangeError("unitArchetypes が空")
  return ruleset.unitArchetypes[ids[0]]
}

// ---- 公開 Ruleset 射影（B-04） ----

export type PublicRuleConfig = Omit<RuleConfig, "resourceVariants" | "rngSeed">
export interface PublicRulesetView extends Omit<RulesetDefinition, "baseConfig" | "revision"> {
  readonly baseConfig: PublicRuleConfig
}

/** 非公開フィールド（resourceVariants・rngSeed・revision）を取り除くだけの純関数。 */
export function projectPublicRuleset(ruleset: RulesetDefinition): PublicRulesetView {
  const { resourceVariants: _rv, rngSeed: _seed, ...baseConfig } = ruleset.baseConfig
  const { revision: _rev, baseConfig: _base, ...rest } = ruleset
  return { ...rest, baseConfig }
}

// ---- リプレイ ----

export type ReplayCommand = UnitCommand | { readonly kind: "EndPlayerTurn" }

export interface ReplayRecord {
  readonly schemaVersion: 1
  readonly islandId: string
  readonly rulesetId: string
  readonly rulesetRevision: string
  readonly scenarioId: string
  readonly scenarioRevision: string
  readonly civA: string
  readonly civB: string
  /** M16（Issue #5）: 勢力 A/B の装備文明能力 ID（省略時は空）。 */
  readonly abilitiesA?: readonly CivAbilityId[]
  readonly abilitiesB?: readonly CivAbilityId[]
  /** 再生時の PRNG 初期シード。常に baseConfig.rngSeed より優先する。 */
  readonly rngSeed: number
  /**
   * Issue #12（M17-D06）: 生成盤面で遊んだ対局の盤面参照。あれば島の固定 Scenario の代わりに
   * (islandId, archetypeId, seed) から盤面を生成し直し、scenarioId・scenarioRevision を照合して再生する。省略時は固定盤面。
   */
  readonly generatedBoard?: { readonly archetypeId: BoardArchetypeId; readonly seed: number }
  readonly commands: readonly ReplayCommand[]
}

// ---- 正規シリアライザと改訂ハッシュ（B-03） ----

/**
 * 再帰的正規シリアライザ。オブジェクトは全キーを UTF-16 コード単位順（`a < b ? -1 : a > b ? 1 : 0`）に並べ、JSON.stringify へ丸ごと渡さず直接連結する
 * （整数形式キーの数値順自動整列を避ける）。配列は順序を保ち、プリミティブは JSON.stringify。値が undefined のキーは省く。
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`
  }
  return JSON.stringify(value) ?? "null"
}

/** 文字列の UTF-8 バイト列（サロゲートペアを含む）。 */
export function encodeUtf8(input: string): number[] {
  const bytes: number[] = []
  for (const ch of input) {
    const cp = ch.codePointAt(0) as number
    if (cp < 0x80) bytes.push(cp)
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
  }
  return bytes
}

/** UTF-8 バイト列に対する 32-bit FNV-1a（offset 0x811c9dc5、prime 0x01000193）を 8 桁小文字16進で返す。 */
export function computeFnv1a32Hex(input: string): string {
  let h = 0x811c9dc5
  for (const b of encodeUtf8(input)) {
    h ^= b
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, "0")
}

/** トップレベルの excludeField（既定 revision）を除いた定義の canonicalJson を FNV-1a でハッシュする。 */
export function computeDefinitionRevision(def: object, excludeField = "revision"): string {
  const { [excludeField]: _omit, ...rest } = def as Record<string, unknown>
  return computeFnv1a32Hex(canonicalJson(rest))
}
