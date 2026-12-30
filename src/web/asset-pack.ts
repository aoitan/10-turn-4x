// M14-WP6: AssetPack の静的 TS 定義（論理アセット ID → 画像スロット）と純粋な解決ヘルパー、群島セレクト用の盤面縮図 SVG。
// 画像の取得（fetch 等）は一切しない。未登録スロットは null を返し、board.ts がベクター SVG へ自動フォールバックする
// （画像が1枚もなくてもゲームは完全に動作する。asset-production-spec.md §2.1）。DOM・時刻・乱数に依存しない。
import type { PlayerId } from "../core/types.ts"
import { dioramaThemeOf } from "./diorama.ts"
import { getIslandFlavor, isFlavorIslandId } from "./flavors/index.ts"
import type { BoardTerrainKey, FlavorIslandId } from "./flavors/index.ts"

export type AssetCamera = "top_down" | "oblique_35"

export interface AssetSlotEntry {
  /** public/assets/packs/<packId>/ 配下のスプライト。 */
  readonly spritePath: string
  /** 記憶マス用の減彩 PNG（省略時は呼び出し側で透明度などの代替表現）。 */
  readonly memorySpritePath?: string
  /** civ_color 有効時の陣営別 PNG。 */
  readonly civVariants?: Readonly<Record<"A" | "B", string>>
  readonly width: number
  readonly height: number
  /** スプライト画像のピクセル座標（左上原点）。配置先の基準点（ヘクス中心または足元）をこの座標で指す。 */
  readonly anchor: readonly [number, number]
  /** ヘクス中心を原点とした描画占有範囲（論理 px）。 */
  readonly bounds: { readonly w: number; readonly h: number }
  readonly camera: AssetCamera
}

export interface AssetPackManifest {
  readonly packId: string
  readonly islandId: FlavorIslandId
  readonly schemaVersion: 1
  readonly slots: Readonly<Record<string, AssetSlotEntry>>
}

/** 論理アセット ID（必須13＋任意3。asset-production-spec.md §4）。 */
export const LOGICAL_ASSET_IDS = [
  "terrain.plain",
  "terrain.sea",
  "terrain.mountain",
  "feature.forest",
  "feature.hill",
  "feature.ruins",
  "feature.ruins_explored",
  "resource.slot_1",
  "resource.slot_2",
  "resource.slot_3",
  "facility.economic",
  "facility.science",
  "facility.defense",
  "capital",
  "unit.default",
  "icon.island_badge",
] as const
export type LogicalAssetId = (typeof LOGICAL_ASSET_IDS)[number]

const PACK_ROOT = "./assets/packs"

const classicResource = (file: string, width: number, height: number): AssetSlotEntry =>
  Object.freeze({
    spritePath: `${PACK_ROOT}/classic_mediterranean/${file}`,
    width,
    height,
    anchor: Object.freeze([width / 2, height / 2] as const),
    bounds: Object.freeze({ w: 44, h: 42 }),
    camera: "oblique_35" as const,
  })

const CLASSIC_RESOURCE_SLOTS = Object.freeze({
  "resource.slot_1": classicResource("resource_grain.png", 112, 160),
  "resource.slot_2": classicResource("resource_iron.png", 160, 88),
  "resource.slot_3": classicResource("resource_ore.png", 126, 160),
})

interface RawPackSlotSpec {
  readonly file: string
  readonly width: number
  readonly height: number
  readonly bounds: { readonly w: number; readonly h: number }
  readonly anchorYRatio?: number
  readonly memory?: boolean
  readonly civ?: boolean
}

const staticSlot = (packId: string, spec: RawPackSlotSpec): AssetSlotEntry => {
  const stem = spec.file.replace(/\.png$/, "")
  const anchorY = spec.height * (spec.anchorYRatio ?? 0.5)
  return Object.freeze({
    spritePath: `${PACK_ROOT}/${packId}/${spec.file}`,
    ...(spec.memory === true ? { memorySpritePath: `${PACK_ROOT}/${packId}/${stem}_memory.png` } : {}),
    ...(spec.civ === true
      ? {
          civVariants: Object.freeze({
            A: `${PACK_ROOT}/${packId}/${stem}_civ_a.png`,
            B: `${PACK_ROOT}/${packId}/${stem}_civ_b.png`,
          }),
        }
      : {}),
    width: spec.width,
    height: spec.height,
    anchor: Object.freeze([spec.width / 2, anchorY] as const),
    bounds: Object.freeze({ w: spec.bounds.w, h: spec.bounds.h }),
    camera: "oblique_35" as const,
  })
}

