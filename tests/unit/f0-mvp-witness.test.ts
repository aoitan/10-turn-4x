import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import {
  checkF0Witness,
  classifyF0Transitions,
  F0_AUXILIARY_VARIABLES,
  F0_INSTANCES,
  F0_OBSERVED_VARIABLES,
  F0_WITNESS_INSTANCE,
  F0_WITNESS_NAMES,
  initialF0State,
  checkF0WitnessText,
} from "../../scripts/f0-mvp-witness.mjs"
import { ends, entry, patch, play } from "./helpers/f0-itf-builder.ts"
import type { ItfState, Op } from "./helpers/f0-itf-builder.ts"

// M3 F0（F1+F2+F3 統合）の Witness チェッカーの単体テスト。
// 状態列は TS コアで作って F0 の ITF 形式に書き出す（tests/unit/helpers/f0-itf-builder.ts）。チェッカーは独立に書いた JS の規則なので、
// 正例が通ることが「チェッカーと TS コアが同じ規則を持つ」ことの確認にもなる。
// 正例（事象が起きる）・負例（よく似ているが起きない）・偽造（規則で説明できない、または ITF として不正）を対にする。

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))

const W01: Op[] = ["A1>1", "end"]
const W02: Op[] = ["A1>1", "end", "B1>6", "B1>2", "end", "A0>6", "A0>5", "end"]
const W03: Op[] = ["A1>1", "end", "B1>2", "end", "end", "end", "A1*2", "A0*2", "end"]
const W04: Op[] = ["A1>1", "end", "B0*1", "B1*1", "end"]
const W05: Op[] = ["A0>6", "A0*5", "A1*5", "end"]
const W06: Op[] = ["A0>6", "A1>1", "end"]
const W07: Op[] = ["A1>1", "A0>2", "end", "B1>6", "B1>3", "end", "stay"]
const W08: Op[] = ["A0>6", ...ends(20)]

const POSITIVE: [string, ItfState[]][] = [
  ["W0-01", play("f0_witnesses_main", W01)],
  ["W0-02", play("f0_witnesses_main", W02)],
  ["W0-03", play("f0_witnesses_main", W03)],
  ["W0-04", play("f0_witnesses_main", W04)],
  ["W0-05", play("f0_witnesses_main", W05)],
  ["W0-06", play("f0_witnesses_main", W06)],
  ["W0-07", play("f0_witnesses_main", W07)],
  ["W0-08", play("f0_witnesses_ten", W08)],
]
const statesOf = (name: string): ItfState[] => structuredClone((POSITIVE.find(([n]) => n === name) as [string, ItfState[]])[1])

const expectRejected = (name: string, states: ItfState[], message: RegExp | string): void => {
  expect(() => checkF0Witness(name, states)).toThrow(message)
}

describe("一覧と設定", () => {
  it("witnessListTest: W0-01〜W0-08 の8本で、W0-08 だけが10ターンのインスタンス", () => {
    expect([...F0_WITNESS_NAMES]).toEqual(["W0-01", "W0-02", "W0-03", "W0-04", "W0-05", "W0-06", "W0-07", "W0-08"])
    expect(Object.entries(F0_WITNESS_INSTANCE).filter(([, inst]) => inst === "f0_witnesses_ten").map(([n]) => n)).toEqual(["W0-08"])
    expect(F0_INSTANCES.f0_witnesses_ten).toMatchObject({ maxTurns: 10, plottable: ["A0", "B0"], ecoTiles: 5, ecoTreasury: 40 })
    expect(F0_INSTANCES.f0_mvp_main).toMatchObject({ maxTurns: 2, ecoTiles: 4, ecoTreasury: 6 })
  })

  it("variableSetTest: 観測13項目と補助3変数", () => {
    expect(F0_OBSERVED_VARIABLES).toHaveLength(13)
    expect([...F0_AUXILIARY_VARIABLES]).toEqual(["lastAction", "frozen", "history"])
  })

  it("unknownWitnessTest: 未定義の名前と空の状態列を拒否する", () => {
    expect(() => checkF0Witness("W0-09", statesOf("W0-01"))).toThrow("定義されていません")
    expect(() => checkF0Witness("W0-01", [])).toThrow("状態がありません")
  })

  it("initialStateTest: チェッカーの初期状態は A の手番開始・接続 A{2,3}・B{4,5}", () => {
    const s = initialF0State()
    expect(s.connectedTiles).toEqual({ A: [2, 3], B: [4, 5] })
    expect(s.units["A0"]).toMatchObject({ mp: 2, visitedThisTurn: [3], stationedAtTurnStart: 3 })
    expect(s.units["B0"]).toMatchObject({ mp: 0, visitedThisTurn: [] })
  })
})

