import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import { checkTurnWitness, checkTurnWitnessText, classifyTransitions, describeTurnTrace, TURN_WITNESS_NAMES } from "../../scripts/f1-turn-witness.mjs"

// v0.3（逐次ターン）の Witness チェッカーの単体テスト。
// テスト内の小さな組み立て器で ITF 形式の状態列を作り、正例（事象が起きる）と負例（よく似ているが起きない）を対にする。
// 組み立て器は lastAction も書くが、チェッカーはそれを読まないこと（偽の lastAction で通らないこと）も確かめる。

type Owner = string | null
type Unit = {
  owner: string
  pos: number
  hp: number
  mp: number
  actedThisTurn: boolean
  hasMovedThisTurn: boolean
  visitedThisTurn: number[]
  stationedAtTurnStart: number
}
type Tile = { owner: Owner; traffic: number; hasRoad: boolean }
type State = {
  turn: number
  activePlayer: string
  phase: string
  remainingSlots: number
  status: string
  winner: string
  units: Record<string, Unit>
  tiles: Record<number, Tile>
  lastAction: { kind: string; unit: string; fromTile: number; toTile: number; killed: boolean }
  postFinishSteps: number
}

const OFF = -1
const CAPITALS: Record<string, number> = { A: 3, B: 4 }
const SEA = new Set([0, 7])

const clone = (s: State): State => structuredClone(s)
const alive = (u: Unit) => u.hp > 0

function initial(): State {
  const place: Record<string, number> = { A0: 3, A1: 2, B0: 4, B1: 5 }
  const owners: Owner[] = [null, null, "A", "A", "B", "B", null, null]
  const units = Object.fromEntries(Object.entries(place).map(([id, pos]) => {
    const own = id[0] as string
    const active = own === "A"
    return [id, {
      owner: own, pos, hp: 4, mp: active ? 2 : 0, actedThisTurn: false, hasMovedThisTurn: false,
      visitedThisTurn: active ? [pos] : [], stationedAtTurnStart: pos,
    }]
  }))
  return {
    turn: 1, activePlayer: "A", phase: "PlayerTurn", remainingSlots: 2, status: "Playing", winner: "NoWinner",
    units, tiles: Object.fromEntries(owners.map((owner, t) => [t, { owner, traffic: 0, hasRoad: false }])),
    lastAction: { kind: "NoAction", unit: "", fromTile: OFF, toTile: OFF, killed: false }, postFinishSteps: 0,
  }
}

function enter(s: State, t: number) {
  const tile = s.tiles[t] as Tile
  tile.traffic += 1
  tile.hasRoad = tile.traffic >= 2
}

function act(s: State, id: string) {
  const u = s.units[id] as Unit
  if (!u.actedThisTurn) s.remainingSlots -= 1
  u.actedThisTurn = true
}

function move(prev: State, id: string, to: number): State {
  const s = clone(prev)
  const u = s.units[id] as Unit
  const from = u.pos
  act(s, id)
  u.pos = to
  u.mp -= 1
  u.hasMovedThisTurn = true
  u.visitedThisTurn = [...u.visitedThisTurn, to]
  enter(s, to)
  s.lastAction = { kind: "StepMoveAction", unit: id, fromTile: from, toTile: to, killed: false }
  return s
}

const dead = (u: Unit): Unit => ({
  ...u, pos: OFF, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: OFF,
})

function attack(prev: State, id: string, target: number): State {
  const s = clone(prev)
  const u = s.units[id] as Unit
  const [did] = Object.entries(s.units).find(([, d]) => alive(d) && d.pos === target) ?? []
  const d = s.units[did as string] as Unit
  const from = u.pos
  act(s, id)
  d.hp -= 2
  let killed = false
  if (d.hp <= 0) {
    s.units[did as string] = dead(d)
    killed = true
    u.pos = target
    u.mp = 0
    u.hasMovedThisTurn = true
    u.visitedThisTurn = [...u.visitedThisTurn, target]
    enter(s, target)
  } else {
    u.hp -= 2
    u.mp = 0
    if (u.hp <= 0) s.units[id] = dead(u)
  }
  s.lastAction = { kind: "MeleeAttackAction", unit: id, fromTile: from, toTile: target, killed }
  return s
}

