// Issue #6: ビルド共有文字列（src/core/build-code.ts）の往復一致と拒否。
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { BUILD_VICTORY_GOALS, buildCodeChecksum, decodeBuildCode, encodeBuildCode } from "../../src/core/build-code.ts"
import type { SharedBuild } from "../../src/core/build-code.ts"
import { CIV_ABILITY_IDS } from "../../src/core/civ-abilities.ts"
import type { CivAbilityId } from "../../src/core/civ-abilities.ts"
import { ISLAND_IDS } from "../../src/core/islands/index.ts"

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-"

const buildArb: fc.Arbitrary<SharedBuild> = fc.record({
  islandId: fc.constantFrom(...ISLAND_IDS),
  victoryGoal: fc.constantFrom(...BUILD_VICTORY_GOALS),
  abilities: fc.uniqueArray(fc.constantFrom(...CIV_ABILITY_IDS), { maxLength: 3 }),
})

/** すべての有効なビルド（4島 × 5勝ち方 × 能力 0〜3 の組 26 通り = 520）。 */
function allBuilds(): SharedBuild[] {
  const sets: CivAbilityId[][] = [[]]
  const ids = [...CIV_ABILITY_IDS]
  for (let i = 0; i < ids.length; i++) {
    sets.push([ids[i]!])
    for (let j = i + 1; j < ids.length; j++) {
      sets.push([ids[i]!, ids[j]!])
      for (let k = j + 1; k < ids.length; k++) sets.push([ids[i]!, ids[j]!, ids[k]!])
    }
  }
  return ISLAND_IDS.flatMap((islandId) => BUILD_VICTORY_GOALS.flatMap((victoryGoal) => sets.map((abilities) => ({ islandId, victoryGoal, abilities }))))
}

const withChecksum = (payload: string): string => `${payload}-${buildCodeChecksum(payload)}`

