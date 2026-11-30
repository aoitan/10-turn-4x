// 盤面を SVG の文字列にする（仮アート：色＋形/記号）。DOM に触れないので、単体テストで内容を確かめられる。
// 描画位置は MapGraph.layoutMeta だけから決める（pointy-top ヘクス）。エンジンのロジックは参照しない。
import { getAvailableAttacks, getAvailableMoves, getAvailableRangedTargets, getAvailableRecruitTiles, hasTech } from "../core/engine.ts"
import type { EngineState } from "../core/engine.ts"
import type { MapGraph } from "../core/map-graph.ts"
import type { FacilityType, LandFeature, PlayerId, TileId, UnitId } from "../core/types.ts"
import { FACILITY_TYPES, PLAYER_IDS } from "../core/types.ts"
import { evaluateCapitalFall } from "../core/victory.ts"
import { unitAt } from "../core/validation.ts"
import type { AppState, EconomyHud, EconomyHudRow } from "./controller.ts"
import { KEY_GUIDE, formatEconomyProgress, formatPlayer, formatTechName, formatVpBreakdown, formatVpBreakdownFull } from "./messages.ts"

/** 隣り合うマスの中心間距離（SVG 座標）。 */
const CELL = 160
const MARGIN = 20
/** SVG 単位 → 最小の CSS px の倍率。12 単位の文字が 10.8px 以上で読める。 */
export const MIN_TEXT_SCALE = 0.9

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
  ranged: "#7c3aed",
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
  /** 選択部隊が長距離攻撃（距離2）できるマス。 */
  readonly rangedTargets: readonly TileId[]
  /** 徴兵の配置先を選んでいる間の候補マス。選択待ちでなければ空。 */
  readonly recruitTiles: readonly TileId[]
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
    rangedTargets: selecting ? getAvailableRangedTargets(game, selectedUnitId) : [],
    recruitTiles: app.recruiting && game.status === "Playing" ? getAvailableRecruitTiles(game) : [],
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

interface RenderContext {
  /** 手番終了で首都陥落が成立する（このとき生産・回復は行われない）。 */
  readonly capitalFallPending: boolean
  readonly capitalOf: ReadonlyMap<TileId, PlayerId>
  /** 勢力ごとの補給接続マス。 */
  readonly connected: Readonly<Record<PlayerId, ReadonlySet<TileId>>>
}

/** 手番終了の ①領有確定 → ③首都陥落 が成立する見込みか（resolver.ts の順序と一致させる）。 */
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

