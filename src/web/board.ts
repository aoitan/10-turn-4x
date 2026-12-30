// 盤面を SVG の文字列にする（仮アート：色＋形/記号）。DOM に触れないので、単体テストで内容を確かめられる。
// 描画位置は MapGraph.layoutMeta だけから決める（pointy-top ヘクス）。エンジンのロジックは参照しない。
import { CIV_ABILITY_BY_ID } from "../core/civ-abilities.ts"
import { getAvailableAttacks, getAvailableMoves, getAvailableRangedTargets, getAvailableRecruitTiles, getCivilizationSpec, hasTech } from "../core/engine.ts"
import type { CivilizationId, EngineState } from "../core/engine.ts"
import type { MapGraph } from "../core/map-graph.ts"
import { observedResourceSlotIdOf, projectObservation } from "../core/observation.ts"
import type { ObservationViewer, ObservedUnit, PlayerObservation } from "../core/observation.ts"
import type { BreakdownEntry } from "../core/effects.ts"
import type { FacilityType, LandFeature, PendingObjectiveChoice, PendingRuinsChoice, PlayerId, TileId, UnitId } from "../core/types.ts"
import { FACILITY_TYPES, PLAYER_IDS } from "../core/types.ts"
import { evaluateCapitalFall } from "../core/victory.ts"
import { DEFAULT_BOARD_ZOOM, availableActions, buildCombatPrediction, buildEconomyHud, effectiveViewer, isReadOnlyView, observeApp, predictSelectionCombat } from "./controller.ts"
import type { AppState, BoardZoom, CombatPredictionView, EconomyHud, EconomyHudRow, ObjectiveHudInfo } from "./controller.ts"
import { logicalResourceId, resolveAssetSlot, resolveAssetSlotHref, resourceFillKindOfSlot } from "./asset-pack.ts"
import type { AssetSlotEntry } from "./asset-pack.ts"
import { DIORAMA_THEMES, dioramaLayout, dioramaSpores, dioramaThemeOf } from "./diorama.ts"
import type { DioramaTheme, PropPlacement } from "./diorama.ts"
import { getIslandFlavor } from "./flavors/index.ts"
import type { AudioPresetId, FlavorIslandId, IslandFlavorDefinition, ThemeTokens } from "./flavors/index.ts"
import {
  KEY_GUIDE,
  formatBreakdownLines,
  formatEconomyProgress,
  formatKeywordAbility,
  formatObjectiveTimingLabel,
  formatPendingRoundEndLabel,
  formatPlayer,
  formatResourceSlotDesc,
  formatResourceSlotName,
  formatResourceVariantName,
  formatResourceVariantSvgLabel,
  formatRuinsOptionEffects,
  formatRuinsOptionLabel,
  formatTechName,
  formatVpBreakdown,
  formatVpBreakdownFull,
  resolveRuinsFlavor,
} from "./messages.ts"
import { CIVILIZATION_FLAVOR, RULE_GUIDE_SECTIONS } from "./flavor.ts"

/** 隣り合うマスの中心間距離（SVG 座標）。 */
const CELL = 160
const MARGIN = 20
/** SVG 単位 → 最小の CSS px の倍率。12 単位の文字が 10.8px 以上で読める。 */
export const MIN_TEXT_SCALE = 0.9

const COLOR = {
  A: "#1d4ed8",
  B: "#b91c1c",
  neutralStroke: "#78716c",
  select: "#f59e0b",
  move: "#15803d",
  attack: "#ea580c",
  ranged: "#7c3aed",
  cursor: "#111827",
  text: "#1c1917",
  fogFill: "#44403c",
  fogStroke: "#292524",
  fogText: "#e7e5e4",
  memoryText: "#57534e",
} as const

/** 色分けの種別。陸は特徴（遺跡は探索済み・資源はバリエーション別で別色）、海・山は地形そのもの。 */
export type FillKind = LandFeature | "ResourceIron" | "ResourceOre" | "RuinsExplored" | "Sea" | "Mountain"

/** 視界内（Visible）のベース塗り（互換島＝古典地中海のパレット。島ごとのパレットは IslandFlavorDefinition.boardPalette）。 */
export const FEATURE_FILL: Readonly<Record<FillKind, string>> = getIslandFlavor("classic_mediterranean").boardPalette.terrain

/** 探索済み（記憶）の陸の特徴の塗り。視界内より明度・彩度を落とし、霧（fogFill）とも分ける。 */
export const MEMORY_FEATURE_FILL: Readonly<Record<LandFeature | "ResourceIron" | "ResourceOre" | "RuinsExplored", string>> = getIslandFlavor("classic_mediterranean").boardPalette.memoryFill

/** 探索済み（記憶）の海・山の塗り。 */
export const MEMORY_TERRAIN_FILL: Readonly<Record<"Sea" | "Mountain", string>> = {
  Sea: getIslandFlavor("classic_mediterranean").boardPalette.memoryFill.Sea,
  Mountain: getIslandFlavor("classic_mediterranean").boardPalette.memoryFill.Mountain,
}

/** 領有ティント（下地の特徴色の上に重ねる薄い勢力色）。 */
const OWNER_TINT = { A: "#3b82f6", B: "#ef4444" } as const
const TINT_OPACITY = { visible: "0.22", memory: "0.14" } as const

export interface TileShape {
  readonly id: TileId
  readonly cx: number
  readonly cy: number
  /** 外接円の半径。 */
  readonly radius: number
  readonly halfWidth: number
  readonly halfHeight: number
}

export interface BoardLayout {
  readonly width: number
  readonly height: number
  /** 隣り合うマスの中心間距離。 */
  readonly cell: number
  readonly tiles: readonly TileShape[]
}

/** layoutMeta から、各マスの中心と大きさを求める。 */
export function computeBoardLayout(graph: MapGraph): BoardLayout {
  const raw = graph.tileIds.map((id) => {
    const meta = graph.layoutMeta.get(id)
    if (meta === undefined) throw new RangeError(`マス${id}の配置情報がない`)
    return { id, meta }
  })
  const minX = Math.min(...raw.map(({ meta }) => meta.x))
  const minY = Math.min(...raw.map(({ meta }) => meta.y))
  const radius = (CELL / Math.sqrt(3)) * 0.96
  const inradius = (radius * Math.sqrt(3)) / 2
  const margin = MARGIN + CELL * 0.1
  const tiles = raw.map(
    ({ id, meta }): TileShape => ({
      id,
      cx: margin + (meta.x - minX) * CELL + inradius,
      cy: margin + (meta.y - minY) * CELL + radius,
      radius,
      halfWidth: inradius,
      halfHeight: radius,
    }),
  )
  const width = Math.max(...tiles.map((tile) => tile.cx + tile.halfWidth)) + margin
  const height = Math.max(...tiles.map((tile) => tile.cy + tile.halfHeight)) + margin
  return { width, height, cell: CELL, tiles }
}

export interface BoardView {
  /** エンジンへの問い合わせ（移動先・攻撃先・予測）にだけ使う。描画する盤面の中身は obs だけを読む。 */
  readonly game: EngineState
  /** 描画の入力となる観測射影（視点の勢力が知ってよい情報だけ）。 */
  readonly obs: PlayerObservation
  readonly viewer: ObservationViewer
  /** 手番でない視点で進行中。操作のハイライトや手番側の予定を出さない。 */
  readonly readOnly: boolean
  readonly selectedUnitId: UnitId | null
  readonly cursorTile: TileId
  /** 選択部隊が1歩で動けるマス（未探索のマスは地形が分かってしまうので含めない）。 */
  readonly moves: readonly TileId[]
  /** 選択部隊が攻撃できるマス（観測できている敵部隊のマスだけ）。 */
  readonly attacks: readonly TileId[]
  /** 選択部隊が長距離攻撃（距離2）できるマス（観測できている敵部隊のマスだけ）。 */
  readonly rangedTargets: readonly TileId[]
  /** 徴兵の配置先を選んでいる間の候補マス。選択待ちでなければ空。 */
  readonly recruitTiles: readonly TileId[]
  /** 盤面の縮尺（M6b）。省略時は既定（全体フィット）。 */
  readonly zoom?: BoardZoom
  /** 島 ID。互換経路（盤面 ID 起動）は null で、古典地中海のパレット・文言を使う。 */
  readonly islandId: FlavorIslandId | null
  /** 描画に使う島フレーバー（islandId が null なら古典地中海）。 */
  readonly flavor: IslandFlavorDefinition
}

export function buildBoardView(app: AppState): BoardView {
  const { game, selectedUnitId } = app
  const viewer = effectiveViewer(app)
  const obs = projectObservation(game, viewer)
  const readOnly = isReadOnlyView(app)
  const selecting = selectedUnitId !== null && game.status === "Playing" && !readOnly && Object.hasOwn(obs.units, selectedUnitId)
  const enemyAt = (tiles: readonly TileId[]): TileId[] =>
    tiles.filter((t) => Object.values(obs.units).some((u) => u.pos === t && u.owner !== game.units[selectedUnitId as UnitId].owner))
  return {
    game,
    obs,
    viewer,
    readOnly,
    selectedUnitId: selecting ? selectedUnitId : null,
    cursorTile: app.cursorTile,
    moves: selecting ? getAvailableMoves(game, selectedUnitId).filter((t) => obs.tiles[t]?.visibility !== "Unexplored") : [],
    attacks: selecting ? enemyAt(getAvailableAttacks(game, selectedUnitId)) : [],
    rangedTargets: selecting ? enemyAt(getAvailableRangedTargets(game, selectedUnitId)) : [],
    recruitTiles: app.recruiting && game.status === "Playing" && !readOnly ? getAvailableRecruitTiles(game) : [],
    zoom: app.boardZoom,
    islandId: app.islandId,
    flavor: getIslandFlavor(app.islandId ?? "classic_mediterranean"),
  }
}

/**
 * 攻撃の予測先制ダメージ（会心を含まない通常値）。表示だけに使い、実際の結果はエンジンが決める。
 * viewer の観測射影と公開 Ruleset だけから予測し（真状態の未探索資源・相手の紋章・非公開の施設を読まない）、
 * 標的マスが viewer から Visible でない・予測できないときは null（「?」表示）。viewer 省略は全公開（God。テスト・デバッグ用）で、画面では必ず viewer を渡す。
 */
export function predictFirstStrikeDamage(game: EngineState, attackerId: UnitId, targetTile: TileId, viewer: ObservationViewer = "God"): number | null {
  const obs = projectObservation(game, viewer)
  if (obs.tiles[targetTile]?.visibility !== "Visible") return null
  const predicted = buildCombatPrediction(game, obs, "melee", attackerId, targetTile)
  return predicted === null || predicted.firstStrikeUncertain ? null : predicted.firstStrike
}

/** 長距離攻撃の予測先制ダメージ（会心なし）。観測射影＋公開 Ruleset のみから予測し、標的が Visible でないか先制不確定なら null。viewer 省略は全公開（God）。 */
export function predictRangedDamage(game: EngineState, attackerId: UnitId, targetTile: TileId, viewer: ObservationViewer = "God"): number | null {
  const obs = projectObservation(game, viewer)
  if (obs.tiles[targetTile]?.visibility !== "Visible") return null
  const predicted = buildCombatPrediction(game, obs, "ranged", attackerId, targetTile)
  return predicted === null || predicted.firstStrikeUncertain ? null : predicted.firstStrike
}

const fmt = (n: number): string => (Math.round(n * 10) / 10).toString()

/** pointy-top の正六角形の頂点列（真上から時計回り）。 */
export function buildHexPolygonPoints(cx: number, cy: number, radius: number): string {
  return Array.from({ length: 6 }, (_, k) => {
    const angle = (Math.PI / 180) * (60 * k - 90)
    return `${fmt(cx + radius * Math.cos(angle))},${fmt(cy + radius * Math.sin(angle))}`
  }).join(" ")
}

const TERRAIN_NAME = { Land: "陸", Sea: "海", Mountain: "山" } as const
/** 陸マスの特徴の画面記号（色だけに頼らない）。遺跡は探索済みで表記が変わる。 */
const FEATURE_LABEL: Readonly<Record<LandFeature, string>> = { Plain: "陸", Forest: "♣森", Hill: "△丘", Resource: "◆資源", Ruins: "☆遺跡" }
const FEATURE_NAME: Readonly<Record<LandFeature, string>> = { Plain: "平地", Forest: "森", Hill: "丘", Resource: "資源", Ruins: "遺跡" }
const FACILITY_SHORT: Readonly<Record<FacilityType, string>> = { Economic: "経", Science: "科", Defense: "防" }
const FACILITY_NAME: Readonly<Record<FacilityType, string>> = { Economic: "経済施設", Science: "科学施設", Defense: "防衛施設" }

/** 施設を固定順（経・科・防）にそろえる。 */
const orderedFacilities = (facilities: readonly FacilityType[]): FacilityType[] => FACILITY_TYPES.filter((f) => facilities.includes(f))

interface TextStyle {
  readonly bold?: boolean
  readonly fill?: string
  readonly halo?: boolean
}

