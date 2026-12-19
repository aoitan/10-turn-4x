// M12: Web Audio API によるプロシージャル SE・古代地中海風ループ BGM・設定永続化アダプター。
// 外部音声ファイルは一切使わず、ブラウザ制約・非対応環境でも安全に無音フォールバックする。
import {
  DEFAULT_AUDIO_SETTINGS,
  parseAudioSettings,
  serializeAudioSettings,
} from "./effects.ts"
import type { AudioSettings, SoundCueId } from "./effects.ts"
import type { AudioPresetId } from "./flavors/index.ts"

export const AUDIO_STORAGE_KEY = "10turn4x.m12.audio.v1"

export interface AudioParamLike {
  value: number
  setValueAtTime(value: number, startTime: number): unknown
  exponentialRampToValueAtTime(value: number, endTime: number): unknown
  linearRampToValueAtTime(value: number, endTime: number): unknown
}

export interface AudioNodeLike {
  connect(destination: unknown): unknown
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType
  readonly frequency: AudioParamLike
  start(when?: number): void
  stop(when?: number): void
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike
}

export interface AudioContextLike {
  readonly state: "suspended" | "running" | "closed"
  readonly currentTime: number
  readonly destination: unknown
  resume?(): Promise<unknown>
  close?(): Promise<unknown>
  createOscillator(): OscillatorNodeLike
  createGain(): GainNodeLike
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface AudioEngine {
  /** 島の BGM/SE プリセットを切り替える（音階・音色・間隔）。再生中の BGM は新しいプリセットで鳴らし直す。 */
  setAudioPreset(preset: AudioPresetId): void
  getAudioPreset(): AudioPresetId
  unlock(): void
  getSettings(): AudioSettings
  updateSettings(patch: Partial<AudioSettings>): AudioSettings
  playCue(cue: SoundCueId): void
  playCues(cues: readonly SoundCueId[]): void
  setPageHidden(hidden: boolean): void
  dispose(): void
}

export interface CreateAudioEngineDeps {
  readonly createContext?: () => AudioContextLike | null
  readonly storage?: StorageLike | null
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof globalThis !== "undefined" && "localStorage" in globalThis
      ? (globalThis as unknown as { localStorage: StorageLike }).localStorage
      : null
  } catch {
    return null
  }
}

function defaultCreateContext(): AudioContextLike | null {
  try {
    if (typeof globalThis === "undefined") return null
    const g = globalThis as unknown as {
      AudioContext?: new () => AudioContextLike
      webkitAudioContext?: new () => AudioContextLike
    }
    const Ctor = g.AudioContext ?? g.webkitAudioContext
    return Ctor === undefined ? null : new Ctor()
  } catch {
    return null
  }
}

function loadSettings(storage: StorageLike | null): AudioSettings {
  if (storage === null) return DEFAULT_AUDIO_SETTINGS
  try {
    return parseAudioSettings(storage.getItem(AUDIO_STORAGE_KEY))
  } catch {
    return DEFAULT_AUDIO_SETTINGS
  }
}

function saveSettings(storage: StorageLike | null, settings: AudioSettings): void {
  if (storage === null) return
  try {
    storage.setItem(AUDIO_STORAGE_KEY, serializeAudioSettings(settings))
  } catch {
    // ストレージ制限やプライベートモードは無視する
  }
}

interface ToneStep {
  readonly freq: number
  readonly endFreq?: number
  readonly delay: number
  readonly duration: number
  readonly type: OscillatorType
  readonly gain: number
}

