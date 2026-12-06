// M8a-2 F8（formal/f8_round_end_balance.qnt・formal/witnesses/f8_witnesses.qnt）の MBT 適合テスト。
//   1. TLC 生成済み固定 Witness フィクスチャ W8-01〜W8-05 の再生・完全一致
//   2. Quint --mbt ランダムトレース群の再生・完全一致・M8 イベント網羅
//   3. エンジン変異テスト 5 本（roundEndVictory / LockIn / RefundScienceVp / ExcludeCapturedTiles / TribePool）
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { F8_WITNESS_INSTANCE } from "../../scripts/f8-witness-checker.mjs"
import type { F8InstanceName } from "./f8-model.ts"
import { CORE_F8_ENGINE, loadF8Trace, replayF8Trace } from "./f8-replay-runner.ts"
import type { F8EngineAdapter } from "./f8-replay-runner.ts"

const ROOT = new URL("../..", import.meta.url).pathname
const FIXTURES_DIR = join(ROOT, "tests/mbt/fixtures/m8a-witnesses")
const TRACES_DIR = join(ROOT, "artifacts/m8a-traces")

const formatFailure = (result: ReturnType<typeof replayF8Trace>): string => {
  const m = result.mismatch
  if (!m) return ""
  const diffs = m.differences.slice(0, 5).map((d) => `${d.path}: want=${JSON.stringify(d.expected)} got=${JSON.stringify(d.actual)}`).join("; ")
  return `${result.name} step=${m.stepIndex} (${m.step.action}): ${m.error ?? diffs}`
}

const mutantWithConfig = (overrides: Record<string, unknown>): F8EngineAdapter => ({
  ...CORE_F8_ENGINE,
  createInitialState: (cfg, board) => CORE_F8_ENGINE.createInitialState({ ...cfg, ...overrides }, board),
})

describe("M8a-2 F8 モデルベース適合テスト（MBT）", () => {
  const witnesses = ["W8-01", "W8-02", "W8-03", "W8-04", "W8-05"] as const

  it.each(witnesses)("TLC Witness フィクスチャ %s を TS エンジンで完全再生する", (name) => {
    const file = join(FIXTURES_DIR, `${name}.itf.json`)
    expect(existsSync(file), `${file} が未生成です（npm run quint:verify:m8a で生成）`).toBe(true)
    const inst = (F8_WITNESS_INSTANCE as Record<string, F8InstanceName>)[name]!
    const res = replayF8Trace(loadF8Trace(file), { instance: inst, permissions: false })
    expect(res.ok, formatFailure(res)).toBe(true)
    expect(res.comparedSteps).toBe(res.totalSteps)
  })

  it("Quint --mbt トレース群（artifacts/m8a-traces）を TS エンジンで完全再生し M8 挙動を網羅する", () => {
    expect(existsSync(TRACES_DIR), `${TRACES_DIR} がありません（npm run mbt:f8:traces で生成）`).toBe(true)
    const files = readdirSync(TRACES_DIR).filter((f) => f.endsWith(".itf.json")).sort()
    expect(files.length).toBeGreaterThanOrEqual(20)

    const actions = new Set<string>()
    let sawRuinsChoice = false
    for (const file of files) {
      const res = replayF8Trace(loadF8Trace(join(TRACES_DIR, file)), { instance: "f8_mbt", permissions: true })
      expect(res.ok, formatFailure(res)).toBe(true)
      for (const s of res.steps) {
        actions.add(s.step.action)
        if (s.state.f8Phase === "F8RuinsRewardChoice") sawRuinsChoice = true
      }
    }
    expect(actions.has("StepMove")).toBe(true)
    expect(actions.has("EndPlayerTurn")).toBe(true)
    expect(actions.has("ChooseRuinsReward")).toBe(true)
    expect(sawRuinsChoice).toBe(true)
  })

  describe("M8 コアルール変異テスト（ルールを壊した TS エンジンを検出する）", () => {
    it("roundEndVictory = false（中世即時終了バグ）を W8-01 で検出する", () => {
      const res = replayF8Trace(loadF8Trace(join(FIXTURES_DIR, "W8-01.itf.json")), {
        instance: "f8_witnesses_main",
        engine: mutantWithConfig({ roundEndVictory: false }),
        permissions: false,
      })
      expect(res.ok).toBe(false)
    })

    it("roundEndEconomicLockIn = false（経済ロックイン無効バグ）を W8-02 で検出する", () => {
      const res = replayF8Trace(loadF8Trace(join(FIXTURES_DIR, "W8-02.itf.json")), {
        instance: "f8_witnesses_main",
        engine: mutantWithConfig({ roundEndEconomicLockIn: false }),
        permissions: false,
      })
      expect(res.ok).toBe(false)
    })

    it("roundEndRefundScienceVp = false（同時達成科学 VP 還元欠落バグ）を W8-03 で検出する", () => {
      const res = replayF8Trace(loadF8Trace(join(FIXTURES_DIR, "W8-03.itf.json")), {
        instance: "f8_witnesses_main",
        engine: mutantWithConfig({ roundEndRefundScienceVp: false }),
        permissions: false,
      })
      expect(res.ok).toBe(false)
    })

    it("economicExcludeCapturedTiles = false（占領敵地を経済カウントに含めるバグ）を W8-04 で検出する", () => {
      const res = replayF8Trace(loadF8Trace(join(FIXTURES_DIR, "W8-04.itf.json")), {
        instance: "f8_witnesses_econ",
        engine: mutantWithConfig({ economicExcludeCapturedTiles: false }),
        permissions: false,
      })
      expect(res.ok).toBe(false)
    })

    it("ruinsTribePoolEnabled = false（古典遺跡1種バグ）を W8-05 で検出する", () => {
      const res = replayF8Trace(loadF8Trace(join(FIXTURES_DIR, "W8-05.itf.json")), {
        instance: "f8_witnesses_main",
        engine: mutantWithConfig({ ruinsTribePoolEnabled: false, ruinsCandidateCount: 1 }),
        permissions: false,
      })
      expect(res.ok).toBe(false)
    })
  })
})