function isDarkHexColor(hex: string): boolean {
  const raw = hex.trim().replace(/^#/, "")
  const full = raw.length === 3 ? raw.replace(/./g, (c) => c + c) : raw
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return false
  const channel = (offset: number): number => {
    const s = parseInt(full.slice(offset, offset + 2), 16) / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
  return luminance < 0.28
}

function text(x: number, y: number, size: number, content: string, style: TextStyle = {}): string {
  const weight = style.bold === true ? ' font-weight="bold"' : ""
  const halo = style.halo === true ? ' paint-order="stroke" stroke="#090f12" stroke-width="3" stroke-linejoin="round"' : ""
  return `<text x="${fmt(x)}" y="${fmt(y)}" font-size="${size}" text-anchor="middle" fill="${style.fill ?? COLOR.text}"${weight}${halo}>${content}</text>`
}

function ring(shape: TileShape, inset: number, stroke: string, width: number, dash = ""): string {
  const extra = dash === "" ? "" : ` stroke-dasharray="${dash}"`
  return `<polygon points="${buildHexPolygonPoints(shape.cx, shape.cy, shape.radius - inset)}" fill="none" stroke="${stroke}" stroke-width="${width}"${extra}/>`
}

interface RenderContext {
  /** 3島のジオラマ描画の配色（古典地中海・島なしは null で従来描画）。 */
  readonly diorama: DioramaTheme | null
  /** マスごとの形（道路の隣接線・選択→標的の矢印に使う）。 */
  readonly shapes: ReadonlyMap<TileId, TileShape>
  /** 手番終了で首都陥落が成立する（このとき生産・回復は行われない）。 */
  readonly capitalFallPending: boolean
  /** 勢力ごとの補給接続マス。経済が公開されていない勢力は null（接続状態を描かない）。 */
  readonly connected: Readonly<Record<PlayerId, ReadonlySet<TileId> | null>>
  /** マスごとの観測できる部隊。 */
  readonly unitAt: ReadonlyMap<TileId, ObservedUnit>
}

/**
 * 手番終了の ①領有確定 → ③首都陥落 が成立する見込みか（resolver.ts の順序と一致させる）。手番側の視点の予定表示にだけ使う。
 * 領有者は観測射影のスナップショットだけから読む（未探索のマスは null）。
 */
function isCapitalFallPending(game: EngineState, obs: PlayerObservation): boolean {
  if (game.status !== "Playing") return false
  const owners = new Map<TileId, PlayerId | null>()
  for (const id of game.board.graph.tileIds) owners.set(id, obs.tiles[id]?.snapshot?.owner ?? null)
  for (const unit of Object.values(obs.units)) {
    if (unit.owner === game.activePlayer && unit.hp > 0 && game.board.graph.getTerrain(unit.pos) === "Land") owners.set(unit.pos, unit.owner)
  }
  const tiles = Object.fromEntries([...owners].map(([id, owner]) => [id, { owner }])) as unknown as Parameters<typeof evaluateCapitalFall>[0]
  return evaluateCapitalFall(tiles, game.board.capitals).status === "Finished"
}

function pillPath(cx: number, cy: number, halfW: number, halfH: number): string {
  const r = halfH
  const x0 = cx - halfW + r
  const x1 = cx + halfW - r
  const y0 = cy - halfH
  const y1 = cy + halfH
  return `M ${fmt(x0)} ${fmt(y0)} L ${fmt(x1)} ${fmt(y0)} A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x1)} ${fmt(y1)} L ${fmt(x0)} ${fmt(y1)} A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x0)} ${fmt(y0)} Z`
}

// ---- 第3層: 資源・首都・施設（画像スロット登録済みなら <image>、未登録は精細なベクター SVG） ----

/** スロット画像を、アンカー基準点 (px, py) に置く。anchor はスプライトのピクセル座標、bounds は占有範囲（等比 meet）。 */
function renderSlotImage(slot: AssetSlotEntry, href: string, px: number, py: number, attrs: string, memory: boolean): string {
  const scale = Math.min(slot.bounds.w / slot.width, slot.bounds.h / slot.height)
  const x = px - slot.anchor[0] * scale
  const y = py - slot.anchor[1] * scale
  const opacity = memory ? ' opacity="0.65"' : ""
  return `<image ${attrs} href="${href}" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(slot.width * scale)}" height="${fmt(slot.height * scale)}"${opacity}/>`
}

/** 資源のベクター表現（役割: 1=経済系・2=徴兵/防御系・3=科学系）。島テーマの強調色を使い、輪郭は太く単純にする。 */
function renderResourceVector(role: "resource.slot_1" | "resource.slot_2" | "resource.slot_3", cx: number, cy: number, tokens: ThemeTokens, memory: boolean, attrs: string): string {
  const ink = memory ? "#6b7280" : "#1f2937"
  const main = memory ? "#c9b97a" : tokens.accentBright
  const sub = memory ? "#a9b4c2" : tokens.accent
  const x = cx + 44
  const y = cy - 11
  switch (role) {
    case "resource.slot_1":
      return (
        `<path ${attrs} d="M ${fmt(x - 14)} ${fmt(y + 12)} L ${fmt(x - 8)} ${fmt(y - 14)} M ${fmt(x)} ${fmt(y + 12)} L ${fmt(x)} ${fmt(y - 18)} M ${fmt(x + 14)} ${fmt(y + 12)} L ${fmt(x + 8)} ${fmt(y - 14)}" fill="none" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/>` +
        `<circle cx="${fmt(x - 8)}" cy="${fmt(y - 14)}" r="4.5" fill="${main}" stroke="${ink}" stroke-width="1.4"/>` +
        `<circle cx="${fmt(x)}" cy="${fmt(y - 18)}" r="4.5" fill="${main}" stroke="${ink}" stroke-width="1.4"/>` +
        `<circle cx="${fmt(x + 8)}" cy="${fmt(y - 14)}" r="4.5" fill="${main}" stroke="${ink}" stroke-width="1.4"/>` +
        `<path d="M ${fmt(x - 16)} ${fmt(y + 8)} H ${fmt(x + 16)}" stroke="${sub}" stroke-width="3" stroke-linecap="round"/>`
      )
    case "resource.slot_2":
      return (
        `<path ${attrs} d="M ${fmt(x - 16)} ${fmt(y - 6)} H ${fmt(x + 14)} L ${fmt(x + 20)} ${fmt(y - 12)} V ${fmt(y - 2)} H ${fmt(x + 8)} L ${fmt(x + 6)} ${fmt(y + 4)} H ${fmt(x + 10)} V ${fmt(y + 12)} H ${fmt(x - 10)} V ${fmt(y + 4)} H ${fmt(x - 6)} L ${fmt(x - 8)} ${fmt(y - 2)} H ${fmt(x - 16)} Z" fill="${sub}" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round"/>` +
        `<path d="M ${fmt(x - 12)} ${fmt(y - 6)} H ${fmt(x + 12)}" stroke="${main}" stroke-width="2"/>`
      )
    case "resource.slot_3":
      return (
        `<polygon ${attrs} points="${fmt(x)},${fmt(y - 20)} ${fmt(x + 12)},${fmt(y - 4)} ${fmt(x + 6)},${fmt(y + 12)} ${fmt(x - 6)},${fmt(y + 12)} ${fmt(x - 12)},${fmt(y - 4)}" fill="${main}" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round"/>` +
        `<path d="M ${fmt(x - 12)} ${fmt(y - 4)} H ${fmt(x + 12)} M ${fmt(x)} ${fmt(y - 20)} L ${fmt(x - 6)} ${fmt(y - 4)} L ${fmt(x)} ${fmt(y + 12)} L ${fmt(x + 6)} ${fmt(y - 4)} Z" fill="none" stroke="${ink}" stroke-width="1.2"/>`
      )
  }
}

/** 首都の城塞＋王冠。旗と王冠は勢力色。 */
function renderCapitalVector(cx: number, cy: number, capital: PlayerId, memory: boolean): string {
  const capColor = capital === "A" ? COLOR.A : COLOR.B
  const wall = memory ? "#9ca3af" : "#78716c"
  const wallLight = memory ? "#cbd0d6" : "#d6d3d1"
  const x = cx - 44
  return (
    `<path data-capital-art="${capital}" d="M ${fmt(x - 14)} ${fmt(cy + 2)} L ${fmt(x - 14)} ${fmt(cy - 16)} L ${fmt(x - 9)} ${fmt(cy - 16)} L ${fmt(x - 9)} ${fmt(cy - 12)} L ${fmt(x - 3)} ${fmt(cy - 12)} L ${fmt(x - 3)} ${fmt(cy - 16)} L ${fmt(x + 3)} ${fmt(cy - 16)} L ${fmt(x + 3)} ${fmt(cy - 12)} L ${fmt(x + 9)} ${fmt(cy - 12)} L ${fmt(x + 9)} ${fmt(cy - 16)} L ${fmt(x + 14)} ${fmt(cy - 16)} L ${fmt(x + 14)} ${fmt(cy + 2)} Z" fill="${wallLight}" stroke="${wall}" stroke-width="1.8" stroke-linejoin="round"/>` +
    `<path d="M ${fmt(x - 4)} ${fmt(cy + 2)} V ${fmt(cy - 6)} Q ${fmt(x)} ${fmt(cy - 11)} ${fmt(x + 4)} ${fmt(cy - 6)} V ${fmt(cy + 2)} Z" fill="${wall}"/>` +
    `<polygon points="${fmt(x - 9)},${fmt(cy - 22)} ${fmt(x - 9)},${fmt(cy - 31)} ${fmt(x - 4.5)},${fmt(cy - 26)} ${fmt(x)},${fmt(cy - 33)} ${fmt(x + 4.5)},${fmt(cy - 26)} ${fmt(x + 9)},${fmt(cy - 31)} ${fmt(x + 9)},${fmt(cy - 22)}" fill="${capColor}" stroke="#fef3c7" stroke-width="1.2" stroke-linejoin="round"/>`
  )
}

/** 施設の小型アイコンバッジ（タイル下縁。文字は使わない）。 */
function renderFacilityBadge(facility: FacilityType, x: number, y: number, memory: boolean): string {
  const op = memory ? ' opacity="0.8"' : ""
  switch (facility) {
    case "Economic":
      return `<circle data-facility-icon="Economic" cx="${fmt(x)}" cy="${fmt(y)}" r="8" fill="#f5c542" stroke="#7a5b00" stroke-width="1.6"${op}/><circle cx="${fmt(x)}" cy="${fmt(y)}" r="3.4" fill="none" stroke="#7a5b00" stroke-width="1.6"${op}/>`
    case "Science":
      return `<path data-facility-icon="Science" d="M ${fmt(x - 2.5)} ${fmt(y - 9)} H ${fmt(x + 2.5)} V ${fmt(y - 3)} L ${fmt(x + 8)} ${fmt(y + 7)} H ${fmt(x - 8)} L ${fmt(x - 2.5)} ${fmt(y - 3)} Z" fill="#60a5fa" stroke="#1e3a8a" stroke-width="1.6" stroke-linejoin="round"${op}/>`
    case "Defense":
      return `<path data-facility-icon="Defense" d="M ${fmt(x - 8)} ${fmt(y - 8)} H ${fmt(x + 8)} V ${fmt(y + 1)} Q ${fmt(x + 8)} ${fmt(y + 8)} ${fmt(x)} ${fmt(y + 10)} Q ${fmt(x - 8)} ${fmt(y + 8)} ${fmt(x - 8)} ${fmt(y + 1)} Z" fill="#9ca3af" stroke="#1f2937" stroke-width="1.6" stroke-linejoin="round"${op}/>`
  }
}

/** 道路・鉄橋・菌糸脈のパス線（島ごとに質感を変える）。航路（海）は renderTerrainArt 側の記号で示す。 */
function renderRoadPath(cx: number, cy: number, preset: AudioPresetId, memory: boolean): string {
  const d = `M ${fmt(cx - 70)} ${fmt(cy + 14)} Q ${fmt(cx)} ${fmt(cy - 22)} ${fmt(cx + 70)} ${fmt(cy + 14)}`
  if (preset === "ferro") {
    const steel = memory ? "#7b8087" : "#3a3f47"
    return `<path data-road-art="rail" d="${d}" fill="none" stroke="${steel}" stroke-width="7" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${memory ? "#c9b787" : "#e6b85c"}" stroke-width="2" stroke-dasharray="3 7"/>`
  }
  if (preset === "spore") {
    const vein = memory ? "#5aa59b" : "#2dd4bf"
    return `<path data-road-art="vein" d="${d}" fill="none" stroke="${vein}" stroke-width="5" stroke-linecap="round" stroke-opacity="0.85"/><path d="${d}" fill="none" stroke="${memory ? "#c58ad0" : "#e879f9"}" stroke-width="1.6" stroke-dasharray="2 6"/>`
  }
  const base = memory ? "#a8a29e" : "#78716c"
  return `<path data-road-art="road" d="${d}" fill="none" stroke="${base}" stroke-width="6" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${memory ? "#e7e5e4" : "#fef3c7"}" stroke-width="2" stroke-dasharray="4 6"/>`
}

/** 塗りの種別 → 地形・特徴の論理アセット ID。 */
const TERRAIN_SLOT_LOGICAL: Readonly<Partial<Record<FillKind, string>>> = {
  Plain: "terrain.plain",
  Sea: "terrain.sea",
  Mountain: "terrain.mountain",
  Forest: "feature.forest",
  Hill: "feature.hill",
  Ruins: "feature.ruins",
  RuinsExplored: "feature.ruins_explored",
}
const FACILITY_LOGICAL: Readonly<Record<FacilityType, string>> = { Economic: "facility.economic", Science: "facility.science", Defense: "facility.defense" }

/**
 * 平地・海のタイル画像は地物と違い「マスの下地」として六角全体へ敷く（上面だけを切り出した六角 PNG）。
 * 同一ポリゴンの clipPath で切り、preserveAspectRatio=slice で余白なく埋める。記憶表示は減彩の _memory.png を使う（画像側で減彩済みなので opacity は触らない）。
 */
function renderHexGroundTile(view: BoardView, fillKind: FillKind, shape: TileShape, memory: boolean): string | null {
  if (fillKind !== "Plain" && fillKind !== "Sea") return null
  const id = TERRAIN_SLOT_LOGICAL[fillKind]
  if (id === undefined) return null
  const slot = resolveAssetSlot(view.islandId, id)
  const href = resolveAssetSlotHref(view.islandId, id, { memory })
  if (slot === null || href === null) return null
  const r = shape.radius
  const w = Math.sqrt(3) * r
  const clipId = `hex-ground-clip-${shape.id}`
  const dim = memory && slot.memorySpritePath === undefined ? ' opacity="0.65"' : ""
  return (
    `<clipPath id="${clipId}"><polygon points="${buildHexPolygonPoints(shape.cx, shape.cy, r)}"/></clipPath>` +
    `<image data-terrain-art="${fillKind}" href="${href}" x="${fmt(shape.cx - w / 2)}" y="${fmt(shape.cy - r)}" width="${fmt(w)}" height="${fmt(2 * r)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})"${dim}/>`
  )
}

/** 論理アセット ID から、島の画像スロットがあれば <image>、なければ null（ベクター SVG へフォールバック）。 */
function terrainSlotImage(view: BoardView, fillKind: FillKind, cx: number, cy: number, memory: boolean): string | null {
  const id = TERRAIN_SLOT_LOGICAL[fillKind]
  if (id === undefined) return null
  const slot = resolveAssetSlot(view.islandId, id)
  const href = resolveAssetSlotHref(view.islandId, id, { memory })
  if (slot === null || href === null) return null
  const [px, py] = fillKind === "Mountain" ? [cx, cy + 8] : [cx + 14, cy - 6]
  return renderSlotImage(slot, href, px, py, `data-terrain-art="${fillKind}"`, memory && slot.memorySpritePath === undefined)
}

/** 視界内・記憶タイル用のカスタム SVG ベクター地形・特徴アート（矩形要素・fill-opacity 不使用、テスト互換のため内部グループ不使用）。 */
function renderTerrainArt(
  shape: TileShape,
  fillKind: FillKind,
  capital: PlayerId | undefined,
  memory: boolean,
  hasRoad: boolean,
): string {
  const { cx, cy } = shape
  const parts: string[] = []
  switch (fillKind) {
    case "Plain": {
      const c = memory ? "#a6b895" : "#9dc86d"
      parts.push(
        `<path data-terrain-art="Plain" d="M ${fmt(cx - 56)} ${fmt(cy + 6)} Q ${fmt(cx - 42)} ${fmt(cy - 2)} ${fmt(cx - 28)} ${fmt(cy + 6)} M ${fmt(cx + 32)} ${fmt(cy - 8)} Q ${fmt(cx + 46)} ${fmt(cy - 16)} ${fmt(cx + 58)} ${fmt(cy - 8)}" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`,
      )
      break
    }
    case "Forest": {
      const dark = memory ? "#688972" : "#3a8f54"
      const mid = memory ? "#7da087" : "#5cb874"
      const trunk = memory ? "#78695a" : "#6b4f35"
      parts.push(
        `<line data-terrain-art="Forest" x1="${fmt(cx - 48)}" y1="${fmt(cy - 2)}" x2="${fmt(cx - 48)}" y2="${fmt(cy + 8)}" stroke="${trunk}" stroke-width="2.5"/>`,
        `<polygon points="${fmt(cx - 48)},${fmt(cy - 24)} ${fmt(cx - 38)},${fmt(cy - 4)} ${fmt(cx - 58)},${fmt(cy - 4)}" fill="${dark}"/>`,
        `<line x1="${fmt(cx + 48)}" y1="${fmt(cy - 6)}" x2="${fmt(cx + 48)}" y2="${fmt(cy + 4)}" stroke="${trunk}" stroke-width="2.5"/>`,
        `<polygon points="${fmt(cx + 48)},${fmt(cy - 28)} ${fmt(cx + 58)},${fmt(cy - 7)} ${fmt(cx + 38)},${fmt(cy - 7)}" fill="${mid}"/>`,
      )
      break
    }
    case "Hill": {
      const fill = memory ? "#b59a7a" : "#c69c6d"
      const stroke = memory ? "#8e7558" : "#9c7040"
      parts.push(
        `<path data-terrain-art="Hill" d="M ${fmt(cx - 60)} ${fmt(cy + 6)} Q ${fmt(cx - 42)} ${fmt(cy - 18)} ${fmt(cx - 24)} ${fmt(cy + 6)} Z" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
        `<path d="M ${fmt(cx + 24)} ${fmt(cy + 2)} Q ${fmt(cx + 44)} ${fmt(cy - 22)} ${fmt(cx + 62)} ${fmt(cy + 2)} Z" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
      )
      break
    }
    case "Mountain": {
      const rock = memory ? "#8b929a" : "#64748b"
      const rockLight = memory ? "#a3aab2" : "#94a3b8"
      const snow = memory ? "#e2e8f0" : "#f8fafc"
      parts.push(
        `<polygon data-terrain-art="Mountain" points="${fmt(cx - 46)},${fmt(cy + 24)} ${fmt(cx - 14)},${fmt(cy - 26)} ${fmt(cx + 16)},${fmt(cy + 24)}" fill="${rock}"/>`,
        `<polygon points="${fmt(cx - 22)},${fmt(cy - 13)} ${fmt(cx - 14)},${fmt(cy - 26)} ${fmt(cx - 6)},${fmt(cy - 12)} ${fmt(cx - 14)},${fmt(cy - 15)}" fill="${snow}"/>`,
        `<polygon points="${fmt(cx - 8)},${fmt(cy + 24)} ${fmt(cx + 22)},${fmt(cy - 18)} ${fmt(cx + 50)},${fmt(cy + 24)}" fill="${rockLight}"/>`,
        `<polygon points="${fmt(cx + 15)},${fmt(cy - 8)} ${fmt(cx + 22)},${fmt(cy - 18)} ${fmt(cx + 29)},${fmt(cy - 7)} ${fmt(cx + 22)},${fmt(cy - 10)}" fill="${snow}"/>`,
      )
      break
    }
    case "Sea": {
      const wave = memory ? "#8fa6b5" : "#0ea5e9"
      const crest = memory ? "#a6bac7" : "#38bdf8"
      parts.push(
        `<path data-terrain-art="Sea" d="M ${fmt(cx - 52)} ${fmt(cy - 2)} Q ${fmt(cx - 38)} ${fmt(cy - 10)} ${fmt(cx - 24)} ${fmt(cy - 2)} T ${fmt(cx + 4)} ${fmt(cy - 2)} T ${fmt(cx + 32)} ${fmt(cy - 2)} T ${fmt(cx + 52)} ${fmt(cy - 2)}" fill="none" stroke="${wave}" stroke-width="2" stroke-linecap="round"/>`,
        `<path d="M ${fmt(cx - 38)} ${fmt(cy + 12)} Q ${fmt(cx - 24)} ${fmt(cy + 5)} ${fmt(cx - 10)} ${fmt(cy + 12)} T ${fmt(cx + 18)} ${fmt(cy + 12)} T ${fmt(cx + 42)} ${fmt(cy + 12)}" fill="none" stroke="${crest}" stroke-width="1.8" stroke-linecap="round"/>`,
      )
      if (hasRoad) {
        parts.push(
          `<circle cx="${fmt(cx + 46)}" cy="${fmt(cy - 22)}" r="6" fill="none" stroke="${wave}" stroke-width="1.5"/>`,
          `<path d="M ${fmt(cx + 46)} ${fmt(cy - 29)} L ${fmt(cx + 46)} ${fmt(cy - 15)} M ${fmt(cx + 39)} ${fmt(cy - 22)} L ${fmt(cx + 53)} ${fmt(cy - 22)}" stroke="${wave}" stroke-width="1.4"/>`,
        )
      }
      break
    }
    case "Resource":
    case "ResourceIron":
    case "ResourceOre":
      // 資源は第3層（renderResourceVector / スロット画像）で描く。
      break
    case "Ruins":
    case "RuinsExplored": {
      const done = fillKind === "RuinsExplored"
      const stone = done ? "#a8a29e" : memory ? "#9b92b2" : "#7c3aed"
      const ped = done ? "#d6d3d1" : memory ? "#b8afd1" : "#a78bfa"
      parts.push(
        `<polygon data-terrain-art="${fillKind}" points="${fmt(cx - 58)},${fmt(cy - 16)} ${fmt(cx - 44)},${fmt(cy - 26)} ${fmt(cx - 30)},${fmt(cy - 16)}" fill="${ped}" stroke="${stone}" stroke-width="1.4"/>`,
        `<line x1="${fmt(cx - 54)}" y1="${fmt(cy - 15)}" x2="${fmt(cx - 54)}" y2="${fmt(cy + 2)}" stroke="${stone}" stroke-width="2.5"/>`,
        `<line x1="${fmt(cx - 44)}" y1="${fmt(cy - 15)}" x2="${fmt(cx - 44)}" y2="${fmt(cy + 2)}" stroke="${stone}" stroke-width="2.5"/>`,
        `<line x1="${fmt(cx - 34)}" y1="${fmt(cy - 15)}" x2="${fmt(cx - 34)}" y2="${fmt(cy + 2)}" stroke="${stone}" stroke-width="2.5"/>`,
        `<line x1="${fmt(cx - 60)}" y1="${fmt(cy + 3)}" x2="${fmt(cx - 28)}" y2="${fmt(cy + 3)}" stroke="${stone}" stroke-width="2"/>`,
      )
      break
    }
  }
  return parts.join("")
}

/** 第4層: 部隊（陣営台座＋駒＋HPセグメント＋未行動ハロー＋最小ラベル）。移動力・行動済みは自軍（または God）の部隊だけ。 */
function renderUnitMarker(view: BoardView, unit: ObservedUnit, cx: number, cy: number, playing: boolean, seen: boolean, heal: number, darkBg = false, hideUnitArt = false): string[] {
  const { game, obs } = view
  const parts: string[] = []
  const isA = unit.owner === "A"
  const color = isA ? COLOR.A : COLOR.B
  const mark = isA ? "●" : "◆"
  const ux = cx - 50
  const uy = cy + 31
  const own = view.viewer === "God" || unit.owner === view.viewer
  const detail = own ? game.units[unit.id] : undefined
  const slotsOpen = obs.remainingSlots !== null && obs.remainingSlots > 0
  const unitReady =
    detail !== undefined &&
    playing &&
    unit.owner === game.activePlayer &&
    !detail.newlyRecruited &&
    detail.mp > 0 &&
    (detail.actedThisTurn || slotsOpen)
  const seenAttr = seen ? ' data-unit-seen="true"' : ""
  const maxHp = Math.max(1, game.config.initialHp)
  const readyAttr = detail !== undefined && playing && unit.owner === game.activePlayer ? ` data-unit-ready="${unitReady}"` : ""
  const hpAttr = ` data-unit-hp="${unit.hp}/${maxHp}"`

  if (unitReady) {
    parts.push(`<circle class="unit-halo fx-pulse" cx="${fmt(ux)}" cy="${fmt(uy)}" r="18" fill="none" stroke="#d97706" stroke-width="2.4" stroke-dasharray="4 3"/>`)
  }
  // 台座: A=実線の円 / B=破線の菱形（色覚特性・縮小表示でも誤認させない）。
  parts.push(
    isA
      ? `<circle data-unit="${unit.id}"${seenAttr}${hpAttr}${readyAttr} cx="${fmt(ux)}" cy="${fmt(uy)}" r="13" fill="${color}" fill-opacity="0.9" stroke="#ffffff" stroke-width="2.2"/>`
      : `<polygon data-unit="${unit.id}"${seenAttr}${hpAttr}${readyAttr} points="${fmt(ux)},${fmt(uy - 15)} ${fmt(ux + 15)},${fmt(uy)} ${fmt(ux)},${fmt(uy + 15)} ${fmt(ux - 15)},${fmt(uy)}" fill="${color}" fill-opacity="0.9" stroke="#ffffff" stroke-width="2.2" stroke-dasharray="6 3"/>`,
  )
  // 駒: 画像スロット（unit.default、civ_color 対応）があれば <image>、なければ白抜きのシルエット。
  // 視界外（Visible 以外）では画像を出さず、従来の白抜きシルエットのみ（陣営の素性を画像で漏らさない）。
  const slot = hideUnitArt ? null : resolveAssetSlot(view.islandId, "unit.default")
  const href = hideUnitArt ? null : resolveAssetSlotHref(view.islandId, "unit.default", { owner: unit.owner })
  if (slot !== null && href !== null) parts.push(renderSlotImage(slot, href, ux, uy - 2, `data-unit-art="${unit.id}"`, false))
  else {
    parts.push(
      `<circle cx="${fmt(ux)}" cy="${fmt(uy - 5)}" r="3.6" fill="#ffffff"/>`,
      `<path d="M ${fmt(ux - 6)} ${fmt(uy + 7)} Q ${fmt(ux - 6)} ${fmt(uy)} ${fmt(ux)} ${fmt(uy - 1)} Q ${fmt(ux + 6)} ${fmt(uy)} ${fmt(ux + 6)} ${fmt(uy + 7)} Z" fill="#ffffff"/>`,
    )
  }

  // HP セグメントバー（<line> を最大HP個に分割。回復予定は末尾に緑の斜線セグメント）。
  const barLeft = ux - 15
  const barWidth = 30
  const gap = maxHp > 5 ? 1.5 : 2
  const segW = (barWidth - gap * (maxHp - 1)) / maxHp
  const barY = uy + 19
  const hpColor = unit.hp / maxHp > 0.6 ? "#16a34a" : unit.hp / maxHp > 0.3 ? "#d97706" : "#dc2626"
  for (let i = 0; i < maxHp; i++) {
    const x0 = barLeft + i * (segW + gap)
    const filled = i < unit.hp
    const healing = !filled && i < unit.hp + heal
    parts.push(
      `<line${healing ? ' class="heal-seg fx-blink"' : ""} x1="${fmt(x0)}" y1="${fmt(barY)}" x2="${fmt(x0 + segW)}" y2="${fmt(barY)}" stroke="${filled ? hpColor : healing ? "#22c55e" : "#d6d3d1"}" stroke-width="4.5"${healing ? ' stroke-dasharray="2 1.5"' : ""}/>`,
    )
  }
  const unitTextColor = darkBg ? (isA ? "#93c5fd" : "#fca5a5") : color
  const healColor = darkBg ? "#86efac" : COLOR.move
  if (heal > 0) parts.push(text(ux + 22, barY + 14, 11, `+${heal}`, { bold: true, fill: healColor, halo: darkBg }))

  const label = detail === undefined ? `${mark}${unit.id} HP:${unit.hp}` : `${mark}${unit.id} HP:${unit.hp} 移:${detail.mp}`
  parts.push(text(cx + 14, uy + 4, 12, label, { bold: true, fill: unitTextColor, halo: darkBg }))
  // 視界外の敵の徴兵直後フラグは観測射影で null（M5a-T04-fix1 S01）。真のときだけ出す。
  if (unit.newlyRecruited === true) parts.push(text(cx + 20, uy + 22, 12, "新・行動済", { bold: true, fill: unitTextColor, halo: darkBg }))
  return parts
}

interface MarkFlags {
  readonly canMove: boolean
  readonly canAttack: boolean
  readonly canRanged: boolean
  readonly predictable: boolean
  readonly recruitCandidate: boolean
  readonly selected: boolean
  readonly isCursor: boolean
}

interface MarkResult {
  readonly parts: string[]
  /** 近接の確定予測先制ダメージ。予測できない（視界外・非公開）ときは null。 */
  readonly predicted: number | null
  readonly predictedRanged: number | null
  readonly meleeKill: boolean
  readonly rangedKill: boolean
  /** 観測外の効果で結果が変わり得る（確定表記に「?」バッジを添える）。 */
  readonly uncertain: boolean
}

/** 第5層: 操作ハイライト（歩・攻・射・募・選択・カーソル）。予測は観測射影＋公開 Ruleset だけから作り、非 Visible の標的は ? にする。 */
function renderMarks(shape: TileShape, view: BoardView, flags: MarkFlags, ctx: RenderContext): MarkResult {
  const { game, obs } = view
  const { id, cx, cy } = shape
  const selectedId = view.selectedUnitId
  const parts: string[] = []
  const theme = ctx.diorama
  // ジオラマ: 暗い面の上で読める配色（攻撃=勢力B系の破線・移動=勢力A系の小さな輪と点・長距離=薄紫・徴兵候補=琥珀）。
  const tone = {
    move: theme?.sideAGlow ?? COLOR.move,
    attack: theme?.sideB ?? COLOR.attack,
    attackInk: theme?.sideBSoft ?? COLOR.attack,
    ranged: theme === null ? COLOR.ranged : "#c4b5fd",
    select: theme === null ? COLOR.select : "#fbbf24",
    pillFill: theme === null ? null : "#050c10",
  }
  const pill = (x: number, halfW: number, stroke: string, lightFill: string): string =>
    `<path d="${pillPath(x, cy - 41, halfW, 9)}" fill="${tone.pillFill ?? lightFill}"${tone.pillFill === null ? "" : ' fill-opacity="0.88"'} stroke="${stroke}" stroke-width="1.5"/>`
  const pillInk = (light: string): string => (theme === null ? light : "#f0fdfa")
  if (flags.canMove) {
    if (theme === null) {
      parts.push(
        ring(shape, 6, COLOR.move, 3.5),
        `<path d="${pillPath(cx + 38, cy - 41, 14, 9)}" fill="#f0fdf4" stroke="${COLOR.move}" stroke-width="1.5"/>`,
        text(cx + 38, cy - 37, 12, "歩", { bold: true, fill: COLOR.move }),
      )
    } else {
      parts.push(`<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="14" fill="none" stroke="${tone.move}" stroke-width="3"/>`, `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="4.5" fill="${tone.move}"/>`)
    }
  }
  const known = flags.predictable && selectedId !== null
  const melee = flags.canAttack && known ? buildCombatPrediction(game, obs, "melee", selectedId, id) : null
  const ranged = flags.canRanged && known ? buildCombatPrediction(game, obs, "ranged", selectedId, id) : null
  const meleeFirstUncertain = melee?.firstStrikeUncertain === true
  const rangedFirstUncertain = ranged?.firstStrikeUncertain === true
  const uncertain = (melee?.hasHiddenUncertainty ?? false) || (ranged?.hasHiddenUncertainty ?? false)
  if (flags.canAttack) {
    const label = melee === null || meleeFirstUncertain ? "攻(?)" : melee.defenderKilled ? "撃破!" : `攻(${melee.firstStrike})`
    if (theme !== null) {
      // 標的: 0.9 倍・勢力B色の破線輪郭＋12% の塗り。選択中の部隊から標的へ矢印を引く。
      parts.push(`<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius * 0.937)}" fill="${tone.attack}" fill-opacity="0.12" stroke="${tone.attack}" stroke-width="3.5" stroke-dasharray="6 3"/>`)
      const from = selectedId === null ? undefined : ctx.shapes.get(game.units[selectedId].pos)
      if (from !== undefined && from.id !== id) {
        const len = Math.hypot(from.cx - cx, from.cy - cy)
        const ux = (from.cx - cx) / len
        const uy = (from.cy - cy) / len
        const tipX = cx + ux * shape.radius * 0.62
        const tipY = cy + uy * shape.radius * 0.62
        const tailX = cx + ux * shape.radius * 1.15
        const tailY = cy + uy * shape.radius * 1.15
        const nx = -uy
        const ny = ux
        parts.push(
          `<path data-attack-arrow="true" d="M ${fmt(tailX)} ${fmt(tailY)} L ${fmt(tipX)} ${fmt(tipY)} M ${fmt(tipX + ux * 14 + nx * 8)} ${fmt(tipY + uy * 14 + ny * 8)} L ${fmt(tipX)} ${fmt(tipY)} L ${fmt(tipX + ux * 14 - nx * 8)} ${fmt(tipY + uy * 14 - ny * 8)}" fill="none" stroke="${tone.attack}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`,
        )
      }
    } else {
      parts.push(ring(shape, 5, COLOR.attack, 6))
    }
    parts.push(
      // 交差剣
      `<path d="M ${fmt(cx - 9)} ${fmt(cy - 36)} L ${fmt(cx + 9)} ${fmt(cy - 18)} M ${fmt(cx + 9)} ${fmt(cy - 36)} L ${fmt(cx - 9)} ${fmt(cy - 18)}" stroke="${tone.attackInk}" stroke-width="3.2" stroke-linecap="round"/>`,
      pill(cx + 38, 22, tone.attack, "#fff7ed"),
      text(cx + 38, cy - 37, 12, label, { bold: true, fill: theme === null ? COLOR.attack : tone.attackInk }),
    )
  }
  // 長距離は紫の二重の破線枠・照準・「射(n)」。近接の「攻(n)」と同じ位置に置く（同じマスには両立しない）。
  if (flags.canRanged) {
    const label = ranged === null || rangedFirstUncertain ? "射(?)" : ranged.defenderKilled ? "撃破!" : `射(${ranged.firstStrike})`
    parts.push(
      ring(shape, 8, tone.ranged, 4, "10 4"),
      ring(shape, 15, tone.ranged, 2, "4 3"),
      `<circle cx="${fmt(cx)}" cy="${fmt(cy - 27)}" r="9" fill="none" stroke="${tone.ranged}" stroke-width="2.2"/><path d="M ${fmt(cx - 13)} ${fmt(cy - 27)} H ${fmt(cx + 13)} M ${fmt(cx)} ${fmt(cy - 40)} V ${fmt(cy - 14)}" stroke="${tone.ranged}" stroke-width="1.8"/>`,
      pill(cx + 38, 22, tone.ranged, "#f5f3ff"),
      text(cx + 38, cy - 37, 12, label, { bold: true, fill: theme === null ? COLOR.ranged : pillInk(COLOR.ranged) }),
    )
  }
  if ((flags.canAttack || flags.canRanged) && uncertain) {
    parts.push(`<circle cx="${fmt(cx + 64)}" cy="${fmt(cy - 41)}" r="7" fill="#fef3c7" stroke="#b45309" stroke-width="1.2"/>`, text(cx + 64, cy - 37, 11, "?", { bold: true, fill: "#92400e" }))
  }
  if (flags.recruitCandidate) {
    parts.push(
      ring(shape, 11, tone.select, 4, "6 3"),
      `<path d="M ${fmt(cx - 20)} ${fmt(cy - 24)} V ${fmt(cy - 44)} M ${fmt(cx - 20)} ${fmt(cy - 44)} L ${fmt(cx - 4)} ${fmt(cy - 38)} L ${fmt(cx - 20)} ${fmt(cy - 32)}" fill="${tone.select}" stroke="#b45309" stroke-width="2"/>`,
      pill(cx + 6, 14, tone.select, "#fffbeb"),
      text(cx + 6, cy - 37, 12, "募", { bold: true, fill: theme === null ? "#b45309" : "#fde68a" }),
    )
  }
  if (flags.selected) {
    parts.push(
      theme === null
        ? ring(shape, -2, COLOR.select, 6)
        : `<polygon class="diorama-select-pulse" points="${buildHexPolygonPoints(cx, cy, shape.radius * 1.02)}" fill="none" stroke="#f0fdfa" stroke-width="4.5"/>`,
    )
  }
  if (flags.isCursor) {
    if (theme === null) {
      parts.push(
        ring(shape, 0, COLOR.cursor, 3),
        ring(shape, 5, "#ffffff", 2),
        `<polygon points="${fmt(cx - 70)},${fmt(cy - 6)} ${fmt(cx - 60)},${fmt(cy)} ${fmt(cx - 70)},${fmt(cy + 6)}" fill="${COLOR.cursor}"/>`,
      )
    } else {
      parts.push(ring(shape, 1, "#050c10", 4), ring(shape, 5, "#f0fdfa", 2, "3 4"), `<polygon points="${fmt(cx - 70)},${fmt(cy - 6)} ${fmt(cx - 60)},${fmt(cy)} ${fmt(cx - 70)},${fmt(cy + 6)}" fill="#f0fdfa"/>`)
    }
  }
  return {
    parts,
    predicted: meleeFirstUncertain ? null : (melee?.firstStrike ?? null),
    predictedRanged: rangedFirstUncertain ? null : (ranged?.firstStrike ?? null),
    meleeKill: meleeFirstUncertain ? false : (melee?.defenderKilled ?? false),
    rangedKill: rangedFirstUncertain ? false : (ranged?.defenderKilled ?? false),
    uncertain,
  }
}

// ---- 案A「菌糸灯ジオラマ」描画（3島）。古典地中海・島なしの互換経路は従来描画のまま（renderTile が分岐する） ----

/** <defs>（<g> は使わない）: 上部光沢・記憶ハッチ・未探索の微光・素材の落ち影。 */
function renderDioramaDefs(theme: DioramaTheme): string {
  const shadow = (dy: number, blur: number, opacity: number): string =>
    `<feDropShadow dx="0" dy="${dy}" stdDeviation="${blur}" flood-color="#000000" flood-opacity="${opacity}"${theme.rim ? ' in="rim"' : ""}/>`
  const rim = theme.rim ? '<feDropShadow dx="0" dy="0" stdDeviation="0.8" flood-color="#ffecc8" flood-opacity="0.8" result="rim"/>' : ""
  return (
    "<defs>" +
    '<linearGradient id="hex-top-light" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.16"/><stop offset="0.55" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.35"/></linearGradient>' +
    '<pattern id="memory-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="9" stroke="#ffffff" stroke-opacity="0.06" stroke-width="3"/></pattern>' +
    `<radialGradient id="fog-glow" cx="0.5" cy="0.5" r="0.55"><stop offset="0" stop-color="${theme.unexploredGlow[0]}" stop-opacity="0.55"/><stop offset="1" stop-color="${theme.unexploredGlow[1]}" stop-opacity="0.2"/></radialGradient>` +
    `<filter id="prop-shadow" x="-30%" y="-30%" width="160%" height="170%">${rim}${shadow(6, 3, 0.55)}</filter>` +
    `<filter id="unit-shadow" x="-30%" y="-30%" width="160%" height="170%">${rim}${shadow(4, 2, 0.6)}</filter>` +
    '<filter id="prop-memory" x="-10%" y="-10%" width="120%" height="120%"><feColorMatrix type="saturate" values="0.1"/><feComponentTransfer><feFuncR type="linear" slope="0.6"/><feFuncG type="linear" slope="0.6"/><feFuncB type="linear" slope="0.6"/></feComponentTransfer></filter>' +
    "</defs>"
  )
}

const dioramaSide = (theme: DioramaTheme, owner: PlayerId): string => (owner === "A" ? theme.sideA : theme.sideB)

/** 素材を「下端中央」基準で置く。高さは目標値、幅は slot.bounds の縦横比を上限に等比で決める。画像スロットが未登録なら null。 */
function dioramaSprite(
  view: BoardView,
  logicalId: string,
  place: { readonly x: number; readonly bottom: number; readonly height: number; readonly opacity: number },
  attrs: string,
  options: { readonly memory: boolean; readonly owner?: PlayerId | null; readonly unit?: boolean },
): string | null {
  const slot = resolveAssetSlot(view.islandId, logicalId)
  const href = resolveAssetSlotHref(view.islandId, logicalId, { memory: options.memory, owner: options.owner ?? null })
  if (slot === null || href === null) return null
  const scale = Math.min(place.height / slot.height, (slot.bounds.w * (place.height / slot.bounds.h)) / slot.width)
  const w = slot.width * scale
  const h = slot.height * scale
  const hasMemorySprite = slot.memorySpritePath !== undefined && (options.owner ?? null) === null
  const opacity = options.memory ? 0.7 * place.opacity : place.opacity
  const opacityAttr = opacity < 1 ? ` opacity="${Math.round(opacity * 100) / 100}"` : ""
  const filter = options.memory && !hasMemorySprite ? "prop-memory" : options.unit === true ? "unit-shadow" : "prop-shadow"
  return `<image ${attrs} href="${href}" x="${fmt(place.x - w / 2)}" y="${fmt(place.bottom - h)}" width="${fmt(w)}" height="${fmt(h)}"${opacityAttr} filter="url(#${filter})"/>`
}

/** 平地・海の地面の細部（素材を持たない地形。暗い面の上に淡い線だけ）。 */
function renderDioramaGround(shape: TileShape, fillKind: FillKind, memory: boolean): string {
  const { cx, cy } = shape
  const alpha = memory ? 0.05 : 0.09
  if (fillKind === "Plain") {
    return `<path data-terrain-art="Plain" d="M ${fmt(cx - 50)} ${fmt(cy + 22)} Q ${fmt(cx - 36)} ${fmt(cy + 14)} ${fmt(cx - 22)} ${fmt(cy + 22)} M ${fmt(cx + 24)} ${fmt(cy - 26)} Q ${fmt(cx + 38)} ${fmt(cy - 34)} ${fmt(cx + 52)} ${fmt(cy - 26)}" fill="none" stroke="#ffffff" stroke-opacity="${alpha}" stroke-width="3" stroke-linecap="round"/>`
  }
  if (fillKind === "Sea") {
    return `<path data-terrain-art="Sea" d="M ${fmt(cx - 50)} ${fmt(cy - 6)} Q ${fmt(cx - 36)} ${fmt(cy - 16)} ${fmt(cx - 22)} ${fmt(cy - 6)} T ${fmt(cx + 6)} ${fmt(cy - 6)} T ${fmt(cx + 34)} ${fmt(cy - 6)} T ${fmt(cx + 50)} ${fmt(cy - 6)} M ${fmt(cx - 34)} ${fmt(cy + 18)} Q ${fmt(cx - 20)} ${fmt(cy + 10)} ${fmt(cx - 6)} ${fmt(cy + 18)} T ${fmt(cx + 22)} ${fmt(cy + 18)} T ${fmt(cx + 40)} ${fmt(cy + 18)}" fill="none" stroke="#bae6fd" stroke-opacity="${alpha * 2}" stroke-width="3" stroke-linecap="round"/>`
  }
  return ""
}

/**
 * 道路・航路の線。マス中心どうしを結ぶため、このマスから「道がある（観測できる）隣マス」との境界中点まで半分だけ引く（隣マス側が残り半分を描く）。
 * 太いグロー（低不透明度の二重線）＋芯線＋流れる破線。島ごとに質感を変える。
 */
function renderDioramaRoad(shape: TileShape, view: BoardView, ctx: RenderContext, theme: DioramaTheme, memory: boolean): string {
  const { cx, cy } = shape
  const segments: string[] = []
  for (const n of view.game.board.graph.neighbors(shape.id)) {
    const other = ctx.shapes.get(n)
    const observed = view.obs.tiles[n]
    if (other === undefined || observed === undefined || observed.visibility === "Unexplored" || observed.snapshot?.hasRoad !== true) continue
    segments.push(`M ${fmt(cx)} ${fmt(cy)} L ${fmt((cx + other.cx) / 2)} ${fmt((cy + other.cy) / 2)}`)
  }
  // 隣に道がなくても中心に結び目（行き止まりの道）を置く。
  const d = segments.length > 0 ? segments.join(" ") : `M ${fmt(cx)} ${fmt(cy)} l 0.01 0`
  const k = theme.road
  const dim = memory ? 0.55 : 1
  const artAttr = `data-road-art="${k.kind === "vein" ? "vein" : k.kind === "rail" ? "rail" : "road"}"`
  const core = k.kind === "rail" ? "#8a8f99" : k.core
  const coreWidth = k.kind === "rail" ? 7 : k.kind === "vein" ? 5 : 6
  return (
    `<path d="${d}" fill="none" stroke="#050c10" stroke-opacity="${fmt(0.55 * dim)}" stroke-width="${coreWidth + 6}" stroke-linecap="round"/>` +
    `<path d="${d}" fill="none" stroke="${k.glow}" stroke-opacity="${fmt(0.16 * dim)}" stroke-width="22" stroke-linecap="round"/>` +
    `<path d="${d}" fill="none" stroke="${k.glow}" stroke-opacity="${fmt(0.34 * dim)}" stroke-width="13" stroke-linecap="round"/>` +
    `<path ${artAttr} d="${d}" fill="none" stroke="${core}" stroke-opacity="${fmt((k.kind === "rail" ? 0.95 : 0.85) * dim)}" stroke-width="${coreWidth}" stroke-linecap="round"/>` +
    `<path class="diorama-road-flow" d="${d}" fill="none" stroke="${k.dash}" stroke-opacity="${fmt(0.9 * dim)}" stroke-width="${k.kind === "rail" ? 2.5 : 2}" stroke-dasharray="${k.kind === "rail" ? "3 9" : "5 17"}" stroke-linecap="round"/>`
  )
}

/** 勢力の足元台座＋HP札（A=円リング＋丸角札 / B=破線菱形リング＋角切り札）。接地影つき。画像は視界内だけ。 */
function renderUnitDiorama(view: BoardView, theme: DioramaTheme, unit: ObservedUnit, cx: number, cy: number, place: PropPlacement, playing: boolean, seen: boolean, heal: number, hideUnitArt: boolean): string[] {
  const { game, obs } = view
  const parts: string[] = []
  const isA = unit.owner === "A"
  const color = dioramaSide(theme, unit.owner)
  const ux = cx + place.x
  const feet = cy + place.bottom
  const own = view.viewer === "God" || unit.owner === view.viewer
  const detail = own ? game.units[unit.id] : undefined
  const slotsOpen = obs.remainingSlots !== null && obs.remainingSlots > 0
  const unitReady = detail !== undefined && playing && unit.owner === game.activePlayer && !detail.newlyRecruited && detail.mp > 0 && (detail.actedThisTurn || slotsOpen)
  const seenAttr = seen ? ' data-unit-seen="true"' : ""
  const maxHp = Math.max(1, game.config.initialHp)
  const readyAttr = detail !== undefined && playing && unit.owner === game.activePlayer ? ` data-unit-ready="${unitReady}"` : ""
  const hpAttr = ` data-unit-hp="${unit.hp}/${maxHp}"`

  parts.push(`<ellipse cx="${fmt(ux)}" cy="${fmt(feet)}" rx="30" ry="9" fill="#000000" fill-opacity="0.45"/>`)
  if (unitReady) {
    parts.push(`<ellipse class="unit-halo fx-pulse" cx="${fmt(ux)}" cy="${fmt(feet)}" rx="42" ry="16" fill="none" stroke="#fde68a" stroke-width="2.6" stroke-dasharray="4 3"/>`)
  }
  parts.push(
    isA
      ? `<ellipse data-unit="${unit.id}"${seenAttr}${hpAttr}${readyAttr} cx="${fmt(ux)}" cy="${fmt(feet)}" rx="34" ry="12" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="3"/>`
      : `<polygon data-unit="${unit.id}"${seenAttr}${hpAttr}${readyAttr} points="${fmt(ux)},${fmt(feet - 14)} ${fmt(ux + 38)},${fmt(feet)} ${fmt(ux)},${fmt(feet + 14)} ${fmt(ux - 38)},${fmt(feet)}" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="3" stroke-dasharray="6 3"/>`,
  )
  // 駒: 画像は視界内だけ（Unexplored・記憶では白抜きシルエット＝陣営の素性を画像で漏らさない）。
  const art = hideUnitArt ? null : dioramaSprite(view, "unit.default", { x: ux, bottom: feet - 2, height: place.height, opacity: 1 }, `data-unit-art="${unit.id}"`, { memory: false, owner: unit.owner, unit: true })
  if (art !== null) parts.push(art)
  else {
    parts.push(
      `<circle cx="${fmt(ux)}" cy="${fmt(feet - 44)}" r="7" fill="#ffffff"/>`,
      `<path d="M ${fmt(ux - 14)} ${fmt(feet - 4)} Q ${fmt(ux - 14)} ${fmt(feet - 28)} ${fmt(ux)} ${fmt(feet - 32)} Q ${fmt(ux + 14)} ${fmt(feet - 28)} ${fmt(ux + 14)} ${fmt(feet - 4)} Z" fill="#ffffff"/>`,
    )
  }

  // HP 札（コンパクト）と、残り HP のセグメント（回復予定は末尾の緑の点滅）。
  const px = ux
  const py = feet + 11
  const plate = isA
    ? `<path d="${pillPath(px, py, 29, 12)}" fill="#050c10" fill-opacity="0.86" stroke="${color}" stroke-width="2"/>`
    : `<polygon points="${fmt(px - 29)},${fmt(py - 6)} ${fmt(px - 23)},${fmt(py - 12)} ${fmt(px + 23)},${fmt(py - 12)} ${fmt(px + 29)},${fmt(py - 6)} ${fmt(px + 29)},${fmt(py + 6)} ${fmt(px + 23)},${fmt(py + 12)} ${fmt(px - 23)},${fmt(py + 12)} ${fmt(px - 29)},${fmt(py + 6)}" fill="#050c10" fill-opacity="0.86" stroke="${color}" stroke-width="2"/>`
  parts.push(plate, text(px, py + 5, 14, `HP ${unit.hp}`, { bold: true, fill: "#f0fdfa" }))
  const barLeft = px - 22
  const barWidth = 44
  const gap = maxHp > 5 ? 1.5 : 2
  const segW = (barWidth - gap * (maxHp - 1)) / maxHp
  const barY = py + 18
  const hpColor = unit.hp / maxHp > 0.6 ? "#4ade80" : unit.hp / maxHp > 0.3 ? "#fbbf24" : "#f87171"
  for (let i = 0; i < maxHp; i++) {
    const x0 = barLeft + i * (segW + gap)
    const filled = i < unit.hp
    const healing = !filled && i < unit.hp + heal
    parts.push(
      `<line${healing ? ' class="heal-seg fx-blink"' : ""} x1="${fmt(x0)}" y1="${fmt(barY)}" x2="${fmt(x0 + segW)}" y2="${fmt(barY)}" stroke="${filled ? hpColor : healing ? "#22c55e" : "#64748b"}" stroke-width="4"${healing ? ' stroke-dasharray="2 1.5"' : ""}/>`,
    )
  }
  if (heal > 0) parts.push(text(px + 42, py + 5, 14, `+${heal}`, { bold: true, fill: "#86efac", halo: true }))
  // 視界外の敵の徴兵直後フラグは観測射影で null（M5a-T04-fix1 S01）。真のときだけ出す。
  if (unit.newlyRecruited === true) parts.push(text(cx, cy - 62, 12, "新・行動済", { bold: true, fill: dioramaSide(theme, unit.owner), halo: true }))
  return parts
}

/** 未探索マス: 暗い面＋中心の微光＋決定的な7点の胞子。文字（#番号・?）は置かない。 */
function renderDioramaFog(shape: TileShape, theme: DioramaTheme): string[] {
  const { cx, cy, radius } = shape
  const parts: string[] = [
    `<polygon points="${buildHexPolygonPoints(cx, cy, radius)}" fill="${theme.unexplored}" stroke="#000000" stroke-opacity="0.35" stroke-width="1.5"/>`,
    `<polygon points="${buildHexPolygonPoints(cx, cy, radius)}" fill="url(#fog-glow)"/>`,
  ]
  for (const spore of dioramaSpores(shape.id)) {
    parts.push(
      `<circle class="diorama-spore" cx="${fmt(cx + spore.dx * radius)}" cy="${fmt(cy + spore.dy * radius)}" r="${fmt(spore.r)}" fill="${theme.particles[spore.tone]}" fill-opacity="${Math.round(spore.opacity * 100) / 100}"/>`,
    )
  }
  return parts
}

const escapeXml = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

function renderTile(shape: TileShape, view: BoardView, ctx: RenderContext): string {
  const { game, obs } = view
  const { id, cx, cy } = shape
  const observed = obs.tiles[id]
  const visibility = observed.visibility
  const visible = visibility === "Visible"
  const unexplored = visibility === "Unexplored"
  const snapshot = observed.snapshot
  const terrain = observed.terrain
  const unit = ctx.unitAt.get(id)
  const playing = game.status === "Playing"
  const selectedUnit = view.selectedUnitId === null ? undefined : game.units[view.selectedUnitId]
  const selected = selectedUnit !== undefined && selectedUnit.pos === id
  const canMove = view.moves.includes(id)
  const canAttack = view.attacks.includes(id)
  const canRanged = view.rangedTargets.includes(id)
  const isCursor = view.cursorTile === id
  const recruitCandidate = view.recruitTiles.includes(id)
  const marks = renderMarks(shape, view, { canMove, canAttack, canRanged, predictable: visible, recruitCandidate, selected, isCursor }, ctx)
  const seen = unit !== undefined && unit.owner !== (view.viewer === "God" ? game.activePlayer : view.viewer)
  const flavor = view.flavor

  // ---- 未探索: 暗い霧。地形・特徴・道・施設・領有は一切描かない。1歩外の敵部隊だけ重ねる。 ----
  if (unexplored) {
    const diorama = ctx.diorama
    let parts: string[]
    if (diorama !== null) {
      // ジオラマ: 胞子の漂う闇。文字・画像は置かない。1歩外の敵は白抜きシルエット＋台座＋HP札だけ。
      parts = [...renderDioramaFog(shape, diorama), ...marks.parts]
      if (unit !== undefined) {
        parts.push(...renderUnitDiorama(view, diorama, unit, cx, cy, dioramaLayout({ w: CELL, r: shape.radius, main: null, facilityCount: 0, hasUnit: true }).unit as PropPlacement, playing, true, 0, true))
      }
    } else {
      const fogCloud =
        `<path d="M ${fmt(cx - 34)} ${fmt(cy + 14)} Q ${fmt(cx - 14)} ${fmt(cy + 4)} ${fmt(cx + 4)} ${fmt(cy + 14)} T ${fmt(cx + 36)} ${fmt(cy + 14)} M ${fmt(cx - 26)} ${fmt(cy - 28)} Q ${fmt(cx)} ${fmt(cy - 36)} ${fmt(cx + 26)} ${fmt(cy - 28)}" fill="none" stroke="#78716c" stroke-width="3" stroke-linecap="round" stroke-opacity="0.7"/>`
      parts = [
        `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="${COLOR.fogFill}" stroke="${COLOR.fogStroke}" stroke-width="1.5"/>`,
        fogCloud,
        ...marks.parts,
        text(cx, cy - 54, 11, `#${id} 未探索`, { bold: true, fill: COLOR.fogText }),
        text(cx, cy - 10, 26, "?", { bold: true, fill: COLOR.fogText }),
      ]
      if (unit !== undefined) parts.push(...renderUnitMarker(view, unit, cx, cy, playing, true, 0, false, true))
    }
    const aria = [
      `マス${id}`,
      "未探索（視界外）",
      ...(unit !== undefined ? [`${unit.id}が見える（HP${unit.hp}）`] : []),
      ...(canAttack ? ["攻撃できる（視界外のためダメージは不明）"] : []),
      ...(canRanged ? ["長距離攻撃できる（視界外のためダメージは不明）"] : []),
      ...(selected ? ["選択中"] : []),
      ...(isCursor ? ["カーソル位置"] : []),
    ].join("、")
    const attrs = [
      `data-tile-id="${id}"`,
      'data-visibility="Unexplored"',
      ...(unit !== undefined ? ['data-unit-seen="true"'] : []),
      ...(canAttack ? ['data-attack="true"'] : []),
      ...(canRanged ? ['data-ranged="true"'] : []),
      ...(selected ? ['data-selected="true"'] : []),
      ...(isCursor ? ['data-cursor="true"'] : []),
      'role="button"',
      'tabindex="0"',
      `aria-label="${aria}"`,
      'style="cursor:pointer"',
    ]
    return `<g ${attrs.join(" ")}><title>${escapeXml(aria)}</title>${parts.join("")}</g>`
  }

  // ---- 探索済み（記憶）または視界内。静的な地形・特徴・首都と、スナップショットだけを読む。 ----
  const tileTerrain = terrain ?? "Land"
  const capital = observed.capitalOf ?? undefined
  const owner = snapshot?.owner ?? null
  const isLand = tileTerrain === "Land"
  const traffic = snapshot?.traffic ?? 0
  const hasRoad = snapshot?.hasRoad === true
  const harvested = visible && snapshot?.harvestedThisTurn === true
  const feature: LandFeature = isLand ? (observed.feature ?? "Plain") : "Plain"
  const ruinsExplored = snapshot?.ruinsExplored === true
  const facilities = isLand ? orderedFacilities(snapshot?.facilities ?? []) : []
  const connectedSet = owner === null ? null : ctx.connected[owner]
  // 補給接続（M3）は、視界内で所有者の経済が公開されているときだけ。記憶のマスや秘匿された勢力には描かない。
  const supply: "connected" | "enclave" | null = !visible || !isLand || owner === null || connectedSet === null ? null : connectedSet.has(id) ? "connected" : "enclave"
  const ownUnit = unit !== undefined && !view.readOnly && unit.owner === game.activePlayer
  const planned = visible && playing && isLand && ownUnit && owner !== game.activePlayer
  const healAmount =
    visible && playing && !ctx.capitalFallPending && isLand && ownUnit && unit !== undefined && unit.hp > 0 && unit.hp < game.config.initialHp && supply === "connected" && owner === unit.owner
      ? Math.min(game.config.initialHp, unit.hp + game.config.healAmount) - unit.hp
      : 0

  const memory = !visible
  // 資源スロットは観測射影の静的情報（探索済みのマスだけ）。真状態の資源配置は読まない。
  const resourceSlotId = isLand && feature === "Resource" ? observedResourceSlotIdOf(observed) : null
  const resourceFillKind = resourceFillKindOfSlot(resourceSlotId)
  const fillKind: FillKind = isLand ? (feature === "Ruins" && ruinsExplored ? "RuinsExplored" : feature === "Resource" ? resourceFillKind : feature) : tileTerrain === "Sea" ? "Sea" : "Mountain"
  const palette = flavor.boardPalette
  const fill = memory ? palette.memoryFill[fillKind] : palette.terrain[fillKind]
  const darkBg = isDarkHexColor(fill)
  const stroke = owner === "A" ? COLOR.A : owner === "B" ? COLOR.B : COLOR.neutralStroke
  const strokeWidth = owner === null ? 1.5 : supply === "enclave" ? 3 : memory ? 3 : supply === null ? 4 : 5
  const dash = owner === "B" ? ' stroke-dasharray="9 5"' : ""
  // タイトル行（マス番号＋地形の記号と名称）。詳細は <title> に回し、盤面上は最小限にする。
  const featureLabel = flavor.featureLabels[feature === "Ruins" && ruinsExplored ? "RuinsExplored" : feature]
  const resourceLabel = resourceSlotId === null ? undefined : flavor.resourceLabels[resourceSlotId]
  const featureShort =
    feature === "Resource"
      ? (resourceLabel?.shortLabel ?? "◆資源")
      : feature === "Plain" || (feature === "Ruins" && ruinsExplored)
        ? featureLabel.shortLabel
        : `${featureLabel.emblem}${featureLabel.shortLabel}`
  const terrainLabel = flavor.terrainLabels[tileTerrain]
  const terrainName = capital !== undefined ? `★首都${capital}` : tileTerrain === "Mountain" ? `▲${terrainLabel.shortLabel}` : isLand ? featureShort : terrainLabel.shortLabel

  const diorama = ctx.diorama
  const parts: string[] = []

  if (diorama !== null) {
    // ---- 案A ジオラマ: 暗い面＋上部光沢、薄い領有ティント＋内周の勢力色輪郭（A=実線 / B=破線）、素材は下端中央基準で主役サイズ＋多重占有レイアウト ----
    const ownerColor = owner === null ? null : dioramaSide(diorama, owner)
    parts.push(
      `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="${fill}"${memory ? ' fill-opacity="0.62"' : ""} stroke="#000000" stroke-opacity="0.35" stroke-width="1.5"/>`,
      `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="url(#hex-top-light)"/>`,
    )
    if (memory) parts.push(`<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="url(#memory-hatch)"/>`)
    if (owner !== null && ownerColor !== null) {
      parts.push(
        `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius * 0.94)}" fill="${ownerColor}" fill-opacity="${memory ? "0.07" : "0.12"}" stroke="none"/>`,
        `<polygon data-owner-ring="${owner}" points="${buildHexPolygonPoints(cx, cy, shape.radius * 0.896)}" fill="none" stroke="${ownerColor}" stroke-opacity="${memory ? "0.45" : "0.75"}" stroke-width="3"${owner === "B" ? ' stroke-dasharray="6 3"' : ""}/>`,
      )
    }
    const mainKind = capital !== undefined ? "capital" : tileTerrain === "Mountain" ? "mountain" : isLand && feature !== "Plain" ? "feature" : null
    const layout = dioramaLayout({ w: CELL, r: shape.radius, main: mainKind, facilityCount: facilities.length, hasUnit: unit !== undefined })
    const groundSprite = renderHexGroundTile(view, fillKind, shape, memory)
    parts.push(groundSprite ?? renderDioramaGround(shape, fillKind, memory))
    if (groundSprite !== null && owner !== null && ownerColor !== null) {
      // 下地の絵が先に描いた領有ティント・勢力リングを覆うため、絵の上へ重ね直す。リングは暗い縁取りを敷いて絵の上でも沈ませない。
      parts.push(
        `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius * 0.94)}" fill="${ownerColor}" fill-opacity="${memory ? "0.07" : "0.12"}" stroke="none"/>`,
        `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius * 0.896)}" fill="none" stroke="#000000" stroke-opacity="0.5" stroke-width="5.5"/>`,
        `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius * 0.896)}" fill="none" stroke="${ownerColor}" stroke-opacity="${memory ? "0.6" : "0.95"}" stroke-width="3"${owner === "B" ? ' stroke-dasharray="6 3"' : ""}/>`,
      )
    }
    if (hasRoad) parts.push(renderDioramaRoad(shape, view, ctx, diorama, memory))
    // 飛び地は内側の破線リングと小菱形印で接続と区別する。
    if (supply === "enclave") {
      parts.push(
        ring(shape, 15, ownerColor ?? "#94a3b8", 2.5, "3 4"),
        `<polygon data-enclave-mark="true" points="${fmt(cx - 56)},${fmt(cy - 40)} ${fmt(cx - 50)},${fmt(cy - 34)} ${fmt(cx - 56)},${fmt(cy - 28)} ${fmt(cx - 62)},${fmt(cy - 34)}" fill="none" stroke="${ownerColor ?? "#94a3b8"}" stroke-width="2"/>`,
      )
    }
    if (layout.main !== null) {
      const place = { x: cx + layout.main.x, bottom: cy + layout.main.bottom, height: layout.main.height, opacity: layout.main.opacity }
      if (capital !== undefined) {
        parts.push(dioramaSprite(view, "capital", place, `data-capital-art="${capital}"`, { memory, owner: capital }) ?? renderCapitalVector(cx, cy, capital, memory))
      } else if (isLand && feature === "Resource") {
        const logical = logicalResourceId(resourceSlotId)
        const attrs = `data-terrain-art="${fillKind}"`
        parts.push(dioramaSprite(view, logical, place, attrs, { memory }) ?? renderResourceVector(logical, cx, cy, flavor.themeTokens, memory, attrs))
      } else {
        const logical = TERRAIN_SLOT_LOGICAL[fillKind]
        const sprite = logical === undefined ? null : dioramaSprite(view, logical, place, `data-terrain-art="${fillKind}"`, { memory })
        parts.push(sprite ?? renderTerrainArt(shape, fillKind, undefined, memory, hasRoad))
      }
    }
    facilities.forEach((f, i) => {
      const at = layout.facilities[i]
      if (at === undefined) return
      const place = { x: cx + at.x, bottom: cy + at.bottom, height: at.height, opacity: at.opacity }
      parts.push(dioramaSprite(view, FACILITY_LOGICAL[f], place, `data-facility-icon="${f}"`, { memory }) ?? renderFacilityBadge(f, place.x, place.bottom - 12, memory))
    })
    if (planned) {
      const flagColor = dioramaSide(diorama, game.activePlayer)
      parts.push(
        `<polygon class="plan-ring fx-blink" points="${buildHexPolygonPoints(cx, cy, shape.radius - 20)}" fill="none" stroke="${flagColor}" stroke-width="3" stroke-dasharray="6 4"/>`,
        `<path data-plan-flag="${game.activePlayer}" d="M ${fmt(cx + 52)} ${fmt(cy + 38)} V ${fmt(cy + 16)} L ${fmt(cx + 68)} ${fmt(cy + 22)} L ${fmt(cx + 52)} ${fmt(cy + 28)}" fill="${flagColor}" stroke="${flagColor}" stroke-width="2" stroke-linejoin="round"/>`,
      )
    }
    parts.push(...marks.parts)
    // 盤面の常時ラベル（#番号・地形名）は置かない。詳細は <title>・aria-label・ドックで読む。記憶だけ小さなバッジで示す。
    if (memory) {
      parts.push(
        `<path d="${pillPath(cx + 34, cy - 55, 22, 9)}" fill="#050c10" fill-opacity="0.82" stroke="#ffffff" stroke-opacity="0.35" stroke-width="1"/>`,
        text(cx + 34, cy - 51, 12, "記憶", { bold: true, fill: "#cbd5e1" }),
      )
    }
    if (unit !== undefined && layout.unit !== null) parts.push(...renderUnitDiorama(view, diorama, unit, cx, cy, layout.unit, playing, seen, healAmount, !visible))
  } else {
    // 第1層: 地形/特徴
    parts.push(`<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}/>`)
    // 第2層: 領有（A 実線青枠＋淡青 / B 破線赤枠＋淡赤）。下地の特徴色を潰さない薄いティント。
    if (owner !== null) {
      parts.push(`<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius - 3)}" fill="${OWNER_TINT[owner]}" fill-opacity="${memory ? TINT_OPACITY.memory : TINT_OPACITY.visible}" stroke="none"/>`)
    }
    const groundTile = renderHexGroundTile(view, fillKind, shape, memory)
    if (groundTile !== null) {
      parts.push(groundTile)
      // 絵が下の領有ティントを覆うので、同じ薄いティントを絵の上に重ね直し、ヘクス境界線も描き直す。
      if (owner !== null) parts.push(`<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius - 3)}" fill="${OWNER_TINT[owner]}" fill-opacity="${memory ? TINT_OPACITY.memory : TINT_OPACITY.visible}" stroke="none"/>`)
      parts.push(`<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}/>`)
      // 海の航路マーク（絵の上でも読める縁取り付きの十字）。
      if (fillKind === "Sea" && hasRoad) {
        parts.push(
          `<circle cx="${fmt(cx + 46)}" cy="${fmt(cy - 22)}" r="8" fill="#050c10" fill-opacity="0.7" stroke="#ffffff" stroke-width="1.5"/>`,
          `<path d="M ${fmt(cx + 46)} ${fmt(cy - 29)} L ${fmt(cx + 46)} ${fmt(cy - 15)} M ${fmt(cx + 39)} ${fmt(cy - 22)} L ${fmt(cx + 53)} ${fmt(cy - 22)}" stroke="#ffffff" stroke-width="1.6"/>`,
        )
      }
    }
    const slotImage = groundTile !== null ? null : terrainSlotImage(view, fillKind, cx, cy, memory)
    if (groundTile === null) parts.push(slotImage ?? renderTerrainArt(shape, fillKind, undefined, memory, hasRoad))
    if (hasRoad && isLand) parts.push(renderRoadPath(cx, cy, flavor.audioPreset, memory))
    // 飛び地は内側の破線リングと小菱形印で接続と区別する。
    if (supply === "enclave") {
      parts.push(
        ring(shape, 15, stroke, 2.5, "3 4"),
        `<polygon data-enclave-mark="true" points="${fmt(cx - 56)},${fmt(cy - 40)} ${fmt(cx - 50)},${fmt(cy - 34)} ${fmt(cx - 56)},${fmt(cy - 28)} ${fmt(cx - 62)},${fmt(cy - 34)}" fill="none" stroke="${stroke}" stroke-width="2"/>`,
      )
    }

    // 第3層: 資源・首都・施設
    if (isLand && feature === "Resource") {
      const logical = logicalResourceId(resourceSlotId)
      const slot = resolveAssetSlot(view.islandId, logical)
      const href = resolveAssetSlotHref(view.islandId, logical, { memory })
      const resourceAttrs = `data-terrain-art="${fillKind}"`
      parts.push(
        slot !== null && href !== null
          ? renderSlotImage(slot, href, cx + 44, cy - 11, resourceAttrs, memory && slot.memorySpritePath === undefined)
          : renderResourceVector(logical, cx, cy, flavor.themeTokens, memory, resourceAttrs),
      )
    }
    if (capital !== undefined) {
      const capSlot = resolveAssetSlot(view.islandId, "capital")
      const capHref = resolveAssetSlotHref(view.islandId, "capital", { owner: capital, memory })
      parts.push(
        capSlot !== null && capHref !== null
          ? renderSlotImage(capSlot, capHref, cx - 44, cy - 8, `data-capital-art="${capital}"`, memory)
          : renderCapitalVector(cx, cy, capital, memory),
      )
    }
    const badgeY = cy + 66
    const badgeXs = facilities.length === 1 ? [0] : facilities.length === 2 ? [-13, 13] : [-26, 0, 26]
    const facilityLogical: Readonly<Record<FacilityType, string>> = {
      Economic: "facility.economic",
      Science: "facility.science",
      Defense: "facility.defense",
    }
    facilities.forEach((f, i) => {
      const bx = cx + (badgeXs[i] ?? 0)
      const facSlot = resolveAssetSlot(view.islandId, facilityLogical[f])
      const facHref = resolveAssetSlotHref(view.islandId, facilityLogical[f], { memory })
      parts.push(
        facSlot !== null && facHref !== null
          ? renderSlotImage(facSlot, facHref, bx, badgeY - 4, `data-facility-icon="${f}"`, memory && facSlot.memorySpritePath === undefined)
          : renderFacilityBadge(f, bx, badgeY, memory),
      )
    })

    // 第5層: 手番終了時の領有予定（点滅リング＋小旗）
    if (planned) {
      const flagColor = COLOR[game.activePlayer]
      parts.push(
        `<polygon class="plan-ring fx-blink" points="${buildHexPolygonPoints(cx, cy, shape.radius - 20)}" fill="none" stroke="${flagColor}" stroke-width="3" stroke-dasharray="6 4"/>`,
        `<path data-plan-flag="${game.activePlayer}" d="M ${fmt(cx + 52)} ${fmt(cy + 38)} V ${fmt(cy + 16)} L ${fmt(cx + 68)} ${fmt(cy + 22)} L ${fmt(cx + 52)} ${fmt(cy + 28)}" fill="${flagColor}" stroke="${flagColor}" stroke-width="2" stroke-linejoin="round"/>`,
      )
    }
    parts.push(...marks.parts)

    const labelFill = darkBg ? (memory ? "#d1d5db" : "#f3f4f6") : (memory ? COLOR.memoryText : COLOR.text)
    parts.push(text(cx, cy - 54, 11, `#${id} ${terrainName}`, { bold: true, fill: labelFill, halo: darkBg }))
    if (tileTerrain === "Sea") {
      // 2行目（cy-19）に海の記号、3行目（cy-1）は「記憶」、4行目（cy+17）は航路（M5b-T02-fix1 S01）。
      parts.push(text(cx, cy - 19, 18, "〜", { fill: labelFill }))
      if (hasRoad) parts.push(text(cx, cy + 17, 12, `航路 通:${traffic}`, { bold: true, fill: labelFill }))
    }
    if (memory) {
      // 記憶の小印（陸・海・山とも cy-1 に置き、海の記号・航路と縦に重ねない）。
      parts.push(`<path d="${pillPath(cx, cy - 5, 20, 9)}" fill="#ffffff" fill-opacity="0.72" stroke="${COLOR.memoryText}" stroke-width="1"/>`, text(cx, cy - 1, 12, "記憶", { bold: true, fill: COLOR.memoryText }))
    }
    if (unit !== undefined) parts.push(...renderUnitMarker(view, unit, cx, cy, playing, seen, healAmount, darkBg, !visible))
  }

  const unknownPreview = "視界外のためダメージは不明"
  const rangedCounter = visible && canRanged && snapshot?.facilities.includes("Defense") === true
  const legacy = view.islandId === null
  const facilityName = (f: FacilityType): string => (legacy ? FACILITY_NAME[f] : flavor.facilityLabels[f].title)
  const featureName = legacy ? FEATURE_NAME : { Plain: "平地", Forest: flavor.featureLabels.Forest.name, Hill: flavor.featureLabels.Hill.name, Resource: "資源", Ruins: flavor.featureLabels.Ruins.name }
  const attackLabel = marks.meleeKill ? "撃破できる見込み" : `予測先制ダメージ${marks.predicted ?? "?"}`
  const rangedLabel = marks.rangedKill ? "撃破できる見込み" : `予測先制ダメージ${marks.predictedRanged ?? "?"}`
  const aria = [
    `マス${id}`,
    ...(memory ? ["探索済み（記憶・視界外）"] : []),
    capital !== undefined ? `${capital}の首都` : (legacy ? TERRAIN_NAME[tileTerrain] : terrainLabel.name),
    ...(isLand && feature !== "Plain"
      ? [feature === "Ruins" && ruinsExplored ? "遺跡（探索済み）" : resourceSlotId !== null ? `資源:${resourceLabel?.name ?? "資源"}` : featureName[feature]]
      : []),
    ...(facilities.length > 0 ? [`施設:${facilities.map(facilityName).join("・")}`] : []),
    owner === null ? "領有なし" : `勢力${owner}の領有`,
    ...(supply === "connected" ? ["接続領土"] : supply === "enclave" ? ["飛び地（補給が届いていない）"] : []),
    ...(isLand ? [`通行${traffic}回`, ...(hasRoad ? ["道路"] : []), ...(visible ? [harvested ? "今ターン収穫済み" : "未収穫"] : [])] : []),
    ...(tileTerrain === "Sea" && hasRoad ? [`航路（通行${traffic}回）`] : []),
    ...(planned ? ["手番終了時に領有予定"] : []),
    ...(healAmount > 0 ? [`手番末に回復予定（HP+${healAmount}）`] : []),
    ...(unit !== undefined ? [`${unit.id}がいる（HP${unit.hp}${view.viewer === "God" || unit.owner === view.viewer ? `、移動力${game.units[unit.id].mp}` : ""}）`] : []),
    ...(unit?.newlyRecruited === true ? ["徴兵直後（この手番は行動できない）"] : []),
    ...(recruitCandidate ? ["徴兵の配置候補"] : []),
    ...(canMove ? ["1歩で移動できる"] : []),
    ...(canAttack ? [visible ? `攻撃できる（${attackLabel}${marks.uncertain ? "、観測できない効果で変わる可能性あり" : ""}）` : `攻撃できる（${unknownPreview}）`] : []),
    ...(canRanged ? [visible ? `長距離攻撃できる（${rangedLabel}${rangedCounter ? "、防衛施設のため倒せなければ反撃あり" : "、反撃なし"}${marks.uncertain ? "、観測できない効果で変わる可能性あり" : ""}）` : `長距離攻撃できる（${unknownPreview}）`] : []),
    ...(isCursor ? ["カーソル位置"] : []),
  ].join("、")
  const attrs = [
    `data-tile-id="${id}"`,
    `data-visibility="${visibility}"`,
    `data-fill-kind="${fillKind}"`,
    `data-owner="${owner ?? "none"}"`,
    ...(supply !== null ? [`data-supply="${supply}"`] : []),
    ...(isLand ? [`data-feature="${feature}"`] : []),
    ...(resourceSlotId !== null ? [`data-resource-slot="${resourceSlotId}"`] : []),
    ...(facilities.length > 0 ? [`data-facilities="${facilities.join(",")}"`] : []),
    ...(isLand && feature === "Ruins" && ruinsExplored ? ['data-ruins-explored="true"'] : []),
    ...(recruitCandidate ? ['data-recruit="true"'] : []),
    ...(unit?.newlyRecruited === true ? ['data-newly-recruited="true"'] : []),
    ...(unit !== undefined && seen ? ['data-unit-seen="true"'] : []),
    ...(canAttack && visible && marks.predicted !== null ? [`data-predicted-damage="${marks.predicted}"`] : []),
    ...(canAttack && visible && marks.uncertain ? ['data-predicted-uncertain="true"'] : []),
    ...(canRanged ? ['data-ranged="true"'] : []),
    ...(canRanged && visible && marks.predictedRanged !== null ? [`data-predicted-ranged-damage="${marks.predictedRanged}"`] : []),
    ...(canRanged && visible && marks.uncertain ? ['data-predicted-uncertain="true"'] : []),
    ...(rangedCounter ? ['data-ranged-counter="true"'] : []),
    ...(harvested ? ['data-harvested="true"'] : []),
    ...(hasRoad ? ['data-road="true"'] : []),
    ...(selected ? ['data-selected="true"'] : []),
    ...(canMove ? ['data-move="true"'] : []),
    ...(canAttack ? ['data-attack="true"'] : []),
    ...(isCursor ? ['data-cursor="true"'] : []),
    'role="button"',
    'tabindex="0"',
    `aria-label="${aria}"`,
    'style="cursor:pointer"',
  ]
  return `<g ${attrs.join(" ")}><title>${escapeXml(aria)}</title>${parts.join("")}</g>`
}

/** 100% の基準表示幅（文字が読める最小幅）。 */
export function computeBoardBaseWidth(layoutWidth: number): number {
  return Math.ceil(layoutWidth * MIN_TEXT_SCALE)
}

/** 縮尺ごとの SVG 表示幅（px）。全体フィットは幅をコンテナへ任せるので null。 */
export function computeBoardDisplayWidth(layoutWidth: number, zoom: BoardZoom): number | null {
  if (zoom === "fit") return null
  const base = computeBoardBaseWidth(layoutWidth)
  return zoom === 100 ? base : Math.ceil((base * zoom) / 100)
}

/** 全体フィット時の実効倍率（%）。計測できなければ undefined。 */
export function computeEffectiveFitPercent(containerWidth: number, layoutWidth: number): number | undefined {
  if (!(containerWidth > 0) || !(layoutWidth > 0)) return undefined
  return Math.max(1, Math.round((containerWidth / computeBoardBaseWidth(layoutWidth)) * 100))
}

/** 盤面全体の SVG。クリックは data-tile-id を持つ要素で受ける。描画の入力は観測射影 view.obs だけ。 */
export function renderBoardSvg(view: BoardView): string {
  const { game, obs } = view
  const layout = computeBoardLayout(game.board.graph)
  const connected = {
    A: obs.economy.A.shown ? new Set<TileId>(obs.economy.A.connectedTiles) : null,
    B: obs.economy.B.shown ? new Set<TileId>(obs.economy.B.connectedTiles) : null,
  }
  const unitAt = new Map<TileId, ObservedUnit>(Object.values(obs.units).map((u) => [u.pos, u]))
  // 手番終了の首都陥落予定は、手番側の視点（または God）の予定表示にだけ使う。
  const diorama = dioramaThemeOf(view.islandId)
  const shapes = new Map<TileId, TileShape>(layout.tiles.map((shape) => [shape.id, shape]))
  const context: RenderContext = { diorama, shapes, connected, unitAt, capitalFallPending: !view.readOnly && isCapitalFallPending(game, obs) }
  const tiles = layout.tiles.map((shape) => renderTile(shape, view, context)).join("")
  // 幅・高さは持たせず viewBox だけにする。狭い画面でも 12 単位の文字が約 10.8px 以上になるよう
  // 最小表示幅を持たせ、はみ出す分は #board のスクロールで見る（縮めて潰さない）。
  const zoom = view.zoom ?? DEFAULT_BOARD_ZOOM
  const displayWidth = computeBoardDisplayWidth(layout.width, zoom)
  const style =
    displayWidth === null ? "width:100%;min-width:0" : zoom === 100 ? `min-width:${displayWidth}px` : `width:${displayWidth}px;min-width:${displayWidth}px`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(layout.width)} ${fmt(layout.height)}" ` +
    `style="${style}" data-zoom="${zoom}" ` +
    `preserveAspectRatio="xMidYMid meet" role="group" aria-label="盤面" font-family="system-ui, sans-serif"${diorama === null ? "" : ' data-diorama="true"'}>${diorama === null ? "" : renderDioramaDefs(diorama)}${tiles}</svg>`
  )
}

