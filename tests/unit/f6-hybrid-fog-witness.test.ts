import { existsSync, readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import {
  checkF6Witness,
  checkF6WitnessText,
  classifyF6Transitions,
  f6UnitSightTiles,
  f6VisibleTiles,
  F6_AUXILIARY_VARIABLES,
  F6_FOG_VARIABLES,
  F6_INSTANCES,
  F6_OBSERVED_VARIABLES,
  F6_WITNESS_INSTANCE,
  F6_WITNESS_NAMES,
  initialF6State,
  syncF6Fog,
} from "../../scripts/f6-hybrid-fog-witness.mjs"
import { f5Successors } from "../../scripts/f5-tech-ranged-witness.mjs"
import {
  EXISTING_QNT_FILES,
  F6,
  F6W,
  F6_FIXTURES,
  F6_WITNESS_DIR,
  M5A_CHECKS,
  parseF6Instances,
  renderM5aStepTable,
} from "../../scripts/m5a-checks.mjs"
import { convertF6TlcTraceToItf } from "../../scripts/tlc-trace-to-itf.mjs"
import { entry, patch, play, playStates, toItfState } from "./helpers/f6-itf-builder.ts"
import type { F6TestInstance, ItfState, Op } from "./helpers/f6-itf-builder.ts"

// M5a F6（ハイブリッド霧・観測射影・情報漏洩ゼロ）の Witness チェッカーと M5a スイート一覧の単体テスト（M5a-T01）。
// 正例（事象が起きる）・負例（よく似ているが起きない）・偽造（霧の規則で説明できない、情報が漏れている、ITF として不正）を対にする。
// 正例の独立な裏付けは、TLC が生成した固定フィクスチャ（tests/mbt/fixtures/m5a-witnesses）をチェッカーが受理すること。

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))

const W01: Op[] = ["A1>7", "A1>8", "end"]
const W02: Op[] = ["A1>7", "A1>8", "end", "B1>4", "B1>3", "end", "A1>7", "A1>1", "end", "B1>8", "end", "A1>7", "end"]
const W03: Op[] = ["T:C", "end", "B1>4", "B1>3", "end", "A1@3", "end", "B1>4"]
const W04: Op[] = ["end", "res", "T:C"]
const W05: Op[] = ["res", "T:C", "T:N", "end", "end", "res", "T:M"]
const W06: Op[] = ["end", "res"]

const POSITIVE: [string, F6TestInstance, Op[]][] = [
  ["W6-01", "f6_witnesses_fog", W01],
  ["W6-02", "f6_witnesses_fog", W02],
  ["W6-03", "f6_witnesses_fog", W03],
  ["W6-04", "f6_witnesses_fog", W04],
  ["W6-05", "f6_witnesses_fog", W05],
  ["W6-06", "f6_witnesses_nofog", W06],
]
const statesOf = (name: string): ItfState[] => {
  const [, inst, ops] = POSITIVE.find(([n]) => n === name) as [string, F6TestInstance, Op[]]
  return play(inst, ops)
}
const expectRejected = (name: string, states: ItfState[], message: RegExp | string): void => {
  expect(() => checkF6Witness(name, states)).toThrow(message)
}
const keyOf = (state: ItfState, name: string): string => Object.keys(state).find((k) => k.endsWith(`::${name}`)) as string
const obsOf = (states: ItfState[], i: number, p: string): any => entry(states[i]![keyOf(states[i]!, "observation")], p)
const visibilityOf = (states: ItfState[], i: number, p: string, t: number): string => entry(obsOf(states, i, p).tiles, t).visibility.tag

