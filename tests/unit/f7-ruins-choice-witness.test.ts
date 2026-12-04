import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import {
  checkF7Witness,
  checkF7WitnessText,
  classifyF7Transitions,
  f7PhaseViewOf,
  f7Successors,
  F7_AUXILIARY_VARIABLES,
  F7_CANDIDATES,
  F7_CHOICE_VARIABLES,
  F7_FOG_VARIABLES,
  F7_INSTANCES,
  F7_OBSERVED_VARIABLES,
  F7_WITNESS_INSTANCE,
  F7_WITNESS_NAMES,
  initialF7State,
} from "../../scripts/f7-ruins-choice-witness.mjs"
import {
  EXISTING_QNT_FILES,
  F7,
  F7W,
  F7_FIXTURES,
  F7_WITNESS_DIR,
  M5C_CHECKS,
  parseF7Instances,
  renderM5cStepTable,
} from "../../scripts/m5c-checks.mjs"
import { convertF7TlcTraceToItf } from "../../scripts/tlc-trace-to-itf.mjs"
import { entry, patch, play, playStates } from "./helpers/f7-itf-builder.ts"
import type { F7TestInstance, ItfState, Op } from "./helpers/f7-itf-builder.ts"

// M5c F7（遺跡の選択式報酬フレームワーク・行動枠0・霧秘匿）の Witness チェッカーと M5c スイート一覧の単体テスト（M5c-T01）。
// 正例（事象が起きる）・負例（よく似ているが起きない）・偽造（選択フェーズの規則で説明できない、相手へ漏れている、ITF として不正）を対にする。
// 正例の独立な裏付けは、TLC が生成した固定フィクスチャ（tests/mbt/fixtures/m5c-witnesses）をチェッカーが受理すること。

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))

const W01: Op[] = ["A1>7", "A1>8", "A0>1", "res", "end", "ch0"]
const W02: Op[] = ["A1>7", "A0>1", "end", "end", "A1>8", "A1>3", "A0>7", "A0>8", "end", "ch0", "ch0"]
const W03: Op[] = ["A1>7", "A1>8", "end"]
const W04: Op[] = ["end", "B1>1", "B1>0", "B0>3", "end", "ch0"]
const W05: Op[] = ["A1>7", "A1>8", "end"]

const POSITIVE: [string, F7TestInstance, Op[]][] = [
  ["W7-01", "f7_witnesses_main", W01],
  ["W7-02", "f7_witnesses_main", W02],
  ["W7-03", "f7_witnesses_main", W03],
  ["W7-04", "f7_witnesses_fall", W04],
  ["W7-05", "f7_witnesses_nochoice", W05],
]
const statesOf = (name: string): ItfState[] => {
  const [, inst, ops] = POSITIVE.find(([n]) => n === name) as [string, F7TestInstance, Op[]]
  return play(inst, ops)
}
const expectRejected = (name: string, states: ItfState[], message: RegExp | string): void => {
  expect(() => checkF7Witness(name, states)).toThrow(message)
}
const keyOf = (state: ItfState, name: string): string => Object.keys(state).find((k) => k.endsWith(`::${name}`)) as string
const int = (n: number) => ({ "#bigint": String(n) })
const unitTag = (name: string) => ({ tag: name, value: { "#tup": [] } })

