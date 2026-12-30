// M16（Issue #5）: 育てる白紙の文明（装備3・手持ち5）、仮5能力（既存18効果のみ）、
// 3島＋互換アーカイブ × 4勝ち方のドロップ表、図鑑、共通プロフィール保存（#17 を見据えた schemaVersion: 2。#17 の試合記録・実績は ./profile-records.ts）。
// 純粋モジュール: DOM・IO・localStorage・時刻・Math.random・console に依存しない。乱数は ./rng.ts の Mulberry32 のみ。
import type { EffectSpec } from "./effects.ts"
import { createEmptyPlayerRecords, parsePlayerRecords } from "./profile-records.ts"
import type { PlayerRecords } from "./profile-records.ts"
import { nextRngUint32 } from "./rng.ts"
import type { VictoryReason } from "./types.ts"

export const MAX_EQUIPPED_ABILITIES = 3
export const MAX_INVENTORY_ABILITIES = 5
/** v2: #17 で records（試合履歴・実績）を追加。v1 は読み込み時に無損失で v2 へ移行する。 */
export const PROFILE_SCHEMA_VERSION = 2
/** 読み込めた旧版（civilization・extensions はそのまま引き継ぎ、records は空で補う）。 */
export const PROFILE_LEGACY_SCHEMA_VERSION = 1
/** 互換のためキー名は v1 のまま維持する（中身の版は schemaVersion で判定する）。 */
export const PROFILE_STORAGE_KEY = "10turn4x.profile.v1"
export const DEFAULT_CIV_NAME = "開拓文明"
export const MAX_CIV_NAME_LENGTH = 16

export const CIV_ABILITY_IDS = Object.freeze([
  "pioneer_march",
  "forest_breaker",
  "guild_charter",
  "arcane_archive",
  "field_logistics",
] as const)
export type CivAbilityId = (typeof CIV_ABILITY_IDS)[number]

export type CivAbilityCategory = "explore" | "military" | "economy" | "science" | "logistics"

export interface CivAbilityDefinition {
  readonly id: CivAbilityId
  readonly name: string
  readonly emblem: string
  readonly shortEffect: string
  readonly description: string
  readonly labelKey: string
  readonly category: CivAbilityCategory
  /** 既存18効果プリミティブのみで構成（紋章とは混ぜない）。 */
  readonly effects: readonly EffectSpec[]
}

export const CIV_ABILITIES: readonly CivAbilityDefinition[] = Object.freeze([
  Object.freeze({
    id: "pioneer_march",
    name: "開拓の歩み",
    emblem: "🧭",
    shortEffect: "初回1歩周囲視界",
    description: "手番の最初の1歩目（1体のみ）で、到着マスの隣接マスまで霧が晴れる。",
    labelKey: "ability.pioneer_march",
    category: "explore",
    effects: Object.freeze([{ kind: "FirstStepScout", mode: "first_step_once" } as const]),
  }),
  Object.freeze({
    id: "forest_breaker",
    name: "森裂きの戦術",
    emblem: "🪓",
    shortEffect: "森防御軽減を1相殺",
    description: "攻撃時、相手の地形防御軽減（森）を1まで打ち消す。",
    labelKey: "ability.forest_breaker",
    category: "military",
    effects: Object.freeze([{ kind: "IgnoreTerrainDefense", amount: 1, stackKey: "ability_forest_breaker" } as const]),
  }),
  Object.freeze({
    id: "guild_charter",
    name: "商業特許状",
    emblem: "⚖",
    shortEffect: "経済必要資金-6",
    description: "経済勝利に必要な資金を -6 軽減する。",
    labelKey: "ability.guild_charter",
    category: "economy",
    effects: Object.freeze([
      { kind: "VictoryThresholdMod", target: "econTreasury", delta: -6, stackKey: "ability_guild_charter" } as const,
    ]),
  }),
  Object.freeze({
    id: "arcane_archive",
    name: "星環の古書院",
    emblem: "📜",
    shortEffect: "中世コスト-4",
    description: "中世技術の解禁コストを -4 軽減する。",
    labelKey: "ability.arcane_archive",
    category: "science",
    effects: Object.freeze([
      { kind: "VictoryThresholdMod", target: "finalTechCost", delta: -4, stackKey: "ability_arcane_archive" } as const,
    ]),
  }),
  Object.freeze({
    id: "field_logistics",
    name: "野戦兵站",
    emblem: "⚒",
    shortEffect: "施設建設費-1",
    description: "自勢力の施設建設費を -1 軽減する。",
    labelKey: "ability.field_logistics",
    category: "logistics",
    effects: Object.freeze([
      { kind: "ConnectedCostDiscount", target: "facility", discount: 1, stackKey: "ability_field_logistics" } as const,
    ]),
  }),
])

