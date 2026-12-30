// M14-WP6 Pass 1B: 案1 UX（2ステップ導入・島フレーバー・AssetPack・霧非漏洩の予測・5層 Z-order・ReplayRecord 出力）の契約テスト。
// 旧 DOM 契約（5セクション縦積み・タイル内5行テキスト）は web-board / web-m6a / web-m11 側で新契約へ移行済み。ここは新規の受け入れ契約を固定する。
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import type { FactionEmblem } from "../../src/core/effects.ts"
import { createInitialStateFromIsland, replayRecord } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { M5C_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { AssetSlotEntry } from "../../src/web/asset-pack.ts"

// AssetPackManifest の差し替え: 未生成スロット（既定）では実体の resolveAssetSlot をそのまま使い、テストが override.slots を埋めたときだけ上書きする。
const override = vi.hoisted(() => ({ slots: {} as Record<string, AssetSlotEntry> }))
vi.mock("../../src/web/asset-pack.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/web/asset-pack.ts")>()
  return {
    ...actual,
    resolveAssetSlot: (islandId: string | null | undefined, logicalId: string) => override.slots[logicalId] ?? actual.resolveAssetSlot(islandId, logicalId),
    resolveAssetSlotHref: (islandId: string | null | undefined, logicalId: string, options?: Parameters<typeof actual.resolveAssetSlotHref>[2]) => {
      const slot = override.slots[logicalId]
      return slot === undefined ? actual.resolveAssetSlotHref(islandId, logicalId, options) : slot.spritePath
    },
  }
})

const { ASSET_PACKS, LOGICAL_ASSET_IDS, renderIslandPreviewSvg, resolveAssetSlot } = await import("../../src/web/asset-pack.ts")
const { buildBoardView, describeSelection, predictFirstStrikeDamage, predictRangedDamage, renderBoardSvg, renderContextDockHtml, renderEconomyHudHtml, renderEmblemsHtml, renderGoalStripHtml, renderRuinsChoiceOptionsHtml } = await import("../../src/web/board.ts")
const { formatBuildButtonLabel, formatEventMessage, formatRecruitButtonLabel } = await import("../../src/web/messages.ts")
const controller = await import("../../src/web/controller.ts")
const { ALL_ISLAND_IDS, ARCHIPELAGO_ISLAND_IDS, ARCHIVE_ISLAND_IDS, ISLAND_FLAVORS, getIslandFlavor } = await import("../../src/web/flavors/index.ts")
const { BOARD_TERRAIN_KEYS } = await import("../../src/web/flavors/types.ts")
const screens = await import("../../src/web/screens.ts")
const { FOCUS_ORDER } = await import("../../src/web/focus.ts")

type AppState = import("../../src/web/controller.ts").AppState
const {
  ISLAND_NONE_CIVILIZATION,
  advanceAiTurn,
  availableActions,
  backToArchipelago,
  buildCombatPrediction,
  buildEconomyHud,
  clickOrActivateTile,
  createAppState,
  describeTileDetail,
  exportReplayRecord,
  observeApp,
  openIslandSetup,
  predictCombatFromObservation,
  predictSelectionCombat,
  publicRulesetForGame,
  returnToIslandSetup,
  setAiProfile,
  setCivilization,
  setMatchMode,
  setViewMode,
  startIslandMatch,
} = controller

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")
const tileGroup = (svg: string, id: number): string => {
  const start = svg.indexOf(`<g data-tile-id="${id}"`)
  return svg.slice(start, svg.indexOf("</g>", start) + 4)
}
const ISLANDS = ["astral_sanctuary", "ferro_cogs", "spore_veins"] as const