describe("一覧と設定", () => {
  it("witnessListTest: W6-01〜W6-06 の6本で、W6-06 だけが霧なしの比較インスタンス f6_witnesses_nofog", () => {
    expect([...F6_WITNESS_NAMES]).toEqual(["W6-01", "W6-02", "W6-03", "W6-04", "W6-05", "W6-06"])
    for (const [name, inst] of POSITIVE) expect(F6_WITNESS_INSTANCE[name]).toBe(inst)
    expect(F6_INSTANCES["f6_witnesses_fog"]?.fogEnabled).toBe(true)
    expect(F6_INSTANCES["f6_witnesses_nofog"]?.fogEnabled).toBe(false)
  })

  it("variableSetTest: 観測18項目・霧3変数（explored・snapshots・observation）・補助3変数", () => {
    expect(F6_OBSERVED_VARIABLES).toHaveLength(18)
    expect([...F6_FOG_VARIABLES]).toEqual(["explored", "snapshots", "observation"])
    expect([...F6_AUXILIARY_VARIABLES]).toEqual(["lastAction", "frozen", "history"])
  })

  it("initialFogTest: 初期は両首都と初期視界が探索済み。相手首都は Explored で、1歩外の敵は見えない（M5a-04）", () => {
    const s = initialF6State("f6_witnesses_fog")
    expect(s.fog.explored["A"]).toEqual([0, 1, 2, 6, 7, 11])
    expect(s.fog.explored["B"]).toEqual([0, 4, 5, 9, 10, 11])
    expect(f6VisibleTiles(s.core, "A", true)).toEqual([0, 1, 2, 6, 7])
    expect(f6UnitSightTiles(s.core, "A", true)).toEqual([0, 1, 2, 3, 6, 7, 8])
    expect(s.fog.observation["A"].tiles[11].visibility).toBe("Explored")
    expect(s.fog.observation["A"].tiles[3].visibility).toBe("Unexplored")
    expect(s.fog.observation["A"].units["B0"].seen).toBe(false)
    expect(s.fog.observation["A"].units["B1"].seen).toBe(false)
    expect(s.fog.observation["A"].economy["B"].shown).toBe(false)
    expect(s.fog.observation["A"].economy["A"].shown).toBe(true)
  })

  it("noFogInitialTest: 霧なし（fogEnabled = false）は初期から全マス Visible・全部隊と相手経済が見える（M5a-06）", () => {
    const s = initialF6State("f6_witnesses_nofog")
    expect(f6VisibleTiles(s.core, "A", false)).toHaveLength(12)
    expect(Object.values(s.fog.observation["A"].tiles).every((t: any) => t.visibility === "Visible")).toBe(true)
    expect(s.fog.observation["A"].units["B0"].seen).toBe(true)
    expect(s.fog.observation["A"].economy["B"].shown).toBe(true)
  })

  it("passRuleTest: 移動中は通過マス自身だけが晴れ、周囲1マスは手番終了で開く（M5a-03 / R-FOG-01）", () => {
    const states = playStates("f6_witnesses_fog", W01)
    const afterMove = states[2]!
    expect(f6VisibleTiles(afterMove.core, "A", true)).toEqual([0, 1, 2, 6, 7, 8])
    expect(afterMove.fog.explored["A"]).not.toContain(3)
    expect(afterMove.fog.explored["A"]).not.toContain(9)
    const afterEnd = states[3]!
    expect(f6VisibleTiles(afterEnd.core, "A", true)).toEqual(expect.arrayContaining([3, 8, 9]))
    expect(afterEnd.fog.explored["A"]).toEqual(expect.arrayContaining([3, 9]))
  })

  it("instanceMatchesModelTest: チェッカーのインスタンス設定が .qnt の f6_machine の定数（PLOTTABLE・FOG_ENABLED など）と一致する（M5a-T03 の f6_mbt と補完モデル f6_fog_mbt・f6_fog_mbt_nofog を含む）", () => {
    const parsed = {
      ...parseF6Instances(readFileSync(root(F6), "utf8")),
      ...parseF6Instances(readFileSync(root(F6W), "utf8")),
      ...parseF6Instances(readFileSync(root("tests/mbt/models/f6_fog_mbt.qnt"), "utf8")),
    }
    expect(Object.keys(F6_INSTANCES).sort()).toEqual(["f6_fog_mbt", "f6_fog_mbt_nofog", "f6_mbt", "f6_witnesses_fog", "f6_witnesses_nofog"])
    for (const [key, inst] of Object.entries(F6_INSTANCES)) {
      const model = parsed[key]
      expect(model, key).toBeDefined()
      expect([...inst.plottable].sort(), key).toEqual(model?.plottable)
      expect([...inst.recruiters].sort(), key).toEqual(model?.recruiters)
      expect([...inst.unlockers].sort(), key).toEqual(model?.unlockers)
      expect([...inst.unlockable].sort(), key).toEqual(model?.unlockable)
      expect([...inst.researchers].sort(), key).toEqual(model?.researchers)
      expect(inst.maxTurns, key).toBe(model?.maxTurns)
      expect(inst.fogEnabled, key).toBe(model?.fogEnabled)
      expect(inst.allowCrit, key).toBe(model?.allowCrit)
      expect(inst.allowFumble, key).toBe(model?.allowFumble)
      expect(model?.fogBug, key).toBe("NoBug")
    }
  })

  it("unknownWitnessTest: 未定義の名前と空の状態列を拒否する", () => {
    expect(() => checkF6Witness("W6-99", statesOf("W6-01"))).toThrow(/定義されていません/)
    expect(() => checkF6Witness("W6-01", [])).toThrow(/状態がありません/)
  })
})

