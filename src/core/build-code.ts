// Issue #6「他人の文明」: ビルド（島・狙う勝ち方・装備能力 0〜3）の共有文字列（M17-D05）。
//
// 形式（ASCII・大文字・区切りは "-"）: 10X<版>-<島>-<勝ち方>-<能力>-<チェックサム>
//   例: 10X1-A-K-PG-I（星冠の白亜神域・首都陥落狙い・開拓の歩み＋ギルド憲章）
//   - 版: 現行は 1 だけ。旧版 0 と未知の版は明示エラーで弾く。
//   - 島: A=astral_sanctuary, F=ferro_cogs, S=spore_veins, C=classic_mediterranean
//   - 勝ち方（格納のみ。試合のルールには使わない）: K=CapitalFall, S=ScienceVictory, E=EconomicVictory, V=VpVictory, N=None
//   - 能力: P=pioneer_march, F=forest_breaker, G=guild_charter, A=arcane_archive, L=field_logistics を CIV_ABILITY_IDS の順（正規順）に
//     並べる。0 個なら "0"。重複・4 個以上・正規順でない並びは弾く（同じビルドの文字列を 1 通りに保つ）。
//   - チェックサム: チェックサムより前（"10X1-A-K-PG"）の各文字を 0-9A-Z- の順位 v（0〜36）に直し、位置の重み (i+1) を掛けて
//     足した値を素数 31 で割った余りの base36 1 文字（0〜U）。FNV-1a を 36 で割る案は、有効なビルドどうしの 1 文字の書き換えを
//     520 通り中 98 件見逃した（同じチェック文字になる）ため採らなかった。素数 31 の重み付き和なら、1 文字の書き換えで
//     見逃すのは順位の差がちょうど 31 のとき（0↔V など）だけで、各欄の有効な文字どうしにその組はない。隣り合う文字の入れ替えも同様。
//     有効なビルドどうしの 1 文字の書き換えをすべて検出できることは tests/unit/core-build-code.test.ts で総当たり確認している。
// 読み込みは前後の空白を除き、小文字を大文字にそろえてから検査する。
// 純粋モジュール: DOM・IO・時刻・乱数・通信に依存しない。
import { CIV_ABILITY_IDS, MAX_EQUIPPED_ABILITIES } from "./civ-abilities.ts"
import type { CivAbilityId } from "./civ-abilities.ts"
import type { IslandId } from "./islands/index.ts"
import type { VictoryReason } from "./types.ts"

export const BUILD_CODE_PREFIX = "10X"
export const BUILD_CODE_VERSION = 1

/** 共有文字列で狙う勝ち方として持てる値（Draw は持たない）。 */
export const BUILD_VICTORY_GOALS = Object.freeze(["CapitalFall", "ScienceVictory", "EconomicVictory", "VpVictory", "None"] as const)
export type BuildVictoryGoal = (typeof BUILD_VICTORY_GOALS)[number] & VictoryReason

export interface SharedBuild {
  readonly islandId: IslandId
  /** 狙う勝ち方（表示・記録用。試合のルール・AI には渡さない）。 */
  readonly victoryGoal: BuildVictoryGoal
  /** 装備能力（0〜3、重複なし、CIV_ABILITY_IDS の順）。 */
  readonly abilities: readonly CivAbilityId[]
}

export type BuildCodeDecodeResult =
  | { readonly ok: true; readonly build: SharedBuild }
  | { readonly ok: false; readonly reason: string }

const ISLAND_CODE: Readonly<Record<IslandId, string>> = Object.freeze({
  astral_sanctuary: "A",
  ferro_cogs: "F",
  spore_veins: "S",
  classic_mediterranean: "C",
})
const GOAL_CODE: Readonly<Record<BuildVictoryGoal, string>> = Object.freeze({
  CapitalFall: "K",
  ScienceVictory: "S",
  EconomicVictory: "E",
  VpVictory: "V",
  None: "N",
})
const ABILITY_CODE: Readonly<Record<CivAbilityId, string>> = Object.freeze({
  pioneer_march: "P",
  forest_breaker: "F",
  guild_charter: "G",
  arcane_archive: "A",
  field_logistics: "L",
})
const EMPTY_ABILITIES_CODE = "0"

const invert = <K extends string>(table: Readonly<Record<K, string>>): ReadonlyMap<string, K> =>
  new Map((Object.entries(table) as [K, string][]).map(([key, code]) => [code, key]))
const ISLAND_BY_CODE = invert(ISLAND_CODE)
const GOAL_BY_CODE = invert(GOAL_CODE)
const ABILITY_BY_CODE = invert(ABILITY_CODE)

const CHECKSUM_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-"
const CHECKSUM_MODULUS = 31

/** チェックサム 1 文字（payload は "10X1-A-K-PG" のようにチェックサムを除いた大文字の部分）。 */
export function buildCodeChecksum(payload: string): string {
  let sum = 0
  for (let i = 0; i < payload.length; i++) {
    const v = CHECKSUM_ALPHABET.indexOf(payload[i] ?? "")
    if (v < 0) throw new RangeError(`チェックサムに使えない文字: ${payload[i]}`)
    sum = (sum + (i + 1) * v) % CHECKSUM_MODULUS
  }
  return sum.toString(36).toUpperCase()
}