export const CIV_ABILITY_BY_ID: Readonly<Record<CivAbilityId, CivAbilityDefinition>> = Object.freeze(
  Object.fromEntries(CIV_ABILITIES.map((a) => [a.id, a])) as Record<CivAbilityId, CivAbilityDefinition>,
)

const VALID_ABILITY_ID_SET: ReadonlySet<string> = new Set(CIV_ABILITY_IDS)

export function isCivAbilityId(value: string): value is CivAbilityId {
  return VALID_ABILITY_ID_SET.has(value)
}

export function getCivAbility(id: CivAbilityId): CivAbilityDefinition {
  return CIV_ABILITY_BY_ID[id]
}

/** 装備する能力 ID 列を検証する（上限3・既知 ID・重複禁止）。違反は RangeError。 */
export function validatePlayerAbilities(abilities: readonly string[]): readonly CivAbilityId[] {
  if (!Array.isArray(abilities)) {
    throw new RangeError("文明能力は配列でなければならない")
  }
  if (abilities.length > MAX_EQUIPPED_ABILITIES) {
    throw new RangeError(`文明能力の装備上限 ${MAX_EQUIPPED_ABILITIES} を超えている: ${abilities.length}`)
  }
  const seen = new Set<CivAbilityId>()
  const out: CivAbilityId[] = []
  for (const id of abilities) {
    if (typeof id !== "string" || !isCivAbilityId(id)) {
      throw new RangeError(`未知の文明能力 ID: ${String(id)}`)
    }
    if (seen.has(id)) {
      throw new RangeError(`同じ文明能力は重複装備できない: ${id}`)
    }
    seen.add(id)
    out.push(id)
  }
  return Object.freeze(out)
}

// ---- ドロップ表（3群島＋互換アーカイブ × 4勝ち方） ----

export const DROP_ISLAND_IDS = Object.freeze([
  "astral_sanctuary",
  "ferro_cogs",
  "spore_veins",
  "classic_mediterranean",
] as const)
export type DropIslandId = (typeof DROP_ISLAND_IDS)[number]

export const DROP_VICTORY_REASONS = Object.freeze([
  "CapitalFall",
  "ScienceVictory",
  "EconomicVictory",
  "VpVictory",
] as const satisfies readonly VictoryReason[])
export type DropVictoryReason = (typeof DROP_VICTORY_REASONS)[number]

export function isDropVictoryReason(reason: string): reason is DropVictoryReason {
  return (DROP_VICTORY_REASONS as readonly string[]).includes(reason)
}

export function isDropIslandId(islandId: string): islandId is DropIslandId {
  return (DROP_ISLAND_IDS as readonly string[]).includes(islandId)
}

type WeightMap = Readonly<Record<CivAbilityId, number>>

