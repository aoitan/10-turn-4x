import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import {
  checkF4Witness,
  checkF4WitnessText,
  classifyF4Transitions,
  F4_AUXILIARY_VARIABLES,
  F4_BOARD,
  F4_INSTANCES,
  F4_OBSERVED_VARIABLES,
  F4_WITNESS_INSTANCE,
  F4_WITNESS_NAMES,
  initialF4State,
} from "../../scripts/f4-domestic-witness.mjs"
import { M4A_CHECKS, F4, F4W, F4_FIXTURES } from "../../scripts/m4a-checks.mjs"
import { convertF4TlcTraceToItf } from "../../scripts/tlc-trace-to-itf.mjs"
import { entry, patch, patchFrom, play } from "./helpers/f4-itf-builder.ts"
import type { F4TestInstance, ItfState, Op } from "./helpers/f4-itf-builder.ts"

// M4a F4（7地形・施設3種・徴兵・行動枠拡張・科学基礎・近接クリティカル）の Witness チェッカーと M4a スイート一覧の単体テスト。
// 正例（事象が起きる）・負例（よく似ているが起きない）・偽造（規則で説明できない、または ITF として不正）を対にする。
// 正例の独立な裏付けは、TLC が生成した固定フィクスチャ（tests/mbt/fixtures/m4a-witnesses）をチェッカーが受理すること。

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))

const W01: Op[] = ["A1>2", "A0>1", "A0>7", "end", "B1>9", "B1>8", "end", "A1*8", "end", "B1*7"]
const W02: Op[] = ["A1>7", "end", "B1>9", "B1>8", "end", "A1+D", "end", "B1*7", "end", "A1+E", "end", "end", "A1>2", "end", "B1>7", "end"]
const W03: Op[] = ["A1+E", "end", "end", "A1+S", "end"]
const W04: Op[] = ["A1>2", "A0>1", "rec", "end", "end", "A2+D"]
const W05: Op[] = ["rec"]
const W06: Op[] = ["rec", "end", "end"]
const W07: Op[] = ["A1>2", "A1>3", "end", "B1>4", "end", "A1>2", "end", "B1>3", "end"]
const W08: Op[] = ["A1>2", "A1>3", "end", "B1>9", "B1*3!"]

const POSITIVE: [string, F4TestInstance, Op[]][] = [
  ["W4-01", "f4_witnesses_main", W01],
  ["W4-02", "f4_witnesses_facility", W02],
  ["W4-03", "f4_witnesses_main", W03],
  ["W4-04", "f4_witnesses_main", W04],
  ["W4-05", "f4_witnesses_main", W05],
  ["W4-06", "f4_witnesses_main", W06],
  ["W4-07", "f4_witnesses_main", W07],
  ["W4-08", "f4_witnesses_crit", W08],
]
const statesOf = (name: string): ItfState[] => {
  const [, inst, ops] = POSITIVE.find(([n]) => n === name) as [string, F4TestInstance, Op[]]
  return play(inst, ops)
}
const expectRejected = (name: string, states: ItfState[], message: RegExp | string): void => {
  expect(() => checkF4Witness(name, states)).toThrow(message)
}
const setInt = (map: any, key: string | number, n: number) => { entry(map, key)["#bigint"] = String(n); return map }
const setHp = (units: any, id: string, n: number) => { entry(units, id).hp["#bigint"] = String(n); return units }