function renderTile(shape: TileShape, view: BoardView, ctx: RenderContext): string {
  const { game } = view
  const { graph } = game.board
  const { id, cx, cy } = shape
  const terrain = graph.getTerrain(id)
  const tile = game.tiles[id]
  const capital = ctx.capitalOf.get(id)
  const owner = tile?.owner ?? null
  const isLand = terrain === "Land"
  const playing = game.status === "Playing"
  const selectedUnit = view.selectedUnitId === null ? undefined : game.units[view.selectedUnitId]
  const selected = selectedUnit !== undefined && selectedUnit.pos === id
  const canMove = view.moves.includes(id)
  const canAttack = view.attacks.includes(id)
  const canRanged = view.rangedTargets.includes(id)
  const isCursor = view.cursorTile === id
  const unit = unitAt(game, id)
  const traffic = tile?.traffic ?? 0
  const hasRoad = tile?.hasRoad === true
  const harvested = tile?.harvestedThisTurn === true
  // 手番終了時の領有予定: 手番の勢力の部隊が滞在する、自領でない陸マス（V3-02）。
  const feature: LandFeature = isLand ? (tile?.feature ?? "Plain") : "Plain"
  const ruinsExplored = tile?.ruinsExplored === true
  const facilities = isLand ? orderedFacilities(tile?.facilities ?? []) : []
  const recruitCandidate = view.recruitTiles.includes(id)
  const planned = playing && isLand && unit !== undefined && unit.owner === game.activePlayer && owner !== game.activePlayer
  // 補給接続（M3）: 自領の陸マスは、首都から届けば接続、届かなければ飛び地。
  const supply: "connected" | "enclave" | null = !isLand || owner === null ? null : ctx.connected[owner].has(id) ? "connected" : "enclave"
  // 手番末の自動回復予定（M3）: 手番側の負傷部隊が、手番側の接続自領にいる。
  const healAmount =
    playing && !ctx.capitalFallPending && isLand && unit !== undefined && unit.owner === game.activePlayer && unit.hp > 0 && unit.hp < game.config.initialHp && supply === "connected" && owner === unit.owner
      ? Math.min(game.config.initialHp, unit.hp + game.config.healAmount) - unit.hp
      : 0

  const fill = owner === "A" ? COLOR.ownerFillA : owner === "B" ? COLOR.ownerFillB : TERRAIN_FILL[terrain]
  const stroke = owner === "A" ? COLOR.A : owner === "B" ? COLOR.B : COLOR.neutralStroke
  const strokeWidth = owner === null ? 1.5 : supply === "enclave" ? 3 : 5
  const dash = owner === "B" ? ' stroke-dasharray="9 5"' : ""
  const parts: string[] = [
    `<polygon points="${buildHexPolygonPoints(cx, cy, shape.radius)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}/>`,
  ]
  // 道路は太線の縁取りでも示す（色に頼らない）。飛び地は内側の破線の縁取りで接続と区別する。
  if (hasRoad) parts.push(ring(shape, 9, COLOR.text, 3, "2 3"))
  if (supply === "enclave") parts.push(ring(shape, 15, stroke, 2.5, "3 4"))
  if (canMove) parts.push(ring(shape, 6, COLOR.move, 3.5), text(cx + 38, cy - 37, 12, "歩", { bold: true, fill: COLOR.move }))
  const predicted =
    canAttack && selectedUnit !== undefined ? predictFirstStrikeDamage(game, selectedUnit.id, id) : 0
  if (canAttack) parts.push(ring(shape, 5, COLOR.attack, 6), text(cx + 38, cy - 37, 12, `攻(${predicted})`, { bold: true, fill: COLOR.attack }))
  const predictedRanged = canRanged && selectedUnit !== undefined ? predictRangedDamage(game, selectedUnit.id, id) : 0
  // 長距離は紫の二重の破線枠と「射(n)」。近接の「攻(n)」と同じ位置に置く（同じマスには両立しない）。
  if (canRanged) parts.push(ring(shape, 8, COLOR.ranged, 4, "10 4"), ring(shape, 15, COLOR.ranged, 2, "4 3"), text(cx + 38, cy - 37, 12, `射(${predictedRanged})`, { bold: true, fill: COLOR.ranged }))
  // 防衛施設のある目標は、先制で倒せなければ長距離反撃を受ける。
  const rangedCounter = canRanged && game.tiles[id]?.facilities.includes("Defense") === true
  if (recruitCandidate) parts.push(ring(shape, 11, COLOR.select, 4, "6 3"), text(cx, cy - 37, 12, "募", { bold: true, fill: COLOR.select }))
  if (selected) parts.push(ring(shape, -2, COLOR.select, 6))
  if (isCursor) {
    parts.push(ring(shape, 0, COLOR.cursor, 3), ring(shape, 5, "#ffffff", 2), text(cx - 40, cy - 37, 12, "カーソル", { bold: true }))
  }

  // 1行目: マス番号と地形名（記号と文字の両方）。
  const symbol = capital !== undefined ? "★" : terrain === "Sea" ? "〜" : terrain === "Mountain" ? "▲" : ""
  const featureLabel = feature === "Ruins" && ruinsExplored ? "遺跡済" : FEATURE_LABEL[feature]
  const terrainName =
    capital !== undefined ? `★首都${capital}` : terrain === "Mountain" ? "▲山" : isLand ? featureLabel : TERRAIN_NAME[terrain]
  parts.push(text(cx, cy - 54, 11, `#${id} ${terrainName}`, { bold: true }))
  if (terrain === "Sea") {
    parts.push(text(cx, cy - 4, 20, symbol))
    if (hasRoad) parts.push(text(cx, cy + 17, 12, `航路 通:${traffic}`, { bold: true }))
  }
  if (isLand) {
    // 2行目: 領有ラベル・通行回数・道。
    const ownerLabel = owner === null ? "・" : `[${owner}]`
    parts.push(text(cx, cy - 19, 12, `${ownerLabel} 通:${traffic}${hasRoad ? " 道" : ""}`))
    // 3行目: 接続/飛び地と収穫状況（色に頼らず記号と文字で）。
    const supplyLabel = supply === "connected" ? "接続" : supply === "enclave" ? "◇飛地" : ""
    const harvestLabel = harvested ? "★済" : "未収"
    parts.push(text(cx, cy - 1, 12, `${supplyLabel}${supplyLabel === "" ? "" : " "}${harvestLabel}`, { bold: true, fill: supply === null ? COLOR.text : stroke }))
    // 4行目: 施設バッジ（左）と、手番終了での領有予定または自動回復予定（右）。片方だけなら中央に置く。
    const note = planned ? { label: `終領→${game.activePlayer}`, fill: COLOR[game.activePlayer] } : healAmount > 0 ? { label: `回復+${healAmount}`, fill: COLOR.move } : null
    const badge = facilities.length === 0 ? "" : `[${facilities.map((f) => FACILITY_SHORT[f]).join("・")}]`
    const both = badge !== "" && note !== null
    if (badge !== "") parts.push(text(both ? cx - 30 : cx, cy + 17, 12, badge, { bold: true }))
    if (note !== null) parts.push(text(both ? cx + 38 : cx, cy + 17, 12, note.label, { bold: true, fill: note.fill }))
  }

  if (unit !== undefined) {
    const isA = unit.owner === "A"
    const color = isA ? COLOR.A : COLOR.B
    const mark = isA ? "●" : "◆"
    const ux = cx - 50
    const uy = cy + 31
    parts.push(
      isA
        ? `<circle data-unit="${unit.id}" cx="${fmt(ux)}" cy="${fmt(uy)}" r="6" fill="${color}"/>`
        : `<polygon data-unit="${unit.id}" points="${fmt(ux)},${fmt(uy - 8)} ${fmt(ux + 7)},${fmt(uy)} ${fmt(ux)},${fmt(uy + 8)} ${fmt(ux - 7)},${fmt(uy)}" fill="${color}"/>`,
    )
    parts.push(text(cx + 14, uy + 4, 12, `${mark}${unit.id} HP:${unit.hp} 移:${unit.mp}`, { bold: true, fill: color }))
    if (unit.newlyRecruited) parts.push(text(cx, uy + 22, 12, "新・行動済", { bold: true, fill: color }))
    else if (playing && unit.owner === game.activePlayer) {
      parts.push(text(cx, uy + 22, 12, unit.actedThisTurn ? "行動済" : "未行動", { fill: color }))
    }
  }

  const aria = [
    `マス${id}`,
    capital !== undefined ? `${capital}の首都` : TERRAIN_NAME[terrain],
    ...(isLand && feature !== "Plain" ? [feature === "Ruins" && ruinsExplored ? "遺跡（探索済み）" : FEATURE_NAME[feature]] : []),
    ...(facilities.length > 0 ? [`施設:${facilities.map((f) => FACILITY_NAME[f]).join("・")}`] : []),
    owner === null ? "領有なし" : `勢力${owner}の領有`,
    ...(supply === "connected" ? ["接続領土"] : supply === "enclave" ? ["飛び地（補給が届いていない）"] : []),
    ...(isLand ? [`通行${traffic}回`, ...(hasRoad ? ["道路"] : []), harvested ? "今ターン収穫済み" : "未収穫"] : []),
    ...(terrain === "Sea" && hasRoad ? [`航路（通行${traffic}回）`] : []),
    ...(healAmount > 0 ? [`手番末に回復予定（HP+${healAmount}）`] : []),
    ...(unit !== undefined ? [`${unit.id}がいる（HP${unit.hp}、移動力${unit.mp}）`] : []),
    ...(unit?.newlyRecruited === true ? ["徴兵直後（この手番は行動できない）"] : []),
    ...(recruitCandidate ? ["徴兵の配置候補"] : []),
    ...(canMove ? ["1歩で移動できる"] : []),
    ...(canAttack ? [`攻撃できる（予測先制ダメージ${predicted}）`] : []),
    ...(canRanged ? [`長距離攻撃できる（予測先制ダメージ${predictedRanged}${rangedCounter ? "、防衛施設のため倒せなければ反撃あり" : "、反撃なし"}）`] : []),
    ...(isCursor ? ["カーソル位置"] : []),
  ].join("、")
  const attrs = [
    `data-tile-id="${id}"`,
    `data-owner="${owner ?? "none"}"`,
    ...(supply !== null ? [`data-supply="${supply}"`] : []),
    ...(isLand ? [`data-feature="${feature}"`] : []),
    ...(facilities.length > 0 ? [`data-facilities="${facilities.join(",")}"`] : []),
    ...(isLand && feature === "Ruins" && ruinsExplored ? ['data-ruins-explored="true"'] : []),
    ...(recruitCandidate ? ['data-recruit="true"'] : []),
    ...(unit?.newlyRecruited === true ? ['data-newly-recruited="true"'] : []),
    ...(canAttack ? [`data-predicted-damage="${predicted}"`] : []),
    ...(canRanged ? ['data-ranged="true"', `data-predicted-ranged-damage="${predictedRanged}"`] : []),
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

/** 盤面全体の SVG。クリックは data-tile-id を持つ要素で受ける。 */
export function renderBoardSvg(view: BoardView): string {
  const { game } = view
  const layout = computeBoardLayout(game.board.graph)
  const capitalOf = new Map<TileId, PlayerId>(PLAYER_IDS.map((player) => [game.board.capitals[player], player]))
  const connected = {
    A: new Set<TileId>(game.connectedTiles.A),
    B: new Set<TileId>(game.connectedTiles.B),
  }
  const context: RenderContext = { capitalOf, connected, capitalFallPending: isCapitalFallPending(game) }
  const tiles = layout.tiles.map((shape) => renderTile(shape, view, context)).join("")
  // 幅・高さは持たせず viewBox だけにする。狭い画面でも 12 単位の文字が約 10.8px 以上になるよう
  // 最小表示幅を持たせ、はみ出す分は #board のスクロールで見る（縮めて潰さない）。
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(layout.width)} ${fmt(layout.height)}" ` +
    `style="min-width:${Math.ceil(layout.width * MIN_TEXT_SCALE)}px" ` +
    `preserveAspectRatio="xMidYMid meet" role="group" aria-label="盤面" font-family="system-ui, sans-serif">${tiles}</svg>`
  )
}