describe("一覧と設定", () => {
  it("witnessListTest: W7-01〜W7-05 の5本で、W7-04 は首都陥落用の盤面、W7-05 は選択なし（RUINS_CHOICE_ENABLED = false）のインスタンス", () => {
    expect([...F7_WITNESS_NAMES]).toEqual(["W7-01", "W7-02", "W7-03", "W7-04", "W7-05"])
    for (const [name, inst] of POSITIVE) expect(F7_WITNESS_INSTANCE[name]).toBe(inst)
    expect(F7_INSTANCES["f7_witnesses_main"]?.choiceEnabled).toBe(true)
    expect(F7_INSTANCES["f7_witnesses_fall"]?.board).toBe("BOARD_F7_FALL")
    expect(F7_INSTANCES["f7_witnesses_nochoice"]?.choiceEnabled).toBe(false)
  })

  it("variableSetTest: 観測18項目・霧3変数・選択フェーズ2変数（f7Phase・pendingRuinsChoices）・補助4変数", () => {
    expect(F7_OBSERVED_VARIABLES).toHaveLength(18)
    expect([...F7_FOG_VARIABLES]).toEqual(["explored", "snapshots", "observation"])
    expect([...F7_CHOICE_VARIABLES]).toEqual(["f7Phase", "pendingRuinsChoices"])
    expect([...F7_AUXILIARY_VARIABLES]).toEqual(["lastAction", "frozen", "history", "choiceLog"])
  })

  it("candidatePoolTest: 候補は今回1種 classic_ruins_cache（資金4・科学4・回復0 = 従来の遺跡報酬）で、候補数1（M5c-02）", () => {
    expect(F7_CANDIDATES).toEqual([{ id: "classic_ruins_cache", treasury: 4, science: 4, heal: 0 }])
  })

  it("initialChoiceTest: 初期は F7PlayerTurn・保留なしで、両勢力の観測の phase も F7PlayerTurn・保留なし", () => {
    const s = initialF7State("f7_witnesses_main")
    expect(s.choice).toEqual({ phase: "F7PlayerTurn", pending: [] })
    for (const p of ["A", "B"]) {
      expect(s.fog.observation[p].phase).toBe("F7PlayerTurn")
      expect(s.fog.observation[p].hasPendingChoice).toBe(false)
      expect(s.fog.observation[p].pendingTile).toBe(-1)
    }
  })

  it("fallBoardInitialTest: 首都陥落用の盤面 BOARD_F7_FALL は A0@10・A1@8・B0@4・B1@7 で、A 首都 0 と 1 が空いている", () => {
    const s = initialF7State("f7_witnesses_fall")
    expect(s.core.units["A0"].pos).toBe(10)
    expect(s.core.units["A1"].pos).toBe(8)
    expect(s.core.units["B0"].pos).toBe(4)
    expect(s.core.units["B1"].pos).toBe(7)
    expect(s.core.tiles[0].owner).toBe("A")
    expect(s.core.tiles[7].owner).toBe("B")
  })

  it("instanceMatchesModelTest: チェッカーのインスタンス設定が .qnt の f7_machine の定数（盤面・PLOTTABLE・選択・霧・候補数）と一致する", () => {
    const parsed = { ...parseF7Instances(readFileSync(root(F7), "utf8")), ...parseF7Instances(readFileSync(root(F7W), "utf8")) }
    for (const [key, inst] of Object.entries(F7_INSTANCES)) {
      const model = parsed[key]
      expect(model, key).toBeDefined()
      expect(model?.board, key).toBe(inst.board)
      expect([...inst.plottable].sort(), key).toEqual(model?.plottable)
      expect([...inst.recruiters].sort(), key).toEqual(model?.recruiters)
      expect([...inst.unlockers].sort(), key).toEqual(model?.unlockers)
      expect([...inst.unlockable].sort(), key).toEqual(model?.unlockable)
      expect([...inst.researchers].sort(), key).toEqual(model?.researchers)
      expect(inst.maxTurns, key).toBe(model?.maxTurns)
      expect(inst.fogEnabled, key).toBe(model?.fogEnabled)
      expect(inst.choiceEnabled, key).toBe(model?.choiceEnabled)
      expect(model?.candidateCount, key).toBe(1)
      expect(inst.allowCrit, key).toBe(model?.allowCrit)
      expect(inst.allowFumble, key).toBe(model?.allowFumble)
    }
  })

  it("unknownWitnessTest: 未定義の名前と空の状態列を拒否する", () => {
    expect(() => checkF7Witness("W7-99", statesOf("W7-01"))).toThrow(/定義されていません/)
    expect(() => checkF7Witness("W7-01", [])).toThrow(/状態がありません/)
  })
})

