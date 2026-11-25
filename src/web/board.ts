// 盤面を SVG の文字列にする（仮アート：色＋形/記号）。DOM に触れないので、単体テストで内容を確かめられる。
// 描画位置は MapGraph.layoutMeta だけから決める。エンジンのロジックは参照しない。
// 文字は凡例と記号が中心。イベントや拒否理由の文言は messages.ts にある。
import type { EngineState } from "../core/engine.ts"
import type { MapGraph } from "../core/map-graph.ts"
import type { PlayerId, TileId, TurnPlot, UnitId } from "../core/types.ts"
import { PLAYER_IDS, UNIT_IDS } from "../core/types.ts"
import { reachableTiles } from "./plot-input.ts"
import type { PlotInput, ReachableTiles } from "./plot-input.ts"

/** 1マスぶんの間隔（SVG 座標）。 */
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
  reach: "#15803d",
  text: "#1c1917",
} as const

export interface TileShape {
  readonly id: TileId
  readonly cx: number
  readonly cy: number
  readonly shape: "square" | "hex"
  /** 内接円の半径。 */
  readonly inradius: number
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
  const squareHalf = CELL * 0.46
  const hexRadius = (CELL / Math.sqrt(3)) * 0.96
  const hexInradius = (hexRadius * Math.sqrt(3)) / 2
  const margin = MARGIN + CELL * 0.1
  const tiles = raw.map(({ id, meta }): TileShape => {
    const cx = margin + (meta.x - minX) * CELL + (meta.kind === "hex" ? hexInradius : squareHalf)
    const cy = margin + (meta.y - minY) * CELL + (meta.kind === "hex" ? hexRadius : squareHalf)
    return meta.kind === "hex"
      ? { id, cx, cy, shape: "hex", inradius: hexInradius, halfWidth: hexInradius, halfHeight: hexRadius }
      : { id, cx, cy, shape: "square", inradius: squareHalf, halfWidth: squareHalf, halfHeight: squareHalf }
  })
  const width = Math.max(...tiles.map((tile) => tile.cx + tile.halfWidth)) + margin
  const height = Math.max(...tiles.map((tile) => tile.cy + tile.halfHeight)) + margin
  return { width, height, cell: CELL, tiles }
}

export interface BoardView {
  readonly game: EngineState
  /** 矢印で描く予約。プロット中は入力中の下書き、確定後はエンジンが持つ残りの枠。 */
  readonly plots: TurnPlot
  readonly selectedUnit: UnitId | null
  readonly reach: ReachableTiles
}

export function buildBoardView(game: EngineState, input: PlotInput): BoardView {
  const plotting = game.status === "Playing" && game.phase === "Plotting"
  const plots = plotting ? input.draft : game.plots
  const selected = plotting ? input.selectedUnit : null
  let reach: ReachableTiles = { step1: [], step2: [] }
  if (selected !== null && input.active !== null) {
    const command = input.draft[input.active.player][input.active.slot - 1]
    const path = command?.type === "Move" && command.unitId === selected ? command.path : []
    reach = reachableTiles(game, selected, path)
  }
  return { game, plots, selectedUnit: selected, reach }
}

const fmt = (n: number): string => (Math.round(n * 10) / 10).toString()