function end(prev: State, maxTurns = 2): State {
  const s = clone(prev)
  const p = s.activePlayer
  for (const u of Object.values(s.units)) if (alive(u) && u.owner === p && !SEA.has(u.pos)) (s.tiles[u.pos] as Tile).owner = p
  const aFell = s.tiles[CAPITALS["A"] as number]?.owner === "B"
  const bFell = s.tiles[CAPITALS["B"] as number]?.owner === "A"
  const decided = aFell && bFell ? "Draw" : bFell ? "WinnerA" : aFell ? "WinnerB" : "NoWinner"
  const rest = (u: Unit) => (alive(u) ? Object.assign(u, { mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [] }) : u)
  const start = (u: Unit) => (alive(u)
    ? Object.assign(u, { mp: 2, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [u.pos], stationedAtTurnStart: u.pos })
    : u)
  s.lastAction = { kind: "EndPlayerTurnAction", unit: "", fromTile: OFF, toTile: OFF, killed: false }
  if (decided !== "NoWinner" || (p === "B" && s.turn >= maxTurns)) {
    Object.values(s.units).forEach(rest)
    return { ...s, status: "Finished", phase: "GameOver", remainingSlots: 0, winner: decided === "NoWinner" ? "TimeUp" : decided }
  }
  const next = p === "A" ? "B" : "A"
  for (const u of Object.values(s.units)) (u.owner === next ? start : rest)(u)
  return { ...s, activePlayer: next, remainingSlots: 2, turn: p === "B" ? s.turn + 1 : s.turn }
}

function stay(prev: State): State {
  const s = clone(prev)
  s.lastAction = { kind: "StayFinishedAction", unit: "", fromTile: OFF, toTile: OFF, killed: false }
  s.postFinishSteps = 1
  return s
}

type Op = (s: State) => State
const mv = (id: string, to: number): Op => (s) => move(s, id, to)
const atk = (id: string, to: number): Op => (s) => attack(s, id, to)
const END: Op = (s) => end(s)
const STAY: Op = stay
const trace = (...ops: Op[]): State[] => ops.reduce<State[]>((acc, op) => [...acc, op(acc.at(-1) as State)], [initial()])

// ---- ITF への符号化 ----
const int = (value: number) => ({ "#bigint": String(value) })
const UNIT_VALUE = { "#tup": [] }
const tag = (name: string) => ({ tag: name, value: UNIT_VALUE })
const owner = (value: Owner) => (value === null ? tag("None") : { tag: "Some", value })
const PREFIX = "f1_turn_witnesses::f1_turn_machine::"

function encodeUnit(u: Unit) {
  return {
    owner: u.owner, pos: int(u.pos), hp: int(u.hp), mp: int(u.mp), actedThisTurn: u.actedThisTurn,
    hasMovedThisTurn: u.hasMovedThisTurn, visitedThisTurn: { "#set": u.visitedThisTurn.map(int) },
    stationedAtTurnStart: int(u.stationedAtTurnStart),
  }
}

function encode(s: State) {
  return {
    [`${PREFIX}turn`]: int(s.turn),
    [`${PREFIX}activePlayer`]: s.activePlayer,
    [`${PREFIX}phase`]: tag(s.phase),
    [`${PREFIX}remainingSlots`]: int(s.remainingSlots),
    [`${PREFIX}status`]: tag(s.status),
    [`${PREFIX}winner`]: tag(s.winner),
    // ITF の map は並びが状態ごとに違い得るので、逆順にして順序に依存しないことも確かめる。
    [`${PREFIX}units`]: { "#map": Object.entries(s.units).reverse().map(([id, u]) => [id, encodeUnit(u)]) },
    [`${PREFIX}tiles`]: {
      "#map": Object.entries(s.tiles).map(([t, tile]) => [int(Number(t)), { owner: owner(tile.owner), traffic: int(tile.traffic), hasRoad: tile.hasRoad }]),
    },
    [`${PREFIX}lastAction`]: {
      kind: tag(s.lastAction.kind), player: s.activePlayer, unit: s.lastAction.unit, fromTile: int(s.lastAction.fromTile),
      toTile: int(s.lastAction.toTile), killed: s.lastAction.killed,
    },
    [`${PREFIX}postFinishSteps`]: int(s.postFinishSteps),
    [`${PREFIX}frozen`]: { "#set": [] },
  }
}

const itf = (states: State[]) => states.map(encode)
const ok = (name: string, states: State[]) => expect(() => checkTurnWitness(name, itf(states))).not.toThrow()
const ng = (name: string, states: State[]) => expect(() => checkTurnWitness(name, itf(states))).toThrow()