describe("選択フェーズの規則（M5c-01〜M5c-03）", () => {
  it("classifyCaptureChooseTest: 領有確定（capture）と報酬選択（choose）を分類し、最後の選択で保留していた手番終了を完遂する", () => {
    const ts = classifyF7Transitions(statesOf("W7-02"), "f7_witnesses_main")
    expect(ts.map((t: any) => t.kind)).toEqual(["move", "move", "end", "end", "move", "move", "move", "move", "capture", "choose", "choose"])
    expect(ts.map((t: any) => t.kind === "choose" && t.final)).toEqual([false, false, false, false, false, false, false, false, false, false, true])
  })

  it("queueOrderTest: 同一手番の2遺跡は部隊 ID の標準順（A0 → A1）でキューに積まれ、遺跡はまだ未探索・報酬も未加算", () => {
    const states = playStates("f7_witnesses_main", W02)
    const before = states[8]!
    const choice = states[9]!
    expect(choice.choice.phase).toBe("F7RuinsRewardChoice")
    expect(choice.choice.pending.map((e: any) => [e.unitId, e.tileId])).toEqual([["A0", 8], ["A1", 3]])
    expect(choice.core.tiles[8].ruinsExplored).toBe(false)
    expect(choice.core.tiles[3].ruinsExplored).toBe(false)
    expect(choice.core.exploredRuinsCount["A"]).toBe(0)
    // 先着の資金（各 +1）だけが入り、遺跡の報酬（+4/+4）はまだ。
    expect(choice.core.treasury["A"] - before.core.treasury["A"]).toBe(2)
    expect(choice.core.science["A"]).toBe(before.core.science["A"])
    expect(choice.core.activePlayer).toBe("A")
    const mid = states[10]!
    expect(mid.choice.pending.map((e: any) => e.tileId)).toEqual([3])
    expect(mid.core.tiles[8].ruinsExplored).toBe(true)
    expect(mid.core.exploredRuinsCount["A"]).toBe(1)
    expect(mid.core.remainingSlots).toBe(choice.core.remainingSlots)
    // 2件目の選択で保留していた ②〜⑧ を完遂する。この経路では ⑥ で A の経済勝利（接続5マス・資金29）になる。
    const done = states[11]!
    expect(done.choice).toEqual({ phase: "F7GameOver", pending: [] })
    expect(done.core.status).toBe("Finished")
    expect(done.core.victoryReason).toBe("EconomicVictory")
    expect(done.core.exploredRuinsCount["A"]).toBe(2)
  })

  it("zeroSlotChoiceTest: 残り行動枠0で選択フェーズに入っても選択でき、行動枠は消費しない（行動枠0）", () => {
    const states = playStates("f7_witnesses_main", W01)
    const choice = states[5]!
    expect(choice.core.remainingSlots).toBe(0)
    expect(choice.choice.phase).toBe("F7RuinsRewardChoice")
    const nexts = f7Successors("f7_witnesses_main", choice) as { transition: any; next: any }[]
    expect(nexts.map((n) => n.transition.kind)).toEqual(["choose"])
    expect(states[6]!.core.activePlayer).toBe("B")
  })

  it("choiceRejectsOtherOpsTest: 選択フェーズ中は ChooseRuinsReward 以外の操作（移動・研究・手番終了）を列挙しない", () => {
    const states = playStates("f7_witnesses_main", W02)
    const kinds = (f7Successors("f7_witnesses_main", states[9]!) as { transition: any }[]).map((n) => n.transition.kind)
    expect(kinds).toEqual(["choose"])
  })

  it("phaseSecrecyTest: 霧ありの進行中、選択フェーズ中でも相手の観測は F7PlayerTurn・保留なしに正規化し、手番側には候補を公開する（M5c-03）", () => {
    const s = playStates("f7_witnesses_main", W03)[3]!
    expect(s.fog.observation["A"].phase).toBe("F7RuinsRewardChoice")
    expect(s.fog.observation["A"].hasPendingChoice).toBe(true)
    expect(s.fog.observation["A"].pendingTile).toBe(8)
    expect(s.fog.observation["A"].candidates).toEqual(F7_CANDIDATES)
    expect(s.fog.observation["B"].phase).toBe("F7PlayerTurn")
    expect(s.fog.observation["B"].hasPendingChoice).toBe(false)
    expect(s.fog.observation["B"].pendingTile).toBe(-1)
    expect(s.fog.observation["B"].candidates).toEqual([])
    expect(f7PhaseViewOf(s.core, s.choice, "B", false)).toMatchObject({ phase: "F7RuinsRewardChoice", hasPendingChoice: true })
  })

  it("noChoiceEquivalenceTest: 選択なし（W7-05）の手番終了は即時に遺跡を探索済みにし報酬を加算し、選択ありの2段の結果と同じコアになる", () => {
    const direct = playStates("f7_witnesses_nochoice", W05)[3]!
    const viaChoice = playStates("f7_witnesses_main", [...W03, "ch0"])[4]!
    expect(direct.choice).toEqual({ phase: "F7PlayerTurn", pending: [] })
    expect(direct.core.tiles[8].ruinsExplored).toBe(true)
    expect(direct.core.exploredRuinsCount["A"]).toBe(1)
    expect(viaChoice.core).toEqual(direct.core)
  })

  it("instanceRestrictionTest: インスタンスで許されない操作（f7_witnesses_main は B の部隊を操作できない）は拒否する", () => {
    const states = playStates("f7_witnesses_main", ["end"])
    expect(() => playStates("f7_witnesses_main", ["end", "B1>4"])).toThrow(/0 個/)
    expect(states).toHaveLength(2)
  })
})

