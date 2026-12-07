// 盤面を SVG の文字列にする（仮アート：色＋形/記号）。DOM に触れないので、単体テストで内容を確かめられる。
// 描画位置は MapGraph.layoutMeta だけから決める（pointy-top ヘクス）。エンジンのロジックは参照しない。
import { getAvailableAttacks, getAvailableMoves, getAvailableRangedTargets, getAvailableRecruitTiles, getCivilizationSpec, hasTech } from "../core/engine.ts"
import type { EngineState } from "../core/engine.ts"
import type { MapGraph } from "../core/map-graph.ts"
import { projectObservation } from "../core/observation.ts"
import type { ObservationViewer, ObservedUnit, PlayerObservation } from "../core/observation.ts"
import type { FacilityType, LandFeature, PendingRuinsChoice, PlayerId, TileId, UnitId } from "../core/types.ts"
import { FACILITY_TYPES, PLAYER_IDS } from "../core/types.ts"
import { evaluateCapitalFall } from "../core/victory.ts"
import { DEFAULT_BOARD_ZOOM, effectiveViewer, isReadOnlyView } from "./controller.ts"
import type { AppState, BoardZoom, EconomyHud, EconomyHudRow } from "./controller.ts"
import {
  KEY_GUIDE,
  formatEconomyProgress,
  formatPendingRoundEndLabel,
  formatPlayer,
  formatResourceVariantName,
  formatResourceVariantSvgLabel,
  formatRuinsOptionEffects,
  formatTechName,
  formatVpBreakdown,
  formatVpBreakdownFull,
} from "./messages.ts"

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

/** 視界内（Visible）のベース塗り。特徴・地形ごとに色を分け、領有はティントと枠で重ねる（M6a-01）。 */
export const FEATURE_FILL: Readonly<Record<FillKind, string>> = {
  Plain: "#d9f0b8",
  Forest: "#8fd19e",
  Hill: "#deb887",
  Resource: "#f4e285",
  ResourceIron: "#c7d6e3",
  ResourceOre: "#c7d2fe",
  Ruins: "#dfd3f2",
  RuinsExplored: "#dcd8cc",
  Sea: "#bae6fd",
  Mountain: "#cbd5e1",
}

/** 探索済み（記憶）の陸の特徴の塗り。視界内より明度・彩度を落とし、霧（fogFill）とも分ける。 */
export const MEMORY_FEATURE_FILL: Readonly<Record<LandFeature | "ResourceIron" | "ResourceOre" | "RuinsExplored", string>> = {
  Plain: "#d2dec1",
  Forest: "#9abaa2",
  Hill: "#c9b194",
  Resource: "#e3dcb6",
  ResourceIron: "#cbd3db",
  ResourceOre: "#cdd3ec",
  Ruins: "#d9d3e3",
  RuinsExplored: "#d6d4cd",
}

/** 探索済み（記憶）の海・山の塗り。 */
export const MEMORY_TERRAIN_FILL: Readonly<Record<"Sea" | "Mountain", string>> = { Sea: "#d3dfe6", Mountain: "#cfd2d6" }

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
  /** 盤面の縮尺（M6b）。省略時は既定の 100%。 */
  readonly zoom?: BoardZoom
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
  }
}

/**
 * 攻撃の予測先制ダメージ（会心を含まない通常値）。表示だけに使い、実際の結果はエンジンが決める。
 * 式はエンジンの先制ダメージと同じ: 攻撃力＋丘（動かず滞在）−森−防衛施設、最低1。
 */
export function predictFirstStrikeDamage(game: EngineState, attackerId: UnitId, targetTile: TileId): number {
  const { config } = game
  const { graph } = game.board
  const attacker = game.units[attackerId]
  const hill = attacker.pos === attacker.stationedAtTurnStart && graph.getLandFeature(attacker.pos) === "Hill" ? config.hillAttackBonus : 0
  const forest = graph.getTerrain(targetTile) === "Land" && graph.getLandFeature(targetTile) === "Forest" ? config.forestDefenseReduction : 0
  const defense = game.tiles[targetTile]?.facilities.includes("Defense") === true ? config.defenseFacilityReduction : 0
  return Math.max(1, config.attackPower + hill - forest - defense)
}

