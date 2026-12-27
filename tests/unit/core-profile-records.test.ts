// Issue #17: 試合記録・リーダーボード・実績・v1→v2 マイグレーション（純粋モジュール）。
import { describe, expect, it } from "vitest"
import {
  PROFILE_SCHEMA_VERSION,
  PROFILE_STORAGE_KEY,
  createEmptyPlayerProfile,
  parsePlayerProfile,
  recordDropToProfile,
  renameCivilization,
  serializePlayerProfile,
} from "../../src/core/civ-abilities.ts"
import {
  ACHIEVEMENTS,
  HIGH_SCORE_VP,
  MAX_LEADERBOARD_ENTRIES,
  MAX_MATCH_RECORDS,
  hasConqueredAllIslands,
  listUnlockedAchievementIds,
  parsePlayerRecords,
  rankLeaderboard,
  recordMatchResult,
} from "../../src/core/profile-records.ts"
import type { MatchRecord, MatchResultInput, RecordMatchOutcome } from "../../src/core/profile-records.ts"
import type { PlayerProfile } from "../../src/core/civ-abilities.ts"

const entry = (over: Partial<MatchResultInput> = {}): MatchResultInput => ({
  islandId: "astral_sanctuary",
  civId: "civ_a",
  civName: "新星連合",
  abilityIds: ["guild_charter"],
  victoryReason: "VpVictory",
  result: "win",
  vp: 50,
  objectiveId: null,
  turns: 10,
  seed: 7,
  mode: "human-vs-ai",
  ...over,
})

function record(profile: PlayerProfile, over: Partial<MatchResultInput> = {}): { profile: PlayerProfile; outcome: Extract<RecordMatchOutcome, { recorded: true }> } {
  const outcome = recordMatchResult(profile, entry(over))
  if (!outcome.recorded) throw new Error("記録されるはず")
  return { profile: outcome.profile, outcome }
}

