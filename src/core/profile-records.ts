// 試合記録・ローカルリーダーボード・実績（Issue #17）。共通プロフィール（schemaVersion: 2）の records 領域を扱う純粋モジュール。
// 時刻・乱数は参照しない。記録は整数 recordId（通し番号）で決定論に識別する。通信もしない（自分のローカル記録のみ）。
import type { PlayerProfile } from "./civ-abilities.ts"
import type { VictoryReason } from "./types.ts"

export const MAX_LEADERBOARD_ENTRIES = 20
export const MAX_MATCH_RECORDS = 200
export const HIGH_SCORE_VP = 100
export const MAX_RECORD_TEXT_LENGTH = 32

/** 記録する人間視点のモード（1人プレイのみ）。 */
export const RECORDED_MATCH_MODES = Object.freeze(["human-vs-ai", "ai-vs-human"] as const)
export type RecordedMatchMode = (typeof RECORDED_MATCH_MODES)[number]

export const RECORD_OBJECTIVE_IDS = Object.freeze(["defeat", "reach", "capture", "elite_few"] as const)
export type RecordObjectiveId = (typeof RECORD_OBJECTIVE_IDS)[number]

export const RECORD_VICTORY_REASONS = Object.freeze(["CapitalFall", "ScienceVictory", "EconomicVictory", "VpVictory"] as const satisfies readonly VictoryReason[])
export type RecordVictoryReason = (typeof RECORD_VICTORY_REASONS)[number]

/** 群島制覇実績の対象（互換アーカイブは含めない）。 */
export const ARCHIPELAGO_RECORD_ISLAND_IDS = Object.freeze(["astral_sanctuary", "ferro_cogs", "spore_veins"] as const)
export type ArchipelagoRecordIslandId = (typeof ARCHIPELAGO_RECORD_ISLAND_IDS)[number]

/** 記録してよい島 ID（互換アーカイブの島も試合記録としては残す）。 */
const RECORD_ISLAND_IDS: readonly string[] = Object.freeze([...ARCHIPELAGO_RECORD_ISLAND_IDS, "classic_mediterranean"])

export type MatchResultKind = "win" | "loss" | "draw"

export interface MatchRecord {
  /** 通し番号（1 始まり。時刻の代わりに決定論に識別する）。 */
  readonly recordId: number
  readonly islandId: string
  readonly civId: string
  readonly civName: string
  /** 装備していた文明能力 ID（最大3）。 */
  readonly abilityIds: readonly string[]
  readonly victoryReason: VictoryReason
  readonly result: MatchResultKind
  /** お題加算込みの総合 VP。 */
  readonly vp: number
  /** 達成したお題 ID（なければ null）。 */
  readonly objectiveId: string | null
  readonly turns: number
  readonly seed: number
  readonly mode: RecordedMatchMode
  /** 呼び出し側（web）が任意で添える表示用の時刻文字列。core では生成しない。 */
  readonly playedAt?: string
}

export type MatchResultInput = Omit<MatchRecord, "recordId">

export interface ObjectiveStat {
  readonly count: number
  readonly bestVp: number
}

export interface PlayerRecords {
  readonly nextRecordId: number
  readonly matches: readonly MatchRecord[]
  readonly objectiveStats: Readonly<Record<RecordObjectiveId, ObjectiveStat>>
  /** 勝ち方ごとの勝利回数。 */
  readonly victoryCounts: Readonly<Record<RecordVictoryReason, number>>
  /** 群島ごとの勝利回数。 */
  readonly islandWins: Readonly<Record<ArchipelagoRecordIslandId, number>>
  /** VP が HIGH_SCORE_VP 以上だった回数。 */
  readonly highScoreCount: number
}

// ---- 実績定義 ----

export type AchievementGroup = "objective" | "victory" | "island" | "score"

export type AchievementId =
  | `objective_${RecordObjectiveId}`
  | `victory_${RecordVictoryReason}`
  | `island_${ArchipelagoRecordIslandId}`
  | "score_100"

export interface AchievementDefinition {
  readonly id: AchievementId
  readonly group: AchievementGroup
  readonly title: string
  readonly description: string
}