const buildIslandPackSlots = (packId: string, specs: Readonly<Record<string, RawPackSlotSpec>>): Readonly<Record<string, AssetSlotEntry>> => {
  const out: Record<string, AssetSlotEntry> = {}
  for (const [logicalId, spec] of Object.entries(specs)) {
    out[logicalId] = staticSlot(packId, spec)
  }
  return Object.freeze(out)
}

const ASTRAL_SLOTS = buildIslandPackSlots("astral_sanctuary", {
  "terrain.plain": { file: "terrain_plain.png", width: 160, height: 185, bounds: { w: 160, h: 185 }, memory: true },
  "terrain.sea": { file: "terrain_sea.png", width: 192, height: 222, bounds: { w: 160, h: 185 }, memory: true },
  "terrain.mountain": { file: "terrain_mountain.png", width: 200, height: 136, bounds: { w: 176, h: 163 }, memory: true },
  "feature.forest": { file: "feature_forest.png", width: 144, height: 138, bounds: { w: 120, h: 105 }, memory: true },
  "feature.hill": { file: "feature_hill.png", width: 144, height: 107, bounds: { w: 120, h: 105 }, memory: true },
  "feature.ruins": { file: "feature_ruins.png", width: 144, height: 144, bounds: { w: 120, h: 105 }, memory: true },
  "feature.ruins_explored": { file: "feature_ruins_memory.png", width: 144, height: 144, bounds: { w: 120, h: 105 } },
  "resource.slot_1": { file: "resource_slot_1.png", width: 95, height: 144, bounds: { w: 120, h: 105 }, memory: true },
  "resource.slot_2": { file: "resource_slot_2.png", width: 144, height: 120, bounds: { w: 120, h: 105 }, memory: true },
  "resource.slot_3": { file: "resource_slot_3.png", width: 108, height: 144, bounds: { w: 120, h: 105 }, memory: true },
  "facility.economic": { file: "facility_economic.png", width: 120, height: 144, bounds: { w: 76, h: 67 }, memory: true },
  "facility.science": { file: "facility_science.png", width: 113, height: 144, bounds: { w: 76, h: 67 }, memory: true },
  "facility.defense": { file: "facility_defense.png", width: 61, height: 144, bounds: { w: 76, h: 67 }, memory: true },
  capital: { file: "capital.png", width: 102, height: 144, bounds: { w: 130, h: 138 }, anchorYRatio: 0.62, civ: true },
  "unit.default": { file: "unit_default.png", width: 117, height: 144, bounds: { w: 100, h: 102 }, anchorYRatio: 0.68, civ: true },
  "icon.island_badge": { file: "icon_island_badge.png", width: 112, height: 101, bounds: { w: 32, h: 32 } },
})