/** 状態 i を書き換えた写し（後続の状態は変えない）。 */
function edit(states: State[], i: number, fn: (s: State) => void): State[] {
  const copy = states.map(clone)
  fn(copy[i] as State)
  return copy
}
/** 状態 i 以降をすべて書き換えた写し。 */
function editFrom(states: State[], i: number, fn: (s: State) => void): State[] {
  const copy = states.map(clone)
  copy.slice(i).forEach(fn)
  return copy
}

// ---- 正例の状態列 ----
// W-01: A1 が 2→1（中立）へ1歩で止まり、手番終了で1を領有。
const W01 = trace(mv("A1", 1), END)
// W-02: A1 が 2→6 で止めて終了。B0 が 4→1（中立）→2（A領）と2歩で抜けて終了し、1は中立のまま、2だけが A→B。
const W02 = trace(mv("A1", 6), END, mv("B0", 1), mv("B0", 2), END)
// W-03: A1 が 2→1、A0 が 3→2、A1 が残り1MPで…は塞がるので、A0 が 2→6 で2部隊が動く（行動枠2）。
const W03 = trace(mv("A1", 1), mv("A0", 2), mv("A0", 6))
// W-04: A1 が 2→1 の後、5 の B1 を攻撃して撃破できず、1 に留まる。
const W04 = trace(mv("A1", 1), atk("A1", 5))
// W-05: A1 の攻撃で B1 が HP2。B の手番で B1 が 1 の A1（HP2）を撃破して進入し、手番終了で1を領有。
const W05 = trace(mv("A1", 1), atk("A1", 5), END, atk("B1", 1), END)
// W-06: B0 が首都4を空ける。A1 が 1→4（空の敵首都）→5 と抜けて終了しても決着しない。
const W06 = trace(mv("A1", 1), END, mv("B1", 6), mv("B0", 5), mv("B0", 2), END, mv("A1", 4), mv("A1", 5), END)
// W-07: B0 が首都4を空け、A1 が4で止まって手番終了し WinnerA。さらに1ステップ進めても変わらない。
const W07 = trace(mv("A1", 1), END, mv("B1", 6), mv("B0", 5), mv("B0", 2), END, mv("A1", 4), END, STAY)
// W-08: A1 が 2→6、A0 が 3→2（2の通行1）。T1のBは何もしない。T2 で A0 が 2→3、A1 が 6→2（2の通行2で道路）。
const W08 = trace(mv("A1", 6), mv("A0", 2), END, END, mv("A0", 3), mv("A1", 2))

describe("f1-turn-witness: 状態遷移の分類", () => {
  it("連続する状態の差から、移動・攻撃・手番終了・決着後を分類する（lastAction を読まない）", () => {
    const kinds = classifyTransitions(itf(W07)).map((t: { kind: string }) => t.kind)
    expect(kinds).toEqual(["move", "end", "move", "move", "move", "end", "move", "end", "stay"])
    expect(classifyTransitions(itf(W04)).map((t: { kind: string }) => t.kind)).toEqual(["move", "attack"])
  })

  it("lastAction が攻撃を主張していても、盤面が変わらなければ攻撃と分類しない", () => {
    const forged = edit(W01, 1, (s) => { s.units = clone(W01[0] as State).units; s.remainingSlots = 2 })
    forged[1]!.lastAction = { kind: "MeleeAttackAction", unit: "A1", fromTile: 2, toTile: 1, killed: true }
    expect(() => classifyTransitions(itf(forged))).toThrow()
  })

  it("2体が同時に動く、隣接しないマスへ飛ぶなど、1ステップとして説明できない差は例外にする", () => {
    const twoMoved = edit(W03, 1, (s) => { s.units["A0"]!.pos = 6 })
    expect(() => classifyTransitions(itf(twoMoved))).toThrow()
    // A1 は動かさず、A0 が隣接しない 3→1 へ飛んだことにする（1の通行回数は1のまま）。
    const jump = edit(W01, 1, (s) => { s.units["A1"] = clone(W01[0] as State).units["A1"] as Unit; s.units["A0"]!.pos = 1 })
    expect(() => classifyTransitions(itf(jump))).toThrow()
  })

  it("必須 Witness 8本の名前を公開する", () => {
    expect(TURN_WITNESS_NAMES).toEqual(["W-01", "W-02", "W-03", "W-04", "W-05", "W-06", "W-07", "W-08"])
  })

  it("未定義の Witness 名は例外にする", () => {
    expect(() => checkTurnWitness("W-99", itf(W01))).toThrow()
  })

  it("状態列を1行で説明する", () => {
    expect(describeTurnTrace(itf(W04))).toContain("反例3状態")
    expect(describeTurnTrace(itf(W04))).toContain("攻撃")
  })
})