describe("正例", () => {
  it.each(POSITIVE)("positiveTest: %s を受理する", (name, inst, ops) => {
    expect(checkF7Witness(name, play(inst, ops))).toMatch(/^反例/)
  })
  it("auxiliaryIgnoredTest: 補助変数（lastAction・frozen・history・choiceLog）の中身を偽っても結果は変わらない", () => {
    let states = statesOf("W7-02")
    states = patch(states, 3, "history", () => ({ bogus: true }))
    states = patch(states, 9, "choiceLog", () => ({ step: "Nonsense" }))
    states = patch(states, 4, "lastAction", () => ({ kind: "Nonsense" }))
    expect(checkF7Witness("W7-02", states)).toMatch(/^反例/)
  })
  it("mbtKeysAllowedTest: quint run --mbt の mbt:: 変数は無視する", () => {
    const states = statesOf("W7-03").map((s) => ({ ...s, "mbt::actionTaken": "x", "mbt::nondetPicks": { "#map": [] } }))
    expect(checkF7Witness("W7-03", states)).toMatch(/^反例/)
  })
})

describe("負例（よく似ているが事象が起きない）", () => {
  it("w01SlotsLeftTest: 行動枠が残ったまま選択フェーズに入るなら W7-01（行動枠0）は不成立", () => {
    expectRejected("W7-01", play("f7_witnesses_main", ["A1>7", "A1>8", "end", "ch0"]), /W7-01/)
  })
  it("w02SingleRuinTest: 遺跡1つだけの選択では W7-02（2遺跡キュー）は不成立", () => {
    expectRejected("W7-02", play("f7_witnesses_main", ["A1>7", "A1>8", "end", "ch0"]), /W7-02/)
  })
  it("w03NoChoiceTest: 選択フェーズに入らなければ W7-03 は不成立", () => {
    expectRejected("W7-03", play("f7_witnesses_main", ["A1>7", "end"]), /W7-03/)
  })
  it("w04NoFallTest: 首都を落とさず遺跡だけ領有して選択しても W7-04 は不成立", () => {
    expectRejected("W7-04", play("f7_witnesses_fall", ["end", "B0>3", "end", "ch0"]), /W7-04/)
  })
  it("w05ChoiceEnabledTest: 選択ありのインスタンスで W7-05（即時報酬）を主張しても拒否する", () => {
    expect(() => checkF7Witness("W7-05", play("f7_witnesses_main", W03))).toThrow()
  })
})