describe("遷移の分類", () => {
  it("classifyMoveEndTest: 移動・手番終了をコアの規則（F5 チェッカー）で分類し、霧を同期規則で確かめる", () => {
    const kinds = classifyF6Transitions(statesOf("W6-02"), "f6_witnesses_fog").map((t: any) => t.kind)
    expect(kinds).toEqual(["move", "move", "end", "move", "move", "end", "move", "move", "end", "move", "end", "move", "end"])
  })
  it("classifyRangedTest: 解禁・長距離攻撃を分類する", () => {
    const kinds = classifyF6Transitions(statesOf("W6-03"), "f6_witnesses_fog").map((t: any) => t.kind)
    expect(kinds).toEqual(["unlock", "end", "move", "move", "end", "ranged", "end", "move"])
  })
  it("instanceRestrictionTest: f5_mbt では合法でも、インスタンス（f6_witnesses_fog は徴兵なし）で許されない操作は拒否する", () => {
    const s0 = initialF6State("f6_witnesses_fog")
    const misfire = (f5Successors("f5_mbt", s0.core) as { transition: any; next: any }[]).find((c) => c.transition.kind === "recruit")
    expect(misfire).toBeDefined()
    const s1 = { core: misfire!.next, fog: syncF6Fog(s0.fog, misfire!.next, true) }
    const states = [toItfState(s0, "f6_witnesses_fog"), toItfState(s1, "f6_witnesses_fog")]
    expect(() => classifyF6Transitions(states, "f6_witnesses_fog")).toThrow(/許されない/)
  })
})

describe("正例", () => {
  it.each(POSITIVE)("positiveTest: %s を受理する", (name, inst, ops) => {
    expect(checkF6Witness(name, play(inst, ops))).toMatch(/^反例/)
  })
  it("auxiliaryIgnoredTest: 補助変数（lastAction・frozen・history）の中身を偽っても結果は変わらない", () => {
    let states = statesOf("W6-02")
    states = patch(states, 3, "history", () => ({ bogus: true }))
    states = patch(states, 4, "lastAction", () => ({ kind: "Nonsense" }))
    expect(checkF6Witness("W6-02", states)).toMatch(/^反例/)
  })
  it("mbtKeysAllowedTest: quint run --mbt の mbt:: 変数は無視する", () => {
    const states = statesOf("W6-04").map((s) => ({ ...s, "mbt::actionTaken": "x", "mbt::nondetPicks": { "#map": [] } }))
    expect(checkF6Witness("W6-04", states)).toMatch(/^反例/)
  })
})

