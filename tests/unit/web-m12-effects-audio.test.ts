// M12: GameEvent[] 駆動アニメーション・AI 再生テンポ・Web Audio SE/BGM・設定永続化・霧非漏洩の単体テスト（TDD）。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { GameEvent } from "../../src/core/events.ts"
import {
  advanceAiStep,
  advanceAiTurn,
  clickOrActivateTile,
  createAppState,
  endCurrentTurn,
  setViewMode,
  unlockTechForActivePlayer,
  visibleRecentEvents,
} from "../../src/web/controller.ts"
import {
  DEFAULT_AUDIO_SETTINGS,
  EFFECT_SPEEDS,
  MAX_CONCURRENT_CUES,
  getAiStepDelayMs,
  getEffectDurationScale,
  parseAudioSettings,
  planSoundCues,
  planVisualEffects,
  serializeAudioSettings,
} from "../../src/web/effects.ts"
import { AUDIO_STORAGE_KEY, createAudioEngine } from "../../src/web/audio.ts"

describe("M12 controller イベント観測（霧非漏洩・決定論）", () => {
  it("通常移動は lastEventBatchSeq を進め、視点ごとの visibleRecentEvents を返す", () => {
    const start = createAppState({ boardId: "grid6x6_hex", fogEnabled: true })
    expect(start.lastEventBatchSeq).toBe(0)
    expect(start.lastObservedEvents).toEqual([])
    expect(visibleRecentEvents(start)).toEqual([])

    const unit = start.game.units.A0
    const moved = clickOrActivateTile(clickOrActivateTile(start, unit.pos), 3)
    expect(moved.lastEventBatchSeq).toBe(1)
    const visibleToA = visibleRecentEvents(moved)
    expect(visibleToA.some((e) => e.kind === "UnitStepped")).toBe(true)

    // 視界外の B 視点からは、A の隠し移動イベントは空になる（霧非漏洩）
    const viewB = setViewMode(moved, "B")
    expect(visibleRecentEvents(viewB).some((e) => e.kind === "UnitStepped")).toBe(false)
  })

  it("AI の 1 手（advanceAiStep）と 1 手番（advanceAiTurn）が最新イベントバッチを記録し、霧の外では漏洩しない", () => {
    const base = createAppState({ boardId: "grid6x6_hex", fogEnabled: true, matchMode: "human-vs-ai", viewMode: "A" })
    const bTurn = endCurrentTurn(base)
    const afterAi = advanceAiStep(bTurn)
    expect(afterAi.lastEventBatchSeq).toBeGreaterThan(bTurn.lastEventBatchSeq)
    // 人間（勢力A）の視点では、霧の向こう側の AI 移動イベントは見えるものしか出ない
    for (const ev of visibleRecentEvents(afterAi)) {
      if (ev.kind === "UnitStepped") {
        expect(afterAi.game.board.graph.tileIds).toContain(ev.to)
      }
      if (ev.kind === "MeleeCombatResolved") {
        expect(ev.hillBonus).toBeUndefined()
      }
    }

    const turnFinished = advanceAiTurn(bTurn)
    expect(turnFinished.lastEventBatchSeq).toBeGreaterThan(bTurn.lastEventBatchSeq)
  })

  it("拒否操作では lastEventBatchSeq を進めない", () => {
    const start = createAppState("grid6x6_hex")
    const rejected = unlockTechForActivePlayer(start, "Medieval")
    expect(rejected.lastRejection).not.toBeNull()
    expect(rejected.lastEventBatchSeq).toBe(start.lastEventBatchSeq)
    expect(visibleRecentEvents(rejected)).toEqual([])
  })
})