/** 選択中の部隊と手番の要約（盤面外のパネル用）。 */
export function describeSelection(game: EngineState, selected: UnitId | null): string {
  if (selected === null) return "選択中の部隊: なし"
  const unit = game.units[selected]
  const moves = getAvailableMoves(game, selected)
  const attacks = getAvailableAttacks(game, selected)
  const { critRatePercent, critBonusDamage } = game.config
  const crit = attacks.length > 0 && critRatePercent > 0 && critBonusDamage > 0 ? ` 会心率${critRatePercent}%（会心で+${critBonusDamage}）` : ""
  const rangedTargets = getAvailableRangedTargets(game, selected)
  const rangedDamage = rangedTargets.length === 0 ? "" : ` 予測長距離ダメージ:${rangedTargets.map((t) => `#${t}=${predictRangedDamage(game, selected, t)}`).join(" ")}`
  const rangedNote =
    game.config.rangedRequiresCombatTech && !hasTech(game, unit.owner, "Combat")
      ? " 長距離攻撃: 戦闘技術の解禁が必要"
      : unit.hasMovedThisTurn
        ? " 長距離攻撃: 歩いた後は不可"
        : " 長距離攻撃: 歩く前なら距離2の敵を射(n)で撃てる"
  const damage = attacks.length === 0 ? "" : ` 予測先制ダメージ:${attacks.map((t) => `#${t}=${predictFirstStrikeDamage(game, selected, t)}`).join(" ")}`
  return (
    `選択中: ${unit.id}（マス${unit.pos}、HP:${unit.hp}、移動力:${unit.mp}、${unit.actedThisTurn ? "行動済" : "未行動"}）` +
    ` 移動先:${moves.length === 0 ? "なし" : moves.map((t) => `#${t}`).join(" ")}` +
    ` 攻撃先:${attacks.length === 0 ? "なし" : attacks.map((t) => `#${t}`).join(" ")}` +
    ` 射撃先:${rangedTargets.length === 0 ? "なし" : rangedTargets.map((t) => `#${t}`).join(" ")}` +
    `${damage}${rangedDamage}${crit}${rangedNote}`
  )
}