const FERRO_SLOTS = buildIslandPackSlots("ferro_cogs", {
  "terrain.plain": { file: "terrain_plain.png", width: 160, height: 185, bounds: { w: 160, h: 185 }, memory: true },
  "terrain.sea": { file: "terrain_sea.png", width: 192, height: 222, bounds: { w: 160, h: 185 }, memory: true },
  "terrain.mountain": { file: "terrain_mountain.png", width: 200, height: 133, bounds: { w: 176, h: 163 }, memory: true },
  "feature.forest": { file: "feature_forest.png", width: 146, height: 146, bounds: { w: 120, h: 105 }, memory: true },
  "feature.hill": { file: "feature_hill.png", width: 146, height: 103, bounds: { w: 120, h: 105 }, memory: true },
  "feature.ruins": { file: "feature_ruins.png", width: 143, height: 146, bounds: { w: 120, h: 105 }, memory: true },
  "feature.ruins_explored": { file: "feature_ruins_memory.png", width: 143, height: 146, bounds: { w: 120, h: 105 } },
  "resource.slot_1": { file: "resource_slot_1.png", width: 130, height: 146, bounds: { w: 120, h: 105 }, memory: true },
  "resource.slot_2": { file: "resource_slot_2.png", width: 90, height: 146, bounds: { w: 120, h: 105 }, memory: true },
  "resource.slot_3": { file: "resource_slot_3.png", width: 128, height: 146, bounds: { w: 120, h: 105 }, memory: true },
  "facility.economic": { file: "facility_economic.png", width: 146, height: 129, bounds: { w: 76, h: 67 }, memory: true },
  "facility.science": { file: "facility_science.png", width: 99, height: 146, bounds: { w: 76, h: 67 }, memory: true },
  "facility.defense": { file: "facility_defense.png", width: 143, height: 146, bounds: { w: 76, h: 67 }, memory: true },
  capital: { file: "capital.png", width: 87, height: 146, bounds: { w: 130, h: 138 }, anchorYRatio: 0.62, civ: true },
  "unit.default": { file: "unit_default.png", width: 145, height: 136, bounds: { w: 100, h: 102 }, anchorYRatio: 0.68, civ: true },
  "icon.island_badge": { file: "icon_island_badge.png", width: 114, height: 113, bounds: { w: 32, h: 32 } },
})

const SPORE_SLOTS = buildIslandPackSlots("spore_veins", {
  "terrain.plain": { file: "terrain_plain.png", width: 176, height: 203, bounds: { w: 160, h: 185 }, memory: true },
  "terrain.sea": { file: "terrain_sea.png", width: 176, height: 203, bounds: { w: 160, h: 185 }, memory: true },
  "terrain.mountain": { file: "terrain_mountain.png", width: 200, height: 136, bounds: { w: 176, h: 163 }, memory: true },
  "feature.forest": { file: "feature_forest.png", width: 140, height: 146, bounds: { w: 120, h: 105 }, memory: true },
  "feature.hill": { file: "feature_hill.png", width: 146, height: 128, bounds: { w: 120, h: 105 }, memory: true },
  "feature.ruins": { file: "feature_ruins.png", width: 114, height: 145, bounds: { w: 120, h: 105 }, memory: true },
  "feature.ruins_explored": { file: "feature_ruins_memory.png", width: 114, height: 145, bounds: { w: 120, h: 105 } },
  "resource.slot_1": { file: "resource_slot_1.png", width: 114, height: 146, bounds: { w: 120, h: 105 }, memory: true },
  "resource.slot_2": { file: "resource_slot_2.png", width: 146, height: 137, bounds: { w: 120, h: 105 }, memory: true },
  "resource.slot_3": { file: "resource_slot_3.png", width: 115, height: 146, bounds: { w: 120, h: 105 }, memory: true },
  "facility.economic": { file: "facility_economic.png", width: 138, height: 146, bounds: { w: 76, h: 67 }, memory: true },
  "facility.science": { file: "facility_science.png", width: 84, height: 146, bounds: { w: 76, h: 67 }, memory: true },
  "facility.defense": { file: "facility_defense.png", width: 135, height: 146, bounds: { w: 76, h: 67 }, memory: true },
  capital: { file: "capital.png", width: 106, height: 146, bounds: { w: 130, h: 138 }, anchorYRatio: 0.62, civ: true },
  "unit.default": { file: "unit_default.png", width: 103, height: 146, bounds: { w: 100, h: 102 }, anchorYRatio: 0.68, civ: true },
  "icon.island_badge": { file: "icon_island_badge.png", width: 112, height: 114, bounds: { w: 32, h: 32 } },
})

