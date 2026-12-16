// M14 案A（菌糸灯ジオラマ）: 3島の盤面描画・HUD が共有するジオラマ配色と、素材レイアウト規則（純粋データ・純粋関数）。
// 正本は docs/design/spore-veins-style-guide.md の §2・§5・§6・§8。DOM・時刻・乱数に依存しない（微粒子の位置は tileId から決める）。
import type { FlavorIslandId } from "./flavors/index.ts"

export type DioramaRoadKind = "vein" | "road" | "rail"

export interface DioramaTheme {
  /** 勢力A（自分）: 実線・円。 */
  readonly sideA: string
  readonly sideAGlow: string
  /** 勢力B（相手）: 破線・菱形。 */
  readonly sideB: string
  readonly sideBSoft: string
  /** 未探索マスの基調色と、中心の微光（中心→縁）。 */
  readonly unexplored: string
  readonly unexploredGlow: readonly [string, string]
  /** 微粒子の純色（不透明度は描画側で決める）。 */
  readonly particles: readonly [string, string]
  /** 道路（菌糸脈・石畳・鉄路）。 */
  readonly road: { readonly kind: DioramaRoadKind; readonly glow: string; readonly core: string; readonly dash: string }
  /** 暗素材を中明度地形から浮かす輪郭（ferro_cogs のみ）。 */
  readonly rim: boolean
}

export const DIORAMA_THEMES: Readonly<Record<Exclude<FlavorIslandId, "classic_mediterranean">, DioramaTheme>> = Object.freeze<Record<Exclude<FlavorIslandId, "classic_mediterranean">, DioramaTheme>>({
  spore_veins: Object.freeze<DioramaTheme>({
    sideA: "#2dd4bf",
    sideAGlow: "#5eead4",
    sideB: "#fb7185",
    sideBSoft: "#fecdd3",
    unexplored: "#0a141b",
    unexploredGlow: ["#3b2a52", "#05090d"],
    particles: ["#e879f9", "#5eead4"],
    road: { kind: "vein", glow: "#2dd4bf", core: "#99f6e4", dash: "#e879f9" },
    rim: false,
  }),
  astral_sanctuary: Object.freeze<DioramaTheme>({
    sideA: "#60a5fa",
    sideAGlow: "#93c5fd",
    sideB: "#f87171",
    sideBSoft: "#fecaca",
    unexplored: "#091326",
    unexploredGlow: ["#24396b", "#050a18"],
    particles: ["#fef3c7", "#93c5fd"],
    road: { kind: "road", glow: "#d4a64a", core: "#f3d27a", dash: "#fff7d6" },
    rim: false,
  }),
  ferro_cogs: Object.freeze<DioramaTheme>({
    sideA: "#5b9cf5",
    sideAGlow: "#93c5fd",
    sideB: "#ef4444",
    sideBSoft: "#fca5a5",
    unexplored: "#13161b",
    unexploredGlow: ["#343a45", "#0b0d10"],
    particles: ["#fbbf24", "#f97316"],
    road: { kind: "rail", glow: "#d99b43", core: "#8a8f99", dash: "#f2c46d" },
    rim: true,
  }),
})

/** ジオラマ描画を使う島か（古典地中海・島なし互換経路は従来描画を維持する）。 */
export function dioramaThemeOf(islandId: FlavorIslandId | null): DioramaTheme | null {
  return islandId === null || islandId === "classic_mediterranean" ? null : DIORAMA_THEMES[islandId]
}

/** 未探索マスの微粒子（1マス7個）。位置・大きさ・濃さは tileId だけから決める（同じ盤面は常に同じ描画）。 */
export interface DioramaSpore {
  /** 中心からの相対位置（外接円半径に対する比）。 */
  readonly dx: number
  readonly dy: number
  readonly r: number
  readonly opacity: number
  readonly tone: 0 | 1
}

export function dioramaSpores(tileId: number): readonly DioramaSpore[] {
  let seed = (Math.imul(tileId + 1, 2654435761) ^ 0x9e3779b9) >>> 0
  const next = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  return Array.from({ length: 7 }, (_, i) => {
    const angle = next() * Math.PI * 2
    const dist = Math.sqrt(next()) * 0.74
    return {
      dx: Math.cos(angle) * dist,
      dy: Math.sin(angle) * dist * 0.92,
      r: 0.8 + next() * 1.5,
      opacity: 0.25 + next() * 0.4,
      tone: (i % 2) as 0 | 1,
    }
  })
}