function hexPoints(cx: number, cy: number, radius: number): string {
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

function renderTile(shape: TileShape, view: BoardView, capitalOf: ReadonlyMap<TileId, PlayerId>): string {
  const { game } = view
  const { graph } = game.context.board
  const { id, cx, cy } = shape
  const terrain = graph.getTerrain(id)
  const tile = game.tiles[id]
  const capital = capitalOf.get(id)
  const owner = tile?.owner ?? null
  const isLand = terrain === "Land"
  const selected = view.selectedUnit !== null && game.units[view.selectedUnit].pos === id
  const reach = view.reach.step1.includes(id) ? 1 : view.reach.step2.includes(id) ? 2 : 0

  const fill = owner === "A" ? COLOR.ownerFillA : owner === "B" ? COLOR.ownerFillB : TERRAIN_FILL[terrain]
  const stroke = owner === "A" ? COLOR.A : owner === "B" ? COLOR.B : COLOR.neutralStroke
  const strokeWidth = owner === null ? 1.5 : 4
  const dash = owner === "B" ? ' stroke-dasharray="9 5"' : ""
  const body =
    shape.shape === "hex"
      ? `<polygon points="${hexPoints(cx, cy, shape.halfHeight)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}/>`
      : `<rect x="${fmt(cx - shape.halfWidth)}" y="${fmt(cy - shape.halfHeight)}" width="${fmt(shape.halfWidth * 2)}" height="${fmt(shape.halfHeight * 2)}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}/>`

  const parts: string[] = [body]
  if (reach > 0) {
    // 1歩は実線、2歩は点線の緑の枠。色だけに頼らず「1歩」「2歩」の文字も添える。
    const ringDash = reach === 2 ? ' stroke-dasharray="3 4"' : ""
    parts.push(
      shape.shape === "hex"
        ? `<polygon points="${hexPoints(cx, cy, shape.halfHeight - 6)}" fill="none" stroke="${COLOR.reach}" stroke-width="3"${ringDash}/>`
        : `<rect x="${fmt(cx - shape.halfWidth + 5)}" y="${fmt(cy - shape.halfHeight + 5)}" width="${fmt(shape.halfWidth * 2 - 10)}" height="${fmt(shape.halfHeight * 2 - 10)}" rx="4" fill="none" stroke="${COLOR.reach}" stroke-width="3"${ringDash}/>`,
    )
    parts.push(text(cx + 24, cy - 24, 12, `${reach}歩`, { bold: true, fill: COLOR.reach }))
  }
  if (selected) {
    parts.push(
      shape.shape === "hex"
        ? `<polygon points="${hexPoints(cx, cy, shape.halfHeight + 2)}" fill="none" stroke="${COLOR.select}" stroke-width="6"/>`
        : `<rect x="${fmt(cx - shape.halfWidth - 2)}" y="${fmt(cy - shape.halfHeight - 2)}" width="${fmt(shape.halfWidth * 2 + 4)}" height="${fmt(shape.halfHeight * 2 + 4)}" rx="7" fill="none" stroke="${COLOR.select}" stroke-width="6"/>`,
    )
  }

  // 1行目: マス番号と地形名（記号と文字の両方）。
  const symbol = capital !== undefined ? "★" : terrain === "Sea" ? "〜" : terrain === "Mountain" ? "▲" : ""
  const terrainName = capital !== undefined ? `首都${capital}` : TERRAIN_NAME[terrain]
  parts.push(text(cx, cy - 31, 12, `#${id} ${terrainName}`, { bold: true }))
  if (symbol !== "") parts.push(text(cx, cy - 8, 24, symbol))
  if (isLand) {
    // 2行目: 領有ラベルと通行回数。
    const ownerLabel = owner === null ? "・" : `[${owner}]`
    const traffic = tile === undefined ? 0 : tile.traffic
    const road = tile?.hasRoad === true ? " 道" : ""
    parts.push(text(cx, cy + 6, 13, `${ownerLabel} 通${traffic}${road}`))
    if (tile?.hasRoad === true) {
      parts.push(
        `<line x1="${fmt(cx - 30)}" y1="${fmt(cy + 12)}" x2="${fmt(cx + 30)}" y2="${fmt(cy + 12)}" stroke="${COLOR.text}" stroke-width="5" stroke-linecap="round"/>`,
      )
    }
  }

  // 部隊。A は青の丸、B は赤の菱形。
  const unitId = UNIT_IDS.find((u) => game.units[u].hp > 0 && game.units[u].pos === id)
  if (unitId !== undefined) {
    const unit = game.units[unitId]
    const uy = cy + 28
    const isA = unit.owner === "A"
    const color = isA ? COLOR.A : COLOR.B
    const marker = isA
      ? `<circle data-unit="${unitId}" cx="${fmt(cx - 40)}" cy="${fmt(uy - 4)}" r="6" fill="${color}"/>`
      : `<polygon data-unit="${unitId}" points="${fmt(cx - 40)},${fmt(uy - 11)} ${fmt(cx - 33)},${fmt(uy - 4)} ${fmt(cx - 40)},${fmt(uy + 3)} ${fmt(cx - 47)},${fmt(uy - 4)}" fill="${color}"/>`
    parts.push(marker)
    parts.push(text(cx + 4, uy, 13, `${isA ? "●" : "◆"}${unitId} HP${unit.hp}`, { bold: true, fill: color }))
  }

  const aria = [
    `マス${id}`,
    capital !== undefined ? `${capital}の首都` : TERRAIN_NAME[terrain],
    owner === null ? "領有なし" : `勢力${owner}の領有`,
    ...(isLand ? [`通行${tile?.traffic ?? 0}回`, ...(tile?.hasRoad === true ? ["道路"] : [])] : []),
    ...(unitId !== undefined ? [`${unitId}がいる`] : []),
  ].join("、")
  const attrs = [
    `data-tile="${id}"`,
    `data-owner="${owner ?? "none"}"`,
    ...(tile?.hasRoad === true ? ['data-road="true"'] : []),
    ...(selected ? ['data-selected="true"'] : []),
    ...(reach > 0 ? [`data-reach="${reach}"`] : []),
    'role="button"',
    'tabindex="0"',
    `aria-label="${aria}"`,
    'style="cursor:pointer"',
  ]
  return `<g ${attrs.join(" ")}>${parts.join("")}</g>`
}

/** 予約経路の線の位置をずらす向き（A は左、B は右）。 */
const PLOT_OFFSET: Readonly<Record<PlayerId, number>> = { A: -7, B: 7 }

function renderPlot(
  player: PlayerId,
  slot: number,
  unitId: UnitId,
  path: readonly TileId[],
  view: BoardView,
  centers: ReadonlyMap<TileId, TileShape>,
): string {
  const unit = view.game.units[unitId]
  if (unit.hp <= 0) return ""
  const route = [unit.pos, ...path].map((tile) => centers.get(tile))
  if (route.some((shape) => shape === undefined)) return ""
  const shapes = route as TileShape[]
  // 線の位置を、進行方向に垂直な向きへずらす。A と B が同じ経路でも重ならない。
  const offset = PLOT_OFFSET[player]
  const moved = shapes.map((shape, i) => {
    const from = shapes[Math.max(0, i - 1)]
    const to = shapes[Math.min(shapes.length - 1, i + 1)]
    const dx = to.cx - from.cx
    const dy = to.cy - from.cy
    const length = Math.hypot(dx, dy) || 1
    return { x: shape.cx + (-dy / length) * offset, y: shape.cy + (dx / length) * offset }
  })
  const color = COLOR[player]
  const dash = player === "B" ? ' stroke-dasharray="8 5"' : ""
  const points = moved.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(" ")
  const first = moved[0]
  const second = moved[1]
  // 枠番号は、出発元のすぐ先に置く。A は円、B は四角。
  const lx = first.x + (second.x - first.x) * 0.38
  const ly = first.y + (second.y - first.y) * 0.38
  const badge =
    player === "A"
      ? `<circle cx="${fmt(lx)}" cy="${fmt(ly)}" r="10" fill="#ffffff" stroke="${color}" stroke-width="2.5"/>`
      : `<rect x="${fmt(lx - 10)}" y="${fmt(ly - 10)}" width="20" height="20" fill="#ffffff" stroke="${color}" stroke-width="2.5"/>`
  const label = `<text x="${fmt(lx)}" y="${fmt(ly + 5)}" font-size="14" font-weight="bold" text-anchor="middle" fill="${color}">${slot}</text>`
  return (
    `<g data-plot="${player}-${slot}">` +
    `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"${dash} marker-end="url(#arrow-${player})"/>` +
    `${badge}${label}</g>`
  )
}

function renderDefs(): string {
  const marker = (player: PlayerId): string =>
    `<marker id="arrow-${player}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${COLOR[player]}"/></marker>`
  return `<defs>${PLAYER_IDS.map(marker).join("")}</defs>`
}

/** 盤面全体の SVG。クリックは data-tile を持つ要素で受ける。 */
export function renderBoardSvg(view: BoardView): string {
  const { game } = view
  const layout = computeBoardLayout(game.context.board.graph)
  const centers = new Map(layout.tiles.map((shape) => [shape.id, shape]))
  const capitalOf = new Map<TileId, PlayerId>(PLAYER_IDS.map((player) => [game.context.board.capitals[player], player]))
  const tiles = layout.tiles.map((shape) => renderTile(shape, view, capitalOf)).join("")
  const plots = PLAYER_IDS.flatMap((player) =>
    view.plots[player].map((command, index) =>
      command.type === "Move" ? renderPlot(player, index + 1, command.unitId, command.path, view, centers) : "",
    ),
  ).join("")
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(layout.width)} ${fmt(layout.height)}" ` +
    `role="group" aria-label="盤面" font-family="system-ui, sans-serif">${renderDefs()}${tiles}${plots}</svg>`
  )
}

