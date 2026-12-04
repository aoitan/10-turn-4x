// F7 Witness チェッカー（scripts/f7-ruins-choice-witness.mjs）の単体テスト用に、操作列から F7 の厳格 ITF 状態列を作る。
// 次の状態は、チェッカーが列挙する規則どおりの後続（f7Successors。コアは F5 チェッカーの f5Successors、遺跡の選択フェーズは
// チェッカーの規則、霧は F6 チェッカーの同期規則）から操作のラベルで1つ選ぶ。ITF への書き出し（このファイル）とチェッカーの
// デコードは別に書くので、両者の食い違いは見つかる。規則そのものの独立な確認は、TLC が生成した固定フィクスチャ
// （tests/mbt/fixtures/m5c-witnesses）をチェッカーが受理することで行う。
import { f7Successors, initialF7State } from "../../../scripts/f7-ruins-choice-witness.mjs"

export type ItfState = Record<string, any>
export type F7TestInstance = "f7_witnesses_main" | "f7_witnesses_fall" | "f7_witnesses_nochoice"

const int = (n: number) => ({ "#bigint": String(n) })
const unit = { "#tup": [] }
const tag = (name: string) => ({ tag: name, value: unit })
const intSet = (xs: readonly number[]) => ({ "#set": [...xs].sort((a, b) => a - b).map(int) })
const strSet = (xs: readonly string[]) => ({ "#set": [...xs].sort() })
const PLAYERS = ["A", "B"] as const
const UNIT_IDS = ["A0", "A1", "A2", "B0", "B1", "B2"] as const
const TECHS = ["Combat", "Domestic", "Medieval", "Navigation"] as const

const tileItf = (tile: any) => ({
  defenseFacility: tile.defenseFacility, economicFacility: tile.economicFacility, harvestedThisTurn: tile.harvestedThisTurn,
  hasRoad: tile.hasRoad, owner: tile.owner === null ? { tag: "None", value: unit } : { tag: "Some", value: tile.owner },
  ruinsExplored: tile.ruinsExplored, scienceFacility: tile.scienceFacility, traffic: int(tile.traffic),
})
const byPlayer = (f: (p: string) => unknown) => ({ "#map": PLAYERS.map((p) => [p, f(p)]) })
const tileMap = (tiles: Record<string, any>, f: (tile: any) => unknown) => ({
  "#map": Object.keys(tiles).map(Number).sort((a, b) => a - b).map((t) => [int(t), f(tiles[t])]),
})
const vpItf = (vp: any) => (vp === null
  ? tag("NoVp")
  : {
      tag: "VpOf",
      value: byPlayer((p) => {
        const r = vp[p]
        return Object.fromEntries(Object.keys(r).sort().map((k) => [k, int(r[k])]))
      }),
    })
const optionItf = (o: any) => ({ heal: int(o.heal), id: o.id, science: int(o.science), treasury: int(o.treasury) })
const pendingItf = (e: any) => ({ candidates: e.candidates.map(optionItf), tileId: int(e.tileId), unitId: e.unitId })

/** チェッカーの状態表現（core・fog・choice）を F7 の27変数（観測18＋霧3＋選択2＋補助4）の ITF 状態にする。 */
export function toItfState(state: { core: any; fog: any; choice: any }, module: F7TestInstance): ItfState {
  const s = state.core
  const fog = state.fog
  const v = (name: string) => `${module}::f7_machine::${name}`
  return {
    [v("turn")]: int(s.turn),
    [v("activePlayer")]: s.activePlayer,
    [v("phase")]: tag(s.phase),
    [v("remainingSlots")]: int(s.remainingSlots),
    [v("maxSlotsThisTurn")]: int(s.maxSlotsThisTurn),
    [v("status")]: tag(s.status),
    [v("winner")]: tag(s.winner),
    [v("victoryReason")]: tag(s.victoryReason),
    [v("units")]: {
      "#map": UNIT_IDS.map((id) => {
        const u = s.units[id]
        return [id, {
          actedThisTurn: u.actedThisTurn, deployed: u.deployed, hasMovedThisTurn: u.hasMovedThisTurn, hp: int(u.hp), mp: int(u.mp),
          newlyRecruited: u.newlyRecruited, owner: u.owner, pos: int(u.pos), stationedAtTurnStart: int(u.stationedAtTurnStart),
          visitedThisTurn: intSet(u.visitedThisTurn),
        }]
      }),
    },
    [v("tiles")]: tileMap(s.tiles, tileItf),
    [v("treasury")]: byPlayer((p) => int(s.treasury[p])),
    [v("science")]: byPlayer((p) => int(s.science[p])),
    [v("exploredRuinsCount")]: byPlayer((p) => int(s.exploredRuinsCount[p])),
    [v("connectedTiles")]: byPlayer((p) => intSet(s.connectedTiles[p])),
    [v("defeatedEnemyCount")]: byPlayer((p) => int(s.defeatedEnemyCount[p])),
    [v("vpBreakdown")]: vpItf(s.vpBreakdown),
    [v("techs")]: byPlayer((p) => strSet(s.techs[p])),
    [v("techFirstUnlockedTurn")]: { "#map": TECHS.map((t) => [t, int(s.techFirstUnlockedTurn[t])]) },
    [v("explored")]: byPlayer((p) => intSet(fog.explored[p])),
    [v("snapshots")]: byPlayer((p) => tileMap(fog.snapshots[p], tileItf)),
    [v("observation")]: byPlayer((p) => {
      const o = fog.observation[p]
      return {
        candidateCount: int(o.candidateCount),
        candidates: o.candidates.map(optionItf),
        economy: byPlayer((q) => {
          const e = o.economy[q]
          return {
            connectedTiles: intSet(e.connectedTiles), exploredRuinsCount: int(e.exploredRuinsCount), science: int(e.science),
            shown: e.shown, treasury: int(e.treasury),
          }
        }),
        hasPendingChoice: o.hasPendingChoice,
        pendingTile: int(o.pendingTile),
        phase: tag(o.phase),
        tiles: tileMap(o.tiles, (ot: any) => ({ tile: tileItf(ot.tile), visibility: tag(ot.visibility) })),
        units: { "#map": UNIT_IDS.map((id) => [id, { hp: int(o.units[id].hp), pos: int(o.units[id].pos), seen: o.units[id].seen }]) },
        vp: vpItf(o.vp),
      }
    }),
    [v("f7Phase")]: tag(state.choice.phase),
    [v("pendingRuinsChoices")]: state.choice.pending.map(pendingItf),
    // 補助変数は形だけ（チェッカーは読まない）。
    [v("lastAction")]: { kind: tag("NoAction") },
    [v("frozen")]: { "#set": [] },
    [v("history")]: { completed: { "#set": [] } },
    [v("choiceLog")]: { step: tag("F7CoreStep") },
  }
}

