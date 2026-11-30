import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import {
  checkF5Witness,
  checkF5WitnessText,
  classifyF5Transitions,
  F5_AUXILIARY_VARIABLES,
  F5_BOARD,
  F5_INSTANCES,
  F5_OBSERVED_VARIABLES,
  F5_WITNESS_INSTANCE,
  F5_WITNESS_NAMES,
  initialF5State,
} from "../../scripts/f5-tech-ranged-witness.mjs"
import { F5, F5W, F5_FIXTURES, F5_WITNESS_DIR, M4B_CHECKS, parseF5Instances, renderM4bStepTable } from "../../scripts/m4b-checks.mjs"
import { convertF5TlcTraceToItf } from "../../scripts/tlc-trace-to-itf.mjs"
import { entry, patch, patchFrom, play } from "./helpers/f5-itf-builder.ts"
import type { F5TestInstance, ItfState, Op } from "./helpers/f5-itf-builder.ts"

// M4b F5（技術ツリー・伝播・追加研究・科学勝利・長距離攻撃・航海・内政）の Witness チェッカーと M4b スイート一覧の単体テスト。
// 正例（事象が起きる）・負例（よく似ているが起きない）・偽造（規則で説明できない、または ITF として不正）を対にする。
// 正例の独立な裏付けは、TLC が生成した固定フィクスチャ（tests/mbt/fixtures/m4b-witnesses）をチェッカーが受理すること。

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))

const W01: Op[] = ["T:C", "end", "B1>4", "B1>3", "end", "A1@3"]
const W02: Op[] = ["T:C", "A1+D", "end", "B1>4", "B1>3", "end", "end", "T:C", "B1@1"]
const W03: Op[] = ["T:N", "A0>6", "A0>7", "A1>0", "A1>6"]
const W04: Op[] = ["A1+E", "T:D", "end", "end", "A0+S", "end"]
const W05: Op[] = ["T:C", "end", "end", "end", "end", "end"]
const W06: Op[] = ["res", "end", "end", "res~"]
const W07: Op[] = ["res", "T:C", "T:N", "end", "end", "res", "T:M"]
const W08: Op[] = ["end", "B1>4", "B1>3", "end", "T:C", "A1@3", "end", "end", "A1+D"]

const POSITIVE: [string, F5TestInstance, Op[]][] = [
  ["W5-01", "f5_witnesses_ranged", W01],
  ["W5-02", "f5_witnesses_ranged", W02],
  ["W5-03", "f5_witnesses_tech", W03],
  ["W5-04", "f5_witnesses_tech", W04],
  ["W5-05", "f5_witnesses_tech", W05],
  ["W5-06", "f5_witnesses_tech", W06],
  ["W5-07", "f5_witnesses_tech", W07],
  ["W5-08", "f5_witnesses_ranged", W08],
]
const statesOf = (name: string): ItfState[] => {
  const [, inst, ops] = POSITIVE.find(([n]) => n === name) as [string, F5TestInstance, Op[]]
  return play(inst, ops)
}
const expectRejected = (name: string, states: ItfState[], message: RegExp | string): void => {
  expect(() => checkF5Witness(name, states)).toThrow(message)
}
const keyOf = (state: ItfState, name: string): string => Object.keys(state).find((k) => k.endsWith(`::${name}`)) as string
const setInt = (map: any, key: string | number, n: number) => { entry(map, key)["#bigint"] = String(n); return map }
const setHp = (units: any, id: string, n: number) => { entry(units, id).hp["#bigint"] = String(n); return units }
const intOf = (map: any, key: string | number): number => Number(entry(map, key)["#bigint"])