describe("一覧と設定", () => {
  it("witnessListTest: W4-01〜W4-08 の8本で、W4-02 は施設、W4-08 はクリティカルのインスタンス", () => {
    expect([...F4_WITNESS_NAMES]).toEqual(["W4-01", "W4-02", "W4-03", "W4-04", "W4-05", "W4-06", "W4-07", "W4-08"])
    expect(F4_WITNESS_INSTANCE["W4-02"]).toBe("f4_witnesses_facility")
    expect(F4_WITNESS_INSTANCE["W4-08"]).toBe("f4_witnesses_crit")
    expect(Object.values(F4_WITNESS_INSTANCE).filter((i) => i === "f4_witnesses_main")).toHaveLength(6)
    expect(F4_INSTANCES.f4_witnesses_crit).toMatchObject({ allowCrit: true, maxTurns: 1, plottable: ["A1", "B1"] })
    expect(F4_INSTANCES.f4_witnesses_main).toMatchObject({ allowCrit: false, maxTurns: 3 })
  })

  it("variableSetTest: 観測16項目と補助3変数", () => {
    expect(F4_OBSERVED_VARIABLES).toHaveLength(16)
    expect([...F4_OBSERVED_VARIABLES]).toEqual(expect.arrayContaining(["maxSlotsThisTurn", "science", "exploredRuinsCount"]))
    expect([...F4_AUXILIARY_VARIABLES]).toEqual(["lastAction", "frozen", "history"])
  })

  it("boardTest: 2×6 の odd-r 盤面は 180 度回転（t → 11 − t）で地形ごと自己同型", () => {
    const mirror = (t: number) => 11 - t
    for (const [a, b] of F4_BOARD.edges) {
      expect(F4_BOARD.edges.some(([x, y]: [number, number]) => (x === mirror(a) && y === mirror(b)) || (x === mirror(b) && y === mirror(a)))).toBe(true)
    }
    for (const t of F4_BOARD.tileIds) {
      expect(F4_BOARD.feature[mirror(t)]).toBe(F4_BOARD.feature[t])
      expect(F4_BOARD.land.includes(mirror(t))).toBe(F4_BOARD.land.includes(t))
    }
    expect(new Set(Object.values(F4_BOARD.feature))).toEqual(new Set(["Plain", "Forest", "Hill", "Resource", "Ruins"]))
    expect(F4_BOARD.land).not.toContain(5)
    expect(F4_BOARD.land).not.toContain(6)
  })

  it("unknownWitnessTest: 未定義の名前と空の状態列を拒否する", () => {
    expect(() => checkF4Witness("W4-09", statesOf("W4-05"))).toThrow("定義されていません")
    expect(() => checkF4Witness("W4-05", [])).toThrow("状態がありません")
  })

  it("initialStateTest: 初期状態は A の手番開始・行動枠3・接続 A{0,1}・B{10,11}・予備の A2/B2 は未配置", () => {
    const s = initialF4State("f4_witnesses_main")
    expect(s.connectedTiles).toEqual({ A: [0, 1], B: [10, 11] })
    expect(s.maxSlotsThisTurn).toBe(3)
    expect(s.remainingSlots).toBe(3)
    expect(s.treasury).toEqual({ A: 4, B: 4 })
    expect(s.units["A2"]).toMatchObject({ deployed: false, hp: 0, pos: -1 })
    expect(s.units["A1"]).toMatchObject({ mp: 2, visitedThisTurn: [1], stationedAtTurnStart: 1, deployed: true })
  })
})

describe("遷移の分類", () => {
  it("classifyCombatTest: 丘の先制 +1（3）と森の先制 -1（1）を分類する", () => {
    const t = classifyF4Transitions(statesOf("W4-01"), "f4_witnesses_main")
    expect(t.map((x: any) => x.kind)).toEqual(["move", "move", "move", "end", "move", "move", "end", "attack", "end", "attack"])
    expect(t[7]).toMatchObject({ kind: "attack", unit: "A1", to: 8, dealt: 3, taken: 2, hill: true, forest: false, crit: false })
    expect(t[9]).toMatchObject({ kind: "attack", unit: "B1", to: 7, dealt: 1, hill: false, forest: true })
  })

  it("classifyDomesticTest: 建設・徴兵・不発・手番終了の精算（施設・資源・首都科学）を分類する", () => {
    const b = classifyF4Transitions(statesOf("W4-03"), "f4_witnesses_main")
    expect(b[0]).toMatchObject({ kind: "build", unit: "A1", facility: "Economic", tile: 1 })
    expect(b.at(-1)).toMatchObject({ kind: "end", settlement: { stableConnected: [0, 1], treasury: 8, science: 5 } })
    const r = classifyF4Transitions(statesOf("W4-04"), "f4_witnesses_main")
    expect(r[2]).toMatchObject({ kind: "recruit", outcome: "placed", unit: "A2", tile: 0 })
    const m = classifyF4Transitions(statesOf("W4-05"), "f4_witnesses_main")
    expect(m[0]).toMatchObject({ kind: "recruit", outcome: "misfired" })
  })

  it("classifyRuinsTest: 遺跡の初回探索と再領有（ボーナスなし）を分類する", () => {
    const t = classifyF4Transitions(statesOf("W4-07"), "f4_witnesses_main")
    expect(t[2]).toMatchObject({ kind: "end", settlement: { captured: [3], ruins: [3] } })
    expect(t.at(-1)).toMatchObject({ kind: "end", settlement: { captured: [3], ruins: [] } })
  })
})