// ---- 素材の大きさ階層と1マス多重占有レイアウト（スタイルガイド §6.1） ----

/** 隣り合うマスの中心間距離を W、外接円半径を R とした、素材の目標高さ（W 比）。 */
export const PROP_HEIGHT_RATIO = { feature: 0.66, capital: 0.86, mountain: 1.02, unit: 0.64, facilitySolo: 0.42, facilityMulti: 0.34, backdrop: 0.56 } as const

export interface PropPlacement {
  /** 素材の下端中央（マス中心からの相対 x / y、SVG 単位）。 */
  readonly x: number
  readonly bottom: number
  /** 目標高さ（SVG 単位）。 */
  readonly height: number
  readonly opacity: number
}

export interface DioramaLayoutInput {
  /** 隣り合うマスの中心間距離（W）。 */
  readonly w: number
  /** 外接円半径（R）。 */
  readonly r: number
  /** 主役（地物・資源・首都）の種別。なければ null。 */
  readonly main: "mountain" | "feature" | "capital" | null
  readonly facilityCount: number
  readonly hasUnit: boolean
}

export interface DioramaLayout {
  readonly main: PropPlacement | null
  readonly facilities: readonly PropPlacement[]
  readonly unit: PropPlacement | null
}

/**
 * 1マスに共存する素材の配置を決める。
 * 1. 単独占有: 主役サイズで中央（下端は中心から 0.5R 下。山は 0.92R）。
 * 2. 主役＋施設（1〜3）: 主役を上奥（0.26R 下・0.56W）へ引き、施設を手前（0.78R 下）へ横並び。
 * 3. ユニット同居: ユニットを前景左（-0.20W）、背後の素材を右奥（+0.16W・0.85 倍・不透明度 0.92）へ。
 */
export function dioramaLayout(input: DioramaLayoutInput): DioramaLayout {
  const { w, r, main, facilityCount, hasUnit } = input
  const mainHeight = (kind: "mountain" | "feature" | "capital"): number => w * PROP_HEIGHT_RATIO[kind]
  const backShift = hasUnit ? 0.16 * w : 0
  const backScale = hasUnit ? 0.85 : 1
  const backOpacity = hasUnit ? 0.92 : 1
  const shared = main !== null || facilityCount > 0
  const unit: PropPlacement | null = hasUnit ? { x: shared ? -0.2 * w : 0, bottom: 0.52 * r, height: w * PROP_HEIGHT_RATIO.unit, opacity: 1 } : null

  let mainPlacement: PropPlacement | null = null
  if (main !== null) {
    mainPlacement = facilityCount > 0 && main !== "mountain"
      ? { x: backShift, bottom: 0.26 * r, height: w * PROP_HEIGHT_RATIO.backdrop * backScale, opacity: backOpacity }
      : { x: backShift, bottom: (main === "mountain" ? 0.92 : 0.5) * r, height: mainHeight(main) * backScale, opacity: backOpacity }
  }

  const facilities: PropPlacement[] = []
  if (facilityCount > 0) {
    const height = (facilityCount === 1 ? PROP_HEIGHT_RATIO.facilitySolo : PROP_HEIGHT_RATIO.facilityMulti) * w * backScale
    // 横並び: 外側ほど少し奥（マス下端の狭まりに収める）。
    const spread = (facilityCount === 3 ? 0.27 : facilityCount === 2 ? 0.2 : 0) * w * backScale
    for (let i = 0; i < facilityCount; i++) {
      const slot = facilityCount === 1 ? 0 : i - (facilityCount - 1) / 2
      const outer = facilityCount === 3 && i !== 1
      facilities.push({
        x: backShift + slot * (facilityCount === 3 ? spread : spread * 2),
        bottom: (main === null ? (outer ? 0.5 : 0.62) : outer ? 0.6 : 0.78) * r,
        height,
        opacity: backOpacity,
      })
    }
  }
  return { main: mainPlacement, facilities, unit }
}
