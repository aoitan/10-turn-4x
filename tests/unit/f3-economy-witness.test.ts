import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import {
  checkEconomyWitness,
  classifyEconomyTransitions,
  describeEconomyTrace,
  ECONOMY_WITNESS_BOARD,
  ECONOMY_WITNESS_NAMES,
  checkEconomyWitnessText,
} from "../../scripts/f3-economy-witness.mjs"

// M3 F3（経済・自動回復・経済勝利・10T VP 決着）の Witness チェッカーの単体テスト。
// テスト内の小さな組み立て器（チェッカーとは別に書いた規則。補給接続は再帰の到達、精算は手順を素直に書き下す）で
// ITF 形式の状態列を作り、正例（事象が起きる）・負例（よく似ているが起きない）・偽造（規則で説明できない）を対にする。
// 組み立て器は補助変数（台帳・精算記録など）も書くが、チェッカーはそれを読まないこと（偽の値で結果が変わらないこと）も確かめる。

type Owner = string | null
type Unit = { owner: string; pos: number; hp: number; mp: number; turnStartPos: number }
type Tile = { owner: Owner; harvested: boolean }
type State = {
  turn: number
  activePlayer: string
  status: string
  winner: string
  victoryReason: string
  units: Record<string, Unit>
  tiles: Record<number, Tile>
  treasury: Record<string, number>
  defeats: Record<string, number>
  connected: Record<string, number[]>
}
type Board = {
  terrain: string[]
  edges: [number, number][]
  roads: number[]
  capitals: Record<string, number>
  owners: Owner[]
  place: Record<string, number>
  maxTurns: number
  ecoTiles: number
  ecoTreasury: number
}

// formal/f3_economy_turn.qnt の ECO_TREE7（6 - 0(A首都) - 1 - 2(海・航路) - 3 - 4(B首都)、2 - 5）。
const MAIN: Board = {
  terrain: ["Land", "Land", "Sea", "Land", "Land", "Land", "Land"],
  edges: [[0, 6], [0, 1], [1, 2], [2, 3], [3, 4], [2, 5]],
  roads: [2],
  capitals: { A: 0, B: 4 },
  owners: ["A", null, null, "B", "B", "B", null],
  place: { A0: 0, A1: 1, B0: 4, B1: 3 },
  maxTurns: 3, ecoTiles: 3, ecoTreasury: 8,
}
// ECO_LINE4（0(A首都) - 1 - 2 - 3(B首都)）、2部隊・10ターン。
const TEN: Board = {
  terrain: ["Land", "Land", "Land", "Land"],
  edges: [[0, 1], [1, 2], [2, 3]],
  roads: [],
  capitals: { A: 0, B: 3 },
  owners: ["A", null, null, "B"],
  place: { A0: 0, B0: 3 },
  maxTurns: 10, ecoTiles: 3, ecoTreasury: 30,
}

const clone = (s: State): State => structuredClone(s)
const adjacent = (b: Board, x: number, y: number) => b.edges.some(([s, t]) => (s === x && t === y) || (s === y && t === x))
const other = (p: string) => (p === "A" ? "B" : "A")
const alive = (u: Unit) => u.pos !== -1

// 組み立て器側の補給接続（再帰的な到達）。
function supply(b: Board, s: State, p: string): number[] {
  const pass = (t: number) => {
    const tile = s.tiles[t] as Tile
    const enemy = Object.values(s.units).some((u) => u.owner !== p && u.pos === t)
    return !enemy && (tile.owner === p || (tile.owner === null && b.roads.includes(t)))
  }
  const reach = new Set<number>()
  const visit = (t: number) => {
    if (reach.has(t) || !pass(t)) return
    reach.add(t)
    b.terrain.forEach((_, u) => { if (adjacent(b, t, u)) visit(u) })
  }
  visit(b.capitals[p] as number)
  return [...reach].filter((t) => s.tiles[t]?.owner === p).sort((x, y) => x - y)
}
const withSupply = (b: Board, s: State): State => { s.connected = { A: supply(b, s, "A"), B: supply(b, s, "B") }; return s }

