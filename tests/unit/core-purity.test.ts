// src/core/ の純粋性（UI・IO・非決定性の排除）を、ソースの走査で確かめる。
import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const CORE_DIR = new URL("../../src/core/", import.meta.url)

const FORBIDDEN: readonly [name: string, pattern: RegExp][] = [
  ["DOM: window", /\bwindow\b/],
  ["DOM: document", /\bdocument\b/],
  ["DOM: HTMLElement", /\bHTML\w*Element\b/],
  ["Node IO: fs", /from\s+["'](?:node:)?fs(?:\/promises)?["']/],
  ["Node IO: path/os/child_process", /from\s+["'](?:node:)?(?:path|os|child_process|process)["']/],
  ["時刻: Date.now / new Date", /\bDate\.now\b|\bnew\s+Date\b/],
  ["乱数: Math.random", /\bMath\.random\b/],
  ["乱数: crypto", /\bcrypto\./],
  ["src/web からの import", /from\s+["'][^"']*\/web\//],
  ["console 出力", /\bconsole\./],
]

const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")

describe("src/core の純粋性", () => {
  const files = readdirSync(CORE_DIR).filter((name) => name.endsWith(".ts"))

  it("coreFilesExistTest: src/core に実装ファイルが存在する", () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it("M3 の新モジュール supply.ts・economy.ts と M4a の rng.ts も走査対象に含まれる", () => {
    expect(files).toEqual(expect.arrayContaining(["rng.ts", "supply.ts", "economy.ts", "victory.ts", "resolver.ts"]))
  })

  it("M4b の技術・長距離・追加研究に関わるモジュールも走査対象に含まれ、決定論 PRNG（rng.ts）以外に乱数源がない", () => {
    expect(files).toEqual(expect.arrayContaining(["engine.ts", "events.ts", "ruleset.ts", "validation.ts", "resolver.ts", "rng.ts"]))
    const randomUsers = files.filter((file) => /\bMath\.random\b|\bcrypto\./.test(stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))))
    expect(randomUsers).toEqual([])
    const resolver = stripComments(readFileSync(new URL("resolver.ts", CORE_DIR), "utf8"))
    expect(resolver).toMatch(/rollPercent/)
  })

  it("M5a の観測モジュール observation.ts も走査対象に含まれ、全禁止 API がゼロ（乱数・時刻・DOM・IO・web 依存なし）", () => {
    expect(files).toContain("observation.ts")
    const code = stripComments(readFileSync(new URL("observation.ts", CORE_DIR), "utf8"))
    const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
    expect(hits).toEqual([])
  })

  it("M5b の AI モジュール ai.ts・ai-runner.ts も走査対象に含まれ、全禁止 API がゼロ（乱数・時刻・DOM・IO・web 依存なし）", () => {
    expect(files).toEqual(expect.arrayContaining(["ai.ts", "ai-runner.ts"]))
    for (const file of ["ai.ts", "ai-runner.ts"]) {
      const code = stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))
      const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => `${file}: ${name}`)
      expect(hits).toEqual([])
    }
  })

  it("M5b の ai.ts は EngineState・MapGraph を参照せず、validation.ts・resolver.ts・map-graph.ts を import しない（非チート）", () => {
    const code = stripComments(readFileSync(new URL("ai.ts", CORE_DIR), "utf8"))
    expect(code).not.toMatch(/\bEngineState\b/)
    expect(code).not.toMatch(/\bMapGraph\b/)
    const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1])
    expect(imports.filter((path) => /validation|resolver|map-graph|engine|ai-runner/.test(path))).toEqual([])
  })

  it("ruinsPurityTest: M5c の遺跡報酬モジュール ruins.ts も走査対象に含まれ、全禁止 API がゼロで、乱数は rng.ts の Mulberry32 だけ・状態本体や検証器・解決器・エンジンに依存しない", () => {
    expect(files).toContain("ruins.ts")
    const code = stripComments(readFileSync(new URL("ruins.ts", CORE_DIR), "utf8"))
    const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
    expect(hits).toEqual([])
    const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]).sort()
    expect(imports).toEqual(["./rng.ts", "./ruleset.ts", "./types.ts"])
    expect(code).toMatch(/\bnextRngUint32\b/)
    expect(code).not.toMatch(/\bEngineState\b/)
  })

  it("aiRuinsNoCheatTest: M5c の ai.ts は真状態の選択待ちキュー・乱数状態・抽選を参照せず、観測の pendingRuinsChoice だけで遺跡報酬を選ぶ", () => {
    const code = stripComments(readFileSync(new URL("ai.ts", CORE_DIR), "utf8"))
    expect(code).not.toMatch(/\bpendingRuinsChoices\b/)
    expect(code).not.toMatch(/\brngState\b/)
    expect(code).not.toMatch(/\bdrawRuinsCandidates\b|\bgetRuinsRewardPool\b/)
    expect(code).toMatch(/observation\.pendingRuinsChoice\b|obs\.pendingRuinsChoice\b/)
    const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1])
    expect(imports.filter((path) => /ruins|rng/.test(path))).toEqual([])
  })

  it("src/core 全体で Math.random・DOM・IO・時刻・src/web 依存がゼロ（rng.ts は決定論 PRNG のみ）", () => {
    const hits = files.flatMap((file) => {
      const code = stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))
      return FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => `${file}: ${name}`)
    })
    expect(hits).toEqual([])
  })

  it("rng.ts は外部モジュールを import せず、乱数源は自前の Mulberry32 だけ", () => {
    const code = stripComments(readFileSync(new URL("rng.ts", CORE_DIR), "utf8"))
    expect(code).not.toMatch(/\bimport\b/)
    expect(code).toMatch(/Math\.imul/)
  })

  for (const file of files) {
    it(`noForbiddenApiTest: ${file} は DOM・IO・時刻・乱数・web に依存しない`, () => {
      const code = stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))
      const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }
})