describe("一覧と設定", () => {
  it("witnessListTest: W5-01〜W5-08 の8本で、長距離系は f5_witnesses_ranged、技術系は f5_witnesses_tech", () => {
    expect([...F5_WITNESS_NAMES]).toEqual(["W5-01", "W5-02", "W5-03", "W5-04", "W5-05", "W5-06", "W5-07", "W5-08"])
    for (const [name, inst] of POSITIVE) expect(F5_WITNESS_INSTANCE[name]).toBe(inst)
  })

  it("variableSetTest: 観測18項目（16＋techs・techFirstUnlockedTurn）と補助3変数", () => {
    expect(F5_OBSERVED_VARIABLES).toHaveLength(18)
    expect([...F5_OBSERVED_VARIABLES]).toEqual(expect.arrayContaining(["techs", "techFirstUnlockedTurn", "maxSlotsThisTurn", "science"]))
    expect([...F5_AUXILIARY_VARIABLES]).toEqual(["lastAction", "frozen", "history"])
  })

  it("boardTest: 2×6 の odd-r 盤面は 180 度回転で自己同型・山 2/9・海 5/6・山越し距離2（1↔3・10↔8）", () => {
    const mirror = (t: number) => 11 - t
    for (const [a, b] of F5_BOARD.edges) {
      expect(F5_BOARD.edges.some(([x, y]: [number, number]) => (x === mirror(a) && y === mirror(b)) || (x === mirror(b) && y === mirror(a)))).toBe(true)
    }
    for (const t of F5_BOARD.tileIds) {
      expect(F5_BOARD.feature[mirror(t)]).toBe(F5_BOARD.feature[t])
      expect(F5_BOARD.terrain[mirror(t)]).toBe(F5_BOARD.terrain[t])
    }
    expect(F5_BOARD.tileIds.filter((t: number) => F5_BOARD.terrain[t] === "Mountain")).toEqual([2, 9])
    expect(F5_BOARD.tileIds.filter((t: number) => F5_BOARD.terrain[t] === "Sea")).toEqual([5, 6])
    expect(new Set(F5_BOARD.land.map((t: number) => F5_BOARD.feature[t]))).toEqual(new Set(["Forest", "Hill", "Resource", "Ruins"]))
  })

  it("unknownWitnessTest: 未定義の名前と空の状態列を拒否する", () => {
    expect(() => checkF5Witness("W5-09", statesOf("W5-06"))).toThrow("定義されていません")
    expect(() => checkF5Witness("W5-06", [])).toThrow("状態がありません")
  })

  it("initialStateTest: 初期状態は資金4・科学3・行動枠3・技術なし・世界初解禁ターンはすべて未設定", () => {
    const s = initialF5State("f5_witnesses_tech")
    expect(s.connectedTiles).toEqual({ A: [0, 1], B: [10, 11] })
    expect(s.treasury).toEqual({ A: 4, B: 4 })
    expect(s.science).toEqual({ A: 3, B: 3 })
    expect(s.maxSlotsThisTurn).toBe(3)
    expect(s.techs).toEqual({ A: [], B: [] })
    expect(s.techFirstUnlockedTurn).toEqual({ Combat: 0, Domestic: 0, Medieval: 0, Navigation: 0 })
    expect(s.units["A2"]).toMatchObject({ deployed: false, hp: 0, pos: -1 })
  })

  it("instanceMatchesModelTest: チェッカーのインスタンス設定が .qnt の f5_machine の定数（PLOTTABLE など）と一致する（M4b-T03 の補完モデル f5_ranged_mbt を含む）", () => {
    const parsed = {
      ...parseF5Instances(readFileSync(root(F5), "utf8")),
      ...parseF5Instances(readFileSync(root(F5W), "utf8")),
      ...parseF5Instances(readFileSync(root("tests/mbt/models/f5_ranged_mbt.qnt"), "utf8")),
    }
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(F5_INSTANCES).sort())
    for (const [name, inst] of Object.entries(F5_INSTANCES) as [string, any][]) {
      const q = parsed[name] as any
      expect({ name, maxTurns: q.maxTurns, plottable: q.plottable, recruiters: q.recruiters, unlockers: q.unlockers, unlockable: q.unlockable,
        researchers: q.researchers, allowCrit: q.allowCrit, allowFumble: q.allowFumble }).toEqual({
        name, maxTurns: inst.maxTurns, plottable: [...inst.plottable].sort(), recruiters: [...inst.recruiters].sort(),
        unlockers: [...inst.unlockers].sort(), unlockable: [...inst.unlockable].sort(), researchers: [...inst.researchers].sort(),
        allowCrit: inst.allowCrit, allowFumble: inst.allowFumble,
      })
    }
  })
})