describe("M12 純粋演出プランナー（effects.ts）", () => {
  const sampleEvents: readonly GameEvent[] = [
    { seq: 1, turn: 1, kind: "UnitStepped", unitId: "A0", owner: "A", from: 2, to: 3, newTraffic: 1 },
    {
      seq: 2,
      turn: 1,
      kind: "MeleeCombatResolved",
      attackerId: "A0",
      defenderId: "B0",
      targetTile: 9,
      attackerDamageDealt: 3,
      defenderCounterDamage: 1,
      attackerDied: false,
      defenderDied: true,
      attackerEntered: true,
      isCritical: true,
    },
    { seq: 3, turn: 1, kind: "UnitDefeated", unitId: "B0", owner: "B", atTile: 9, cause: "MeleeFirstStrike" },
    { seq: 4, turn: 1, kind: "FacilityBuilt", player: "A", tileId: 2, unitId: "A1", facility: "Economic", cost: 5, newTreasury: 1 },
    { seq: 5, turn: 1, kind: "TechUnlocked", player: "A", tech: "Combat", cost: 6, newScience: 0, capitalDefenseGranted: true },
    { seq: 6, turn: 1, kind: "TurnAdvanced", nextTurn: 2, nextPlayer: "B" },
  ]

  it("速度設定と prefers-reduced-motion に応じてテンポ・スケール・動作キューを切り替える", () => {
    expect([...EFFECT_SPEEDS]).toEqual(["normal", "fast", "skip"])
    expect(getAiStepDelayMs("normal", false)).toBe(420)
    expect(getAiStepDelayMs("normal", true)).toBe(220)
    expect(getAiStepDelayMs("fast", false)).toBe(180)
    expect(getAiStepDelayMs("skip", false)).toBe(60)
    expect(getEffectDurationScale("normal", false)).toBe(1)
    expect(getEffectDurationScale("fast", false)).toBe(0.55)
    expect(getEffectDurationScale("normal", true)).toBe(0.5)
    expect(getEffectDurationScale("skip", false)).toBe(0)

    expect(planVisualEffects(sampleEvents, { speed: "skip", reducedMotion: false })).toEqual([])

    const normalCues = planVisualEffects(sampleEvents, { speed: "normal", reducedMotion: false })
    expect(normalCues.some((c) => c.kind === "step-trail")).toBe(true)
    expect(normalCues.some((c) => c.kind === "melee-clash" && c.isCritical)).toBe(true)
    expect(normalCues.some((c) => c.kind === "tech-banner")).toBe(true)
    expect(normalCues.some((c) => c.kind === "turn-banner")).toBe(true)

    const reducedCues = planVisualEffects(sampleEvents, { speed: "normal", reducedMotion: true })
    expect(reducedCues.some((c) => c.kind === "step-trail")).toBe(false)
    expect(reducedCues.some((c) => c.kind === "ranged-arrow")).toBe(false)
    expect(reducedCues.some((c) => c.kind === "turn-banner")).toBe(true)
  })

  it("大量の連続イベントでも MAX_CONCURRENT_CUES に抑え、勝利・技術・戦闘を優先維持する", () => {
    const burst: GameEvent[] = Array.from({ length: 30 }, (_, i) => ({
      seq: i + 1,
      turn: 5,
      kind: "TilesCapturedAtTurnEnd" as const,
      player: "A" as const,
      tileId: i % 36,
      unitId: "A0",
      previousOwner: null,
      captured: true,
    }))
    burst.push({
      seq: 31,
      turn: 5,
      kind: "GameEnded",
      winner: "WinnerA",
      victoryReason: "EconomicVictory",
      territoryCounts: { A: 12, B: 6 },
    })
    const cues = planVisualEffects(burst, { speed: "normal", reducedMotion: false })
    expect(cues.length).toBeLessThanOrEqual(MAX_CONCURRENT_CUES)
    expect(cues.some((c) => c.kind === "victory-banner")).toBe(true)
  })

  it("音声キュー計画は優先度付きで重複排除し、最大3音にまとめる", () => {
    const sounds = planSoundCues(sampleEvents)
    expect(sounds.length).toBeGreaterThan(0)
    expect(sounds.length).toBeLessThanOrEqual(3)
    expect(new Set(sounds).size).toBe(sounds.length)
    expect(sounds).toContain("critical")
  })

  it("音響・演出設定のパースと保存は不正 JSON や範囲外音量を安全に補正する", () => {
    expect(parseAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS)
    expect(parseAudioSettings("{broken-json")).toEqual(DEFAULT_AUDIO_SETTINGS)
    const parsed = parseAudioSettings(JSON.stringify({ muted: true, bgmEnabled: false, seVolume: 1.8, bgmVolume: -0.4, effectSpeed: "fast" }))
    expect(parsed).toEqual({ muted: true, bgmEnabled: false, seVolume: 1, bgmVolume: 0, effectSpeed: "fast" })

    const serialized = serializeAudioSettings({ ...DEFAULT_AUDIO_SETTINGS, muted: true, effectSpeed: "skip" })
    expect(parseAudioSettings(serialized)).toEqual({ ...DEFAULT_AUDIO_SETTINGS, muted: true, effectSpeed: "skip" })
  })
})