describe("f1-turn-witness: W-01 1歩止め領有", () => {
  it("正例", () => ok("W-01", W01))
  it("負例: 手番終了がない", () => ng("W-01", W01.slice(0, 2)))
  it("負例: 手番終了後も到着マスが中立のまま", () => ng("W-01", edit(W01, 2, (s) => { s.tiles[1]!.owner = null })))
  it("負例: 1歩の後に攻撃した（止めていない）", () => ng("W-01", trace(mv("A1", 1), atk("A1", 5), END)))
  it("負例: 移動の時点で到着マスを領有した（V3-05 違反）", () => ng("W-01", edit(W01, 1, (s) => { s.tiles[1]!.owner = "A" })))
  // 初期状態から始める（checkTurnWitness は状態0を F1 の init と照合する、V3-A01-R1-M01）。
  // A1 は1歩の後に攻撃して止めておらず、1歩だけの A0 の到着マス2はもともと A の領有。
  it("負例: 到着マスはもともと自領", () => ng("W-01", trace(mv("A1", 1), atk("A1", 4), mv("A0", 2), END)))
})

describe("f1-turn-witness: W-02 2歩通過非領有", () => {
  it("正例", () => ok("W-02", W02))
  it("負例: 途中マスが領有された", () => ng("W-02", edit(W02, 5, (s) => { s.tiles[1]!.owner = "B" })))
  it("負例: 途中マスの通行回数が増えていない", () => ng("W-02", editFrom(W02, 3, (s) => { s.tiles[1]!.traffic = 0 })))
  it("負例: 手番終了で到着マスが領有されない", () => ng("W-02", edit(W02, 5, (s) => { s.tiles[2]!.owner = "A" })))
  it("負例: 到着マスがもともと自領（2歩目で領有が変わっていない、Sol Minor 2）", () =>
    ng("W-02", trace(END, mv("B1", 6), mv("B0", 1), mv("B0", 5), END)))
  it("負例: 1歩だけ", () => ng("W-02", trace(END, mv("B1", 6), mv("B0", 1), END)))
  it("負例: 2歩目が撃破進入（Apalache が Quint 述語の緩さで出した形）", () =>
    ng("W-02", trace(mv("A0", 6), atk("A1", 5), atk("A0", 5), END)))
})

describe("f1-turn-witness: W-03 1手番で2部隊", () => {
  it("正例", () => ok("W-03", W03))
  it("正例: 1歩後に別部隊へ切り替え、残り1MPで元の部隊が2歩目を歩く（V3-Q1）", () =>
    ok("W-03", trace(mv("A0", 6), mv("A1", 1), mv("A0", 2))))
  it("負例: 1部隊だけが2歩", () => ng("W-03", trace(mv("A1", 1), END, END, mv("A1", 2), mv("A1", 6))))
  it("負例: 2部隊が別々の手番に動いた", () => ng("W-03", trace(mv("A1", 1), END, mv("B1", 6))))
  it("負例: 2部隊目の位置の変化が撃破進入", () =>
    ng("W-03", trace(atk("A1", 5), END, END, atk("A1", 5), mv("A0", 6))))
})

describe("f1-turn-witness: W-04 1歩後の攻撃不発で1歩目に残留", () => {
  it("正例", () => ok("W-04", W04))
  it("負例: 1歩目なしで攻撃", () => ng("W-04", trace(mv("A1", 1), END, END, atk("A1", 5))))
  it("負例: 攻撃先の通行回数が増えた", () => ng("W-04", edit(W04, 2, (s) => { s.tiles[5]!.traffic = 1 })))
  it("負例: 攻撃側が出発元へ戻った", () => ng("W-04", edit(W04, 2, (s) => { s.units["A1"]!.pos = 2 })))
  // 初期状態から始める（V3-A01-R1-M01）。T1 は1歩目なしで攻撃して B1 を HP2 にし、T2 に1歩後の攻撃で撃破・進入する。
  it("負例: 撃破して進入した", () => ng("W-04", trace(atk("A1", 5), END, END, mv("A1", 1), atk("A1", 5))))
})

