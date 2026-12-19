// M14-WP2 F9（formal/f9_extension_effects.qnt・formal/witnesses/f9_witnesses.qnt）の MBT 適合テスト。
//   1. Quint 側の定数（発生元の表・三択プール・盤面・文明）と TS 側フィクスチャのソース照合
//   2. TLC 生成の固定 Witness フィクスチャ W9-01〜W9-18 を TS エンジンで完全再生
//   3. Quint --mbt トレース群（artifacts/m14-f9-traces、npm run mbt:f9:traces）を完全再生し、F9 の分岐を網羅
//      （ディレクトリがあれば必ず再生する。F9_FRESH=1 / F9_REQUIRE_TRACES=1 のときはディレクトリがなければ不合格）
//   4. TS 側の意図的変異 7 本（stackKey 二重加算・紋章4個目・霧漏洩・L4 クランプ欠落・回復順序逆転・産出の勢力単位除重・
//      決着後の状態書き換え）を検出
//   5. 決着後の Idle（M14-A1-M5）: 決着時点の全状態と完全一致し、通常コマンドが GameFinished で拒否され状態が変わらない
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { sourceKindRank } from "../../src/core/effects.ts"
import type { SourceKind } from "../../src/core/effects.ts"
import {
  F9_CIV_ECON_BASE,
  F9_CIV_MEDIEVAL_BASE,
  F9_EMBLEM_MODEL_POOL,
  F9_EMBLEM_POOL,
  F9_MBT_INSTANCES,
  F9_ORIGIN_TABLES,
  F9_TURNEND_BOARD,
  F9_TURNEND_CARDS,
  F9_TURNEND_MODEL_CARDS,
  F9_WITNESS_INSTANCE,
} from "./f9-model.ts"
import type { F9Card } from "./f9-model.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { CORE_TURNEND, F9_TS_MUTANTS, replayF9Trace } from "./f9-replay-runner.ts"
import type { F9ReplayResult } from "./f9-replay-runner.ts"
import { loadF9Trace } from "./f9-state-projection.ts"
import type { F9Trace } from "./f9-state-projection.ts"
import type { F9ComposeState, F9EmblemState, F9TurnendState } from "./f9-state-projection.ts"

const ROOT = new URL("../..", import.meta.url).pathname
const MODEL = readFileSync(join(ROOT, "formal/f9_extension_effects.qnt"), "utf8")
const FIXTURES_DIR = join(ROOT, "tests/mbt/fixtures/m14-f9-witnesses")
const TRACES_DIR = join(ROOT, "artifacts/m14-f9-traces")
const REQUIRE_TRACES = process.env["F9_FRESH"] === "1" || process.env["F9_REQUIRE_TRACES"] === "1"

const formatFailure = (r: F9ReplayResult): string => {
  const m = r.mismatch
  if (!m) return ""
  const diffs = m.differences.slice(0, 5).map((d) => `${d.path}: want=${JSON.stringify(d.expected)} got=${JSON.stringify(d.actual)}`).join("; ")
  return `${r.name} step=${m.stepIndex} (${m.action}): ${m.error ?? diffs}`
}

