// F4 Witness チェッカー（scripts/f4-domestic-witness.mjs）の単体テスト用に、操作列から F4 の厳格 ITF 状態列を作る。
// M4a の TS コアはまだない（M4a-T02）ので、次の状態はチェッカーが列挙する規則どおりの後続（f4Successors）から操作の
// ラベルで1つ選ぶ。ITF への書き出し（このファイル）とチェッカーのデコードは別に書くので、両者の食い違いは見つかる。
// 規則そのものの独立な確認は、TLC が生成した固定フィクスチャ（tests/mbt/fixtures/m4a-witnesses）をチェッカーが受理することで行う。
import { f4Successors, initialF4State } from "../../../scripts/f4-domestic-witness.mjs"

export type ItfState = Record<string, any>
export type F4TestInstance = "f4_mbt" | "f4_main" | "f4_two_turns" | "f4_recruit" | "f4_witnesses_main" | "f4_witnesses_facility" | "f4_witnesses_crit"

const int = (n: number) => ({ "#bigint": String(n) })
const unit = { "#tup": [] }
const tag = (name: string) => ({ tag: name, value: unit })
const intSet = (xs: readonly number[]) => ({ "#set": [...xs].sort((a, b) => a - b).map(int) })
const PLAYERS = ["A", "B"] as const
const UNIT_IDS = ["A0", "A1", "A2", "B0", "B1", "B2"] as const

/** チェッカーの状態表現を F4 の19変数（観測16＋補助3）の ITF 状態にする。 */
export function toItfState(s: any, module: F4TestInstance): ItfState {
  const v = (name: string) => `${module}::f4_machine::${name}`
  const byPlayer = (f: (p: string) => unknown) => ({ "#map": PLAYERS.map((p) => [p, f(p)]) })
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
    [v("tiles")]: {
      "#map": Object.keys(s.tiles).map(Number).sort((a, b) => a - b).map((t) => {
        const tile = s.tiles[t]
        return [int(t), {
          defenseFacility: tile.defenseFacility, economicFacility: tile.economicFacility, harvestedThisTurn: tile.harvestedThisTurn,
          hasRoad: tile.hasRoad, owner: tile.owner === null ? { tag: "None", value: unit } : { tag: "Some", value: tile.owner },
          ruinsExplored: tile.ruinsExplored, scienceFacility: tile.scienceFacility, traffic: int(tile.traffic),
        }]
      }),
    },
    [v("treasury")]: byPlayer((p) => int(s.treasury[p])),
    [v("science")]: byPlayer((p) => int(s.science[p])),
    [v("exploredRuinsCount")]: byPlayer((p) => int(s.exploredRuinsCount[p])),
    [v("connectedTiles")]: byPlayer((p) => intSet(s.connectedTiles[p])),
    [v("defeatedEnemyCount")]: byPlayer((p) => int(s.defeatedEnemyCount[p])),
    [v("vpBreakdown")]: s.vpBreakdown === null
      ? tag("NoVp")
      : {
          tag: "VpOf",
          value: byPlayer((p) => {
            const r = s.vpBreakdown[p]
            return Object.fromEntries(Object.keys(r).sort().map((k) => [k, int(r[k])]))
          }),
        },
    // 補助変数は形だけ（チェッカーは読まない）。
    [v("lastAction")]: { kind: tag("NoAction") },
    [v("frozen")]: { "#set": [] },
    [v("history")]: { recruitedActed: false },
  }
}

/**
 * 操作: 移動 "A1>2"・攻撃 "A1*8"（クリティカルは "A1*8!"）・建設 "A1+E" / "A1+S" / "A1+D"・徴兵 "rec"・手番終了 "end"・
 * 決着後の無変化 "stay"。
 */
export type Op = string

const FACILITY: Record<string, string> = { E: "Economic", S: "Science", D: "Defense" }

/** チェッカーの後続から操作に合うものを1つ選ぶ。 */
function pick(instance: F4TestInstance, state: any, op: Op): any {
  const candidates = f4Successors(instance, state) as { transition: any; next: any }[]
  const move = /^([AB][012])>(\d+)$/.exec(op)
  const attack = /^([AB][012])\*(\d+)(!?)$/.exec(op)
  const build = /^([AB][012])\+([ESD])$/.exec(op)
  const hit = candidates.filter(({ transition: t }) => {
    if (op === "end") return t.kind === "end"
    if (op === "stay") return t.kind === "stay"
    if (op === "rec") return t.kind === "recruit"
    if (move) return t.kind === "move" && t.unit === move[1] && t.to === Number(move[2])
    if (attack) return t.kind === "attack" && t.unit === attack[1] && t.to === Number(attack[2]) && t.crit === (attack[3] === "!")
    if (build) return t.kind === "build" && t.unit === build[1] && t.facility === FACILITY[build[2] as string]
    throw new Error(`知らない操作 ${op}`)
  })
  if (hit.length !== 1) throw new Error(`${op} に合う後続が ${hit.length} 個あります`)
  return (hit[0] as { next: any }).next
}

/** 初期状態から操作を順に適用し、各状態の ITF を返す。合う後続がない操作は例外。 */
export function play(instance: F4TestInstance, ops: readonly Op[]): ItfState[] {
  let state = initialF4State(instance)
  const out = [toItfState(state, instance)]
  for (const op of ops) {
    state = pick(instance, state, op)
    out.push(toItfState(state, instance))
  }
  return out
}

export const ends = (n: number): Op[] => Array.from({ length: n }, () => "end")

/** 状態 i の変数 name（末尾名）を書き換えた複製。 */
export function patch(states: readonly ItfState[], i: number, name: string, fn: (value: any) => any): ItfState[] {
  const copy = structuredClone(states) as ItfState[]
  const key = Object.keys(copy[i]!).find((k) => k.endsWith(`::${name}`))!
  copy[i]![key] = fn(copy[i]![key])
  return copy
}

/** 状態 from 以降のすべてで、変数 name を書き換えた複製。 */
export function patchFrom(states: readonly ItfState[], from: number, name: string, fn: (value: any) => any): ItfState[] {
  let copy = [...states]
  for (let i = from; i < states.length; i++) copy = patch(copy, i, name, fn)
  return copy
}

/** #map の値を引く（キーは文字列か #bigint）。 */
export function entry(map: any, key: string | number): any {
  const found = (map["#map"] as [any, any][]).find(([k]) => (typeof k === "string" ? k === key : k["#bigint"] === String(key)))
  if (found === undefined) throw new Error(`キー ${key} がありません`)
  return found[1]
}
