// M14-WP6: AssetPack の静的 TS 定義（論理アセット ID → 画像スロット）と純粋な解決ヘルパー、群島セレクト用の盤面縮図 SVG。
// 画像の取得（fetch 等）は一切しない。未登録スロットは null を返し、board.ts がベクター SVG へ自動フォールバックする
// （画像が1枚もなくてもゲームは完全に動作する。asset-production-spec.md §2.1）。DOM・時刻・乱数に依存しない。
import type { PlayerId } from "../core/types.ts"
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

/**
 * 静的な AssetPack 定義。classic_mediterranean は既存の資源 PNG を登録して現行の見た目を保つ。
 * 3島は Stage 1（SVG 先行）のため slots は空。WP-8 Stage 2 で 39 PNG スロットをここへ埋める。
 */
export const ASSET_PACKS: Readonly<Record<FlavorIslandId, AssetPackManifest>> = Object.freeze({
  classic_mediterranean: Object.freeze({ packId: "classic_mediterranean", islandId: "classic_mediterranean", schemaVersion: 1, slots: CLASSIC_RESOURCE_SLOTS }),
  astral_sanctuary: Object.freeze({ packId: "astral_sanctuary", islandId: "astral_sanctuary", schemaVersion: 1, slots: Object.freeze({}) }),
  ferro_cogs: Object.freeze({ packId: "ferro_cogs", islandId: "ferro_cogs", schemaVersion: 1, slots: Object.freeze({}) }),
  spore_veins: Object.freeze({ packId: "spore_veins", islandId: "spore_veins", schemaVersion: 1, slots: Object.freeze({}) }),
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
    parts.push(`<polygon points="${hexPoints(h.cx, h.cy, r - 0.8)}" fill="${terrain[h.kind]}" stroke="${tokens.border}" stroke-width="1"/>`)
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
          `<polygon points="${f1(cx)},${f1(cy - 10)} ${f1(cx + 6)},${f1(cy - 8)} ${f1(cx)},${f1(cy - 6)}" fill="#3b82f6"/>`,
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
    `<circle cx="${f1(cx0 - dx + 2)}" cy="${f1(cy0 + 9)}" r="4.2" fill="#3b82f6" stroke="#ffffff" stroke-width="1.2"/>`,
    `<polygon points="${f1(cx0 + dx - 2)},${f1(cy0 + 4)} ${f1(cx0 + dx + 3.5)},${f1(cy0 + 9)} ${f1(cx0 + dx - 2)},${f1(cy0 + 14)} ${f1(cx0 + dx - 7.5)},${f1(cy0 + 9)}" fill="#ef4444" stroke="#ffffff" stroke-width="1.2"/>`,
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 110" role="img" aria-label="${flavor.title}の盤面縮図" data-island-preview="${flavor.islandId}">${parts.join("")}</svg>`
}