/** `pure val NAME: List[T] = List( ... )` の本体を取り出す。 */
function listBody(name: string): string {
  const start = MODEL.indexOf(`pure val ${name}:`)
  if (start < 0) throw new Error(`${name} が formal/f9_extension_effects.qnt にありません`)
  const open = MODEL.indexOf("List(", start)
  let depth = 0
  for (let i = open + 4; i < MODEL.length; i++) {
    if (MODEL[i] === "(") depth++
    else if (MODEL[i] === ")" && --depth === 0) return MODEL.slice(open + 5, i)
  }
  throw new Error(`${name} の括弧が閉じていません`)
}
const records = (body: string): Record<string, string>[] =>
  [...body.matchAll(/\{([^{}]*)\}/g)].map((m) =>
    Object.fromEntries([...(m[1] as string).matchAll(/(\w+):\s*("[^"]*"|-?\d+)/g)].map((kv) => [kv[1] as string, (kv[2] as string).replaceAll('"', "")])))
const intConst = (name: string): number => Number(new RegExp(`pure val ${name} = (-?\\d+)`).exec(MODEL)?.[1])
const cards = (body: string): F9Card[] =>
  records(body).map((r) => ({ id: r["id"]!, treasury: Number(r["treasury"]), science: Number(r["science"]), heal: Number(r["heal"]), emblem: r["emblem"]! }))

describe("M14-WP2 F9 モデルと TS フィクスチャのソース照合", () => {
  it.each(Object.keys(F9_ORIGIN_TABLES))("発生元の表 %s が .qnt と一致し、kindRank・idRank が実装の順序と一致する", (name) => {
    const table = F9_ORIGIN_TABLES[name]!
    const fromModel = records(listBody(name)).map((r) => ({
      sourceKind: r["sourceKind"], sourceId: r["sourceId"], kindRank: Number(r["kindRank"]), idRank: Number(r["idRank"]), tile: Number(r["tile"]),
    }))
    expect(fromModel).toEqual(table.map((x) => ({ ...x })))
    for (const x of table) expect(x.kindRank).toBe(sourceKindRank(x.sourceKind as SourceKind))
    const sorted = [...table].map((x) => x.sourceId).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    for (const x of table) expect(x.idRank).toBe(sorted.indexOf(x.sourceId))
  })

  it("三択プール（紋章5件・手番末3件）・代替ボーナス・文明の基礎値・盤面が .qnt と一致する", () => {
    expect(cards(listBody("POOL"))).toEqual(F9_EMBLEM_MODEL_POOL)
    expect(cards(listBody("CARDS"))).toEqual(F9_TURNEND_MODEL_CARDS)
    expect(F9_EMBLEM_POOL.map((c) => c.id)).toEqual(F9_EMBLEM_MODEL_POOL.map((c) => c.id))
    expect(F9_TURNEND_CARDS.map((c) => c.id)).toEqual(F9_TURNEND_MODEL_CARDS.map((c) => c.id))
    expect(intConst("ECON_BASE")).toBe(F9_CIV_ECON_BASE)
    expect(intConst("MEDIEVAL_BASE")).toBe(F9_CIV_MEDIEVAL_BASE)
    expect(intConst("FALLBACK_TREASURY")).toBe(4)
    expect(intConst("FALLBACK_SCIENCE")).toBe(4)
    expect(intConst("SEA")).toBe(F9_TURNEND_BOARD.sea)
    expect(intConst("CAPITAL_B")).toBe(F9_TURNEND_BOARD.capitalB)
    const owners = /pure val INITIAL_OWNER: List\[str\] = List\(([^)]*)\)/.exec(MODEL)?.[1]?.split(",").map((s) => s.trim().replaceAll('"', ""))
    expect(owners).toEqual([...F9_TURNEND_BOARD.initialOwner])
    const adj = /pure val ADJ: List\[Set\[int\]\] = List\(([\s\S]*?)\n  \)/.exec(MODEL)?.[1]
    const sets = [...(adj ?? "").matchAll(/Set\(([^)]*)\)/g)].map((m) => (m[1] as string).split(",").map((x) => Number(x.trim())))
    expect(sets).toEqual(Object.values(F9_TURNEND_BOARD.adjacency).map((x) => [...x]))
  })
})

describe("M14-WP2 F9 モデルベース適合テスト（MBT）", () => {
  const witnesses = Object.keys(F9_WITNESS_INSTANCE).sort()

  it.each(witnesses)("TLC Witness フィクスチャ %s を TS エンジンで完全再生する", (name) => {
    const file = join(FIXTURES_DIR, `${name}.itf.json`)
    expect(existsSync(file), `${file} が未生成です（npm run quint:verify:f9 で生成）`).toBe(true)
    const res = replayF9Trace(loadF9Trace(file), { instance: F9_WITNESS_INSTANCE[name]! })
    expect(res.ok, formatFailure(res)).toBe(true)
    expect(res.comparedSteps).toBe(res.totalSteps)
  })

  const tracesPresent = existsSync(TRACES_DIR)
  it.runIf(tracesPresent || REQUIRE_TRACES)("Quint --mbt トレース群（artifacts/m14-f9-traces）を TS エンジンで完全再生し、F9 の分岐を網羅する", () => {
    expect(tracesPresent, `${TRACES_DIR} がありません（npm run mbt:f9:traces で生成）`).toBe(true)
    const files = readdirSync(TRACES_DIR).filter((f) => f.endsWith(".itf.json")).sort()
    const byInstance = new Map<string, number>()
    const seen = new Set<string>()
    for (const file of files) {
      const instance = F9_MBT_INSTANCES.find((i) => file.startsWith(`${i}-`))
      expect(instance, `${file} のインスタンスが不明です`).toBeDefined()
      byInstance.set(instance!, (byInstance.get(instance!) ?? 0) + 1)
      const res = replayF9Trace(loadF9Trace(join(TRACES_DIR, file)), { instance: instance! })
      expect(res.ok, formatFailure(res)).toBe(true)
      for (const s of res.steps) {
        if (res.lane === "compose") {
          const m = s.model as F9ComposeState
          if (m.res.some((r) => r.clampDelta !== 0)) seen.add("compose:clamp")
          if (m.res.some((r) => r.suppressed.length > 0)) seen.add("compose:suppressed")
          if (m.res.some((r) => r.l2Winner !== -1)) seen.add("compose:override")
          if (m.res.some((r) => r.ovrSuppressed.length > 0)) seen.add("compose:overrideConflict")
        } else if (res.lane === "emblem") {
          const m = s.model as F9EmblemState
          if (m.last.fallback) seen.add("emblem:fallback")
          if (m.emblems.length === 3) seen.add("emblem:full")
        } else if (res.lane === "turnend") {
          const m = s.model as F9TurnendState
          for (const e of m.stepEvents) seen.add(`turnend:${e.stage}`)
          if (m.phase === "RuinsChoice") seen.add("turnend:RuinsChoice")
          if (m.phase === "GameOver") seen.add("turnend:GameOver")
        }
      }
    }
    for (const inst of F9_MBT_INSTANCES) expect(byInstance.get(inst) ?? 0, `${inst} のトレースがありません`).toBeGreaterThanOrEqual(8)
    for (const key of [
      "compose:clamp", "compose:suppressed", "compose:override", "compose:overrideConflict", "emblem:fallback",
      "turnend:capture", "turnend:capture_heal", "turnend:ruins_offer", "turnend:ruins", "turnend:production",
      "turnend:connected_heal", "turnend:terrain_regenerate", "turnend:RuinsChoice",
    ]) expect(seen.has(key), `MBT トレースが ${key} に到達していません`).toBe(true)
  })

  describe("決着後の Idle（M14-A1-M5）: 全状態の完全一致と通常コマンドの拒否", () => {
    // W9-13（③ 首都陥落で決着）の末尾に、モデルの Idle 遷移（状態そのまま・stepEvents 空・lastAction Idle）を2回足したトレース。
    const withIdles = (): F9Trace => {
      const t = loadF9Trace(join(FIXTURES_DIR, "W9-13.itf.json"))
      const last = t.states.at(-1)!
      expect(last.vars["status"]).toBe("Finished")
      const idle = { vars: { ...last.vars, stepEvents: [], lastAction: { kind: "Idle", choice: -1 } }, actionTaken: "idle" }
      return { name: `${t.name}+idle`, states: [...t.states, idle, idle] }
    }

    it("実エンジンは決着後の Idle をすべて再生でき、決着時点の状態のまま通常コマンドを拒否する", () => {
      const res = replayF9Trace(withIdles(), { instance: F9_WITNESS_INSTANCE["W9-13"]! })
      expect(res.ok, formatFailure(res)).toBe(true)
      expect(res.comparedSteps).toBe(res.totalSteps)
    })

    it("決着後の Idle で実装側が HP を書き換えると finishedState の不一致で検出する", () => {
      const res = replayF9Trace(withIdles(), {
        instance: F9_WITNESS_INSTANCE["W9-13"]!,
        adapters: {
          turnend: {
            ...CORE_TURNEND,
            idle: (s) => {
              const a0 = s.units.A0!
              return freezeState({ ...s, units: { ...s.units, A0: { ...a0, hp: a0.hp < s.config.initialHp ? a0.hp + 1 : a0.hp - 1 } } })
            },
          },
        },
      })
      expect(res.ok).toBe(false)
      expect(res.mismatch?.differences.some((d) => d.path.startsWith("finishedState") || d.path.startsWith("state"))).toBe(true)
    })

    it("TS-M7（決着後の手番終了を受理）は、決着した遷移の直後に afterFinish.EndPlayerTurn の拒否照合で検出する", () => {
      const m = F9_TS_MUTANTS.find((x) => x.id === "TS-M7-mutates-finished-state")!
      const res = replayF9Trace(loadF9Trace(join(FIXTURES_DIR, `${m.witness}.itf.json`)), { instance: F9_WITNESS_INSTANCE[m.witness]!, adapters: m.adapters })
      expect(res.ok).toBe(false)
      expect(res.mismatch?.differences.some((d) => d.path.startsWith("afterFinish.EndPlayerTurn"))).toBe(true)
    })
  })

  describe("TS 側の意図的変異（効果エンジンのアダプターを壊すと Witness 再生で検出する）", () => {
    it.each(F9_TS_MUTANTS.map((m) => [m.id, m] as const))("%s を検出する", (_id, m) => {
      const res = replayF9Trace(loadF9Trace(join(FIXTURES_DIR, `${m.witness}.itf.json`)), { instance: F9_WITNESS_INSTANCE[m.witness]!, adapters: m.adapters })
      expect(res.ok, `${m.description} が ${m.witness} で検出されませんでした`).toBe(false)
      if (m.id === "TS-M5-recovery-order-inversion") {
        // 終端 HP は一致したまま、段階別イベント（sourceKind・発火順・適用量）の差で検出していること（§4.3 検出契約）。
        expect(res.finalHpMatched).toBe(true)
        expect(res.mismatch?.differences.some((d) => d.path.includes("stepEvents") && d.path.endsWith(".stage"))).toBe(true)
      }
    })
  })
})