describe("v1 → v2 マイグレーション", () => {
  const v1 = {
    schemaVersion: 1,
    civilization: {
      name: "旧文明",
      nextItemSeq: 3,
      equippedUids: ["ab_1"],
      inventory: [
        { uid: "ab_1", abilityId: "guild_charter", obtainedIslandId: "ferro_cogs", obtainedVictoryReason: "EconomicVictory" },
        { uid: "ab_2", abilityId: "arcane_archive", obtainedIslandId: "astral_sanctuary", obtainedVictoryReason: "VpVictory" },
      ],
      codex: { guild_charter: { discovered: true, obtainedCount: 2, foundIslands: ["ferro_cogs"], foundVictories: ["EconomicVictory"] } },
      totalDrops: 3,
    },
    extensions: undefined,
    futureKey: { keep: "me" },
  }

  it("既存の文明（名前・装備・手持ち・図鑑）と未知キーを失わず、空の records を補って v2 になる", () => {
    const profile = parsePlayerProfile(JSON.stringify(v1))
    expect(PROFILE_SCHEMA_VERSION).toBe(2)
    expect(profile.schemaVersion).toBe(2)
    expect(profile.civilization.name).toBe("旧文明")
    expect(profile.civilization.equippedUids).toEqual(["ab_1"])
    expect(profile.civilization.inventory.map((i) => i.uid)).toEqual(["ab_1", "ab_2"])
    expect(profile.civilization.codex.guild_charter.obtainedCount).toBe(2)
    expect(profile.civilization.totalDrops).toBe(3)
    expect(profile.extensions).toEqual({ futureKey: { keep: "me" } })
    expect(profile.records.matches).toEqual([])
    expect(profile.records.nextRecordId).toBe(1)
    expect(listUnlockedAchievementIds(profile.records)).toEqual([])
  })

  it("v2 で保存して読み直しても同じ（往復）。保存キーは互換のため v1 のまま", () => {
    expect(PROFILE_STORAGE_KEY).toBe("10turn4x.profile.v1")
    const migrated = parsePlayerProfile(JSON.stringify(v1))
    const { profile } = record(migrated, { vp: 77, objectiveId: "defeat" })
    const restored = parsePlayerProfile(serializePlayerProfile(profile))
    expect(restored.records).toEqual(profile.records)
    expect(restored.civilization).toEqual(profile.civilization)
    expect(restored.extensions).toEqual({ futureKey: { keep: "me" } })
    expect(JSON.parse(serializePlayerProfile(profile)).schemaVersion).toBe(2)
  })

  it("破損 JSON・未知版は白紙の v2 に復旧する", () => {
    for (const raw of ["{broken", JSON.stringify({ schemaVersion: 99, civilization: v1.civilization }), JSON.stringify({ schemaVersion: 0 }), "[]", "null", ""]) {
      const p = parsePlayerProfile(raw)
      expect(p.schemaVersion).toBe(2)
      expect(p.records.matches).toEqual([])
      expect(p.civilization.inventory).toEqual([])
    }
    expect(parsePlayerProfile(null).records).toEqual(createEmptyPlayerProfile().records)
  })

  it("v2 の records が部分的に壊れていても、読める分だけ残して復旧する", () => {
    const good = record(createEmptyPlayerProfile(), { vp: 40 }).profile
    const raw = JSON.parse(serializePlayerProfile(good))
    raw.records.matches.push({ recordId: "x" }, null, 5, { ...raw.records.matches[0] }) // 不正 2 件＋重複 recordId
    raw.records.victoryCounts = "壊れた"
    const p = parsePlayerProfile(JSON.stringify(raw))
    expect(p.records.matches).toHaveLength(1)
    expect(p.records.nextRecordId).toBe(2)
    expect(p.records.victoryCounts.VpVictory).toBe(1) // 履歴から導ける値を下限として補う
    expect(parsePlayerProfile(JSON.stringify({ ...raw, records: 5 })).records.matches).toEqual([])
  })

  it("records を追加しても、ドロップ・改名で records が消えない", () => {
    let p = record(createEmptyPlayerProfile(), { vp: 10 }).profile
    p = renameCivilization(p, "改名後")
    const drop = recordDropToProfile(p, { abilityId: "guild_charter", islandId: "astral_sanctuary", victoryReason: "VpVictory", seed: 1 })
    expect(drop.profile.records.matches).toHaveLength(1)
  })
})