/**
 * 選択中の部隊と手番の要約（盤面外のパネル用）。観測射影 projectObservation(game, viewer) に見えている標的だけを出し、
 * 視界内でない標的の予測ダメージは出さない。viewer を省略すると全公開（God。テスト・デバッグ用）。
 */
export function describeSelection(game: EngineState, selected: UnitId | null, viewer: ObservationViewer = "God"): string {
  if (selected === null) return "選択中の部隊: なし"
  const readOnly = viewer !== "God" && viewer !== game.activePlayer && game.status === "Playing"
  const unit = game.units[selected]
  if (readOnly || (viewer !== "God" && unit.owner !== viewer)) return "選択中の部隊: なし"
  const obs = projectObservation(game, viewer)
  const observedEnemy = (t: TileId): boolean => Object.values(obs.units).some((u) => u.pos === t && u.owner !== unit.owner)
  const isVisible = (t: TileId): boolean => obs.tiles[t]?.visibility === "Visible"
  const moves = getAvailableMoves(game, selected).filter((t) => obs.tiles[t]?.visibility !== "Unexplored")
  const attacks = getAvailableAttacks(game, selected).filter(observedEnemy)
  const { critRatePercent, critBonusDamage } = game.config
  const crit = attacks.length > 0 && critRatePercent > 0 && critBonusDamage > 0 ? ` 会心率${critRatePercent}%（会心で+${critBonusDamage}）` : ""
  const rangedTargets = getAvailableRangedTargets(game, selected).filter(observedEnemy)
  const rangedVisible = rangedTargets.filter(isVisible)
  const rangedDamage = rangedVisible.length === 0 ? "" : ` 予測長距離ダメージ:${rangedVisible.map((t) => `#${t}=${predictRangedDamage(game, selected, t, viewer) ?? "?"}`).join(" ")}`
  const rangedNote =
    game.config.rangedRequiresCombatTech && !hasTech(game, unit.owner, "Combat")
      ? " 長距離攻撃: 戦闘技術の解禁が必要"
      : unit.hasMovedThisTurn
        ? " 長距離攻撃: 歩いた後は不可"
        : " 長距離攻撃: 歩く前なら距離2の敵を射(n)で撃てる"
  const attackVisible = attacks.filter(isVisible)
  const damage = attackVisible.length === 0 ? "" : ` 予測先制ダメージ:${attackVisible.map((t) => `#${t}=${predictFirstStrikeDamage(game, selected, t, viewer) ?? "?"}`).join(" ")}`
  const hidden = attacks.length + rangedTargets.length > attackVisible.length + rangedVisible.length ? " 視界外の標的の予測ダメージは不明（攻(?)・射(?)）" : ""
  const prep = (unit.warPrepBonus ?? 0) > 0 ? `・戦支度(+${unit.warPrepBonus})` : ""
  return (
    `選択中: ${unit.id}（マス${unit.pos}、HP:${unit.hp}、移動力:${unit.mp}、${unit.actedThisTurn ? "行動済" : "未行動"}${prep}）` +
    ` 移動先:${moves.length === 0 ? "なし" : moves.map((t) => `#${t}`).join(" ")}` +
    ` 攻撃先:${attacks.length === 0 ? "なし" : attacks.map((t) => `#${t}`).join(" ")}` +
    ` 射撃先:${rangedTargets.length === 0 ? "なし" : rangedTargets.map((t) => `#${t}`).join(" ")}` +
    `${damage}${rangedDamage}${hidden}${crit}${rangedNote}`
  )
}