export interface LegendEntry {
  readonly symbol: string
  readonly label: string
}

/** 色＋形/記号の対応表。色が見分けにくくても、記号と文字で読めるようにする。 */
export const LEGEND_ENTRIES: readonly LegendEntry[] = [
  { symbol: "♣森", label: "森（防御側のとき先制ダメージを軽減）" },
  { symbol: "△丘", label: "丘（動かず滞在した部隊の先制攻撃を加算）" },
  { symbol: "◆資源", label: "資源（先着・生産が増える陸マス）" },
  { symbol: "☆遺跡", label: "遺跡（初めて領有すると探索。探索済みは「遺跡済」）" },
  { symbol: "遺跡済", label: "探索済みの遺跡（もう探索しない）" },
  { symbol: "海 〜", label: "海（通常は進入できない。「海へ進入可（航路テスト）」を入れると進入でき、通行2回で航路になる）" },
  { symbol: "▲山", label: "山（進入できない）" },
  { symbol: "[経]", label: "経済施設（収入が増える。複数あれば [経・防] のように並ぶ）" },
  { symbol: "[科]", label: "科学施設（科学が増える）" },
  { symbol: "[防]", label: "防衛施設（ここにいる防衛側の被ダメージを軽減。占領で破壊）" },
  { symbol: "募", label: "徴兵の配置候補マス（「徴兵」で候補が複数のときに枠で強調）" },
  { symbol: "新・行動済", label: "徴兵されたばかりの部隊。この手番は行動できない" },
  { symbol: "★首都A / ★首都B", label: "首都（領有されると決着）" },
  { symbol: "[A]", label: "勢力Aの領有（青、実線の枠）" },
  { symbol: "[B]", label: "勢力Bの領有（赤、破線の枠）" },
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
  { symbol: "●A0 HP:4 移:2", label: "勢力Aの部隊（青の円）。HPと残り移動力、行動済／未行動" },
  { symbol: "◆B0 HP:4 移:0", label: "勢力Bの部隊（赤の菱形）" },
  { symbol: "歩", label: "選択中の部隊が1歩で動けるマス（緑の枠）" },
  { symbol: "攻(n)", label: "選択中の部隊が攻撃できるマス（橙の太枠）。n は予測先制ダメージ（会心を除く）" },
  { symbol: "射(n)", label: "選択中の部隊が長距離攻撃できる距離2のマス（紫の二重破線枠）。n は予測先制ダメージ。山越し・海越しでも撃て、進入はしない。歩く前の部隊だけ・戦闘技術が必要" },
  { symbol: "[防] 長距離反撃", label: "防衛施設のある目標は、先制で倒せないと長距離反撃を返す（攻撃側の森・防衛施設で軽減）" },
  { symbol: "技術", label: "戦闘・航海・内政・中世。科学を払って解禁（行動枠は使わない）。技術1つにつき VP を得る" },
  { symbol: "追加研究", label: "行動枠1と資金を払って科学を得る。たまに失敗（半減）する" },
  { symbol: "航路 通:n", label: "海マスは航海技術または「海へ進入可」で進入でき、通行2回で航路（海上の部隊は〜と重ならない位置に部隊の表示が出る）" },
  { symbol: "科学勝利", label: "中世技術を解禁した勢力の即時勝利" },
  { symbol: "航路テスト", label: "ヘッダーの「海へ進入可」で、海マスにも進入して航路を試せる（最初からやり直し）" },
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

const hudRow = (row: EconomyHudRow, final: boolean, active: boolean): string => {
  const mark = row.player === "A" ? "●" : "◆"
  const name = formatPlayer(row.player)
  const progress = `${formatEconomyProgress(row.progress)}${row.progress.achieved ? "（条件達成）" : ""}`
  const items: readonly (readonly [string, string])[] = [
    ["所持資金", String(row.treasury)],
    ["科学", String(row.science)],
    ["解禁技術", row.unlockedTechs.length === 0 ? "なし" : `${row.unlockedTechs.map(formatTechName).join("・")} (${row.unlockedTechs.length})`],
    ["接続領土", `${row.connectedTiles}マス`],
    ["飛び地", `${row.enclaveTiles}マス`],
    ["施設数", String(row.facilities)],
    ["遺跡探索", String(row.exploredRuins)],
    ["経済勝利", progress],
    ["撃破数", String(row.defeatedEnemies)],
    ...(active && !final ? ([["行動枠", `${row.remainingSlots} / ${row.maxSlotsThisTurn}`]] as const) : []),
    [final ? "確定VP" : "見込みVP", formatVpBreakdown(row.vp)],
    ["VP内訳", formatVpBreakdownFull(row.vp)],
  ]
  const list = items.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join("")
  return `<div class="hud-card" data-player="${row.player}" role="group" aria-label="${escapeHtml(name)}の状況"><h3>${mark}${escapeHtml(name)}</h3><dl>${list}</dl></div>`
}

/** 勢力ごとの所持資金・接続/飛び地・経済勝利進捗・撃破数・VP 内訳のパネル（文字と記号だけで読める）。 */
export function renderEconomyHudHtml(hud: EconomyHud): string {
  const cards = PLAYER_IDS.map((player) => hudRow(hud.rows[player], hud.final, hud.activePlayer === player)).join("")
  return `<div class="hud">${cards}</div><p class="note">乱数シード（会心の判定）: ${hud.rows.A.rngSeed}</p>`
}