describe("正例", () => {
  it.each(POSITIVE)("positiveTest: %s の事象を状態差から確認する", (name, inst, ops) => {
    expect(checkF4Witness(name, play(inst, ops))).toContain("反例")
  })

  it("auxiliaryIgnoredTest: 補助変数（lastAction・frozen・history）の中身を偽っても結果は変わらない", () => {
    let states = statesOf("W4-02")
    states = patchFrom(states, 0, "lastAction", () => ({ forged: true }))
    states = patchFrom(states, 0, "frozen", () => ({ "#set": [{ "#bigint": "1" }] }))
    states = patchFrom(states, 0, "history", () => "偽")
    expect(checkF4Witness("W4-02", states)).toContain("反例")
  })

  it("mbtKeysAllowedTest: quint run --mbt の mbt:: 変数は無視する", () => {
    const states = statesOf("W4-05").map((s) => ({ ...s, "mbt::actionTaken": "Recruit", "mbt::nondetPicks": {} }))
    expect(checkF4Witness("W4-05", states)).toContain("反例")
  })
})

describe("負例（よく似ているが事象が起きない）", () => {
  const negatives: [string, string, F4TestInstance, Op[]][] = [
    ["W4-01", "丘の +1 だけで森の軽減がない", "f4_witnesses_main", W01.slice(0, 8)],
    ["W4-01", "丘へ移動した直後の攻撃（ボーナスなし）", "f4_witnesses_main", ["A1>7", "end", "B1>9", "B1>8", "end", "A1>2", "A1*8", "A0>1", "A0>7", "end", "B1*7"]],
    ["W4-02", "防衛施設のない森への攻撃", "f4_witnesses_facility", ["A1>7", "end", "B1>9", "B1>8", "end", "end", "B1*7"]],
    ["W4-02", "最低ダメージ 1 までで占領していない", "f4_witnesses_facility", W02.slice(0, 9)],
    ["W4-03", "施設は経済だけ", "f4_witnesses_main", ["A1+E", "end"]],
    ["W4-03", "重ね置きしたがまだ手番を終えていない", "f4_witnesses_main", ["A1+E", "end", "end", "A1+S"]],
    ["W4-04", "徴兵した部隊がまだ行動していない", "f4_witnesses_main", W04.slice(0, 5)],
    ["W4-05", "首都が空いていれば徴兵（不発ではない）", "f4_witnesses_main", ["A1>2", "A0>1", "rec"]],
    ["W4-06", "不発なしで閾値を越える", "f4_witnesses_main", ["end", "end"]],
    ["W4-06", "不発で越えたが次の手番がまだ来ていない", "f4_witnesses_main", ["rec", "end"]],
    ["W4-07", "遺跡の初回探索だけ", "f4_witnesses_main", W07.slice(0, 3)],
    ["W4-08", "クリティカルなしの攻撃", "f4_witnesses_crit", ["A1>2", "A1>3", "end", "B1>9", "B1*3"]],
  ]
  it.each(negatives)("negativeTest: %s（%s）は不合格", (name, _label, inst, ops) => {
    expectRejected(name, play(inst, ops), "事象が反例の状態遷移で確認できません")
  })
})