describe("遷移の分類", () => {
  it("classifyRangedTest: 技術の解禁（首都の自動防衛）と丘からの山越し長距離（3）を分類する", () => {
    const t = classifyF5Transitions(statesOf("W5-01"), "f5_witnesses_ranged")
    expect(t.map((x: any) => x.kind)).toEqual(["unlock", "end", "move", "move", "end", "ranged"])
    expect(t[0]).toMatchObject({ kind: "unlock", tech: "Combat", capitalDefenseGranted: true })
    expect(t[5]).toMatchObject({ kind: "ranged", unit: "A1", from: 1, to: 3, dealt: 3, taken: 0, killed: false, hill: true, overMountain: true })
  })

  it("classifyCounterTest: 防衛施設の目標への長距離（先制1）と長距離反撃（2）を分類する", () => {
    const t = classifyF5Transitions(statesOf("W5-02"), "f5_witnesses_ranged")
    expect(t.at(-1)).toMatchObject({ kind: "ranged", unit: "B1", to: 1, dealt: 1, taken: 2, killed: false, attackerDied: false, defense: true })
  })

  it("classifyTechTest: 追加研究（通常・ファンブル）・伝播（首都の自動防衛）・中世の科学勝利を分類する", () => {
    const r = classifyF5Transitions(statesOf("W5-06"), "f5_witnesses_tech")
    expect(r[0]).toMatchObject({ kind: "research", fumble: false, gained: 4 })
    expect(r[3]).toMatchObject({ kind: "research", fumble: true, gained: 2 })
    const s = classifyF5Transitions(statesOf("W5-05"), "f5_witnesses_tech")
    expect(s.at(-1)).toMatchObject({ kind: "end", settlement: { spread: ["Combat"], spreadDefenseGranted: true } })
    expect(s.slice(1, -1).every((x: any) => x.kind === "end" && x.settlement.spread.length === 0)).toBe(true)
    const m = classifyF5Transitions(statesOf("W5-07"), "f5_witnesses_tech")
    expect(m.at(-1)).toMatchObject({ kind: "unlock", tech: "Medieval", victory: true })
  })

  it("classifyDomesticTest: 内政技術の安定生産（経済 2+1・科学 2+1）を精算に含める", () => {
    const t = classifyF5Transitions(statesOf("W5-04"), "f5_witnesses_tech")
    expect(t[2]).toMatchObject({ kind: "end", settlement: { stableConnected: [0, 1], treasury: 9, science: 3, domestic: true } })
    expect(t.at(-1)).toMatchObject({ kind: "end", settlement: { treasury: 9, science: 6, domestic: true } })
  })

  it("classifyNavigationTest: 航海技術の後の海マスへの移動と航路化を分類する", () => {
    const t = classifyF5Transitions(statesOf("W5-03"), "f5_witnesses_tech")
    expect(t.map((x: any) => x.kind)).toEqual(["unlock", "move", "move", "move", "move"])
    expect(t[4]).toMatchObject({ kind: "move", unit: "A1", from: 0, to: 6 })
  })
})

describe("正例", () => {
  it.each(POSITIVE)("positiveTest: %s の事象を状態差から確認する", (name, inst, ops) => {
    expect(checkF5Witness(name, play(inst, ops))).toContain("反例")
  })

  it("alternativeW08Test: B の側でも W5-08（拒否 → 解禁 → 長距離 → 防衛施設）が成り立つ", () => {
    const states = play("f5_witnesses_ranged", ["A1>7", "A1>8", "end", "T:C", "B1@8", "end", "end", "B1+D"])
    expect(checkF5Witness("W5-08", states)).toContain("反例")
  })

  it("auxiliaryIgnoredTest: 補助変数（lastAction・frozen・history）の中身を偽っても結果は変わらない", () => {
    let states = statesOf("W5-02")
    states = patchFrom(states, 0, "lastAction", () => ({ forged: true }))
    states = patchFrom(states, 0, "frozen", () => ({ "#set": [{ "#bigint": "1" }] }))
    states = patchFrom(states, 0, "history", () => "偽")
    expect(checkF5Witness("W5-02", states)).toContain("反例")
  })

  it("mbtKeysAllowedTest: quint run --mbt の mbt:: 変数は無視する", () => {
    const states = statesOf("W5-06").map((s) => ({ ...s, "mbt::actionTaken": "AdditionalResearch", "mbt::nondetPicks": {} }))
    expect(checkF5Witness("W5-06", states)).toContain("反例")
  })
})

