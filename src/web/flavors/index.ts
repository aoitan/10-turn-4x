// 島フレーバーのレジストリ（純粋データ）。島 ID → IslandFlavorDefinition。
import { ASTRAL_SANCTUARY_FLAVOR } from "./astral-sanctuary.ts"
import { CLASSIC_MEDITERRANEAN_FLAVOR } from "./classic-mediterranean.ts"
import { FERRO_COGS_FLAVOR } from "./ferro-cogs.ts"
import { SPORE_VEINS_FLAVOR } from "./spore-veins.ts"
import type { FlavorIslandId, IslandFlavorDefinition } from "./types.ts"

export type { AudioPresetId, BoardTerrainKey, FlavorIslandId, IslandFlavorDefinition, ThemeTokens } from "./types.ts"
export { createEpilogueFormatter } from "./shared.ts"

/** 群島セレクトに並べる3島（Step 1 のカード順）。 */
export const ARCHIPELAGO_ISLAND_IDS = ["astral_sanctuary", "ferro_cogs", "spore_veins"] as const
/** 互換アーカイブ（回帰・比較用）。 */
export const ARCHIVE_ISLAND_IDS = ["classic_mediterranean"] as const
export const ALL_ISLAND_IDS = [...ARCHIPELAGO_ISLAND_IDS, ...ARCHIVE_ISLAND_IDS] as const

export const ISLAND_FLAVORS: Readonly<Record<FlavorIslandId, IslandFlavorDefinition>> = Object.freeze({
  classic_mediterranean: CLASSIC_MEDITERRANEAN_FLAVOR,
  astral_sanctuary: ASTRAL_SANCTUARY_FLAVOR,
  ferro_cogs: FERRO_COGS_FLAVOR,
  spore_veins: SPORE_VEINS_FLAVOR,
})

/** 島 ID からフレーバーを引く。未知の ID は RangeError。 */
export function getIslandFlavor(islandId: string): IslandFlavorDefinition {
  if (!Object.hasOwn(ISLAND_FLAVORS, islandId)) throw new RangeError(`未知の島 ID: ${islandId}`)
  return ISLAND_FLAVORS[islandId as FlavorIslandId]
}

export function isFlavorIslandId(value: string | null | undefined): value is FlavorIslandId {
  return value !== null && value !== undefined && Object.hasOwn(ISLAND_FLAVORS, value)
}