export interface LegendEntry {
  readonly symbol: string
  readonly label: string
  /** 色見本の塗り（任意）。記号・文字と一緒に出し、色だけに頼らない。 */
  readonly swatchColor?: string
  /** 色見本の枠色（任意。勢力の枠の見本）。 */
  readonly swatchBorder?: string
  /** 色見本の枠線の種類（B は破線）。 */
  readonly swatchDashed?: boolean
}

/** 色＋形/記号の対応表。色が見分けにくくても、記号と文字で読めるようにする。 */
export const LEGEND_ENTRIES: readonly LegendEntry[] = [
  { symbol: "陸", label: "平地（特徴のない陸マス。黄緑）", swatchColor: FEATURE_FILL.Plain },
  { symbol: "♣森", label: "森（防御側のとき先制ダメージを軽減）", swatchColor: FEATURE_FILL.Forest },
  { symbol: "△丘", label: "丘（動かず滞在した部隊の先制攻撃を加算）", swatchColor: FEATURE_FILL.Hill },
  { symbol: "◆資源", label: "標準資源（7×7等: 先着・安定生産の資金が増える。科学は増えない）", swatchColor: FEATURE_FILL.Resource },
  { symbol: "⚒鉄", label: "鉄（M9 6×6初期資源: 本国接続で徴兵費-2、資金上乗せなし）", swatchColor: FEATURE_FILL.ResourceIron },
  { symbol: "◈鉱石", label: "鉱石（M9 6×6外周資源: 先着科学+2・安定科学+1、資金上乗せなし）", swatchColor: FEATURE_FILL.ResourceOre },
  { symbol: "文明", label: "M9/M10 勢力別特性（軍事: 初期戦闘技術 / 経済: 必要資金-6 / 科学: 中世コスト-4 / 偵察: 初回1歩周囲視界 / 無印）" },
  { symbol: "☆遺跡", label: "遺跡（初めて領有すると探索。既定は部族報酬の3候補から選択。探索済みは「遺跡済」）", swatchColor: FEATURE_FILL.Ruins },
  { symbol: "遺跡済", label: "探索済みの遺跡（もう探索しない）", swatchColor: FEATURE_FILL.RuinsExplored },
  { symbol: "海 〜", label: "海（通常は進入できない。「海へ進入可（航路テスト）」を入れると進入でき、通行2回で航路になる）", swatchColor: FEATURE_FILL.Sea },
  { symbol: "▲山", label: "山（進入できない）", swatchColor: FEATURE_FILL.Mountain },
  { symbol: "[経]", label: "経済施設（収入が増える。複数あれば [経・防] のように並ぶ）" },
  { symbol: "[科]", label: "科学施設（科学が増える）" },
  { symbol: "[防]", label: "防衛施設（ここにいる防衛側の被ダメージを軽減。占領で破壊）" },
  { symbol: "募", label: "徴兵の配置候補マス（「徴兵」で候補が複数のときに枠で強調）" },
  { symbol: "新・行動済", label: "徴兵されたばかりの部隊。この手番は行動できない" },
  { symbol: "★首都A / ★首都B", label: "首都（領有されると決着）" },
  { symbol: "[A]", label: "勢力Aの領有（青、実線の枠。下地の地形色の上に薄い青のティントを重ねる）", swatchColor: OWNER_TINT.A, swatchBorder: COLOR.A },
  { symbol: "[B]", label: "勢力Bの領有（赤、破線の枠。下地の地形色の上に薄い赤のティントを重ねる）", swatchColor: OWNER_TINT.B, swatchBorder: COLOR.B, swatchDashed: true },
  { symbol: "・", label: "領有なし（手番終了時に自軍部隊が滞在していれば領有）" },
  { symbol: "終領→A", label: "手番終了で領有される予定（自軍部隊が滞在中の非自領マス）" },
  { symbol: "通:N", label: "通行回数（N回通った）" },
  { symbol: "道", label: "道路（通行回数が2回に達した陸。太い点線の縁取り）" },
  { symbol: "航路", label: "航路（通行回数が2回に達した海。海は領有されない）" },
  { symbol: "接続", label: "首都と補給接続した自領（太い実線の枠）" },
  { symbol: "◇飛地", label: "補給が届かない自領＝飛び地（細い枠と内側の破線）" },
  { symbol: "★済", label: "今ターン収穫済みの陸マス（先着ボーナスか安定生産を済ませた）" },
  { symbol: "未収", label: "今ターンまだ収穫していない陸マス" },
  { symbol: "回復+1", label: "手番末に自動回復する予定（接続した自領にいる手番側の負傷部隊）" },
  { symbol: "●A0 HP:4 移:3", label: "勢力Aの部隊（青の円）。HPと残り移動力、行動済／未行動" },
  { symbol: "◆B0 HP:4 移:0", label: "勢力Bの部隊（赤の菱形）" },
  { symbol: "歩", label: "選択中の部隊が1歩で動けるマス（緑の枠）" },
  { symbol: "攻(n)", label: "選択中の部隊が攻撃できるマス（橙の太枠）。n は予測先制ダメージ（会心を除く）" },
  { symbol: "射(n)", label: "選択中の部隊が長距離攻撃できる距離2のマス（紫の二重破線枠）。n は予測先制ダメージ。山越し・海越しでも撃て、進入はしない。歩く前の部隊だけ・戦闘技術が必要" },
  { symbol: "[防] 長距離反撃", label: "防衛施設のある目標は、先制で倒せないと長距離反撃を返す（攻撃側の森・防衛施設で軽減）" },
  { symbol: "技術", label: "戦闘・航海・内政・中世。科学を払って解禁（行動枠は使わない）。技術1つにつき VP を得る" },
  { symbol: "追加研究", label: "行動枠1と資金を払って科学を得る（既定: 資金6→科学2、失敗（半減）で1）" },
  { symbol: "航路 通:n", label: "海マスは航海技術または「海へ進入可」で進入でき、通行2回で航路（海上の部隊は〜と重ならない位置に部隊の表示が出る）" },
  { symbol: "科学勝利", label: "中世技術を解禁して達成。既定（M8）ではB手番末に経済勝利とまとめて判定（同時達成時は中世コスト分の科学VPを戻してVP比較）" },
  { symbol: "経済勝利", label: "自力開拓の接続領土8以上かつ所持資金90以上で達成（占領敵地は除外）。B手番末に判定し、A手番末の達成は同ラウンドB手番末までロックイン" },
  { symbol: "航路テスト", label: "ヘッダーの「海へ進入可」で、海マスにも進入して航路を試せる（最初からやり直し）" },
  { symbol: "? 未探索", label: "戦場の霧で見えていないマス（暗色）。地形・施設・領有・通行は一切描かない。1歩外にいる敵部隊だけ重ねて見える", swatchColor: COLOR.fogFill },
  { symbol: "記憶", label: "探索済みで今は視界外のマス（淡色）。最後に見た時点の領有・施設・道を描き、その後の変化は反映しない。地形・特徴ごとに視界内より落ち着いた色で塗る", swatchColor: MEMORY_FEATURE_FILL.Plain },
  { symbol: "攻(?) / 射(?)", label: "視界外（未探索・記憶）にいる敵への攻撃・長距離攻撃。地形や防衛施設による予測ダメージは不明のため数値を出さない" },
  { symbol: "資金 ? / 科学 ?", label: "霧で見えない相手勢力の経済（資金・科学・接続領土・遺跡）。決着後・全公開（God）・霧なしでは数値が出る" },
  { symbol: "カーソル", label: "キーボードカーソル（黒と白の二重枠）。選択中の部隊は黄の太枠" },
]

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const swatch = (entry: LegendEntry): string => {
  if (entry.swatchColor === undefined) return ""
  const border = entry.swatchBorder === undefined ? "" : `;border:3px ${entry.swatchDashed === true ? "dashed" : "solid"} ${entry.swatchBorder}`
  return `<span class="legend-swatch" aria-hidden="true" style="background:${entry.swatchColor}${border}"></span>`
}