describe("偽造（規則で説明できない・ITF として不正）", () => {
  it("hillBonusMissingTest: 丘で手番開始した攻撃に +1 が乗らない（B1 の HP 2）状態列は説明できない", () => {
    let states = statesOf("W4-01")
    for (const i of [8, 9]) states = patch(states, i, "units", (u) => setHp(u, "B1", 2))
    expectRejected("W4-01", states, "説明できません")
  })

  it("noMinDamageTest: 森＋防衛への先制が 0 ダメージ（最低 1 保証なし）なら説明できない", () => {
    const forged = patch(statesOf("W4-02").slice(0, 9), 8, "units", (u) => setHp(u, "A1", 4))
    expectRejected("W4-02", forged, "説明できません")
  })

  it("defenseKeptOnCaptureTest: 占領後も防衛施設が残る状態列は説明できない", () => {
    const states = statesOf("W4-02")
    const last = states.length - 1
    const forged = patch(states, last, "tiles", (t) => { entry(t, 7).defenseFacility = true; return t })
    expectRejected("W4-02", forged, /説明できません|VP 内訳/)
  })

  it("buildAfterMoveTest: 移動した部隊の建設（D-08 違反）は説明できない", () => {
    // A1 が 2 を領有 → 次の手番に自領 1 へ戻ってから建設（移動後）。
    const base = play("f4_witnesses_main", ["A1>2", "end", "end", "A1>1"])
    const forged = structuredClone(base.at(-1) as ItfState)
    const key = (name: string) => Object.keys(forged).find((k) => k.endsWith(`::${name}`)) as string
    entry(forged[key("tiles")], 1).economicFacility = true
    setInt(forged[key("treasury")], "A", Number(entry(forged[key("treasury")], "A")["#bigint"]) - 4)
    const a1 = entry(forged[key("units")], "A1")
    a1.mp["#bigint"] = "0"
    expectRejected("W4-03", [...base, forged], "説明できません")
  })

  it("misfireCostTest: 不発で徴兵費を消費した（資金 2）状態列は説明できない", () => {
    const states = patch(statesOf("W4-05"), 1, "treasury", (t) => setInt(t, "A", 2))
    expectRejected("W4-05", states, "説明できません")
  })

  it("recruitActsSameTurnTest: 徴兵した手番に移動力を持つ新部隊は拒否する", () => {
    const states = patch(statesOf("W4-04"), 3, "units", (u) => {
      const a2 = entry(u, "A2")
      a2.mp["#bigint"] = "2"
      a2.actedThisTurn = false
      return u
    })
    expectRejected("W4-04", states, /newlyRecruited|説明できません/)
  })

  it("slotsChangedMidTurnTest: 手番中の獲得で行動枠の上限を増やした状態列は説明できない", () => {
    const states = patch(statesOf("W4-06"), 1, "maxSlotsThisTurn", () => ({ "#bigint": "4" }))
    expectRejected("W4-06", states, /説明できません|行動枠/)
  })

  it("doubleRuinsTest: 探索済みの遺跡の再領有でボーナスを再付与した状態列は説明できない", () => {
    const states = statesOf("W4-07")
    const last = states.length - 1
    let forged = patch(states, last, "exploredRuinsCount", (c) => setInt(c, "B", 1))
    forged = patch(forged, last, "treasury", (t) => setInt(t, "B", Number(entry(t, "B")["#bigint"]) + 4))
    expectRejected("W4-07", forged, /説明できません|遺跡/)
  })

  it("critOnCounterTest: 反撃にもクリティカルが乗った（B1 の HP 1）状態列は説明できない", () => {
    const states = patch(statesOf("W4-08"), 5, "units", (u) => setHp(u, "B1", 1))
    expectRejected("W4-08", states, "説明できません")
  })

  it("surviveLethalCounterTest: 致死反撃（HP2 の A1 が森の B1 へ先制1・反撃2）なのに A1 が HP1 で攻撃元に残る状態列は説明できない", () => {
    // T1: A1 が 1→2→3、B1 が 10→4 から 3 を非会心で攻撃（A1 は HP2）。T2: A1 が森 4 の B1 を非会心で攻撃する。
    const ops: Op[] = ["A1>2", "A1>3", "end", "B1>4", "B1*3", "end", "A1*4"]
    const states = play("f4_witnesses_main", ops)
    const last = states.length - 1
    const key = (name: string) => Object.keys(states[last] as ItfState).find((k) => k.endsWith(`::${name}`)) as string
    const real = (states[last] as ItfState)
    expect(entry(real[key("units")], "A1").hp["#bigint"]).toBe("0")
    expect(entry(real[key("defeatedEnemyCount")], "B")["#bigint"]).toBe("1")
    // 壊れた遷移（stepSurviveLethalCounter と同じ）: A1 は HP1 で 3 に残り、B の撃破数も増えない。
    const forged = structuredClone(states)
    const f = forged[last] as ItfState
    const prevA1 = entry((states[last - 1] as ItfState)[key("units")], "A1")
    const a1 = entry(f[key("units")], "A1")
    Object.assign(a1, structuredClone(prevA1))
    a1.hp["#bigint"] = "1"
    a1.mp["#bigint"] = "0"
    a1.actedThisTurn = true
    setInt(f[key("defeatedEnemyCount")], "B", 0)
    expect(() => checkF4Witness("W4-01", states)).toThrow("事象が反例の状態遷移で確認できません")
    expectRejected("W4-01", forged, "説明できません")
  })

  it("firstArrivalWithFacilityTest: 資金の偽装（先着に施設の産出を足す）は説明できない", () => {
    const states = statesOf("W4-02")
    const last = states.length - 1
    const forged = patch(states, last, "treasury", (t) => setInt(t, "B", Number(entry(t, "B")["#bigint"]) + 2))
    expectRejected("W4-02", forged, /説明できません|VP 内訳/)
  })

  it("seaFacilityTest: 海マスの施設を拒否する（P-10）", () => {
    const states = patch(statesOf("W4-05"), 1, "tiles", (t) => { entry(t, 5).economicFacility = true; return t })
    expectRejected("W4-05", states, "海マス")
  })

  it("duplicateKeyTest: units の重複キーを拒否する", () => {
    const states = patch(statesOf("W4-05"), 1, "units", (u) => ({ "#map": [...u["#map"], u["#map"][0]] }))
    expectRejected("W4-05", states, "重複")
  })

  it("missingVariableTest: 補助変数が欠けた状態を拒否する", () => {
    const states = statesOf("W4-05")
    const key = Object.keys(states[1] as ItfState).find((k) => k.endsWith("::history")) as string
    delete (states[1] as ItfState)[key]
    expectRejected("W4-05", states, "19変数")
  })

  it("extraFieldTest: タイルの余分な項目を拒否する", () => {
    const states = patch(statesOf("W4-05"), 1, "tiles", (t) => { entry(t, 1).fort = true; return t })
    expectRejected("W4-05", states, "キー")
  })

  it("unknownTagTest: 未知の勝敗理由タグを拒否する", () => {
    const states = patch(statesOf("W4-05"), 1, "victoryReason", () => ({ tag: "TimeUp", value: { "#tup": [] } }))
    expectRejected("W4-05", states, "TimeUp")
  })

  it("initialStateForgedTest: 状態0の科学を書き換えたら初期状態と一致しない", () => {
    const states = patchFrom(statesOf("W4-05"), 0, "science", (s) => setInt(s, "B", 1))
    expectRejected("W4-05", states, "初期状態")
  })
})