function initial(b: Board): State {
  const units = Object.fromEntries(Object.entries(b.place).map(([id, pos]) =>
    [id, { owner: id.slice(0, 1), pos, hp: 4, mp: id.startsWith("A") ? 2 : 0, turnStartPos: pos }]))
  return withSupply(b, {
    turn: 1, activePlayer: "A", status: "Playing", winner: "NoWinner", victoryReason: "NoReason", units,
    tiles: Object.fromEntries(b.owners.map((owner, t) => [t, { owner, harvested: false }])),
    treasury: { A: 0, B: 0 }, defeats: { A: 0, B: 0 }, connected: {},
  })
}

function move(b: Board, prev: State, id: string, to: number): State {
  const s = clone(prev)
  const u = s.units[id] as Unit
  Object.assign(u, { pos: to, mp: u.mp - 1 })
  return withSupply(b, s)
}

function attack(b: Board, prev: State, id: string, target: number): State {
  const s = clone(prev)
  const a = s.units[id] as Unit
  const [did, d] = Object.entries(s.units).find(([, u]) => u.owner !== a.owner && u.pos === target) as [string, Unit]
  if (d.hp <= 2) {
    s.units[did] = { ...d, pos: -1, hp: 0, mp: 0, turnStartPos: -1 }
    Object.assign(a, { pos: target, mp: 0 })
    ;(s.defeats as any)[a.owner] += 1
  } else {
    d.hp -= 2
    if (a.hp <= 2) { s.units[id] = { ...a, pos: -1, hp: 0, mp: 0, turnStartPos: -1 }; (s.defeats as any)[other(a.owner)] += 1 }
    else Object.assign(a, { hp: a.hp - 2, mp: 0 })
  }
  return withSupply(b, s)
}

function vp(b: Board, s: State, p: string) {
  const owned = Object.keys(s.tiles).filter((t) => b.terrain[Number(t)] === "Land" && s.tiles[Number(t)]?.owner === p).length
  const c = (s.connected[p] as number[]).length
  return 4 * c + 2 * (owned - c) + (s.treasury[p] as number) + 4 * (s.defeats[p] as number)
}

function end(b: Board, prev: State): State {
  const s = clone(prev)
  const p = s.activePlayer
  const finish = (winner: string, reason: string) => {
    for (const u of Object.values(s.units)) Object.assign(u, { mp: 0, turnStartPos: u.pos })
    return withSupply(b, { ...s, status: "Finished", winner, victoryReason: reason })
  }
  // ① 領有確定＋先着
  for (const u of Object.values(s.units)) {
    if (u.owner !== p || !alive(u) || b.terrain[u.pos] !== "Land") continue
    const tile = s.tiles[u.pos] as Tile
    if (tile.owner !== p) {
      tile.owner = p
      if (!tile.harvested) { tile.harvested = true; (s.treasury as any)[p] += 1 }
    }
  }
  withSupply(b, s)
  // ③ 首都陥落
  const aFell = s.tiles[b.capitals["A"] as number]?.owner === "B"
  const bFell = s.tiles[b.capitals["B"] as number]?.owner === "A"
  if (aFell || bFell) return finish(aFell && bFell ? "Draw" : bFell ? "WinnerA" : "WinnerB", "CapitalFall")
  // ④ 安定生産
  for (const [t, tile] of Object.entries(s.tiles)) {
    if (b.terrain[Number(t)] !== "Land" || tile.owner !== p || tile.harvested) continue
    ;(s.treasury as any)[p] += (s.connected[p] as number[]).includes(Number(t)) ? 2 : 1
    tile.harvested = true
  }
  // ⑤ 自動回復
  for (const u of Object.values(s.units)) if (u.owner === p && alive(u) && (s.connected[p] as number[]).includes(u.pos) && u.hp < 4) u.hp += 1
  // ⑥ 経済勝利
  const eco = (q: string) => (s.connected[q] as number[]).length >= b.ecoTiles && (s.treasury[q] as number) >= b.ecoTreasury
  if (eco("A") || eco("B")) return finish(eco("A") && eco("B") ? "Draw" : eco("A") ? "WinnerA" : "WinnerB", "EconomicVictory")
  // ⑦ 10T VP
  if (p === "B" && s.turn >= b.maxTurns) {
    const keys: [number, number][] = [[vp(b, s, "A"), vp(b, s, "B")],
      [(s.connected["A"] as number[]).length, (s.connected["B"] as number[]).length], [s.treasury["A"] as number, s.treasury["B"] as number]]
    const d = keys.find(([x, y]) => x !== y)
    return finish(d === undefined ? "Draw" : d[0] > d[1] ? "WinnerA" : "WinnerB", "VpVictory")
  }
  // ⑧ 手番交代
  const next = other(p)
  for (const u of Object.values(s.units)) Object.assign(u, { mp: u.owner === next && alive(u) ? 2 : 0, turnStartPos: u.pos })
  if (p === "B") { s.turn += 1; for (const tile of Object.values(s.tiles)) tile.harvested = false }
  s.activePlayer = next
  return withSupply(b, s)
}