describe("偽造（選択フェーズの規則で説明できない・相手へ漏れている・ITF として不正）", () => {
  it("phaseLeakForgedTest: 霧ありの進行中に相手（B）の観測へ F7RuinsRewardChoice を載せた状態は拒否する", () => {
    const states = patch(statesOf("W7-03"), 3, "observation", (obs) => {
      entry(obs, "B").phase = unitTag("F7RuinsRewardChoice")
      return obs
    })
    expectRejected("W7-03", states, /observation/)
  })
  it("pendingLeakForgedTest: 相手（B）の観測へ保留中の遺跡マス（8）を載せた状態は拒否する", () => {
    const states = patch(statesOf("W7-03"), 3, "observation", (obs) => {
      const b = entry(obs, "B")
      b.hasPendingChoice = true
      b.pendingTile = int(8)
      return obs
    })
    expectRejected("W7-03", states, /observation/)
  })
  it("slotConsumedForgedTest: 2遺跡キューの1件目の選択で行動枠を1消費した状態は拒否する（行動枠0）", () => {
    const states = statesOf("W7-02")
    const slots = Number(states[9]![keyOf(states[9]!, "remainingSlots")]["#bigint"])
    expect(slots).toBeGreaterThan(0)
    const forged = patch(states, 10, "remainingSlots", () => int(slots - 1))
    expectRejected("W7-02", forged, /選択|説明できません/)
  })
  it("doubleRewardForgedTest: 同じ遺跡マスを2回キューに積んだ（二重提示）状態は拒否する", () => {
    const forged = patch(statesOf("W7-03"), 3, "pendingRuinsChoices", (pend) => [...pend, structuredClone(pend[0])])
    expectRejected("W7-03", forged, /pendingRuinsChoices|キュー/)
  })
  it("immediateRewardForgedTest: 選択ありなのに手番終了で遺跡を即時に探索済みにして手番交代した遷移は拒否する（W7-05 の経路を選択ありとして主張）", () => {
    const direct = statesOf("W7-05").map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k.replace("f7_witnesses_nochoice::", "f7_witnesses_main::"), v])))
    expect(() => classifyF7Transitions(direct, "f7_witnesses_main")).toThrow(/遺跡|選択/)
  })
  it("otherActionInChoiceForgedTest: 選択フェーズ中に保留キューを残したまま移動した遷移は拒否する", () => {
    const states = statesOf("W7-03")
    // 選択フェーズ（状態3）の次に、移動だけが起きた状態（A1 が 8→3、キューは残る）を置く。
    const forged = [...states, structuredClone(states[3]!)]
    const units = entry(forged[4]![keyOf(forged[4]!, "units")], "A1")
    units.pos = int(3)
    units.visitedThisTurn = { "#set": [int(1), int(3), int(7), int(8)] }
    expectRejected("W7-03", forged, /選択|説明できません|observation|explored/)
  })
  it("queueOrderForgedTest: 2遺跡キューを部隊 ID の逆順（A1 → A0）に積んだ状態は拒否する", () => {
    const forged = patch(statesOf("W7-02"), 9, "pendingRuinsChoices", (pend) => [...pend].reverse())
    expectRejected("W7-02", forged, /pendingRuinsChoices|キュー/)
  })
  it("finishHiddenForgedTest: 首都陥落の決着後も相手の観測の phase を伏せたままの状態は拒否する（決着全公開）", () => {
    const states = statesOf("W7-04")
    const last = states.length - 1
    const forged = patch(states, last, "observation", (obs) => {
      entry(obs, "A").phase = unitTag("F7PlayerTurn")
      return obs
    })
    expectRejected("W7-04", forged, /observation/)
  })
  it("coreRuleForgedTest: 選択の報酬が規則と違う（資金 +5）状態は拒否する", () => {
    const states = statesOf("W7-02")
    const forged = patch(states, 10, "treasury", (tr) => {
      const a = entry(tr, "A")
      a["#bigint"] = String(Number(a["#bigint"]) + 1)
      return tr
    })
    expectRejected("W7-02", forged, /選択|説明できません|observation/)
  })
  it("duplicateKeyTest: observation の重複キーを拒否する", () => {
    const states = patch(statesOf("W7-01"), 0, "observation", (obs) => {
      obs["#map"].push(structuredClone(obs["#map"][0]))
      return obs
    })
    expectRejected("W7-01", states, /重複/)
  })
  it("missingVariableTest: 選択フェーズの変数（pendingRuinsChoices）が欠けた状態を拒否する", () => {
    const states = structuredClone(statesOf("W7-01"))
    delete states[0]![keyOf(states[0]!, "pendingRuinsChoices")]
    expectRejected("W7-01", states, /変数/)
  })
  it("extraFieldTest: 保留キューの余分な項目を拒否する", () => {
    const states = patch(statesOf("W7-03"), 3, "pendingRuinsChoices", (pend) => {
      pend[0].extra = true
      return pend
    })
    expectRejected("W7-03", states, /pendingRuinsChoices/)
  })
  it("unknownPhaseTagTest: 未知の F7Phase タグを拒否する", () => {
    const states = patch(statesOf("W7-01"), 0, "f7Phase", () => unitTag("Interlude"))
    expectRejected("W7-01", states, /Interlude/)
  })
  it("initialStateForgedTest: 状態0を選択フェーズにしたら初期状態と一致しない", () => {
    const states = patch(statesOf("W7-01"), 0, "f7Phase", () => unitTag("F7RuinsRewardChoice"))
    expectRejected("W7-01", states, /初期|選択|キュー/)
  })
})