describe("生成済みの ITF（TLC の固定フィクスチャ）", () => {
  const dir = root(F4_FIXTURES)
  it.each([...F4_WITNESS_NAMES])("fixtureTest: %s の固定フィクスチャが独立チェッカーを通る", (name) => {
    const file = `${dir}/${name}.itf.json`
    expect(existsSync(file), file).toBe(true)
    expect(checkF4WitnessText(name, readFileSync(file, "utf8"))).toContain("反例")
  })
})

describe("生 ITF テキストの重複メンバー", () => {
  const text = () => JSON.stringify({ vars: [], states: statesOf("W4-05") })
  it("rawTextAcceptTest: 重複のないテキストは状態列版と同じく受理する", () => {
    expect(checkF4WitnessText("W4-05", text())).toMatch(/^反例/)
  })
  it("rawDuplicateTurnTest: 状態0の turn を重複させたテキストを拒否する", () => {
    const forged = duplicateFirstTurn(text())
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => checkF4WitnessText("W4-05", forged)).toThrow(/重複/)
  })
})

describe("TLC JSON → ITF 変換（F4）", () => {
  it("convertRejectsUnknownVarTest: f4_machine 以外の変数名を拒否する", () => {
    expect(() => convertF4TlcTraceToItf({ vars: ["m_f0_mvp_machine_turn"], counterexample: { state: [[1, {}]] } })).toThrow("f4_machine")
  })
})