describe("負例（よく似ているが事象が起きない）", () => {
  const negatives: [string, string, F5TestInstance, Op[]][] = [
    ["W5-01", "解禁だけで長距離なし", "f5_witnesses_ranged", W01.slice(0, 5)],
    ["W5-01", "森 7 からの距離2（間に陸 8 がある）", "f5_witnesses_ranged", ["T:C", "A1>7", "end", "B1>4", "B1>3", "end", "A1@3"]],
    ["W5-02", "防衛施設のない目標への長距離（反撃なし）", "f5_witnesses_ranged", W01],
    ["W5-02", "防衛施設を建てたが撃たれていない", "f5_witnesses_ranged", W02.slice(0, 8)],
    ["W5-03", "海への進入が1回だけ", "f5_witnesses_tech", W03.slice(0, 3)],
    ["W5-04", "内政技術なしの施設", "f5_witnesses_tech", ["A1+E", "end", "end", "A0+S", "end"]],
    ["W5-04", "内政技術と経済施設だけ", "f5_witnesses_tech", W04.slice(0, 3)],
    ["W5-05", "まだ2ターン経っていない", "f5_witnesses_tech", W05.slice(0, 4)],
    ["W5-05", "航海技術の伝播（首都の自動防衛なし）", "f5_witnesses_tech", ["T:N", "end", "end", "end", "end", "end"]],
    ["W5-06", "通常の追加研究だけ", "f5_witnesses_tech", ["res"]],
    ["W5-06", "ファンブルだけ", "f5_witnesses_tech", ["res~"]],
    ["W5-07", "先行2系統の解禁だけ", "f5_witnesses_tech", W07.slice(0, 3)],
    ["W5-08", "長距離の拒否を通らない（先に解禁済み）", "f5_witnesses_ranged", ["T:C", "end", "B1>4", "B1>3", "end", "A1@3", "end", "end", "A1+D"]],
    ["W5-08", "長距離までで防衛施設を建てていない", "f5_witnesses_ranged", W08.slice(0, 6)],
  ]
  it.each(negatives)("negativeTest: %s（%s）は不合格", (name, _label, inst, ops) => {
    expectRejected(name, play(inst, ops), "事象が反例の状態遷移で確認できません")
  })
})

