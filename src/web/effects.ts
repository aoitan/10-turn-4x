// M12: GameEvent[] から視覚演出キュー・音声キュー・AIテンポ・設定シリアライズを算出する純粋モジュール。
// DOM・ブラウザAPI・時刻・乱数には一切依存しない。
import type { GameEvent } from "../core/events.ts"
import type { FacilityType, PlayerId, TechId, TileId, UnitId, VictoryReason, Winner } from "../core/types.ts"

export const EFFECT_SPEEDS = ["normal", "fast", "skip"] as const
export type EffectSpeed = (typeof EFFECT_SPEEDS)[number]

/** 1回の更新で同時に出す演出DOM数の上限（連続AI行動時の負荷・重なり防止）。 */
export const MAX_CONCURRENT_CUES = 16

export type FxCue =
  | { readonly kind: "step-trail"; readonly from: TileId; readonly to: TileId; readonly owner: PlayerId; readonly unitId: UnitId }
  | { readonly kind: "melee-clash"; readonly tileId: TileId; readonly damage: number; readonly counterDamage: number; readonly isCritical: boolean }
  | { readonly kind: "ranged-arrow"; readonly fromTile: TileId; readonly targetTile: TileId; readonly damage: number; readonly counterDamage: number }
  | { readonly kind: "unit-defeat"; readonly tileId: TileId; readonly owner: PlayerId }
  | { readonly kind: "tile-capture"; readonly tileId: TileId; readonly player: PlayerId; readonly captured: boolean }
  | { readonly kind: "facility-build"; readonly tileId: TileId; readonly facility: FacilityType; readonly player: PlayerId }
  | { readonly kind: "unit-recruit"; readonly tileId: TileId; readonly player: PlayerId; readonly unitId: UnitId }
  | { readonly kind: "ruins-discover"; readonly tileId: TileId; readonly player: PlayerId }
  | { readonly kind: "tile-float"; readonly tileId: TileId; readonly text: string; readonly tone: "gold" | "science" | "heal" | "road" }
  | { readonly kind: "tech-banner"; readonly player: PlayerId; readonly tech: TechId; readonly spread: boolean }
  | { readonly kind: "turn-banner"; readonly turn: number; readonly player: PlayerId }
  | { readonly kind: "victory-banner"; readonly winner: Winner; readonly reason: VictoryReason }

export type SoundCueId =
  | "step"
  | "melee"
  | "critical"
  | "ranged"
  | "defeat"
  | "capture"
  | "build"
  | "recruit"
  | "ruins"
  | "tech"
  | "turn"
  | "victory"
  | "draw"
  | "reject"