describe("M4a スイートの検査一覧（scripts/m4a-checks.mjs）", () => {
  it("suiteListTest: F4 の TLC 全探索・TLC 負例（3件以上）・Witness 8本がそろい、ID は一意", () => {
    const ids = M4A_CHECKS.map((c: any) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(M4A_CHECKS.every((c: any) => c.family === "F4")).toBe(true)
    const tlc = M4A_CHECKS.filter((c: any) => c.kind === "tlc")
    expect(tlc.filter((c: any) => c.expected === "pass").length).toBeGreaterThanOrEqual(1)
    expect(tlc.filter((c: any) => c.expected === "violation").length).toBeGreaterThanOrEqual(3)
    expect(tlc.every((c: any) => c.tlc.file === F4)).toBe(true)
    expect(M4A_CHECKS.some((c: any) => c.kind === "apalache")).toBe(false)
  })

  it("suiteWitnessTest: Witness は W4-01〜W4-08 の8本で、ITF は artifacts/m4a-witnesses とフィクスチャへ書く", () => {
    const ws = M4A_CHECKS.filter((c: any) => c.kind === "witness").map((c: any) => c.witness)
    expect(ws.map((w: any) => w.name)).toEqual([...F4_WITNESS_NAMES])
    for (const w of ws) {
      expect(w.file).toBe(F4W)
      expect(w.path).toBe(`artifacts/m4a-witnesses/${w.name}.itf.json`)
      expect(w.fixture).toBe(`${F4_FIXTURES}/${w.name}.itf.json`)
      expect(w.main).toBe(F4_WITNESS_INSTANCE[w.name])
    }
  })

  it("suiteNegativeTest: 指示書の4負例（移動後建設・防衛残存・遺跡二重・徴兵同T行動）を含む", () => {
    const steps = M4A_CHECKS.filter((c: any) => c.kind === "tlc" && c.expected === "violation").map((c: any) => c.tlc.step)
    expect(steps).toEqual(expect.arrayContaining(["stepBuildAfterMove", "stepKeepDefenseOnCapture", "stepDoubleRuins", "stepRecruitActsSameTurn"]))
  })

  it("suiteSurviveCounterTest: 致死反撃の生存（M4a-A01-S03）を f4_two_turns の P4-08 で違反として検出する負例がある", () => {
    const c = M4A_CHECKS.find((x: any) => x.id === "f4-tlc-neg-survive-counter-p08") as any
    expect(c).toBeDefined()
    expect(c.expected).toBe("violation")
    expect(c.tlc).toMatchObject({ file: F4, main: "f4_two_turns", step: "stepSurviveLethalCounter", invariants: ["invF4_P08_HpAndCombat"], temporal: [] })
  })
})