describe("f1-turn-witness: W-05 撃破進入と手番終了時の領有", () => {
  it("正例", () => ok("W-05", W05))
  it("負例: 撃破していない（防御側が生存）", () => ng("W-05", W04))
  it("負例: 撃破進入の後に手番終了がない", () => ng("W-05", W05.slice(0, 5)))
  it("負例: 進入先の通行回数が増えていない", () => ng("W-05", editFrom(W05, 4, (s) => { s.tiles[1]!.traffic = 1 })))
  it("負例: 手番終了で進入先が領有されない", () => ng("W-05", edit(W05, 5, (s) => { s.tiles[1]!.owner = "A" })))
})

describe("f1-turn-witness: W-06 空の敵首都の通過は陥落しない", () => {
  it("正例", () => ok("W-06", W06))
  it("負例: 首都で止まった（W-07 の形）", () => ng("W-06", W07))
  it("負例: 首都を通過した後、2歩目が撃破進入（Apalache が Quint 述語の緩さで出した形）", () =>
    ng("W-06", trace(mv("A1", 1), END, mv("B1", 2), mv("B0", 5), atk("B0", 1), END, mv("A1", 4), atk("A1", 5), END)))
  it("負例: 手番終了後に決着した", () => ng("W-06", edit(W06, 9, (s) => { s.status = "Finished"; s.winner = "WinnerA" })))
  it("負例: 通過した首都が領有された", () => ng("W-06", edit(W06, 9, (s) => { s.tiles[4]!.owner = "A" })))
  it("負例: 手番終了がない", () => ng("W-06", W06.slice(0, 9)))
})

describe("f1-turn-witness: W-07 首都陥落後の凍結", () => {
  it("正例", () => ok("W-07", W07))
  it("負例: 決着後のステップがない", () => ng("W-07", W07.slice(0, 9)))
  it("負例: 決着後にタイルの通行回数が変わった", () => ng("W-07", edit(W07, 9, (s) => { s.tiles[5]!.traffic += 1 })))
  it("負例: 決着後に部隊の位置が変わった", () => ng("W-07", edit(W07, 9, (s) => { s.units["A1"]!.pos = 5 })))
  it("負例: 決着後に手番・残り枠が変わった", () => ng("W-07", edit(W07, 9, (s) => { s.activePlayer = "B" })))
  it("負例: 時間切れの決着", () => ng("W-07", trace(END, END, END, END, STAY)))
  it("負例: 勝者の部隊が敵首都にいない", () => ng("W-07", editFrom(W07, 8, (s) => { s.units["A1"]!.pos = 1 })))
})

describe("f1-turn-witness: W-08 道路化", () => {
  it("正例", () => ok("W-08", W08))
  it("負例: 通行1回だけ", () => ng("W-08", W08.slice(0, 5)))
  it("負例: 通行2回でも道路フラグが立っていない", () => ng("W-08", edit(W08, 6, (s) => { s.tiles[2]!.hasRoad = false })))
  it("負例: 進入なしに通行回数だけ増えた", () => ng("W-08", edit(W08, 6, (s) => { s.units["A1"]!.pos = 6 })))
})

