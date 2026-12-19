// M7b-T01: 研究基盤の取り込み（decision-log §16 M7b-01〜04）。
// 実験盤面の分離・SimBoardId・transformInitialState・--variants JSON・情報前提の明記・src/sim の境界を確かめる。
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { BOARD_PRESETS, isMirrorSymmetric } from "../../src/core/map-graph.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import { BOARD_IDS } from "../../src/core/types.ts"
import type { BoardId } from "../../src/core/types.ts"
import { applyAiCommand, createVariantConfig, enumerateLegalCommands, replayMatchCommands } from "../../src/sim/actions.ts"
import {
  EXPERIMENTAL_BOARD_IDS,
  EXPERIMENTAL_BOARD_PRESETS,
  SIM_BOARD_IDS,
  getSimBoardPreset,
} from "../../src/sim/experimental-boards.ts"
import type { SimBoardId } from "../../src/sim/experimental-boards.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import { formatBalanceSweepMarkdown } from "../../src/sim/report.ts"
import { parseSweepVariants, runBalanceSweep } from "../../src/sim/sweep.ts"
import { runCell } from "../../scripts/balance-research/lib/cell.ts"
import type { RuleSweepVariant } from "../../src/sim/types.ts"

const ROOT = new URL("../../", import.meta.url)
const SIM_DIR = new URL("src/sim/", ROOT)
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")

const LABEL_FULL = "全情報 MCTS（霧無視・EngineState 直接探索）"
const LABEL_FOG_ON = "観測のみ（霧あり遵守・非チート）"

const CUSTOM: readonly RuleSweepVariant[] = [
  { id: "r6-roundend", group: "custom", label: "ラウンド末判定", description: "roundEndVictory", fogEnabled: true, configOverrides: { roundEndVictory: true } },
  { id: "r6-econ-48", group: "q1-extra", label: "経済資金 48", description: "", fogEnabled: true, configOverrides: { economicVictoryTreasury: 48 } },
]

describe("本番の盤面一覧と実験盤面の分離（M7b-01 / M8a）", () => {
  it("BOARD_IDS は 5 盤面で、BOARD_PRESETS に実験盤面が混ざらない", () => {
    expect([...BOARD_IDS]).toEqual(["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid6x6_hex", "grid7x7_hex"])
    expect(Object.keys(BOARD_PRESETS).sort()).toEqual([...BOARD_IDS].sort())
    for (const id of EXPERIMENTAL_BOARD_IDS) expect(Object.keys(BOARD_PRESETS)).not.toContain(id)
  })

  it("実験盤面は 5×5・10×10 の 2 つで、SIM_BOARD_IDS は本番 5 ＋ 実験 2", () => {
    expect([...EXPERIMENTAL_BOARD_IDS]).toEqual(["grid5x5_hex", "grid10x10_hex"])
    expect([...SIM_BOARD_IDS]).toEqual([...BOARD_IDS, ...EXPERIMENTAL_BOARD_IDS])
    expect(Object.isFrozen(SIM_BOARD_IDS)).toBe(true)
    expect(Object.keys(EXPERIMENTAL_BOARD_PRESETS).sort()).toEqual([...EXPERIMENTAL_BOARD_IDS].sort())
  })

  it("getSimBoardPreset は本番盤面なら BOARD_PRESETS と同一、実験盤面なら実験プリセットを返す", () => {
    for (const id of BOARD_IDS) expect(getSimBoardPreset(id)).toBe(BOARD_PRESETS[id])
    for (const id of EXPERIMENTAL_BOARD_IDS) expect(getSimBoardPreset(id)).toBe(EXPERIMENTAL_BOARD_PRESETS[id])
  })

  const tileCounts: Record<string, number> = { grid5x5_hex: 25, grid6x6_hex: 36, grid10x10_hex: 100 }
  for (const id of EXPERIMENTAL_BOARD_IDS) {
    it(`${id}: 対称で、初期状態を作れて、合法手を進められ、1 局を完走できる`, () => {
      const preset = getSimBoardPreset(id)
      expect(preset.boardId).toBe(id)
      expect(isMirrorSymmetric(preset)).toBe(true)
      expect(preset.graph.tileIds.length).toBe(tileCounts[id])
      const config = createVariantConfig({}, true, 20261205)
      let state: EngineState = createInitialState(id as BoardId, config, preset)
      expect(state.status).toBe("Playing")
      for (let i = 0; i < 6; i++) {
        const legal = enumerateLegalCommands(state)
        expect(legal.length).toBeGreaterThan(0)
        const result = applyAiCommand(state, legal[0])
        expect(result.ok).toBe(true)
        if (result.ok) state = result.state
      }
      const variant: RuleSweepVariant = { id: "v", group: "baseline", label: "v", description: "", fogEnabled: true, configOverrides: {} }
      const m = playSimMatch({ boardId: id, variant, seed: 20261205, policyA: "noisy-heuristic", policyB: "noisy-heuristic" })
      expect(m.boardId).toBe(id)
      expect(["WinnerA", "WinnerB", "Draw"]).toContain(m.winner)
    })
  }
})