type Op = ["m" | "a", string, number] | "end"
function play(b: Board, ops: Op[], start: State = initial(b)): State[] {
  const states = [start]
  for (const op of ops) {
    const prev = states.at(-1) as State
    states.push(op === "end" ? end(b, prev) : op[0] === "m" ? move(b, prev, op[1], op[2]) : attack(b, prev, op[1], op[2]))
  }
  return states
}
const ends = (n: number): Op[] => Array.from({ length: n }, () => "end" as const)

// ---- ITF への書き出し（Apalache / 変換器の出力と同じ表現） ----
const int = (n: number) => ({ "#bigint": String(n) })
const unit = { "#tup": [] }
const tag = (t: string) => ({ tag: t, value: unit })
const ownerItf = (o: Owner) => (o === null ? { tag: "None", value: unit } : { tag: "Some", value: o })
const byPlayer = (r: Record<string, number>) => ({ "#map": Object.entries(r).map(([p, n]) => [p, int(n)]) })

function toItf(s: State, aux: Record<string, unknown> = {}): Record<string, unknown> {
  const tileKeys = Object.keys(s.tiles).map(Number)
  return {
    turn: int(s.turn),
    activePlayer: s.activePlayer,
    status: tag(s.status),
    winner: tag(s.winner),
    victoryReason: tag(s.victoryReason),
    units: { "#map": Object.entries(s.units).map(([id, u]) => [id, {
      owner: u.owner, pos: int(u.pos), hp: int(u.hp), mp: int(u.mp), turnStartPos: int(u.turnStartPos),
    }]) },
    tiles: { "#map": Object.entries(s.tiles).map(([t, tile]) => [int(Number(t)), { owner: ownerItf(tile.owner), harvested: tile.harvested }]) },
    treasury: byPlayer(s.treasury),
    defeats: byPlayer(s.defeats),
    connected: { "#map": Object.entries(s.connected).map(([p, ts]) => [p, { "#set": ts.map(int) }]) },
    // 補助変数（チェッカーは読まない）。
    firstArrivalCountThisTurn: { "#map": tileKeys.map((t) => [int(t), int(0)]) },
    turnStartTreasury: byPlayer({ A: 0, B: 0 }),
    lastSettlement: { player: "A" },
    ...aux,
  }
}
const itf = (states: State[]) => states.map((s) => toItf(s))