/**
 * 3島の bounds は案A ジオラマの「主役サイズ」（スタイルガイド §6.1。隣り合うマスの中心間距離 W=160 の SVG 単位。
 * 地物・資源 0.66W≈105 / 施設 0.42W≈67 / 首都 0.86W≈138 / 山 1.02W≈163 / ユニット 0.64W≈102）。多重占有時は board.ts がこの縦横比のまま縮める。
 * 静的な AssetPack 定義。classic_mediterranean は既存の資源 PNG を登録して現行の見た目を保ち、
 * 3島（astral_sanctuary / ferro_cogs / spore_veins）は WP-8 Stage 2 の全13必須スロット＋探索済遺跡を静的登録する。
 * 現行生成 API の制約により camera は全スロット oblique_35 とする（WP-7 外部ブロッカー記録）。
 */
export const ASSET_PACKS: Readonly<Record<FlavorIslandId, AssetPackManifest>> = Object.freeze({
  classic_mediterranean: Object.freeze({ packId: "classic_mediterranean", islandId: "classic_mediterranean", schemaVersion: 1, slots: CLASSIC_RESOURCE_SLOTS }),
  astral_sanctuary: Object.freeze({ packId: "astral_sanctuary", islandId: "astral_sanctuary", schemaVersion: 1, slots: ASTRAL_SLOTS }),
  ferro_cogs: Object.freeze({ packId: "ferro_cogs", islandId: "ferro_cogs", schemaVersion: 1, slots: FERRO_SLOTS }),
  spore_veins: Object.freeze({ packId: "spore_veins", islandId: "spore_veins", schemaVersion: 1, slots: SPORE_SLOTS }),
})

/** 登録済みスロットを返す。島が未知・未登録のスロットは null（ベクター SVG フォールバックの合図）。 */
export function resolveAssetSlot(islandId: string | null | undefined, logicalId: string): AssetSlotEntry | null {
  if (!isFlavorIslandId(islandId)) return null
  const slots = ASSET_PACKS[islandId].slots
  return Object.hasOwn(slots, logicalId) ? (slots[logicalId] ?? null) : null
}

export interface AssetHrefOptions {
  /** true なら記憶マス用の減彩スプライト（なければ通常スプライト）。 */
  readonly memory?: boolean
  /** 観測者。陣営別バリアントの選択は owner だけで決まり、観測者による見た目の差は作らない（情報を漏らさないため）。 */
  readonly viewer?: PlayerId | "God"
  /** 陣営別バリアント（civ_color 有効スロット）を使う所有勢力。 */
  readonly owner?: PlayerId | null
}

/** スロットの画像 URL を返す。未登録は null。 */
export function resolveAssetSlotHref(islandId: string | null | undefined, logicalId: string, options: AssetHrefOptions = {}): string | null {
  const slot = resolveAssetSlot(islandId, logicalId)
  if (slot === null) return null
  const owner = options.owner ?? null
  if (owner !== null && slot.civVariants !== undefined) return slot.civVariants[owner]
  if (options.memory === true && slot.memorySpritePath !== undefined) return slot.memorySpritePath
  return slot.spritePath
}

/** 島の資源スロット ID（scenario.resourceSlots の値、旧互換バリアント名を含む）→ 論理アセット ID。 */
export function logicalResourceId(slotId: string | null | undefined): "resource.slot_1" | "resource.slot_2" | "resource.slot_3" {
  if (slotId === null || slotId === undefined) return "resource.slot_1"
  if (slotId.startsWith("iron") || slotId === "heavy_furnace" || slotId === "spore_chitin") return "resource.slot_2"
  if (slotId.startsWith("ore") || slotId === "pressure_vein" || slotId === "spore_sac") return "resource.slot_3"
  return "resource.slot_1"
}

/** 資源スロットの塗りキー（既存の data-fill-kind と同じ語彙）。 */
export function resourceFillKindOfSlot(slotId: string | null | undefined): "Resource" | "ResourceIron" | "ResourceOre" {
  const logical = logicalResourceId(slotId)
  return logical === "resource.slot_2" ? "ResourceIron" : logical === "resource.slot_3" ? "ResourceOre" : "Resource"
}

// ---- 群島セレクト用の盤面縮図（コード合成。画像アセット非依存） ----

const f1 = (n: number): string => (Math.round(n * 10) / 10).toString()