/** 自前のキーだけを引く（constructor・__proto__・toString などの継承プロパティは未知として扱う）。 */
function own<K extends string>(table: Readonly<Record<K, string>>, key: unknown): string | undefined {
  return typeof key === "string" && Object.hasOwn(table, key) ? table[key as K] : undefined
}

function canonicalAbilities(abilities: readonly CivAbilityId[]): readonly CivAbilityId[] {
  return CIV_ABILITY_IDS.filter((id) => abilities.includes(id))
}

/** ビルドを共有文字列にする。能力は正規順へ並べ替える。不正なビルド（未知の島・勝ち方・能力、重複、上限超過）は RangeError。 */
export function encodeBuildCode(build: SharedBuild): string {
  const island = own(ISLAND_CODE, build.islandId)
  if (island === undefined) throw new RangeError(`未知の島: ${String(build.islandId)}`)
  const goal = own(GOAL_CODE, build.victoryGoal)
  if (goal === undefined) throw new RangeError(`共有できない勝ち方: ${String(build.victoryGoal)}`)
  if (build.abilities.length > MAX_EQUIPPED_ABILITIES) throw new RangeError(`能力は ${MAX_EQUIPPED_ABILITIES} 個まで: ${build.abilities.length}`)
  for (const id of build.abilities) {
    if (own(ABILITY_CODE, id) === undefined) throw new RangeError(`未知の文明能力 ID: ${String(id)}`)
  }
  if (new Set(build.abilities).size !== build.abilities.length) throw new RangeError("能力が重複している")
  const abilities = canonicalAbilities(build.abilities)
  const abilityPart = abilities.length === 0 ? EMPTY_ABILITIES_CODE : abilities.map((id) => own(ABILITY_CODE, id)).join("")
  const payload = `${BUILD_CODE_PREFIX}${BUILD_CODE_VERSION}-${island}-${goal}-${abilityPart}`
  return `${payload}-${buildCodeChecksum(payload)}`
}

const fail = (reason: string): BuildCodeDecodeResult => ({ ok: false, reason })

/** 共有文字列を読む。前後の空白を除き、小文字は大文字として扱う。失敗時は理由（日本語）を返し、例外は投げない。 */
export function decodeBuildCode(input: string): BuildCodeDecodeResult {
  if (typeof input !== "string") return fail("文字列ではありません")
  const trimmed = input.trim()
  if (trimmed.length === 0) return fail("共有コードが空です")
  // toUpperCase() は ASCII 外の文字（ドットなし ı など）を ASCII へ畳むことがあるので、その前に弾く。
  if (!/^[0-9A-Za-z-]+$/.test(trimmed)) return fail("使えない文字が含まれています（英数字と - だけ）")
  const code = trimmed.toUpperCase()
  const parts = code.split("-")
  const head = /^10X(\d+)$/.exec(parts[0] ?? "")
  if (head === null) return fail("10X で始まる共有コードではありません")
  const version = Number(head[1])
  if (version === 0) return fail("旧版（版 0）の共有コードには対応していません")
  if (version !== BUILD_CODE_VERSION || head[1] !== String(BUILD_CODE_VERSION)) return fail(`未知の版（版 ${head[1]}）の共有コードです`)
  if (parts.length !== 5) return fail("区切り（-）の数が違います（10X1-島-勝ち方-能力-チェック）")
  const [, islandPart, goalPart, abilityPart, checkPart] = parts as [string, string, string, string, string]
  const payload = parts.slice(0, 4).join("-")
  if (checkPart.length !== 1 || checkPart !== buildCodeChecksum(payload)) return fail("チェック文字が一致しません（写し間違いの可能性）")
  const islandId = ISLAND_BY_CODE.get(islandPart)
  if (islandId === undefined) return fail(`未知の島コード: ${islandPart}`)
  const victoryGoal = GOAL_BY_CODE.get(goalPart)
  if (victoryGoal === undefined) return fail(`未知の勝ち方コード: ${goalPart}`)
  let abilities: CivAbilityId[] = []
  if (abilityPart !== EMPTY_ABILITIES_CODE) {
    if (abilityPart.length === 0) return fail("能力の欄が空です（能力なしは 0）")
    for (const ch of abilityPart) {
      const id = ABILITY_BY_CODE.get(ch)
      if (id === undefined) return fail(`未知の能力コード: ${ch}`)
      if (abilities.includes(id)) return fail(`能力が重複しています: ${ch}`)
      abilities.push(id)
    }
    if (abilities.length > MAX_EQUIPPED_ABILITIES) return fail(`能力は ${MAX_EQUIPPED_ABILITIES} 個までです（${abilities.length} 個）`)
    const canonical = canonicalAbilities(abilities)
    if (canonical.some((id, i) => id !== abilities[i])) return fail("能力の並び順が正規順（P F G A L）ではありません")
    abilities = [...canonical]
  }
  return { ok: true, build: Object.freeze({ islandId, victoryGoal, abilities: Object.freeze(abilities) }) }
}