const OBJECTIVE_TITLES: Readonly<Record<RecordObjectiveId, string>> = {
  defeat: "撃破",
  reach: "到達",
  capture: "奪取",
  elite_few: "少数精鋭",
}
const VICTORY_TITLES: Readonly<Record<RecordVictoryReason, string>> = {
  CapitalFall: "首都陥落",
  ScienceVictory: "科学勝利",
  EconomicVictory: "経済勝利",
  VpVictory: "VP判定",
}
const ISLAND_TITLES: Readonly<Record<ArchipelagoRecordIslandId, string>> = {
  astral_sanctuary: "星冠の白亜神域",
  ferro_cogs: "鉄歯車の工廠島",
  spore_veins: "胞子の脈動島",
}

export const ACHIEVEMENTS: readonly AchievementDefinition[] = Object.freeze([
  ...RECORD_OBJECTIVE_IDS.map(
    (id): AchievementDefinition =>
      Object.freeze({ id: `objective_${id}`, group: "objective", title: `お題「${OBJECTIVE_TITLES[id]}」`, description: `お題「${OBJECTIVE_TITLES[id]}」を達成する（回数・最高VPも記録）` }),
  ),
  ...RECORD_VICTORY_REASONS.map(
    (id): AchievementDefinition =>
      Object.freeze({ id: `victory_${id}`, group: "victory", title: `勝ち方「${VICTORY_TITLES[id]}」`, description: `${VICTORY_TITLES[id]}で勝利する` }),
  ),
  ...ARCHIPELAGO_RECORD_ISLAND_IDS.map(
    (id): AchievementDefinition =>
      Object.freeze({ id: `island_${id}`, group: "island", title: `${ISLAND_TITLES[id]}を制覇`, description: `${ISLAND_TITLES[id]}で勝利する（3群島すべてで勝利で全制覇）` }),
  ),
  Object.freeze({ id: "score_100", group: "score", title: "高得点", description: `総合VP ${HIGH_SCORE_VP} 以上を達成する` }) as AchievementDefinition,
])

export function getAchievementDefinition(id: AchievementId): AchievementDefinition | undefined {
  return ACHIEVEMENTS.find((a) => a.id === id)
}

// ---- 初期値 ----

function zeroRecord<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>
}

export function createEmptyPlayerRecords(): PlayerRecords {
  return Object.freeze({
    nextRecordId: 1,
    matches: Object.freeze([] as MatchRecord[]),
    objectiveStats: Object.freeze(
      Object.fromEntries(RECORD_OBJECTIVE_IDS.map((id) => [id, Object.freeze({ count: 0, bestVp: 0 })])) as Record<RecordObjectiveId, ObjectiveStat>,
    ),
    victoryCounts: Object.freeze(zeroRecord(RECORD_VICTORY_REASONS)),
    islandWins: Object.freeze(zeroRecord(ARCHIPELAGO_RECORD_ISLAND_IDS)),
    highScoreCount: 0,
  })
}

// ---- リーダーボード ----

export interface LeaderboardEntry {
  readonly rank: number
  readonly record: MatchRecord
}

export interface LeaderboardOptions {
  /** 指定すると、その島の記録だけで順位を付ける。 */
  readonly islandId?: string
  /** 上限（既定 20）。 */
  readonly limit?: number
}

const RESULT_ORDER: Readonly<Record<MatchResultKind, number>> = { win: 0, draw: 1, loss: 2 }

/** VP 降順 → 勝利優先 → 短ターン優先 → recordId 昇順。 */
export function compareMatchRecords(a: MatchRecord, b: MatchRecord): number {
  if (a.vp !== b.vp) return b.vp - a.vp
  if (a.result !== b.result) return RESULT_ORDER[a.result] - RESULT_ORDER[b.result]
  if (a.turns !== b.turns) return a.turns - b.turns
  return a.recordId - b.recordId
}