describe("生成済みの ITF（TLC の固定フィクスチャ）", () => {
  const dir = root(F7_FIXTURES)
  it.each([...F7_WITNESS_NAMES])("fixtureTest: %s の固定フィクスチャが独立チェッカーを通る", (name) => {
    const file = `${dir}/${name}.itf.json`
    expect(existsSync(file), file).toBe(true)
    expect(checkF7WitnessText(name, readFileSync(file, "utf8"))).toContain("反例")
  })
  it("fixtureSyncTest: フィクスチャは W7-01〜W7-05 の5本ちょうどで、artifacts/m5c-witnesses に同期される", () => {
    const names = readdirSync(dir).filter((n) => n.endsWith(".itf.json")).sort()
    expect(names).toEqual(F7_WITNESS_NAMES.map((n: string) => `${n}.itf.json`))
    expect(F7_WITNESS_DIR).toBe("artifacts/m5c-witnesses")
    for (const n of names) {
      const art = root(`${F7_WITNESS_DIR}/${n}`)
      if (existsSync(art)) expect(readFileSync(art, "utf8")).toBe(readFileSync(`${dir}/${n}`, "utf8"))
    }
  })
})

describe("生 ITF テキストの重複メンバー", () => {
  const text = () => JSON.stringify({ vars: [], states: statesOf("W7-03") })
  it("rawTextAcceptTest: 重複のないテキストは状態列版と同じく受理する", () => {
    expect(checkF7WitnessText("W7-03", text())).toMatch(/^反例/)
  })
  it("rawDuplicateTurnTest: 状態0の turn を重複させたテキストを拒否する", () => {
    const forged = duplicateFirstTurn(text())
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => checkF7WitnessText("W7-03", forged)).toThrow(/重複/)
  })
})

describe("TLC JSON → ITF 変換（F7）", () => {
  it("convertRejectsUnknownVarTest: f7_machine 以外の変数名を拒否する", () => {
    const raw = { vars: ["f6_witnesses_fog_f6_machine_turn"], counterexample: { state: [[1, { f6_witnesses_fog_f6_machine_turn: 1 }]] } }
    expect(() => convertF7TlcTraceToItf(raw)).toThrow(/f7_machine/)
  })
  it("convertRejectsMissingChoiceVarTest: 選択フェーズの変数（pendingRuinsChoices）が vars にないトレースを拒否する", () => {
    const vars = [...F7_OBSERVED_VARIABLES, ...F7_FOG_VARIABLES, "f7Phase", ...F7_AUXILIARY_VARIABLES].map((v) => `f7_witnesses_main_f7_machine_${v}`)
    const raw = { vars, counterexample: { state: [[1, {}]] } }
    expect(() => convertF7TlcTraceToItf(raw)).toThrow(/pendingRuinsChoices/)
  })
  it("convertPendingListTest: 保留キュー（TLA+ の列 = JSON 配列）を ITF の配列（各項目は厳格な record）へ変換し、余分な項目を拒否する", async () => {
    const { convertF7PendingForTest } = await import("../../scripts/tlc-trace-to-itf.mjs")
    const tlc = [{ unitId: "A0", tileId: 8, candidates: [{ id: "classic_ruins_cache", treasury: 4, science: 4, heal: 0 }] }]
    expect(convertF7PendingForTest(tlc, "p")).toEqual([
      { candidates: [{ heal: int(0), id: "classic_ruins_cache", science: int(4), treasury: int(4) }], tileId: int(8), unitId: "A0" },
    ])
    expect(() => convertF7PendingForTest([{ ...tlc[0], extra: 1 }], "p")).toThrow(/一致しません/)
  })
})