// ---- シナリオ（formal/witnesses/f3_witnesses.qnt の run テストと同じ操作列） ----
const W01_OPS: Op[] = [
  ["m", "A1", 2], ["a", "A1", 3], "end", ["a", "B1", 2], ["m", "B0", 3], "end",
  ["m", "A0", 1], "end", ["a", "B1", 1], ["m", "B0", 2], ["a", "B0", 1], "end",
]
const W02_OPS: Op[] = [["m", "A1", 2], ["m", "A1", 5], "end", "end", ["m", "A0", 6], "end"]
const W03_OPS: Op[] = [
  ["m", "A1", 2], ["a", "A1", 3], "end", "end", ["m", "A0", 1], ["m", "A1", 5], "end",
  ["m", "B1", 2], ["a", "B1", 1], "end", "end",
]
const W04_OPS: Op[] = [["m", "A0", 6], "end", "end", "end"]
const W05_OPS: Op[] = [["m", "A0", 6], ["m", "A1", 2], "end", "end", "end", "end", ["m", "A1", 1], "end"]
const W06_OPS: Op[] = ends(20)

const SCENARIOS = [
  ["W3-01", MAIN, W01_OPS],
  ["W3-02", MAIN, W02_OPS],
  ["W3-03", MAIN, W03_OPS],
  ["W3-04", MAIN, W04_OPS],
  ["W3-05", MAIN, W05_OPS],
  ["W3-06", TEN, W06_OPS],
] as const

const notConfirmed = /事象が反例の状態遷移で確認できません/

describe("f3-economy-witness: 一覧", () => {
  it("W3-01〜W3-06 と盤面の対応", () => {
    expect(ECONOMY_WITNESS_NAMES).toEqual(["W3-01", "W3-02", "W3-03", "W3-04", "W3-05", "W3-06"])
    expect(ECONOMY_WITNESS_BOARD).toEqual({ "W3-01": "main", "W3-02": "main", "W3-03": "main", "W3-04": "main", "W3-05": "main", "W3-06": "ten" })
  })

  it("定義されていない名前・空の状態列は拒否する", () => {
    expect(() => checkEconomyWitness("W3-99", itf(play(MAIN, [])))).toThrow(/定義されていません/)
    expect(() => checkEconomyWitness("W3-01", [])).toThrow(/状態がありません/)
  })
})

describe("f3-economy-witness: 遷移の分類", () => {
  it("移動・攻撃・手番終了を1つずつ分類し、手番終了の精算を返す", () => {
    const t = classifyEconomyTransitions(itf(play(MAIN, W01_OPS)), "main")
    expect(t.map((x) => x.kind)).toEqual(["move", "attack", "end", "attack", "move", "end", "move", "end", "attack", "move", "attack", "end"])
    expect(t[1]).toMatchObject({ kind: "attack", unit: "A1", from: 2, to: 3 })
    const aEnd = t[7] as any
    expect(aEnd).toMatchObject({ kind: "end", player: "A" })
    expect(aEnd.settlement.first).toEqual({ 1: 1 })
    expect(aEnd.settlement.stable).toEqual({ 0: 2 })
  })

  it("決着後は無変化だけを受け入れる", () => {
    const states = play(MAIN, W04_OPS)
    const finished = states.at(-1) as State
    expect(finished).toMatchObject({ status: "Finished", winner: "WinnerA", victoryReason: "EconomicVictory" })
    expect(classifyEconomyTransitions(itf([...states, finished]), "main").at(-1)?.kind).toBe("stay")
  })

  it("describeEconomyTrace は操作列と結果を1行で書く", () => {
    expect(describeEconomyTrace(itf(play(MAIN, W04_OPS)), "main"))
      .toMatch(/反例5状態（ECO_TREE7）、T2 Finished\/WinnerA\/EconomicVictory、資金 A10・B6、移動 A0 0→6 \/ 手番終了\(A\)/)
  })
})

describe("f3-economy-witness: 正例", () => {
  it.each(SCENARIOS)("%s の事象を確認する", (name, board, ops) => {
    expect(checkEconomyWitness(name, itf(play(board, ops)))).toMatch(/^反例/)
  })

  it("W3-06: VP で A が勝つ 10T 決着も確認する", () => {
    expect(checkEconomyWitness("W3-06", itf(play(TEN, [["m", "A0", 1], ...ends(20)])))).toMatch(/WinnerA\/VpVictory/)
  })

  it("補助変数を偽っても結果は変わらない（チェッカーは補助変数を読まない）", () => {
    const states = play(MAIN, W02_OPS).map((s) => toItf(s, {
      turnIncomeLedger: "偽", firstArrivalCountThisTurn: { "#map": [] }, turnStartTreasury: null, frozen: 42,
      lastSettlement: { player: "B", first: { "#map": [] } },
    }))
    expect(checkEconomyWitness("W3-02", states)).toMatch(/^反例/)
  })
})