// ---- Sol Major 1: 生の状態だけで、行動枠・MP・訪問履歴・手番交替・ターン進行・撃破後の位置・キー集合を照合する ----
describe("f1-turn-witness: 偽造遷移の拒否（Sol Major 1）", () => {
  // 以下の偽造の元になる正しい状態列は受理する（偽造だけが拒否の理由であることの対照）。
  it("対照: 偽造前の状態列は受理する", () => {
    ok("W-03", W03)
    ok("W-04", W04)
    ok("W-05", W05)
    ok("W-01", W01)
    ok("W-08", W08)
  })

  it("remainingSlotsExhaustedTest: 残り枠0で未行動の部隊が移動した", () =>
    ng("W-03", editFrom(W03, 1, (s) => { s.remainingSlots = 0 })))

  it("remainingSlotsNotConsumedTest: 2部隊目の最初の行動で枠が減らない", () =>
    ng("W-03", editFrom(W03, 2, (s) => { s.remainingSlots = 1 })))

  it("mpZeroAttackTest: MP0 の部隊が攻撃した", () =>
    ng("W-04", edit(W04, 1, (s) => { s.units["A1"]!.mp = 0 })))

  it("revisitTest: 同じ手番で訪問済みのマスへ戻った（V3-Q3 / #6）", () =>
    ng("W-03", trace(mv("A0", 6), mv("A1", 3), mv("A1", 2))))

  it("thirdStepTest: MP を使い切った部隊が未訪問のマスへ3歩目を歩いた", () => {
    // W-05 の後の T2/A: A1 は消滅、B1 は1。A0 が 3→2→5 で MP0 になった後、6 へ3歩目（MP は0のまま）。
    const two = trace(mv("A1", 1), atk("A1", 5), END, atk("B1", 1), END, mv("A0", 2), mv("A0", 5))
    ok("W-05", two)
    const third = move(two.at(-1) as State, "A0", 6)
    third.units["A0"]!.mp = 0
    ng("W-05", [...two, third])
  })

  it("turnJumpTest: A 手番終了でターンが1→9へ飛んだ", () =>
    ng("W-01", edit(W01, 2, (s) => { s.turn = 9 })))

  it("activePlayerNotSwitchedTest: 手番終了で手番の勢力が交替しない", () =>
    ng("W-01", edit(W01, 2, (s) => { s.activePlayer = "A" })))

  it("activePlayerChangedInTurnTest: 手番の途中で手番の勢力が変わった", () =>
    ng("W-03", editFrom(W03, 2, (s) => { s.activePlayer = "B" })))

  it("deadUnitOnBoardTest: 撃破された部隊が盤上の位置に残った", () =>
    ng("W-05", editFrom(W05, 4, (s) => { s.units["A1"]!.pos = 1 })))

  it("tileKeyRemovedTest: 手番終了後のタイル表からマス6が消えた", () =>
    ng("W-01", edit(W01, 2, (s) => { delete s.tiles[6] })))

  it("tileKeyAddedTest: タイル表に盤面にないマスが増えた", () =>
    ng("W-01", edit(W01, 1, (s) => { s.tiles[8] = { owner: null, traffic: 0, hasRoad: false } })))

  it.each(["mp", "actedThisTurn", "hasMovedThisTurn", "visitedThisTurn", "stationedAtTurnStart"])(
    "unitFieldMissingTest: 部隊の %s が欠けている", (fieldName) => {
      const raw = itf(W01)
      const units = raw[1]![`${PREFIX}units`] as { "#map": [string, Record<string, unknown>][] }
      delete units["#map"].find(([id]) => id === "A1")![1][fieldName]
      expect(() => checkTurnWitness("W-01", raw)).toThrow()
    })

  it("unitKeyRemovedTest: 部隊表から部隊が消えた", () =>
    ng("W-01", edit(W01, 1, (s) => { delete s.units["B0"] })))

  it("mpNotDecrementedTest: 移動で MP が減らない", () =>
    ng("W-01", edit(W01, 1, (s) => { s.units["A1"]!.mp = 2 })))

  it("visitedNotUpdatedTest: 移動で訪問済み集合が更新されない", () =>
    ng("W-01", edit(W01, 1, (s) => { s.units["A1"]!.visitedThisTurn = [2] })))

  it("mpNotResetTest: 手番終了で相手の部隊の MP が満タンにならない", () =>
    ng("W-01", edit(W01, 2, (s) => { s.units["B0"]!.mp = 0 })))

  it("stutterInTurnTest: 進行中に何も変わらないステップがある", () =>
    ng("W-01", [W01[0] as State, ...W01]))
})

// ---- Sol Major 2: 決着後の「決着後」ステップは部隊の8項目を含む観測項目を一切変えない ----
describe("f1-turn-witness: 決着後の部隊項目の凍結（Sol Major 2）", () => {
  const thaw = (fn: (u: Unit) => void) => edit(W07, 9, (s) => fn(s.units["A1"] as Unit))
  it("frozenMpTest: 決着後に A1 の MP が1になった", () => ng("W-07", thaw((u) => { u.mp = 1 })))
  it("frozenActedTest: 決着後に A1 の行動済みフラグが立った", () => ng("W-07", thaw((u) => { u.actedThisTurn = true })))
  it("frozenMovedTest: 決着後に A1 の移動済みフラグが立った", () => ng("W-07", thaw((u) => { u.hasMovedThisTurn = true })))
  it("frozenVisitedTest: 決着後に A1 の訪問済み集合が {4} になった", () => ng("W-07", thaw((u) => { u.visitedThisTurn = [4] })))
  it("frozenStationedTest: 決着後に A1 の手番開始位置が4になった", () => ng("W-07", thaw((u) => { u.stationedAtTurnStart = 4 })))
  it("frozenStayClassifyTest: 決着後の差は W-07 以外の Witness の判定でも分類の時点で拒否する", () =>
    expect(() => classifyTransitions(itf(edit(W07, 9, (s) => { s.units["A1"]!.pos = 5 })))).toThrow())
})