const row = (symbol: string, label: string, entry?: LegendEntry): string =>
  `<li>${entry === undefined ? "" : swatch(entry)}<span class="legend-symbol">${escapeHtml(symbol)}</span><span>${escapeHtml(label)}</span></li>`

export function renderLegendHtml(): string {
  const marks = LEGEND_ENTRIES.map((entry) => row(entry.symbol, entry.label, entry)).join("")
  const keys = KEY_GUIDE.map((entry) => row(entry.keys, entry.action)).join("")
  return `<ul class="legend">${marks}</ul><h3>キー操作</h3><ul class="legend">${keys}</ul>`
}

const formatObjectiveHudText = (obj: ObjectiveHudInfo): string => {
  if (!obj.shown) return "非公開（霧）"
  if (!obj.drawn || obj.chosen === null) return "未選択（T3開始時に選択）"
  const status = obj.completed
    ? `達成（+${obj.vpBonusAwarded}VP）`
    : `未達成${obj.progress === null ? "" : `（${obj.progress.detail}）`}`
  const discard = obj.discarded === null ? "" : ` ／ 捨て札: ${obj.discarded.title}`
  return `「${obj.chosen.title}」${status}${discard}`
}

const hudRow = (row: EconomyHudRow, hud: EconomyHud): string => {
  const mark = row.player === "A" ? "●" : "◆"
  const name = formatPlayer(row.player)
  const active = hud.activePlayer === row.player
  const slots = row.remainingSlots !== null && row.maxSlotsThisTurn !== null ? `${row.remainingSlots} / ${row.maxSlotsThisTurn}` : "非公開"
  const techs = row.unlockedTechs.length === 0 ? "なし" : `${row.unlockedTechs.map(formatTechName).join("・")} (${row.unlockedTechs.length})`
  const vpItems: readonly (readonly [string, string])[] =
    row.vp === null
      ? [["VP内訳", "非公開（霧ありの進行中）"]]
      : [
          [hud.final ? "確定VP" : "見込みVP", formatVpBreakdown(row.vp)],
          ["VP内訳", formatVpBreakdownFull(row.vp)],
        ]
  const slotItems: readonly (readonly [string, string])[] = active && !hud.final ? [[row.remainingSlots === null ? "残り行動枠" : "行動枠", slots]] : []
  const pendingItems: readonly (readonly [string, string])[] =
    row.pendingRoundEndVictory === null
      ? []
      : [["判定待ち", formatPendingRoundEndLabel(row.pendingRoundEndVictory, row.progress?.lockedIn)]]
  const econAchievedNote =
    row.progress === null
      ? ""
      : row.progress.lockedIn
        ? "（ロックイン済・B手番末待ち）"
        : row.progress.achieved && hud.roundEndVictory && !hud.final
          ? "（条件達成・B手番末待ち）"
          : row.progress.achieved
            ? "（条件達成）"
            : ""
  const civFlavor = getIslandFlavor(hud.islandId ?? "classic_mediterranean").civilizations[row.civilization]
  const civText =
    hud.islandId === null
      ? (() => {
          const civSpec = getCivilizationSpec(row.civilization as CivilizationId)
          return `${civFlavor.emblem} ${civFlavor.title} / ${civSpec.name}${row.civilization === "none" ? "" : `（${civSpec.shortEffect}）`}`
        })()
      : `${civFlavor.emblem} ${civFlavor.title} / ${civFlavor.tagline}`
  const objectiveItems: readonly (readonly [string, string])[] =
    row.objective === null ? [] : [["お題", formatObjectiveHudText(row.objective)]]
  const items: readonly (readonly [string, string])[] =
    row.shown && row.progress !== null
      ? [
          ["文明", civText],
          ["所持資金", String(row.treasury)],
          ["科学", String(row.science)],
          ["解禁技術", techs],
          ["接続領土", `${row.connectedTiles}マス`],
          ["飛び地", `${row.enclaveTiles}マス`],
          ["施設数", String(row.facilities)],
          ["遺跡探索", String(row.exploredRuins)],
          ["経済勝利", `${formatEconomyProgress(row.progress)}${econAchievedNote}`],
          ...pendingItems,
          ...objectiveItems,
          ["撃破数", String(row.defeatedEnemies)],
          ...slotItems,
          ...vpItems,
        ]
      : [
          ["文明", civText],
          ["所持資金", "?"],
          ["科学", "?"],
          ["解禁技術", techs],
          ["接続領土", "?"],
          ["飛び地", "?"],
          ["施設数", "?"],
          ["遺跡探索", "?"],
          ["経済勝利", "?"],
          ...pendingItems,
          ...objectiveItems,
          ["撃破数", String(row.defeatedEnemies)],
          ...slotItems,
          ...vpItems,
        ]
  const list = items.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join("")
  let progressBars = ""
  if (row.shown && row.progress !== null) {
    const connPct = Math.min(100, Math.round((100 * row.progress.connected) / Math.max(1, row.progress.connectedTarget)))
    const treasPct = Math.min(100, Math.round((100 * row.progress.treasury) / Math.max(1, row.progress.treasuryTarget)))
    const sciVal = row.science ?? 0
    const sciPct = row.unlockedTechs.includes("Medieval") ? 100 : Math.min(100, Math.round((100 * sciVal) / Math.max(1, row.medievalCost)))
    progressBars =
      `<div class="hud-bars">` +
      `<div class="hud-bar-row"><span>開拓 ${row.progress.connected}/${row.progress.connectedTarget}</span><div class="hud-progress"><div class="hud-progress-fill hud-fill-econ" style="width:${connPct}%"></div></div></div>` +
      `<div class="hud-bar-row"><span>国庫 ${row.progress.treasury}/${row.progress.treasuryTarget}</span><div class="hud-progress"><div class="hud-progress-fill hud-fill-gold" style="width:${treasPct}%"></div></div></div>` +
      `<div class="hud-bar-row"><span>中世目安 ${sciVal}/${row.medievalCost}</span><div class="hud-progress"><div class="hud-progress-fill hud-fill-sci" style="width:${sciPct}%"></div></div></div>` +
      `</div>`
  }
  const hiddenNote = row.shown ? "" : '<p class="note hidden-economy">資金 ? / 科学 ? / 連結 ? / 遺跡 ?</p>'
  return `<div class="hud-card" data-player="${row.player}" data-economy-shown="${row.shown}" role="group" aria-label="${escapeHtml(name)}の状況"><h3>${mark}${escapeHtml(name)}</h3>${hiddenNote}${progressBars}<dl>${list}</dl></div>`
}