describe("偽造（規則で説明できない・ITF として不正）", () => {
  it("rangedCritTest: 長距離にクリティカル（+1）が乗った（B1 の HP 0）状態列は説明できない", () => {
    const states = patch(statesOf("W5-01"), 6, "units", (u) => setHp(u, "B1", 0))
    expectRejected("W5-01", states, /説明できません|盤外/)
  })

  it("rangedEnterTest: 長距離の撃破で攻撃側が目標へ進入した状態列は説明できない", () => {
    const states = statesOf("W5-02")
    const last = states.length - 1
    const forged = patch(states, last, "units", (u) => { entry(u, "B1").pos["#bigint"] = "2"; return u })
    expectRejected("W5-02", forged, /説明できません|陸マス/)
  })

  it("rangedTrafficTest: 長距離で目標の通行回数が増えた状態列は説明できない", () => {
    const states = patch(statesOf("W5-01"), 6, "tiles", (t) => { entry(t, 3).traffic["#bigint"] = "2"; entry(t, 3).hasRoad = true; return t })
    expectRejected("W5-01", states, /説明できません|補給接続/)
  })

  it("counterWithoutDefenseTest: 防衛施設のない目標からの長距離反撃（A1 の HP 2）は説明できない", () => {
    const states = patch(statesOf("W5-01"), 6, "units", (u) => setHp(u, "A1", 2))
    expectRejected("W5-01", states, "説明できません")
  })

  it("surviveLethalRangedCounterTest: 致死の長距離反撃なのに攻撃側が HP1 で残る状態列は説明できない", () => {
    // T1: A が戦闘技術・1 に防衛施設、B1 は 3。T2: A1 が 3 を撃って B1 は HP1。B が戦闘技術を解禁して 1 を撃つ → 反撃2 で B1 は消滅。
    const ops: Op[] = ["T:C", "A1+D", "end", "B1>4", "B1>3", "end", "A1@3", "end", "T:C", "B1@1"]
    const states = play("f5_witnesses_ranged", ops)
    const last = states.length - 1
    const real = states[last] as ItfState
    expect(entry(real[keyOf(real, "units")], "B1").hp["#bigint"]).toBe("0")
    expect(intOf(real[keyOf(real, "defeatedEnemyCount")], "A")).toBe(1)
    const forged = structuredClone(states)
    const f = forged[last] as ItfState
    const b1 = entry(f[keyOf(f, "units")], "B1")
    Object.assign(b1, structuredClone(entry((states[last - 1] as ItfState)[keyOf(real, "units")], "B1")))
    b1.hp["#bigint"] = "1"
    b1.mp["#bigint"] = "0"
    b1.actedThisTurn = true
    setInt(f[keyOf(f, "defeatedEnemyCount")], "A", 0)
    expectRejected("W5-02", forged, "説明できません")
  })

  it("surviveLethalMeleeCounterTest: 致死の近接反撃なのに攻撃側が HP1 で残る状態列は説明できない", () => {
    const ops: Op[] = ["T:C", "A1>7", "end", "B1>4", "B1>3", "end", "A1@3", "end", "B1>8", "B1*7"]
    const states = play("f5_witnesses_ranged", ops)
    const last = states.length - 1
    const real = states[last] as ItfState
    expect(entry(real[keyOf(real, "units")], "B1").hp["#bigint"]).toBe("0")
    const forged = structuredClone(states)
    const f = forged[last] as ItfState
    const b1 = entry(f[keyOf(f, "units")], "B1")
    Object.assign(b1, structuredClone(entry((states[last - 1] as ItfState)[keyOf(real, "units")], "B1")))
    b1.hp["#bigint"] = "1"
    b1.mp["#bigint"] = "0"
    setInt(f[keyOf(f, "defeatedEnemyCount")], "A", 0)
    expectRejected("W5-02", forged, "説明できません")
  })

  it("rangedNoTechTest: 戦闘技術なしの長距離は説明できない", () => {
    // W5-08 の T2 で解禁の前に撃ったことにする（解禁の状態を飛ばす）。
    const states = statesOf("W5-08")
    const forged = [...states.slice(0, 5), ...patchFrom(states.slice(6), 0, "techs", (t) => ({ "#map": [["A", { "#set": [] }], ["B", { "#set": [] }]] }))]
    expectRejected("W5-08", forged, /説明できません|防衛施設|世界初解禁/)
  })

  it("spreadEarlyTest: 世界初解禁から1ターンで伝播した状態列は説明できない", () => {
    // A が T1 に解禁 → B の T2 の手番開始で B に伝播（早すぎる）させる。
    const states = statesOf("W5-05").slice(0, 4)
    const forged = patch(patch(states, 3, "techs", () => ({ "#map": [["A", { "#set": ["Combat"] }], ["B", { "#set": ["Combat"] }]] })), 3, "tiles", (t) => {
      entry(t, 11).defenseFacility = true
      return t
    })
    expectRejected("W5-05", forged, /説明できません|伝播/)
  })

  it("medievalSpreadTest: 中世技術が相手に伝わった状態は拒否する", () => {
    const states = statesOf("W5-07")
    const last = states.length - 1
    const forged = patch(states, last, "techs", () => ({ "#map": [["A", { "#set": ["Combat", "Medieval", "Navigation"] }], ["B", { "#set": ["Medieval"] }]] }))
    expectRejected("W5-07", forged, /中世|説明できません|VP/)
  })

  it("medievalNoPrereqTest: 先行1系統で中世を解禁した状態列は説明できない", () => {
    // 研究 → 戦闘 → （航海を飛ばして）中世の解禁で勝ったことにする。
    const base = play("f5_witnesses_tech", ["res", "T:C"])
    const won = play("f5_witnesses_tech", W07).at(-1) as ItfState
    const forged = structuredClone(won)
    forged[keyOf(forged, "techs")] = { "#map": [["A", { "#set": ["Combat", "Medieval"] }], ["B", { "#set": [] }]] }
    expectRejected("W5-07", [...base, forged], /説明できません|中世|VP|世界初解禁/)
  })

  it("researchSlotTest: 行動枠を使わない追加研究は説明できない", () => {
    const states = patch(statesOf("W5-06"), 1, "remainingSlots", () => ({ "#bigint": "3" }))
    expectRejected("W5-06", states, "説明できません")
  })

  it("domesticBonusMissingTest: 内政技術の施設 +1 が乗らない精算は説明できない", () => {
    const states = statesOf("W5-04")
    const forged = patchFrom(states, 3, "treasury", (t) => setInt(t, "A", intOf(t, "A") - 1))
    expectRejected("W5-04", forged, /説明できません|VP/)
  })

  it("capitalDefenseMissingTest: 戦闘技術の解禁で首都に防衛施設が付かない状態は拒否する", () => {
    const states = patchFrom(statesOf("W5-01"), 1, "tiles", (t) => { entry(t, 0).defenseFacility = false; return t })
    expectRejected("W5-01", states, /首都|説明できません/)
  })

  it("seaWithoutNavigationTest: 航海技術のない勢力の部隊が海にいる状態を拒否する（P5-10）", () => {
    const states = patch(statesOf("W5-06"), 1, "units", (u) => { entry(u, "A0").pos["#bigint"] = "6"; return u })
    expectRejected("W5-06", states, /航海/)
  })

  it("firstUnlockForgedTest: 世界初解禁ターンの書き換えは拒否する", () => {
    const states = patch(statesOf("W5-01"), 1, "techFirstUnlockedTurn", (m) => setInt(m, "Combat", 0))
    expectRejected("W5-01", states, /世界初解禁/)
  })

  it("unknownTechTest: 未知の技術名を拒否する", () => {
    const states = patch(statesOf("W5-06"), 1, "techs", () => ({ "#map": [["A", { "#set": ["Bronze"] }], ["B", { "#set": [] }]] }))
    expectRejected("W5-06", states, /Bronze/)
  })

  it("duplicateKeyTest: units の重複キーを拒否する", () => {
    const states = patch(statesOf("W5-06"), 1, "units", (u) => ({ "#map": [...u["#map"], u["#map"][0]] }))
    expectRejected("W5-06", states, "重複")
  })

  it("missingVariableTest: 補助変数が欠けた状態を拒否する", () => {
    const states = statesOf("W5-06")
    delete (states[1] as ItfState)[keyOf(states[1] as ItfState, "history")]
    expectRejected("W5-06", states, "21変数")
  })

  it("extraFieldTest: タイルの余分な項目を拒否する", () => {
    const states = patch(statesOf("W5-06"), 1, "tiles", (t) => { entry(t, 1).fort = true; return t })
    expectRejected("W5-06", states, "キー")
  })

  it("unknownTagTest: 未知の勝敗理由タグを拒否する", () => {
    const states = patch(statesOf("W5-06"), 1, "victoryReason", () => ({ tag: "TimeUp", value: { "#tup": [] } }))
    expectRejected("W5-06", states, "TimeUp")
  })

  it("initialStateForgedTest: 状態0の科学を書き換えたら初期状態と一致しない", () => {
    const states = patchFrom(statesOf("W5-06"), 0, "science", (s) => setInt(s, "B", 4))
    expectRejected("W5-06", states, "初期状態")
  })
})