describe("transformInitialState と replayMatchCommands（M7b-03）", () => {
  const variant: RuleSweepVariant = {
    id: "r6",
    group: "custom",
    label: "6×6 候補",
    description: "",
    fogEnabled: true,
    configOverrides: { roundEndVictory: true, roundEndCapitalFall: true, moveLimit: 3, economicVictoryTreasury: 60 },
  }
  const commerceA = (s: EngineState): EngineState => ({ ...s, treasury: { ...s.treasury, A: s.treasury.A + 8 } })
  const base = { boardId: "grid6x6_hex" as SimBoardId, variant, seed: 20261207, policyA: "noisy-heuristic" as const, policyB: "noisy-heuristic" as const }

  it("grid6x6_hex + roundEndVictory + 初期状態加工の局を、同じ加工つきで完全に再現できる", () => {
    const m = playSimMatch({ ...base, transformInitialState: commerceA })
    const config = createVariantConfig(variant.configOverrides, variant.fogEnabled, base.seed)
    const out = replayMatchCommands("grid6x6_hex", config, m.commands, commerceA)
    expect(out.ok).toBe(true)
    expect(out.rejectedAt).toBeNull()
    expect(out.state.status).toBe("Finished")
    expect(out.state.winner).toBe(m.winner)
    expect(out.state.victoryReason).toBe(m.victoryReason)
    expect(out.state.turn).toBe(m.turns)
    expect(out.state.vpBreakdown?.A.total).toBe(m.vpA)
    expect(out.state.vpBreakdown?.B.total).toBe(m.vpB)
  })

  it("transformInitialState は初期状態に適用される（加工なしとは経過が変わりうる）", () => {
    const config = createVariantConfig(variant.configOverrides, variant.fogEnabled, base.seed)
    // 初期国庫への加算が replay の初期状態に反映されている（コマンドなしでの再生 = 初期状態そのもの）。
    const first = replayMatchCommands("grid6x6_hex", config, [], commerceA)
    const none = replayMatchCommands("grid6x6_hex", config, [])
    expect(first.state.treasury.A).toBe(none.state.treasury.A + 8)
  })

  it("本番盤面でも transformInitialState なしの従来呼び出しは変わらない", () => {
    const v: RuleSweepVariant = { id: "b", group: "baseline", label: "b", description: "", fogEnabled: true, configOverrides: {} }
    const m = playSimMatch({ boardId: "grid3x3_hex", variant: v, seed: 20261205, policyA: "noisy-heuristic", policyB: "noisy-heuristic" })
    const out = replayMatchCommands("grid3x3_hex", createVariantConfig({}, true, 20261205), m.commands)
    expect(out.ok).toBe(true)
    expect(out.state.winner).toBe(m.winner)
  })
})