describe("ビルド共有文字列（Issue #6）", () => {
  it("formatExampleTest: 形式は 10X1-島-勝ち方-能力-チェック。能力は正規順、0 個は 0", () => {
    expect(encodeBuildCode({ islandId: "astral_sanctuary", victoryGoal: "CapitalFall", abilities: ["guild_charter", "pioneer_march"] })).toBe("10X1-A-K-PG-I")
    const none = encodeBuildCode({ islandId: "spore_veins", victoryGoal: "None", abilities: [] })
    expect(none).toMatch(/^10X1-S-N-0-[0-9A-Z]$/)
    expect(encodeBuildCode({ islandId: "ferro_cogs", victoryGoal: "ScienceVictory", abilities: ["field_logistics", "arcane_archive", "forest_breaker"] })).toMatch(
      /^10X1-F-S-FAL-[0-9A-Z]$/,
    )
    expect(encodeBuildCode({ islandId: "classic_mediterranean", victoryGoal: "VpVictory", abilities: [] })).toMatch(/^10X1-C-V-0-/)
  })

  it("roundTripPropertyTest: 任意のビルドで decode(encode(b)) は正規順のビルドに一致する", () => {
    fc.assert(
      fc.property(buildArb, (build) => {
        const code = encodeBuildCode(build)
        expect(code).toMatch(/^[0-9A-Z-]+$/)
        expect(code.length).toBeLessThanOrEqual(14)
        const decoded = decodeBuildCode(code)
        expect(decoded.ok).toBe(true)
        if (!decoded.ok) return
        expect(decoded.build.islandId).toBe(build.islandId)
        expect(decoded.build.victoryGoal).toBe(build.victoryGoal)
        expect(decoded.build.abilities).toEqual(CIV_ABILITY_IDS.filter((id) => build.abilities.includes(id)))
        expect(encodeBuildCode(decoded.build)).toBe(code)
      }),
    )
  })

  it("normalizeInputTest: 前後の空白を除き、小文字は大文字として読む", () => {
    fc.assert(
      fc.property(buildArb, fc.constantFrom("", " ", "  \t", "\n"), fc.constantFrom("", " ", "\n "), (build, pre, post) => {
        const code = encodeBuildCode(build)
        const decoded = decodeBuildCode(`${pre}${code.toLowerCase()}${post}`)
        expect(decoded.ok && encodeBuildCode(decoded.build)).toBe(code)
      }),
    )
  })

  it("singleCharEditPropertyTest: 1 文字の書き換えはすべて拒否される（fast-check）", () => {
    fc.assert(
      fc.property(buildArb, fc.nat(), fc.constantFrom(...ALPHABET), (build, rawPos, ch) => {
        const code = encodeBuildCode(build)
        const pos = rawPos % code.length
        fc.pre(code[pos] !== ch)
        const mutated = `${code.slice(0, pos)}${ch}${code.slice(pos + 1)}`
        expect(decodeBuildCode(mutated).ok).toBe(false)
      }),
    )
  })

  it("singleCharEditExhaustiveTest: 有効な 520 ビルドの 1 文字の書き換え（0-9A-Z- の全置換）を総当たりで 1 件も見逃さない", () => {
    const builds = allBuilds()
    expect(builds).toHaveLength(520)
    const codes = new Set(builds.map(encodeBuildCode))
    expect(codes.size).toBe(520)
    let missed = 0
    for (const code of codes) {
      for (let pos = 0; pos < code.length; pos++) {
        for (const ch of ALPHABET) {
          if (ch === code[pos]) continue
          if (decodeBuildCode(`${code.slice(0, pos)}${ch}${code.slice(pos + 1)}`).ok) missed++
        }
      }
    }
    expect(missed).toBe(0)
  })

  it("invalidCharTest: 英数字と - 以外の文字は理由つきで拒否する", () => {
    for (const bad of ["10X1-A-K-P_-I", "10X1-A-K-PG-I!", "10X1 A K PG I", "１0X1-A-K-PG-I", "10X1-A-K-PG-I\u0000"]) {
      const r = decodeBuildCode(bad)
      expect(r.ok, bad).toBe(false)
      if (!r.ok) expect(r.reason).toMatch(/文字/)
    }
    expect(decodeBuildCode("").ok).toBe(false)
    expect(decodeBuildCode("   ").ok).toBe(false)
  })

  it("nonAsciiTest: toUpperCase で ASCII に畳まれる非 ASCII 文字（ドットなし ı）は拒否する", () => {
    expect(decodeBuildCode("10X1-A-K-PG-ı").ok).toBe(false)
    expect(decodeBuildCode("10X1-A-K-PG-ſ").ok).toBe(false)
  })

  it("prototypeKeyTest: constructor・__proto__・toString などの継承プロパティは黙って無視せず例外で拒否する", () => {
    const base = { islandId: "astral_sanctuary", victoryGoal: "None" } as const
    for (const key of ["constructor", "__proto__", "toString"]) {
      expect(() => encodeBuildCode({ ...base, abilities: [key as never] })).toThrow(RangeError)
    }
    expect(() => encodeBuildCode({ islandId: "constructor" as never, victoryGoal: "None", abilities: [] })).toThrow(RangeError)
    expect(() => encodeBuildCode({ islandId: "astral_sanctuary", victoryGoal: "toString" as never, abilities: [] })).toThrow(RangeError)
  })

  it("duplicateAbilityTest: 能力の重複は（チェック文字が合っていても）拒否する", () => {
    const r = decodeBuildCode(withChecksum("10X1-A-K-PP"))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/重複/)
    expect(() => encodeBuildCode({ islandId: "astral_sanctuary", victoryGoal: "None", abilities: ["pioneer_march", "pioneer_march"] })).toThrow(RangeError)
  })

  it("overLimitTest: 能力 4 個以上は拒否する", () => {
    for (const payload of ["10X1-A-K-PFGA", "10X1-S-N-PFGAL"]) {
      const r = decodeBuildCode(withChecksum(payload))
      expect(r.ok, payload).toBe(false)
      if (!r.ok) expect(r.reason).toMatch(/3 個まで/)
    }
    expect(() =>
      encodeBuildCode({ islandId: "astral_sanctuary", victoryGoal: "None", abilities: ["pioneer_march", "forest_breaker", "guild_charter", "arcane_archive"] }),
    ).toThrow(RangeError)
  })

  it("nonCanonicalOrderTest: 正規順でない並び（同じビルドの別表記）は拒否する", () => {
    const r = decodeBuildCode(withChecksum("10X1-A-K-GP"))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/正規順/)
  })

  it("oldVersionTest: 旧版 10X0 は明示エラーで拒否する", () => {
    const r = decodeBuildCode(withChecksum("10X0-A-K-PG"))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/旧版/)
  })

  it("unknownVersionTest: 未知の版（10X9・10X2・10X01）は明示エラーで拒否する", () => {
    for (const head of ["10X9", "10X2", "10X01", "10X12"]) {
      const r = decodeBuildCode(withChecksum(`${head}-A-K-PG`))
      expect(r.ok, head).toBe(false)
      if (!r.ok) expect(r.reason, head).toMatch(/未知の版/)
    }
  })

  it("structureErrorTest: 接頭辞・区切りの数・未知の島/勝ち方/能力コード・空の能力欄を拒否する", () => {
    const cases: [string, RegExp][] = [
      ["11X1-A-K-PG-I", /10X/],
      ["10X1-A-K-PG", /区切り/],
      ["10X1-A-K-PG-I-I", /区切り/],
      [withChecksum("10X1-Z-K-PG"), /島/],
      [withChecksum("10X1-A-D-PG"), /勝ち方/],
      [withChecksum("10X1-A-K-PQ"), /能力コード/],
      [withChecksum("10X1-A-K-"), /空/],
      ["10X1-A-K-PG-II", /チェック/],
    ]
    for (const [code, reason] of cases) {
      const r = decodeBuildCode(code)
      expect(r.ok, code).toBe(false)
      if (!r.ok) expect(r.reason, code).toMatch(reason)
    }
  })

  it("victoryGoalStoredOnlyTest: 勝ち方は格納するだけ（Draw は持てない）", () => {
    expect(BUILD_VICTORY_GOALS).toEqual(["CapitalFall", "ScienceVictory", "EconomicVictory", "VpVictory", "None"])
    expect(() => encodeBuildCode({ islandId: "astral_sanctuary", victoryGoal: "Draw" as never, abilities: [] })).toThrow(RangeError)
  })
})
