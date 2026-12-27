// Issue #12（M17-D06）: 島の型＋シードによる決定論的な盤面生成器。
// 入力 (島のマニフェスト or islandId, archetypeId, seed) から ScenarioDefinition を作る純粋モジュール。
// 乱数は rng.ts の Mulberry32（nextRngUint32）だけを使い、同じ入力なら完全に同じ盤面・同じ scenarioRevision を返す。
// 盤面は odd-r の長方形ヘクス（rows × cols は型とシードで変わり、正方形とは限らない）。地形は非対称でよいが、
// 構造制約（BOARD_STRUCTURE_LIMITS）と validateCoreIslandManifest を必ず満たす。満たすまで決定論的に再試行する。
import type { CoreIslandManifest, ScenarioDefinition } from "./extension-types.ts"
import { validateCoreIslandManifest, scenarioRoadThreshold } from "./island-validator.ts"
import { sealScenario } from "./islands/classic-mediterranean.ts"
import { getCoreIslandManifest } from "./islands/index.ts"
import { createRuleConfig } from "./ruleset.ts"
import { initRngState, nextRngUint32 } from "./rng.ts"
import type { BoardId, LandFeature, PlayerId, Terrain, TileId } from "./types.ts"

// ---- 島の型 ----

export const BOARD_ARCHETYPE_IDS = Object.freeze(["chokepoint_archipelago", "sea_straits", "mountain_divide"] as const)
export type BoardArchetypeId = (typeof BOARD_ARCHETYPE_IDS)[number]
/** 第1既定型。 */
export const DEFAULT_BOARD_ARCHETYPE_ID: BoardArchetypeId = "chokepoint_archipelago"

export interface BoardArchetypeSpec {
  readonly id: BoardArchetypeId
  readonly label: string
  readonly summary: string
}

export const BOARD_ARCHETYPES: Readonly<Record<BoardArchetypeId, BoardArchetypeSpec>> = Object.freeze({
  chokepoint_archipelago: {
    id: "chokepoint_archipelago",
    label: "隘路群島",
    summary: "中央を海と山で絞り、1〜2本の隘路と左右どちらかの迂回路で南北をつなぐ",
  },
  sea_straits: {
    id: "sea_straits",
    label: "多海海峡",
    summary: "海が多い群島。陸路は細い橋1本で遠回りになり、航海で海峡を渡る価値が高い",
  },
  mountain_divide: {
    id: "mountain_divide",
    label: "山脈分断",
    summary: "斜めに走る山脈が南北を分け、峠1〜2か所だけで行き来する",
  },
})

export function isBoardArchetypeId(value: unknown): value is BoardArchetypeId {
  return typeof value === "string" && (BOARD_ARCHETYPE_IDS as readonly string[]).includes(value)
}

/** 生成盤面の参照（ReplayRecord.generatedBoard と同じ形）。 */
export interface GeneratedBoardRef {
  readonly archetypeId: BoardArchetypeId
  readonly seed: number
}

/** 構造制約（Issue #12）。 */
export const BOARD_STRUCTURE_LIMITS = Object.freeze({
  minLandTiles: 18,
  maxLandTiles: 28,
  minCapitalDistance: 4,
  maxCapitalDistance: 6,
  initialOwnedTilesPerPlayer: 3,
  initialUnitsPerPlayer: 2,
  minRuins: 4,
  minResources: 4,
})

/** 1シードあたりの最大試行回数。 */
export const MAX_GENERATION_ATTEMPTS = 64

/**
 * 生成盤面の EngineState.boardId ラベル。ロジックは参照しないが、お題の指定マス解決（objectives.ts）は
 * grid6x6_hex のときだけ 6×6 の明示マスを使うため、6×6 以外のラベルにしてフォールバック規則（盤面から決定論的に解決）へ回す。
 */
export const GENERATED_BOARD_LABEL: BoardId = "grid7x7_hex"

