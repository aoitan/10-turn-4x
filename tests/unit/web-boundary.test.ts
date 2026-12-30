// src/web の依存境界と M3 の範囲を、ソースの走査で確かめる（V3-T04）。
// src/core から src/web への依存ゼロは core-purity.test.ts も見ている。
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const WEB_DIR = new URL("../../src/web/", import.meta.url)
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
const read = (name: string): string => stripComments(readFileSync(new URL(name, WEB_DIR), "utf8"))

/** src/web 配下の .ts を再帰的に集める（M14-WP6: flavors/ を含む。相対パスで返す）。 */
function listWebFiles(dir: URL = WEB_DIR, prefix = ""): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) found.push(...listWebFiles(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`))
    else if (entry.name.endsWith(".ts")) found.push(`${prefix}${entry.name}`)
  }
  return found
}
const files = listWebFiles()

/** web が import してよい src/core の公開 API（M14-WP6 §4.6）。resolver・economy・rng・ai・島データ本体などの内部実装は禁止。 */
const CORE_PUBLIC_API: readonly string[] = [
  "ai-runner.ts",
  "board-generator.ts",
  "build-code.ts",
  "civ-abilities.ts",
  "civilizations.ts",
  "effect-sources.ts",
  "effects.ts",
  "engine.ts",
  "events.ts",
  "extension-types.ts",
  "islands/index.ts",
  // Issue #6 / M17-D05: 霧を守る限定情報 MCTS（ISMCTS）の公開ファサードだけ。探索本体（core/ismcts/*）・全情報 MCTS（sim/mcts.ts）は不可。
  "ismcts-ai.ts",
  "map-graph.ts",
  "observation.ts",
  "profile-records.ts",
  "ruins.ts",
  "ruleset.ts",
  "supply.ts",
  "types.ts",
  "validation.ts",
  "victory.ts",
]

/** DOM・ブラウザ音声に触れてよいのは main.ts・audio.ts と、main.ts から分けた profile-storage.ts・result-view.ts・modal-manager.ts だけ。effects.ts 等は純粋モジュールに保つ。 */
const DOM_FILES: readonly string[] = ["main.ts", "audio.ts", "profile-storage.ts", "result-view.ts", "modal-manager.ts"]
const PURE_FILES = files.filter((name) => !DOM_FILES.includes(name))
/** localStorage に触れてよいのは保存を担う profile-storage.ts と audio.ts だけ（Issue #25）。 */
const LOCAL_STORAGE_FILES: readonly string[] = ["profile-storage.ts", "audio.ts"]

const DOM_API: readonly [string, RegExp][] = [
  ["document", /\bdocument\b/],
  ["window", /\bwindow\b/],
  ["navigator", /\bnavigator\b/],
  ["HTMLElement", /\bHTML\w*Element\b/],
  ["localStorage", /\blocalStorage\b/],
  ["addEventListener", /\baddEventListener\b/],
  ["AudioContext", /\bAudioContext\b/],
]

const NON_DETERMINISTIC: readonly [string, RegExp][] = [
  ["Date.now / new Date", /\bDate\.now\b|\bnew\s+Date\b/],
  ["Math.random", /\bMath\.random\b/],
]

// 範囲外（外部音声ファイル・強化学習・探索 AI）が混ざっていないこと。M12 で Web Audio API プロシージャル生成（audio.ts）と演出（effects.ts）を追加。
const OUT_OF_SCOPE: readonly [string, RegExp][] = [
  ["外部音声ファイル", /\bnew\s+Audio\b|<audio|\.mp3|\.wav|\.ogg|speechSynthesis/],
  // M5b-T02: 決定論ヒューリスティック AI は範囲内。強化学習・探索 AI の独自実装・外部モデル呼び出しは範囲外。
  // Issue #6: 霧を守る ISMCTS の公開ファサード（ismcts-ai.ts）は下の ISMCTS_FACADE_FILES だけに許可する。\bmcts\b（全情報 MCTS の名前）は引き続き禁止。
  ["強化学習・探索AI", /\bminimax\b|\bmcts\b|\bqLearning\b|\btf\.|\bonnx\b|\bfetch\(/i],
  ["全情報MCTS", /\bdecideMctsCommand\b|mcts-fullinfo|full_info|\bfullInfo\b|\bMctsOptions\b|\/mcts\.ts/i],
  ["外部通信", /\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/],
]

/** ISMCTS（霧を守る限定情報 MCTS）の語に触れてよい web ファイル。import してよいのは controller.ts・main.ts だけ（messages.ts は方式名の表示だけ）。 */
const ISMCTS_FACADE_FILES: readonly string[] = ["controller.ts", "main.ts", "messages.ts"]
const ISMCTS_IMPORT_FILES: readonly string[] = ["controller.ts", "main.ts"]

describe("src/web の境界", () => {
  it("webFilesExistTest: src/web を再帰走査した想定ファイル一式があり（flavors/・asset-pack.ts を含む）、旧 plot-input.ts は廃止済み", () => {
    expect([...files].sort()).toEqual([
      "asset-pack.ts",
      "audio.ts",
      "board.ts",
      "controller.ts",
      "diorama.ts",
      "effects.ts",
      "flavor.ts",
      "flavors/astral-sanctuary.ts",
      "flavors/classic-mediterranean.ts",
      "flavors/ferro-cogs.ts",
      "flavors/index.ts",
      "flavors/shared.ts",
      "flavors/spore-veins.ts",
      "flavors/types.ts",
      "focus.ts",
      "keyboard.ts",
      "main.ts",
      "messages.ts",
      "modal-manager.ts",
      "profile-storage.ts",
      "result-view.ts",
      "screens.ts",
    ])
    expect(existsSync(new URL("plot-input.ts", WEB_DIR))).toBe(false)
  })

  it("audioBoundaryTest: Web Audio API は audio.ts だけに隔離し、純粋モジュールや src/core へ漏らさない", () => {
    for (const file of files.filter((name) => name !== "audio.ts")) {
      expect(read(file), file).not.toMatch(/\bAudioContext\b|\bwebkitAudioContext\b/)
    }
    expect(read("audio.ts")).toMatch(/\bAudioContext\b/)
  })

  it("localStorageBoundaryTest: localStorage に触れるのは profile-storage.ts と audio.ts だけ（main.ts を含む他は禁止）", () => {
    const touching = files.filter((file) => /\blocalStorage\b/.test(read(file)))
    expect(touching.sort()).toEqual([...LOCAL_STORAGE_FILES].sort())
  })

  it("domBoundaryTest: DOM_FILES の許可リストは実ファイルに一致し、DOM API に触れる実ファイルは必ず許可リストに含まれる", () => {
    // 許可リストが実在しないファイルを含んでいない（古い名前が残って純粋性検査を黙って素通りしない）
    expect(DOM_FILES.filter((name) => !files.includes(name))).toEqual([])
    // DOM API を参照する実ファイル集合は許可リストと厳密に一致する
    const touching = files.filter((file) => DOM_API.some(([, pattern]) => pattern.test(read(file))))
    expect(touching.filter((name) => !DOM_FILES.includes(name))).toEqual([])
    expect(DOM_FILES.filter((name) => !touching.includes(name))).toEqual([])
    expect([...touching].sort()).toEqual([...DOM_FILES].sort())
  })

  for (const file of PURE_FILES) {
    it(`pureFileTest: ${file} は DOM・時刻・乱数に依存しない`, () => {
      const code = read(file)
      const hits = [...DOM_API, ...NON_DETERMINISTIC].filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }

  for (const file of files) {
    it(`coreImportTest: ${file} は src/core の公開 API（明示リスト）だけを import し、sim・テスト・形式モデルは import しない`, () => {
      const imports = [...read(file).matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1] ?? "")
      for (const path of imports) {
        expect(path.startsWith("."), `${file} が外部パッケージ ${path} を import している`).toBe(true)
        expect(path).not.toMatch(/tests\/|formal\/|scripts\/|(^|\/)sim\//)
        const core = /(?:^|\/)core\/(.+)$/.exec(path)
        if (core !== null) {
          expect(CORE_PUBLIC_API, `${file} が公開 API 外の core ファイル ${path} を import している`).toContain(core[1])
          // 深さの検査: web 直下は ../core/、web/flavors/ 配下は ../../core/。
          expect(path).toBe(`${file.includes("/") ? "../../" : "../"}core/${core[1]}`)
        }
      }
    })

    it(`outOfScopeTest: ${file} に外部音声ファイル・強化学習・探索AI は含まれない`, () => {
      const code = read(file)
      const hits = OUT_OF_SCOPE.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }

  it("ismctsFacadeOnlyTest: ISMCTS に触れるのは許可リストのファイルだけで、import は core/ismcts-ai.ts（公開ファサード）経由だけ", () => {
    const touching = files.filter((file) => /ismcts/i.test(read(file)))
    expect(touching.sort()).toEqual([...ISMCTS_FACADE_FILES].sort())
    for (const file of files) {
      const imports = [...read(file).matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1] ?? "")
      const ismctsImports = [...new Set(imports.filter((path) => /ismcts/i.test(path)))]
      if (ISMCTS_IMPORT_FILES.includes(file)) expect(ismctsImports, file).toEqual(["../core/ismcts-ai.ts"])
      else expect(ismctsImports, file).toEqual([])
    }
  })

  it("noFullInfoMctsInBundleGraphTest: main.ts から辿れる import の推移閉包に src/sim/（全情報 MCTS を含む）が入らない", () => {
    const root = new URL("../../src/", import.meta.url)
    const seen = new Set<string>()
    const stack = [new URL("web/main.ts", root).href]
    while (stack.length > 0) {
      const href = stack.pop() as string
      if (seen.has(href)) continue
      seen.add(href)
      const code = stripComments(readFileSync(new URL(href), "utf8"))
      for (const match of code.matchAll(/(?:from|import)\s+["'](\.[^"']+)["']/g)) stack.push(new URL(match[1] ?? "", href).href)
    }
    const reached = [...seen].map((href) => href.slice(root.href.length))
    expect(reached).toContain("core/ismcts-ai.ts")
    expect(reached).toContain("core/ismcts/ismcts.ts")
    expect(reached.filter((path) => path.startsWith("sim/") || /(^|\/)mcts\.ts$/.test(path))).toEqual([])
    expect(reached.every((path) => path.startsWith("core/") || path.startsWith("web/")), reached.join(",")).toBe(true)
  })

  it("squareRemovedTest: 正方形セルの描画コードは残っていない（<rect x= は src/web 全体で禁止）", () => {
    expect(read("board.ts")).not.toMatch(/square4|shape:\s*"square"/)
    for (const file of files) expect(read(file), file).not.toMatch(/<rect x=/)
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

  it("m4bNoUiTest: index.html に外部音声タグや外部機械学習モデルはない（技術パネルは M4b、霧は M5a、AI対戦は M5b、プロシージャル音響UIは M12 で追加）", () => {
    const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")
    expect(html).not.toMatch(/<audio|\.mp3|\.wav|強化学習/)
    expect(html).toContain('id="economy-hud"')
    // 外部リソース（CDN・外部スクリプト）を持たない。スクリプトは Vite の module main.ts だけ。
    expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/)
    const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0])
    expect(scripts).toEqual(['<script type="module" src="/src/web/main.ts">'])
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

describe("src/web の M4b 範囲（M4b-T04）", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")

  it("m4bIndexTechPanelTest: 4技術・追加研究のボタンがあり、要素 ID は重複しない", () => {
    for (const id of ["tech-combat", "tech-navigation", "tech-domestic", "tech-medieval", "additional-research", "tech-panel"]) expect(html, id).toContain(`id="${id}"`)
    expect(html).toContain("29種の拒否理由")
    expect(html).toContain("M5a")
    expect(html.match(/id="([^"]+)"/g)?.length).toBe(new Set(html.match(/id="([^"]+)"/g)).size)
  })

  it("m4bMainWiringTest: main.ts が技術・追加研究を controller へ配線し、フォーカス復帰先に加える", () => {
    const main = read("main.ts")
    for (const word of ["unlockTechForActivePlayer", "triggerAdditionalResearch", "tech-combat", "additional-research", "techs", "canAdditionalResearch"]) {
      expect(main, word).toContain(word)
    }
  })

  it("m4bWebUsesCoreTest: 長距離・技術の判定は src/core の公開 API から取り、web 側で再実装しない", () => {
    const controller = read("controller.ts")
    for (const name of ["rangedAttackUnit", "getAvailableRangedTargets", "unlockTech", "additionalResearch", "validateUnlockTech", "validateAdditionalResearch"]) {
      expect(controller, name).toMatch(new RegExp(`\\b${name}\\b`))
    }
    expect(read("board.ts")).toMatch(/getAvailableRangedTargets/)
  })

  it("m4bNoCoreMutationTest: web は技術・解禁ターンを書き換えない", () => {
    for (const file of PURE_FILES) expect(read(file), file).not.toMatch(/\.(techs|techFirstUnlockedTurn)\s*(\[[^\]]+\])?\s*=[^=]/)
  })
  it("m4bFaviconTest: head に外部へ出ないインライン SVG の rel=icon があり、初回ロードで /favicon.ico を要求しない（M4b-A01 Minor S01）", () => {
    const head = html.slice(0, html.indexOf("</head>"))
    const icons = [...head.matchAll(/<link\b[^>]*\brel="icon"[^>]*>/g)].map((m) => m[0])
    expect(icons).toHaveLength(1)
    const href = /\bhref="([^"]+)"/.exec(icons[0] as string)?.[1] ?? ""
    expect(href.startsWith("data:image/svg+xml,")).toBe(true)
    expect(href).not.toMatch(/^(https?:)?\/\//)
    const svg = decodeURIComponent(href.slice("data:image/svg+xml,".length))
    expect(svg).toMatch(/^<svg\b/)
    expect(svg).not.toMatch(/\bhref=|url\(|<image\b|<script\b/)
    expect(icons[0]).toContain('type="image/svg+xml"')
    expect(html).not.toContain("favicon.ico")
  })
})

describe("src/web の M5b 範囲（M5b-T02）", () => {
  it("m5bWebUsesCoreAiTest: AI の判断は src/core の stepAiPlayer に任せ、web 側に評価・候補生成を再実装しない。AI のタイマーは controller に持たず main.ts だけ", () => {
    const controller = read("controller.ts")
    expect(controller).toMatch(/\bstepAiPlayer\b/)
    expect(controller).toMatch(/\bMAX_AI_STEPS_PER_TURN\b/)
    expect(controller).toMatch(/from\s+["']\.\.\/core\/engine\.ts["']/)
    for (const file of PURE_FILES) {
      expect(read(file), file).not.toMatch(/\bdecideAiCommand\b|\brankAiCandidates\b|\bbuildAiDecisionContext\b/)
    }
    expect(controller).not.toMatch(/\bsetTimeout\b|\bsetInterval\b/)
    expect(read("main.ts")).toMatch(/window\.setTimeout/)
  })
})

describe("src/web の M5c 範囲（M5c-T04）", () => {
  it("m5cWebBoundaryTest: 遺跡選択は core の chooseRuinsReward に任せ、画面は観測射影だけを読む。国家特性・音は入れない（3択は M8b で本番反映）", () => {
    const controller = read("controller.ts")
    expect(controller).toMatch(/\bchooseRuinsReward\b/)
    for (const file of ["board.ts", "main.ts", "messages.ts"]) {
      expect(read(file), file).not.toMatch(/\bpendingRuinsChoices\b/)
    }
    expect(read("main.ts")).toMatch(/\bvisibleRuinsChoice\b/)
    for (const file of PURE_FILES) {
      expect(read(file), file).not.toMatch(/\bdrawRuinsCandidates\b|\bscoreRuinsRewardOption\b|\bapplyRuinsRewardOption\b/)
    }
    const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")
    expect(html).toContain("29種の拒否理由")
    expect(html).not.toMatch(/国家特性|<audio|\.mp3/)
  })
})

describe("src/web の M8b 範囲", () => {
  it("m8bWebBoundaryTest: src/web は tileFirstOwner / roundEndLockedEconA を直接読まず、観測射影だけを参照する", () => {
    for (const file of files) {
      const code = read(file)
      expect(code, file).not.toMatch(/\bgame\.tileFirstOwner\b|\bgame\.roundEndLockedEconA\b/)
      expect(code, file).not.toMatch(/\bstate\.tileFirstOwner\b|\bstate\.roundEndLockedEconA\b/)
    }
    const controller = read("controller.ts")
    expect(controller).toMatch(/SELECTABLE_BOARDS\s*=\s*\[\s*"grid6x6_hex"/)
    expect(controller).toMatch(/\bobs\.economicConnectedCounts\b/)
    expect(controller).toMatch(/\bobs\.roundEndLockedEconA\b/)
  })
})