describe("生成済みの ITF（TLC の固定フィクスチャ）", () => {
  const dir = root(F5_FIXTURES)
  it.each([...F5_WITNESS_NAMES])("fixtureTest: %s の固定フィクスチャが独立チェッカーを通る", (name) => {
    const file = `${dir}/${name}.itf.json`
    expect(existsSync(file), file).toBe(true)
    expect(checkF5WitnessText(name, readFileSync(file, "utf8"))).toContain("反例")
  })
})

describe("生 ITF テキストの重複メンバー", () => {
  const text = () => JSON.stringify({ vars: [], states: statesOf("W5-06") })
  it("rawTextAcceptTest: 重複のないテキストは状態列版と同じく受理する", () => {
    expect(checkF5WitnessText("W5-06", text())).toMatch(/^反例/)
  })
  it("rawDuplicateTurnTest: 状態0の turn を重複させたテキストを拒否する", () => {
    const forged = duplicateFirstTurn(text())
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => checkF5WitnessText("W5-06", forged)).toThrow(/重複/)
  })
})

describe("TLC JSON → ITF 変換（F5）", () => {
  it("convertRejectsUnknownVarTest: f5_machine 以外の変数名を拒否する", () => {
    expect(() => convertF5TlcTraceToItf({ vars: ["m_f4_machine_turn"], counterexample: { state: [[1, {}]] } })).toThrow("f5_machine")
  })
})