/** シードを uint32 へそろえる（UI の手入力・リプレイの値の正規化）。 */
export function normalizeBoardSeed(seed: number): number {
  if (!Number.isFinite(seed)) throw new RangeError(`盤面シードは有限の数: ${String(seed)}`)
  return Math.trunc(seed) >>> 0
}

/** 再抽選: 現在のシードから決定論的に次のシードを作る（Mulberry32 の1手。時刻・Math.random は使わない）。 */
export function nextBoardSeed(seed: number): number {
  return nextRngUint32(initRngState(normalizeBoardSeed(seed))).value
}

export function generatedScenarioId(islandId: string, archetypeId: BoardArchetypeId, seed: number): string {
  return `${islandId}_gen_${archetypeId}_${normalizeBoardSeed(seed)}`
}

// ---- 乱数（Mulberry32 の状態を持ち回る小さな手続き） ----

interface Rng {
  /** 0..n-1 の整数。 */
  int(n: number): number
  /** a..b（両端含む）の整数。 */
  range(a: number, b: number): number
  /** percent% で true。 */
  chance(percent: number): boolean
  pick<T>(list: readonly T[]): T
  shuffle<T>(list: readonly T[]): T[]
}

function createRng(seed: number): Rng {
  let state = initRngState(seed)
  const next = (): number => {
    const r = nextRngUint32(state)
    state = r.nextState
    return r.value
  }
  const int = (n: number): number => (n <= 1 ? (next(), 0) : next() % n)
  return {
    int,
    range: (a, b) => a + int(b - a + 1),
    chance: (percent) => next() % 100 < percent,
    pick: (list) => list[int(list.length)],
    shuffle: (list) => {
      const out = [...list]
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1)
        ;[out[i], out[j]] = [out[j], out[i]]
      }
      return out
    },
  }
}

/** 型ごとの塩（同じシードでも型が違えば別の系列）。 */
const ARCHETYPE_SALT: Readonly<Record<BoardArchetypeId, number>> = Object.freeze({
  chokepoint_archipelago: 0x1c0ffee1,
  sea_straits: 0x5ea57a17,
  mountain_divide: 0x3a11d1de,
})

function attemptSeed(archetypeId: BoardArchetypeId, seed: number, attempt: number): number {
  return (Math.imul(normalizeBoardSeed(seed) ^ ARCHETYPE_SALT[archetypeId], 0x9e3779b1) + Math.imul(attempt + 1, 0x85ebca6b)) >>> 0
}

// ---- ヘクス盤（odd-r。island-validator・map-graph と同じ6近傍） ----

interface Grid {
  readonly rows: number
  readonly cols: number
  readonly count: number
  neighbors(t: TileId): readonly TileId[]
  row(t: TileId): number
  col(t: TileId): number
  id(r: number, c: number): TileId
}

function createGrid(rows: number, cols: number): Grid {
  const table: TileId[][] = []
  for (let t = 0; t < rows * cols; t++) {
    const r = Math.floor(t / cols)
    const c = t % cols
    const deltas =
      r % 2 === 1
        ? [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0], [1, 1]]
        : [[-1, -1], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 0]]
    const out: TileId[] = []
    for (const [dr, dc] of deltas) {
      const nr = r + dr
      const nc = c + dc
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) out.push(nr * cols + nc)
    }
    table.push(out)
  }
  return {
    rows,
    cols,
    count: rows * cols,
    neighbors: (t) => table[t],
    row: (t) => Math.floor(t / cols),
    col: (t) => t % cols,
    id: (r, c) => r * cols + c,
  }
}

function bfs(grid: Grid, from: TileId, canEnter: (t: TileId) => boolean): Map<TileId, number> {
  const dist = new Map<TileId, number>([[from, 0]])
  const queue: TileId[] = [from]
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]
    for (const n of grid.neighbors(cur)) {
      if (dist.has(n) || !canEnter(n)) continue
      dist.set(n, (dist.get(cur) as number) + 1)
      queue.push(n)
    }
  }
  return dist
}

// ---- 構造の計測（テスト・検品スクリプト・UI 表示用） ----