describe("負例（よく似ているが事象が起きない）", () => {
  it("w01NoEndTest: 移動だけで手番を終えなければ、周囲1マスは開かない（W6-01 不成立）", () => {
    expectRejected("W6-01", play("f6_witnesses_fog", ["A1>7", "A1>8"]), /W6-01/)
  })
  it("w02NoCaptureTest: 敵が再暗転マスを変えなければ旧スナップショットの維持を示せない（W6-02 不成立）", () => {
    expectRejected("W6-02", play("f6_witnesses_fog", ["A1>7", "A1>8", "end", "B1>4", "B1>3", "end", "A1>7", "A1>1", "end", "end", "A1>7", "end"]), /W6-02/)
  })
  it("w03NoLeaveTest: 敵が視認範囲から離れなければ W6-03 は不成立", () => {
    expectRejected("W6-03", play("f6_witnesses_fog", ["T:C", "end", "B1>4", "B1>3", "end", "A1@3"]), /W6-03/)
  })
  it("w04NoUnlockTest: 相手が技術を解禁しなければ W6-04 は不成立", () => {
    expectRejected("W6-04", play("f6_witnesses_fog", ["end", "res"]), /W6-04/)
  })
  it("w05VpFinishTest: 10T 相当の VP 決着（ここでは 3T の Draw）は首都陥落・科学勝利ではないので W6-05 は不成立", () => {
    expectRejected("W6-05", play("f6_witnesses_fog", ["end", "end", "end", "end", "end", "end"]), /W6-05/)
  })
  it("w06FogInstanceTest: 霧ありのインスタンスで W6-06 を主張しても拒否する", () => {
    expect(() => checkF6Witness("W6-06", play("f6_witnesses_fog", W06))).toThrow()
  })
})

describe("偽造（霧の規則で説明できない・情報が漏れている・ITF として不正）", () => {
  it("passRevealForgedTest: 移動の直後に到着マスの周囲（3）が Visible になった観測は拒否する（通過非周囲公開）", () => {
    const states = patch(statesOf("W6-01"), 2, "observation", (obs) => {
      const t3 = entry(entry(obs, "A").tiles, 3)
      t3.visibility = { tag: "Visible", value: { "#tup": [] } }
      return obs
    })
    expectRejected("W6-01", states, /observation/)
  })
  it("exploredPassForgedTest: 移動の直後に到着マスの周囲（3）を explored に入れた状態は拒否する", () => {
    const states = patch(statesOf("W6-01"), 2, "explored", (explored) => {
      entry(explored, "A")["#set"].push({ "#bigint": "3" })
      return explored
    })
    expectRejected("W6-01", states, /explored/)
  })
  it("snapshotLeakForgedTest: 再暗転マス 8 のスナップショットを視界外の敵の占領に合わせて書き換えた状態は拒否する", () => {
    const states = statesOf("W6-02")
    const i = 11
    expect(visibilityOf(states, i, "A", 8)).toBe("Explored")
    const forged = patch(states, i, "snapshots", (snaps) => {
      entry(entry(snaps, "A"), 8).owner = { tag: "Some", value: "B" }
      return snaps
    })
    expectRejected("W6-02", forged, /snapshots/)
  })
  it("hiddenUnitLeakForgedTest: 1歩外より遠い敵（B0@11）を観測に載せた状態は拒否する", () => {
    const states = patch(statesOf("W6-04"), 1, "observation", (obs) => {
      const b0 = entry(entry(obs, "A").units, "B0")
      b0.seen = true
      b0.pos = { "#bigint": "11" }
      b0.hp = { "#bigint": "4" }
      return obs
    })
    expectRejected("W6-04", states, /observation/)
  })
  it("economyLeakForgedTest: 進行中に相手（B）の資金・科学を観測に載せた状態は拒否する", () => {
    const states = patch(statesOf("W6-04"), 2, "observation", (obs) => {
      const e = entry(entry(obs, "A").economy, "B")
      e.shown = true
      e.treasury = { "#bigint": "0" }
      e.science = { "#bigint": "7" }
      return obs
    })
    expectRejected("W6-04", states, /observation/)
  })
  it("finishHiddenForgedTest: 科学勝利の後も相手首都を Explored のまま隠す観測は拒否する（決着全公開）", () => {
    const states = statesOf("W6-05")
    const last = states.length - 1
    const forged = patch(states, last, "observation", (obs) => {
      entry(entry(obs, "A").tiles, 11).visibility = { tag: "Explored", value: { "#tup": [] } }
      return obs
    })
    expectRejected("W6-05", forged, /observation/)
  })
  it("exploredShrinkForgedTest: 探索済みが減った状態は拒否する（探索単調性）", () => {
    const states = patch(statesOf("W6-01"), 3, "explored", (explored) => {
      const set = entry(explored, "A")
      set["#set"] = set["#set"].filter((x: any) => x["#bigint"] !== "11")
      return explored
    })
    expectRejected("W6-01", states, /explored/)
  })
  it("coreRuleForgedTest: コアの規則で説明できない遷移（B1 の HP が勝手に減る）は拒否する", () => {
    const states = patch(statesOf("W6-04"), 2, "units", (units) => {
      entry(units, "B1").hp = { "#bigint": "3" }
      return units
    })
    expectRejected("W6-04", states, /説明できません|observation/)
  })
  it("duplicateKeyTest: observation の重複キーを拒否する", () => {
    const states = patch(statesOf("W6-01"), 0, "observation", (obs) => {
      obs["#map"].push(structuredClone(obs["#map"][0]))
      return obs
    })
    expectRejected("W6-01", states, /重複/)
  })
  it("missingVariableTest: 霧の変数（snapshots）が欠けた状態を拒否する", () => {
    const states = structuredClone(statesOf("W6-01"))
    delete states[0]![keyOf(states[0]!, "snapshots")]
    expectRejected("W6-01", states, /変数/)
  })
  it("extraFieldTest: 観測の経済の余分な項目を拒否する", () => {
    const states = patch(statesOf("W6-01"), 0, "observation", (obs) => {
      entry(entry(obs, "A").economy, "B").vp = { "#bigint": "0" }
      return obs
    })
    expectRejected("W6-01", states, /economy/)
  })
  it("unknownVisibilityTagTest: 未知の可視性タグを拒否する", () => {
    const states = patch(statesOf("W6-01"), 0, "observation", (obs) => {
      entry(entry(obs, "A").tiles, 0).visibility = { tag: "Glimpsed", value: { "#tup": [] } }
      return obs
    })
    expectRejected("W6-01", states, /Glimpsed/)
  })
  it("initialStateForgedTest: 状態0の explored から相手首都を外したら初期状態と一致しない（M5a-04）", () => {
    const states = patch(statesOf("W6-01"), 0, "explored", (explored) => {
      const set = entry(explored, "A")
      set["#set"] = set["#set"].filter((x: any) => x["#bigint"] !== "11")
      return explored
    })
    expectRejected("W6-01", states, /初期|explored/)
  })
})

