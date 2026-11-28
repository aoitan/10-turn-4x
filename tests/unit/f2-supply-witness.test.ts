import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import {
  checkSupplyWitness,
  classifySupplyTransitions,
  describeSupplyTrace,
  SUPPLY_WITNESS_BOARD,
  SUPPLY_WITNESS_NAMES,
  checkSupplyWitnessText,
} from "../../scripts/f2-supply-witness.mjs"

// M3 F2（道路・航路と補給接続）の Witness チェッカーの単体テスト。
// テスト内の小さな組み立て器（チェッカーとは別に書いた規則と BFS）で ITF 形式の状態列を作り、
// 正例（事象が起きる）・負例（よく似ているが起きない）・偽造（規則で説明できない）を対にする。
// 組み立て器は補助変数（actualEntries など）も書くが、チェッカーはそれを読まないこと（偽の値で結果が変わらないこと）も確かめる。

type Owner = string | null
type Unit = { owner: string; pos: number; mp: number; actedThisTurn: boolean; visitedThisTurn: number[] }
type Tile = { owner: Owner; traffic: number; hasRoad: boolean }
type State = {
  turn: number
  activePlayer: string
  remainingSlots: number
  status: string
  winner: string
  units: Record<string, Unit>
  tiles: Record<number, Tile>
  connected: Record<string, number[]>
}
type Board = {
  terrain: string[]
  edges: [number, number][]
  capitals: Record<string, number>
  owners: Owner[]
  place: Record<string, number>
  seaPassable: boolean
}

const LAND: Board = {
  terrain: ["Sea", "Land", "Land", "Land", "Land", "Land", "Land", "Sea"],
  edges: [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [0, 4], [1, 4], [1, 5], [2, 5], [2, 6], [3, 6], [3, 7]],
  capitals: { A: 3, B: 4 },
  owners: [null, null, "A", "A", "B", "B", null, null],
  place: { A0: 3, A1: 2, B0: 4, B1: 5 },
  seaPassable: false,
}
const SEA: Board = {
  terrain: ["Mountain", "Sea", "Land", "Land", "Land", "Land", "Land", "Sea", "Mountain"],
  edges: [[0, 1], [1, 2], [0, 3], [1, 3], [1, 4], [2, 4], [2, 5], [3, 4], [4, 5], [3, 6], [3, 7], [4, 7], [4, 8], [5, 8], [6, 7], [7, 8]],
  capitals: { A: 2, B: 6 },
  owners: [null, null, "A", "B", null, "A", "B", null, null],
  place: { A0: 2, A1: 5, B0: 6, B1: 3 },
  seaPassable: true,
}

const clone = (s: State): State => structuredClone(s)
const adjacent = (b: Board, x: number, y: number) => b.edges.some(([s, t]) => (s === x && t === y) || (s === y && t === x))