export interface BoardStructureReport {
  readonly rows: number
  readonly cols: number
  readonly landTiles: number
  readonly seaTiles: number
  readonly mountainTiles: number
  /** 陸または海（山以外）を通る首都間の最短歩数。到達不能なら null。 */
  readonly capitalDistance: number | null
  /** 陸だけを通る首都間の最短歩数。到達不能なら null。 */
  readonly landCapitalDistance: number | null
  readonly ruins: number
  readonly resources: number
  readonly capitalsPlain: boolean
  readonly initialOwned: Readonly<Record<PlayerId, number>>
  readonly initialUnits: Readonly<Record<PlayerId, number>>
  /** 構造制約の違反（空なら合格）。 */
  readonly violations: readonly string[]
}

/** hex 盤の Scenario の構造を測り、BOARD_STRUCTURE_LIMITS の違反を列挙する。 */
export function measureBoardStructure(scenario: ScenarioDefinition): BoardStructureReport {
  const g = scenario.graph
  if (g.kind !== "hex") throw new RangeError("measureBoardStructure は hex 盤だけを扱う")
  const grid = createGrid(g.rows, g.cols)
  const terrain = g.terrain
  const features = g.landFeatures ?? []
  const count = (pred: (t: TileId) => boolean): number => terrain.reduce((n, _x, t) => n + (pred(t) ? 1 : 0), 0)
  const isLand = (t: TileId): boolean => terrain[t] === "Land"
  const landTiles = count(isLand)
  const any = bfs(grid, scenario.capitals.A, (t) => terrain[t] !== "Mountain").get(scenario.capitals.B) ?? null
  const land = bfs(grid, scenario.capitals.A, isLand).get(scenario.capitals.B) ?? null
  const ruins = count((t) => isLand(t) && features[t] === "Ruins")
  const resources = count((t) => isLand(t) && features[t] === "Resource")
  const capitalsPlain = (["A", "B"] as const).every((p) => isLand(scenario.capitals[p]) && (features[scenario.capitals[p]] ?? "Plain") === "Plain")
  const initialOwned = { A: scenario.initialOwners?.A?.length ?? 0, B: scenario.initialOwners?.B?.length ?? 0 }
  const unitIds = Object.keys(scenario.initialUnits)
  const initialUnits = { A: unitIds.filter((u) => u.startsWith("A")).length, B: unitIds.filter((u) => u.startsWith("B")).length }
  const L = BOARD_STRUCTURE_LIMITS
  const violations: string[] = []
  if (landTiles < L.minLandTiles || landTiles > L.maxLandTiles) violations.push(`陸マス数 ${landTiles} が ${L.minLandTiles}〜${L.maxLandTiles} の外`)
  if (any === null || any < L.minCapitalDistance || any > L.maxCapitalDistance) {
    violations.push(`首都間の最短到達距離 ${String(any)} が ${L.minCapitalDistance}〜${L.maxCapitalDistance} の外`)
  }
  if (land === null) violations.push("首都間が陸路で連結していない")
  if (!capitalsPlain) violations.push("首都が平地でない")
  for (const p of ["A", "B"] as const) {
    if (initialOwned[p] !== L.initialOwnedTilesPerPlayer) violations.push(`${p} の初期領土 ${initialOwned[p]} マスが ${L.initialOwnedTilesPerPlayer} でない`)
    if (initialUnits[p] !== L.initialUnitsPerPlayer) violations.push(`${p} の初期部隊 ${initialUnits[p]} 体が ${L.initialUnitsPerPlayer} でない`)
  }
  if (ruins < L.minRuins) violations.push(`遺跡 ${ruins} マスが ${L.minRuins} 未満`)
  if (resources < L.minResources) violations.push(`資源 ${resources} マスが ${L.minResources} 未満`)
  return {
    rows: g.rows,
    cols: g.cols,
    landTiles,
    seaTiles: count((t) => terrain[t] === "Sea"),
    mountainTiles: count((t) => terrain[t] === "Mountain"),
    capitalDistance: any,
    landCapitalDistance: land,
    ruins,
    resources,
    capitalsPlain,
    initialOwned,
    initialUnits,
    violations,
  }
}

