// src/web の依存境界と M3 の範囲を、ソースの走査で確かめる（V3-T04）。
// src/core から src/web への依存ゼロは core-purity.test.ts も見ている。
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const WEB_DIR = new URL("../../src/web/", import.meta.url)
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
const read = (name: string): string => stripComments(readFileSync(new URL(name, WEB_DIR), "utf8"))
const files = readdirSync(WEB_DIR).filter((name) => name.endsWith(".ts"))

/** DOM に触れてよいのは main.ts だけ。 */
const PURE_FILES = files.filter((name) => name !== "main.ts")

const DOM_API: readonly [string, RegExp][] = [
  ["document", /\bdocument\b/],
  ["window", /\bwindow\b/],
  ["navigator", /\bnavigator\b/],
  ["HTMLElement", /\bHTML\w*Element\b/],
  ["localStorage", /\blocalStorage\b/],
  ["addEventListener", /\baddEventListener\b/],
]

const NON_DETERMINISTIC: readonly [string, RegExp][] = [
  ["Date.now / new Date", /\bDate\.now\b|\bnew\s+Date\b/],
  ["Math.random", /\bMath\.random\b/],
]

// 範囲外（BGM・SE・M4b 以降）が混ざっていないこと。M4a で入った施設・徴兵・地形バフ・会心は範囲内。
const OUT_OF_SCOPE: readonly [string, RegExp][] = [
  ["音（BGM・SE）", /\bAudioContext\b|\bnew\s+Audio\b|<audio|\.mp3|\.wav|\.ogg|speechSynthesis/],
  ["霧", /\bfog\b|fogOfWar/i],
  ["研究・技術伝播", /\bresearch\b|techSpread(?![":])|techTree|technologyTree/i],
  // 補給・接続・先着・安定生産・収入・VP は M3（M3-T04）でスコープに入った。ここは M4 以降だけを禁止する。
  // VP は M3-01 で 10T の正式決着（M3-05）としてスコープに入ったので、決着文言に VP 合計を出してよい（M3-T02b）。
  // M4b-T02a: 技術・長距離攻撃のイベント種別名・拒否理由名（"..." や ...: の形）は網羅 switch のために許容する。
  // M3-T02a でイベント種別名（FirstArrivalIncomeGranted 等）が messages.ts の網羅 switch に入るため、種別名は除外。
  ["長距離攻撃・遠距離ユニット", /longRange|rangedAttack(?![":])|artillery/i],
  ["AI", /\bAiPlayer\b|\bcomputerPlayer\b|\bminimax\b/i],
]

describe("src/web の境界", () => {
  it("webFilesExistTest: 想定する6ファイルがあり、旧 plot-input.ts は廃止済み", () => {
    expect([...files].sort()).toEqual(["board.ts", "controller.ts", "focus.ts", "keyboard.ts", "main.ts", "messages.ts"])
    expect(existsSync(new URL("plot-input.ts", WEB_DIR))).toBe(false)
  })

  for (const file of PURE_FILES) {
    it(`pureFileTest: ${file} は DOM・時刻・乱数に依存しない`, () => {
      const code = read(file)
      const hits = [...DOM_API, ...NON_DETERMINISTIC].filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }

  for (const file of files) {
    it(`coreImportTest: ${file} は src/core の公開 API だけを import し、テストや形式モデルは import しない`, () => {
      const imports = [...read(file).matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1] ?? "")
      for (const path of imports) {
        expect(path.startsWith("."), `${file} が外部パッケージ ${path} を import している`).toBe(true)
        expect(path).not.toMatch(/tests\/|formal\/|scripts\//)
        if (path.includes("core/")) expect(path).toMatch(/^\.\.\/core\/[a-z-]+\.ts$/)
      }
    })

    it(`outOfScopeTest: ${file} に BGM・SE・M4b 以降の機能は含まれない`, () => {
      const code = read(file)
      const hits = OUT_OF_SCOPE.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }

  it("squareRemovedTest: 正方形セルの描画コードは残っていない", () => {
    expect(read("board.ts")).not.toMatch(/square4|shape:\s*"square"|<rect x=/)
  })

  it("coreIndependenceTest: src/core のどのファイルも src/web を import しない", () => {
    const coreDir = new URL("../../src/core/", import.meta.url)
    for (const name of readdirSync(coreDir).filter((file) => file.endsWith(".ts"))) {
      const code = stripComments(readFileSync(new URL(name, coreDir), "utf8"))
      expect(code, `${name} が src/web を import している`).not.toMatch(/from\s+["'][^"']*\/web\//)
    }
  })
})

describe("src/web の M3 範囲（M3-T04）", () => {
  it("m3WebUsesCoreTest: 経済・VP の数値は src/core の公開関数から取り、web 側で再実装しない", () => {
    const controller = read("controller.ts")
    expect(controller).toMatch(/computeVpBreakdown/)
    expect(controller).toMatch(/countConnectedAndEnclave/)
    expect(controller).toMatch(/from\s+["']\.\.\/core\/victory\.ts["']/)
    expect(controller).toMatch(/from\s+["']\.\.\/core\/supply\.ts["']/)
  })

  it("m3NoCoreMutationTest: web は core の状態を書き換えず、core 側に web 依存を逆流させない", () => {
    for (const file of PURE_FILES) {
      expect(read(file), file).not.toMatch(/\.(treasury|connectedTiles|defeatedEnemyCount)\s*(\[[^\]]+\])?\s*=[^=]/)
    }
    const coreDir = new URL("../../src/core/", import.meta.url)
    for (const name of readdirSync(coreDir).filter((file) => file.endsWith(".ts"))) {
      expect(stripComments(readFileSync(new URL(name, coreDir), "utf8")), name).not.toMatch(/web\/(board|controller|focus|keyboard|main|messages)/)
    }
  })

  it("m4bNoUiTest: index.html に技術ツリー・研究・霧・AI・音の UI はない", () => {
    const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")
    expect(html).not.toMatch(/技術ツリー|研究開始|<audio|BGM|効果音|霧|対戦AI/)
    expect(html).toContain('id="economy-hud"')
  })

  it("itfRegressionsEmptyTest: tests/regressions/itf/ は .gitkeep だけを持つ", () => {
    expect(readdirSync(new URL("../regressions/itf/", import.meta.url)).sort()).toEqual([".gitkeep"])
  })
})

describe("src/web の M4a 範囲（M4a-T04）", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")

  it("m4aWebUsesCoreTest: 建設・徴兵・候補の判定は src/core の公開 API から取り、web 側で再実装しない", () => {
    const controller = read("controller.ts")
    for (const name of ["buildFacility", "canBuildFacility", "recruitUnit", "getAvailableRecruitTiles", "createRuleConfig", "countOwnedFacilities", "sortedUnitIds"]) {
      expect(controller, name).toMatch(new RegExp(`\\b${name}\\b`))
    }
    expect(controller).toMatch(/from\s+["']\.\.\/core\/engine\.ts["']/)
    expect(read("board.ts")).toMatch(/getAvailableRecruitTiles/)
  })

  it("m4aNoCoreMutationTest: web は資金・科学・施設・乱数状態を書き換えない", () => {
    for (const file of PURE_FILES) {
      expect(read(file), file).not.toMatch(/\.(science|facilities|rngState|exploredRuinsCount|nextUnitSeq)\s*(\[[^\]]+\])?\s*=[^=]/)
      expect(read(file), file).not.toMatch(/\.facilities\.push\(/)
    }
  })

  it("m4aIndexControlsTest: 海進入トグル・建設3種・徴兵のコントロールがあり、既存の要素 ID はすべて保持される", () => {
    expect(html).toMatch(/<label>\s*<input type="checkbox" id="sea-passable" \/>\s*海へ進入可（航路テスト）\s*<\/label>/)
    for (const id of ["build-economic", "build-science", "build-defense", "recruit"]) expect(html, id).toContain(`id="${id}"`)
    for (const id of [
      "board-select", "restart", "status", "turn-label", "board", "economy-hud", "selection", "hint", "rejection", "end-turn",
      "deselect", "unchecked", "key-guide", "legend", "log", "memo-fields", "memo-copy", "memo-status", "memo-output",
    ]) expect(html, id).toContain(`id="${id}"`)
    expect(html.match(/id="([^"]+)"/g)?.length).toBe(new Set(html.match(/id="([^"]+)"/g)).size)
  })

  it("m4aMainWiringTest: main.ts が新しいコントロールを controller の関数へ配線し、SELECTABLE_BOARDS を全部選べる", () => {
    const main = read("main.ts")
    for (const word of ["sea-passable", "build-economic", "build-science", "build-defense", "recruit", "toggleSeaPassable", "buildFacilityForSelection", "triggerRecruit", "availableActions"]) {
      expect(main, word).toContain(word)
    }
    expect(main).toMatch(/for \(const boardId of SELECTABLE_BOARDS\)/)
  })

  it("m4aButtonLabelsTest: 建設ボタンは設定の費用、徴兵ボタンは費用と候補・不発を表示する（文言は messages.ts）", () => {
    const messages = read("messages.ts")
    expect(messages).toMatch(/export function formatBuildButtonLabel/)
    expect(messages).toMatch(/export function formatRecruitButtonLabel/)
    expect(read("main.ts")).toMatch(/formatBuildButtonLabel/)
    expect(read("main.ts")).toMatch(/formatRecruitButtonLabel/)
  })
})
