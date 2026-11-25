// 形式モデル（Quintソース）から値を読み取るテスト用ヘルパー。
// TS側の定数・盤面が formal/ と一致していることを、目視ではなく機械的に確かめるために使う。
import { readFileSync } from "node:fs"

const read = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8")

export const coreTypesSource = (): string => read("formal/core_types.qnt")
export const f1Source = (): string => read("formal/f1_slot_movement.qnt")

/** `type SkipReason = | A | B ...` の列挙子を、書かれた順に返す。 */
export function parseVariantNames(source: string, typeName: string): string[] {
  // 先頭行の残りと、`|` で始まる継続行だけを列挙子の定義として読む。
  const match = new RegExp(`type ${typeName}\\s*=([^\\n]*(?:\\n\\s*\\|[^\\n]*)*)`).exec(source)
  if (!match) throw new Error(`type ${typeName} not found`)
  return [...match[1].matchAll(/\|?\s*([A-Z][A-Za-z0-9]*)/g)].map((m) => m[1])
}

/** `pure val NAME[: T] = <int>` の整数値。 */
export function parseIntVal(source: string, name: string): number {
  const match = new RegExp(`pure val ${name}(?::[^=]+)?\\s*=\\s*(-?\\d+)`).exec(source)
  if (!match) throw new Error(`val ${name} not found`)
  return Number(match[1])
}

export interface FormalBoard {
  readonly tiles: readonly number[]
  readonly edges: readonly (readonly [number, number])[]
  readonly terrain: readonly string[]
  readonly capitals: Readonly<Record<"A" | "B", number>>
  readonly territory: readonly (string | null)[]
  readonly placement: Readonly<Record<string, number>>
  readonly mirror: readonly number[] | null
}

/** `pure val <NAME>: BoardConfig = { ... }` のブロック本体。 */
function boardBlock(source: string, name: string): string {
  const start = source.indexOf(`pure val ${name}: BoardConfig`)
  if (start < 0) throw new Error(`board ${name} not found`)
  const end = source.indexOf("\n  }\n", start)
  return source.slice(start, end)
}

/** f1_boards の盤面（LINE7 / BOARD_2X4 / CROSS）を読む。経路表 routes は読まない。 */
export function parseFormalBoard(source: string, name: string): FormalBoard {
  const block = boardBlock(source, name)
  const tilesMatch = /tiles:\s*(\d+)\.to\((\d+)\)/.exec(block)
  if (!tilesMatch) throw new Error(`${name}: tiles`)
  const lo = Number(tilesMatch[1])
  const hi = Number(tilesMatch[2])
  const tiles = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)

  const edgesText = /edges:\s*Set\(([^\n]*)\)/.exec(block)?.[1]
  if (!edgesText) throw new Error(`${name}: edges`)
  const edges = [...edgesText.matchAll(/\((\d+),\s*(\d+)\)/g)].map(
    (m) => [Number(m[1]), Number(m[2])] as const,
  )

  const terrainByTile = new Map<number, string>()
  const terrainText = /terrain:\s*(Map\([\s\S]*?\)|[^\n]*mapBy[^\n]*)/.exec(block)?.[1]
  if (!terrainText) throw new Error(`${name}: terrain`)
  if (terrainText.includes("mapBy")) {
    const all = /mapBy\(t => (\w+)\)/.exec(terrainText)?.[1]
    if (!all) throw new Error(`${name}: terrain mapBy`)
    for (const t of tiles) terrainByTile.set(t, all)
  } else {
    for (const m of terrainText.matchAll(/(\d+)\s*->\s*(\w+)/g)) terrainByTile.set(Number(m[1]), m[2])
  }

  const capitalsText = /capitals:\s*Map\(([^)]*)\)/.exec(block)?.[1] ?? ""
  const capitals = { A: -1, B: -1 }
  for (const m of capitalsText.matchAll(/"([AB])"\s*->\s*(\d+)/g)) capitals[m[1] as "A" | "B"] = Number(m[2])

  const territoryText = /territory:\s*Map\(([\s\S]*?)\),\s*placement:/.exec(block)?.[1] ?? ""
  const territoryByTile = new Map<number, string | null>()
  for (const m of territoryText.matchAll(/(\d+)\s*->\s*(None|Some\("([AB])"\))/g)) {
    territoryByTile.set(Number(m[1]), m[3] ?? null)
  }

  const placementText = /placement:\s*Map\(([^)]*)\)/.exec(block)?.[1] ?? ""
  const placement: Record<string, number> = {}
  for (const m of placementText.matchAll(/"(\w+)"\s*->\s*(\d+)/g)) placement[m[1]] = Number(m[2])

  const mirrorText = /mirror:\s*Map\(([^)]*)\)/.exec(block)?.[1]
  let mirror: number[] | null = null
  if (mirrorText) {
    const pairs = new Map<number, number>()
    for (const m of mirrorText.matchAll(/(\d+)\s*->\s*(\d+)/g)) pairs.set(Number(m[1]), Number(m[2]))
    mirror = tiles.map((t) => pairs.get(t) ?? -1)
  }

  return {
    tiles,
    edges,
    terrain: tiles.map((t) => terrainByTile.get(t) ?? "?"),
    capitals,
    territory: tiles.map((t) => territoryByTile.get(t) ?? null),
    placement,
    mirror,
  }
}

/** f1_boards の盤面の経路表 routes を読む。 */
export function parseFormalRoutes(source: string, name: string): { start: number; path: number[] }[] {
  return [...boardBlock(source, name).matchAll(/\{ start: (\d+), path: \[([\d, ]*)\] \}/g)].map((m) => ({
    start: Number(m[1]),
    path: m[2].split(",").map(Number),
  }))
}
