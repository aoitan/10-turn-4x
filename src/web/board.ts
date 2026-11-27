// 盤面を SVG の文字列にする（仮アート：色＋形/記号）。DOM に触れないので、単体テストで内容を確かめられる。
// 描画位置は MapGraph.layoutMeta だけから決める（pointy-top ヘクス）。エンジンのロジックは参照しない。
import { getAvailableAttacks, getAvailableMoves } from "../core/engine.ts"
import type { EngineState } from "../core/engine.ts"
import type { MapGraph } from "../core/map-graph.ts"
import type { PlayerId, TileId, UnitId } from "../core/types.ts"
import { PLAYER_IDS } from "../core/types.ts"
import { unitAt } from "../core/validation.ts"
import type { AppState } from "./controller.ts"
import { KEY_GUIDE } from "./messages.ts"

/** 隣り合うマスの中心間距離（SVG 座標）。 */
const CELL = 110
const MARGIN = 20

const COLOR = {
  A: "#1d4ed8",
  B: "#b91c1c",
  ownerFillA: "#dbeafe",
  ownerFillB: "#fee2e2",
  land: "#f3efe0",
  sea: "#cfe6f5",
  mountain: "#d6d3d1",
  neutralStroke: "#78716c",
  select: "#f59e0b",
  move: "#15803d",
  attack: "#ea580c",
  cursor: "#111827",
  text: "#1c1917",
} as const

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
  readonly game: EngineState
  readonly selectedUnitId: UnitId | null
  readonly cursorTile: TileId
  /** 選択部隊が1歩で動けるマス。 */
  readonly moves: readonly TileId[]
  /** 選択部隊が攻撃できるマス。 */
  readonly attacks: readonly TileId[]
}