export interface AudioSettings {
  readonly muted: boolean
  readonly bgmEnabled: boolean
  readonly seVolume: number
  readonly bgmVolume: number
  readonly effectSpeed: EffectSpeed
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = Object.freeze({
  muted: false,
  bgmEnabled: true,
  seVolume: 0.7,
  bgmVolume: 0.35,
  effectSpeed: "normal",
})

export function getAiStepDelayMs(speed: EffectSpeed, reducedMotion: boolean): number {
  if (speed === "skip") return 60
  if (speed === "fast") return 180
  return reducedMotion ? 220 : 420
}

export function getEffectDurationScale(speed: EffectSpeed, reducedMotion: boolean): number {
  if (speed === "skip") return 0
  if (reducedMotion) return 0.5
  return speed === "fast" ? 0.55 : 1
}

const FX_PRIORITY: Readonly<Record<FxCue["kind"], number>> = {
  "victory-banner": 100,
  "tech-banner": 90,
  "turn-banner": 85,
  "melee-clash": 80,
  "unit-defeat": 75,
  "ranged-arrow": 70,
  "ruins-discover": 65,
  "facility-build": 60,
  "unit-recruit": 55,
  "tile-float": 40,
  "tile-capture": 30,
  "step-trail": 20,
}

const MOTION_HEAVY_KINDS: ReadonlySet<FxCue["kind"]> = new Set(["step-trail", "ranged-arrow"])

function eventToCues(event: GameEvent): readonly FxCue[] {
  switch (event.kind) {
    case "UnitStepped":
      return [{ kind: "step-trail", from: event.from, to: event.to, owner: event.owner, unitId: event.unitId }]
    case "MeleeCombatResolved":
      return [
        {
          kind: "melee-clash",
          tileId: event.targetTile,
          damage: event.attackerDamageDealt,
          counterDamage: event.defenderCounterDamage,
          isCritical: event.isCritical === true,
        },
      ]
    case "RangedCombatResolved":
      return [
        {
          kind: "ranged-arrow",
          fromTile: event.fromTile,
          targetTile: event.targetTile,
          damage: event.attackerDamageDealt,
          counterDamage: event.defenderCounterDamage,
        },
        {
          kind: "melee-clash",
          tileId: event.targetTile,
          damage: event.attackerDamageDealt,
          counterDamage: event.defenderCounterDamage,
          isCritical: false,
        },
      ]
    case "UnitDefeated":
      return [{ kind: "unit-defeat", tileId: event.atTile, owner: event.owner }]
    case "TilesCapturedAtTurnEnd":
      return [{ kind: "tile-capture", tileId: event.tileId, player: event.player, captured: event.captured }]
    case "FacilityBuilt":
      return [{ kind: "facility-build", tileId: event.tileId, facility: event.facility, player: event.player }]
    case "UnitRecruited":
      return [{ kind: "unit-recruit", tileId: event.tileId, player: event.player, unitId: event.unitId }]
    case "RuinsExplored":
      return [{ kind: "ruins-discover", tileId: event.tileId, player: event.player }]
    case "RuinsRewardOffered":
      return [{ kind: "ruins-discover", tileId: event.tileId, player: event.player }]
    case "RoadBuilt":
      return [{ kind: "tile-float", tileId: event.tileId, text: "道+", tone: "road" }]
    case "UnitAutoHealed":
      return [{ kind: "tile-float", tileId: event.tileId, text: `+${event.amount}HP`, tone: "heal" }]
    case "FirstArrivalIncomeGranted": {
      const parts: string[] = []
      if (event.amount > 0) parts.push(`+${event.amount}金`)
      if ((event.scienceAmount ?? 0) > 0) parts.push(`+${event.scienceAmount}科`)
      return parts.length === 0 ? [] : [{ kind: "tile-float", tileId: event.tileId, text: parts.join(" "), tone: event.amount > 0 ? "gold" : "science" }]
    }
    case "TechUnlocked":
      return [{ kind: "tech-banner", player: event.player, tech: event.tech, spread: false }]
    case "TechSpread":
      return [{ kind: "tech-banner", player: event.player, tech: event.tech, spread: true }]
    case "TurnAdvanced":
      return [{ kind: "turn-banner", turn: event.nextTurn, player: event.nextPlayer }]
    case "GameEnded":
      return [{ kind: "victory-banner", winner: event.winner, reason: event.victoryReason }]
    case "PlayerTurnEnded":
    case "StableProductionCollected":
    case "FacilityDestroyed":
    case "RecruitMisfired":
    case "AdditionalResearchCompleted":
    case "ObjectiveOffered":
    case "ObjectiveChosen":
    case "ObjectiveCompleted":
      return []
  }
}

/** GameEvent[] を視認可能で重なりにくい上限件数の演出キュー列へ変換する。 */
export function planVisualEffects(events: readonly GameEvent[], opts: { readonly speed: EffectSpeed; readonly reducedMotion: boolean }): readonly FxCue[] {
  if (opts.speed === "skip") return []
  const raw = events.flatMap(eventToCues)
  const filtered = opts.reducedMotion ? raw.filter((cue) => !MOTION_HEAVY_KINDS.has(cue.kind)) : raw
  if (filtered.length <= MAX_CONCURRENT_CUES) return filtered
  const indexed = filtered.map((cue, index) => ({ cue, index, priority: FX_PRIORITY[cue.kind] }))
  const top = [...indexed]
    .sort((a, b) => b.priority - a.priority || a.index - b.index)
    .slice(0, MAX_CONCURRENT_CUES)
    .sort((a, b) => a.index - b.index)
  return top.map((item) => item.cue)
}

const SOUND_PRIORITY: Readonly<Record<SoundCueId, number>> = {
  victory: 100,
  draw: 98,
  critical: 90,
  defeat: 85,
  tech: 80,
  ruins: 75,
  melee: 70,
  ranged: 68,
  build: 60,
  recruit: 58,
  turn: 50,
  capture: 40,
  step: 25,
  reject: 10,
}

function eventToSound(event: GameEvent): SoundCueId | null {
  switch (event.kind) {
    case "GameEnded":
      return event.winner === "Draw" ? "draw" : "victory"
    case "MeleeCombatResolved":
      return event.isCritical === true ? "critical" : "melee"
    case "RangedCombatResolved":
      return "ranged"
    case "UnitDefeated":
      return "defeat"
    case "TechUnlocked":
    case "TechSpread":
      return "tech"
    case "RuinsExplored":
    case "RuinsRewardOffered":
      return "ruins"
    case "FacilityBuilt":
      return "build"
    case "UnitRecruited":
      return "recruit"
    case "TurnAdvanced":
      return "turn"
    case "TilesCapturedAtTurnEnd":
      return event.captured ? "capture" : null
    case "UnitStepped":
      return "step"
    case "AdditionalResearchCompleted":
    case "ObjectiveCompleted":
      return "tech"
    case "RecruitMisfired":
    case "FirstArrivalIncomeGranted":
      return "capture"
    case "RoadBuilt":
    case "UnitAutoHealed":
    case "PlayerTurnEnded":
    case "StableProductionCollected":
    case "FacilityDestroyed":
    case "ObjectiveOffered":
    case "ObjectiveChosen":
      return null
  }
}

/** 1回の更新で鳴らす SE を重複排除し、重要度順で最大3音に絞る。 */
export function planSoundCues(events: readonly GameEvent[]): readonly SoundCueId[] {
  const unique = new Set<SoundCueId>()
  for (const event of events) {
    const sound = eventToSound(event)
    if (sound !== null) unique.add(sound)
  }
  return [...unique].sort((a, b) => SOUND_PRIORITY[b] - SOUND_PRIORITY[a]).slice(0, 3)
}

function clampUnitVolume(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  return Math.max(0, Math.min(1, Math.round(value * 100) / 100))
}

function isEffectSpeed(value: unknown): value is EffectSpeed {
  return typeof value === "string" && (EFFECT_SPEEDS as readonly string[]).includes(value)
}

export function parseAudioSettings(raw: string | null): AudioSettings {
  if (raw === null || raw.trim() === "") return DEFAULT_AUDIO_SETTINGS
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_AUDIO_SETTINGS
    const rec = parsed as Record<string, unknown>
    return {
      muted: typeof rec.muted === "boolean" ? rec.muted : DEFAULT_AUDIO_SETTINGS.muted,
      bgmEnabled: typeof rec.bgmEnabled === "boolean" ? rec.bgmEnabled : DEFAULT_AUDIO_SETTINGS.bgmEnabled,
      seVolume: clampUnitVolume(rec.seVolume, DEFAULT_AUDIO_SETTINGS.seVolume),
      bgmVolume: clampUnitVolume(rec.bgmVolume, DEFAULT_AUDIO_SETTINGS.bgmVolume),
      effectSpeed: isEffectSpeed(rec.effectSpeed) ? rec.effectSpeed : DEFAULT_AUDIO_SETTINGS.effectSpeed,
    }
  } catch {
    return DEFAULT_AUDIO_SETTINGS
  }
}

export function serializeAudioSettings(settings: AudioSettings): string {
  const normalized: AudioSettings = {
    muted: Boolean(settings.muted),
    bgmEnabled: Boolean(settings.bgmEnabled),
    seVolume: clampUnitVolume(settings.seVolume, DEFAULT_AUDIO_SETTINGS.seVolume),
    bgmVolume: clampUnitVolume(settings.bgmVolume, DEFAULT_AUDIO_SETTINGS.bgmVolume),
    effectSpeed: isEffectSpeed(settings.effectSpeed) ? settings.effectSpeed : DEFAULT_AUDIO_SETTINGS.effectSpeed,
  }
  return JSON.stringify(normalized)
}