export function rankLeaderboard(records: readonly MatchRecord[], options: LeaderboardOptions = {}): readonly LeaderboardEntry[] {
  const limit = options.limit === undefined ? MAX_LEADERBOARD_ENTRIES : Math.max(0, Math.min(MAX_LEADERBOARD_ENTRIES, Math.floor(options.limit)))
  const pool = options.islandId === undefined ? records : records.filter((r) => r.islandId === options.islandId)
  return Object.freeze(
    [...pool]
      .sort(compareMatchRecords)
      .slice(0, limit)
      .map((record, index) => Object.freeze({ rank: index + 1, record })),
  )
}

// ---- 実績の進捗・解除判定 ----

/** 実績ごとの達成回数（0 なら未解除）。 */
export function getAchievementCount(records: PlayerRecords, id: AchievementId): number {
  if (id === "score_100") return records.highScoreCount
  const [group, key] = splitAchievementId(id)
  if (group === "objective") return records.objectiveStats[key as RecordObjectiveId]?.count ?? 0
  if (group === "victory") return records.victoryCounts[key as RecordVictoryReason] ?? 0
  return records.islandWins[key as ArchipelagoRecordIslandId] ?? 0
}

function splitAchievementId(id: AchievementId): readonly [string, string] {
  const i = id.indexOf("_")
  return [id.slice(0, i), id.slice(i + 1)]
}

export function isAchievementUnlocked(records: PlayerRecords, id: AchievementId): boolean {
  return getAchievementCount(records, id) > 0
}

export function listUnlockedAchievementIds(records: PlayerRecords): readonly AchievementId[] {
  return Object.freeze(ACHIEVEMENTS.filter((a) => isAchievementUnlocked(records, a.id)).map((a) => a.id))
}

/** 3群島すべてで勝利したか。 */
export function hasConqueredAllIslands(records: PlayerRecords): boolean {
  return ARCHIPELAGO_RECORD_ISLAND_IDS.every((id) => records.islandWins[id] > 0)
}

// ---- 記録 ----

export function isRecordedMatchMode(mode: string): mode is RecordedMatchMode {
  return (RECORDED_MATCH_MODES as readonly string[]).includes(mode)
}

export type RecordMatchOutcome =
  | { readonly recorded: false; readonly profile: PlayerProfile }
  | {
      readonly recorded: true
      readonly profile: PlayerProfile
      readonly record: MatchRecord
      /** 今回新しく解除した実績 ID。 */
      readonly newlyUnlocked: readonly AchievementId[]
      /** 全島リーダーボード（上位20）での順位。圏外は null。 */
      readonly overallRank: number | null
      /** 同じ島のリーダーボード（上位20）での順位。圏外は null。 */
      readonly islandRank: number | null
      /** 全島で自己ベスト（1位）を更新したか。 */
      readonly isPersonalBest: boolean
    }

function applyToStats(records: PlayerRecords, record: MatchRecord): Omit<PlayerRecords, "nextRecordId" | "matches"> {
  const objectiveStats = { ...records.objectiveStats }
  if (record.objectiveId !== null && (RECORD_OBJECTIVE_IDS as readonly string[]).includes(record.objectiveId)) {
    const key = record.objectiveId as RecordObjectiveId
    const prev = objectiveStats[key]
    objectiveStats[key] = Object.freeze({ count: prev.count + 1, bestVp: Math.max(prev.bestVp, record.vp) })
  }
  const victoryCounts = { ...records.victoryCounts }
  const islandWins = { ...records.islandWins }
  if (record.result === "win") {
    if ((RECORD_VICTORY_REASONS as readonly string[]).includes(record.victoryReason)) {
      victoryCounts[record.victoryReason as RecordVictoryReason] += 1
    }
    if ((ARCHIPELAGO_RECORD_ISLAND_IDS as readonly string[]).includes(record.islandId)) {
      islandWins[record.islandId as ArchipelagoRecordIslandId] += 1
    }
  }
  return {
    objectiveStats: Object.freeze(objectiveStats),
    victoryCounts: Object.freeze(victoryCounts),
    islandWins: Object.freeze(islandWins),
    highScoreCount: records.highScoreCount + (record.vp >= HIGH_SCORE_VP ? 1 : 0),
  }
}