const CUE_RECIPES: Readonly<Record<SoundCueId, readonly ToneStep[]>> = {
  step: [{ freq: 196, endFreq: 146, delay: 0, duration: 0.06, type: "triangle", gain: 0.22 }],
  melee: [
    { freq: 150, endFreq: 68, delay: 0, duration: 0.14, type: "sawtooth", gain: 0.34 },
    { freq: 620, endFreq: 280, delay: 0.01, duration: 0.09, type: "triangle", gain: 0.22 },
  ],
  critical: [
    { freq: 170, endFreq: 55, delay: 0, duration: 0.18, type: "sawtooth", gain: 0.38 },
    { freq: 880, endFreq: 440, delay: 0.02, duration: 0.22, type: "square", gain: 0.2 },
    { freq: 1174.66, delay: 0.07, duration: 0.18, type: "triangle", gain: 0.24 },
  ],
  ranged: [
    { freq: 740, endFreq: 330, delay: 0, duration: 0.11, type: "sine", gain: 0.24 },
    { freq: 290, endFreq: 110, delay: 0.08, duration: 0.09, type: "triangle", gain: 0.26 },
  ],
  defeat: [
    { freq: 293.66, endFreq: 146.83, delay: 0, duration: 0.24, type: "sawtooth", gain: 0.26 },
    { freq: 110, endFreq: 58, delay: 0.1, duration: 0.22, type: "triangle", gain: 0.26 },
  ],
  capture: [
    { freq: 440, delay: 0, duration: 0.1, type: "triangle", gain: 0.24 },
    { freq: 587.33, delay: 0.07, duration: 0.14, type: "triangle", gain: 0.24 },
  ],
  build: [
    { freq: 220, endFreq: 175, delay: 0, duration: 0.09, type: "square", gain: 0.16 },
    { freq: 329.63, delay: 0.08, duration: 0.12, type: "triangle", gain: 0.22 },
  ],
  recruit: [
    { freq: 392, delay: 0, duration: 0.09, type: "triangle", gain: 0.22 },
    { freq: 523.25, delay: 0.08, duration: 0.15, type: "triangle", gain: 0.26 },
  ],
  ruins: [
    { freq: 523.25, delay: 0, duration: 0.14, type: "sine", gain: 0.24 },
    { freq: 659.25, delay: 0.09, duration: 0.14, type: "sine", gain: 0.24 },
    { freq: 783.99, delay: 0.18, duration: 0.2, type: "triangle", gain: 0.22 },
  ],
  tech: [
    { freq: 440, delay: 0, duration: 0.1, type: "sine", gain: 0.22 },
    { freq: 587.33, delay: 0.08, duration: 0.12, type: "sine", gain: 0.24 },
    { freq: 880, delay: 0.16, duration: 0.24, type: "triangle", gain: 0.22 },
  ],
  turn: [
    { freq: 329.63, delay: 0, duration: 0.09, type: "sine", gain: 0.16 },
    { freq: 440, delay: 0.06, duration: 0.13, type: "sine", gain: 0.18 },
  ],
  victory: [
    { freq: 293.66, delay: 0, duration: 0.14, type: "triangle", gain: 0.26 },
    { freq: 440, delay: 0.1, duration: 0.14, type: "triangle", gain: 0.26 },
    { freq: 587.33, delay: 0.2, duration: 0.16, type: "triangle", gain: 0.28 },
    { freq: 880, delay: 0.32, duration: 0.34, type: "sine", gain: 0.26 },
  ],
  draw: [
    { freq: 392, delay: 0, duration: 0.18, type: "sine", gain: 0.22 },
    { freq: 440, delay: 0.15, duration: 0.26, type: "sine", gain: 0.2 },
  ],
  reject: [{ freq: 185, endFreq: 145, delay: 0, duration: 0.1, type: "square", gain: 0.12 }],
}

/** 島ごとの BGM・SE の音づくり。mediterranean が従来の音（互換）。 */
interface PresetProfile {
  readonly bgmNotes: readonly number[]
  readonly bgmStepMs: number
  readonly bgmType: OscillatorType
  readonly bgmGain: number
  readonly bassHz: number
  readonly bassType: OscillatorType
  /** SE の周波数倍率。 */
  readonly pitchScale: number
  /** SE の波形差し替え（未指定の波形は元のまま）。 */
  readonly timbreMap: Readonly<Partial<Record<OscillatorType, OscillatorType>>>
}

const profile = (p: PresetProfile): PresetProfile => Object.freeze(p)

export const AUDIO_PRESET_PROFILES: Readonly<Record<AudioPresetId, PresetProfile>> = Object.freeze({
  // 古代地中海風 D ドリア旋法リラ・フレーズ（D4-F4-A4-C5-A4-G4-E4-D4）
  mediterranean: profile({
    bgmNotes: [293.66, 349.23, 440, 523.25, 440, 392, 329.63, 293.66],
    bgmStepMs: 650,
    bgmType: "triangle",
    bgmGain: 0.14,
    bassHz: 146.83,
    bassType: "sine",
    pitchScale: 1,
    timbreMap: {},
  }),
  // 白亜の星海: 高く澄んだリディア五音（G4-A4-D5-E5-G5-E5-D5-A4）。丸い正弦波でゆったり。
  astral: profile({
    bgmNotes: [392, 440, 587.33, 659.25, 783.99, 659.25, 587.33, 440],
    bgmStepMs: 820,
    bgmType: "sine",
    bgmGain: 0.13,
    bassHz: 196,
    bassType: "sine",
    pitchScale: 1.26,
    timbreMap: { sawtooth: "triangle", square: "sine" },
  }),
  // 黒煙の歯車: 低いハ短調の行進（C3-Eb3-A3-C4…）。矩形波・鋸歯波の無骨な音。
  ferro: profile({
    bgmNotes: [130.81, 155.56, 196, 261.63, 196, 174.61, 155.56, 130.81],
    bgmStepMs: 520,
    bgmType: "square",
    bgmGain: 0.07,
    bassHz: 65.41,
    bassType: "sawtooth",
    pitchScale: 0.75,
    timbreMap: { sine: "square", triangle: "sawtooth" },
  }),
  // 胞子回廊: 全音音階の揺らぐ旋律（C4-D4-E4-F#4-G#4-F#4-E4-D4）。柔らかな正弦波。
  spore: profile({
    bgmNotes: [261.63, 293.66, 329.63, 369.99, 415.3, 369.99, 329.63, 293.66],
    bgmStepMs: 720,
    bgmType: "sine",
    bgmGain: 0.15,
    bassHz: 130.81,
    bassType: "triangle",
    pitchScale: 1.12,
    timbreMap: { sawtooth: "sine", square: "triangle" },
  }),
})