function hexPoints(cx: number, cy: number, r: number): string {
  return Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 180) * (60 * k - 90)
    return `${f1(cx + r * Math.cos(a))},${f1(cy + r * Math.sin(a))}`
  }).join(" ")
}

interface PreviewHex {
  readonly kind: BoardTerrainKey
  readonly cx: number
  readonly cy: number
}

/**
 * Step 1 の島カード用キービジュアル。160×110 の viewBox に7ヘクス（首都・森・丘・資源・遺跡・海・山）と両陣営の駒記号を並べる。
 * 島のパレットで塗り、polygon / path / circle / line だけで描く（矩形要素は使わない）。
 */
export function renderIslandPreviewSvg(islandId: string): string {
  const flavor = getIslandFlavor(islandId)
  const { terrain } = flavor.boardPalette
  const tokens = flavor.themeTokens
  // 3島（ジオラマ）は勢力A/Bの島色と、暗い面に馴染む淡い輪郭を使う。古典地中海は従来どおり。
  const theme = dioramaThemeOf(flavor.islandId)
  const sideA = theme?.sideA ?? "#3b82f6"
  const sideB = theme?.sideB ?? "#ef4444"
  const hexStroke = theme === null ? tokens.border : "rgba(255,255,255,0.16)"
  const r = 17
  const dx = r * Math.sqrt(3)
  const cx0 = 80
  const cy0 = 55
  const hexes: readonly PreviewHex[] = [
    { kind: "Plain", cx: cx0, cy: cy0 },
    { kind: "Forest", cx: cx0 - dx, cy: cy0 },
    { kind: "Hill", cx: cx0 + dx, cy: cy0 },
    { kind: "Resource", cx: cx0 - dx / 2, cy: cy0 - 1.5 * r },
    { kind: "Ruins", cx: cx0 + dx / 2, cy: cy0 - 1.5 * r },
    { kind: "Sea", cx: cx0 - dx / 2, cy: cy0 + 1.5 * r },
    { kind: "Mountain", cx: cx0 + dx / 2, cy: cy0 + 1.5 * r },
  ]
  const parts: string[] = [`<path d="M0 0 H160 V110 H0 Z" fill="${tokens.seaFrame}"/>`]
  for (const h of hexes) {
    parts.push(`<polygon points="${hexPoints(h.cx, h.cy, r - 0.8)}" fill="${terrain[h.kind]}" stroke="${hexStroke}" stroke-width="1"/>`)
  }
  const ink = tokens.colorScheme === "dark" ? "#0b1220" : "#3f3a30"
  for (const h of hexes) {
    const { cx, cy } = h
    switch (h.kind) {
      case "Plain":
        // 首都: 城塞＋旗
        parts.push(
          `<path d="M ${f1(cx - 7)} ${f1(cy + 6)} V ${f1(cy - 3)} H ${f1(cx - 4)} V ${f1(cy - 1)} H ${f1(cx - 1.5)} V ${f1(cy - 3)} H ${f1(cx + 1.5)} V ${f1(cy - 1)} H ${f1(cx + 4)} V ${f1(cy - 3)} H ${f1(cx + 7)} V ${f1(cy + 6)} Z" fill="${tokens.accent}" stroke="${ink}" stroke-width="0.8"/>`,
          `<line x1="${f1(cx)}" y1="${f1(cy - 3)}" x2="${f1(cx)}" y2="${f1(cy - 10)}" stroke="${ink}" stroke-width="1"/>`,
          `<polygon points="${f1(cx)},${f1(cy - 10)} ${f1(cx + 6)},${f1(cy - 8)} ${f1(cx)},${f1(cy - 6)}" fill="${sideA}"/>`,
        )
        break
      case "Forest":
        parts.push(
          `<polygon points="${f1(cx - 5)},${f1(cy + 2)} ${f1(cx - 1)},${f1(cy - 8)} ${f1(cx + 3)},${f1(cy + 2)}" fill="${tokens.accent}" stroke="${ink}" stroke-width="0.8"/>`,
          `<polygon points="${f1(cx)},${f1(cy + 6)} ${f1(cx + 4)},${f1(cy - 3)} ${f1(cx + 8)},${f1(cy + 6)}" fill="${tokens.accentBright}" stroke="${ink}" stroke-width="0.8"/>`,
        )
        break
      case "Hill":
        parts.push(`<path d="M ${f1(cx - 9)} ${f1(cy + 5)} Q ${f1(cx - 3)} ${f1(cy - 9)} ${f1(cx + 3)} ${f1(cy + 5)} Z M ${f1(cx - 1)} ${f1(cy + 6)} Q ${f1(cx + 4)} ${f1(cy - 5)} ${f1(cx + 9)} ${f1(cy + 6)} Z" fill="${tokens.card2}" stroke="${ink}" stroke-width="0.8"/>`)
        break
      case "Resource":
        parts.push(
          `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="5" fill="${tokens.accentBright}" stroke="${ink}" stroke-width="0.9"/>`,
          `<path d="M ${f1(cx - 2.5)} ${f1(cy)} H ${f1(cx + 2.5)} M ${f1(cx)} ${f1(cy - 2.5)} V ${f1(cy + 2.5)}" stroke="${ink}" stroke-width="0.9"/>`,
        )
        break
      case "Ruins":
        parts.push(
          `<polygon points="${f1(cx - 8)},${f1(cy - 3)} ${f1(cx)},${f1(cy - 9)} ${f1(cx + 8)},${f1(cy - 3)}" fill="${tokens.card2}" stroke="${ink}" stroke-width="0.8"/>`,
          `<path d="M ${f1(cx - 5)} ${f1(cy - 2)} V ${f1(cy + 6)} M ${f1(cx)} ${f1(cy - 2)} V ${f1(cy + 6)} M ${f1(cx + 5)} ${f1(cy - 2)} V ${f1(cy + 6)}" stroke="${ink}" stroke-width="1.6"/>`,
        )
        break
      case "Sea":
        parts.push(`<path d="M ${f1(cx - 8)} ${f1(cy - 2)} Q ${f1(cx - 4)} ${f1(cy - 6)} ${f1(cx)} ${f1(cy - 2)} T ${f1(cx + 8)} ${f1(cy - 2)} M ${f1(cx - 6)} ${f1(cy + 4)} Q ${f1(cx - 2)} ${f1(cy)} ${f1(cx + 2)} ${f1(cy + 4)} T ${f1(cx + 8)} ${f1(cy + 4)}" fill="none" stroke="${tokens.text}" stroke-width="1.2" stroke-linecap="round"/>`)
        break
      case "Mountain":
        parts.push(
          `<polygon points="${f1(cx - 9)},${f1(cy + 6)} ${f1(cx - 2)},${f1(cy - 8)} ${f1(cx + 5)},${f1(cy + 6)}" fill="${tokens.muted}" stroke="${ink}" stroke-width="0.8"/>`,
          `<polygon points="${f1(cx)},${f1(cy + 6)} ${f1(cx + 5)},${f1(cy - 3)} ${f1(cx + 10)},${f1(cy + 6)}" fill="${tokens.border}" stroke="${ink}" stroke-width="0.8"/>`,
        )
        break
      default:
        break
    }
  }
  // 両陣営の駒記号（A=円台座 / B=菱形台座）。
  parts.push(
    `<circle cx="${f1(cx0 - dx + 2)}" cy="${f1(cy0 + 9)}" r="4.2" fill="${sideA}" stroke="#ffffff" stroke-width="1.2"/>`,
    `<polygon points="${f1(cx0 + dx - 2)},${f1(cy0 + 4)} ${f1(cx0 + dx + 3.5)},${f1(cy0 + 9)} ${f1(cx0 + dx - 2)},${f1(cy0 + 14)} ${f1(cx0 + dx - 7.5)},${f1(cy0 + 9)}" fill="${sideB}" stroke="#ffffff" stroke-width="1.2"/>`,
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 110" role="img" aria-label="${flavor.title}の盤面縮図" data-island-preview="${flavor.islandId}">${parts.join("")}</svg>`
}