/**
 * 長距離攻撃の予測先制ダメージ（会心なし）。表示だけに使い、実際の結果はエンジンが決める。
 * 式: 射撃力＋丘（動かず滞在）−目標の森−目標の防衛施設、最低1。
 */
export function predictRangedDamage(game: EngineState, attackerId: UnitId, targetTile: TileId): number {
  const { config } = game
  const { graph } = game.board
  const attacker = game.units[attackerId]
  const hill = attacker.pos === attacker.stationedAtTurnStart && graph.getLandFeature(attacker.pos) === "Hill" ? config.hillAttackBonus : 0
  const forest = graph.getTerrain(targetTile) === "Land" && graph.getLandFeature(targetTile) === "Forest" ? config.forestDefenseReduction : 0
  const defense = game.tiles[targetTile]?.facilities.includes("Defense") === true ? config.defenseFacilityReduction : 0
  return Math.max(1, config.rangedAttackPower + hill - forest - defense)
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
}

function text(x: number, y: number, size: number, content: string, style: TextStyle = {}): string {
  const weight = style.bold === true ? ' font-weight="bold"' : ""
  return `<text x="${fmt(x)}" y="${fmt(y)}" font-size="${size}" text-anchor="middle" fill="${style.fill ?? COLOR.text}"${weight}>${content}</text>`
}

function ring(shape: TileShape, inset: number, stroke: string, width: number, dash = ""): string {
  const extra = dash === "" ? "" : ` stroke-dasharray="${dash}"`
  return `<polygon points="${buildHexPolygonPoints(shape.cx, shape.cy, shape.radius - inset)}" fill="none" stroke="${stroke}" stroke-width="${width}"${extra}/>`
}

interface RenderContext {
  /** 手番終了で首都陥落が成立する（このとき生産・回復は行われない）。 */
  readonly capitalFallPending: boolean
  /** 勢力ごとの補給接続マス。経済が公開されていない勢力は null（接続状態を描かない）。 */
  readonly connected: Readonly<Record<PlayerId, ReadonlySet<TileId> | null>>
  /** マスごとの観測できる部隊。 */
  readonly unitAt: ReadonlyMap<TileId, ObservedUnit>
}

/** 手番終了の ①領有確定 → ③首都陥落 が成立する見込みか（resolver.ts の順序と一致させる）。手番側の視点の予定表示にだけ使う。 */
function isCapitalFallPending(game: EngineState): boolean {
  if (game.status !== "Playing") return false
  const owners = new Map<TileId, PlayerId | null>()
  for (const id of game.board.graph.tileIds) owners.set(id, game.tiles[id]?.owner ?? null)
  for (const unit of Object.values(game.units)) {
    if (unit.owner === game.activePlayer && unit.hp > 0 && game.board.graph.getTerrain(unit.pos) === "Land") owners.set(unit.pos, unit.owner)
  }
  const tiles = Object.fromEntries([...owners].map(([id, owner]) => [id, { owner }])) as unknown as Parameters<typeof evaluateCapitalFall>[0]
  return evaluateCapitalFall(tiles, game.board.capitals).status === "Finished"
}

/** 部隊のマーカーと文言。移動力・行動済みは自軍（または God）の部隊だけ。敵部隊は HP と徴兵直後だけ。 */
function renderUnitMarker(view: BoardView, unit: ObservedUnit, cx: number, cy: number, playing: boolean, seen: boolean): string[] {
  const { game } = view
  const parts: string[] = []
  const isA = unit.owner === "A"
  const color = isA ? COLOR.A : COLOR.B
  const mark = isA ? "●" : "◆"
  const ux = cx - 50
  const uy = cy + 31
  const seenAttr = seen ? ' data-unit-seen="true"' : ""
  parts.push(
    isA
      ? `<circle data-unit="${unit.id}"${seenAttr} cx="${fmt(ux)}" cy="${fmt(uy)}" r="6" fill="${color}"/>`
      : `<polygon data-unit="${unit.id}"${seenAttr} points="${fmt(ux)},${fmt(uy - 8)} ${fmt(ux + 7)},${fmt(uy)} ${fmt(ux)},${fmt(uy + 8)} ${fmt(ux - 7)},${fmt(uy)}" fill="${color}"/>`,
  )
  const own = view.viewer === "God" || unit.owner === view.viewer
  const detail = own ? game.units[unit.id] : undefined
  const label = detail === undefined ? `${mark}${unit.id} HP:${unit.hp}` : `${mark}${unit.id} HP:${unit.hp} 移:${detail.mp}`
  parts.push(text(cx + 14, uy + 4, 12, label, { bold: true, fill: color }))
  // 視界外の敵の徴兵直後フラグは観測射影で null（M5a-T04-fix1 S01）。真のときだけ出す。
  if (unit.newlyRecruited === true) parts.push(text(cx, uy + 22, 12, "新・行動済", { bold: true, fill: color }))
  else if (detail !== undefined && playing && unit.owner === game.activePlayer) {
    parts.push(text(cx, uy + 22, 12, detail.actedThisTurn ? "行動済" : "未行動", { fill: color }))
  }
  return parts
}