describe("生成済みの ITF（TLC の固定フィクスチャ）", () => {
  const dir = root(F6_FIXTURES)
  it.each([...F6_WITNESS_NAMES])("fixtureTest: %s の固定フィクスチャが独立チェッカーを通る", (name) => {
    const file = `${dir}/${name}.itf.json`
    expect(existsSync(file), file).toBe(true)
    expect(checkF6WitnessText(name, readFileSync(file, "utf8"))).toContain("反例")
  })
  it("fixtureSyncTest: フィクスチャは W6-01〜W6-06 の6本ちょうどで、artifacts/m5a-witnesses に同期される", () => {
    const names = readdirSync(dir).filter((n) => n.endsWith(".itf.json")).sort()
    expect(names).toEqual(F6_WITNESS_NAMES.map((n: string) => `${n}.itf.json`))
    expect(F6_WITNESS_DIR).toBe("artifacts/m5a-witnesses")
    for (const n of names) {
      const art = root(`${F6_WITNESS_DIR}/${n}`)
      if (existsSync(art)) expect(readFileSync(art, "utf8")).toBe(readFileSync(`${dir}/${n}`, "utf8"))
    }
  })
})

describe("生 ITF テキストの重複メンバー", () => {
  const text = () => JSON.stringify({ vars: [], states: statesOf("W6-04") })
  it("rawTextAcceptTest: 重複のないテキストは状態列版と同じく受理する", () => {
    expect(checkF6WitnessText("W6-04", text())).toMatch(/^反例/)
  })
  it("rawDuplicateTurnTest: 状態0の turn を重複させたテキストを拒否する", () => {
    const forged = duplicateFirstTurn(text())
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => checkF6WitnessText("W6-04", forged)).toThrow(/重複/)
  })
})