// ---- V3-A01-R1-M01: 生 ITF の表現を正規化の前に厳格に検査し、完全な Witness の状態0を F1 の init と照合する ----
type RawState = Record<string, any>
type RawMap = { "#map": [unknown, any][] }
const rawVar = (state: RawState, name: string) => state[`${PREFIX}${name}`]
/** itf(states) の写しの状態 i を生のまま書き換える。 */
function rawEdit(states: State[], i: number, fn: (raw: RawState) => void): RawState[] {
  const raw = itf(states)
  fn(raw[i] as RawState)
  return raw
}
const rawNg = (name: string, raw: RawState[]) => expect(() => checkTurnWitness(name, raw)).toThrow()
const unitRows = (raw: RawState) => (rawVar(raw, "units") as RawMap)["#map"]
const tileRows = (raw: RawState) => (rawVar(raw, "tiles") as RawMap)["#map"]
const tileRow = (raw: RawState, t: number) => tileRows(raw).find(([key]) => (key as { "#bigint": string })["#bigint"] === String(t)) as [unknown, any]

describe("f1-turn-witness: 生 ITF の厳格デコード（V3-A01-R1-M01）", () => {
  it("対照: 書き換え前の W-01 は受理する", () => expect(() => checkTurnWitness("W-01", itf(W01))).not.toThrow())

  it("duplicateUnitKeyTest: units.#map に壊れた A0 行と正常な A0 行が同居する", () =>
    rawNg("W-01", rawEdit(W01, 1, (raw) => { unitRows(raw).unshift(["A0", { hp: int(99) }]) })))

  it("duplicateUnitKeySameRowTest: units.#map に同一内容の A0 行が2つある", () =>
    rawNg("W-01", rawEdit(W01, 1, (raw) => { const rows = unitRows(raw); rows.push(structuredClone(rows.find(([id]) => id === "A0")!)) })))

  it("duplicateTileKeyTest: tiles.#map に壊れた海マス7行と正常な7行が同居する", () =>
    rawNg("W-01", rawEdit(W01, 1, (raw) => {
      tileRows(raw).unshift([int(7), { owner: { tag: "Some", value: "A" }, traffic: int(5), hasRoad: true }])
    })))

  it("tileStringKeyTest: tiles.#map のキーが整数ではなく文字列 \"7\"", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { tileRow(raw, 7)[0] = "7" })))

  it("unitNonStringKeyTest: units.#map のキーが文字列ではなく組 (\"A0\")", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { unitRows(raw).find(([id]) => id === "A0")![0] = { "#tup": ["A0"] } })))

  it("unitIntKeyTest: units.#map のキーが整数", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { unitRows(raw).find(([id]) => id === "A0")![0] = int(0) })))

  it("unknownOptionTagTest: 中立マス6の owner の None が未知のタグ", () => {
    const raw = itf(W01)
    for (const state of raw) tileRow(state, 6)[1].owner = { tag: "Nothing", value: UNIT_VALUE }
    rawNg("W-01", raw)
  })

  it("optionExtraKeyTest: owner の Some に余分なキーがある", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { tileRow(raw, 2)[1].owner = { tag: "Some", value: "A", extra: true } })))

  it.each([
    ["指数表記 \"1e0\"", { "#bigint": "1e0" }],
    ["小数 \"1.0\"", { "#bigint": "1.0" }],
    ["空白つき \" 1\"", { "#bigint": " 1" }],
    ["数値の直書き", 1],
    ["#bigint の値が数値", { "#bigint": 1 }],
    ["余分なキーつき", { "#bigint": "1", extra: "0" }],
  ])("malformedIntTest: 状態0の turn が %s", (_label, value) =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { raw[`${PREFIX}turn`] = value })))

  it("unsafeIntTest: #bigint が安全な整数の範囲外", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { raw[`${PREFIX}remainingSlots`] = { "#bigint": "9007199254740993" } })))

  it("malformedSetTest: visitedThisTurn が #set ではなく配列", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { unitRows(raw).find(([id]) => id === "A0")![1].visitedThisTurn = [int(3)] })))

  it("setExtraKeyTest: #set に余分なキーがある", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { unitRows(raw).find(([id]) => id === "A0")![1].visitedThisTurn = { "#set": [int(3)], extra: [] } })))

  it("setDuplicateElementTest: visitedThisTurn の #set に同じ要素が2つある", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { unitRows(raw).find(([id]) => id === "A0")![1].visitedThisTurn = { "#set": [int(3), int(3)] } })))

  it("setElementTypeTest: visitedThisTurn の要素が整数ではなく文字列", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { unitRows(raw).find(([id]) => id === "A0")![1].visitedThisTurn = { "#set": ["3"] } })))

  it("unknownVariantTagTest: phase が未知のタグ", () =>
    rawNg("W-01", rawEdit(W01, 0, (raw) => { raw[`${PREFIX}phase`] = tag("Setup") })))

  it("Apalache の空の組 { tag: \"UNIT\" } と Quint の { \"#tup\": [] } をどちらも受理する", () => {
    const raw: RawState[] = itf(W01)
    for (const state of raw) {
      for (const [, tile] of tileRows(state)) if (tile.owner.tag === "None") tile.owner = { tag: "None", value: { tag: "UNIT" } }
      state[`${PREFIX}phase`] = { tag: "PlayerTurn", value: { tag: "UNIT" } }
    }
    raw[2]![`${PREFIX}phase`] = tag("PlayerTurn")
    expect(() => checkTurnWitness("W-01", raw)).not.toThrow()
  })
})