/** 操作ハイライト（歩・攻・射・募・選択・カーソル）。非 Visible の標的は予測を出さず ? にする。 */
function renderMarks(shape: TileShape, view: BoardView, flags: { canMove: boolean; canAttack: boolean; canRanged: boolean; predictable: boolean; recruitCandidate: boolean; selected: boolean; isCursor: boolean }): { parts: string[]; predicted: number; predictedRanged: number } {
  const { game } = view
  const { id, cx, cy } = shape
  const selectedUnit = view.selectedUnitId === null ? undefined : game.units[view.selectedUnitId]
  const parts: string[] = []
  if (flags.canMove) parts.push(ring(shape, 6, COLOR.move, 3.5), text(cx + 38, cy - 37, 12, "歩", { bold: true, fill: COLOR.move }))
  const known = flags.predictable && selectedUnit !== undefined
  const predicted = flags.canAttack && known ? predictFirstStrikeDamage(game, selectedUnit.id, id) : 0
  if (flags.canAttack) parts.push(ring(shape, 5, COLOR.attack, 6), text(cx + 38, cy - 37, 12, known ? `攻(${predicted})` : "攻(?)", { bold: true, fill: COLOR.attack }))
  const predictedRanged = flags.canRanged && known ? predictRangedDamage(game, selectedUnit.id, id) : 0
  // 長距離は紫の二重の破線枠と「射(n)」。近接の「攻(n)」と同じ位置に置く（同じマスには両立しない）。
  if (flags.canRanged) parts.push(ring(shape, 8, COLOR.ranged, 4, "10 4"), ring(shape, 15, COLOR.ranged, 2, "4 3"), text(cx + 38, cy - 37, 12, known ? `射(${predictedRanged})` : "射(?)", { bold: true, fill: COLOR.ranged }))
  if (flags.recruitCandidate) parts.push(ring(shape, 11, COLOR.select, 4, "6 3"), text(cx, cy - 37, 12, "募", { bold: true, fill: COLOR.select }))
  if (flags.selected) parts.push(ring(shape, -2, COLOR.select, 6))
  if (flags.isCursor) parts.push(ring(shape, 0, COLOR.cursor, 3), ring(shape, 5, "#ffffff", 2), text(cx - 40, cy - 37, 12, "カーソル", { bold: true }))
  return { parts, predicted, predictedRanged }
}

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
  const marks = renderMarks(shape, view, { canMove, canAttack, canRanged, predictable: visible, recruitCandidate, selected, isCursor })
  const seen = unit !== undefined && unit.owner !== (view.viewer === "God" ? game.activePlayer : view.viewer)

  // ---- 未探索: 暗い霧。地形・特徴・道・施設・領有は一切描かない。1歩外の敵部隊だけ重ねる。 ----
  if (unexplored) {
    const parts: string[] = [
      `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="${COLOR.fogFill}" stroke="${COLOR.fogStroke}" stroke-width="1.5"/>`,
      ...marks.parts,
      text(cx, cy - 54, 11, `#${id} 未探索`, { bold: true, fill: COLOR.fogText }),
      text(cx, cy - 12, 28, "?", { bold: true, fill: COLOR.fogText }),
    ]
    if (unit !== undefined) parts.push(...renderUnitMarker(view, unit, cx, cy, playing, true))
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
    return `<g ${attrs.join(" ")}>${parts.join("")}</g>`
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
  const resourceVariant = isLand && feature === "Resource" ? game.config.resourceVariants[id] : undefined
  const resourceFillKind: FillKind =
    resourceVariant?.startsWith("iron_") ? "ResourceIron" : resourceVariant?.startsWith("ore") ? "ResourceOre" : feature
  const fillKind: FillKind = isLand ? (feature === "Ruins" && ruinsExplored ? "RuinsExplored" : resourceFillKind) : tileTerrain === "Sea" ? "Sea" : "Mountain"
  const fill = !memory ? FEATURE_FILL[fillKind] : fillKind === "Sea" || fillKind === "Mountain" ? MEMORY_TERRAIN_FILL[fillKind] : MEMORY_FEATURE_FILL[fillKind]
  const stroke = owner === "A" ? COLOR.A : owner === "B" ? COLOR.B : COLOR.neutralStroke
  const strokeWidth = owner === null ? 1.5 : supply === "enclave" ? 3 : memory ? 3 : supply === null ? 4 : 5
  const dash = owner === "B" ? ' stroke-dasharray="9 5"' : ""
  const parts: string[] = [
    `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}/>`,
  ]
  // 領有は下地の特徴色を潰さず、内側の薄い勢力ティントと外周の太枠（A 実線・B 破線）で示す。
  if (owner !== null) {
    parts.push(`<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius - 3)}" fill="${OWNER_TINT[owner]}" fill-opacity="${memory ? TINT_OPACITY.memory : TINT_OPACITY.visible}" stroke="none"/>`)
  }
  // 道路は太線の縁取りでも示す（色に頼らない）。飛び地は内側の破線の縁取りで接続と区別する。
  if (hasRoad) parts.push(ring(shape, 9, COLOR.text, 3, "2 3"))
  if (supply === "enclave") parts.push(ring(shape, 15, stroke, 2.5, "3 4"))
  parts.push(...marks.parts)

  // 1行目: マス番号と地形名（記号と文字の両方）。
  const symbol = capital !== undefined ? "★" : tileTerrain === "Sea" ? "〜" : tileTerrain === "Mountain" ? "▲" : ""
  const featureLabel =
    feature === "Ruins" && ruinsExplored
      ? "遺跡済"
      : resourceVariant !== undefined
        ? formatResourceVariantSvgLabel(resourceVariant)
        : FEATURE_LABEL[feature]
  const terrainName =
    capital !== undefined ? `★首都${capital}` : tileTerrain === "Mountain" ? "▲山" : isLand ? featureLabel : TERRAIN_NAME[tileTerrain]
  const labelFill = memory ? COLOR.memoryText : COLOR.text
  parts.push(text(cx, cy - 54, 11, `#${id} ${terrainName}`, { bold: true, fill: labelFill }))
  if (tileTerrain === "Sea") {
    // 2行目（陸の領有ラベルと同じ cy-19）に海の記号、3行目（cy-1）は「記憶」、4行目（cy+17）は航路（M5b-T02-fix1 S01）。
    parts.push(text(cx, cy - 19, 18, symbol, { fill: labelFill }))
    if (hasRoad) parts.push(text(cx, cy + 17, 12, `航路 通:${traffic}`, { bold: true, fill: labelFill }))
  }
  if (isLand) {
    // 2行目: 領有ラベル・通行回数・道。
    const ownerLabel = owner === null ? "・" : `[${owner}]`
    parts.push(text(cx, cy - 19, 12, `${ownerLabel} 通:${traffic}${hasRoad ? " 道" : ""}`, { fill: labelFill }))
    // 3行目: 視界内は接続/飛び地と収穫状況、記憶のマスは「記憶」の印（色に頼らず記号と文字で）。
    if (memory) {
      parts.push(text(cx, cy - 1, 12, "記憶", { bold: true, fill: COLOR.memoryText }))
    } else {
      const supplyLabel = supply === "connected" ? "接続" : supply === "enclave" ? "◇飛地" : ""
      const harvestLabel = harvested ? "★済" : "未収"
      parts.push(text(cx, cy - 1, 12, `${supplyLabel}${supplyLabel === "" ? "" : " "}${harvestLabel}`, { bold: true, fill: supply === null ? COLOR.text : stroke }))
    }
    // 4行目: 施設バッジ（左）と、手番終了での領有予定または自動回復予定（右）。片方だけなら中央に置く。
    const note = planned ? { label: `終領→${game.activePlayer}`, fill: COLOR[game.activePlayer] } : healAmount > 0 ? { label: `回復+${healAmount}`, fill: COLOR.move } : null
    const badge = facilities.length === 0 ? "" : `[${facilities.map((f) => FACILITY_SHORT[f]).join("・")}]`
    const both = badge !== "" && note !== null
    if (badge !== "") parts.push(text(both ? cx - 30 : cx, cy + 17, 12, badge, { bold: true, fill: labelFill }))
    if (note !== null) parts.push(text(both ? cx + 38 : cx, cy + 17, 12, note.label, { bold: true, fill: note.fill }))
  } else if (memory) {
    // 海・山の「記憶」も陸と同じ3行目に置き、海の記号（2行目）と重ねない（M5b-T02-fix1 S01）。
    parts.push(text(cx, cy - 1, 12, "記憶", { bold: true, fill: COLOR.memoryText }))
  }
  if (unit !== undefined) parts.push(...renderUnitMarker(view, unit, cx, cy, playing, seen))

  const unknownPreview = "視界外のためダメージは不明"
  const rangedCounter = visible && canRanged && snapshot?.facilities.includes("Defense") === true
  const aria = [
    `マス${id}`,
    ...(memory ? ["探索済み（記憶・視界外）"] : []),
    capital !== undefined ? `${capital}の首都` : TERRAIN_NAME[tileTerrain],
    ...(isLand && feature !== "Plain"
      ? [feature === "Ruins" && ruinsExplored ? "遺跡（探索済み）" : resourceVariant !== undefined ? `資源:${formatResourceVariantName(resourceVariant)}` : FEATURE_NAME[feature]]
      : []),
    ...(facilities.length > 0 ? [`施設:${facilities.map((f) => FACILITY_NAME[f]).join("・")}`] : []),
    owner === null ? "領有なし" : `勢力${owner}の領有`,
    ...(supply === "connected" ? ["接続領土"] : supply === "enclave" ? ["飛び地（補給が届いていない）"] : []),
    ...(isLand ? [`通行${traffic}回`, ...(hasRoad ? ["道路"] : []), ...(visible ? [harvested ? "今ターン収穫済み" : "未収穫"] : [])] : []),
    ...(tileTerrain === "Sea" && hasRoad ? [`航路（通行${traffic}回）`] : []),
    ...(healAmount > 0 ? [`手番末に回復予定（HP+${healAmount}）`] : []),
    ...(unit !== undefined ? [`${unit.id}がいる（HP${unit.hp}${view.viewer === "God" || unit.owner === view.viewer ? `、移動力${game.units[unit.id].mp}` : ""}）`] : []),
    ...(unit?.newlyRecruited === true ? ["徴兵直後（この手番は行動できない）"] : []),
    ...(recruitCandidate ? ["徴兵の配置候補"] : []),
    ...(canMove ? ["1歩で移動できる"] : []),
    ...(canAttack ? [visible ? `攻撃できる（予測先制ダメージ${marks.predicted}）` : `攻撃できる（${unknownPreview}）`] : []),
    ...(canRanged ? [visible ? `長距離攻撃できる（予測先制ダメージ${marks.predictedRanged}${rangedCounter ? "、防衛施設のため倒せなければ反撃あり" : "、反撃なし"}）` : `長距離攻撃できる（${unknownPreview}）`] : []),
    ...(isCursor ? ["カーソル位置"] : []),
  ].join("、")
  const attrs = [
    `data-tile-id="${id}"`,
    `data-visibility="${visibility}"`,
    `data-fill-kind="${fillKind}"`,
    `data-owner="${owner ?? "none"}"`,
    ...(supply !== null ? [`data-supply="${supply}"`] : []),
    ...(isLand ? [`data-feature="${feature}"`] : []),
    ...(facilities.length > 0 ? [`data-facilities="${facilities.join(",")}"`] : []),
    ...(isLand && feature === "Ruins" && ruinsExplored ? ['data-ruins-explored="true"'] : []),
    ...(recruitCandidate ? ['data-recruit="true"'] : []),
    ...(unit?.newlyRecruited === true ? ['data-newly-recruited="true"'] : []),
    ...(unit !== undefined && seen ? ['data-unit-seen="true"'] : []),
    ...(canAttack && visible ? [`data-predicted-damage="${marks.predicted}"`] : []),
    ...(canRanged ? ['data-ranged="true"'] : []),
    ...(canRanged && visible ? [`data-predicted-ranged-damage="${marks.predictedRanged}"`] : []),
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
  return `<g ${attrs.join(" ")}>${parts.join("")}</g>`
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
  const context: RenderContext = { connected, unitAt, capitalFallPending: !view.readOnly && isCapitalFallPending(game) }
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
    `preserveAspectRatio="xMidYMid meet" role="group" aria-label="盤面" font-family="system-ui, sans-serif">${tiles}</svg>`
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
  const rangedDamage = rangedVisible.length === 0 ? "" : ` 予測長距離ダメージ:${rangedVisible.map((t) => `#${t}=${predictRangedDamage(game, selected, t)}`).join(" ")}`
  const rangedNote =
    game.config.rangedRequiresCombatTech && !hasTech(game, unit.owner, "Combat")
      ? " 長距離攻撃: 戦闘技術の解禁が必要"
      : unit.hasMovedThisTurn
        ? " 長距離攻撃: 歩いた後は不可"
        : " 長距離攻撃: 歩く前なら距離2の敵を射(n)で撃てる"
  const attackVisible = attacks.filter(isVisible)
  const damage = attackVisible.length === 0 ? "" : ` 予測先制ダメージ:${attackVisible.map((t) => `#${t}=${predictFirstStrikeDamage(game, selected, t)}`).join(" ")}`
  const hidden = attacks.length + rangedTargets.length > attackVisible.length + rangedVisible.length ? " 視界外の標的の予測ダメージは不明（攻(?)・射(?)）" : ""
  return (
    `選択中: ${unit.id}（マス${unit.pos}、HP:${unit.hp}、移動力:${unit.mp}、${unit.actedThisTurn ? "行動済" : "未行動"}）` +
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
  const civSpec = getCivilizationSpec(row.civilization)
  const civText = row.civilization === "none" ? civSpec.name : `${civSpec.name}（${civSpec.shortEffect}）`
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
          ["撃破数", String(row.defeatedEnemies)],
          ...slotItems,
          ...vpItems,
        ]
  const list = items.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join("")
  const hiddenNote = row.shown ? "" : '<p class="note hidden-economy">資金 ? / 科学 ? / 連結 ? / 遺跡 ?</p>'
  return `<div class="hud-card" data-player="${row.player}" data-economy-shown="${row.shown}" role="group" aria-label="${escapeHtml(name)}の状況"><h3>${mark}${escapeHtml(name)}</h3>${hiddenNote}<dl>${list}</dl></div>`
}

/** 勢力ごとの所持資金・接続/飛び地・経済勝利進捗・撃破数・VP 内訳のパネル（文字と記号だけで読める）。秘匿された勢力は ? で出す。 */
export function renderEconomyHudHtml(hud: EconomyHud): string {
  const cards = PLAYER_IDS.map((player) => hudRow(hud.rows[player], hud)).join("")
  return `<div class="hud">${cards}</div><p class="note">乱数シード（会心の判定）: ${hud.rows.A.rngSeed}</p>`
}


/**
 * 遺跡報酬の候補ボタン（M5c-T04）。観測射影の pendingRuinsChoice だけを入力にする。
 * 候補ごとに「報酬名・効果（資金 +N・科学 +N・回復 +N）・選択」を持つ button（data-choice-index）を出す。
 */
export function renderRuinsChoiceOptionsHtml(pending: PendingRuinsChoice): string {
  return pending.candidates
    .map(
      (option, index) =>
        `<button type="button" data-choice-index="${index}" data-reward-id="${escapeHtml(option.id)}">選択: ${escapeHtml(option.label)}（${escapeHtml(formatRuinsOptionEffects(option))}）</button>`,
    )
    .join("")
}