// ---- 地形の骨格（型ごと） ----

interface Skeleton {
  readonly grid: Grid
  readonly terrain: Terrain[]
  /** 海への浸食で消さないマス（隘路・橋・峠）。 */
  readonly protectedTiles: ReadonlySet<TileId>
  readonly landTarget: number
}

/** 陸の連結を保ったまま、盤の縁・海沿いの陸を海へ変えて陸マス数を目標まで減らす。 */
function erodeCoast(sk: Skeleton, rng: Rng): void {
  const { grid, terrain } = sk
  const isLand = (t: TileId): boolean => terrain[t] === "Land"
  const landConnected = (): boolean => {
    const lands = terrain.flatMap((x, t) => (x === "Land" ? [t] : []))
    if (lands.length === 0) return false
    return bfs(grid, lands[0], isLand).size === lands.length
  }
  let guard = 0
  while (terrain.filter((x) => x === "Land").length > sk.landTarget && guard++ < 200) {
    const coast = terrain.flatMap((x, t) => {
      if (x !== "Land" || sk.protectedTiles.has(t)) return []
      const edge = grid.row(t) === 0 || grid.row(t) === grid.rows - 1 || grid.col(t) === 0 || grid.col(t) === grid.cols - 1 || grid.neighbors(t).length < 6
      const shore = grid.neighbors(t).some((n) => terrain[n] === "Sea")
      return edge || shore ? [t] : []
    })
    if (coast.length === 0) return
    const t = rng.pick(coast)
    terrain[t] = "Sea"
    if (!landConnected()) terrain[t] = "Land"
  }
}

function chokepointSkeleton(rng: Rng): Skeleton {
  const rows = rng.range(6, 7)
  const cols = rng.range(5, 7)
  const grid = createGrid(rows, cols)
  const terrain: Terrain[] = new Array(grid.count).fill("Land")
  const protectedTiles = new Set<TileId>()
  // 中央の帯（1〜2行）を海と山でふさぎ、隘路（内側の列）1〜2本と左右どちらかの迂回路（端の列）だけを陸で残す。
  const thick = rows >= 7 ? 2 : rng.range(1, 2)
  const top = Math.floor((rows - thick) / 2)
  const band = Array.from({ length: thick }, (_, i) => top + i)
  const gapCount = rng.range(1, 2)
  const inner = rng.shuffle(Array.from({ length: cols - 2 }, (_, i) => i + 1))
  const gaps = new Set<number>(inner.slice(0, gapCount))
  const detour = rng.chance(50) ? 0 : cols - 1
  for (const r of band) {
    for (let c = 0; c < cols; c++) {
      const t = grid.id(r, c)
      if (gaps.has(c) || c === detour) {
        protectedTiles.add(t)
        continue
      }
      terrain[t] = rng.chance(35) ? "Mountain" : "Sea"
    }
  }
  // 2行の帯で隘路が斜めに切れないよう、隘路の真下の段のずれを陸で補う。
  if (thick === 2) {
    for (const c of gaps) {
      const a = grid.id(band[0], c)
      const below = grid.neighbors(a).filter((n) => grid.row(n) === band[1])
      if (!below.some((n) => terrain[n] === "Land")) {
        const t = rng.pick(below)
        terrain[t] = "Land"
        protectedTiles.add(t)
      }
    }
  }
  return { grid, terrain, protectedTiles, landTarget: rng.range(20, 27) }
}