describe("f3-economy-witness: 負例（よく似ているが事象が起きない）", () => {
  it("W3-01: A が先着収穫した手番末で止まる（B の奪還がない）", () => {
    expect(() => checkEconomyWitness("W3-01", itf(play(MAIN, W01_OPS.slice(0, 8))))).toThrow(notConfirmed)
  })

  it("W3-01: 前のターンに A が取った B の初期領 5 を B が奪い返す（中立マスではない）", () => {
    const states = play(MAIN, [["m", "A1", 2], ["a", "A1", 3], "end", "end", ["m", "A1", 5], "end", ["m", "B1", 2], ["a", "B1", 5], "end"])
    const last = states.at(-1) as State
    expect(last.tiles[5]).toMatchObject({ owner: "B" })
    expect(() => checkEconomyWitness("W3-01", itf(states))).toThrow(notConfirmed)
  })

  it("W3-02: 飛び地のない手番末", () => {
    expect(() => checkEconomyWitness("W3-02", itf(play(MAIN, [["m", "A0", 6], "end"])))).toThrow(notConfirmed)
  })

  it("W3-03: 接続領での回復だけ（飛び地の負傷部隊がいない）", () => {
    expect(() => checkEconomyWitness("W3-03", itf(play(MAIN, W03_OPS.slice(0, 7))))).toThrow(notConfirmed)
  })

  it("W3-04: 同時経済勝利の Draw は片方の経済勝利ではない", () => {
    expect(() => checkEconomyWitness("W3-04", itf(play(MAIN, W05_OPS)))).toThrow(notConfirmed)
  })

  it("W3-05: 片方だけの経済勝利は Draw ではない", () => {
    expect(() => checkEconomyWitness("W3-05", itf(play(MAIN, W04_OPS)))).toThrow(notConfirmed)
  })

  it("W3-06: 10T 前の経済勝利は VP 決着ではない", () => {
    const states = play(TEN, [["m", "A0", 1], "end", "end", ["m", "A0", 2], ...ends(9)])
    expect(states.at(-1)).toMatchObject({ status: "Finished", victoryReason: "EconomicVictory" })
    expect(() => checkEconomyWitness("W3-06", itf(states))).toThrow(notConfirmed)
  })

  it("W3-06: 10T の B 手番末より前（まだ進行中）", () => {
    expect(() => checkEconomyWitness("W3-06", itf(play(TEN, ends(19))))).toThrow(notConfirmed)
  })

  it("main の操作列を ten の Witness として渡すと拒否する", () => {
    expect(() => checkEconomyWitness("W3-06", itf(play(MAIN, W04_OPS)))).toThrow()
  })
})