describe("Step 1 → Step 2 → 本編の導線（2ステップ導入）", () => {
  const boot = (): AppState => setMatchMode(createAppState({ screen: "archipelago", islandId: "astral_sanctuary" }), "human-vs-ai")

  it("起動は群島セレクト・既定の島は星冠の白亜神域・既定の対戦モードは human-vs-ai", () => {
    const app = boot()
    expect(app.screen).toBe("archipelago")
    expect(app.islandId).toBe("astral_sanctuary")
    expect(app.matchMode).toBe("human-vs-ai")
    expect(app.boardZoom).toBe("fit")
  })

  it("Step 1: 3島カード＋互換アーカイブ（古典地中海）があり、各カードにキービジュアル・副題・キャッチ・タグ・差分・所要時間を含む", () => {
    expect([...ARCHIPELAGO_ISLAND_IDS]).toEqual([...ISLANDS])
    expect([...ARCHIVE_ISLAND_IDS]).toEqual(["classic_mediterranean"])
    const cards = screens.renderIslandCardsHtml()
    expect(cards.match(/<button\b[^>]*class="island-card"/g)).toHaveLength(3)
    expect(cards).not.toContain('data-island-id="classic_mediterranean"')
    for (const id of ISLANDS) {
      const f = getIslandFlavor(id)
      expect(cards).toContain(`data-island-id="${id}"`)
      expect(cards).toContain(renderIslandPreviewSvg(id))
      for (const text of [f.title, f.englishTitle, f.tagline, f.ruleSummary, ...f.featureTags]) expect(cards, text).toContain(text)
      expect(f.estimatedTime).toBe("10ターン / 約5分")
      expect(cards).toContain(f.estimatedTime)
    }
    const archive = screens.renderArchiveCardsHtml()
    expect(archive).toContain('data-island-id="classic_mediterranean"')
    expect(archive).toContain('data-archive="true"')
    expect(archive).toContain(getIslandFlavor("classic_mediterranean").title)
  })

  it("カード選択で Step 2（island-setup）へ進み、文明はその島の無印へリセットされ、1クリックで Step 1 へ戻れる", () => {
    for (const id of [...ISLANDS, "classic_mediterranean"] as const) {
      const setup = openIslandSetup(boot(), id)
      expect(setup.screen).toBe("setup")
      expect(setup.islandId).toBe(id)
      expect(setup.civilizations).toEqual({ A: ISLAND_NONE_CIVILIZATION[id], B: ISLAND_NONE_CIVILIZATION[id] })
      const back = backToArchipelago(setup)
      expect(back.screen).toBe("archipelago")
      expect(back.islandId).toBe(id)
    }
  })

  it("島を選び直すと文明は新しい島の無印へ戻り、別島の文明は混在できない（選べない・カードにも出ない）", () => {
    let app = openIslandSetup(boot(), "astral_sanctuary")
    app = setCivilization(app, "A", "astral_military")
    expect(app.civilizations.A).toBe("astral_military")
    // 別島の文明 ID は構造的に拒否される（同一参照＝無変更）。
    expect(setCivilization(app, "A", "spore_military")).toBe(app)
    expect(setCivilization(app, "B", "ferro_economic")).toBe(app)
    app = openIslandSetup(backToArchipelago(app), "spore_veins")
    expect(app.civilizations).toEqual({ A: "spore_none", B: "spore_none" })
    for (const id of ISLANDS) {
      const own = Object.keys(getIslandFlavor(id).civilizations)
      expect(own).toHaveLength(5)
      const html = screens.renderCivCardsHtml(id, own[0] as string)
      expect([...html.matchAll(/data-civ-id="([^"]+)"/g)].map((m) => m[1])).toEqual(own)
      for (const other of ISLANDS.filter((x) => x !== id)) {
        for (const foreign of Object.keys(getIslandFlavor(other).civilizations)) expect(html).not.toContain(`data-civ-id="${foreign}"`)
      }
    }
  })

  it("Step 2 の対戦モードは4種（既定 human-vs-ai が押下済み）、AI 傾向は4種を選べ、出陣で本編（playing）が始まる", () => {
    const pills = screens.renderMatchModePillsHtml("human-vs-ai")
    expect([...pills.matchAll(/data-setup-mode="([^"]+)"/g)].map((m) => m[1])).toEqual(["human-vs-ai", "human-vs-human", "ai-vs-human", "ai-vs-ai"])
    expect(pills).toMatch(/data-setup-mode="human-vs-ai" aria-pressed="true"/)
    for (const profile of ["balanced", "aggressive", "science", "economic"] as const) expect(setAiProfile(openIslandSetup(boot(), "ferro_cogs"), profile).aiProfile).toBe(profile)
    let app = openIslandSetup(boot(), "ferro_cogs")
    app = setCivilization(app, "A", "ferro_military")
    const started = startIslandMatch(app)
    expect(started.screen).toBe("playing")
    expect(started.islandId).toBe("ferro_cogs")
    expect(started.civilizations.A).toBe("ferro_military")
    expect(started.replayCommands).toEqual([])
    expect(started.game.status).toBe("Playing")
    expect(started.game.islandId).toBe("ferro_cogs")
    // 結果画面から同じ島のセットアップへ戻る（島・文明は保持）。
    const again = returnToIslandSetup(started)
    expect(again.screen).toBe("setup")
    expect(again.civilizations.A).toBe("ferro_military")
  })

  it("index.html と main.ts が2ステップの配線を持つ（画面 ID・カード委譲・出陣・テーマ同期・音響プリセット・ズーム既定 fit）", () => {
    const html = read("index.html")
    for (const id of ["archipelago-screen", "island-setup-screen", "game-screen", "island-cards", "archive-cards", "island-back", "island-start", "setup-modes", "setup-ai-profile"]) expect(html).toContain(`id="${id}"`)
    expect(html).toMatch(/<button id="island-back" type="button">← 群島に戻る<\/button>/)
    expect(html).toContain("出陣する")
    const main = read("src/web/main.ts")
    for (const word of ["screen: \"archipelago\"", "islandId: \"astral_sanctuary\"", "openIslandSetup", "startIslandMatch", "backToArchipelago", "themeTokens", "setAudioPreset", "audioPreset", "document.documentElement", "dataset.island"]) {
      expect(main, word).toContain(word)
    }
    expect(main).not.toMatch(/new\s+(webkit)?AudioContext/)
  })
})

describe("4島の IslandFlavorDefinition（必須定義の完備）", () => {
  const facilityTypes = ["Economic", "Science", "Defense"] as const
  const techs = ["Combat", "Navigation", "Domestic", "Medieval"] as const

  it("ISLAND_FLAVORS は4島を持ち、群島の順序と互換アーカイブが一致する", () => {
    expect(Object.keys(ISLAND_FLAVORS).sort()).toEqual([...ALL_ISLAND_IDS].sort())
  })

  for (const id of ALL_ISLAND_IDS) {
    it(`${id}: 5文明・資源・施設・技術・遺跡三択・ガイド・エピローグ・オーディオプリセット・テーマ・盤面パレットが揃い、core の Ruleset と整合する`, () => {
      const f = getIslandFlavor(id)
      const manifest = getCoreIslandManifest(id)
      const civIds = Object.keys(f.civilizations)
      expect(civIds).toHaveLength(5)
      // 文明 ID は core の Ruleset の文明と1対1。
      expect(civIds.sort()).toEqual(Object.keys(manifest.ruleset.civilizations).sort())
      for (const civ of Object.values(f.civilizations)) for (const text of [civ.title, civ.emblem, civ.tagline, civ.lore, civ.strategyHint]) expect(text.length).toBeGreaterThan(0)
      for (const fac of facilityTypes) expect(f.facilityLabels[fac].title.length).toBeGreaterThan(0)
      for (const tech of techs) expect(f.techLabels[tech].title.length).toBeGreaterThan(0)
      expect(Object.keys(f.resourceLabels).length).toBeGreaterThanOrEqual(1)
      for (const slot of new Set(Object.values(manifest.scenario.resourceSlots))) expect(f.resourceLabels, `資源スロット ${slot}`).toHaveProperty(slot)
      expect(Object.keys(f.ruins).length).toBeGreaterThanOrEqual(3)
      expect(f.ruleGuideSections.length).toBeGreaterThanOrEqual(3)
      expect(["mediterranean", "astral", "ferro", "spore"]).toContain(f.audioPreset)
      for (const key of BOARD_TERRAIN_KEYS) {
        expect(f.boardPalette.terrain[key]).toMatch(/^#/)
        expect(f.boardPalette.memoryFill[key]).toMatch(/^#/)
      }
      for (const [k, v] of Object.entries(f.themeTokens)) if (k !== "colorScheme") expect(v, k).toMatch(/^#/)
      expect(["dark", "light"]).toContain(f.themeTokens.colorScheme)
      expect(f.estimatedTime).toBe("10ターン / 約5分")
      expect(f.featureTags.length).toBeGreaterThanOrEqual(2)
      // エピローグ: 勝敗・引き分けの全パターンで title/subtitle/body を返す。
      const civs = { A: civIds[0] as string, B: civIds[1] as string }
      for (const [winner, reason] of [["WinnerA", "CapitalFall"], ["WinnerB", "ScienceVictory"], ["WinnerA", "EconomicVictory"], ["Draw", "TurnLimit"]] as const) {
        const e = f.formatVictoryEpilogue(winner, reason as never, civs)
        expect(e.title.length, `${winner}/${reason}`).toBeGreaterThan(0)
        expect(e.body.length).toBeGreaterThan(0)
      }
    })
  }

  it("WP-5 確定値の文言: 島ごとの基準差分サマリが core の Ruleset 確定値（経済の接続数・資金・技術コスト）と一致する", () => {
    for (const id of ["astral_sanctuary", "ferro_cogs", "spore_veins"] as const) {
      const cfg = getCoreIslandManifest(id).ruleset.baseConfig
      const f = getIslandFlavor(id)
      const text = [f.ruleSummary, ...f.ruleGuideSections.flatMap((s) => s.items)].join("\n")
      expect(text, `${id}: 経済の接続数`).toContain(String(cfg.economicVictoryTiles))
      expect(text, `${id}: 経済の資金`).toContain(String(cfg.economicVictoryTreasury))
    }
    const ferro = getCoreIslandManifest("ferro_cogs").ruleset.baseConfig
    expect(getIslandFlavor("ferro_cogs").ruleSummary).toContain(`接続${ferro.economicVictoryTiles}＆資金${ferro.economicVictoryTreasury}`)
    expect(getIslandFlavor("ferro_cogs").ruleSummary).toContain(`コスト${ferro.medievalTechCost}`)
    const spore = getCoreIslandManifest("spore_veins").ruleset.baseConfig
    expect(getIslandFlavor("spore_veins").ruleSummary).toContain(`接続${spore.economicVictoryTiles}＆資金${spore.economicVictoryTreasury}`)
  })
})

describe("AssetPackManifest: 未生成スロットは null でベクター SVG にフォールバックし、登録済みなら <image>、Unexplored は画像を描かない", () => {
  const playing = (islandId: (typeof ISLANDS)[number] = "astral_sanctuary"): AppState => createAppState({ islandId, screen: "playing", viewMode: "God" })
  const reset = (): void => {
    for (const key of Object.keys(override.slots)) delete override.slots[key]
  }

  it("3島の pack は必須15（平地・海を含む）＋探索済遺跡を静的登録し、未知島は resolveAssetSlot が null", () => {
    expect(LOGICAL_ASSET_IDS.length).toBe(16)
    for (const id of ISLANDS) {
      expect(ASSET_PACKS[id].islandId).toBe(id)
      for (const logical of LOGICAL_ASSET_IDS) expect(resolveAssetSlot(id, logical), `${id}/${logical}`).not.toBeNull()
      for (const logical of ["terrain.plain", "terrain.sea"]) {
        const slot = resolveAssetSlot(id, logical)
        expect(slot?.memorySpritePath, `${id}/${logical} memory`).toMatch(/_memory\.png$/)
      }
    }
    expect(resolveAssetSlot("unknown_island", "terrain.plain")).toBeNull()
    expect(resolveAssetSlot(null, "terrain.plain")).toBeNull()
  })

  it("3島の平地・海は視界内と記憶の両方で六角クリップ付き <image> を敷き、記憶では _memory.png を使う", () => {
    reset()
    for (const id of ISLANDS) {
      const visible = renderBoardSvg(buildBoardView(playing(id)))
      const fog = renderBoardSvg(buildBoardView(createAppState({ islandId: id, screen: "playing", viewMode: "A" })))
      for (const [kind, file] of [["Plain", "terrain_plain"], ["Sea", "terrain_sea"]] as const) {
        const tag = new RegExp(`<image data-terrain-art="${kind}" href="\\./assets/packs/${id}/${file}\\.png"[^>]*preserveAspectRatio="xMidYMid slice" clip-path="url\\(#hex-ground-clip-\\d+\\)"`)
        expect(visible, `${id}/${kind} visible`).toMatch(tag)
      }
      expect(visible).toContain("<clipPath")
      expect(visible).not.toContain("<rect")
      // 記憶表示: 全マスを Explored（視界外の探索済み）へ差し替えた観測で描き、_memory.png の <image> が出ることを確認する。
      const base = buildBoardView(playing(id))
      const tiles = Object.fromEntries(Object.entries(base.obs.tiles).map(([k, t]) => [k, { ...t, visibility: "Explored" as const }]))
      const memorySvg = renderBoardSvg({ ...base, obs: { ...base.obs, tiles } } as typeof base)
      for (const [kind, file] of [["Plain", "terrain_plain"], ["Sea", "terrain_sea"]] as const) {
        expect(memorySvg, `${id}/${kind} memory`).toMatch(new RegExp(`<image data-terrain-art="${kind}" href="\\./assets/packs/${id}/${file}_memory\\.png"`))
        expect(memorySvg).not.toMatch(new RegExp(`<image data-terrain-art="${kind}" href="\\./assets/packs/${id}/${file}\\.png"`))
      }
      expect(fog).toContain("<image")
    }
  })

  it("未登録スロット（古典地中海の地形・首都・駒）ではベクター SVG（polygon / path / circle）へフォールバックし <rect> を出さない", () => {
    reset()
    const classicSvg = renderBoardSvg(buildBoardView(createAppState({ islandId: "classic_mediterranean", screen: "playing", viewMode: "God" })))
    expect(classicSvg).toContain("<polygon")
    expect(classicSvg).toContain("data-terrain-art=")
    expect(classicSvg).toContain('data-capital-art="A"')
    expect(classicSvg).not.toContain("<rect")
    for (const id of ISLANDS) {
      const svg = renderBoardSvg(buildBoardView(playing(id)))
      expect(svg).toContain("<image")
      expect(svg).toContain("<polygon")
      expect(svg).toContain("data-terrain-art=")
      expect(svg).not.toContain("<rect")
    }
    expect(read("src/web/asset-pack.ts")).not.toMatch(/\bfetch\(/)
  })

  it("スロットに spritePath を登録した manifest では <image href=...> を描く（地形・駒）。Unexplored のタイルには画像を絶対に描かない", () => {
    reset()
    const sprite = (path: string): AssetSlotEntry => ({ spritePath: path, width: 64, height: 64, anchor: [32, 32], bounds: { w: 60, h: 52 }, camera: "top_down" })
    override.slots["terrain.plain"] = sprite("./assets/packs/test/plain.png")
    override.slots["unit.default"] = sprite("./assets/packs/test/unit.png")
    try {
      const app = playing()
      const svg = renderBoardSvg(buildBoardView(app))
      expect(svg).toMatch(/<image [^>]*data-terrain-art="Plain"[^>]*href="\.\/assets\/packs\/test\/plain\.png"/)
      expect(svg).toMatch(/<image [^>]*data-unit-art="A0"[^>]*href="\.\/assets\/packs\/test\/unit\.png"/)
      // 霧視点（A）: 未探索タイルの <g> に画像は入らず、霧テクスチャのみ。
      const fog = createAppState({ islandId: "astral_sanctuary", screen: "playing", viewMode: "A" })
      const fogSvg = renderBoardSvg(buildBoardView(fog))
      const unexplored = [...fogSvg.matchAll(/<g data-tile-id="(\d+)" data-visibility="Unexplored"/g)].map((m) => Number(m[1]))
      expect(unexplored.length).toBeGreaterThan(10)
      for (const id of unexplored) expect(tileGroup(fogSvg, id), `#${id}`).not.toContain("<image")
      // 可視タイルには画像が出ている（登録が効いている）。
      expect(fogSvg).toContain("<image")
      // 画像の有無でヘクスの当たり判定（role=button・data-tile-id）は変わらない。
      expect(fogSvg.match(/role="button"/g)).toHaveLength(36)
    } finally {
      reset()
    }
  })
})

describe("霧非漏洩の予測（B-04）: 公開観測が同一で隠れた状態だけ異なる2状態で、盤面・予測・ドックが完全一致する", () => {
  const shell: FactionEmblem = { emblemId: "emblem_shell", labelKey: "emblem.shell", effect: { kind: "CombatDefMod", delta: 1, scope: "faction", appliesTo: "all", stackKey: "emblem_shell" } }
  const craft = (s: EngineState, patch: Partial<EngineState>): EngineState => freezeState({ ...s, ...patch })

  /** spore_veins・A 視点（霧あり）。A0 の隣（視界内）に B1 を置いて近接・遠距離予測の対象にする。 */
  const scene = (hidden: "plain" | "variant"): { app: AppState; target: number; hiddenTile: number } => {
    const base = createAppState({ islandId: "spore_veins", screen: "playing", viewMode: "A" })
    let game = base.game
    const target = game.board.graph.neighbors(game.units.A0.pos).find((t) => game.board.graph.getTerrain(t) === "Land" && !Object.values(game.units).some((u) => u.pos === t))
    if (target === undefined) throw new Error("標的マスがない")
    game = craft(game, { units: { ...game.units, B1: { ...game.units.B1, pos: target, stationedAtTurnStart: target, hp: 3 } } })
    // A 視点で未探索の甲殻菌床マス（spore_chitin）。
    const obs0 = controller.observeApp({ ...base, game })
    const hiddenTile = Number(Object.entries(getCoreIslandManifest("spore_veins").scenario.resourceSlots).find(([t, slot]) => slot === "spore_chitin" && obs0.tiles[Number(t)]?.visibility === "Unexplored")?.[0])
    if (!Number.isFinite(hiddenTile)) throw new Error("未探索の甲殻菌床マスがない")
    if (hidden === "variant") {
      game = craft(game, {
        tiles: { ...game.tiles, [hiddenTile]: { ...game.tiles[hiddenTile], resourceSlotId: "spore_nectar" } },
        factionEmblems: { A: [], B: [shell] },
        config: createRuleConfig({ ...game.config, rngSeed: 987654321 }),
        rngState: (game.rngState + 12345) >>> 0,
      })
    }
    const app = clickOrActivateTile({ ...base, game, cursorTile: target }, game.units.A0.pos)
    return { app: { ...app, cursorTile: target }, target, hiddenTile }
  }

  const a = scene("plain")
  const b = scene("variant")

  it("前提: 真状態は異なる（未探索の資源スロット・敵の非公開紋章・rngSeed/rngState）が、A の観測は同一で A0 が選択されている", () => {
    expect(a.app.game.tiles[a.hiddenTile].resourceSlotId).toBe("spore_chitin")
    expect(b.app.game.tiles[b.hiddenTile].resourceSlotId).toBe("spore_nectar")
    expect(a.app.game.factionEmblems?.B).not.toEqual(b.app.game.factionEmblems?.B)
    expect(a.app.game.config.rngSeed).not.toBe(b.app.game.config.rngSeed)
    expect(a.app.game.rngState).not.toBe(b.app.game.rngState)
    expect(controller.observeApp(a.app)).toEqual(controller.observeApp(b.app))
    expect(a.app.selectedUnitId).toBe("A0")
    expect(controller.observeApp(a.app).tiles[a.hiddenTile]?.visibility).toBe("Unexplored")
  })

  it("renderBoardSvg が 1 ビットも変わらず完全一致し、秘匿値（資源スロット ID・紋章・シード）を含まない", () => {
    const svgA = renderBoardSvg(buildBoardView(a.app))
    const svgB = renderBoardSvg(buildBoardView(b.app))
    expect(svgA).toBe(svgB)
    // 未探索の甲殻菌床マスには資源の手がかり（スロット名・資源記号）が一切ない。可視の資源マスは自分の観測として表示してよい。
    for (const hiddenSlot of ["spore_chitin", "spore_nectar", "spore_sac"]) expect(tileGroup(svgA, a.hiddenTile), hiddenSlot).not.toContain(hiddenSlot)
    expect(tileGroup(svgA, a.hiddenTile)).toContain('data-visibility="Unexplored"')
    expect(tileGroup(svgA, a.hiddenTile)).not.toContain("data-terrain-art")
    for (const secret of ["emblem_shell", "emblem.shell", "987654321", String(a.app.game.config.rngSeed)]) expect(svgA, secret).not.toContain(secret)
  })

  it("predictSelectionCombat（近接・遠距離・BreakdownEntry[] を含む）が完全一致し、hasHiddenUncertainty は確定値を出さない側に倒れる", () => {
    const pa = predictSelectionCombat(a.app, a.target)
    const pb = predictSelectionCombat(b.app, b.target)
    expect(pa).not.toBeNull()
    expect(pa).toEqual(pb)
    expect(pa?.breakdown.length).toBeGreaterThan(0)
    expect(pa?.breakdown).toEqual(pb?.breakdown)
    expect(pa?.counterBreakdown).toEqual(pb?.counterBreakdown)
    expect(pa?.hasHiddenUncertainty).toBe(pb?.hasHiddenUncertainty)
    expect(JSON.stringify(pa)).not.toMatch(/emblem_shell|spore_chitin|spore_nectar/)
  })

  it("renderContextDockHtml・紋章チップ・ゴールストリップ・経済 HUD が完全一致し、敵の非公開紋章・シードを出さない", () => {
    const dockA = renderContextDockHtml(a.app)
    expect(dockA).toBe(renderContextDockHtml(b.app))
    expect(dockA).toContain("先制ダメージ")
    expect(renderEmblemsHtml(a.app)).toBe(renderEmblemsHtml(b.app))
    expect(renderGoalStripHtml(a.app)).toBe(renderGoalStripHtml(b.app))
    const hudA = renderEconomyHudHtml(buildEconomyHud(a.app.game, "A"))
    expect(hudA).toBe(renderEconomyHudHtml(buildEconomyHud(b.app.game, "A")))
    for (const html of [dockA, renderEmblemsHtml(a.app), renderGoalStripHtml(a.app), hudA]) {
      for (const secret of ["emblem_shell", "spore_chitin", "987654321", String(a.app.game.config.rngSeed)]) expect(html, secret).not.toContain(secret)
    }
    expect(renderEmblemsHtml(b.app)).not.toContain('data-side="opponent"')
  })

  it("rngSeed は全公開（God・決着後）のときだけ HUD に出る。霧の進行中（A 視点）の DOM には出さない", () => {
    const seed = String(a.app.game.config.rngSeed)
    expect(renderEconomyHudHtml(buildEconomyHud(a.app.game, "A"))).not.toContain(seed)
    expect(renderEconomyHudHtml(buildEconomyHud(a.app.game, "God"))).toContain(seed)
  })
})

describe("5層 Z-order と現在/予定状態の記号（<title>・ネスト <g> ゼロ）", () => {
  /** 首都・自領・道・施設・資源・遺跡・部隊を持つマスを作る（astral・God 視点）。 */
  const richScene = (): { app: AppState; tile: number } => {
    const base = createAppState({ islandId: "astral_sanctuary", screen: "playing", viewMode: "God" })
    const a0 = base.game.units.A0
    const tile = base.game.board.graph.neighbors(a0.pos).find((t) => base.game.board.graph.getTerrain(t) === "Land") as number
    const tiles = { ...base.game.tiles, [tile]: { ...base.game.tiles[tile], owner: "A" as const, hasRoad: true, traffic: 3, facilities: ["Economic", "Defense"] as const, harvestedThisTurn: true } }
    const units = { ...base.game.units, A1: { ...base.game.units.A1, pos: tile, hp: 2 } }
    return { app: { ...base, game: freezeState({ ...base.game, tiles, units }) }, tile }
  }

  it("全タイルは <title> を先頭に持つ1階層の <g>。盤面 SVG にネストした <g> はゼロ（ボタン数＝<g> 数）", () => {
    for (const islandId of ISLANDS) {
      const svg = renderBoardSvg(buildBoardView(createAppState({ islandId, screen: "playing", viewMode: "A" })))
      expect(svg.match(/<g\b/g)).toHaveLength(36)
      expect(svg.match(/<\/g>/g)).toHaveLength(36)
      expect(svg.match(/<title>/g)).toHaveLength(36)
      for (const id of Array.from({ length: 36 }, (_, i) => i)) {
        const group = tileGroup(svg, id)
        expect(group.match(/<g\b/g), `#${id}`).toHaveLength(1)
        expect(group, `#${id}`).toMatch(/^<g [^>]*role="button"[^>]*><title>[^<]+<\/title>/)
      }
    }
  })

  it("描画順（下→上）: ①地形アート → ②領有ティント・道路 → ③施設・首都バッジ → ④部隊（ハロー→台座→HPセグメント）。霧では ⑤ 以外の画像を出さない", () => {
    const { app, tile } = richScene()
    const group = tileGroup(renderBoardSvg(buildBoardView(app)), tile)
    const idx = (needle: string): number => group.indexOf(needle)
    const order = ["<polygon", 'fill="#60a5fa" fill-opacity="0.12"', 'data-road-art="road"', 'data-facility-icon="Economic"', 'class="unit-halo', 'data-unit="A1"', "<line"]
    const positions = order.map(idx)
    expect(positions.every((p) => p >= 0), JSON.stringify(positions)).toBe(true)
    expect(positions).toEqual([...positions].sort((x, y) => x - y))
    expect(group).toContain('data-owner="A"')
    // 平地では 地形アート → 道路 の順（地形が最下層）。
    const plainApp: AppState = { ...app, game: freezeState({ ...app.game, tiles: { ...app.game.tiles, [tile]: { ...app.game.tiles[tile], feature: "Plain" as const, resourceSlotId: null } } }) }
    const plain = tileGroup(renderBoardSvg(buildBoardView(plainApp)), tile)
    expect(plain.indexOf("data-terrain-art=")).toBeGreaterThan(plain.indexOf('fill-opacity="0.12"'))
    expect(plain.indexOf("data-terrain-art=")).toBeLessThan(plain.indexOf('data-road-art="road"'))
  })

  it("現在領有は塗り＋実/破線外枠、領有予定は点滅リング＋小旗、回復予定は HP バー末尾の緑の点滅セグメント。いずれも <title> に明記", () => {
    const base = createAppState({ islandId: "astral_sanctuary", screen: "playing", viewMode: "God" })
    // 領有予定: 自軍部隊が非自領の陸マスへ滞在。
    const a0 = base.game.units.A0
    const empty = base.game.board.graph.neighbors(a0.pos).find((t) => base.game.board.graph.getTerrain(t) === "Land" && base.game.tiles[t].owner === null) as number
    const moved = clickOrActivateTile(clickOrActivateTile(base, a0.pos), empty)
    const svg = renderBoardSvg(buildBoardView(moved))
    const planned = tileGroup(svg, empty)
    expect(planned).toContain('class="plan-ring fx-blink"')
    expect(planned).toMatch(/data-plan-flag="A"/)
    expect(planned).toMatch(/<title>[^<]*手番終了時に領有予定/)
    // 通過しただけ・元の自領には出さない。
    expect(tileGroup(svg, a0.pos)).not.toContain("plan-ring")
    // 回復予定: 負傷した自軍部隊が接続領に滞在。
    const hurt: AppState = { ...base, game: freezeState({ ...base.game, units: { ...base.game.units, A0: { ...base.game.units.A0, hp: 2 } } }) }
    const healTile = tileGroup(renderBoardSvg(buildBoardView(hurt)), a0.pos)
    expect(healTile).toContain('class="heal-seg fx-blink"')
    expect(healTile).toMatch(/<title>[^<]*手番末に回復予定/)
    expect(healTile).toContain(">+1<")
    // A は実線・B は破線（色覚非依存）。
    const owners = renderBoardSvg(buildBoardView(base))
    expect(tileGroup(owners, a0.pos)).not.toContain('stroke-dasharray="6 3"')
    expect(tileGroup(owners, a0.pos)).toMatch(/data-owner-ring="A"[^>]*stroke="#60a5fa"/)
    const bCapital = Object.values(base.game.units).find((u) => u.owner === "B")!.pos
    expect(tileGroup(owners, bCapital)).toMatch(/data-owner-ring="B"[^>]*stroke-dasharray="6 3"/)
  })

  it("index.html にフィードバックアニメのクラスと prefers-reduced-motion の停止指定がある", () => {
    const html = read("index.html")
    for (const cls of [".fx-blink", ".fx-pulse", ".unit-halo", ".plan-ring", ".heal-seg"]) expect(html, cls).toContain(cls)
    const reduced = html.slice(html.indexOf("@media (prefers-reduced-motion: reduce)"))
    expect(reduced).toMatch(/\.fx-blink[^{]*\{[^}]*animation:\s*none/)
  })
})

describe("ReplayRecord の出力: 対局完了後の再生一致と、霧の進行中に出さない境界", () => {
  const playToEnd = (islandId: "astral_sanctuary" | "spore_veins"): AppState => {
    let app = startIslandMatch(setMatchMode(openIslandSetup(createAppState({ screen: "archipelago", islandId }), islandId), "ai-vs-ai"))
    for (let i = 0; i < 40 && app.game.status === "Playing"; i++) app = advanceAiTurn(app)
    return app
  }

  for (const islandId of ["astral_sanctuary", "spore_veins"] as const) {
    it(`${islandId}: AI 対 AI で決着まで進め、exportReplayRecord を replayRecord で再生すると最終状態が一致する`, () => {
      const app = playToEnd(islandId)
      expect(app.game.status).toBe("Finished")
      const record = exportReplayRecord(app)
      expect(record).not.toBeNull()
      expect(record?.islandId).toBe(islandId)
      expect(record?.commands.length).toBeGreaterThan(0)
      expect(record?.rngSeed).toBe(app.game.config.rngSeed)
      const replayed = replayRecord(record!, getCoreIslandManifest).state
      expect(replayed.status).toBe("Finished")
      expect(replayed.winner).toBe(app.game.winner)
      expect(replayed.victoryReason).toBe(app.game.victoryReason)
      expect(replayed.tiles).toEqual(app.game.tiles)
      expect(replayed.units).toEqual(app.game.units)
      expect(replayed.rngState).toBe(app.game.rngState)
      // JSON 往復しても再生できる（クリップボードへの出力と同じ形）。
      const viaJson = replayRecord(JSON.parse(JSON.stringify(record)), getCoreIslandManifest).state
      expect(viaJson.rngState).toBe(app.game.rngState)
    })
  }

  it("互換経路（島なし）の対局は ReplayRecord を出さない。やり直し・島切替・出陣でコマンド列がリセットされる", () => {
    expect(exportReplayRecord(createAppState("grid6x6_hex"))).toBeNull()
    const app = playToEnd("astral_sanctuary")
    expect(startIslandMatch(app).replayCommands).toEqual([])
    expect(controller.restartGame(app).replayCommands).toEqual([])
    expect(openIslandSetup(app, "ferro_cogs").replayCommands).toEqual([])
  })

  it("main.ts の出力ボタンは Finished または God のときだけ表示・有効で、押下時にも再確認し、それ以外は出力欄を空にする", () => {
    const main = read("src/web/main.ts")
    expect(main).toMatch(/function replayExportAllowed\(\): boolean \{\s*return app\.game\.status === "Finished" \|\| app\.viewMode === "God"\s*\}/)
    expect(main).toContain("exportReplayButton.hidden = !allowed")
    expect(main).toContain("exportReplayButton.disabled = !allowed")
    expect(main).toMatch(/replayExportAllowed\(\) \? exportReplayRecord\(app\) : null/)
    expect(main).toContain('replayOutputEl.value = ""')
    // exportReplayRecord を呼ぶのは許可判定を通る2か所だけ。
    expect(main.match(/exportReplayRecord\(app\)/g)).toHaveLength(2)
    expect(main).not.toMatch(/game\.treasury|game\.science|pendingRuinsChoices/)
    const html = read("index.html")
    expect(html).toMatch(/<button id="export-replay" type="button" hidden>/)
    expect(html).toMatch(/id="replay-section" hidden/)
  })
})

describe("下端バー・ドック・モーダルの DOM 契約と、FOCUS_ORDER と index.html の並び", () => {
  const html = read("index.html")

  it("全 HTML id が一意で、仕様の要素契約（トップバー・フローティング・ドック・トースト・モーダル群・開発者ドロワー）を満たす", () => {
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    const required = [
      "top-bar", "island-name", "turn-label", "action-pips", "economy-hud", "goal-strip", "status", "audio-mute", "open-rules", "open-settings",
      "emblems-pill", "open-tech", "open-economy", "open-log", "zoom-fit", "zoom-out", "zoom-in", "zoom-status", "recruit", "recruit-note", "end-turn",
      "context-dock", "selection", "tile-detail", "combat-preview", "build-economic", "build-science", "build-defense", "deselect",
      "toast-log", "log-drawer", "log",
      "tech-modal", "tech-panel", "tech-combat", "tech-navigation", "tech-domestic", "tech-medieval", "additional-research",
      "economy-modal", "ruins-modal", "ruins-choice-panel", "ruins-choice-options", "guide-modal", "key-guide", "legend",
      "result-modal", "export-replay",
      "dev-drawer", "sea-passable", "board-select", "fog-enabled", "view-mode", "unchecked", "ai-auto", "ai-step", "ai-speed", "restart", "back-to-archipelago",
      "hint", "rejection", "memo-fields", "memo-copy", "memo-status", "memo-output",
    ]
    for (const id of required) expect(ids, id).toContain(id)
    expect(html).toMatch(/id="status" role="status" aria-live="polite"/)
    expect(html).toMatch(/<details id="dev-drawer"/)
    expect(html).not.toMatch(/<audio|\.mp3|\.wav/)
  })

  it("FOCUS_ORDER の各 ID（盤面 tile 以外）が index.html に存在し、出現位置が昇順になる", () => {
    const positions = FOCUS_ORDER.filter((id) => id !== "tile").map((id) => html.indexOf(`id="${id}"`))
    expect(positions.every((p) => p >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((x, y) => x - y))
  })

  it("モバイル 390 幅の下端バー: 8ボタンが 44px 以上で並ぶ予算（最小幅の合計が 390px 以内）", () => {
    // CSS の min-width 指定から合計を見積もる（実ブラウザ計測の補助。zoom-reset は非表示）。
    const widths = { zoom: 44 * 3, panels: 44 * 3, recruit: 52, end: 60 }
    const gaps = 1 * 7
    const padding = 2 * 2
    expect(widths.zoom + widths.panels + widths.recruit + widths.end + gaps + padding).toBeLessThanOrEqual(390)
    expect(html).toMatch(/#zoom-reset\s*\{\s*display:\s*none;\s*\}/)
    expect(html).toMatch(/#recruit\s*\{\s*min-width:\s*52px/)
  })

  it("createInitialStateFromIsland は4島で動作する（出陣直前の状態が作れる）", () => {
    for (const id of ALL_ISLAND_IDS) {
      const manifest = getCoreIslandManifest(id)
      const none = ISLAND_NONE_CIVILIZATION[id]
      const s = createInitialStateFromIsland(manifest, { civA: none, civB: none })
      expect(s.status).toBe("Playing")
    }
    expect(backToArchipelago).toBeTypeOf("function")
  })
})

describe("実ブラウザ検証フォローアップ: 遺跡ローカライズ・暗色タイル輝度分岐・ドック/閉じる契約", () => {
  it("spore_veins / ferro_cogs の遺跡候補HTMLとログで .ruins. 生キーを出さず日本語名称＋物語を出す（1引数・2引数両対応）", () => {
    const sporePending = {
      unitId: "A0" as const,
      tileId: 6,
      candidates: [
        { id: "spore_pulse", label: "spore.ruins.pulse", effects: { treasury: 4 }, tags: [], tier: 1 as const },
        { id: "spore_fang", label: "spore.ruins.fang", effects: { heal: 2 }, tags: [], tier: 1 as const },
        { id: "spore_crystal", label: "spore.ruins.crystal", effects: { science: 3 }, tags: [], tier: 1 as const },
      ],
    }
    const ferroPending = {
      unitId: "A0" as const,
      tileId: 10,
      candidates: [
        { id: "ferro_old_vault", label: "ferro.ruins.old_vault", effects: { treasury: 8 }, tags: [], tier: 1 as const },
        { id: "ferro_blueprint", label: "ferro.ruins.blueprint", effects: { science: 8 }, tags: [], tier: 1 as const },
        { id: "ferro_guild_aid", label: "ferro.ruins.guild_aid", effects: { treasury: 4, science: 4 }, tags: [], tier: 1 as const },
      ],
    }
    for (const html of [
      renderRuinsChoiceOptionsHtml(sporePending),
      renderRuinsChoiceOptionsHtml(sporePending, "spore_veins"),
    ]) {
      expect(html).not.toMatch(/\.ruins\./)
      expect(html).toContain("速脈共生株")
      expect(html).toContain("棘牙変異株")
      expect(html).toContain("結晶胞子株")
      expect(html).toContain("資金 +4")
    }
    const ferroHtml = renderRuinsChoiceOptionsHtml(ferroPending, "ferro_cogs")
    expect(ferroHtml).not.toMatch(/\.ruins\./)
    expect(ferroHtml).toContain("旧式金庫の配当")
    expect(ferroHtml).toContain("設計図の回収")
    expect(ferroHtml).toContain("合同組合の支援")

    const offerLog = formatEventMessage({
      seq: 1,
      turn: 2,
      kind: "RuinsRewardOffered",
      player: "A",
      unitId: "A0",
      tileId: 6,
      candidates: sporePending.candidates,
    })
    expect(offerLog).not.toMatch(/\.ruins\./)
    expect(offerLog).toContain("速脈共生株")
    const exploredLog = formatEventMessage({
      seq: 2,
      turn: 2,
      kind: "RuinsExplored",
      player: "A",
      unitId: "A0",
      tileId: 6,
      treasuryBonus: 4,
      scienceBonus: 0,
      newTreasury: 14,
      newScience: 2,
      rewardId: "spore_pulse",
    })
    expect(exploredLog).toContain("速脈共生株")
    expect(exploredLog).not.toContain("spore_pulse")

    // Luna Reaudit #1: 未知の rewardId / 生ラベルでも生IDを一切出力しない。
    const unknownPending = {
      unitId: "A0" as const,
      tileId: 6,
      candidates: [{ id: "unknown_relic_x", label: "unknown.ruins.x", effects: { treasury: 2 }, tags: [], tier: 1 as const }],
    }
    const unknownHtml = renderRuinsChoiceOptionsHtml(unknownPending, "spore_veins")
    const unknownText = unknownHtml.replace(/<[^>]+>/g, "")
    expect(unknownText).not.toContain("unknown_relic_x")
    expect(unknownText).not.toContain("unknown.ruins.x")
    expect(unknownText).toContain("遺跡の恵み")
    const unknownOffer = formatEventMessage({
      seq: 3,
      turn: 2,
      kind: "RuinsRewardOffered",
      player: "A",
      unitId: "A0",
      tileId: 6,
      candidates: unknownPending.candidates,
    })
    expect(unknownOffer).not.toContain("unknown_relic_x")
    expect(unknownOffer).toContain("遺跡の恵み")
    const unknownExplored = formatEventMessage({
      seq: 4,
      turn: 2,
      kind: "RuinsExplored",
      player: "A",
      unitId: "A0",
      tileId: 6,
      treasuryBonus: 4,
      scienceBonus: 0,
      newTreasury: 14,
      newScience: 2,
      rewardId: "unknown_relic_x",
    })
    expect(unknownExplored).not.toContain("unknown_relic_x")
    expect(unknownExplored).not.toContain("・報酬:")
  })

  it("spore_veins はジオラマ描画（常時ラベルなし・勢力A実線/B破線・HP札）で、classic_mediterranean の明色タイル配色を保つ", () => {
    const sporeApp = startIslandMatch(openIslandSetup(createAppState({ screen: "archipelago", islandId: "spore_veins" }), "spore_veins"))
    const sporeSvg = renderBoardSvg(buildBoardView(sporeApp))
    expect(sporeSvg).toContain('data-diorama="true"')
    expect(sporeSvg).toMatch(/data-unit="A0"[^>]*stroke="#2dd4bf"/)
    expect(sporeSvg).toContain(">HP ")
    expect(sporeSvg).not.toMatch(/>#\d+ /)
    expect(sporeSvg).not.toContain("未探索<")

    const classicApp = createAppState("grid6x6_hex")
    const classicSvg = renderBoardSvg(buildBoardView(classicApp))
    expect(classicSvg).toContain('fill="#1c1917"')
    expect(classicSvg).toContain('fill="#1d4ed8"')
    expect(classicSvg).not.toContain('fill="#93c5fd"')
  })

  it("index.html と main.ts に --primary-fg、:not(.primary-btn)、#dev-close、data-dock-open の契約が存在する", () => {
    const html = read("index.html")
    const main = read("src/web/main.ts")
    expect(html).toContain("--primary-fg:")
    expect(html).toContain("#bottom-action-bar button:not(.primary-btn)")
    expect(html).toContain('id="dev-close"')
    expect(html).toContain('[data-dock-open="true"]')
    expect(main).toContain("gameScreenEl.dataset.dockOpen = String(visible)")
    expect(main).toContain('element<HTMLButtonElement>("dev-close")')
  })
})

describe("M14-A3 Stage 1 是正契約（非Visible予測・不確定表示・相手コスト非漏洩・リプレイ境界・トースト消去）", () => {
  const craft = (s: EngineState, patch: Partial<EngineState>): EngineState => freezeState({ ...s, ...patch })

  it("Sol #1: 非 Visible（1歩外・Unexplored）の近接/長距離標的は共有予測入口も ContextDock も null/不明を返す", () => {
    const base = startIslandMatch(openIslandSetup(createAppState({ screen: "archipelago", islandId: "spore_veins" }), "spore_veins"))
    const obs0 = observeApp(base)
    const a0Pos = base.game.units.A0.pos
    // 長距離: 1歩目は視界外（Unexplored）で、A0 から距離2となる敵位置を作る。
    const dist2Enemy = base.game.board.graph
      .neighbors(a0Pos)
      .flatMap((n) => base.game.board.graph.neighbors(n))
      .find((t) => obs0.tiles[t]?.visibility === "Unexplored" && base.game.board.graph.getTerrain(t) === "Land")!
    expect(dist2Enemy).toBeTypeOf("number")
    const gameRanged = craft(base.game, {
      techs: { ...base.game.techs, A: ["Combat"] },
      units: { ...base.game.units, B1: { ...base.game.units.B1, pos: dist2Enemy, stationedAtTurnStart: dist2Enemy, hp: 3 } },
    })
    const appRanged = { ...clickOrActivateTile({ ...base, game: gameRanged }, a0Pos), cursorTile: dist2Enemy }
    const obsRanged = observeApp(appRanged)
    expect(obsRanged.tiles[dist2Enemy]?.visibility).toBe("Unexplored")
    expect(Object.values(obsRanged.units).some((u) => u.id === "B1")).toBe(true)
    expect(
      predictCombatFromObservation(obsRanged, publicRulesetForGame(gameRanged), "ranged", "A0", dist2Enemy, {
        attackerStationedAtTurnStart: gameRanged.units.A0.stationedAtTurnStart,
        civilizationIds: { A: "spore_none", B: "spore_none" },
      }),
    ).toBeNull()
    expect(buildCombatPrediction(gameRanged, obsRanged, "ranged", "A0", dist2Enemy)).toBeNull()
    expect(predictSelectionCombat(appRanged, dist2Enemy)).toBeNull()
    const dockRanged = renderContextDockHtml(appRanged)
    expect(dockRanged).toContain("視界外のため予測は不明")
    expect(dockRanged).not.toContain("先制ダメージ ")

    // 近接: grid4x5_hex (M5C_RULE_CONFIG) で A1 を 10→11 へ選択・移動させると、隣接12が Unexplored のまま B1 だけ視認でき、共有入口もドックも不明になる。
    const moved = clickOrActivateTile(clickOrActivateTile(createAppState({ boardId: "grid4x5_hex", config: M5C_RULE_CONFIG }), 10), 11)
    const meleeGame = craft(moved.game, {
      units: { ...moved.game.units, B1: { ...moved.game.units.B1, pos: 12, stationedAtTurnStart: 12, hp: 4 } },
    })
    const meleeApp = { ...moved, game: meleeGame, cursorTile: 12 }
    const meleeObs = observeApp(meleeApp)
    expect(meleeObs.tiles[12]?.visibility).toBe("Unexplored")
    expect(Object.values(meleeObs.units).some((u) => u.id === "B1" && u.pos === 12)).toBe(true)
    expect(
      predictCombatFromObservation(meleeObs, publicRulesetForGame(meleeGame), "melee", "A1", 12, {
        attackerStationedAtTurnStart: meleeGame.units.A1.stationedAtTurnStart,
        civilizationIds: { A: "none", B: "none" },
      }),
    ).toBeNull()
    expect(buildCombatPrediction(meleeGame, meleeObs, "melee", "A1", 12)).toBeNull()
    expect(predictSelectionCombat(meleeApp, 12)).toBeNull()
    const meleeDock = renderContextDockHtml(meleeApp)
    expect(meleeDock).toContain("視界外のため予測は不明")
    expect(meleeDock).not.toContain("先制ダメージ ")
  })

  it("Sol #2: hasHiddenUncertainty の打撃別契約（spore_veins 全不確定＋必須長距離アサート／古典地中海 反撃のみ不確定）", () => {
    const base = createAppState({ islandId: "spore_veins", screen: "playing", viewMode: "A" })
    const a0Pos = base.game.units.A0.pos
    const target = base.game.board.graph.neighbors(a0Pos).find((t) => base.game.board.graph.getTerrain(t) === "Land" && !Object.values(base.game.units).some((u) => u.pos === t))!
    // 初期位置で確実に Visible な距離2の陸マス（A1 の隣など）を選ぶ。
    const obs0 = observeApp(base)
    const dist2Target = base.game.board.graph
      .neighbors(a0Pos)
      .flatMap((n) => base.game.board.graph.neighbors(n))
      .find(
        (t) =>
          t !== a0Pos &&
          !base.game.board.graph.neighbors(a0Pos).includes(t) &&
          base.game.board.graph.getTerrain(t) === "Land" &&
          obs0.tiles[t]?.visibility === "Visible",
      )!
    expect(dist2Target).toBeTypeOf("number")
    const game = craft(base.game, {
      techs: { ...base.game.techs, A: ["Combat"] },
      units: {
        ...base.game.units,
        B0: { ...base.game.units.B0, pos: dist2Target, stationedAtTurnStart: dist2Target, hp: 1 },
        B1: { ...base.game.units.B1, pos: target, stationedAtTurnStart: target, hp: 1 },
      },
    })
    const app = { ...clickOrActivateTile({ ...base, game, cursorTile: target }, a0Pos), cursorTile: target }
    const pred = predictSelectionCombat(app, target)
    expect(pred?.firstStrikeUncertain).toBe(true)
    expect(pred?.hasHiddenUncertainty).toBe(true)

    const svg = renderBoardSvg(buildBoardView(app))
    const targetSvg = tileGroup(svg, target)
    expect(targetSvg).toContain("攻(?)")
    expect(targetSvg).toContain('data-predicted-uncertain="true"')
    expect(targetSvg).not.toContain("撃破")
    expect(targetSvg).not.toContain("data-predicted-damage=")
    expect(targetSvg).toContain("予測先制ダメージ?")

    const dock = renderContextDockHtml(app)
    expect(dock).toContain('data-uncertain="true"')
    expect(dock).toContain("予測先制ダメージ ? / 反撃 ?")
    expect(dock).not.toContain("撃破できる見込み")
    expect(dock).not.toContain("先制の内訳")
    expect(dock).not.toContain("反撃の内訳")
    expect(dock).not.toMatch(/反撃 \d/)

    const sel = describeSelection(game, "A0", "A")
    expect(sel).toContain(`#${target}=?`)
    expect(sel).not.toMatch(new RegExp(`#${target}=\\d`))
    expect(predictFirstStrikeDamage(game, "A0", target, "A")).toBeNull()

    // dist2Target が Visible であることを必須アサートし、長距離でも数値・内訳抑止を確認。
    const obsD2 = observeApp(app)
    expect(obsD2.tiles[dist2Target]?.visibility).toBe("Visible")
    const rangedPred = predictSelectionCombat(app, dist2Target)
    expect(rangedPred?.firstStrikeUncertain).toBe(true)
    expect(predictRangedDamage(game, "A0", dist2Target, "A")).toBeNull()
    const detail = describeTileDetail(game, dist2Target, "A0", "A")
    expect(detail.rows.find((r) => r.label === "長距離攻撃")?.value ?? "").toContain("予測先制ダメージ?")
    expect(tileGroup(svg, dist2Target)).toContain("射(?)")
    expect(tileGroup(svg, dist2Target)).not.toContain("data-predicted-ranged-damage=")

    // 古典地中海で近接生存（firstStrikeUncertain=false, counterUncertain=true）の打撃別表示契約（M14-D11）。
    const classic = createAppState({ islandId: "classic_mediterranean", screen: "playing", viewMode: "A" })
    const cPos = classic.game.units.A0.pos
    const cTarget = classic.game.board.graph.neighbors(cPos).find((t) => classic.game.board.graph.getTerrain(t) === "Land" && !Object.values(classic.game.units).some((u) => u.pos === t))!
    const cGame = craft(classic.game, {
      units: { ...classic.game.units, B1: { ...classic.game.units.B1, pos: cTarget, stationedAtTurnStart: cTarget, hp: 5 } },
    })
    const cApp = { ...clickOrActivateTile({ ...classic, game: cGame, cursorTile: cTarget }, cPos), cursorTile: cTarget }
    const cPred = predictSelectionCombat(cApp, cTarget)
    expect(cPred?.firstStrikeUncertain).toBe(false)
    expect(cPred?.counterUncertain).toBe(true)
    expect(cPred?.hasHiddenUncertainty).toBe(true)
    const cDock = renderContextDockHtml(cApp)
    expect(cDock).toContain('data-uncertain="true"')
    expect(cDock).toContain("先制ダメージ ")
    expect(cDock).toContain("先制の内訳")
    expect(cDock).toContain("反撃 ?")
    expect(cDock).not.toContain("反撃の内訳")
  })

  it("Sol #3: 相手経済が非公開（霧下の相手手番）なら、未探索資源で実効費用が変わっても availableActions のコストとボタン文言が変化しない", () => {
    const base = createAppState({ boardId: "grid6x6_hex", fogEnabled: true, viewMode: "A" })
    // A から未探索のタイル 34（B 側の奥）だけ資源効果を変えた 2 状態を作り、B の手番にする。
    const bTurn = craft(base.game, { activePlayer: "B" })
    expect(observeApp({ ...base, game: bTurn }).tiles[34]?.visibility).toBe("Unexplored")
    expect(observeApp({ ...base, game: bTurn }).economy.B.shown).toBe(false)

    const s1Game = craft(bTurn, {
      tiles: { ...bTurn.tiles, 34: { ...bTurn.tiles[34], owner: "B", resourceSlotId: "iron_fac_0t" } },
    })
    const s2Game = craft(bTurn, {
      tiles: { ...bTurn.tiles, 34: { ...bTurn.tiles[34], owner: "B", resourceSlotId: "iron_recruit_0t" } },
    })
    const a1 = availableActions({ ...base, game: s1Game })
    const a2 = availableActions({ ...base, game: s2Game })
    expect(a1.facilityCosts).toEqual(a2.facilityCosts)
    expect(a1.recruitCost).toBe(a2.recruitCost)
    expect(formatBuildButtonLabel("Economic", a1.facilityCosts.Economic)).toBe(formatBuildButtonLabel("Economic", a2.facilityCosts.Economic))
    expect(formatRecruitButtonLabel(a1.recruitCost, a1.recruitCandidates, a1.recruitMisfireReady)).toBe(
      formatRecruitButtonLabel(a2.recruitCost, a2.recruitCandidates, a2.recruitMisfireReady),
    )
    expect(read("src/web/main.ts")).not.toContain("getEffectiveFacilityCost")
  })

  it("Sol #4: exportReplayRecord は進行中の霧視点（active / A / B）では null を返し、God または Finished のみレコードを返す", () => {
    const playing = startIslandMatch(openIslandSetup(createAppState({ screen: "archipelago", islandId: "spore_veins" }), "spore_veins"))
    expect(playing.game.status).toBe("Playing")
    expect(exportReplayRecord({ ...playing, viewMode: "active" })).toBeNull()
    expect(exportReplayRecord({ ...playing, viewMode: "A" })).toBeNull()
    expect(exportReplayRecord({ ...playing, viewMode: "B" })).toBeNull()
    expect(exportReplayRecord(setViewMode(playing, "God"))).not.toBeNull()
  })

  it("Sol #5: resolveToastTransition が視点切替や同数ログの文言変化で clear を返し、main.ts に消去配線がある", () => {
    expect(
      screens.resolveToastTransition(
        { viewer: "God", count: 3, lastSignature: "1|A|全公開" },
        { viewer: "A", count: 3, lastSignature: "1|A|視界内", playing: true },
      ),
    ).toBe("clear")
    expect(
      screens.resolveToastTransition(
        { viewer: "A", count: 3, lastSignature: "1|A|旧" },
        { viewer: "A", count: 3, lastSignature: "1|A|新", playing: true },
      ),
    ).toBe("clear")
    expect(
      screens.resolveToastTransition(
        { viewer: "A", count: 2, lastSignature: "1|A|前" },
        { viewer: "A", count: 3, lastSignature: "1|A|次", playing: true },
      ),
    ).toBe("show")
    expect(
      screens.resolveToastTransition(
        { viewer: "A", count: 3, lastSignature: "1|A|同じ" },
        { viewer: "A", count: 3, lastSignature: "1|A|同じ", playing: true },
      ),
    ).toBe("keep")
    const main = read("src/web/main.ts")
    expect(main).toContain("clearToastAndFx()")
    expect(main).toMatch(/viewModeEl\.addEventListener\("change"[\s\S]*?clearToastUi\(\)/)
    expect(main).toContain("resolveToastTransition")
  })

  it("Sol Reaudit3: 中間幅 901–1259px の下端ドック展開時にフィット高さ予約と2段HUD非重なりが設定されている", () => {
    const html = read("index.html")
    const main = read("src/web/main.ts")
    expect(html).toContain("@media (min-width: 901px) and (max-width: 1259px)")
    expect(html).toContain("#stage-top { max-width: 136px; }")
    expect(html).toContain("#toast-log { left: 12px; bottom: 192px; max-width: 136px;")
    expect(html).toContain("#recruit-note { right: 12px; bottom: 192px; max-width: 136px; }")
    expect(html).toContain('#game-screen[data-dock-open="true"] #board[data-zoom="fit"] { padding-bottom: 192px; }')
    expect(html).toMatch(/@media \(min-width: 901px\) and \(max-width: 1100px\)[\s\S]*?#bottom-action-bar \{ top: calc\(var\(--top-bar-h\) \+ var\(--goal-strip-h\)\); \}/)
    expect(main).toContain("function fitAvailableHeight(): number")
    expect(main).toContain('"(min-width: 901px) and (max-width: 1259px)"')
    expect(main).toContain("Math.max(160, ch - 192)")
    expect(main).toMatch(/const ch = fitAvailableHeight\(\)/)
  })
})
