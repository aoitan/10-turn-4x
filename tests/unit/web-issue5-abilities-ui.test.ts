// Issue #5（M16）: 文明能力・ドロップ・図鑑・戦支度 UI の純粋レンダラーおよび controller 連携テスト。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  createEmptyPlayerProfile,
  recordDropToProfile,
  toggleEquipAbility,
} from "../../src/core/civ-abilities.ts"
import { createInitialStateFromIsland, chooseRuinsReward } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { getRuinsRewardPool } from "../../src/core/ruins.ts"
import {
  createAppState,
  exportReplayRecord,
  openIslandSetup,
  setPlayerAbilities,
  startIslandMatch,
} from "../../src/web/controller.ts"
import { renderRuinsChoiceOptionsHtml } from "../../src/web/board.ts"
import { formatEventMessage, formatRuinsOptionEffects } from "../../src/web/messages.ts"
import {
  renderCodexModalHtml,
  renderIslandCardsHtml,
  renderMyCivPanelHtml,
  renderResultDropHtml,
} from "../../src/web/screens.ts"

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")

describe("Issue #5: Web UI（マイ文明・ドロップ・図鑑・戦支度）", () => {
  it("index.html にマイ文明・勝利ドロップ・図鑑モーダルの要素があり、ID 重複がない", () => {
    for (const id of ["archipelago-codex", "my-civ-panel", "result-drop", "codex-modal", "codex-body", "codex-close"]) {
      expect(html, id).toContain(`id="${id}"`)
    }
    const ids = html.match(/id="([^"]+)"/g) ?? []
    expect(ids.length).toBe(new Set(ids).size)
  })

  it("Step 1 島カードに落ちやすい能力の案内が出る", () => {
    const cards = renderIslandCardsHtml()
    expect(cards).toContain("落ちやすい能力:")
    expect(cards).toContain("星環の古書院")
    expect(cards).toContain("野戦兵站")
    expect(cards).toContain("森裂きの戦術")
  })

  it("Step 2 マイ文明パネル・ドロップ・満杯入替・図鑑モーダルが期待どおり描画される", () => {
    let profile = createEmptyPlayerProfile()
    const emptyPanel = renderMyCivPanelHtml(profile, "astral_sanctuary", true)
    expect(emptyPanel).toContain("装備 0/3・手持ち 0/5")
    expect(emptyPanel).toContain("最初は白紙の文明で出陣")

    const drops = [
      { abilityId: "pioneer_march", islandId: "spore_veins", victoryReason: "VpVictory", seed: 1 },
      { abilityId: "guild_charter", islandId: "astral_sanctuary", victoryReason: "EconomicVictory", seed: 2 },
      { abilityId: "arcane_archive", islandId: "astral_sanctuary", victoryReason: "ScienceVictory", seed: 3 },
      { abilityId: "forest_breaker", islandId: "spore_veins", victoryReason: "CapitalFall", seed: 4 },
      { abilityId: "field_logistics", islandId: "ferro_cogs", victoryReason: "VpVictory", seed: 5 },
    ] as const
    for (const d of drops) {
      profile = recordDropToProfile(profile, d).profile
    }
    const firstUid = profile.civilization.inventory[0].uid
    profile = (toggleEquipAbility(profile, firstUid) as { ok: true; profile: typeof profile }).profile
    const fullPanel = renderMyCivPanelHtml(profile, "ferro_cogs", true)
    expect(fullPanel).toContain("装備 1/3・手持ち 5/5")
    expect(fullPanel).toContain("装備中")

    const addedHtml = renderResultDropHtml(
      { status: "added", item: profile.civilization.inventory[1], isNewToCodex: true, equippedNow: false },
      profile,
    )
    expect(addedHtml).toContain("図鑑 NEW!")
    expect(addedHtml).toContain("次の試合用に装備する")

    const overflow = recordDropToProfile(profile, {
      abilityId: "pioneer_march",
      islandId: "ferro_cogs",
      victoryReason: "CapitalFall",
      seed: 6,
    })
    if (overflow.status === "overflow") {
      const ovHtml = renderResultDropHtml(
        { status: "overflow", pendingItem: overflow.pendingItem, isNewToCodex: false },
        overflow.profile,
      )
      expect(ovHtml).toContain("手持ち満杯 5/5")
      expect(ovHtml).toContain("data-drop-discard-new")
      expect(ovHtml).toContain("data-drop-replace")
    }

    const codexHtml = renderCodexModalHtml(profile)
    expect(codexHtml).toContain("発見 5 / 5")
    expect(codexHtml).toContain("拾った島:")
    expect(codexHtml).toContain("拾った勝ち方:")
  })

  it("遺跡カードの戦支度文言・探索ログ・ReplayRecord の能力連携が動作する", () => {
    const vanguard = getRuinsRewardPool({
      ruinsExploreTreasury: 0,
      ruinsExploreScience: 0,
      ruinsTribePoolEnabled: true,
    }).find((o) => o.id === "tribe_vanguard")!
    expect(formatRuinsOptionEffects(vanguard, 1, true)).toContain("戦支度（満タンのため次攻撃+1）")
    expect(formatRuinsOptionEffects(vanguard, 1, false)).toContain("負傷時 HP+4 / 満タン時 次攻撃+1")

    const ruinsHtml = renderRuinsChoiceOptionsHtml(
      { unitId: "A0", tileId: 6, candidates: [vanguard] },
      "astral_sanctuary",
      { warPrepBonus: 1, unitIsFullHp: true },
    )
    expect(ruinsHtml).toContain("戦支度")

    const manifest = getCoreIslandManifest("astral_sanctuary")
    const base = createInitialStateFromIsland(manifest, { civA: "astral_none", civB: "astral_none" })
    const pending = freezeState({
      ...base,
      phase: "RuinsRewardChoice",
      units: { ...base.units, A0: { ...base.units.A0, pos: 6, hp: 4 } },
      pendingRuinsChoices: [{ unitId: "A0", tileId: 6, candidates: [vanguard] }],
    })
    const res = chooseRuinsReward(pending, 0)
    expect(res.ok).toBe(true)
    if (res.ok) {
      const ev = res.events.find((e) => e.kind === "RuinsExplored")!
      expect(formatEventMessage(ev)).toContain("戦支度（次攻撃+1）")
    }

    let app = openIslandSetup(createAppState({ screen: "archipelago", islandId: "astral_sanctuary" }), "astral_sanctuary")
    app = setPlayerAbilities(app, "A", ["guild_charter"])
    app = startIslandMatch(app)
    expect(app.game.playerAbilities?.A).toEqual(["guild_charter"])
    const finishedApp = { ...app, game: { ...app.game, status: "Finished" as const } }
    expect(exportReplayRecord(finishedApp)?.abilitiesA).toEqual(["guild_charter"])
  })
})