function seaStraitsSkeleton(rng: Rng): Skeleton {
  const rows = rng.range(6, 8)
  const cols = rng.range(6, 7)
  const grid = createGrid(rows, cols)
  const terrain: Terrain[] = new Array(grid.count).fill("Land")
  const protectedTiles = new Set<TileId>()
  // 中央に海峡（1〜2行）。陸の橋は端寄りの1本だけ（陸路は遠回り、海路は短い）。
  const thick = rows >= 7 ? 2 : 1
  const top = Math.floor((rows - thick) / 2)
  const band = Array.from({ length: thick }, (_, i) => top + i)
  const bridgeCol = rng.chance(50) ? rng.range(0, 1) : rng.range(cols - 2, cols - 1)
  for (const r of band) {
    for (let c = 0; c < cols; c++) {
      const t = grid.id(r, c)
      if (c === bridgeCol) {
        protectedTiles.add(t)
        continue
      }
      terrain[t] = "Sea"
    }
  }
  if (thick === 2) {
    const a = grid.id(band[0], bridgeCol)
    const below = grid.neighbors(a).filter((n) => grid.row(n) === band[1])
    if (!below.some((n) => terrain[n] === "Land")) {
      const t = rng.pick(below)
      terrain[t] = "Land"
      protectedTiles.add(t)
    }
  }
  // 両岸の内海（入り江）を1〜2か所ずつ。
  for (const half of [[0, top - 1], [top + thick, rows - 1]] as const) {
    const lakes = rng.range(1, 2)
    for (let i = 0; i < lakes; i++) {
      const r = rng.range(half[0], half[1])
      const c = rng.range(1, cols - 2)
      const t = grid.id(r, c)
      if (!protectedTiles.has(t)) terrain[t] = "Sea"
    }
  }
  return { grid, terrain, protectedTiles, landTarget: rng.range(18, 24) }
}

function mountainDivideSkeleton(rng: Rng): Skeleton {
  const rows = rng.range(6, 7)
  const cols = rng.range(5, 7)
  const grid = createGrid(rows, cols)
  const terrain: Terrain[] = new Array(grid.count).fill("Land")
  const protectedTiles = new Set<TileId>()
  // 斜めに走る山脈（列ごとに中央行から ±1 ずつ揺れる）。峠は1〜2か所で、峠の列は山脈の上下の行も陸で残す。
  const mid = Math.floor(rows / 2) - (rows % 2 === 0 ? 1 : 0)
  const slope = rng.chance(50) ? 1 : -1
  let r = Math.max(1, Math.min(rows - 2, mid - slope))
  const ridge: TileId[] = []
  for (let c = 0; c < cols; c++) {
    ridge.push(grid.id(r, c))
    if (rng.chance(45)) r = Math.max(1, Math.min(rows - 2, r + slope))
  }
  const passCount = rng.range(1, 2)
  const passes = new Set<number>(rng.shuffle(Array.from({ length: cols }, (_, i) => i)).slice(0, passCount))
  ridge.forEach((t, c) => {
    if (passes.has(c)) {
      protectedTiles.add(t)
      return
    }
    terrain[t] = "Mountain"
    // 山脈を太らせて、隣の列との斜めのすき間をふさぐ。
    const next = ridge[c + 1]
    if (next !== undefined && grid.row(next) !== grid.row(t) && !passes.has(c + 1)) {
      const filler = grid.neighbors(t).filter((n) => grid.neighbors(next).includes(n) && grid.row(n) === grid.row(t))
      for (const f of filler) terrain[f] = "Mountain"
    }
  })
  // 両岸に孤峰を1つずつ（視線・補給の分断を強める）。
  for (const half of [[0, mid - 1], [mid + 1, rows - 1]] as const) {
    if (half[0] > half[1]) continue
    const t = grid.id(rng.range(half[0], half[1]), rng.range(1, cols - 2))
    if (!protectedTiles.has(t) && rng.chance(60)) terrain[t] = "Mountain"
  }
  return { grid, terrain, protectedTiles, landTarget: rng.range(22, 28) }
}

const SKELETONS: Readonly<Record<BoardArchetypeId, (rng: Rng) => Skeleton>> = Object.freeze({
  chokepoint_archipelago: chokepointSkeleton,
  sea_straits: seaStraitsSkeleton,
  mountain_divide: mountainDivideSkeleton,
})