describe("M12 Web Audio アダプター（audio.ts）", () => {
  function fakeStorage() {
    const map = new Map<string, string>()
    return {
      map,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v)
      },
    }
  }

  function fakeAudioContext() {
    let oscCount = 0
    let resumed = 0
    const ctx = {
      state: "suspended" as "suspended" | "running" | "closed",
      currentTime: 0,
      destination: {},
      resume: () => {
        resumed += 1
        ctx.state = "running"
        return Promise.resolve()
      },
      close: () => {
        ctx.state = "closed"
        return Promise.resolve()
      },
      createOscillator: () => {
        oscCount += 1
        return {
          type: "sine" as OscillatorType,
          frequency: { value: 440, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {} },
          connect: () => {},
          start: () => {},
          stop: () => {},
        }
      },
      createGain: () => ({
        gain: { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {} },
        connect: () => {},
      }),
    }
    return { ctx, getOscCount: () => oscCount, getResumed: () => resumed }
  }

  it("ユーザー操作でのアンロック・SE生成・ミュート・localStorage 永続化が動作する", () => {
    const storage = fakeStorage()
    const fake = fakeAudioContext()
    const engine = createAudioEngine({
      storage,
      createContext: () => fake.ctx,
    })

    expect(engine.getSettings()).toEqual(DEFAULT_AUDIO_SETTINGS)
    // アンロック前でも例外にならない
    expect(() => engine.playCue("step")).not.toThrow()
    expect(fake.getOscCount()).toBe(0)

    engine.unlock()
    expect(fake.getResumed()).toBe(1)

    engine.playCues(["melee", "victory"])
    expect(fake.getOscCount()).toBeGreaterThan(0)

    const beforeMute = fake.getOscCount()
    engine.updateSettings({ muted: true })
    expect(JSON.parse(storage.getItem(AUDIO_STORAGE_KEY) ?? "{}").muted).toBe(true)
    engine.playCue("tech")
    expect(fake.getOscCount()).toBe(beforeMute)
    engine.dispose()
  })

  it("AudioContext 非対応環境や例外発生時でもクラッシュしない", () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error("denied")
      },
      setItem: () => {
        throw new Error("quota")
      },
    }
    const engine = createAudioEngine({
      storage: throwingStorage,
      createContext: () => null,
    })
    expect(() => engine.unlock()).not.toThrow()
    expect(() => engine.playCues(["step", "turn", "reject"])).not.toThrow()
    expect(() => engine.updateSettings({ bgmEnabled: false, seVolume: 0.5 })).not.toThrow()
    expect(engine.getSettings().seVolume).toBe(0.5)
    engine.dispose()
  })

  it("全追加イベント種（長距離・伝播・遺跡報酬・回復・道・初着収入・徴兵）が適切な演出と音を返し、DOM配線が揃う", () => {
    const moreEvents: readonly GameEvent[] = [
      {
        seq: 10,
        turn: 2,
        kind: "RangedCombatResolved",
        attackerId: "A0",
        defenderId: "B0",
        fromTile: 2,
        targetTile: 9,
        attackerDamageDealt: 2,
        defenderCounterDamage: 0,
        attackerDied: false,
        defenderDied: false,
        hillBonus: 0,
        forestReduction: 0,
        defenseReduction: 0,
        attackerForestReduction: 0,
        attackerDefenseReduction: 0,
      },
      { seq: 11, turn: 2, kind: "TechSpread", player: "B", tech: "Combat", firstUnlockedTurn: 1, capitalDefenseGranted: true },
      { seq: 12, turn: 2, kind: "RuinsRewardOffered", player: "A", tileId: 6, unitId: "A1", candidates: [] },
      { seq: 13, turn: 2, kind: "UnitAutoHealed", unitId: "A1", owner: "A", tileId: 6, amount: 1, newHp: 4 },
      { seq: 14, turn: 2, kind: "RoadBuilt", tileId: 7, newTraffic: 2 },
      { seq: 15, turn: 2, kind: "FirstArrivalIncomeGranted", player: "A", tileId: 7, unitId: "A1", amount: 1, scienceAmount: 1, newTreasury: 6, newScience: 2 },
      { seq: 16, turn: 2, kind: "UnitRecruited", player: "A", unitId: "A2", tileId: 2, cost: 6, newTreasury: 0 },
    ]
    const cues = planVisualEffects(moreEvents, { speed: "normal", reducedMotion: false })
    expect(cues.some((c) => c.kind === "ranged-arrow")).toBe(true)
    expect(cues.some((c) => c.kind === "tech-banner" && c.spread)).toBe(true)
    expect(cues.some((c) => c.kind === "ruins-discover")).toBe(true)
    expect(cues.some((c) => c.kind === "tile-float" && c.text === "+1HP")).toBe(true)
    expect(cues.some((c) => c.kind === "tile-float" && c.text === "道+")).toBe(true)
    expect(cues.some((c) => c.kind === "tile-float" && c.text.includes("+1金"))).toBe(true)
    expect(cues.some((c) => c.kind === "unit-recruit")).toBe(true)

    const sounds = planSoundCues(moreEvents)
    expect(sounds).toContain("tech")
    expect(sounds).toContain("ruins")

    const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")
    for (const id of ["fx-layer", "turn-banner", "audio-mute", "audio-menu", "bgm-toggle", "se-volume", "bgm-volume", "fx-speed"]) {
      expect(html, id).toContain(`id="${id}"`)
    }
    expect(html).toContain("prefers-reduced-motion: reduce")
    const main = readFileSync(new URL("../../src/web/main.ts", import.meta.url), "utf8")
    expect(main).toContain("visibleRecentEvents")
    expect(main).toContain("getAiStepDelayMs")
  })
})