/** 勢力ごとの所持資金・接続/飛び地・経済勝利進捗・撃破数・VP 内訳のパネル（文字と記号だけで読める）。秘匿された勢力は ? で出す。 */
export function renderEconomyHudHtml(hud: EconomyHud): string {
  const cards = PLAYER_IDS.map((player) => hudRow(hud.rows[player], hud)).join("")
  // 乱数シードは、全公開（God・霧なし・決着後）のときだけ出す。霧ありの進行中は会心の予測に使えるので DOM へ出さない。
  const seedNote = hud.vpShown ? `<p class="note">乱数シード（会心の判定）: ${hud.rows.A.rngSeed}</p>` : ""
  return `<div class="hud">${cards}</div>${seedNote}`
}


/**
 * 遺跡報酬の候補ボタン（M5c-T04）。観測射影の pendingRuinsChoice だけを入力にする。
 * 候補ごとに「報酬名・効果（資金 +N・科学 +N・回復 +N）・選択」を持つ button（data-choice-index）を出す。
 */
export function renderRuinsChoiceOptionsHtml(
  pending: PendingRuinsChoice,
  islandId?: string | null,
  options?: { readonly warPrepBonus?: number; readonly unitIsFullHp?: boolean },
): string {
  const warPrepBonus = options?.warPrepBonus ?? 0
  const unitIsFullHp = options?.unitIsFullHp
  return pending.candidates
    .map((option, index) => {
      const flavor = resolveRuinsFlavor(option.id, islandId)
      const label = formatRuinsOptionLabel(option, islandId)
      const head =
        flavor === undefined
          ? label
          : option.label.includes(".") || option.label === flavor.tribeTitle
            ? `${flavor.emblem} ${flavor.tribeTitle}`
            : `${flavor.emblem} ${flavor.tribeTitle}（${label}）`
      const storyHtml = flavor === undefined ? "" : `<span class="ruins-story">${escapeHtml(flavor.story)}</span>`
      const effectText = formatRuinsOptionEffects(option, warPrepBonus, unitIsFullHp)
      return `<button type="button" class="ruins-card" data-choice-index="${index}" data-reward-id="${escapeHtml(option.id)}"><span class="ruins-head">選択: ${escapeHtml(head)}（${escapeHtml(effectText)}）</span>${storyHtml}</button>`
    })
    .join("")
}