/**
 * 操作: 移動 "A1>2"・近接 "A1*8"・長距離 "A1@3"・建設 "A1+E" / "A1+S" / "A1+D"・徴兵 "rec"・技術の解禁 "T:C" / "T:N" / "T:D" / "T:M"・
 * 追加研究 "res"・手番終了 "end"（遺跡の初回領有があれば選択フェーズへ）・遺跡の報酬選択 "ch0"（choiceIndex）・決着後の無変化 "stay"。
 */
export type Op = string

const FACILITY: Record<string, string> = { E: "Economic", S: "Science", D: "Defense" }
const TECH: Record<string, string> = { C: "Combat", N: "Navigation", D: "Domestic", M: "Medieval" }

/** チェッカーの後続から操作に合うものを1つ選ぶ。 */
function pick(instance: F7TestInstance, state: any, op: Op): any {
  const candidates = f7Successors(instance, state) as { transition: any; next: any }[]
  const move = /^([AB][012])>(\d+)$/.exec(op)
  const melee = /^([AB][012])\*(\d+)$/.exec(op)
  const ranged = /^([AB][012])@(\d+)$/.exec(op)
  const build = /^([AB][012])\+([ESD])$/.exec(op)
  const unlock = /^T:([CNDM])$/.exec(op)
  const choose = /^ch(\d+)$/.exec(op)
  const hit = candidates.filter(({ transition: t }) => {
    if (op === "end") return t.kind === "end" || t.kind === "capture"
    if (op === "stay") return t.kind === "stay"
    if (op === "rec") return t.kind === "recruit"
    if (op === "res") return t.kind === "research" && t.fumble === false
    if (choose) return t.kind === "choose" && t.choiceIndex === Number(choose[1])
    if (move) return t.kind === "move" && t.unit === move[1] && t.to === Number(move[2])
    if (melee) return t.kind === "attack" && t.unit === melee[1] && t.to === Number(melee[2]) && t.crit === false
    if (ranged) return t.kind === "ranged" && t.unit === ranged[1] && t.to === Number(ranged[2])
    if (build) return t.kind === "build" && t.unit === build[1] && t.facility === FACILITY[build[2] as string]
    if (unlock) return t.kind === "unlock" && t.tech === TECH[unlock[1] as string]
    throw new Error(`知らない操作 ${op}`)
  })
  if (hit.length !== 1) throw new Error(`${op} に合う後続が ${hit.length} 個あります`)
  return (hit[0] as { next: any }).next
}

/** 初期状態から操作を順に適用し、各状態（チェッカーの表現）を返す。 */
export function playStates(instance: F7TestInstance, ops: readonly Op[]): { core: any; fog: any; choice: any }[] {
  let state = initialF7State(instance)
  const out = [state]
  for (const op of ops) {
    state = pick(instance, state, op)
    out.push(state)
  }
  return out
}

/** 初期状態から操作を順に適用し、各状態の ITF を返す。合う後続がない操作は例外。 */
export function play(instance: F7TestInstance, ops: readonly Op[]): ItfState[] {
  return playStates(instance, ops).map((s) => toItfState(s, instance))
}

/** 状態 i の変数 name（末尾名）を書き換えた複製。 */
export function patch(states: readonly ItfState[], i: number, name: string, fn: (value: any) => any): ItfState[] {
  const copy = structuredClone(states) as ItfState[]
  const key = Object.keys(copy[i]!).find((k) => k.endsWith(`::${name}`))!
  copy[i]![key] = fn(copy[i]![key])
  return copy
}

/** #map の値を引く（キーは文字列か #bigint）。 */
export function entry(map: any, key: string | number): any {
  const found = (map["#map"] as [any, any][]).find(([k]) => (typeof k === "string" ? k === key : k["#bigint"] === String(key)))
  if (found === undefined) throw new Error(`キー ${key} がありません`)
  return found[1]
}
