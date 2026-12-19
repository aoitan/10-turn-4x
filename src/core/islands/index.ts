// M14-WP4: 島レジストリ。`classic_mediterranean`（互換ベースライン）と採択済み 3 島の CoreIslandManifest を束ねる。
import type { CoreIslandManifest } from "../extension-types.ts"
import { ASTRAL_SANCTUARY_MANIFEST } from "./astral-sanctuary.ts"
import { CLASSIC_MEDITERRANEAN_MANIFEST } from "./classic-mediterranean.ts"
import { FERRO_COGS_MANIFEST } from "./ferro-cogs.ts"
import { SPORE_VEINS_MANIFEST } from "./spore-veins.ts"

export {
  CLASSIC_CIVILIZATION_DEFINITIONS,
  CLASSIC_COMPAT_RULESET_ID,
  buildLegacyTileSpecs,
  buildRulesetFromRuleConfig,
} from "./classic-compat.ts"

export const ISLAND_IDS = Object.freeze(["classic_mediterranean", "astral_sanctuary", "ferro_cogs", "spore_veins"] as const)
export type IslandId = (typeof ISLAND_IDS)[number]

export const CORE_ISLAND_MANIFESTS: Readonly<Record<IslandId, CoreIslandManifest>> = Object.freeze({
  classic_mediterranean: CLASSIC_MEDITERRANEAN_MANIFEST,
  astral_sanctuary: ASTRAL_SANCTUARY_MANIFEST,
  ferro_cogs: FERRO_COGS_MANIFEST,
  spore_veins: SPORE_VEINS_MANIFEST,
})

/** 島 ID から Core マニフェストを引く。未知の ID は RangeError（replayRecord の resolveIsland にそのまま渡せる）。 */
export function getCoreIslandManifest(islandId: string): CoreIslandManifest {
  if (!Object.hasOwn(CORE_ISLAND_MANIFESTS, islandId)) throw new RangeError(`未知の島 ID: ${islandId}`)
  return CORE_ISLAND_MANIFESTS[islandId as IslandId]
}