/** 島ごとの基本重み（地形・世界観の偏り）。 */
const ISLAND_BASE_WEIGHTS: Readonly<Record<DropIslandId, WeightMap>> = Object.freeze({
  astral_sanctuary: Object.freeze({
    pioneer_march: 2,
    forest_breaker: 1,
    guild_charter: 3,
    arcane_archive: 4,
    field_logistics: 2,
  }),
  ferro_cogs: Object.freeze({
    pioneer_march: 2,
    forest_breaker: 2,
    guild_charter: 3,
    arcane_archive: 1,
    field_logistics: 4,
  }),
  spore_veins: Object.freeze({
    pioneer_march: 3,
    forest_breaker: 4,
    guild_charter: 1,
    arcane_archive: 2,
    field_logistics: 2,
  }),
  classic_mediterranean: Object.freeze({
    pioneer_march: 2,
    forest_breaker: 2,
    guild_charter: 2,
    arcane_archive: 2,
    field_logistics: 2,
  }),
})

/** 勝ち方ごとの追加重み。拡張勝ち（VP 判定）は汎用的・地味なもの（開拓の歩み・野戦兵站）へ寄せる。 */
const VICTORY_BONUS_WEIGHTS: Readonly<Record<DropVictoryReason, WeightMap>> = Object.freeze({
  CapitalFall: Object.freeze({
    pioneer_march: 1,
    forest_breaker: 4,
    guild_charter: 0,
    arcane_archive: 0,
    field_logistics: 1,
  }),
  ScienceVictory: Object.freeze({
    pioneer_march: 1,
    forest_breaker: 0,
    guild_charter: 0,
    arcane_archive: 4,
    field_logistics: 1,
  }),
  EconomicVictory: Object.freeze({
    pioneer_march: 1,
    forest_breaker: 0,
    guild_charter: 4,
    arcane_archive: 0,
    field_logistics: 1,
  }),
  VpVictory: Object.freeze({
    pioneer_march: 3,
    forest_breaker: 0,
    guild_charter: 1,
    arcane_archive: 0,
    field_logistics: 3,
  }),
})

function buildCombinedDropWeights(islandId: DropIslandId, victoryReason: DropVictoryReason): WeightMap {
  const base = ISLAND_BASE_WEIGHTS[islandId]
  const bonus = VICTORY_BONUS_WEIGHTS[victoryReason]
  return Object.freeze(
    Object.fromEntries(CIV_ABILITY_IDS.map((id) => [id, base[id] + bonus[id]])) as Record<CivAbilityId, number>,
  )
}

/** 3島（＋互換枠）× 4勝ち方のドロップ重み表。 */
export const ABILITY_DROP_TABLES: Readonly<Record<DropIslandId, Readonly<Record<DropVictoryReason, WeightMap>>>> = Object.freeze(
  Object.fromEntries(
    DROP_ISLAND_IDS.map((islandId) => [
      islandId,
      Object.freeze(
        Object.fromEntries(
          DROP_VICTORY_REASONS.map((reason) => [reason, buildCombinedDropWeights(islandId, reason)]),
        ) as Record<DropVictoryReason, WeightMap>,
      ),
    ]),
  ) as Record<DropIslandId, Readonly<Record<DropVictoryReason, WeightMap>>>,
)

export interface DropTableEntry {
  readonly abilityId: CivAbilityId
  readonly weight: number
  /** 0..100（小数1桁丸め）。 */
  readonly percent: number
}

/** 指定の島 × 勝ち方のドロップ表を配列で返す。 */
export function getDropTable(islandId: string, victoryReason: VictoryReason): readonly DropTableEntry[] {
  const resolvedIsland: DropIslandId = isDropIslandId(islandId) ? islandId : "classic_mediterranean"
  const resolvedReason: DropVictoryReason = isDropVictoryReason(victoryReason) ? victoryReason : "VpVictory"
  const weights = ABILITY_DROP_TABLES[resolvedIsland][resolvedReason]
  const total = CIV_ABILITY_IDS.reduce((sum, id) => sum + weights[id], 0)
  return Object.freeze(
    CIV_ABILITY_IDS.map((abilityId) => ({
      abilityId,
      weight: weights[abilityId],
      percent: total > 0 ? Math.round((weights[abilityId] / total) * 1000) / 10 : 0,
    })),
  )
}