/** 保持上限を超えたら、ランキング上位に入っていない古い記録から捨てる。 */
function trimMatches(matches: readonly MatchRecord[]): readonly MatchRecord[] {
  if (matches.length <= MAX_MATCH_RECORDS) return matches
  const keep = new Set<number>(rankLeaderboard(matches).map((e) => e.record.recordId))
  for (const island of RECORD_ISLAND_IDS) for (const e of rankLeaderboard(matches, { islandId: island })) keep.add(e.record.recordId)
  const out = [...matches]
  let excess = out.length - MAX_MATCH_RECORDS
  for (let i = 0; i < out.length && excess > 0; ) {
    const r = out[i]
    if (r !== undefined && !keep.has(r.recordId)) {
      out.splice(i, 1)
      excess -= 1
    } else i += 1
  }
  return out
}

function sanitizeText(value: string): string {
  return value.slice(0, MAX_RECORD_TEXT_LENGTH)
}

/**
 * 1人プレイの決着を記録し、実績の解除を判定する。通し番号は records.nextRecordId から採番する。
 * 1人プレイ以外（2人対戦・AI 観戦）は記録せず、プロフィールをそのまま返す。呼び出し側は決着ごとに1回だけ呼ぶこと。
 */
export function recordMatchResult(profile: PlayerProfile, entry: MatchResultInput): RecordMatchOutcome {
  if (!isRecordedMatchMode(entry.mode)) return { recorded: false, profile }
  const before = profile.records
  const record: MatchRecord = Object.freeze({
    ...entry,
    recordId: before.nextRecordId,
    civId: sanitizeText(entry.civId),
    civName: sanitizeText(entry.civName),
    abilityIds: Object.freeze([...entry.abilityIds].slice(0, 3)),
    ...(entry.playedAt !== undefined ? { playedAt: sanitizeText(entry.playedAt) } : {}),
  })
  const matches = trimMatches([...before.matches, record])
  const after: PlayerRecords = Object.freeze({
    nextRecordId: before.nextRecordId + 1,
    matches: Object.freeze(matches),
    ...applyToStats(before, record),
  })
  const beforeUnlocked = new Set(listUnlockedAchievementIds(before))
  const newlyUnlocked = listUnlockedAchievementIds(after).filter((id) => !beforeUnlocked.has(id))
  const overall = rankLeaderboard(matches).find((e) => e.record.recordId === record.recordId)
  const island = rankLeaderboard(matches, { islandId: record.islandId }).find((e) => e.record.recordId === record.recordId)
  return {
    recorded: true,
    profile: Object.freeze({ ...profile, records: after }),
    record,
    newlyUnlocked: Object.freeze(newlyUnlocked),
    overallRank: overall?.rank ?? null,
    islandRank: island?.rank ?? null,
    isPersonalBest: overall?.rank === 1,
  }
}