describe("M5c スイートの検査一覧（scripts/m5c-checks.mjs）", () => {
  const ids = M5C_CHECKS.map((c) => c.id)
  const negs = M5C_CHECKS.filter((c) => c.kind === "tlc" && c.expected === "violation")
  const BUG_STEPS = ["stepF7LeaksPhaseToOpponent", "stepF7AllowsOtherActionInChoice", "stepF7DoubleRuinsReward", "stepF7ConsumesSlotOnChoice"]

  it("suiteListTest: F7 の TLC 全探索6本・TLC 負例8本・Witness 5本がそろい、ID は一意で Apalache 検査はない", () => {
    expect(new Set(ids).size).toBe(ids.length)
    const passes = M5C_CHECKS.filter((c) => c.kind === "tlc" && c.expected === "pass")
    expect(passes.map((c) => c.tlc?.main)).toEqual(["f7_choice_move", "f7_choice_multi", "f7_capital_fall", "f7_ruins_recapture", "f7_no_choice", "f7_no_fog"])
    expect(negs).toHaveLength(8)
    expect(M5C_CHECKS.filter((c) => c.kind === "witness")).toHaveLength(5)
    expect(M5C_CHECKS.some((c) => c.kind === "apalache")).toBe(false)
    for (const c of passes) {
      expect(c.tlc?.invariants).toEqual(["allInvariants"])
      expect(c.tlc?.temporal).toEqual(["propF7Transitions"])
      expect(c.tlc?.file).toBe(F7)
    }
  })

  it("suiteWitnessTest: Witness は W7-01〜W7-05 の5本で、ITF は artifacts/m5c-witnesses とフィクスチャへ書く", () => {
    const ws = M5C_CHECKS.filter((c) => c.kind === "witness").map((c) => c.witness!)
    expect(ws.map((w) => w.name)).toEqual([...F7_WITNESS_NAMES])
    for (const w of ws) {
      expect(w.path).toBe(`${F7_WITNESS_DIR}/${w.name}.itf.json`)
      expect(w.fixture).toBe(`${F7_FIXTURES}/${w.name}.itf.json`)
      expect(w.file).toBe(F7W)
      expect(w.main).toBe(F7_WITNESS_INSTANCE[w.name])
      expect(w.step).toMatch(/^stepW0[1-5]$/)
    }
  })

  it("suiteTemporalAloneTest: 4種の意図的バグ（相手への phase 漏洩・選択中の他操作・二重報酬・行動枠消費）は、どれも時相 propF7Transitions 単独で違反として検出する", () => {
    for (const step of BUG_STEPS) {
      const temporalOnly = negs.filter((c) => c.tlc?.step === step && c.tlc.invariants.length === 0 && c.tlc.temporal.includes("propF7Transitions"))
      expect(temporalOnly, step).toHaveLength(1)
    }
  })

  it("suiteInvariantNegativeTest: 4種の意図的バグは、対応する P7 の不変条件単独でも違反になる（P7-03・P7-01・P7-02・P7-01）。負例は専用インスタンスを作らず、全探索と同じ設定に壊れたステップを渡す", () => {
    for (const c of negs) expect(["f7_choice_move", "f7_choice_multi"], c.id).toContain(c.tlc?.main)
    const want: Record<string, string> = {
      stepF7LeaksPhaseToOpponent: "invF7_P03_PhaseSecrecy",
      stepF7AllowsOtherActionInChoice: "invF7_P01_PhaseExclusive",
      stepF7DoubleRuinsReward: "invF7_P02_RuinsQueue",
      stepF7ConsumesSlotOnChoice: "invF7_P01_PhaseExclusive",
    }
    for (const [step, inv] of Object.entries(want)) {
      expect(negs.some((c) => c.tlc?.step === step && c.tlc.invariants.length === 1 && c.tlc.invariants[0] === inv && c.tlc.temporal.length === 0), step).toBe(true)
    }
  })

  it("suiteCountTest: M5c スイートは19項目（TLC 正例6・負例8・Witness 5）", () => {
    expect(M5C_CHECKS).toHaveLength(19)
  })

  it("existingQntListTest: 既存 18 本（M1〜M5a）の .qnt 一覧は m5a-verification.md の SHA-256 表と同じで、F7 の2本を含まない", () => {
    expect(EXISTING_QNT_FILES).toHaveLength(18)
    expect(EXISTING_QNT_FILES).toContain("formal/f6_hybrid_fog.qnt")
    expect(EXISTING_QNT_FILES).toContain("formal/witnesses/f6_witnesses.qnt")
    expect(EXISTING_QNT_FILES).not.toContain(F7)
    expect(EXISTING_QNT_FILES).not.toContain(F7W)
    const report = readFileSync(root("docs/handoffs/reports/m5a-verification.md"), "utf8")
    for (const f of EXISTING_QNT_FILES) expect(report).toContain(`| ${f} |`)
  })

  it("existingQntHashTest: 既存 18 本の .qnt の SHA-256 は m5a-verification.md の表と1バイトも違わない", () => {
    const report = readFileSync(root("docs/handoffs/reports/m5a-verification.md"), "utf8")
    for (const f of EXISTING_QNT_FILES) {
      const m = new RegExp(`^\\| ${f.replaceAll("/", "\\/").replaceAll(".", "\\.")} \\| ([0-9a-f]{64}) \\|`, "m").exec(report)
      expect(m, f).not.toBeNull()
      expect(createHash("sha256").update(readFileSync(root(f))).digest("hex"), f).toBe(m?.[1])
    }
  })

  it("stepTableTest: 換算表の「部隊（操作できる）」は .qnt の PLOTTABLE の数と一致し、盤面・選択・霧の設定を載せる", () => {
    const instances = { ...parseF7Instances(readFileSync(root(F7), "utf8")), ...parseF7Instances(readFileSync(root(F7W), "utf8")) }
    const rows = renderM5cStepTable({ instances, depthOf: () => 9, witnessLengths: (names: string[]) => names.join("・") })
    expect(rows.length).toBe(2 + Object.keys(instances).length)
    for (const row of rows.slice(2)) {
      const name = /F7 (\w+)/.exec(row)?.[1] as string
      const inst = instances[name]
      expect(inst, row).toBeDefined()
      expect((row as string).split("|")[3]).toContain(`${inst?.plottable.length}（`)
      expect(row).toContain(inst?.choiceEnabled ? "選択あり" : "選択なし")
      expect(row).toContain(inst?.fogEnabled ? "霧あり" : "霧なし")
    }
  })

  it("packageScriptsTest: package.json に F7 の型検査・テスト・シミュレーション・M5c スイートがあり、quint:check に F7 を含む", () => {
    const pkg = JSON.parse(readFileSync(root("package.json"), "utf8")) as { scripts: Record<string, string> }
    for (const name of ["formal:typecheck:f7", "formal:test:f7", "formal:simulate:f7", "quint:verify:m5c"]) expect(pkg.scripts[name], name).toBeDefined()
    expect(pkg.scripts["quint:verify:m5c"]).toBe("node scripts/run-m5c-quint-suite.mjs")
    for (const name of ["formal:typecheck:f7", "formal:test:f7", "formal:simulate:f7"]) expect(pkg.scripts["quint:check"]).toContain(`npm run ${name}`)
    expect(pkg.scripts["quint:check"]).toContain("npm run formal:simulate:f6")
  })
})