describe("遷移の分類", () => {
  it("classifyTest: 移動・攻撃（不発・撃破）・手番終了の精算を分類する", () => {
    const t = classifyF0Transitions(statesOf("W0-05"), "f0_witnesses_main")
    expect(t.map((x) => x.kind)).toEqual(["move", "attack", "attack", "end"])
    expect(t[1]).toMatchObject({ kind: "attack", unit: "A0", to: 5, killed: false })
    expect(t[2]).toMatchObject({ kind: "attack", unit: "A1", to: 5, killed: true })
    expect(t[3]).toMatchObject({ kind: "end", settlement: { captured: [5, 6], first: [5, 6], stableConnected: [2, 3], healed: { A0: 1 } } })
  })

  it("classifyCapitalFallTest: 首都陥落の手番終了は安定生産・回復なしの精算になる", () => {
    const t = classifyF0Transitions(statesOf("W0-07"), "f0_witnesses_main")
    expect(t.at(-2)).toMatchObject({ kind: "end", settlement: { capitalFell: true, captured: [3], first: [], stableConnected: [], stableEnclave: [] } })
    expect(t.at(-1)).toMatchObject({ kind: "stay" })
  })

  it("classifyMainTraceTest: f0_mvp_main（2ターン）の VP 決着まで分類する", () => {
    const t = classifyF0Transitions(play("f0_mvp_main", ends(4)), "f0_mvp_main")
    expect(t).toHaveLength(4)
  })
})

describe("正例", () => {
  it.each(POSITIVE)("positiveTest: %s の事象を状態差から確認する", (name, states) => {
    expect(checkF0Witness(name, states)).toContain("反例")
  })

  it("auxiliaryIgnoredTest: 補助変数（lastAction・frozen・history）の中身を偽っても結果は変わらない", () => {
    let states = statesOf("W0-03")
    for (let i = 0; i < states.length; i++) {
      states = patch(states, i, "lastAction", () => ({ forged: true }))
      states = patch(states, i, "frozen", () => ({ "#set": [{ "#bigint": "1" }] }))
      states = patch(states, i, "history", () => "偽")
    }
    expect(checkF0Witness("W0-03", states)).toContain("反例")
  })

  it("mbtKeysAllowedTest: quint run --mbt の mbt:: 変数は無視する", () => {
    const states = statesOf("W0-01").map((s) => ({ ...s, "mbt::actionTaken": "EndPlayerTurn", "mbt::nondetPicks": {} }))
    expect(checkF0Witness("W0-01", states)).toContain("反例")
  })
})

describe("負例（よく似ているが事象が起きない）", () => {
  const negatives: [string, string, Op[], "f0_witnesses_main" | "f0_witnesses_ten"][] = [
    ["W0-01", "1歩止めたが手番を終えていない（まだ領有しない）", ["A1>1"], "f0_witnesses_main"],
    ["W0-01", "移動しない手番終了", ["end"], "f0_witnesses_main"],
    ["W0-02", "道路化したが接続に効かない", ["A1>1", "end", "B1>6", "B1>2", "end", "A0>6"], "f0_witnesses_main"],
    ["W0-02", "道路経由の接続が首都陥落の決着でしか起きない（進行中でない）", ["A0>6", "A1>1", "A0>2", "end", "B1>6", "B1>3", "end"], "f0_witnesses_main"],
    ["W0-03", "飛び地の安定生産までで再接続していない", ["A1>1", "end", "B1>2", "end", "end"], "f0_witnesses_main"],
    ["W0-03", "奪還したが飛び地の生産を挟んでいない", ["A1>1", "end", "B1>2", "end", "A1*2", "A0*2", "end"], "f0_witnesses_main"],
    ["W0-04", "前のターンに相手が収穫したマスを奪う（先着 +1）", W05, "f0_witnesses_main"],
    ["W0-05", "撃破のない手番の回復", ["A0>6", "A0*5", "end"], "f0_witnesses_main"],
    ["W0-06", "首都陥落の決着", W07.slice(0, -1), "f0_witnesses_main"],
    ["W0-07", "首都陥落の直後で決着後ステップがない", W07.slice(0, -1), "f0_witnesses_main"],
    ["W0-07", "経済勝利の決着と決着後ステップ", [...W06, "stay"], "f0_witnesses_main"],
    ["W0-08", "VP 完全同点の Draw", ends(20), "f0_witnesses_ten"],
    ["W0-08", "10T の A 手番末（まだ決着しない）", ["A0>6", ...ends(19)], "f0_witnesses_ten"],
  ]
  it.each(negatives)("negativeTest: %s（%s）は不合格", (name, _label, ops, inst) => {
    expectRejected(name, play(inst, ops), "事象が反例の状態遷移で確認できません")
  })
})