// ---- 安全パース（破損値は捨てて正規化する） ----

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function nonNegInt(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function parseMatch(raw: unknown): MatchRecord | null {
  if (!isPlainRecord(raw)) return null
  const recordId = raw["recordId"]
  if (typeof recordId !== "number" || !Number.isSafeInteger(recordId) || recordId < 1 || recordId >= Number.MAX_SAFE_INTEGER) return null
  const islandId = raw["islandId"]
  const result = raw["result"]
  const reason = raw["victoryReason"]
  const mode = raw["mode"]
  const vp = raw["vp"]
  const turns = raw["turns"]
  const seed = raw["seed"]
  if (typeof islandId !== "string" || !RECORD_ISLAND_IDS.includes(islandId)) return null
  if (result !== "win" && result !== "loss" && result !== "draw") return null
  if (typeof reason !== "string" || !(["None", "Draw", ...RECORD_VICTORY_REASONS] as string[]).includes(reason)) return null
  if (typeof mode !== "string" || !isRecordedMatchMode(mode)) return null
  if (typeof vp !== "number" || !Number.isFinite(vp)) return null
  if (typeof turns !== "number" || !Number.isSafeInteger(turns) || turns < 0) return null
  if (typeof seed !== "number" || !Number.isFinite(seed)) return null
  const objectiveId = raw["objectiveId"]
  const abilityIds = Array.isArray(raw["abilityIds"]) ? raw["abilityIds"].filter((x): x is string => typeof x === "string").slice(0, 3).map(sanitizeText) : []
  const playedAt = raw["playedAt"]
  return Object.freeze({
    recordId,
    islandId,
    civId: typeof raw["civId"] === "string" ? sanitizeText(raw["civId"]) : "",
    civName: typeof raw["civName"] === "string" ? sanitizeText(raw["civName"]) : "",
    abilityIds: Object.freeze(abilityIds),
    victoryReason: reason as VictoryReason,
    result,
    vp,
    objectiveId: typeof objectiveId === "string" && objectiveId.length > 0 ? sanitizeText(objectiveId) : null,
    turns,
    seed,
    mode,
    ...(typeof playedAt === "string" ? { playedAt: sanitizeText(playedAt) } : {}),
  })
}

/** 保存値から records を復元する。欠落・破損は白紙へ、カウンタは残った試合履歴から導ける値を下限として補う。 */
export function parsePlayerRecords(raw: unknown): PlayerRecords {
  if (!isPlainRecord(raw)) return createEmptyPlayerRecords()
  const seen = new Set<number>()
  const parsed: MatchRecord[] = []
  for (const entry of Array.isArray(raw["matches"]) ? raw["matches"] : []) {
    const m = parseMatch(entry)
    if (m === null || seen.has(m.recordId)) continue
    seen.add(m.recordId)
    parsed.push(m)
  }
  parsed.sort((a, b) => a.recordId - b.recordId)
  const matches = trimMatches(parsed)
  const maxId = matches.reduce((max, m) => Math.max(max, m.recordId), 0)
  const rawNext = raw["nextRecordId"]
  const nextRecordId =
    typeof rawNext === "number" && Number.isSafeInteger(rawNext) && rawNext > maxId && rawNext < Number.MAX_SAFE_INTEGER ? rawNext : maxId + 1

  // 履歴から導ける値を下限にして、保存済みカウンタとの大きい方を採る（上限超過で捨てた古い試合の分は保存値で残る）。
  const derived = matches.reduce<PlayerRecords>(
    (acc, m) => Object.freeze({ ...acc, ...applyToStats(acc, m) }),
    createEmptyPlayerRecords(),
  )
  const rawObjective = isPlainRecord(raw["objectiveStats"]) ? raw["objectiveStats"] : {}
  const objectiveStats = Object.fromEntries(
    RECORD_OBJECTIVE_IDS.map((id) => {
      const stored = rawObjective[id]
      const s = isPlainRecord(stored) ? stored : {}
      return [id, Object.freeze({ count: Math.max(nonNegInt(s["count"]), derived.objectiveStats[id].count), bestVp: Math.max(nonNegInt(s["bestVp"]), derived.objectiveStats[id].bestVp) })]
    }),
  ) as Record<RecordObjectiveId, ObjectiveStat>
  const rawVictory = isPlainRecord(raw["victoryCounts"]) ? raw["victoryCounts"] : {}
  const victoryCounts = Object.fromEntries(
    RECORD_VICTORY_REASONS.map((id) => [id, Math.max(nonNegInt(rawVictory[id]), derived.victoryCounts[id])]),
  ) as Record<RecordVictoryReason, number>
  const rawIsland = isPlainRecord(raw["islandWins"]) ? raw["islandWins"] : {}
  const islandWins = Object.fromEntries(
    ARCHIPELAGO_RECORD_ISLAND_IDS.map((id) => [id, Math.max(nonNegInt(rawIsland[id]), derived.islandWins[id])]),
  ) as Record<ArchipelagoRecordIslandId, number>
  return Object.freeze({
    nextRecordId,
    matches: Object.freeze(matches),
    objectiveStats: Object.freeze(objectiveStats),
    victoryCounts: Object.freeze(victoryCounts),
    islandWins: Object.freeze(islandWins),
    highScoreCount: Math.max(nonNegInt(raw["highScoreCount"]), derived.highScoreCount),
  })
}