// ---- M14-WP1: islands/ を含む再帰走査と、本体ロジックの島 ID・資源バリアント文字列分岐の禁止 ----
describe("M14-WP1: src/core（islands/ 含む）の再帰純粋性と効果データ化", () => {
  const listRecursive = (dir: URL, prefix = ""): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isDirectory()) return listRecursive(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`)
      return entry.name.endsWith(".ts") ? [`${prefix}${entry.name}`] : []
    })
  const allFiles = listRecursive(CORE_DIR)
  const read = (file: string): string => stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))

  it("coreRecursiveScanTest: 新設の effects.ts・extension-types.ts・island-validator.ts・islands/ 配下が走査対象に含まれる", () => {
    expect(allFiles).toEqual(
      expect.arrayContaining(["effects.ts", "extension-types.ts", "island-validator.ts", "effect-sources.ts", "islands/classic-compat.ts"]),
    )
    expect(allFiles.some((f) => f.startsWith("islands/"))).toBe(true)
  })

  for (const file of allFiles) {
    it(`noForbiddenApiRecursiveTest: ${file} は DOM・IO・時刻・乱数・web に依存しない`, () => {
      const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(read(file))).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }

  it("effects.ts・extension-types.ts・island-validator.ts は乱数（rng.ts）・状態遷移（resolver/engine）に依存しない純粋モジュール", () => {
    for (const file of ["effects.ts", "extension-types.ts", "island-validator.ts"]) {
      const imports = [...read(file).matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1])
      expect(imports.filter((p) => /rng|resolver|engine|ai-runner|observation/.test(p)), file).toEqual([])
      expect(read(file)).not.toMatch(/\bnextRngUint32\b|\brollPercent\b/)
    }
  })

  const RESOURCE_VARIANT_LITERALS = [
    "grain",
    "ore1",
    "ore2",
    "ore_front",
    "iron_recruit",
    "iron_heal",
    "iron_atk",
    "iron_recruit_0t",
    "iron_heal_0t",
    "iron_fac_0t",
    "iron_rec_sci",
  ]
  const ISLAND_ID_PATTERN = /["'`](?:classic_mediterranean|classic_compat|island_?[0-9]|test_spore[a-z_]*)["'`]/
  const BODY_FILES = ["economy.ts", "resolver.ts", "ai.ts", "victory.ts", "validation.ts", "observation.ts", "effects.ts", "effect-sources.ts", "engine.ts"]

  it("noHardcodedVariantBranchTest: 本体ロジックに資源バリアント文字列・特定島 ID が存在しない（互換テーブルは islands/ と ruleset.ts の列挙のみ）", () => {
    const hits: string[] = []
    for (const file of BODY_FILES) {
      const code = read(file)
      for (const v of RESOURCE_VARIANT_LITERALS) {
        if (new RegExp(`["'\`]${v}["'\`]`).test(code)) hits.push(`${file}: ${v}`)
      }
      if (ISLAND_ID_PATTERN.test(code)) hits.push(`${file}: island id`)
    }
    expect(hits).toEqual([])
  })

  it("economy.ts は資源バリアントの型・判定関数（ResourceVariant・getResourceVariant）に依存せず、効果評価（effects.ts）を使う", () => {
    const code = read("economy.ts")
    expect(code).not.toMatch(/\bResourceVariant\b|\bgetResourceVariant\b|\bvariant\s*===/)
    expect(code).toMatch(/from\s+["']\.\/effects\.ts["']/)
  })

  it("resolver.ts は森・丘の直書き分岐を持たず、戦闘と道路閾値を効果解決（resolveCombatDamageBreakdown・resolveRoadThreshold）で計算する", () => {
    const code = read("resolver.ts")
    expect(code).not.toMatch(/["']Forest["']|["']Hill["']/)
    expect(code).toMatch(/\bresolveCombatDamageBreakdown\b/)
    expect(code).toMatch(/\bresolveRoadThreshold\b/)
  })

  it("coreNoSimImportTest: src/core（ismcts/ を含む）は src/sim・src/web・scripts・tests を import しない（Issue #6 の ISMCTS 移設後も逆依存ゼロ）", () => {
    for (const file of allFiles) {
      const imports = [...read(file).matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1] ?? "")
      expect(imports.filter((p) => /(^|\/)(sim|web|scripts|tests)\//.test(p) || /(^|\/)mcts\.ts$/.test(p)), file).toEqual([])
      for (const p of imports) expect(p.startsWith("."), `${file} が外部パッケージ ${p} を import している`).toBe(true)
    }
    expect(allFiles).toEqual(expect.arrayContaining(["ismcts-ai.ts", "ismcts/ismcts.ts", "ismcts/determinize.ts", "ismcts/objectives.ts", "build-code.ts"]))
  })

  it("ismctsFacadeNoFullInfoTest: ISMCTS（ismcts-ai.ts・ismcts/）は探索に sanitize 済みの観測コンテキストだけを渡し、全情報 MCTS を参照しない", () => {
    const facade = read("ismcts-ai.ts")
    expect(facade).toMatch(/sanitizeAiDecisionContext\(context\)/)
    expect(facade).toMatch(/decideImperfectMctsCommand\(sanitized,/)
    for (const file of allFiles.filter((f) => f === "ismcts-ai.ts" || f.startsWith("ismcts/"))) {
      expect(read(file), file).not.toMatch(/\bdecideMctsCommand\b|mcts-fullinfo|\bMctsOptions\b/)
      expect(read(file), file).not.toMatch(/\bprocess\b|from\s+["']node:/)
    }
  })

  it("ai.ts の禁止 import（validation|resolver|map-graph|engine|ai-runner|ruins|rng）は増えていない", () => {
    const imports = [...read("ai.ts").matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1])
    expect(imports.filter((p) => /validation|resolver|map-graph|engine|ai-runner|ruins|rng/.test(p))).toEqual([])
  })
})