describe("f3-economy-witness: 偽造（規則で説明できない状態列）", () => {
  const forgeLast = (board: Board, ops: Op[], edit: (s: State) => void, recompute = true) => {
    const states = play(board, ops)
    const last = states.at(-1) as State
    edit(last)
    if (recompute) withSupply(board, last)
    return itf(states)
  }

  it("状態0が初期状態と違う", () => {
    const states = play(MAIN, W04_OPS)
    const s0 = clone(states[0] as State)
    ;(s0.treasury as any).A = 1
    expect(() => checkEconomyWitness("W3-04", itf([s0, ...states.slice(1)]))).toThrow(/初期状態と一致しません/)
  })

  it("先着ボーナスを二重に与える（同ターンの奪還で B にも +1）", () => {
    expect(() => checkEconomyWitness("W3-01", forgeLast(MAIN, W01_OPS, (s) => { (s.treasury as any).B += 1 }))).toThrow(/説明できません/)
  })

  it("収穫済みのマスに安定生産を重ねる（資金 +2）", () => {
    expect(() => checkEconomyWitness("W3-02", forgeLast(MAIN, W02_OPS, (s) => { (s.treasury as any).A += 2 }))).toThrow(/説明できません/)
  })

  it("飛び地を接続扱いにして +2 にする", () => {
    expect(() => checkEconomyWitness("W3-02", forgeLast(MAIN, W02_OPS, (s) => { (s.treasury as any).A += 1 }))).toThrow(/説明できません/)
  })

  it("B の手番末で収穫済みを解除しない", () => {
    const states = play(MAIN, [["m", "A0", 6], "end", "end"])
    for (const tile of Object.values((states.at(-1) as State).tiles)) if (tile.owner === "A") tile.harvested = true
    expect(() => classifyEconomyTransitions(itf(states), "main")).toThrow(/説明できません/)
  })

  it("飛び地の負傷部隊を回復させる", () => {
    expect(() => checkEconomyWitness("W3-03", forgeLast(MAIN, W03_OPS, (s) => { (s.units["A1"] as Unit).hp += 1 }, false))).toThrow(/説明できません/)
  })

  it("回復で初期 HP を超える", () => {
    const states = play(MAIN, [["m", "A0", 6], "end"])
    ;((states.at(-1) as State).units["A0"] as Unit).hp = 5
    expect(() => classifyEconomyTransitions(itf(states), "main")).toThrow(/hp 5/)
  })

  it("首都陥落の手番末に安定生産を入れる（M3-05 ③）", () => {
    const ops: Op[] = [["m", "A0", 6], ["m", "A1", 2], ["a", "A1", 3], "end", ["a", "B1", 2], "end", "end", ["m", "B1", 1], ["m", "B1", 0], "end"]
    const states = play(MAIN, ops)
    expect(states.at(-1)).toMatchObject({ status: "Finished", victoryReason: "CapitalFall", winner: "WinnerB" })
    expect(classifyEconomyTransitions(itf(states), "main")).toHaveLength(ops.length)
    ;((states.at(-1) as State).treasury as any).B += 6
    expect(() => classifyEconomyTransitions(itf(states), "main")).toThrow(/説明できません/)
  })

  it("10T の B 手番末で決着せずに続ける（停留・次ターン）", () => {
    const states = play(TEN, ends(19))
    const last = states.at(-1) as State
    const stalled = clone(last)
    expect(() => classifyEconomyTransitions(itf([...states, stalled]), "ten")).toThrow(/説明できません/)
    const continued = clone(last)
    Object.assign(continued, { turn: 11, activePlayer: "A" })
    expect(() => classifyEconomyTransitions(itf([...states, continued]), "ten")).toThrow()
  })

  it("VP の勝者を偽る", () => {
    expect(() => checkEconomyWitness("W3-06", forgeLast(TEN, W06_OPS, (s) => { s.winner = "WinnerA" }, false))).toThrow(/説明できません/)
  })

  it("決着後に資金を書き換える（P-11）", () => {
    const states = play(MAIN, W04_OPS)
    const thawed = clone(states.at(-1) as State)
    ;(thawed.treasury as any).A += 1
    expect(() => classifyEconomyTransitions(itf([...states, thawed]), "main")).toThrow(/説明できません/)
  })

  it("補給接続を偽る（航路上の敵部隊の遮断を無視する）", () => {
    const states = play(MAIN, [["m", "A1", 2]])
    ;(states.at(-1) as State).connected["B"] = [3, 4, 5]
    expect(() => classifyEconomyTransitions(itf(states), "main")).toThrow(/独立に再計算した補給接続/)
  })

  it("海マスを領有する（C-02）", () => {
    const states = play(MAIN, [["m", "A1", 2], "end"])
    ;((states.at(-1) as State).tiles[2] as Tile).owner = "A"
    expect(() => classifyEconomyTransitions(itf(states), "main")).toThrow(/陸でないマス2 が領有されています/)
  })

  it("手番開始のマスへ戻る（往復禁止）", () => {
    const states = play(MAIN, [["m", "A0", 6]])
    const forged = move(MAIN, states.at(-1) as State, "A0", 0)
    expect(() => classifyEconomyTransitions(itf([...states, forged]), "main")).toThrow(/説明できません/)
  })

  it("手番を飛ばして相手の部隊を動かす", () => {
    const s0 = initial(MAIN)
    expect(() => classifyEconomyTransitions(itf([s0, move(MAIN, s0, "B1", 2)]), "main")).toThrow()
  })

  it("生 ITF の重複キー・異型キー・未知タグ・欠けた変数・余分な項目を拒否する", () => {
    const base = itf(play(MAIN, []))
    const dupTiles = structuredClone(base)
    const tiles = (dupTiles[0] as any).tiles["#map"]
    tiles.push(tiles[0])
    expect(() => checkEconomyWitness("W3-04", dupTiles)).toThrow(/重複/)
    const strKey = structuredClone(base)
    ;(strKey[0] as any).tiles["#map"][0][0] = "0"
    expect(() => checkEconomyWitness("W3-04", strKey)).toThrow()
    const badTag = structuredClone(base)
    ;(badTag[0] as any).victoryReason = { tag: "TimeUp", value: unit }
    expect(() => checkEconomyWitness("W3-04", badTag)).toThrow(/いずれでもありません/)
    const timeUp = structuredClone(base)
    ;(timeUp[0] as any).winner = { tag: "TimeUp", value: unit }
    expect(() => checkEconomyWitness("W3-04", timeUp)).toThrow(/いずれでもありません/)
    const missing = structuredClone(base)
    delete (missing[0] as any).defeats
    expect(() => checkEconomyWitness("W3-04", missing)).toThrow(/変数 defeats がありません/)
    const extraField = structuredClone(base)
    ;(extraField[0] as any).units["#map"][0][1].acted = false
    expect(() => checkEconomyWitness("W3-04", extraField)).toThrow(/キー/)
  })
})