// ---- 1回の試行 ----

/** 島の資源スロット ID を宣言順（初出順）に、マス数つきで返す。 */
function slotPlan(base: ScenarioDefinition): { id: string; count: number }[] {
  const order: string[] = []
  const counts = new Map<string, number>()
  const keys = Object.keys(base.resourceSlots).map(Number).sort((a, b) => a - b)
  for (const k of keys) {
    const id = base.resourceSlots[k]
    if (!counts.has(id)) order.push(id)
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  if (order.length === 0) return [{ id: "Resource", count: BOARD_STRUCTURE_LIMITS.minResources }]
  // 両陣営へ同数ずつ配るため、各スロットは偶数マス（最低2）。合計が下限に届かなければ先頭から2ずつ足す。
  const plan = order.map((id) => ({ id, count: Math.max(2, (counts.get(id) as number) + ((counts.get(id) as number) % 2)) }))
  let total = plan.reduce((s, p) => s + p.count, 0)
  for (let i = 0; total < BOARD_STRUCTURE_LIMITS.minResources; i = (i + 1) % plan.length) {
    plan[i].count += 2
    total += 2
  }
  return plan
}

function tryGenerate(base: CoreIslandManifest, archetypeId: BoardArchetypeId, seed: number, attempt: number, islandId: string): ScenarioDefinition | null {
  const rng = createRng(attemptSeed(archetypeId, seed, attempt))
  const sk = SKELETONS[archetypeId](rng)
  const { grid, terrain } = sk
  erodeCoast(sk, rng)
  const isLand = (t: TileId): boolean => terrain[t] === "Land"
  const landCount = terrain.filter((x) => x === "Land").length
  const L = BOARD_STRUCTURE_LIMITS
  if (landCount < L.minLandTiles || landCount > L.maxLandTiles) return null

  // 首都: A は上2行、B は下2行の陸（陸の隣接2以上）。山以外の最短距離が 4〜6 で、陸路でもつながる組から選ぶ。
  const capCandidates = (rowsOf: (r: number) => boolean): TileId[] =>
    terrain.flatMap((x, t) => (x === "Land" && rowsOf(grid.row(t)) && grid.neighbors(t).filter(isLand).length >= 2 ? [t] : []))
  const capsA = capCandidates((r) => r <= 1)
  const capsB = capCandidates((r) => r >= grid.rows - 2)
  const pairs: [TileId, TileId][] = []
  for (const a of capsA) {
    const any = bfs(grid, a, (t) => terrain[t] !== "Mountain")
    const land = bfs(grid, a, isLand)
    for (const b of capsB) {
      const d = any.get(b)
      if (d !== undefined && d >= L.minCapitalDistance && d <= L.maxCapitalDistance && land.has(b)) pairs.push([a, b])
    }
  }
  if (pairs.length === 0) return null
  const [capA, capB] = rng.pick(pairs)
  const capitals: Record<PlayerId, TileId> = { A: capA, B: capB }

  // 初期領土: 首都＋陸の隣接2マス（相手と重ならない）。2体目は隣接マスの片方。
  const owners: Record<PlayerId, TileId[]> = { A: [capA], B: [capB] }
  for (const p of ["A", "B"] as const) {
    const other = p === "A" ? capB : capA
    const near = rng.shuffle(grid.neighbors(capitals[p]).filter((n) => isLand(n) && n !== other && !owners.A.includes(n) && !owners.B.includes(n)))
    if (near.length < 2) return null
    owners[p].push(near[0], near[1])
    owners[p].sort((x, y) => x - y)
  }
  const second = (p: PlayerId): TileId => owners[p].filter((t) => t !== capitals[p])[0]
  const initialUnits = { A0: capA, A1: second("A"), B0: capB, B1: second("B") }

  // 特徴: 陸の距離で A 寄り・B 寄り・中立に分け、資源と遺跡を両側へ同数ずつ配る。
  const distA = bfs(grid, capA, isLand)
  const distB = bfs(grid, capB, isLand)
  const reserved = new Set<TileId>([...owners.A, ...owners.B])
  const free = rng.shuffle(terrain.flatMap((x, t) => (x === "Land" && !reserved.has(t) ? [t] : [])))
  const side = (t: TileId): "A" | "B" | "N" => {
    const a = distA.get(t) ?? 99
    const b = distB.get(t) ?? 99
    return a < b ? "A" : b < a ? "B" : "N"
  }
  const features: LandFeature[] = new Array(grid.count).fill("Plain")
  const used = new Set<TileId>()
  // 初期道路（ferro_cogs の鉄橋）を持つ島では、橋・隘路・峠のマスを資源・遺跡に使わず平地のまま残し、道路を確実にそこへ敷く。
  const keepBridgesPlain = base.scenario.initialRoads.length > 0
  const take = (want: "A" | "B" | "N" | "any", avoidAdjacentTo?: LandFeature): TileId | null => {
    const blocked = (t: TileId): boolean => keepBridgesPlain && sk.protectedTiles.has(t)
    const ok = (t: TileId): boolean =>
      !used.has(t) && !blocked(t) && (want === "any" || side(t) === want) && (avoidAdjacentTo === undefined || !grid.neighbors(t).some((n) => features[n] === avoidAdjacentTo))
    const t = free.find(ok) ?? free.find((x) => !used.has(x) && !blocked(x) && (want === "any" || side(x) === want))
    if (t === undefined) return null
    used.add(t)
    return t
  }
  const resourceSlots: Record<TileId, string> = {}
  for (const slot of slotPlan(base.scenario)) {
    for (let i = 0; i < slot.count; i++) {
      const t = take(i % 2 === 0 ? "A" : "B", "Resource")
      if (t === null) return null
      features[t] = "Resource"
      resourceSlots[t] = slot.id
    }
  }
  const ruinsCount = rng.range(L.minRuins, L.minRuins + 1)
  for (let i = 0; i < ruinsCount; i++) {
    const want = i < 4 ? (i % 2 === 0 ? "A" : "B") : "any"
    const t = take(want, "Ruins") ?? take("any")
    if (t === null) return null
    features[t] = "Ruins"
  }
  for (const t of free) {
    if (used.has(t)) continue
    if (keepBridgesPlain && sk.protectedTiles.has(t)) continue
    const roll = rng.int(100)
    if (roll < 22) features[t] = "Forest"
    else if (roll < 36) features[t] = "Hill"
  }

  // 初期道路: 元の島が初期道路を持つ（ferro_cogs の鉄橋）なら、同じ本数を前線（両首都から等距離に近い平地）へ敷く。
  const config = createRuleConfig(base.ruleset.baseConfig)
  const roadCount = base.scenario.initialRoads.length
  const roadCandidates = terrain
    .flatMap((x, t) => (x === "Land" && (!reserved.has(t) || (keepBridgesPlain && sk.protectedTiles.has(t) && t !== capA && t !== capB)) && features[t] === "Plain" ? [t] : []))
    .map((t) => {
      const a = distA.get(t) ?? 99
      const b = distB.get(t) ?? 99
      return { t, front: Math.abs(a - b), path: a + b, guarded: sk.protectedTiles.has(t) ? 0 : 1 }
    })
    // 隘路・橋・峠を優先し、次に両首都から等距離（前線）で、首都間の最短経路に近いマス。
    .sort((x, y) => x.guarded - y.guarded || x.front - y.front || x.path - y.path || x.t - y.t)
  const roadTiles = roadCandidates.slice(0, roadCount).map((c) => c.t).sort((a, b) => a - b)
  if (roadTiles.length < roadCount) return null

  const body = {
    id: generatedScenarioId(islandId, archetypeId, seed),
    schemaVersion: 1 as const,
    boardLabel: GENERATED_BOARD_LABEL,
    graph: {
      kind: "hex" as const,
      rows: grid.rows,
      cols: grid.cols,
      offset: "odd-r" as const,
      terrain: Object.freeze([...terrain]),
      landFeatures: Object.freeze([...features]),
    },
    capitals: Object.freeze(capitals),
    initialUnits: Object.freeze(initialUnits),
    initialOwners: Object.freeze({ A: Object.freeze(owners.A), B: Object.freeze(owners.B) }),
    initialRoads: [] as { tileId: TileId; traffic: number }[],
    resourceSlots: Object.freeze(resourceSlots),
  }
  // 道路の通行量は、そのマスの実効道路閾値（島の Ruleset とタイル種で決まる）にそろえる。
  const draft = sealScenario(body)
  body.initialRoads = roadTiles.map((tileId) => ({ tileId, traffic: scenarioRoadThreshold(draft, base.ruleset, config, tileId) }))
  const scenario = sealScenario({ ...body, initialRoads: Object.freeze(body.initialRoads) })
  if (measureBoardStructure(scenario).violations.length > 0) return null
  try {
    validateCoreIslandManifest({ ...base, scenario })
  } catch {
    return null
  }
  return scenario
}

// ---- 公開 API ----

export interface GeneratedBoardResult {
  readonly scenario: ScenarioDefinition
  /** 採用した試行番号（0 始まり）。 */
  readonly attempt: number
}

/**
 * 島のマニフェストと型・シードから、構造制約と validateCoreIslandManifest を満たす Scenario を作る。
 * 最大 MAX_GENERATION_ATTEMPTS 回まで決定論的に試行する。すべて失敗したら、型ごとの予備シード帯（シードに依らず固定）を
 * 順に試す（ID とリプレイ参照は元のシードのまま）。予備も尽きたら RangeError（全型・全島で起きないことをテストで確かめる）。
 */
export function generateBoardWithInfo(base: CoreIslandManifest, archetypeId: BoardArchetypeId, seed: number): GeneratedBoardResult {
  if (!isBoardArchetypeId(archetypeId)) throw new RangeError(`未知の島の型: ${String(archetypeId)}`)
  const s = normalizeBoardSeed(seed)
  const islandId = base.islandId
  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt++) {
    const scenario = tryGenerate(base, archetypeId, s, attempt, islandId)
    if (scenario !== null) return { scenario, attempt }
  }
  // 予備: 試行番号を MAX_GENERATION_ATTEMPTS 以降へ伸ばす（決定論のまま）。
  for (let attempt = MAX_GENERATION_ATTEMPTS; attempt < MAX_GENERATION_ATTEMPTS * 8; attempt++) {
    const scenario = tryGenerate(base, archetypeId, s, attempt, islandId)
    if (scenario !== null) return { scenario, attempt }
  }
  throw new RangeError(`盤面を生成できない: ${islandId} / ${archetypeId} / ${s}`)
}

/** 島のマニフェストと型・シードから Scenario を作る。 */
export function generateBoardScenario(base: CoreIslandManifest, archetypeId: BoardArchetypeId, seed: number): ScenarioDefinition {
  return generateBoardWithInfo(base, archetypeId, seed).scenario
}

/** 島のマニフェストの Scenario だけを生成盤面に差し替えたマニフェスト（Ruleset はそのまま）。 */
export function withGeneratedBoard(base: CoreIslandManifest, ref: GeneratedBoardRef): CoreIslandManifest {
  return Object.freeze({ ...base, scenario: generateBoardScenario(base, ref.archetypeId, ref.seed) })
}

/** islandId（登録済みの島）と型・シードから Scenario を作る。 */
export function generateIslandBoard(islandId: string, archetypeId: BoardArchetypeId, seed: number): ScenarioDefinition {
  return generateBoardScenario(getCoreIslandManifest(islandId), archetypeId, seed)
}

/** islandId と型・シードから、生成盤面のマニフェストを作る。 */
export function generateIslandManifest(islandId: string, archetypeId: BoardArchetypeId, seed: number): CoreIslandManifest {
  return withGeneratedBoard(getCoreIslandManifest(islandId), { archetypeId, seed })
}