export interface LegendEntry {
  readonly symbol: string
  readonly label: string
}

/** 色＋形/記号の対応表。色が見分けにくくても、記号と文字で読めるようにする。 */
export const LEGEND_ENTRIES: readonly LegendEntry[] = [
  { symbol: "〜", label: "海（進入できない）" },
  { symbol: "▲", label: "山（進入できない）" },
  { symbol: "★", label: "首都（陥落すると決着）" },
  { symbol: "[A]", label: "勢力Aの領有（青、実線の枠）" },
  { symbol: "[B]", label: "勢力Bの領有（赤、破線の枠）" },
  { symbol: "・", label: "領有なし（開拓すると領有）" },
  { symbol: "通N", label: "通行回数（N回通った）" },
  { symbol: "道", label: "道路（通行回数が2回に達した）" },
  { symbol: "●A0 HP4", label: "勢力Aの部隊（青の丸）" },
  { symbol: "◆B0 HP4", label: "勢力Bの部隊（赤の菱形）" },
  { symbol: "1", label: "予約経路の矢印と枠番号（Aは実線と丸、Bは破線と四角）" },
  { symbol: "1歩／2歩", label: "選択中の部隊が予約できるマス（緑の枠）" },
]

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export function renderLegendHtml(): string {
  const rows = LEGEND_ENTRIES.map(
    (entry) => `<li><span class="legend-symbol">${escapeHtml(entry.symbol)}</span><span>${escapeHtml(entry.label)}</span></li>`,
  ).join("")
  return `<ul class="legend">${rows}</ul>`
}
