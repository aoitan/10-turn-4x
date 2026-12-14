// M14-WP6: 島ごとのフレーバー定義の型（純粋データ。DOM・時刻・乱数・IO に依存しない）。
import type { FacilityType, PlayerId, TechId, VictoryReason, Winner } from "../../core/types.ts"

/** 群島の島 ID（core の IslandId と同じ文字列リテラル。web 側は core の islands/ を import せずに独立して持つ）。 */
export type FlavorIslandId = "classic_mediterranean" | "astral_sanctuary" | "ferro_cogs" | "spore_veins"

/** BGM/SE プリセット（audio.ts が音階・音色を切り替える）。 */
export type AudioPresetId = "mediterranean" | "astral" | "ferro" | "spore"

/** UI テーマトークン（CSS カスタムプロパティへ写す値）。 */
export interface ThemeTokens {
  readonly bg: string
  readonly bgDeep: string
  readonly card: string
  readonly card2: string
  readonly accent: string
  readonly accentBright: string
  readonly border: string
  readonly text: string
  readonly muted: string
  readonly seaFrame: string
  readonly danger: string
  readonly colorScheme: "dark" | "light"
}

/** 盤面の地形・特徴の塗りキー（board.ts の FillKind と同じ語彙）。 */
export const BOARD_TERRAIN_KEYS = ["Plain", "Forest", "Hill", "Resource", "ResourceIron", "ResourceOre", "Ruins", "RuinsExplored", "Sea", "Mountain"] as const
export type BoardTerrainKey = (typeof BOARD_TERRAIN_KEYS)[number]

export interface BoardPalette {
  /** 視界内（Visible）の塗り。 */
  readonly terrain: Readonly<Record<BoardTerrainKey, string>>
  /** 探索済み（記憶）の塗り。視界内より明度・彩度を落とす。 */
  readonly memoryFill: Readonly<Record<BoardTerrainKey, string>>
}

/** 名称・短縮表記・絵文字記号・説明の4点セット。 */
export interface EmblemLabel {
  readonly name: string
  readonly shortLabel: string
  readonly emblem: string
  readonly desc: string
}

export interface FacilityLabel {
  readonly title: string
  readonly shortLabel: string
  readonly tacticalNote: string
}

export interface TechLabel {
  readonly title: string
  readonly epithet: string
  readonly lore: string
  readonly tacticalNote: string
}

export interface CivilizationLabel {
  readonly title: string
  readonly emblem: string
  readonly tagline: string
  readonly lore: string
  readonly strategyHint: string
}

export interface RuinsLabel {
  readonly emblem: string
  readonly tribeTitle: string
  readonly story: string
}

export interface PermanentEmblemLabel {
  readonly emblem: string
  readonly title: string
  readonly desc: string
}

export interface RuleGuideSectionDef {
  readonly badge: string
  readonly title: string
  readonly items: readonly string[]
}

export interface VictoryEpilogueText {
  readonly title: string
  readonly subtitle: string
  readonly body: string
}

export type TerrainLabelKey = "Land" | "Sea" | "Mountain"
export type FeatureLabelKey = "Plain" | "Forest" | "Hill" | "Resource" | "Ruins" | "RuinsExplored"

export interface IslandFlavorDefinition {
  readonly islandId: FlavorIslandId
  readonly title: string
  readonly englishTitle: string
  readonly tagline: string
  /** カード右上などに出す島のバッジ記号。 */
  readonly badge: string
  /** 戦略特徴タグ（群島セレクトカード）。 */
  readonly featureTags: readonly string[]
  /** 基準ルールとの差分サマリ。 */
  readonly ruleSummary: string
  readonly estimatedTime: string
  readonly themeTokens: ThemeTokens
  readonly boardPalette: BoardPalette
  readonly terrainLabels: Readonly<Record<TerrainLabelKey, EmblemLabel>>
  readonly featureLabels: Readonly<Record<FeatureLabelKey, EmblemLabel>>
  /** 資源スロット ID（scenario.resourceSlots の値、既定は "Resource"）→ ラベル。 */
  readonly resourceLabels: Readonly<Record<string, EmblemLabel>>
  readonly facilityLabels: Readonly<Record<FacilityType, FacilityLabel>>
  readonly techLabels: Readonly<Record<TechId, TechLabel>>
  /** 文明 ID → 文言。 */
  readonly civilizations: Readonly<Record<string, CivilizationLabel>>
  /** 遺跡三択の選択肢 ID → 文言。 */
  readonly ruins: Readonly<Record<string, RuinsLabel>>
  /** 永続紋章 ID → 文言（紋章を持たない島は空）。 */
  readonly emblems: Readonly<Record<string, PermanentEmblemLabel>>
  readonly ruleGuideSections: readonly RuleGuideSectionDef[]
  readonly formatVictoryEpilogue: (winner: Winner, reason: VictoryReason, civs: Readonly<Record<PlayerId, string>>) => VictoryEpilogueText
  readonly audioPreset: AudioPresetId
}