describe("偽造（規則で説明できない・ITF として不正）", () => {
  const units = (s: any) => s
  it("duplicateKeyTest: units の重複キーを拒否する", () => {
    const states = patch(statesOf("W0-01"), 1, "units", (u) => ({ "#map": [...u["#map"], u["#map"][0]] }))
    expectRejected("W0-01", states, "重複")
  })

  it("wrongKeyTypeTest: tiles のキーが文字列（異型キー）なら拒否する", () => {
    const states = patch(statesOf("W0-01"), 0, "tiles", (t) => ({ "#map": t["#map"].map(([k, v]: [any, any]) => [k["#bigint"], v]) }))
    expectRejected("W0-01", states, /オブジェクトではありません|#bigint/)
  })

  it("unknownTagTest: 未知の勝敗理由タグを拒否する", () => {
    const states = patch(statesOf("W0-06"), 3, "victoryReason", () => ({ tag: "TimeUp", value: { "#tup": [] } }))
    expectRejected("W0-06", states, "TimeUp")
  })

  it("missingVariableTest: 補助変数が欠けた状態を拒否する", () => {
    const states = statesOf("W0-01")
    const key = Object.keys(states[1] as ItfState).find((k) => k.endsWith("::history")) as string
    delete (states[1] as ItfState)[key]
    expectRejected("W0-01", states, "16変数")
  })

  it("extraFieldTest: タイルの余分な項目を拒否する", () => {
    const states = patch(statesOf("W0-01"), 1, "tiles", (t) => {
      entry(t, 1).road = true
      return t
    })
    expectRejected("W0-01", states, "キー")
  })

  it("initialStateForgedTest: 状態0の資金を書き換えたら初期状態と一致しない", () => {
    let states = statesOf("W0-01")
    for (let i = 0; i < states.length; i++) states = patch(states, i, "treasury", (t) => { entry(t, "A")["#bigint"] = String(Number(entry(t, "A")["#bigint"]) + 1); return t })
    expectRejected("W0-01", states, "初期状態")
  })

  it("doubleHarvestTest: 先着したマスにさらに安定生産（資金 +2）を足した手番終了は説明できない", () => {
    const states = patch(statesOf("W0-01"), 2, "treasury", (t) => { entry(t, "A")["#bigint"] = "7"; return t })
    expectRejected("W0-01", states, "説明できません")
  })

  it("harvestFlagForgedTest: 収穫済みを付けなかった手番終了は説明できない", () => {
    const states = patch(statesOf("W0-01"), 2, "tiles", (t) => { entry(t, 1).harvestedThisTurn = false; return t })
    expectRejected("W0-01", states, "説明できません")
  })

  it("productionAfterCapitalFallTest: 首都陥落の手番終了で安定生産（+4）を足すと説明できない", () => {
    const base = statesOf("W0-07")
    let states = base
    for (const i of [6, 7]) states = patch(states, i, "treasury", (t) => { entry(t, "B")["#bigint"] = "4"; return t })
    for (const i of [6, 7]) states = patch(states, i, "vpBreakdown", (vp) => {
      const b = entry(vp.value, "B")
      b.treasury["#bigint"] = "4"
      b.total["#bigint"] = String(Number(b.total["#bigint"]) + 4)
      return vp
    })
    expectRejected("W0-07", states, "説明できません")
  })

  it("healOverCapTest: HP が初期値を超える回復は拒否する", () => {
    const states = patch(statesOf("W0-05"), 4, "units", (u) => { entry(u, "A1").hp["#bigint"] = "5"; return u })
    expectRejected("W0-05", states, "初期 HP")
  })

  it("enclaveHealTest: 飛び地での回復（HP +1）は説明できない", () => {
    // W0-03 の状態5（T2 の A 手番末）: A1 は飛び地 1 にいる。HP を減らした写しで回復を偽る代わりに、満タンの A1 の HP を前後で偽る。
    let states = statesOf("W0-03")
    for (const i of [3, 4]) states = patch(states, i, "units", (u) => { entry(u, "A1").hp["#bigint"] = "2"; return u })
    states = patch(states, 5, "units", (u) => { entry(u, "A1").hp["#bigint"] = "3"; return u })
    expectRejected("W0-03", states, "説明できません")
  })

  it("frozenBrokenTest: 決着後ステップで資金が変わったら説明できない", () => {
    const states = patch(statesOf("W0-07"), 7, "treasury", (t) => { entry(t, "A")["#bigint"] = "9"; return t })
    expectRejected("W0-07", states, /状態7|状態6→7/)
  })

  it("connectedForgedTest: 補給接続の偽装（遮断を無視）を拒否する", () => {
    const states = patch(statesOf("W0-03"), 3, "connectedTiles", (c) => { entry(c, "A")["#set"] = [1, 2, 3].map((n) => ({ "#bigint": String(n) })); return c })
    expectRejected("W0-03", states, "補給接続")
  })

  it("seaOwnedTest: 海マスの領有を拒否する（P-10）", () => {
    const states = patch(statesOf("W0-01"), 1, "tiles", (t) => { entry(t, 0).owner = { tag: "Some", value: "A" }; return t })
    expectRejected("W0-01", states, "海マス")
  })

  it("captureOnMoveTest: 移動した時点で領有した状態列は説明できない（V3-05）", () => {
    const states = patch(statesOf("W0-01"), 1, "tiles", (t) => { entry(t, 1).owner = { tag: "Some", value: "A" }; return t })
    expectRejected("W0-01", states, /補給接続|説明できません/)
  })

  it("vpForgedTest: 決着時の VP 内訳の偽装を拒否する", () => {
    const states = patch(statesOf("W0-06"), 3, "vpBreakdown", (vp) => { entry(vp.value, "A").total["#bigint"] = "99"; return vp })
    expectRejected("W0-06", states, "VP 内訳")
  })

  it("slotForgedTest: 2部隊目が行動しても行動枠が減らない状態列は説明できない", () => {
    const states = patch(statesOf("W0-06"), 2, "remainingSlots", () => ({ "#bigint": "1" }))
    expectRejected("W0-06", states, /説明できません|行動枠/)
  })

  it("defeatCountForgedTest: 撃破数の偽装を拒否する", () => {
    const states = patch(statesOf("W0-05"), 3, "defeatedEnemyCount", (d) => { entry(d, "A")["#bigint"] = "2"; return d })
    expectRejected("W0-05", states, "defeatedEnemyCount")
  })

  it("skipTurnTest: 手番を飛ばした状態列は説明できない", () => {
    const states = statesOf("W0-04")
    states.splice(2, 1)
    expectRejected("W0-04", states, "説明できません")
  })

  void units
})

describe("生成済みの ITF（固定フィクスチャ）", () => {
  const dir = root("tests/mbt/fixtures/m3-witnesses")
  it.each([...F0_WITNESS_NAMES])("fixtureTest: %s の固定フィクスチャが独立チェッカーを通る", (name) => {
    const file = `${dir}/${name}.itf.json`
    expect(existsSync(file), file).toBe(true)
    expect(checkF0Witness(name, JSON.parse(readFileSync(file, "utf8")).states)).toContain("反例")
  })
})

// M3-A01-S03: 生 ITF テキストの JSON メンバー重複は、JSON.parse の上書きより前に拒否する。
describe("f0-mvp-witness.mjs: 生 ITF テキストの重複メンバー", () => {
  const text = () => JSON.stringify({ vars: [], states: statesOf("W0-01") })
  it("rawTextAcceptTest: 重複のないテキストは状態列版と同じく受理する", () => {
    expect(checkF0WitnessText("W0-01", text())).toMatch(/^反例/)
  })
  it("rawDuplicateTurnTest: 状態0の turn を重複させたテキストを拒否する（JSON.parse では元と同じ値になる）", () => {
    const forged = duplicateFirstTurn(text())
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => checkF0WitnessText("W0-01", forged)).toThrow(/重複/)
  })
})
