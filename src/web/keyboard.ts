// 盤面のキーボード操作（純粋ロジック）。DOM に触れず、タグ名とキー名の文字列だけで判断する。
// カーソルの移動は MapGraph.layoutMeta の (x, y) を使い、視覚方向に最も近い隣接マスへ動く（V3-06・V3-Q4）。
import type { MapGraph } from "../core/map-graph.ts"
import type { TileId } from "../core/types.ts"

export const DIRECTIONS = ["Up", "Down", "Left", "Right", "NW", "NE", "SW", "SE"] as const
export type Direction = (typeof DIRECTIONS)[number]

/** 画面座標（y は下向き）での各方向の単位ベクトル。pointy-top ヘクスの斜めは ±60°。 */
const UNIT = Math.sqrt(3) / 2
const DIRECTION_VECTOR: Readonly<Record<Direction, readonly [number, number]>> = {
  Up: [0, -1],
  Down: [0, 1],
  Left: [-1, 0],
  Right: [1, 0],
  NW: [-0.5, -UNIT],
  NE: [0.5, -UNIT],
  SW: [-0.5, UNIT],
  SE: [0.5, UNIT],
}

/** 方向と隣接マスのなす角の余弦がこれを超えるときだけ「その方向」とみなす（60°は含めない）。 */
const MIN_COSINE = 0.6

/**
 * カーソルを1マス動かす。その方向に最も近い隣接マスへ移る。
 * 上・下は斜め2マスが同じ近さになるので、タイルIDが小さいほう（左側）を選ぶ。
 * 端で進めない、盤面にないマスのときは現在のマスを返す。
 */
export function moveHexCursor(graph: MapGraph, current: TileId, direction: Direction): TileId {
  const from = graph.layoutMeta.get(current)
  if (from === undefined) return current
  const [vx, vy] = DIRECTION_VECTOR[direction]
  let best = current
  let bestScore = MIN_COSINE
  for (const next of graph.neighbors(current)) {
    const to = graph.layoutMeta.get(next)
    if (to === undefined) continue
    const dx = to.x - from.x
    const dy = to.y - from.y
    const score = (dx * vx + dy * vy) / Math.hypot(dx, dy)
    if (score > bestScore + 1e-9) {
      best = next
      bestScore = score
    }
  }
  return best
}

export type BoardKeyAction =
  | { readonly kind: "Move"; readonly direction: Direction }
  | { readonly kind: "Activate" }
  | { readonly kind: "Deselect" }
  /** 盤面の縮尺操作（M14-WP6: ズームボタンと同じ段階遷移）。 */
  | { readonly kind: "ZoomIn" }
  | { readonly kind: "ZoomOut" }
  | { readonly kind: "ZoomFit" }

const MOVE_KEYS: Readonly<Record<string, Direction>> = {
  arrowup: "Up",
  w: "Up",
  arrowdown: "Down",
  s: "Down",
  arrowleft: "Left",
  a: "Left",
  arrowright: "Right",
  d: "Right",
  q: "NW",
  e: "NE",
  z: "SW",
  c: "SE",
}

/** キー名を盤面の操作に解釈する。対象外のキーは null。 */
export function parseBoardKey(key: string): BoardKeyAction | null {
  if (key === "Enter" || key === " ") return { kind: "Activate" }
  if (key === "Escape") return { kind: "Deselect" }
  if (key === "+" || key === "=") return { kind: "ZoomIn" }
  if (key === "-" || key === "_") return { kind: "ZoomOut" }
  if (key === "0") return { kind: "ZoomFit" }
  const direction = MOVE_KEYS[key.toLowerCase()]
  return direction === undefined ? null : { kind: "Move", direction }
}

const TEXT_FIELD_TAGS = ["textarea", "input", "select"]

/**
 * フォーム要素のフォーカス中に、盤面がキーを奪わないための判定。
 * textarea / input / select はすべてのキーを譲る。button は Enter / Space をブラウザ標準の押下に譲る。
 */
export function shouldIgnoreBoardKey(tagName: string | undefined, key: string): boolean {
  const tag = (tagName ?? "").toLowerCase()
  if (TEXT_FIELD_TAGS.includes(tag)) return true
  return tag === "button" && (key === "Enter" || key === " ")
}

/** タグ名とキー名から、盤面で実行する操作を決める。無視すべきとき・対象外のキーは null。 */
export function interpretBoardKey(tagName: string | undefined, key: string): BoardKeyAction | null {
  return shouldIgnoreBoardKey(tagName, key) ? null : parseBoardKey(key)
}