/** お題選択の候補ボタン（M15）。観測射影の pendingObjectiveChoice だけを入力にする。 */
export function renderObjectiveChoiceOptionsHtml(pending: PendingObjectiveChoice): string {
  return pending.candidates
    .map((card, index) => {
      const timing = formatObjectiveTimingLabel(card.timing)
      return (
        `<button type="button" class="ruins-card objective-card" data-choice-index="${index}" data-objective-id="${escapeHtml(card.id)}">` +
        `<span class="ruins-head">選択: ${escapeHtml(card.title)}（+${card.vpBonus} VP ／ ${escapeHtml(timing)}）</span>` +
        `<span class="ruins-story">${escapeHtml(card.summary)}</span>` +
        `</button>`
      )
    })
    .join("")
}

/** 盤面左上の自軍お題ピル表示（M15）。観測射影の ownObjective のみを使う。 */
export function renderObjectiveBadgeHtml(app: AppState): { readonly pill: string; readonly detailHtml: string } | null {
  if (!app.game.config.objectivesEnabled) return null
  const obs = observeApp(app)
  const obj = obs.ownObjective
  if (obj === null || obj === undefined) return null
  if (!obj.drawn || obj.chosen === null) {
    return {
      pill: `お題: T${app.game.config.objectiveDrawTurn}選択`,
      detailHtml: `<p>ターン${app.game.config.objectiveDrawTurn}の開始時に${app.game.config.objectiveCandidateCount}枚から1枚を選びます（達成で +${app.game.config.objectiveVpBonus} VP）。</p>`,
    }
  }
  const statusText = obj.completed
    ? `達成 +${obj.vpBonusAwarded}VP`
    : (obj.progress?.detail ?? "進行中")
  const timing = formatObjectiveTimingLabel(obj.chosen.timing)
  const discardLine =
    obj.discarded === null
      ? ""
      : `<p class="note">捨てたお題（自分のみ表示）: ${escapeHtml(obj.discarded.title)}（${escapeHtml(obj.discarded.summary)}）</p>`
  return {
    pill: `お題: ${obj.chosen.title}（${statusText}）`,
    detailHtml:
      `<p><strong>${escapeHtml(obj.chosen.title)}</strong>（+${obj.chosen.vpBonus} VP ／ ${escapeHtml(timing)}）</p>` +
      `<p>${escapeHtml(obj.chosen.summary)}</p>` +
      `<p>状態: ${escapeHtml(obj.completed ? `達成済み（ターン${obj.completedTurn ?? "?"}確定、+${obj.vpBonusAwarded}VP）` : (obj.progress?.detail ?? "進行中"))}</p>` +
      discardLine,
  }
}