// 組み立て器側の補給接続（再帰的な到達、チェッカーの待ち行列 BFS とは別の書き方）。
function supply(b: Board, s: State, p: string): number[] {
  const pass = (t: number) => {
    const tile = s.tiles[t] as Tile
    const enemy = Object.values(s.units).some((u) => u.owner !== p && u.pos === t)
    return !enemy && (tile.owner === p || (tile.owner === null && tile.hasRoad))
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

function withSupply(b: Board, s: State): State {
  s.connected = { A: supply(b, s, "A"), B: supply(b, s, "B") }
  return s
}

function initial(b: Board): State {
  const units = Object.fromEntries(Object.entries(b.place).map(([id, pos]) => {
    const active = id.startsWith("A")
    return [id, { owner: id.slice(0, 1), pos, mp: active ? 2 : 0, actedThisTurn: false, visitedThisTurn: active ? [pos] : [] }]
  }))
  return withSupply(b, {
    turn: 1, activePlayer: "A", remainingSlots: 2, status: "Playing", winner: "NoWinner", units,
    tiles: Object.fromEntries(b.owners.map((owner, t) => [t, { owner, traffic: 0, hasRoad: false }])), connected: {},
  })
}

function move(b: Board, prev: State, id: string, to: number): State {
  const s = clone(prev)
  const u = s.units[id] as Unit
  if (!u.actedThisTurn) s.remainingSlots -= 1
  Object.assign(u, { pos: to, mp: u.mp - 1, actedThisTurn: true, visitedThisTurn: [...u.visitedThisTurn, to].sort((x, y) => x - y) })
  const tile = s.tiles[to] as Tile
  tile.traffic = Math.min(tile.traffic + 1, 2)
  tile.hasRoad = tile.traffic >= 2
  return withSupply(b, s)
}

function end(b: Board, prev: State): State {
  const s = clone(prev)
  const p = s.activePlayer
  for (const u of Object.values(s.units)) if (u.owner === p && b.terrain[u.pos] === "Land") (s.tiles[u.pos] as Tile).owner = p
  const aFell = s.tiles[b.capitals["A"] as number]?.owner === "B"
  const bFell = s.tiles[b.capitals["B"] as number]?.owner === "A"
  const decided = aFell && bFell ? "Draw" : bFell ? "WinnerA" : aFell ? "WinnerB" : "NoWinner"
  const rest = (u: Unit) => Object.assign(u, { mp: 0, actedThisTurn: false, visitedThisTurn: [] })
  if (decided !== "NoWinner" || (p === "B" && s.turn >= 3)) {
    Object.values(s.units).forEach(rest)
    return withSupply(b, { ...s, status: "Finished", remainingSlots: 0, winner: decided === "NoWinner" ? "TimeUp" : decided })
  }
  const next = p === "A" ? "B" : "A"
  for (const u of Object.values(s.units)) {
    if (u.owner === next) Object.assign(u, { mp: 2, actedThisTurn: false, visitedThisTurn: [u.pos] })
    else rest(u)
  }
  return withSupply(b, { ...s, activePlayer: next, remainingSlots: 2, turn: p === "B" ? s.turn + 1 : s.turn })
}

type Op = [string, number] | "end"
function play(b: Board, ops: Op[], start: State = initial(b)): State[] {
  const states = [start]
  for (const op of ops) {
    const prev = states.at(-1) as State
    states.push(op === "end" ? end(b, prev) : move(b, prev, op[0], op[1]))
  }
  return states
}

// ---- ITF への書き出し（Apalache の出力と同じ表現） ----
const int = (n: number) => ({ "#bigint": String(n) })
const unit = { "#tup": [] }
const tag = (t: string) => ({ tag: t, value: unit })
const ownerItf = (o: Owner) => (o === null ? { tag: "None", value: unit } : { tag: "Some", value: o })

function toItf(s: State, aux: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    turn: int(s.turn),
    activePlayer: s.activePlayer,
    remainingSlots: int(s.remainingSlots),
    status: tag(s.status),
    winner: tag(s.winner),
    units: { "#map": Object.entries(s.units).map(([id, u]) => [id, {
      owner: u.owner, pos: int(u.pos), mp: int(u.mp), actedThisTurn: u.actedThisTurn, visitedThisTurn: { "#set": u.visitedThisTurn.map(int) },
    }]) },
    tiles: { "#map": Object.entries(s.tiles).map(([t, tile]) => [int(Number(t)), {
      owner: ownerItf(tile.owner), traffic: int(tile.traffic), hasRoad: tile.hasRoad,
    }]) },
    connected: { "#map": Object.entries(s.connected).map(([p, ts]) => [p, { "#set": ts.map(int) }]) },
    // 補助変数（チェッカーは読まない）。
    actualEntries: { "#map": Object.keys(s.tiles).map((t) => [int(Number(t)), int(0)]) },
    cutTiles: { "#map": [["A", { "#set": [] }], ["B", { "#set": [] }]] },
    ...aux,
  }
}
const itf = (states: State[]) => states.map((s) => toItf(s))

// ---- シナリオ（formal/witnesses/f2_witnesses.qnt の run テストと同じ操作列） ----
const W01_OPS: Op[] = [["A1", 1], "end", ["B1", 6], ["B1", 2], "end", ["A0", 6], ["A0", 5], "end"]
const W02_OPS: Op[] = [["A1", 1], "end", ["B1", 2]]
const W03_OPS: Op[] = [["A0", 6], ["A1", 1], "end", ["B1", 2], "end", ["A0", 5], "end"]
const W04_OPS: Op[] = [["A0", 1], "end", ["B0", 7], ["B0", 4], ["B1", 7], "end", ["A0", 3]]

describe("f2-supply-witness: 一覧", () => {
  it("W2-01〜W2-04 と盤面の対応", () => {
    expect(SUPPLY_WITNESS_NAMES).toEqual(["W2-01", "W2-02", "W2-03", "W2-04"])
    expect(SUPPLY_WITNESS_BOARD).toEqual({ "W2-01": "land", "W2-02": "land", "W2-03": "land", "W2-04": "sea" })
  })

  it("定義されていない名前・空の状態列は拒否する", () => {
    expect(() => checkSupplyWitness("W2-99", itf(play(LAND, [])))).toThrow(/定義されていません/)
    expect(() => checkSupplyWitness("W2-01", [])).toThrow(/状態がありません/)
  })
})

describe("f2-supply-witness: 遷移の分類", () => {
  it("移動・手番終了を1つずつ分類する", () => {
    const t = classifySupplyTransitions(itf(play(LAND, W01_OPS)), "land")
    expect(t.map((x) => x.kind)).toEqual(["move", "end", "move", "move", "end", "move", "move", "end"])
    expect(t[2]).toMatchObject({ kind: "move", unit: "B1", from: 5, to: 6 })
  })

  it("海解禁の盤面では海への移動を分類し、陸の盤面では海への移動を説明できない", () => {
    const sea = play(SEA, [["A0", 1]])
    expect(classifySupplyTransitions(itf(sea), "sea")[0]).toMatchObject({ kind: "move", to: 1 })
    const forged = play(LAND, [])
    const s1 = move(LAND, forged[0] as State, "A0", 7)
    expect(() => classifySupplyTransitions(itf([forged[0] as State, s1]), "land")).toThrow(/進入できるマスではありません|説明できません/)
  })

  it("決着後は無変化だけを受け入れる", () => {
    const states = play(LAND, [["A0", 6], ["A1", 1], ["A0", 2], "end", ["B1", 6], ["B1", 3], "end"])
    const finished = states.at(-1) as State
    expect(finished.status).toBe("Finished")
    expect(classifySupplyTransitions(itf([...states, finished]), "land").at(-1)?.kind).toBe("stay")
    const thawed = clone(finished)
    ;(thawed.units["A0"] as Unit).mp = 2
    expect(() => classifySupplyTransitions(itf([...states, thawed]), "land")).toThrow()
  })

  it("describeSupplyTrace は操作列を1行で書く", () => {
    expect(describeSupplyTrace(itf(play(LAND, W02_OPS)), "land")).toMatch(/反例4状態（BOARD_2X4_HEX）.*移動 A1 2→1 \/ 手番終了\(A\) \/ 移動 B1 5→2/)
  })
})

describe("f2-supply-witness: 正例", () => {
  it.each([
    ["W2-01", LAND, W01_OPS],
    ["W2-02", LAND, W02_OPS],
    ["W2-03", LAND, W03_OPS],
    ["W2-04", SEA, W04_OPS],
  ] as const)("%s の事象を確認する", (name, board, ops) => {
    expect(checkSupplyWitness(name, itf(play(board, ops)))).toMatch(/^反例/)
  })

  it("補助変数を偽っても結果は変わらない（チェッカーは補助変数を読まない）", () => {
    const states = play(LAND, W02_OPS).map((s) => toItf(s, {
      actualEntries: { "#map": [] }, cutTiles: { "#map": [["A", { "#set": [int(9)] }]] }, prevConnected: "偽", supplyReach: null,
    }))
    expect(checkSupplyWitness("W2-02", states)).toMatch(/^反例/)
  })
})

describe("f2-supply-witness: 負例（よく似ているが事象が起きない）", () => {
  it("W2-01: 道路が中立でない（A が 6 を領有した）", () => {
    const states = play(LAND, [["A1", 1], "end", ["B1", 6], ["B1", 2], "end", ["A0", 6], "end"])
    expect((states.at(-1) as State).tiles[6]).toMatchObject({ owner: "A", hasRoad: true })
    expect(() => checkSupplyWitness("W2-01", itf(states))).toThrow(/事象が反例の状態遷移で確認できません/)
  })

  it("W2-01: 中立の道路が接続に不可欠でない", () => {
    const states = play(LAND, [["A0", 6], ["A1", 1], ["A0", 2], "end", ["B1", 6]])
    expect((states.at(-1) as State).tiles[6]).toMatchObject({ owner: null, hasRoad: true })
    expect(() => checkSupplyWitness("W2-01", itf(states))).toThrow(/確認できません/)
  })

  it("W2-01: 首都陥落で決着した状態では数えない", () => {
    const states = play(LAND, [["A0", 6], ["A1", 1], ["A0", 2], "end", ["B1", 6], ["B1", 3], "end"])
    expect(() => checkSupplyWitness("W2-01", itf(states))).toThrow(/確認できません/)
  })

  it("W2-02: 敵部隊が中立マスに入っても接続は変わらない", () => {
    expect(() => checkSupplyWitness("W2-02", itf(play(LAND, [["A1", 1], "end", ["B1", 6]])))).toThrow(/確認できません/)
  })

  it("W2-03: 敵部隊の退去だけの再接続（領有の獲得なし）は数えない", () => {
    const states = play(LAND, [["A1", 6], "end", ["B1", 2], ["B1", 1], "end"])
    expect((states[3] as State).connected["A"]).not.toContain(2)
    expect((states[4] as State).connected["A"]).toContain(2)
    expect(() => checkSupplyWitness("W2-03", itf(states))).toThrow(/確認できません/)
  })

  it("W2-03: 飛び地のままの手番終了は数えない", () => {
    const states = play(LAND, [["A0", 6], ["A1", 1], "end", ["B1", 2], "end", ["A0", 3], "end"])
    expect(() => checkSupplyWitness("W2-03", itf(states))).toThrow(/確認できません/)
  })

  it("W2-04: 航路化前（通行1）は数えない", () => {
    const states = play(SEA, [["A0", 1], "end", ["B0", 7], ["B0", 4], ["B1", 6], "end", ["A0", 3]])
    expect((states.at(-1) as State).tiles[7]).toMatchObject({ traffic: 1, hasRoad: false })
    expect(() => checkSupplyWitness("W2-04", itf(states))).toThrow(/確認できません/)
  })

  it("W2-04: 航路があっても接続に不可欠でなければ数えない", () => {
    const states = play(SEA, [["A0", 1], "end", ["B0", 7], ["B0", 4], ["B1", 7], "end"])
    expect(() => checkSupplyWitness("W2-04", itf(states))).toThrow(/確認できません/)
  })

  it("W2-04 の操作列を陸の盤面の Witness として渡すと拒否する", () => {
    expect(() => checkSupplyWitness("W2-01", itf(play(SEA, W04_OPS)))).toThrow()
  })
})

describe("f2-supply-witness: 偽造（規則で説明できない状態列）", () => {
  it("状態0が初期状態と違う", () => {
    const states = play(LAND, W02_OPS)
    const s0 = clone(states[0] as State)
    ;(s0.tiles[1] as Tile).owner = "A"
    withSupply(LAND, s0)
    expect(() => checkSupplyWitness("W2-02", itf([s0, ...states.slice(1)]))).toThrow(/初期状態と一致しません/)
  })

  it("補給接続を偽る（遮断を無視して 1・2 を接続のままにする）", () => {
    const states = play(LAND, W02_OPS)
    const last = states.at(-1) as State
    last.connected["A"] = [1, 2, 3]
    expect(() => checkSupplyWitness("W2-02", itf(states))).toThrow(/独立に再計算した補給接続/)
  })

  it("補給接続から中立の道路の先を落とす", () => {
    const states = play(LAND, W01_OPS)
    const last = states.at(-1) as State
    last.connected["A"] = [3]
    expect(() => checkSupplyWitness("W2-01", itf(states))).toThrow(/独立に再計算した補給接続/)
  })

  it("領有が変わったマスの道路を消す（P-04）", () => {
    const states = play(LAND, [...W01_OPS, ["B1", 6], "end"])
    const last = states.at(-1) as State
    expect(last.tiles[6]).toMatchObject({ owner: "B", hasRoad: true })
    Object.assign(last.tiles[6] as Tile, { traffic: 0, hasRoad: false })
    withSupply(LAND, last)
    expect(() => classifySupplyTransitions(itf(states), "land")).toThrow(/説明できません/)
  })

  it("道路フラグと通行回数が食い違う", () => {
    const states = play(LAND, W01_OPS)
    ;((states.at(-1) as State).tiles[6] as Tile).hasRoad = false
    expect(() => classifySupplyTransitions(itf(states), "land")).toThrow(/通行回数と道路フラグ/)
  })

  it("進入なしに通行回数を増やす", () => {
    const states = play(LAND, [["A1", 1]])
    const s1 = states[1] as State
    Object.assign(s1.tiles[6] as Tile, { traffic: 1 })
    expect(() => classifySupplyTransitions(itf(states), "land")).toThrow(/説明できません/)
  })

  it("海に滞在して手番を終えた部隊が海を領有する（P-10）", () => {
    const states = play(SEA, [["A0", 1], "end"])
    ;((states.at(-1) as State).tiles[1] as Tile).owner = "A"
    expect(() => classifySupplyTransitions(itf(states), "sea")).toThrow(/陸でないマス1 が領有されています/)
  })

  it("移動力を使い切った後の3歩目（mp が負）", () => {
    const states = play(LAND, [["A1", 1], ["A0", 6], ["A0", 2]])
    const forged = clone(states.at(-1) as State)
    Object.assign(forged.units["A0"] as Unit, { mp: -1 })
    expect(() => classifySupplyTransitions(itf([...states, forged]), "land")).toThrow(/mp -1/)
  })

  it("同じ手番で訪問済みのマスへ戻る（V3-Q3）", () => {
    const states = play(LAND, [["A0", 6]])
    const forged = clone(states.at(-1) as State)
    Object.assign(forged.units["A0"] as Unit, { pos: 3, mp: 0 })
    ;(forged.tiles[3] as Tile).traffic = 1
    withSupply(LAND, forged)
    expect(() => classifySupplyTransitions(itf([...states, forged]), "land")).toThrow()
  })

  it("手番を飛ばして相手の部隊を動かす", () => {
    const s0 = initial(LAND)
    const forged = move(LAND, s0, "B1", 6)
    expect(() => classifySupplyTransitions(itf([s0, forged]), "land")).toThrow()
  })

  it("山に入る", () => {
    const s0 = initial(SEA)
    const s1 = end(SEA, s0)
    const forged = move(SEA, s1, "B1", 0)
    expect(() => classifySupplyTransitions(itf([s0, s1, forged]), "sea")).toThrow(/進入できるマスではありません/)
  })

  it("生 ITF の重複キー・異型キー・未知タグを拒否する", () => {
    const base = itf(play(LAND, []))
    const dupTiles = structuredClone(base)
    const tiles = (dupTiles[0] as any).tiles["#map"]
    tiles.push(tiles[0])
    expect(() => checkSupplyWitness("W2-02", dupTiles)).toThrow(/重複/)
    const strKey = structuredClone(base)
    ;(strKey[0] as any).tiles["#map"][0][0] = "0"
    expect(() => checkSupplyWitness("W2-02", strKey)).toThrow()
    const badTag = structuredClone(base)
    ;(badTag[0] as any).status = { tag: "Paused", value: unit }
    expect(() => checkSupplyWitness("W2-02", badTag)).toThrow(/いずれでもありません/)
    const missing = structuredClone(base)
    delete (missing[0] as any).connected
    expect(() => checkSupplyWitness("W2-02", missing)).toThrow(/変数 connected がありません/)
    const extraField = structuredClone(base)
    ;(extraField[0] as any).units["#map"][0][1].hp = int(4)
    expect(() => checkSupplyWitness("W2-02", extraField)).toThrow(/キー/)
  })
})

// npm run quint:check / quint:verify:f2 が生成した ITF があれば、独立チェッカーで確かめる（なければ飛ばす）。
const ROOT = join(import.meta.dirname, "../..")
const readStates = (path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8")).states as Record<string, unknown>[]

describe("f2-supply-witness: 生成済みの ITF", () => {
  it.each([["artifacts/m3-run-land.itf.json", "land"], ["artifacts/m3-run-sea.itf.json", "sea"]])(
    "%s のランダム実行を1ステップずつ分類できる", (path, board) => {
      if (!existsSync(join(ROOT, path))) return
      const states = readStates(path)
      expect(classifySupplyTransitions(states, board)).toHaveLength(states.length - 1)
    })

  it.each(SUPPLY_WITNESS_NAMES)("artifacts/m3-witnesses/%s.itf.json の事象を確認する", (name) => {
    const path = `artifacts/m3-witnesses/${name}.itf.json`
    if (!existsSync(join(ROOT, path))) return
    expect(checkSupplyWitness(name, readStates(path))).toMatch(/^反例/)
  })
})

// M3-A01-S03: 生 ITF テキストの JSON メンバー重複は、JSON.parse の上書きより前に拒否する。
describe("f2-supply-witness.mjs: 生 ITF テキストの重複メンバー", () => {
  const text = () => JSON.stringify({ vars: [], states: itf(play(LAND, W02_OPS)) })
  it("rawTextAcceptTest: 重複のないテキストは状態列版と同じく受理する", () => {
    expect(checkSupplyWitnessText("W2-02", text())).toMatch(/^反例/)
  })
  it("rawDuplicateTurnTest: 状態0の turn を重複させたテキストを拒否する（JSON.parse では元と同じ値になる）", () => {
    const forged = duplicateFirstTurn(text())
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => checkSupplyWitnessText("W2-02", forged)).toThrow(/重複/)
  })
})