describe("カスタム variants と --variants JSON（M7b-03）", () => {
  it("runBalanceSweep(variants) で比較表とリプレイに全行が出て、3 箇所の情報前提・fogEnabled が保たれる", () => {
    const suite = runBalanceSweep({
      boardId: "grid6x6_hex",
      group: "all",
      variants: CUSTOM,
      mctsGames: 1,
      noisyGames: 2,
      iterations: 8,
      rolloutSteps: 12,
      baseSeed: 20261205,
    })
    expect(suite.variants.map((v) => v.id)).toEqual(["baseline", "r6-roundend", "r6-econ-48"])
    const md = formatBalanceSweepMarkdown(suite)
    for (const v of CUSTOM) expect(md).toContain(`${v.id}（${v.label}）`)
    expect(md).toContain("custom")
    expect(md).toContain("q1-extra")
    // ①冒頭前提
    expect(md).toContain("## 前提")
    expect(md).toContain(LABEL_FULL)
    expect(md).toContain(LABEL_FOG_ON)
    // ②全比較表の各行・見出し
    const tableRows = md.split("\n").filter((l) => l.startsWith("|") && (l.includes("r6-roundend（") || l.includes("r6-econ-48（")))
    expect(tableRows.length).toBeGreaterThanOrEqual(4)
    for (const row of tableRows) {
      expect(row).toContain("fogEnabled=true")
      expect(row.includes(LABEL_FULL) || row.includes(LABEL_FOG_ON)).toBe(true)
    }
    for (const h of md.split("\n").filter((l) => l.startsWith("## 比較表"))) expect(h).toContain("fogEnabled=true")
    // ③全抽出リプレイ
    const replayHeads = md.split("\n").filter((l) => l.startsWith("### ") && l.includes("［"))
    expect(replayHeads.length).toBeGreaterThan(0)
    for (const h of replayHeads) {
      expect(h).toContain("fogEnabled=true")
      expect(h.includes(LABEL_FULL) || h.includes(LABEL_FOG_ON)).toBe(true)
    }
    expect(md).toContain("--board grid6x6_hex")
  })

  it("既存の group 指定は従来どおり（variants なしなら 10 条件の掃引と同じ選択）", () => {
    const suite = runBalanceSweep({ boardId: "grid3x3_hex", group: "econ-treasury", mctsGames: 0, noisyGames: 1, iterations: 1, rolloutSteps: 1, baseSeed: 20261205 })
    expect(suite.variants.map((v) => v.id)).toEqual(["baseline", "econ-treasury-48", "econ-treasury-60"])
  })

  describe("parseSweepVariants", () => {
    it("省略可能な項目を補い、baseline を先頭にしない純粋な配列を返す", () => {
      const out = parseSweepVariants([{ id: "x", label: "X", configOverrides: { moveLimit: 3 } }])
      expect(out).toHaveLength(1)
      expect(out[0]).toMatchObject({ id: "x", label: "X", group: "custom", description: "", fogEnabled: true, configOverrides: { moveLimit: 3 } })
    })
    it("非配列・空配列・要素不備・重複 id・予約 id・不正ルール値・未知キーを分かりやすい Error で拒否する", () => {
      expect(() => parseSweepVariants({})).toThrow(/配列/)
      expect(() => parseSweepVariants([])).toThrow(/1 件以上|空/)
      expect(() => parseSweepVariants([{ label: "a", configOverrides: {} }])).toThrow(/id/)
      expect(() => parseSweepVariants([{ id: "a", configOverrides: {} }])).toThrow(/label/)
      expect(() => parseSweepVariants([{ id: "a", label: "a" }])).toThrow(/configOverrides/)
      expect(() => parseSweepVariants([{ id: "a", label: "a", configOverrides: {} }, { id: "a", label: "b", configOverrides: {} }])).toThrow(/重複/)
      expect(() => parseSweepVariants([{ id: "baseline", label: "a", configOverrides: {} }])).toThrow(/baseline/)
      expect(() => parseSweepVariants([{ id: "a", label: "a", configOverrides: { roundEndVictory: "yes" } }])).toThrow(/roundEndVictory/)
      expect(() => parseSweepVariants([{ id: "a", label: "a", configOverrides: { noSuchKey: 1 } }])).toThrow(/noSuchKey/)
      expect(() => parseSweepVariants([{ id: "a", label: "a", fogEnabled: "no", configOverrides: {} }])).toThrow(/fogEnabled/)
    })
  })

  describe("CLI（npm run sim:balance -- --variants）", () => {
    const run = (args: string[]) => spawnSync(process.execPath, ["src/sim/cli.ts", ...args], { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 })
    const withTmp = (body: string | null, fn: (path: string) => void): void => {
      const dir = mkdtempSync(join(tmpdir(), "m7b-variants-"))
      const path = join(dir, "variants.json")
      try {
        if (body !== null) writeFileSync(path, body, "utf8")
        fn(path)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    it("正しい JSON なら実験盤面で比較実行でき、終了コード 0", () => {
      withTmp(JSON.stringify([{ id: "cli-r6", label: "CLI 条件", configOverrides: { roundEndVictory: true } }]), (path) => {
        const r = run(["--board", "grid6x6_hex", "--variants", path, "--mcts-games", "0", "--noisy-games", "2"])
        expect(r.status).toBe(0)
        expect(r.stdout).toContain("cli-r6（CLI 条件）")
        expect(r.stdout).toContain("fogEnabled=true")
        expect(r.stdout).toContain(LABEL_FOG_ON)
      })
    })

    it("ファイル不在・JSON 構文エラー・非配列・不正ルール値は終了コード 2 で、理由を stderr に出す", () => {
      withTmp(null, (path) => {
        const r = run(["--variants", path])
        expect(r.status).toBe(2)
        expect(r.stderr).toContain("--variants")
      })
      withTmp("{ not json", (path) => expect(run(["--variants", path]).status).toBe(2))
      withTmp("{}", (path) => expect(run(["--variants", path]).status).toBe(2))
      withTmp(JSON.stringify([{ id: "z", label: "z", configOverrides: { roundEndVictory: "yes" } }]), (path) => {
        const r = run(["--variants", path])
        expect(r.status).toBe(2)
        expect(r.stderr).toContain("roundEndVictory")
      })
    })

    it("--board は実験盤面を受け付け、未知の盤面は終了コード 2", () => {
      expect(run(["--board", "grid99x99_hex"]).status).toBe(2)
    })
  })
})

describe("src/sim の境界（experimental-boards.ts を含む）", () => {
  const files = readdirSync(SIM_DIR).filter((n) => n.endsWith(".ts"))
  it("experimental-boards.ts がある", () => {
    expect(files).toContain("experimental-boards.ts")
  })
  for (const file of files) {
    const code = (): string => stripComments(readFileSync(new URL(file, SIM_DIR), "utf8"))
    it(`${file}: Math.random・時刻・DOM・src/web・enum・parameter property が混入していない`, () => {
      const c = code()
      expect(c).not.toMatch(/\bMath\.random\b/)
      expect(c).not.toMatch(/\bDate\.now\b|\bnew\s+Date\b/)
      expect(c).not.toMatch(/\bdocument\b|\bwindow\b/)
      expect(c).not.toMatch(/from\s+["'][^"']*\/web\//)
      expect(c).not.toMatch(/\benum\s+\w+/)
      expect(c).not.toMatch(/constructor\s*\([^)]*\b(?:public|private|protected|readonly)\s+\w+/)
      for (const m of c.matchAll(/from\s+["'](\.[^"']*)["']/g)) expect(m[1]).toMatch(/\.ts$/)
    })
    if (file !== "cli.ts") {
      it(`${file}: Node の IO に依存しない純粋モジュール`, () => {
        const c = code()
        expect(c).not.toMatch(/from\s+["']node:/)
        expect(c).not.toMatch(/\bprocess\b/)
        expect(c).not.toMatch(/\bconsole\./)
      })
    }
  }
  it("createRuleConfig のフラグ検証は sim の variants からも到達する（roundEndVictory を受け付ける）", () => {
    expect(createRuleConfig({ roundEndVictory: true }).roundEndVictory).toBe(true)
  })
})

describe("M7b-fix1 監査指摘の修正", () => {
  const SWEEP = { boardId: "grid3x3_hex", group: "all", mctsGames: 0, noisyGames: 2, iterations: 2, rolloutSteps: 4, baseSeed: 20261205 } as const
  const econFogOff: RuleSweepVariant = {
    id: "econ-treasury-48",
    group: "baseline",
    label: "Sol custom",
    description: "",
    fogEnabled: false,
    configOverrides: { roundEndVictory: true, economicVictoryTreasury: 999 },
  }
  const solOther: RuleSweepVariant = { id: "sol-other", group: "sol", label: "Other", description: "", fogEnabled: true, configOverrides: {} }

  it("Major1: 実験盤面 + track: true の runCell が完了し kills / nearFoeCapital を返す", () => {
    for (const board of ["grid5x5_hex", "grid6x6_hex"]) {
      const rec = runCell({ board, overrides: {}, n: 1, track: true })
      expect(rec).toHaveLength(1)
      expect(typeof rec[0]?.kills).toBe("number")
      expect(typeof rec[0]?.nearFoeCapital).toBe("boolean")
    }
  })

  it("Major2: group baseline のカスタム条件と別グループが両方比較表に出る", () => {
    const md = formatBalanceSweepMarkdown(runBalanceSweep({ ...SWEEP, variants: [econFogOff, solOther] }))
    expect(md).toContain("## 比較表: baseline")
    expect(md).toContain("## 比較表: sol")
  })

  it("Major3: 組み込みと同じ id のカスタム条件でも再現コマンドに --variants が付く", () => {
    const md = formatBalanceSweepMarkdown(runBalanceSweep({ ...SWEEP, variants: [econFogOff, solOther] }))
    const cmds = md.split("\n").filter((l) => l.startsWith("- 再現コマンド") && l.includes("--variant econ-treasury-48"))
    expect(cmds.length).toBeGreaterThan(0)
    for (const c of cmds) expect(c).toContain("--variants <variants.json>")
    const md2 = formatBalanceSweepMarkdown(runBalanceSweep({ ...SWEEP, variants: [econFogOff], variantsPath: "/x/v.json" }))
    expect(md2).toContain("--variants /x/v.json --variant econ-treasury-48")
  })

  it("Minor4: 霧なし条件を含むと矛盾文言が出ず、基準行のない表は先頭行が基準と言わない", () => {
    const withFogOff = formatBalanceSweepMarkdown(runBalanceSweep({ ...SWEEP, variants: [econFogOff, solOther] }))
    expect(withFogOff).not.toContain("該当しない")
    expect(withFogOff).toContain("fogEnabled=false の 1 条件に適用")
    const fogOffTable = withFogOff.split("## ").filter((b) => b.startsWith("比較表: ") && b.includes("observation_only_fog_off"))
    expect(fogOffTable.length).toBeGreaterThan(0)
    for (const t of fogOffTable) {
      expect(t).not.toContain("先頭行が基準")
      expect(t).toContain("baseline 行なし")
    }
    const allOn = formatBalanceSweepMarkdown(runBalanceSweep({ ...SWEEP, variants: [solOther] }))
    expect(allOn).toContain("該当しない")
    expect(allOn).toContain("先頭行が基準")
  })

  it("Minor4/CLI: --variants 指定の再現コマンドに実パスが入り、baseline グループが表に出る", () => {
    const dir = mkdtempSync(join(tmpdir(), "m7b-fix1-"))
    try {
      const path = join(dir, "v.json")
      writeFileSync(path, JSON.stringify([{ ...econFogOff, group: "baseline" }, solOther]), "utf8")
      const r = spawnSync(process.execPath, ["src/sim/cli.ts", "--board", "grid3x3_hex", "--variants", path, "--mcts-games", "0", "--noisy-games", "2", "--iterations", "2", "--rollout-steps", "4"], { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 })
      expect(r.status).toBe(0)
      expect(r.stdout).toContain("## 比較表: baseline")
      expect(r.stdout).toContain(`--variants ${path} --variant econ-treasury-48`)
      expect(r.stdout).not.toContain("該当しない")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("Major1/Reaudit: 空白や特殊文字を含む --variants パス・variant ID はシェル引用され、生成した再現コマンドを実行できる", () => {
    const dir = mkdtempSync(join(tmpdir(), "m7b reaudit-"))
    try {
      const path = join(dir, "variants with space.json")
      const spacedVariant: RuleSweepVariant = { ...econFogOff, id: "custom id", group: "sol" }
      writeFileSync(path, JSON.stringify([spacedVariant]), "utf8")
      const r = spawnSync(
        process.execPath,
        ["src/sim/cli.ts", "--board", "grid3x3_hex", "--variants", path, "--mcts-games", "0", "--noisy-games", "2", "--iterations", "2", "--rollout-steps", "4"],
        { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 },
      )
      expect(r.status).toBe(0)
      const reproLine = r.stdout.split("\n").find((l) => l.startsWith("- 再現コマンド: `") && l.includes("custom id"))
      expect(reproLine).toBeDefined()
      const rawCmd = reproLine!.slice("- 再現コマンド: `".length, -1)
      // npm run sim:balance -- ... を node src/sim/cli.ts ... に置き換えて実際にシェル経由で再実行する
      const shellCmd = rawCmd.replace(/^npm run sim:balance -- /, `${process.execPath} src/sim/cli.ts `)
      const replayRun = spawnSync("sh", ["-c", shellCmd], { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 })
      expect(replayRun.status).toBe(0)
      expect(replayRun.stdout).toContain("variantId: `custom id`")
      expect(replayRun.stdout).toContain("\"economicVictoryTreasury\":999")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  const decodeCommonMarkCodeSpan = (span: string): string => {
    // CommonMark §6.1: 行末は空白へ正規化してから先頭・末尾1スペースを取り除く
    const normalized = span.replace(/\r\n?|\n/g, " ")
    const m = /^(`+)([\s\S]*?)\1$/.exec(normalized)
    expect(m).not.toBeNull()
    let inner = m![2]!
    if (inner.length >= 2 && inner.startsWith(" ") && inner.endsWith(" ") && /[^ ]/.test(inner)) {
      inner = inner.slice(1, -1)
    }
    expect(inner).not.toContain(m![1]!)
    return inner
  }

  it("Minor1/Reaudit2: バッククォートを含む --variants パス・variant ID は CommonMark コードスパンで欠損せずそのまま実行できる", () => {
    const dir = mkdtempSync(join(tmpdir(), "m7b-tick-"))
    try {
      const path = join(dir, "variants `tick`.json")
      const tickId = "custom `tick` id"
      const tickVariant: RuleSweepVariant = { ...econFogOff, id: tickId, group: "sol" }
      writeFileSync(path, JSON.stringify([tickVariant]), "utf8")
      const r = spawnSync(
        process.execPath,
        ["src/sim/cli.ts", "--board", "grid3x3_hex", "--variants", path, "--mcts-games", "0", "--noisy-games", "2", "--iterations", "2", "--rollout-steps", "4"],
        { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 },
      )
      expect(r.status).toBe(0)
      const reproLine = r.stdout.split("\n").find((l) => l.startsWith("- 再現コマンド: ") && l.includes("custom `tick` id"))
      expect(reproLine).toBeDefined()
      const rawCmd = decodeCommonMarkCodeSpan(reproLine!.slice("- 再現コマンド: ".length))
      expect(rawCmd).toContain("--variants ")
      expect(rawCmd).toContain("variants `tick`.json")
      expect(rawCmd).toContain(tickId)
      const shellCmd = rawCmd.replace(/^npm run sim:balance -- /, `${process.execPath} src/sim/cli.ts `)
      const replayRun = spawnSync("sh", ["-c", shellCmd], { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 })
      expect(replayRun.status).toBe(0)
      expect(replayRun.stdout).toContain("\"economicVictoryTreasury\":999")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("Minor1/Reaudit3: バッククォートと改行 LF を含む --variants パス・variant ID は単一行 ANSI-C 引用になり CommonMark 表示から再実行できる", () => {
    const dir = mkdtempSync(join(tmpdir(), "m7b-nl-"))
    try {
      const path = join(dir, "variants `tick`\nline.json")
      const nlId = "custom `tick`\nid"
      const nlVariant: RuleSweepVariant = { ...econFogOff, id: nlId, group: "sol" }
      writeFileSync(path, JSON.stringify([nlVariant]), "utf8")
      const r = spawnSync(
        process.execPath,
        ["src/sim/cli.ts", "--board", "grid3x3_hex", "--variants", path, "--mcts-games", "0", "--noisy-games", "2", "--iterations", "2", "--rollout-steps", "4"],
        { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 },
      )
      expect(r.status).toBe(0)
      const customSection = r.stdout.split("\n### ").find((s) => s.includes("\"economicVictoryTreasury\":999"))
      expect(customSection).toBeDefined()
      const marker = "\n- 再現コマンド: "
      const idx = customSection!.indexOf(marker)
      expect(idx).toBeGreaterThanOrEqual(0)
      const reproSpan = customSection!.slice(idx + marker.length).trimEnd()
      expect(reproSpan).not.toContain("\n")
      const rawCmd = decodeCommonMarkCodeSpan(reproSpan)
      expect(rawCmd).not.toContain("\n")
      const shellCmd = rawCmd.replace(/^npm run sim:balance -- /, `${process.execPath} src/sim/cli.ts `)
      // 再現コマンドの $'...' は dash（Linux の sh）では使えないので bash と明示する
      for (const shBin of ["bash", "zsh"]) {
        const replayRun = spawnSync(shBin, ["-c", shellCmd], { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 })
        expect(replayRun.status).toBe(0)
        expect(replayRun.stdout).toContain("\"economicVictoryTreasury\":999")
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("Major1/Reaudit4: LF と HTML コメントを含む ID・label・group でも文書全体の Markdown 構文を壊さず再現コマンドを再実行できる", () => {
    const dir = mkdtempSync(join(tmpdir(), "m7b-html-"))
    try {
      const path = join(dir, "variants `tick`\nhtml.json")
      const nastyId = "custom `tick`\n<!--\nid"
      const nastyVariant: RuleSweepVariant = {
        ...econFogOff,
        id: nastyId,
        label: "label\n<!--\n|pipe",
        group: "grp\n<!--",
      }
      writeFileSync(path, JSON.stringify([nastyVariant]), "utf8")
      const r = spawnSync(
        process.execPath,
        ["src/sim/cli.ts", "--board", "grid3x3_hex", "--variants", path, "--mcts-games", "0", "--noisy-games", "2", "--iterations", "2", "--rollout-steps", "4"],
        { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 },
      )
      expect(r.status).toBe(0)
      // 行頭に生の HTML コメントや非エスケープ <!-- が残ると CommonMark で後続の再現コマンドがコメント内に飲み込まれる
      expect(r.stdout).not.toMatch(/^\s*<!--/m)
      const outsideCodeSpans = r.stdout.replace(/(?<!\\)(`+)[\s\S]*?\1/g, "")
      expect(outsideCodeSpans).not.toMatch(/(?<!\\)<!--/)
      const customSections = r.stdout.split("\n### ").filter((s) => s.includes("\"economicVictoryTreasury\":999"))
      expect(customSections.length).toBeGreaterThan(0)
      const marker = "\n- 再現コマンド: "
      for (const sec of customSections) {
        const idx = sec.indexOf(marker)
        expect(idx).toBeGreaterThanOrEqual(0)
        const reproLine = sec.slice(idx + marker.length).split("\n")[0]!
        const rawCmd = decodeCommonMarkCodeSpan(reproLine)
        expect(rawCmd).not.toContain("\n")
        const shellCmd = rawCmd.replace(/^npm run sim:balance -- /, `${process.execPath} src/sim/cli.ts `)
        // 再現コマンドの $'...' は dash（Linux の sh）では使えないので bash と明示する
        for (const shBin of ["bash", "zsh"]) {
          const replayRun = spawnSync(shBin, ["-c", shellCmd], { cwd: ROOT.pathname, encoding: "utf8", timeout: 120_000 })
          expect(replayRun.status).toBe(0)
          expect(replayRun.stdout).toContain("\"economicVictoryTreasury\":999")
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("Minor6: boards-symmetry.ts は先頭に情報前提 該当なし 全文を出力し、README にも全文が記載される", () => {
    const expectedLine = "情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）"
    const r = spawnSync(process.execPath, ["scripts/balance-research/boards-symmetry.ts"], { cwd: ROOT.pathname, encoding: "utf8", timeout: 60_000 })
    expect(r.status).toBe(0)
    expect(r.stdout.split("\n")[0]).toBe(expectedLine)
    expect(readFileSync(new URL("scripts/balance-research/README.md", ROOT), "utf8")).toContain(expectedLine)
  })
})