describe("TLC JSON → ITF 変換（F6）", () => {
  it("convertRejectsUnknownVarTest: f6_machine 以外の変数名を拒否する", () => {
    const raw = { vars: ["f5_witnesses_ranged_f5_machine_turn"], counterexample: { state: [[1, { f5_witnesses_ranged_f5_machine_turn: 1 }]] } }
    expect(() => convertF6TlcTraceToItf(raw)).toThrow(/f6_machine/)
  })
  it("convertRejectsMissingFogVarTest: 霧の変数（observation）が vars にないトレースを拒否する", () => {
    const vars = [...F6_OBSERVED_VARIABLES, "explored", "snapshots", ...F6_AUXILIARY_VARIABLES].map((v) => `f6_witnesses_fog_f6_machine_${v}`)
    const raw = { vars, counterexample: { state: [[1, {}]] } }
    expect(() => convertF6TlcTraceToItf(raw)).toThrow(/observation/)
  })
})

describe("M5a スイートの検査一覧（scripts/m5a-checks.mjs）", () => {
  const ids = M5A_CHECKS.map((c) => c.id)
  const negs = M5A_CHECKS.filter((c) => c.kind === "tlc" && c.expected === "violation")

  it("suiteListTest: F6 の TLC 全探索6本・TLC 負例9本・Witness 6本がそろい、ID は一意で Apalache 検査はない", () => {
    expect(new Set(ids).size).toBe(ids.length)
    expect(M5A_CHECKS.filter((c) => c.kind === "tlc" && c.expected === "pass")).toHaveLength(6)
    expect(negs).toHaveLength(9)
    expect(M5A_CHECKS.filter((c) => c.kind === "witness")).toHaveLength(6)
    expect(M5A_CHECKS.some((c) => c.kind === "apalache")).toBe(false)
    for (const c of M5A_CHECKS.filter((x) => x.kind === "tlc" && x.expected === "pass")) {
      expect(c.tlc?.invariants).toEqual(["allInvariants"])
      expect(c.tlc?.temporal).toContain("propF6Transitions")
    }
  })

  it("suiteWitnessTest: Witness は W6-01〜W6-06 の6本で、ITF は artifacts/m5a-witnesses とフィクスチャへ書く", () => {
    const ws = M5A_CHECKS.filter((c) => c.kind === "witness").map((c) => c.witness!)
    expect(ws.map((w) => w.name)).toEqual([...F6_WITNESS_NAMES])
    for (const w of ws) {
      expect(w.path).toBe(`${F6_WITNESS_DIR}/${w.name}.itf.json`)
      expect(w.fixture).toBe(`${F6_FIXTURES}/${w.name}.itf.json`)
      expect(w.file).toBe(F6W)
      expect(w.main).toBe(F6_WITNESS_INSTANCE[w.name])
    }
  })

  it("suiteTemporalAloneTest: 5種の霧の壊れたステップは、どれも時相 propF6Transitions 単独で違反として検出する（M4b-A01 S02 の教訓）", () => {
    const steps = ["stepFogPassRevealsNeighbors", "stepFogLeaksSnapshot", "stepFogLeaksHiddenUnit", "stepFogLeaksEconomy", "stepFogStaysHiddenAfterFinish"]
    for (const step of steps) {
      const temporalOnly = negs.filter((c) => c.tlc?.step === step && c.tlc.invariants.length === 0 && c.tlc.temporal.includes("propF6Transitions"))
      expect(temporalOnly, step).toHaveLength(1)
    }
  })

  it("suiteInvariantNegativeTest: 不変条件でも検出できる霧の壊れたステップは、対応する P6 の不変条件単独でも違反になる", () => {
    const want: Record<string, string> = {
      stepFogPassRevealsNeighbors: "invF6_P04_PassNoReveal",
      stepFogLeaksHiddenUnit: "invF6_P05_UnitSight",
      stepFogLeaksEconomy: "invF6_P06_Secrecy",
      stepFogStaysHiddenAfterFinish: "invF6_P08_FinishedReveal",
    }
    for (const [step, inv] of Object.entries(want)) {
      expect(negs.some((c) => c.tlc?.step === step && c.tlc.invariants.length === 1 && c.tlc.invariants[0] === inv && c.tlc.temporal.length === 0), step).toBe(true)
    }
  })

  it("suiteCountTest: M5a スイートは21項目（TLC 正例6・負例9・Witness 6）", () => {
    expect(M5A_CHECKS).toHaveLength(21)
  })

  it("economySplitTest: ADR-M5a-01 の分割どおり、f6_fog_economy は解禁＋B の追加研究に絞り、徴兵不発の秘匿は f6_fog_misfire で全探索する", () => {
    const instances = parseF6Instances(readFileSync(root(F6), "utf8"))
    const eco = instances["f6_fog_economy"]
    expect(eco).toMatchObject({ maxTurns: 2, plottable: [], recruiters: [], unlockers: ["A", "B"], researchers: ["B"], fogEnabled: true, fogBug: "NoBug" })
    expect(eco?.unlockable).toEqual(["Combat", "Domestic", "Medieval", "Navigation"])
    const mis = instances["f6_fog_misfire"]
    expect(mis).toMatchObject({ maxTurns: 2, plottable: [], recruiters: ["A", "B"], unlockers: [], unlockable: [], researchers: [], fogEnabled: true, fogBug: "NoBug" })
    const misCheck = M5A_CHECKS.find((c) => c.id === "f6-tlc-fog-misfire")
    expect(misCheck?.kind).toBe("tlc")
    expect(misCheck?.expected).toBe("pass")
    expect(misCheck?.tlc?.main).toBe("f6_fog_misfire")
  })

  it("existingQntListTest: 既存 16 本（M1〜M4b）の .qnt 一覧は m4b-verification.md の SHA-256 表と同じで、F6 の2本を含まない", () => {
    expect(EXISTING_QNT_FILES).toHaveLength(16)
    expect(EXISTING_QNT_FILES).not.toContain(F6)
    expect(EXISTING_QNT_FILES).not.toContain(F6W)
    const report = readFileSync(root("docs/handoffs/reports/m4b-verification.md"), "utf8")
    for (const f of EXISTING_QNT_FILES) expect(report).toContain(`| ${f} |`)
  })

  it("stepTableTest: 換算表の「部隊（操作できる）」は .qnt の PLOTTABLE の数と一致し、霧の有無を載せる", () => {
    const instances = { ...parseF6Instances(readFileSync(root(F6), "utf8")), ...parseF6Instances(readFileSync(root(F6W), "utf8")) }
    const rows = renderM5aStepTable({ instances, depthOf: () => 9, witnessLengths: (names: string[]) => names.join("・") })
    for (const row of rows.slice(2)) {
      const name = /F6 (\w+)/.exec(row)?.[1] as string
      const inst = instances[name]
      expect(inst, row).toBeDefined()
      expect((row as string).split("|")[2]).toContain(`${inst?.plottable.length}（`)
      expect(row).toContain(inst?.fogEnabled ? "霧あり" : "霧なし")
    }
  })

  it("packageScriptsTest: package.json に F6 の型検査・テスト・シミュレーション・M5a スイートがあり、quint:check に F6 を含む", () => {
    const pkg = JSON.parse(readFileSync(root("package.json"), "utf8")) as { scripts: Record<string, string> }
    for (const name of ["formal:typecheck:f6", "formal:test:f6", "formal:simulate:f6", "quint:verify:m5a"]) expect(pkg.scripts[name], name).toBeDefined()
    expect(pkg.scripts["quint:verify:m5a"]).toBe("node scripts/run-m5a-quint-suite.mjs")
    for (const name of ["formal:typecheck:f6", "formal:test:f6", "formal:simulate:f6"]) expect(pkg.scripts["quint:check"]).toContain(`npm run ${name}`)
  })
})