// npm run quint:check / quint:verify:f3 が生成した ITF があれば、独立チェッカーで確かめる（なければ飛ばす）。
const ROOT = join(import.meta.dirname, "../..")
const readStates = (path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8")).states as Record<string, unknown>[]

describe("f3-economy-witness: 生成済みの ITF", () => {
  it.each([["artifacts/m3-run-f3-main.itf.json", "main"], ["artifacts/m3-run-f3-ten.itf.json", "ten"]])(
    "%s のランダム実行を1ステップずつ分類できる", (path, board) => {
      if (!existsSync(join(ROOT, path))) return
      const states = readStates(path)
      expect(classifyEconomyTransitions(states, board)).toHaveLength(states.length - 1)
    })

  it.each(ECONOMY_WITNESS_NAMES)("artifacts/m3-witnesses/%s.itf.json の事象を確認する", (name) => {
    const path = `artifacts/m3-witnesses/${name}.itf.json`
    if (!existsSync(join(ROOT, path))) return
    expect(checkEconomyWitness(name, readStates(path))).toMatch(/^反例/)
  })
})

// M3-A01-S03: 生 ITF テキストの JSON メンバー重複は、JSON.parse の上書きより前に拒否する。
describe("f3-economy-witness.mjs: 生 ITF テキストの重複メンバー", () => {
  const text = () => JSON.stringify({ vars: [], states: itf(play(MAIN, W04_OPS)) })
  it("rawTextAcceptTest: 重複のないテキストは状態列版と同じく受理する", () => {
    expect(checkEconomyWitnessText("W3-04", text())).toMatch(/^反例/)
  })
  it("rawDuplicateTurnTest: 状態0の turn を重複させたテキストを拒否する（JSON.parse では元と同じ値になる）", () => {
    const forged = duplicateFirstTurn(text())
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => checkEconomyWitnessText("W3-04", forged)).toThrow(/重複/)
  })
})