describe("リーダーボード", () => {
  const rec = (recordId: number, over: Partial<MatchRecord> = {}): MatchRecord => ({ ...entry(), recordId, ...over })

  it("VP 降順 → 勝利優先 → 短ターン優先 → recordId 昇順で決定論に並ぶ（入力順に依存しない）", () => {
    const rows = [
      rec(1, { vp: 60, result: "loss", turns: 8 }),
      rec(2, { vp: 60, result: "win", turns: 10 }),
      rec(3, { vp: 60, result: "win", turns: 7 }),
      rec(4, { vp: 60, result: "win", turns: 7 }),
      rec(5, { vp: 90, result: "loss", turns: 10 }),
      rec(6, { vp: 60, result: "draw", turns: 5 }),
    ]
    const expected = [5, 3, 4, 2, 6, 1]
    expect(rankLeaderboard(rows).map((e) => e.record.recordId)).toEqual(expected)
    expect(rankLeaderboard([...rows].reverse()).map((e) => e.record.recordId)).toEqual(expected)
    expect(rankLeaderboard(rows).map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it("上位20件で打ち切り、島フィルタで絞れる。入力を破壊しない", () => {
    const rows = Array.from({ length: 30 }, (_, i) => rec(i + 1, { vp: i, islandId: i % 2 === 0 ? "ferro_cogs" : "spore_veins" }))
    const snapshot = JSON.stringify(rows)
    expect(MAX_LEADERBOARD_ENTRIES).toBe(20)
    const all = rankLeaderboard(rows)
    expect(all).toHaveLength(20)
    expect(all[0]?.record.vp).toBe(29)
    const ferro = rankLeaderboard(rows, { islandId: "ferro_cogs" })
    expect(ferro).toHaveLength(15)
    expect(ferro.every((e) => e.record.islandId === "ferro_cogs")).toBe(true)
    expect(ferro.map((e) => e.rank)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1))
    expect(rankLeaderboard(rows, { limit: 3 })).toHaveLength(3)
    expect(rankLeaderboard(rows, { limit: 999 })).toHaveLength(20)
    expect(rankLeaderboard(rows, { islandId: "astral_sanctuary" })).toEqual([])
    expect(JSON.stringify(rows)).toBe(snapshot)
  })

  it("recordMatchResult は通し番号を採番し、全島・島別の自己ベスト順位を返す", () => {
    let p = createEmptyPlayerProfile()
    const first = record(p, { vp: 40 })
    expect(first.outcome.record.recordId).toBe(1)
    expect(first.outcome.overallRank).toBe(1)
    expect(first.outcome.isPersonalBest).toBe(true)
    p = first.profile
    const second = record(p, { vp: 30, islandId: "ferro_cogs" })
    expect(second.outcome.record.recordId).toBe(2)
    expect(second.outcome.overallRank).toBe(2)
    expect(second.outcome.islandRank).toBe(1)
    expect(second.outcome.isPersonalBest).toBe(false)
    const third = record(second.profile, { vp: 40 }) // 同点: 先に出した #1 が上
    expect(third.outcome.overallRank).toBe(2)
    expect(third.profile.records.nextRecordId).toBe(4)
  })

  it("保存件数に上限があり、上位に入る記録は残す", () => {
    let p = createEmptyPlayerProfile()
    for (let i = 0; i < MAX_MATCH_RECORDS + 15; i++) p = record(p, { vp: i === 0 ? 999 : 1 }).profile
    expect(p.records.matches).toHaveLength(MAX_MATCH_RECORDS)
    expect(p.records.matches.some((m) => m.vp === 999)).toBe(true)
    expect(rankLeaderboard(p.records.matches)[0]?.record.vp).toBe(999)
    // 古い試合を捨てても、解除済み実績のカウンタは減らない
    expect(p.records.victoryCounts.VpVictory).toBe(MAX_MATCH_RECORDS + 15)
    expect(parsePlayerRecords(JSON.parse(JSON.stringify(p.records))).victoryCounts.VpVictory).toBe(MAX_MATCH_RECORDS + 15)
  })
})

describe("実績の解除条件と新規解除の差分", () => {
  it("実績は お題4・勝ち方4・群島3・高得点1 の 12 件", () => {
    expect(ACHIEVEMENTS.map((a) => a.id)).toEqual([
      "objective_defeat",
      "objective_reach",
      "objective_capture",
      "objective_elite_few",
      "victory_CapitalFall",
      "victory_ScienceVictory",
      "victory_EconomicVictory",
      "victory_VpVictory",
      "island_astral_sanctuary",
      "island_ferro_cogs",
      "island_spore_veins",
      "score_100",
    ])
  })

  it("お題達成は勝敗に関係なく数え、回数と最高 VP を追跡する", () => {
    let p = createEmptyPlayerProfile()
    for (const id of ["defeat", "reach", "capture", "elite_few"] as const) {
      const r = record(p, { objectiveId: id, result: "loss", victoryReason: "CapitalFall", vp: 20 })
      expect(r.outcome.newlyUnlocked).toEqual([`objective_${id}`])
      p = r.profile
    }
    const again = record(p, { objectiveId: "defeat", vp: 66, result: "loss", victoryReason: "CapitalFall" })
    expect(again.outcome.newlyUnlocked).toEqual([])
    expect(again.profile.records.objectiveStats.defeat).toEqual({ count: 2, bestVp: 66 })
    // 敗北では勝ち方実績・群島実績は解除されない
    expect(listUnlockedAchievementIds(again.profile.records).filter((id) => id.startsWith("victory_") || id.startsWith("island_"))).toEqual([])
  })

  it("勝ち方実績は勝利したときだけ解除される（4種）", () => {
    let p = createEmptyPlayerProfile()
    expect(record(p, { result: "loss", victoryReason: "ScienceVictory" }).outcome.newlyUnlocked).toEqual([])
    expect(record(p, { result: "draw", victoryReason: "Draw" }).outcome.newlyUnlocked).toEqual([])
    for (const reason of ["CapitalFall", "ScienceVictory", "EconomicVictory", "VpVictory"] as const) {
      const r = record(p, { victoryReason: reason, islandId: "classic_mediterranean" })
      expect(r.outcome.newlyUnlocked).toEqual([`victory_${reason}`])
      p = r.profile
    }
  })

  it("3群島すべてで勝利すると制覇。互換アーカイブの勝利は群島実績に数えない", () => {
    let p = createEmptyPlayerProfile()
    p = record(p, { islandId: "classic_mediterranean", victoryReason: "CapitalFall" }).profile
    expect(listUnlockedAchievementIds(p.records)).not.toContain("island_astral_sanctuary")
    for (const id of ["astral_sanctuary", "ferro_cogs"] as const) {
      p = record(p, { islandId: id }).profile
      expect(hasConqueredAllIslands(p.records)).toBe(false)
    }
    const last = record(p, { islandId: "spore_veins" })
    expect(last.outcome.newlyUnlocked).toEqual(["island_spore_veins"])
    expect(hasConqueredAllIslands(last.profile.records)).toBe(true)
    expect(record(createEmptyPlayerProfile(), { islandId: "ferro_cogs", result: "loss" }).outcome.newlyUnlocked).toEqual([])
  })

  it(`高得点は VP ${HIGH_SCORE_VP} 以上（境界）で解除し、敗北でも数える`, () => {
    const p = createEmptyPlayerProfile()
    expect(record(p, { vp: HIGH_SCORE_VP - 1 }).outcome.newlyUnlocked).not.toContain("score_100")
    const r = record(p, { vp: HIGH_SCORE_VP, result: "loss", victoryReason: "CapitalFall" })
    expect(r.outcome.newlyUnlocked).toEqual(["score_100"])
    expect(record(r.profile, { vp: 150 }).outcome.newlyUnlocked).not.toContain("score_100")
    expect(record(r.profile, { vp: 150 }).profile.records.highScoreCount).toBe(2)
  })

  it("1回の決着で複数の実績が同時に解除され、差分は新規分だけになる", () => {
    const first = record(createEmptyPlayerProfile(), { objectiveId: "capture", vp: 120, victoryReason: "CapitalFall" })
    expect(first.outcome.newlyUnlocked).toEqual(["objective_capture", "victory_CapitalFall", "island_astral_sanctuary", "score_100"])
    const second = record(first.profile, { objectiveId: "capture", vp: 130, victoryReason: "CapitalFall" })
    expect(second.outcome.newlyUnlocked).toEqual([])
  })
})

describe("1人プレイの記録と重複防止", () => {
  it("1人プレイ（human-vs-ai / ai-vs-human）だけを記録し、2人対戦・AI 観戦は記録せずプロフィールを変えない", () => {
    const p = createEmptyPlayerProfile()
    for (const mode of ["human-vs-ai", "ai-vs-human"] as const) expect(recordMatchResult(p, entry({ mode })).recorded).toBe(true)
    for (const mode of ["human-vs-human", "ai-vs-ai", "unknown"]) {
      const out = recordMatchResult(p, entry({ mode: mode as MatchResultInput["mode"] }))
      expect(out.recorded).toBe(false)
      expect(out.profile).toBe(p)
    }
  })

  it("同じ入力でも recordId が必ず進み、既存の記録を上書きしない。入力プロフィールは不変", () => {
    const p0 = createEmptyPlayerProfile()
    const a = record(p0)
    const b = record(a.profile)
    expect(b.profile.records.matches.map((m) => m.recordId)).toEqual([1, 2])
    expect(p0.records.matches).toEqual([])
    expect(a.profile.records.matches).toHaveLength(1)
  })

  it("時刻は core で生成せず、渡された文字列だけを保持する（任意）", () => {
    expect(record(createEmptyPlayerProfile()).outcome.record.playedAt).toBeUndefined()
    expect(record(createEmptyPlayerProfile(), { playedAt: "2026-12-27" }).outcome.record.playedAt).toBe("2026-12-27")
  })
})