describe("M4b スイートの検査一覧（scripts/m4b-checks.mjs）", () => {
  const tlc = M4B_CHECKS.filter((c: any) => c.kind === "tlc")
  const negatives = tlc.filter((c: any) => c.expected === "violation")

  it("suiteListTest: F5 の TLC 全探索6本・TLC 負例10本以上・Witness 8本がそろい、ID は一意で Apalache 検査はない", () => {
    const ids = M4B_CHECKS.map((c: any) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(M4B_CHECKS.every((c: any) => c.family === "F5")).toBe(true)
    expect(tlc.filter((c: any) => c.expected === "pass").map((c: any) => c.tlc.main).sort()).toEqual(
      ["f5_domestic", "f5_medieval_victory", "f5_navigation", "f5_ranged_combat", "f5_tech_spread", "f5_ten_turns"])
    expect(negatives.length).toBeGreaterThanOrEqual(10)
    expect(tlc.every((c: any) => c.tlc.file === F5)).toBe(true)
    expect(M4B_CHECKS.some((c: any) => c.kind === "apalache")).toBe(false)
    for (const c of tlc.filter((x: any) => x.expected === "pass") as any[]) {
      expect(c.tlc.invariants).toEqual(["allInvariants"])
      expect(c.tlc.temporal).toContain("propF5Transitions")
    }
    expect((tlc.find((c: any) => c.tlc.main === "f5_ten_turns" && c.expected === "pass") as any).tlc.temporal).toContain("propF5_P12_EventuallyFinished")
  })

  it("suiteWitnessTest: Witness は W5-01〜W5-08 の8本で、ITF は artifacts/m4b-witnesses とフィクスチャへ書く", () => {
    const ws = M4B_CHECKS.filter((c: any) => c.kind === "witness").map((c: any) => c.witness)
    expect(ws.map((w: any) => w.name)).toEqual([...F5_WITNESS_NAMES])
    for (const w of ws) {
      expect(w.file).toBe(F5W)
      expect(w.path).toBe(`${F5_WITNESS_DIR}/${w.name}.itf.json`)
      expect(w.fixture).toBe(`${F5_FIXTURES}/${w.name}.itf.json`)
      expect(w.main).toBe(F5_WITNESS_INSTANCE[w.name])
    }
  })

  it("suiteNegativeTest: 指示書の負例（中世の前提・長距離の技術・防衛施設の技術・移動後・射程・海進入・反撃・致死反撃・凍結・停滞・伝播）を含む", () => {
    const steps = negatives.map((c: any) => c.tlc.step)
    expect(steps).toEqual(expect.arrayContaining([
      "stepMedievalNoPrereq", "stepMedievalNoVictory", "stepSpreadEarly", "stepRangedNoTech", "stepDefenseNoTech", "stepRangedAfterMove",
      "stepRangedAnyRange", "stepSeaNoNavigation", "stepRangedCounterAlways", "stepRangedSurviveLethal", "stepMeleeSurviveLethal",
      "stepThawFinished", "stepStallAtLimit",
    ]))
  })

  it("suiteLethalCounterTest: 致死反撃の生存（近接・長距離）を P5-08 と propF5Transitions の両方で違反として検出する", () => {
    for (const step of ["stepRangedSurviveLethal", "stepMeleeSurviveLethal"]) {
      const cs = negatives.filter((c: any) => c.tlc.step === step)
      expect(cs.some((c: any) => c.tlc.invariants.includes("invF5_P08_HpAndCombat") && c.tlc.temporal.length === 0)).toBe(true)
      expect(cs.some((c: any) => c.tlc.invariants.length === 0 && c.tlc.temporal.includes("propF5Transitions"))).toBe(true)
    }
  })

  it("suiteSeaTemporalTest: 航海なしの海進入（stepSeaNoNavigation）を P5-10 と propF5Transitions 単独の両方で違反として検出する（M4b-A01 Minor S02）", () => {
    const cs = negatives.filter((c: any) => c.tlc.step === "stepSeaNoNavigation")
    expect(cs.some((c: any) => c.tlc.invariants.includes("invF5_P10_TerrainAndNavigation") && c.tlc.temporal.length === 0)).toBe(true)
    const temporal = M4B_CHECKS.find((c: any) => c.id === "f5-tlc-neg-sea-no-navigation-temporal") as any
    expect(temporal).toBeDefined()
    expect(temporal.expected).toBe("violation")
    expect(temporal.tlc).toMatchObject({ file: F5, main: "f5_navigation", step: "stepSeaNoNavigation", invariants: [], temporal: ["propF5Transitions"] })
  })

  it("suiteCountTest: M4b スイートは35項目（TLC 正例6・負例21・Witness 8）", () => {
    expect(M4B_CHECKS).toHaveLength(35)
    expect(tlc.filter((c: any) => c.expected === "pass")).toHaveLength(6)
    expect(negatives).toHaveLength(21)
    expect(M4B_CHECKS.filter((c: any) => c.kind === "witness")).toHaveLength(8)
  })

  it("inTurnCanEnterTest: inTurnOk は aPos を受け取り、手番内で動いて盤上に残った部隊の行き先に canEnter を要求する（M4b-A01 Minor S02）", () => {
    const src = readFileSync(root(F5), "utf8")
    const start = src.indexOf("pure def inTurnOk(")
    const body = src.slice(start, src.indexOf("pure def scienceFinishOk(", start))
    expect(body).toMatch(/aPos: UnitId -> TileId/)
    expect(body).toMatch(/aPos\.get\(id\) != OFF_BOARD/)
    expect(body).toMatch(/aPos\.get\(id\) != b\.units\.get\(id\)\.pos/)
    expect(body).toMatch(/canEnter\(k\.cfg, k\.g, b\.techs\.get\(p\), aPos\.get\(id\)\)/)
    expect(src).toMatch(/inTurn implies inTurnOk\([^)]*aFac, aPos\)/)
  })

  it("stepTableTest: 換算表の「部隊（操作できる）」は .qnt の PLOTTABLE の数と一致する", () => {
    const parsed = { ...parseF5Instances(readFileSync(root(F5), "utf8")), ...parseF5Instances(readFileSync(root(F5W), "utf8")) }
    const rows = renderM4bStepTable({ instances: parsed, depthOf: () => "—", witnessLengths: () => "—" })
    for (const [name, inst] of Object.entries(parsed) as [string, any][]) {
      const row = rows.find((r: string) => r.includes(` ${name}`))
      expect(row, name).toBeDefined()
      const cell = (row as string).split("|")[2] as string
      expect(cell.trim().startsWith(`${inst.plottable.length}`), `${name}: ${cell}`).toBe(true)
    }
  })
})