describe("f1-turn-witness: 完全な Witness の状態0は F1 の init（V3-A01-R1-M01）", () => {
  it("wrongInitialSlotsTest: 状態0の残り枠を 2→1、最初の移動後を 1→0 にした", () =>
    ng("W-01", edit(edit(W01, 0, (s) => { s.remainingSlots = 1 }), 1, (s) => { s.remainingSlots = 0 })))

  it("wrongInitialHpTest: 全状態の B0 の HP を 4→2 にした（遷移は整合する）", () =>
    ng("W-01", editFrom(W01, 0, (s) => { s.units["B0"]!.hp = 2 })))

  it("wrongInitialOwnerTest: 全状態でマス6を初めから A の領有にした", () =>
    ng("W-02", editFrom(W02, 0, (s) => { s.tiles[6]!.owner = s.tiles[6]!.owner ?? "A" })))

  it("wrongInitialTrafficTest: 全状態でマス6の通行回数を1増やした", () =>
    ng("W-01", editFrom(W01, 0, (s) => { s.tiles[6]!.traffic += 1 })))

  it("wrongInitialTurnTest: 状態0から T2 の A 手番で始まる", () =>
    ng("W-01", trace(END, END, mv("A1", 1), END).slice(2)))

  it("部分列の分類（classifyTransitions）は初期状態を要求しない", () =>
    expect(classifyTransitions(itf(trace(END, END, mv("A1", 1), END).slice(2))).map((t: { kind: string }) => t.kind)).toEqual(["move", "end"]))
})

describe("f1-turn-witness: 正規の Witness ITF はすべて受理する（V3-A01-R1-M01）", () => {
  const dirs = ["tests/mbt/fixtures/witnesses", "tests/mbt/fixtures/witness-alternates", "artifacts/v3-witnesses"]
  const files = dirs.filter((dir) => existsSync(dir)).flatMap((dir) =>
    readdirSync(dir).filter((file) => file.endsWith(".itf.json")).sort().map((file) => [dir, file] as const))
  it("固定8本と別経路2本がある", () => {
    expect(files.filter(([dir]) => dir === "tests/mbt/fixtures/witnesses")).toHaveLength(8)
    expect(files.filter(([dir]) => dir === "tests/mbt/fixtures/witness-alternates")).toHaveLength(2)
  })
  it.each(files)("%s/%s", (dir, file) => {
    const states = JSON.parse(readFileSync(join(dir, file), "utf8")).states
    expect(checkTurnWitness(file.replace(".itf.json", ""), states)).toContain("反例")
  })
})

// M3-A01-S03: 生 ITF テキストの JSON メンバー重複は、JSON.parse の上書きより前に拒否する。
describe("f1-turn-witness.mjs: 生 ITF テキストの重複メンバー", () => {
  const text = () => JSON.stringify({ vars: [], states: itf(W01) })
  it("rawTextAcceptTest: 重複のないテキストは状態列版と同じく受理する", () => {
    expect(checkTurnWitnessText("W-01", text())).toMatch(/^反例/)
  })
  it("rawDuplicateTurnTest: 状態0の turn を重複させたテキストを拒否する（JSON.parse では元と同じ値になる）", () => {
    const forged = duplicateFirstTurn(text())
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => checkTurnWitnessText("W-01", forged)).toThrow(/重複/)
  })
})