/** プリセットを SE のステップへ適用する（mediterranean は恒等）。 */
function applyPreset(step: ToneStep, profile: PresetProfile): ToneStep {
  if (profile.pitchScale === 1 && Object.keys(profile.timbreMap).length === 0) return step
  return {
    ...step,
    freq: step.freq * profile.pitchScale,
    ...(step.endFreq === undefined ? {} : { endFreq: step.endFreq * profile.pitchScale }),
    type: profile.timbreMap[step.type] ?? step.type,
  }
}

export function createAudioEngine(deps: CreateAudioEngineDeps = {}): AudioEngine {
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage
  const createCtx = deps.createContext ?? defaultCreateContext

  let settings: AudioSettings = loadSettings(storage)
  let ctx: AudioContextLike | null = null
  let unlocked = false
  let pageHidden = false
  let bgmTimer: ReturnType<typeof setInterval> | null = null
  let bgmStepIndex = 0
  let disposed = false
  let preset: AudioPresetId = "mediterranean"

  function scheduleTone(step: ToneStep, masterVolume: number): void {
    if (ctx === null || ctx.state === "closed" || masterVolume <= 0) return
    try {
      const now = ctx.currentTime + step.delay
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = step.type
      osc.frequency.setValueAtTime(step.freq, now)
      if (step.endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, step.endFreq), now + step.duration)
      }
      const peak = Math.max(0.001, step.gain * masterVolume)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.linearRampToValueAtTime(peak, now + 0.008)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + step.duration)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + step.duration + 0.02)
    } catch {
      // ブラウザオーディオ制限時は安全に無視
    }
  }

  function stopBgm(): void {
    if (bgmTimer !== null) {
      clearInterval(bgmTimer)
      bgmTimer = null
    }
  }

  function playBgmBeat(): void {
    if (ctx === null || ctx.state !== "running" || settings.muted || !settings.bgmEnabled || settings.bgmVolume <= 0 || pageHidden) {
      return
    }
    const profile = AUDIO_PRESET_PROFILES[preset]
    const notes = profile.bgmNotes
    const freq = notes[bgmStepIndex % notes.length] ?? 293.66
    scheduleTone({ freq, delay: 0, duration: 0.42, type: profile.bgmType, gain: profile.bgmGain }, settings.bgmVolume)
    if (bgmStepIndex % 4 === 0) {
      scheduleTone({ freq: profile.bassHz, delay: 0, duration: 1.4, type: profile.bassType, gain: 0.1 }, settings.bgmVolume)
    }
    bgmStepIndex = (bgmStepIndex + 1) % notes.length
  }

  function syncBgm(): void {
    if (disposed || !unlocked || ctx === null || ctx.state === "closed" || settings.muted || !settings.bgmEnabled || settings.bgmVolume <= 0 || pageHidden) {
      stopBgm()
      return
    }
    if (bgmTimer !== null) return
    playBgmBeat()
    bgmTimer = setInterval(playBgmBeat, AUDIO_PRESET_PROFILES[preset].bgmStepMs)
  }

  function unlock(): void {
    if (disposed) return
    unlocked = true
    if (ctx === null) ctx = createCtx()
    if (ctx === null || ctx.state === "closed") return
    try {
      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        void Promise.resolve(ctx.resume()).then(() => syncBgm()).catch(() => {})
      } else {
        syncBgm()
      }
    } catch {
      // 自動再生制限エラーは無視
    }
  }

  function playCue(cue: SoundCueId): void {
    if (disposed || !unlocked || ctx === null || settings.muted || settings.seVolume <= 0 || pageHidden) return
    const recipe = CUE_RECIPES[cue]
    const profile = AUDIO_PRESET_PROFILES[preset]
    for (const step of recipe) scheduleTone(applyPreset(step, profile), settings.seVolume)
  }

  function playCues(cues: readonly SoundCueId[]): void {
    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i]
      if (cue !== undefined) playCue(cue)
    }
  }

  function updateSettings(patch: Partial<AudioSettings>): AudioSettings {
    settings = parseAudioSettings(serializeAudioSettings({ ...settings, ...patch }))
    saveSettings(storage, settings)
    syncBgm()
    return settings
  }

  function setAudioPreset(next: AudioPresetId): void {
    if (next === preset || !Object.hasOwn(AUDIO_PRESET_PROFILES, next)) return
    preset = next
    bgmStepIndex = 0
    // 再生中の BGM は新しい音階・間隔で鳴らし直す。
    stopBgm()
    syncBgm()
  }

  function setPageHidden(hidden: boolean): void {
    pageHidden = hidden
    syncBgm()
  }

  function dispose(): void {
    disposed = true
    stopBgm()
    if (ctx !== null && ctx.state !== "closed" && typeof ctx.close === "function") {
      try {
        void Promise.resolve(ctx.close()).catch(() => {})
      } catch {
        // 無視
      }
    }
    ctx = null
  }

  return {
    setAudioPreset,
    getAudioPreset: () => preset,
    unlock,
    getSettings: () => settings,
    updateSettings,
    playCue,
    playCues,
    setPageHidden,
    dispose,
  }
}