/** 試合前（Step 1 / Step 2）に見せる「この島で落ちやすい能力」上位2件。 */
export function getIslandDropBiasSummary(islandId: string): readonly CivAbilityDefinition[] {
  const resolvedIsland: DropIslandId = isDropIslandId(islandId) ? islandId : "classic_mediterranean"
  const base = ISLAND_BASE_WEIGHTS[resolvedIsland]
  const maxWeight = Math.max(...CIV_ABILITY_IDS.map((id) => base[id]))
  if (CIV_ABILITY_IDS.every((id) => base[id] === maxWeight)) {
    return Object.freeze([])
  }
  return Object.freeze(
    [...CIV_ABILITY_IDS]
      .sort((a, b) => base[b] - base[a] || (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, 2)
      .map((id) => CIV_ABILITY_BY_ID[id]),
  )
}

export interface AbilityDropRecord {
  readonly abilityId: CivAbilityId
  readonly islandId: DropIslandId
  readonly victoryReason: DropVictoryReason
  readonly seed: number
}

/**
 * 決定論的に能力を1つ抽選する（nextRngUint32）。
 * 島 × 勝ち方の重み表に従い、同じ入力なら常に同じ結果を返す。
 */
export function rollAbilityDrop(islandId: string, victoryReason: VictoryReason, rngSeed: number): AbilityDropRecord {
  const resolvedIsland: DropIslandId = isDropIslandId(islandId) ? islandId : "classic_mediterranean"
  const resolvedReason: DropVictoryReason = isDropVictoryReason(victoryReason) ? victoryReason : "VpVictory"
  const weights = ABILITY_DROP_TABLES[resolvedIsland][resolvedReason]
  const total = CIV_ABILITY_IDS.reduce((sum, id) => sum + weights[id], 0)
  const draw = nextRngUint32(rngSeed >>> 0)
  let cursor = draw.value % total
  let picked: CivAbilityId = CIV_ABILITY_IDS[0]
  for (const id of CIV_ABILITY_IDS) {
    if (cursor < weights[id]) {
      picked = id
      break
    }
    cursor -= weights[id]
  }
  return Object.freeze({
    abilityId: picked,
    islandId: resolvedIsland,
    victoryReason: resolvedReason,
    seed: rngSeed >>> 0,
  })
}

// ---- 育てる文明・手持ち5・装備3・図鑑・共通プロフィール（#17 拡張対応 schemaVersion: 1） ----

export interface OwnedAbilityItem {
  readonly uid: string
  readonly abilityId: CivAbilityId
  readonly obtainedIslandId: DropIslandId
  readonly obtainedVictoryReason: DropVictoryReason
}

export interface AbilityCodexEntry {
  readonly discovered: boolean
  readonly obtainedCount: number
  readonly foundIslands: readonly DropIslandId[]
  readonly foundVictories: readonly DropVictoryReason[]
}

export interface CivilizationProgress {
  readonly name: string
  readonly nextItemSeq: number
  /** 装備中の手持ち UID（最大3、同一 abilityId の重複なし）。 */
  readonly equippedUids: readonly string[]
  /** 手持ち一覧（最大5）。 */
  readonly inventory: readonly OwnedAbilityItem[]
  /** 全5能力の図鑑。捨てた能力も記録に残る。 */
  readonly codex: Readonly<Record<CivAbilityId, AbilityCodexEntry>>
  readonly totalDrops: number
}

/** #17（実績とリーダーボード）と共有するための版番号つきルート構造。 */
export interface PlayerProfile {
  readonly schemaVersion: typeof PROFILE_SCHEMA_VERSION
  readonly civilization: CivilizationProgress
  /** 試合履歴・実績の記録（#17。schemaVersion 2 から）。 */
  readonly records: PlayerRecords
  /** 未知のトップレベルキーを壊さず保持するための領域。 */
  readonly extensions?: Readonly<Record<string, unknown>>
}

function emptyCodex(): Record<CivAbilityId, AbilityCodexEntry> {
  return Object.fromEntries(
    CIV_ABILITY_IDS.map((id) => [
      id,
      Object.freeze({
        discovered: false,
        obtainedCount: 0,
        foundIslands: Object.freeze([] as DropIslandId[]),
        foundVictories: Object.freeze([] as DropVictoryReason[]),
      }),
    ]),
  ) as Record<CivAbilityId, AbilityCodexEntry>
}

export function createEmptyPlayerProfile(name = DEFAULT_CIV_NAME): PlayerProfile {
  return Object.freeze({
    schemaVersion: PROFILE_SCHEMA_VERSION,
    civilization: Object.freeze({
      name: sanitizeCivName(name),
      nextItemSeq: 1,
      equippedUids: Object.freeze([] as string[]),
      inventory: Object.freeze([] as OwnedAbilityItem[]),
      codex: Object.freeze(emptyCodex()),
      totalDrops: 0,
    }),
    records: createEmptyPlayerRecords(),
  })
}

export function sanitizeCivName(name: string): string {
  const trimmed = name.trim().slice(0, MAX_CIV_NAME_LENGTH)
  return trimmed.length > 0 ? trimmed : DEFAULT_CIV_NAME
}

export function renameCivilization(profile: PlayerProfile, name: string): PlayerProfile {
  return Object.freeze({
    ...profile,
    civilization: Object.freeze({
      ...profile.civilization,
      name: sanitizeCivName(name),
    }),
  })
}

export function getEquippedAbilityIds(profile: PlayerProfile): readonly CivAbilityId[] {
  const byUid = new Map(profile.civilization.inventory.map((item) => [item.uid, item.abilityId]))
  const out: CivAbilityId[] = []
  const seen = new Set<CivAbilityId>()
  for (const uid of profile.civilization.equippedUids) {
    const abilityId = byUid.get(uid)
    if (abilityId !== undefined && !seen.has(abilityId) && out.length < MAX_EQUIPPED_ABILITIES) {
      seen.add(abilityId)
      out.push(abilityId)
    }
  }
  return Object.freeze(out)
}

export type DropRecordOutcome =
  | {
      readonly profile: PlayerProfile
      readonly status: "added"
      readonly item: OwnedAbilityItem
      readonly isNewToCodex: boolean
    }
  | {
      readonly profile: PlayerProfile
      readonly status: "overflow"
      readonly pendingItem: OwnedAbilityItem
      readonly isNewToCodex: boolean
    }

/**
 * 手持ち UID の連番として使える値か（M16-A01-m02）。安全整数の範囲内で、次の採番（+1）にも余裕がある正の整数だけを認める。
 */
export function isSafeItemSeq(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n < Number.MAX_SAFE_INTEGER
}

const itemUidOf = (seq: number): string => `ab_${seq}`

/** used に含まれない最小の正の連番（手持ちは最大5件なので必ず小さい値で見つかる）。 */
function smallestFreeSeq(used: ReadonlySet<string>): number {
  let n = 1
  while (used.has(itemUidOf(n))) n += 1
  return n
}

/**
 * ドロップをプロフィールへ記録する。
 * - 図鑑（discovered / obtainedCount / foundIslands / foundVictories）は手持ち満杯でも必ず即座に更新する。
 * - 手持ちが MAX_INVENTORY_ABILITIES 未満ならそのまま手持ちへ追加（status: "added"）。
 * - 満杯なら inventory は変更せず pendingItem を返す（status: "overflow"）。
 */
export function recordDropToProfile(profile: PlayerProfile, drop: AbilityDropRecord): DropRecordOutcome {
  const civ = profile.civilization
  const usedUids = new Set(civ.inventory.map((i) => i.uid))
  const seq = isSafeItemSeq(civ.nextItemSeq) && !usedUids.has(itemUidOf(civ.nextItemSeq)) ? civ.nextItemSeq : smallestFreeSeq(usedUids)
  const uid = itemUidOf(seq)
  const nextItemSeq = isSafeItemSeq(seq + 1) ? seq + 1 : smallestFreeSeq(new Set([...usedUids, uid]))
  const item: OwnedAbilityItem = Object.freeze({
    uid,
    abilityId: drop.abilityId,
    obtainedIslandId: drop.islandId,
    obtainedVictoryReason: drop.victoryReason,
  })
  const prevCodex = civ.codex[drop.abilityId]
  const isNewToCodex = !prevCodex.discovered
  const foundIslands = prevCodex.foundIslands.includes(drop.islandId)
    ? prevCodex.foundIslands
    : Object.freeze([...prevCodex.foundIslands, drop.islandId])
  const foundVictories = prevCodex.foundVictories.includes(drop.victoryReason)
    ? prevCodex.foundVictories
    : Object.freeze([...prevCodex.foundVictories, drop.victoryReason])
  const codex = Object.freeze({
    ...civ.codex,
    [drop.abilityId]: Object.freeze({
      discovered: true,
      obtainedCount: prevCodex.obtainedCount + 1,
      foundIslands,
      foundVictories,
    }),
  })
  if (civ.inventory.length < MAX_INVENTORY_ABILITIES) {
    const nextProfile: PlayerProfile = Object.freeze({
      ...profile,
      civilization: Object.freeze({
        ...civ,
        nextItemSeq,
        inventory: Object.freeze([...civ.inventory, item]),
        codex,
        totalDrops: civ.totalDrops + 1,
      }),
    })
    return { profile: nextProfile, status: "added", item, isNewToCodex }
  }
  const nextProfile: PlayerProfile = Object.freeze({
    ...profile,
    civilization: Object.freeze({
      ...civ,
      nextItemSeq,
      codex,
      totalDrops: civ.totalDrops + 1,
    }),
  })
  return { profile: nextProfile, status: "overflow", pendingItem: item, isNewToCodex }
}

/** 満杯時に新ドロップを捨てる（図鑑は記録済みのためそのまま確定）。 */
export function resolveOverflowDiscardNew(profile: PlayerProfile): PlayerProfile {
  return profile
}

/** 満杯時に手持ちの discardUid を捨て、pendingItem を受け取る（装備中なら装備からも外す）。 */
export function resolveOverflowReplaceItem(
  profile: PlayerProfile,
  discardUid: string,
  pendingItem: OwnedAbilityItem,
): PlayerProfile {
  const civ = profile.civilization
  if (!civ.inventory.some((item) => item.uid === discardUid)) return profile
  const inventory = Object.freeze([...civ.inventory.filter((item) => item.uid !== discardUid), pendingItem])
  const equippedUids = Object.freeze(civ.equippedUids.filter((uid) => uid !== discardUid))
  return Object.freeze({
    ...profile,
    civilization: Object.freeze({
      ...civ,
      inventory,
      equippedUids,
    }),
  })
}

export type ToggleEquipResult =
  | { readonly ok: true; readonly profile: PlayerProfile; readonly equipped: boolean }
  | { readonly ok: false; readonly profile: PlayerProfile; readonly reason: "NotOwned" | "MaxEquipped" | "DuplicateAbility" }

/** 手持ちの能力（uid）の装備／解除を切り替える。上限3・同一能力重複不可。 */
export function toggleEquipAbility(profile: PlayerProfile, uid: string): ToggleEquipResult {
  const civ = profile.civilization
  const target = civ.inventory.find((item) => item.uid === uid)
  if (target === undefined) return { ok: false, profile, reason: "NotOwned" }
  if (civ.equippedUids.includes(uid)) {
    return {
      ok: true,
      equipped: false,
      profile: Object.freeze({
        ...profile,
        civilization: Object.freeze({
          ...civ,
          equippedUids: Object.freeze(civ.equippedUids.filter((id) => id !== uid)),
        }),
      }),
    }
  }
  if (civ.equippedUids.length >= MAX_EQUIPPED_ABILITIES) {
    return { ok: false, profile, reason: "MaxEquipped" }
  }
  const equippedAbilityIds = getEquippedAbilityIds(profile)
  if (equippedAbilityIds.includes(target.abilityId)) {
    return { ok: false, profile, reason: "DuplicateAbility" }
  }
  return {
    ok: true,
    equipped: true,
    profile: Object.freeze({
      ...profile,
      civilization: Object.freeze({
        ...civ,
        equippedUids: Object.freeze([...civ.equippedUids, uid]),
      }),
    }),
  }
}

export function countDiscoveredCodex(profile: PlayerProfile): number {
  return CIV_ABILITY_IDS.filter((id) => profile.civilization.codex[id].discovered).length
}

// ---- 直列化・安全パース（schemaVersion: 1） ----

export function serializePlayerProfile(profile: PlayerProfile): string {
  const { extensions, ...rest } = profile
  const payload: Record<string, unknown> = {
    ...(extensions !== undefined ? extensions : {}),
    ...rest,
  }
  return JSON.stringify(payload)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * localStorage 等の JSON 文字列から PlayerProfile を安全に復元する。
 * 不正 JSON・未知バージョン・破損エントリは既定の白紙プロフィールへ安全に正規化する。
 * 未知のトップレベルキー（#17 が後から追加する領域等）は extensions として保持する。
 */
export function parsePlayerProfile(raw: string | null | undefined): PlayerProfile {
  if (typeof raw !== "string" || raw.trim() === "") return createEmptyPlayerProfile()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return createEmptyPlayerProfile()
  }
  // v1（records なし）は無損失で読み込み、records を空で補って v2 にする。未知の版（99 など）は白紙へ復旧する。
  if (!isPlainRecord(parsed) || (parsed["schemaVersion"] !== PROFILE_SCHEMA_VERSION && parsed["schemaVersion"] !== PROFILE_LEGACY_SCHEMA_VERSION)) {
    return createEmptyPlayerProfile()
  }
  const isLegacy = parsed["schemaVersion"] === PROFILE_LEGACY_SCHEMA_VERSION
  const rawCiv = parsed["civilization"]
  if (!isPlainRecord(rawCiv)) return createEmptyPlayerProfile()

  const name = typeof rawCiv["name"] === "string" ? sanitizeCivName(rawCiv["name"]) : DEFAULT_CIV_NAME
  const rawInv = Array.isArray(rawCiv["inventory"]) ? rawCiv["inventory"] : []
  const seenUids = new Set<string>()
  const inventory: OwnedAbilityItem[] = []
  let maxSeq = 0
  for (const entry of rawInv) {
    if (inventory.length >= MAX_INVENTORY_ABILITIES) break
    if (!isPlainRecord(entry)) continue
    const uid = entry["uid"]
    const abilityId = entry["abilityId"]
    const islandId = entry["obtainedIslandId"]
    const reason = entry["obtainedVictoryReason"]
    if (typeof uid !== "string" || uid.length === 0 || seenUids.has(uid)) continue
    if (typeof abilityId !== "string" || !isCivAbilityId(abilityId)) continue
    const resolvedIsland: DropIslandId = typeof islandId === "string" && isDropIslandId(islandId) ? islandId : "classic_mediterranean"
    const resolvedReason: DropVictoryReason = typeof reason === "string" && isDropVictoryReason(reason) ? reason : "VpVictory"
    seenUids.add(uid)
    inventory.push(Object.freeze({ uid, abilityId, obtainedIslandId: resolvedIsland, obtainedVictoryReason: resolvedReason }))
    const match = /^ab_(\d+)$/.exec(uid)
    // 数値部分が安全整数の範囲外（破損・超過）の UID は連番の基準にしない（その UID と同じ文字列は安全な連番からは作られない）。
    const seqOfUid = match === null ? Number.NaN : Number(match[1])
    if (isSafeItemSeq(seqOfUid)) maxSeq = Math.max(maxSeq, seqOfUid)
  }

  const byUid = new Map(inventory.map((i) => [i.uid, i.abilityId]))
  const rawEq = Array.isArray(rawCiv["equippedUids"]) ? rawCiv["equippedUids"] : []
  const equippedUids: string[] = []
  const equippedAbilityIds = new Set<CivAbilityId>()
  for (const uid of rawEq) {
    if (equippedUids.length >= MAX_EQUIPPED_ABILITIES) break
    if (typeof uid !== "string") continue
    const abilityId = byUid.get(uid)
    if (abilityId === undefined || equippedUids.includes(uid) || equippedAbilityIds.has(abilityId)) continue
    equippedUids.push(uid)
    equippedAbilityIds.add(abilityId)
  }

  const codex = emptyCodex()
  const rawCodex = isPlainRecord(rawCiv["codex"]) ? rawCiv["codex"] : {}
  for (const id of CIV_ABILITY_IDS) {
    const rawEntry = rawCodex[id]
    if (!isPlainRecord(rawEntry)) continue
    const obtainedCount =
      typeof rawEntry["obtainedCount"] === "number" && Number.isInteger(rawEntry["obtainedCount"]) && rawEntry["obtainedCount"] >= 0
        ? rawEntry["obtainedCount"]
        : 0
    const discovered = rawEntry["discovered"] === true || obtainedCount > 0
    const foundIslands = Array.isArray(rawEntry["foundIslands"])
      ? [...new Set(rawEntry["foundIslands"].filter((x): x is DropIslandId => typeof x === "string" && isDropIslandId(x)))]
      : []
    const foundVictories = Array.isArray(rawEntry["foundVictories"])
      ? [...new Set(rawEntry["foundVictories"].filter((x): x is DropVictoryReason => typeof x === "string" && isDropVictoryReason(x)))]
      : []
    codex[id] = Object.freeze({
      discovered,
      obtainedCount: discovered ? Math.max(1, obtainedCount) : 0,
      foundIslands: Object.freeze(foundIslands),
      foundVictories: Object.freeze(foundVictories),
    })
  }

  const rawSeq = rawCiv["nextItemSeq"]
  // M16-A01-m02: 破損・超過した連番は、既存 UID と衝突しない安全な正の連番へ復旧する。
  const nextItemSeq =
    isSafeItemSeq(rawSeq) && rawSeq > maxSeq ? rawSeq : isSafeItemSeq(maxSeq + 1) ? maxSeq + 1 : smallestFreeSeq(seenUids)
  const rawTotalDrops = rawCiv["totalDrops"]
  const totalDrops =
    typeof rawTotalDrops === "number" && Number.isInteger(rawTotalDrops) && rawTotalDrops >= 0
      ? rawTotalDrops
      : CIV_ABILITY_IDS.reduce((sum, id) => sum + codex[id].obtainedCount, 0)

  const extensions: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(parsed)) {
    if (k === "schemaVersion" || k === "civilization") continue
    if (k === "records" && !isLegacy) continue
    extensions[k] = v
  }
  return Object.freeze({
    schemaVersion: PROFILE_SCHEMA_VERSION,
    civilization: Object.freeze({
      name,
      nextItemSeq,
      equippedUids: Object.freeze(equippedUids),
      inventory: Object.freeze(inventory),
      codex: Object.freeze(codex),
      totalDrops,
    }),
    records: isLegacy ? createEmptyPlayerRecords() : parsePlayerRecords(parsed["records"]),
    ...(Object.keys(extensions).length > 0 ? { extensions: Object.freeze(extensions) } : {}),
  })
}