export function buildBoardView(app: AppState): BoardView {
  const { game, selectedUnitId } = app
  const selecting = selectedUnitId !== null && game.status === "Playing"
  return {
    game,
    selectedUnitId: selecting ? selectedUnitId : null,
    cursorTile: app.cursorTile,
    moves: selecting ? getAvailableMoves(game, selectedUnitId) : [],
    attacks: selecting ? getAvailableAttacks(game, selectedUnitId) : [],
  }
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
const TERRAIN_FILL = { Land: COLOR.land, Sea: COLOR.sea, Mountain: COLOR.mountain } as const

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

function renderTile(shape: TileShape, view: BoardView, capitalOf: ReadonlyMap<TileId, PlayerId>): string {
  const { game } = view
  const { graph } = game.board
  const { id, cx, cy } = shape
  const terrain = graph.getTerrain(id)
  const tile = game.tiles[id]
  const capital = capitalOf.get(id)
  const owner = tile?.owner ?? null
  const isLand = terrain === "Land"
  const playing = game.status === "Playing"
  const selectedUnit = view.selectedUnitId === null ? undefined : game.units[view.selectedUnitId]
  const selected = selectedUnit !== undefined && selectedUnit.pos === id
  const canMove = view.moves.includes(id)
  const canAttack = view.attacks.includes(id)
  const isCursor = view.cursorTile === id
  const unit = unitAt(game, id)
  const traffic = tile?.traffic ?? 0
  const hasRoad = tile?.hasRoad === true
  // 手番終了時の領有予定: 手番の勢力の部隊が滞在する、自領でない陸マス（V3-02）。
  const planned = playing && isLand && unit !== undefined && unit.owner === game.activePlayer && owner !== game.activePlayer

  const fill = owner === "A" ? COLOR.ownerFillA : owner === "B" ? COLOR.ownerFillB : TERRAIN_FILL[terrain]
  const stroke = owner === "A" ? COLOR.A : owner === "B" ? COLOR.B : COLOR.neutralStroke
  const strokeWidth = owner === null ? 1.5 : 4
  const dash = owner === "B" ? ' stroke-dasharray="9 5"' : ""
  const parts: string[] = [
    `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}/>`,
  ]
  // 道路は太線の縁取りでも示す（色に頼らない）。
  if (hasRoad) parts.push(ring(shape, 9, COLOR.text, 3, "2 3"))
  if (canMove) parts.push(ring(shape, 6, COLOR.move, 3.5), text(cx + 26, cy - 22, 13, "歩", { bold: true, fill: COLOR.move }))
  if (canAttack) parts.push(ring(shape, 5, COLOR.attack, 6), text(cx + 26, cy - 22, 13, "攻", { bold: true, fill: COLOR.attack }))
  if (selected) parts.push(ring(shape, -2, COLOR.select, 6))
  if (isCursor) {
    parts.push(ring(shape, 0, COLOR.cursor, 3), ring(shape, 5, "#ffffff", 2), text(cx - 30, cy - 22, 11, "カーソル", { bold: true }))
  }

  // 1行目: マス番号と地形名（記号と文字の両方）。
  const symbol = capital !== undefined ? "★" : terrain === "Sea" ? "〜" : terrain === "Mountain" ? "▲" : ""
  const terrainName =
    capital !== undefined ? `★首都${capital}` : terrain === "Mountain" ? "▲山" : TERRAIN_NAME[terrain]
  parts.push(text(cx, cy - 31, 12, `#${id} ${terrainName}`, { bold: true }))
  if (terrain === "Sea") parts.push(text(cx, cy - 8, 20, symbol))
  if (isLand) {
    // 2行目: 領有ラベル・通行回数・道。
    const ownerLabel = owner === null ? "・" : `[${owner}]`
    parts.push(text(cx, cy - 8, 13, `${ownerLabel} 通:${traffic}${hasRoad ? " 道" : ""}`))
    if (planned) parts.push(text(cx, cy + 6, 11, `終領→${game.activePlayer}`, { bold: true, fill: COLOR[game.activePlayer] }))
  }

  if (unit !== undefined) {
    const isA = unit.owner === "A"
    const color = isA ? COLOR.A : COLOR.B
    const mark = isA ? "●" : "◆"
    const ux = cx - 38
    const uy = cy + 20
    parts.push(
      isA
        ? `<circle data-unit="${unit.id}" cx="${fmt(ux)}" cy="${fmt(uy)}" r="6" fill="${color}"/>`
        : `<polygon data-unit="${unit.id}" points="${fmt(ux)},${fmt(uy - 8)} ${fmt(ux + 7)},${fmt(uy)} ${fmt(ux)},${fmt(uy + 8)} ${fmt(ux - 7)},${fmt(uy)}" fill="${color}"/>`,
    )
    parts.push(text(cx + 4, uy + 4, 12, `${mark}${unit.id} HP:${unit.hp} 移:${unit.mp}`, { bold: true, fill: color }))
    if (playing && unit.owner === game.activePlayer) {
      parts.push(text(cx, uy + 20, 11, unit.actedThisTurn ? "行動済" : "未行動", { fill: color }))
    }
  }

  const aria = [
    `マス${id}`,
    capital !== undefined ? `${capital}の首都` : TERRAIN_NAME[terrain],
    owner === null ? "領有なし" : `勢力${owner}の領有`,
    ...(isLand ? [`通行${traffic}回`, ...(hasRoad ? ["道路"] : [])] : []),
    ...(unit !== undefined ? [`${unit.id}がいる（HP${unit.hp}、移動力${unit.mp}）`] : []),
    ...(canMove ? ["1歩で移動できる"] : []),
    ...(canAttack ? ["攻撃できる"] : []),
    ...(isCursor ? ["カーソル位置"] : []),
  ].join("、")
  const attrs = [
    `data-tile-id="${id}"`,
    `data-owner="${owner ?? "none"}"`,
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

/** 盤面全体の SVG。クリックは data-tile-id を持つ要素で受ける。 */
export function renderBoardSvg(view: BoardView): string {
  const { game } = view
  const layout = computeBoardLayout(game.board.graph)
  const capitalOf = new Map<TileId, PlayerId>(PLAYER_IDS.map((player) => [game.board.capitals[player], player]))
  const tiles = layout.tiles.map((shape) => renderTile(shape, view, capitalOf)).join("")
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(layout.width)} ${fmt(layout.height)}" ` +
    `role="group" aria-label="盤面" font-family="system-ui, sans-serif">${tiles}</svg>`
  )
}

/** 選択中の部隊と手番の要約（盤面外のパネル用）。 */
export function describeSelection(game: EngineState, selected: UnitId | null): string {
  if (selected === null) return "選択中の部隊: なし"
  const unit = game.units[selected]
  const moves = getAvailableMoves(game, selected)
  const attacks = getAvailableAttacks(game, selected)
  return (
    `選択中: ${unit.id}（マス${unit.pos}、HP:${unit.hp}、移動力:${unit.mp}、${unit.actedThisTurn ? "行動済" : "未行動"}）` +
    ` 移動先:${moves.length === 0 ? "なし" : moves.map((t) => `#${t}`).join(" ")}` +
    ` 攻撃先:${attacks.length === 0 ? "なし" : attacks.map((t) => `#${t}`).join(" ")}`
  )
}

export interface LegendEntry {
  readonly symbol: string
  readonly label: string
}

/** 色＋形/記号の対応表。色が見分けにくくても、記号と文字で読めるようにする。 */
export const LEGEND_ENTRIES: readonly LegendEntry[] = [
  { symbol: "海 〜", label: "海（進入できない）" },
  { symbol: "▲山", label: "山（進入できない）" },
  { symbol: "★首都A / ★首都B", label: "首都（領有されると決着）" },
  { symbol: "[A]", label: "勢力Aの領有（青、実線の枠）" },
  { symbol: "[B]", label: "勢力Bの領有（赤、破線の枠）" },
  { symbol: "・", label: "領有なし（手番終了時に自軍部隊が滞在していれば領有）" },
  { symbol: "終領→A", label: "手番終了で領有される予定（自軍部隊が滞在中の非自領マス）" },
  { symbol: "通:N", label: "通行回数（N回通った）" },
  { symbol: "道", label: "道路（通行回数が2回に達した。太い点線の縁取り）" },
  { symbol: "●A0 HP:4 移:2", label: "勢力Aの部隊（青の円）。HPと残り移動力、行動済／未行動" },
  { symbol: "◆B0 HP:4 移:0", label: "勢力Bの部隊（赤の菱形）" },
  { symbol: "歩", label: "選択中の部隊が1歩で動けるマス（緑の枠）" },
  { symbol: "攻", label: "選択中の部隊が攻撃できるマス（橙の太枠）" },
  { symbol: "カーソル", label: "キーボードカーソル（黒と白の二重枠）。選択中の部隊は黄の太枠" },
]

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const row = (symbol: string, label: string): string =>
  `<li><span class="legend-symbol">${escapeHtml(symbol)}</span><span>${escapeHtml(label)}</span></li>`

export function renderLegendHtml(): string {
  const marks = LEGEND_ENTRIES.map((entry) => row(entry.symbol, entry.label)).join("")
  const keys = KEY_GUIDE.map((entry) => row(entry.keys, entry.action)).join("")
  return `<ul class="legend">${marks}</ul><h3>キー操作</h3><ul class="legend">${keys}</ul>`
}
