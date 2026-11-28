// F0 Witness チェッカー（scripts/f0-mvp-witness.mjs）の単体テスト用に、TS コア（src/core）で状態列を作り、
// F0 モデル（formal/f0_mvp_integrated.qnt の f0_mvp_machine）と同じ形の厳格 ITF 状態へ書き出す。
// チェッカーは独立に書いた JS の規則なので、TS コアで作った状態列を受け入れるかどうかで両者の食い違いも見つかる。
// 補助変数（lastAction・frozen・history）は形だけの値を書く（チェッカーは読まない）。
import { attackUnit, createInitialState, endPlayerTurn, stepUnit } from "../../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import { createRuleConfig } from "../../../src/core/ruleset.ts"
import { PLAYER_IDS, UNIT_IDS } from "../../../src/core/types.ts"
import type { UnitId } from "../../../src/core/types.ts"

export type ItfState = Record<string, any>

export const F0_TEST_INSTANCES = {
  f0_mvp_main: { maxTurns: 2, economicVictoryTiles: 4, economicVictoryTreasury: 6 },
  f0_witnesses_main: { maxTurns: 3, economicVictoryTiles: 4, economicVictoryTreasury: 6 },
  f0_witnesses_ten: { maxTurns: 10, economicVictoryTiles: 5, economicVictoryTreasury: 40 },
} as const
export type F0TestInstance = keyof typeof F0_TEST_INSTANCES

const int = (n: number) => ({ "#bigint": String(n) })
const unit = { "#tup": [] }
const tag = (name: string) => ({ tag: name, value: unit })
const intSet = (xs: readonly number[]) => ({ "#set": [...xs].sort((a, b) => a - b).map(int) })
const REASON: Record<string, string> = { None: "NoReason", Draw: "DrawResult" }

/** エンジンの状態を F0 の16変数（観測13＋補助3）の ITF 状態にする。 */
export function toItfState(s: EngineState, module: F0TestInstance = "f0_witnesses_main"): ItfState {
  const v = (name: string) => `${module}::f0_mvp_machine::${name}`
  const byPlayer = (f: (p: (typeof PLAYER_IDS)[number]) => unknown) => ({ "#map": PLAYER_IDS.map((p) => [p, f(p)]) })
  return {
    [v("turn")]: int(s.turn),
    [v("activePlayer")]: s.activePlayer,
    [v("phase")]: tag(s.phase),
    [v("remainingSlots")]: int(s.remainingSlots),
    [v("status")]: tag(s.status),
    [v("winner")]: tag(s.winner),
    [v("victoryReason")]: tag(REASON[s.victoryReason] ?? s.victoryReason),
    [v("units")]: {
      "#map": UNIT_IDS.map((id) => {
        const u = s.units[id]
        return [id, {
          actedThisTurn: u.actedThisTurn, hasMovedThisTurn: u.hasMovedThisTurn, hp: int(u.hp), mp: int(u.mp), owner: u.owner,
          pos: int(u.pos), stationedAtTurnStart: int(u.stationedAtTurnStart), visitedThisTurn: intSet(u.visitedThisTurn),
        }]
      }),
    },
    [v("tiles")]: {
      "#map": s.board.graph.tileIds.map((t) => {
        const tile = s.tiles[t]!
        return [int(t), {
          harvestedThisTurn: tile.harvestedThisTurn, hasRoad: tile.hasRoad,
          owner: tile.owner === null ? { tag: "None", value: unit } : { tag: "Some", value: tile.owner }, traffic: int(tile.traffic),
        }]
      }),
    },
    [v("treasury")]: byPlayer((p) => int(s.treasury[p])),
    [v("connectedTiles")]: byPlayer((p) => intSet(s.connectedTiles[p])),
    [v("defeatedEnemyCount")]: byPlayer((p) => int(s.defeatedEnemyCount[p])),
    [v("vpBreakdown")]: s.vpBreakdown === null
      ? tag("NoVp")
      : {
          tag: "VpOf",
          value: byPlayer((p) => {
            const r = s.vpBreakdown![p]
            return {
              connectedTiles: int(r.connectedTiles), defeatedEnemies: int(r.defeatedEnemies), enclaveTiles: int(r.enclaveTiles),
              total: int(r.total), treasury: int(r.treasury),
            }
          }),
        },
    [v("lastAction")]: { kind: tag("NoAction") },
    [v("frozen")]: { "#set": [] },
    [v("history")]: { endedAfterKill: false },
  }
}

/** 操作: 移動 "A1>1"・攻撃 "A1*2"・手番終了 "end"・決着後の無変化 "stay"。 */
export type Op = string

/** 初期状態から操作を順に適用し、各状態の ITF を返す。拒否された操作は例外。 */
export function play(module: F0TestInstance, ops: readonly Op[]): ItfState[] {
  let state = createInitialState("grid2x4_hex", createRuleConfig(F0_TEST_INSTANCES[module]))
  const out = [toItfState(state, module)]
  for (const op of ops) {
    if (op === "stay") {
      out.push(toItfState(state, module))
      continue
    }
    let result: CommandResult
    const move = /^([AB][01])>(\d+)$/.exec(op)
    const attack = /^([AB][01])\*(\d+)$/.exec(op)
    if (op === "end") result = endPlayerTurn(state)
    else if (move) result = stepUnit(state, move[1] as UnitId, Number(move[2]))
    else if (attack) result = attackUnit(state, attack[1] as UnitId, Number(attack[2]))
    else throw new Error(`知らない操作 ${op}`)
    if (!result.ok) throw new Error(`${op} が拒否された: ${result.reason}`)
    state = result.state
    out.push(toItfState(state, module))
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

/** #map の値を引く（キーは文字列か #bigint）。 */
export function entry(map: any, key: string | number): any {
  const found = (map["#map"] as [any, any][]).find(([k]) => (typeof k === "string" ? k === key : k["#bigint"] === String(key)))
  if (found === undefined) throw new Error(`キー ${key} がありません`)
  return found[1]
}