/** 簡易ルールガイドモーダル内のHTML（純粋文字列生成）。 */
export function renderRuleGuideHtml(sections: readonly { readonly badge: string; readonly title: string; readonly items: readonly string[] }[] = RULE_GUIDE_SECTIONS): string {
  return sections.map(
    (sec) =>
      `<article class="guide-card"><h3><span class="guide-badge">${escapeHtml(sec.badge)}</span>${escapeHtml(sec.title)}</h3><ul>${sec.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></article>`,
  ).join("")
}

/** 勝敗リザルトモーダル用の両勢力スコア表HTML（EconomyHud の観測結果だけを入力にする）。 */
export function renderResultScoresHtml(hud: EconomyHud): string {
  const cards = PLAYER_IDS.map((player) => {
    const r = hud.rows[player]
    const flavor = getIslandFlavor(hud.islandId ?? "classic_mediterranean").civilizations[r.civilization]
    const civLabel = `${flavor.emblem} ${flavor.title}`
    const vpTotal = r.vp === null ? "-" : String(r.vp.total)
    const techs = r.unlockedTechs.length === 0 ? "なし" : r.unlockedTechs.map(formatTechName).join("・")
    const rows: readonly (readonly [string, string])[] = [
      ["総合VP", vpTotal],
      ...(r.vp === null || r.vp.objectives === undefined ? [] : ([["お題VP", `+${r.vp.objectives}`]] as const)),
      ...(r.objective !== null && r.objective.shown && r.objective.chosen !== null
        ? ([["お題", `${r.objective.chosen.title}（${r.objective.completed ? `達成 +${r.objective.vpBonusAwarded}VP` : "未達成"}）`]] as const)
        : []),
      ...(r.vp === null ? [] : ([["VP内訳", formatVpBreakdown(r.vp)]] as const)),
      ["接続 / 飛地", `${r.connectedTiles ?? "?"} / ${r.enclaveTiles ?? "?"}`],
      ["自力開拓", r.progress === null ? "?" : `${r.progress.connected} / ${r.progress.connectedTarget}`],
      ["所持資金", r.treasury === null ? "?" : String(r.treasury)],
      ["科学", r.science === null ? "?" : String(r.science)],
      ["解禁技術", techs],
      ["施設 / 遺跡 / 撃破", `${r.facilities ?? "?"} / ${r.exploredRuins ?? "?"} / ${r.defeatedEnemies}`],
    ]
    return (
      `<div class="result-card" data-player="${player}">` +
      `<h3>${player === "A" ? "●" : "◆"} 勢力${player}：${escapeHtml(civLabel)}</h3>` +
      `<dl>${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join("")}</dl>` +
      `</div>`
    )
  }).join("")
  return `<div class="result-grid">${cards}</div>`
}

// ---- M14-WP6: 盤面主役UXの UI HTML（コンテキスト・ドック／ゴール・ストリップ／紋章チップ）。観測射影と公開 Ruleset だけを入力にする純粋関数。 ----

const FACILITY_ORDER: readonly FacilityType[] = FACILITY_TYPES
const pct = (value: number, target: number): number => (target <= 0 ? 100 : Math.max(0, Math.min(100, Math.round((value / target) * 100))))

/**
 * 勝利軸メーター1本。値/上限・補足・バー。相手（B色）の進み具合は、公開観測から確定できるときだけバー上の細い縦線で示す
 * （opponent が null なら線を出さない。霧で秘匿された値・分母不明のときに相手線を出さない）。
 */
function meterHtml(kind: string, label: string, value: number, target: number, suffix: string, note: string, opponent: number | null): string {
  const percent = pct(value, target)
  const tick =
    opponent === null || opponent <= 0 ? "" : `<i class="goal-opp" data-opp-value="${opponent}" style="left:${pct(opponent, target)}%" title="相手の進捗 ${opponent}/${target}"></i>`
  return (
    `<div class="goal-item" data-goal="${kind}" data-goal-done="${value >= target}">` +
    `<span class="goal-label">${escapeHtml(label)}</span>` +
    `<span class="goal-note">${escapeHtml(note)}</span>` +
    `<span class="goal-value">${value}/${target}${suffix}</span>` +
    `<div class="goal-meter" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${value}"><span style="width:${percent}%"></span>${tick}</div>` +
    `</div>`
  )
}

/**
 * ゴール・ストリップ: 開拓接続 x/target（A のロックイン時は🔒）・国庫 treasury/target・技術 techs/req（終端解禁時は🌟）のミニ進捗メーター。
 * 自軍（God は手番側）の進捗だけを出す。霧で秘匿された値（経済が非公開）は出さない。相手の進捗線は EconomyHud（観測射影由来）が公開している値だけから描く。
 */
export function renderGoalStripHtml(app: AppState): string {
  const viewer = effectiveViewer(app)
  const player: PlayerId = viewer === "God" ? app.game.activePlayer : viewer
  const rival: PlayerId = player === "A" ? "B" : "A"
  const hud = buildEconomyHud(app.game, viewer)
  const row = hud.rows[player]
  const rivalRow = hud.rows[rival]
  const flavor = getIslandFlavor(app.islandId ?? "classic_mediterranean")
  const items: string[] = []
  if (row.progress !== null) {
    const p = row.progress
    const q = rivalRow.shown ? rivalRow.progress : null
    items.push(meterHtml("connected", "開拓接続", p.connected, p.connectedTarget, p.lockedIn ? "🔒" : "", p.lockedIn ? "ロックイン" : "経済", q === null ? null : q.connected))
    items.push(meterHtml("treasury", "国庫", p.treasury, p.treasuryTarget, "", "経済", q === null ? null : q.treasury))
  }
  const owned = row.unlockedTechs.filter((t) => t !== "Medieval").length
  const required = app.game.config.medievalRequiredTechs
  const terminal = row.unlockedTechs.includes("Medieval")
  const rivalTechs = rivalRow.unlockedTechs.filter((t) => t !== "Medieval").length
  items.push(meterHtml("tech", `技術（${flavor.techLabels.Medieval.title}）`, owned, required, terminal ? "🌟" : "", terminal ? "終端解禁" : "科学", rivalTechs))
  return `<div class="goal-strip" data-player="${player}" data-island="${app.islandId ?? "none"}">${items.join("")}</div>`
}

/**
 * 紋章チップ: 自軍の永続紋章と、公開済みの相手紋章。霧ありの進行中に秘匿されている相手の紋章は一切出さない
 * （PlayerObservation.opponentEmblems が null のとき）。
 */
export function renderEmblemsHtml(app: AppState): string {
  const obs = observeApp(app)
  const flavor = getIslandFlavor(app.islandId ?? "classic_mediterranean")
  const chip = (emblemId: string, side: "own" | "opponent"): string => {
    const label = flavor.emblems[emblemId]
    const text = label === undefined ? emblemId : `${label.emblem} ${label.title}`
    const desc = label?.desc ?? ""
    return `<span class="emblem-chip" data-emblem="${escapeHtml(emblemId)}" data-side="${side}" title="${escapeHtml(desc)}">${escapeHtml(text)}</span>`
  }
  const own = obs.ownEmblems.map((e) => chip(e.emblemId, "own"))
  const opponent = obs.opponentEmblems === null ? [] : obs.opponentEmblems.map((e) => chip(e.emblemId, "opponent"))
  if (own.length + opponent.length === 0) return ""
  return `<div class="emblem-chips">${own.join("")}${opponent.join("")}</div>`
}

function breakdownHtml(title: string, entries: readonly BreakdownEntry[], islandId: string | null): string {
  if (entries.length === 0) return ""
  return `<div class="breakdown"><strong>${escapeHtml(title)}</strong><ul>${formatBreakdownLines(entries, islandId)
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join("")}</ul></div>`
}

function predictionHtml(prediction: CombatPredictionView, islandId: string | null): string {
  const kind = prediction.kind === "melee" ? "近接" : "長距離"
  if (prediction.firstStrikeUncertain) {
    return (
      `<div class="prediction" data-kind="${prediction.kind}" data-uncertain="true">` +
      `<p><strong>${kind}</strong> 予測先制ダメージ ? / 反撃 ?</p>` +
      `<p class="uncertain">？ 観測できない効果で結果が変わる可能性があるため、確定値を表示しません。</p>` +
      `</div>`
    )
  }
  const first = prediction.defenderKilled ? "撃破できる見込み" : `先制ダメージ ${prediction.firstStrike}`
  const counter = prediction.counterUncertain ? "反撃 ?" : prediction.counter === null ? "反撃なし" : `反撃 ${prediction.counter}`
  const hidden = prediction.hasHiddenUncertainty ? `<p class="uncertain">？ 観測できない効果で反撃結果が変わる可能性があります。</p>` : ""
  return (
    `<div class="prediction" data-kind="${prediction.kind}" data-uncertain="${prediction.hasHiddenUncertainty}">` +
    `<p><strong>${kind}</strong> ${first} / ${counter}</p>${hidden}` +
    breakdownHtml("先制の内訳", prediction.breakdown, islandId) +
    (prediction.counterUncertain || prediction.counterBreakdown === undefined ? "" : breakdownHtml("反撃の内訳", prediction.counterBreakdown, islandId)) +
    `</div>`
  )
}

/**
 * コンテキスト・ドック: 選択ユニット（HP/移動力/移動先/攻撃先/キーワード能力・紋章チップ）または選択（カーソル）タイル（地形・特徴・資源効果・
 * 施設・道路・補給・獲得予定）、対象敵のホバー/選択時の戦闘予測内訳（BreakdownEntry[]）、[経済][科学][防衛]の建設ボタン（実効コスト付き）、選択解除。
 * 入力は観測射影・公開 Ruleset・自軍部隊の情報だけ。読み取り専用の視点では操作ボタンを出さない。
 */
export function renderContextDockHtml(app: AppState): string {
  const { game } = app
  const viewer = effectiveViewer(app)
  const obs = observeApp(app)
  const flavor = getIslandFlavor(app.islandId ?? "classic_mediterranean")
  const readOnly = isReadOnlyView(app)
  const actions = availableActions(app)
  const selected = app.selectedUnitId !== null && Object.hasOwn(obs.units, app.selectedUnitId) && !readOnly ? app.selectedUnitId : null
  const parts: string[] = []

  if (selected !== null) {
    const unit = game.units[selected]
    const observedUnit = obs.units[selected]
    const view = buildBoardView(app)
    const maxHp = Math.max(1, game.config.initialHp)
    parts.push(
      `<div class="dock-unit" data-unit="${selected}"><strong>${unit.owner === "A" ? "●" : "◆"}${selected}</strong> ` +
        `<span>HP ${observedUnit.hp}/${maxHp}</span> <span>移動力 ${unit.mp}</span> <span>${unit.newlyRecruited ? "徴兵直後" : unit.actedThisTurn ? "行動済" : "未行動"}</span></div>`,
    )
    const chips: string[] = []
    const archetype = game.rulesetDef === undefined ? undefined : game.rulesetDef.unitArchetypes[unit.archetypeId ?? "default"]
    for (const effect of archetype?.effects ?? []) {
      const text = formatKeywordAbility(effect)
      if (text !== null) chips.push(`<span class="keyword-chip">${escapeHtml(text)}</span>`)
    }
    const civ = game.civilizationIds?.[unit.owner]
    for (const effect of (civ === undefined ? undefined : game.rulesetDef?.civilizations[civ])?.effects ?? []) {
      const text = formatKeywordAbility(effect)
      if (text !== null) chips.push(`<span class="keyword-chip" data-source="civ">${escapeHtml(text)}</span>`)
    }
    for (const abilityId of game.playerAbilities?.[unit.owner] ?? []) {
      const ability = CIV_ABILITY_BY_ID[abilityId]
      if (ability !== undefined) {
        chips.push(`<span class="keyword-chip" data-source="ability">${escapeHtml(`${ability.emblem}${ability.name}`)}</span>`)
      }
    }
    if ((observedUnit.warPrepBonus ?? 0) > 0) {
      chips.push(`<span class="keyword-chip" data-source="war-prep">⚔戦支度+${observedUnit.warPrepBonus}</span>`)
    }
    for (const emblem of obs.ownEmblems) {
      const label = flavor.emblems[emblem.emblemId]
      chips.push(`<span class="emblem-chip" data-emblem="${escapeHtml(emblem.emblemId)}">${escapeHtml(label === undefined ? emblem.emblemId : `${label.emblem} ${label.title}`)}</span>`)
    }
    if (chips.length > 0) parts.push(`<div class="dock-chips">${chips.join("")}</div>`)
    const list = (tiles: readonly TileId[]): string => (tiles.length === 0 ? "なし" : tiles.map((t) => `#${t}`).join(" "))
    parts.push(
      `<p class="dock-targets">移動先: ${list(view.moves)} ｜ 攻撃先: ${list(view.attacks)} ｜ 射撃先: ${list(view.rangedTargets)}</p>`,
    )
    // 対象敵（カーソル or 選択中）の戦闘予測内訳。
    const target = [app.cursorTile].find((t) => view.attacks.includes(t) || view.rangedTargets.includes(t))
    if (target !== undefined) {
      const prediction = predictSelectionCombat(app, target)
      parts.push(
        prediction === null
          ? `<p class="dock-prediction" data-target="${target}">#${target}: 視界外のため予測は不明（攻(?)・射(?)）</p>`
          : `<div class="dock-prediction" data-target="${target}"><span>対象 #${target}</span>${predictionHtml(prediction, app.islandId)}</div>`,
      )
    }
  } else {
    // 選択タイル（カーソル位置）の説明。観測射影から読む。
    const tile = obs.tiles[app.cursorTile]
    if (tile !== undefined) {
      const snapshot = tile.snapshot
      const rows: string[] = [`<strong>#${tile.id}</strong>`]
      if (tile.visibility === "Unexplored") rows.push("未探索（視界外）")
      else {
        const terrain = tile.terrain ?? "Land"
        const feature = tile.feature ?? "Plain"
        rows.push(escapeHtml(terrain === "Land" ? flavor.featureLabels[feature === "Ruins" && snapshot?.ruinsExplored === true ? "RuinsExplored" : feature].name : flavor.terrainLabels[terrain].name))
        if (tile.capitalOf !== null) rows.push(`勢力${tile.capitalOf}の首都`)
        const slot = observedResourceSlotIdOf(tile)
        if (slot !== null) rows.push(escapeHtml(`${formatResourceSlotName(app.islandId, slot)}: ${formatResourceSlotDesc(app.islandId, slot)}`))
        const facilities = snapshot === null ? [] : FACILITY_ORDER.filter((f) => snapshot.facilities.includes(f))
        if (facilities.length > 0) rows.push(`施設: ${facilities.map((f) => escapeHtml(flavor.facilityLabels[f].title)).join("・")}`)
        rows.push(snapshot?.owner === null || snapshot === null ? "領有なし" : `勢力${snapshot.owner}の領有`)
        if (snapshot !== null) rows.push(snapshot.hasRoad ? "道路あり" : `通行${snapshot.traffic}回`)
        if (tile.visibility === "Visible" && snapshot?.owner !== null && snapshot !== null) {
          const economy = obs.economy[snapshot.owner]
          if (economy.shown && terrain === "Land") rows.push(economy.connectedTiles.includes(tile.id) ? "本国接続" : "飛び地")
        }
        const standing = Object.values(obs.units).find((u) => u.pos === tile.id)
        if (standing !== undefined && !readOnly && standing.owner === game.activePlayer && terrain === "Land" && snapshot?.owner !== game.activePlayer && tile.visibility === "Visible") {
          rows.push("手番終了時に領有予定")
        }
      }
      parts.push(`<p class="dock-tile" data-tile="${tile.id}">${rows.join(" ｜ ")}</p>`)
    }
  }

  if (!readOnly && game.status === "Playing") {
    const buttons = FACILITY_ORDER.map((f) => {
      const label = flavor.facilityLabels[f]
      const short = f === "Economic" ? "経済" : f === "Science" ? "科学" : "防衛"
      return (
        `<button type="button" class="dock-build" data-action="build" data-facility="${f}" title="${escapeHtml(label.title)}: ${escapeHtml(label.tacticalNote)}"${actions.canBuild[f] ? "" : " disabled"}>` +
        `[${short}] ${actions.facilityCosts[f]}</button>`
      )
    }).join("")
    parts.push(`<div class="dock-actions">${buttons}<button type="button" class="dock-deselect" data-action="deselect"${actions.deselect ? "" : " disabled"}>選択解除</button></div>`)
  }
  return `<div class="context-dock" data-viewer="${viewer}" data-selected="${selected ?? ""}" data-island="${app.islandId ?? "none"}">${parts.join("")}</div>`
}
