// Issue #5（M16）: 文明能力・ドロップ・図鑑・戦支度 UI の純粋レンダラーおよび controller 連携テスト。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { recordMatchResult } from "../../src/core/profile-records.ts"
import {
  createEmptyPlayerProfile,
  recordDropToProfile,
  toggleEquipAbility,
} from "../../src/core/civ-abilities.ts"
import { createInitialStateFromIsland, chooseRuinsReward } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { getRuinsRewardPool } from "../../src/core/ruins.ts"
import { projectObservation } from "../../src/core/engine.ts"
import {
  applyCustomCivToApp,
  createAppState,
  exportReplayRecord,
  openIslandSetup,
  setCivilization,
  setPlayerAbilities,
  startIslandMatch,
} from "../../src/web/controller.ts"
import { renderRuinsChoiceOptionsHtml } from "../../src/web/board.ts"
import { formatEventMessage, formatRuinsOptionEffects } from "../../src/web/messages.ts"
import {
  carryOverResultDropState,
  hasPendingOverflowDrop,
  renderCodexModalHtml,
  renderRecordsModalHtml,
  renderResultRecordHtml,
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

  describe("M16-A01-M04: 固定文明から装備0の育てる文明へ切り替えると無印へ戻る", () => {
    const setupApp = () => openIslandSetup(createAppState({ screen: "archipelago", islandId: "astral_sanctuary" }), "astral_sanctuary")
    const baseline = startIslandMatch(setupApp())

    for (const player of ["A", "B"] as const) {
      const other = player === "A" ? "B" : "A"
      for (const civ of ["astral_military", "astral_scout"] as const) {
        it(`${player}: ${civ} → 育てる文明（装備0）で文明 ID・初期技術・視界・リプレイが無印に戻る`, () => {
          const fixed = setCivilization(setCivilization(setupApp(), player, civ), other, "astral_economic")
          expect(fixed.civilizations[player]).toBe(civ)
          let app = applyCustomCivToApp(fixed, player, true, [])
          expect(app.civilizations[player]).toBe("astral_none")
          expect(app.playerAbilities[player]).toEqual([])
          // 相手側の固定文明は壊さない
          expect(app.civilizations[other]).toBe("astral_economic")
          app = startIslandMatch(app)
          expect(app.game.techs[player]).toEqual(baseline.game.techs[player])
          expect(app.game.config.playerScoutVisionMode?.[player]).toBe(baseline.game.config.playerScoutVisionMode?.[player])
          expect(projectObservation(app.game, player).visibleTiles).toEqual(projectObservation(baseline.game, player).visibleTiles)
          const record = exportReplayRecord({ ...app, game: { ...app.game, status: "Finished" as const } })
          expect(player === "A" ? record?.civA : record?.civB).toBe("astral_none")
          expect(player === "A" ? record?.civB : record?.civA).toBe("astral_economic")
        })
      }

      it(`${player}: 育てる文明を使わないとき・人間がいないときは固定文明を保つ`, () => {
        const fixed = setCivilization(setupApp(), player, "astral_military")
        expect(applyCustomCivToApp(fixed, player, false, []).civilizations[player]).toBe("astral_military")
        expect(applyCustomCivToApp(fixed, null, true, []).civilizations[player]).toBe("astral_military")
        expect(applyCustomCivToApp(fixed, other, true, []).civilizations[player]).toBe("astral_military")
        // setPlayerAbilities 単体は既定（オプションなし）で装備0なら固定文明を保つ
        expect(setPlayerAbilities(fixed, player, []).civilizations[player]).toBe("astral_military")
        expect(setPlayerAbilities(fixed, player, [], { resetCivToNone: true }).civilizations[player]).toBe("astral_none")
      })
    }
  })

  describe("M16-A01-m03: 手持ち満杯の保留ドロップは選ぶまで次の試合へ持ち越す", () => {
    let full = createEmptyPlayerProfile()
    for (const abilityId of ["pioneer_march", "guild_charter", "arcane_archive", "forest_breaker", "field_logistics"] as const) {
      full = recordDropToProfile(full, { abilityId, islandId: "spore_veins", victoryReason: "VpVictory", seed: 1 }).profile
    }
    const outcome = recordDropToProfile(full, { abilityId: "guild_charter", islandId: "ferro_cogs", victoryReason: "CapitalFall", seed: 2 })

    it("保留状態は片づけでも保持され、選択済み・追加済みは片づく", () => {
      expect(outcome.status).toBe("overflow")
      if (outcome.status !== "overflow") return
      const pending = { status: "overflow", pendingItem: outcome.pendingItem, isNewToCodex: false } as const
      expect(hasPendingOverflowDrop(pending)).toBe(true)
      expect(carryOverResultDropState(pending)).toBe(pending)
      const resolved = { status: "resolved", item: outcome.pendingItem, kept: false, isNewToCodex: false } as const
      expect(carryOverResultDropState(resolved)).toEqual({ status: "none" })
      expect(hasPendingOverflowDrop(resolved)).toBe(false)
      expect(carryOverResultDropState({ status: "none" })).toEqual({ status: "none" })

      // セットアップのパネルに保留中の選択 UI（新規破棄・入れ替え）を再表示する
      const panel = renderMyCivPanelHtml(outcome.profile, "ferro_cogs", true, pending)
      expect(panel).toContain(`id="setup-pending-drop"`)
      expect(panel).toContain("保留中のドロップを選んでください")
      expect(panel).toContain("data-drop-discard-new")
      expect(panel.match(/data-drop-replace="/g)?.length).toBe(5)
      expect(renderMyCivPanelHtml(outcome.profile, "ferro_cogs", true)).not.toContain("setup-pending-drop")
      expect(renderMyCivPanelHtml(outcome.profile, "ferro_cogs", true, resolved)).not.toContain("setup-pending-drop")
    })

    it("出陣・再戦・やり直しは保留ドロップの選択を先に求める（main.ts の配線）", () => {
      const mainSrc = readFileSync(new URL("../../src/web/main.ts", import.meta.url), "utf8")
      for (const handler of ["islandStartButton", "resultRematchButton", "restartButton"]) {
        const start = mainSrc.indexOf(`${handler}.addEventListener("click"`)
        expect(start, handler).toBeGreaterThan(0)
        const body = mainSrc.slice(start, mainSrc.indexOf("\n})", start))
        expect(body, handler).toMatch(/if \(blockedByPendingDrop\([^)]*\)\) return/)
      }
      expect(mainSrc).toMatch(/resultDropState = carryOverResultDropState\(resultDropState\)/)
      expect(mainSrc).toMatch(/islandStartButton\.disabled = hasPendingOverflowDrop\(resultDropState\)/)
      // 再戦ボタンの無効化は result-view.ts（Issue #25 で main.ts から分離）にある
      const resultViewSrc = readFileSync(new URL("../../src/web/result-view.ts", import.meta.url), "utf8")
      expect(resultViewSrc).toMatch(/rematchButton\.disabled = hasPendingOverflowDrop\(dropState\)/)
    })
  })
})

describe("Issue #17: 実績・リーダーボードの表示（純粋レンダラー）", () => {
  const entryOf = (over: Partial<Parameters<typeof recordMatchResult>[1]> = {}): Parameters<typeof recordMatchResult>[1] => ({
    islandId: "ferro_cogs",
    civId: "c",
    civName: "<b>文明</b>",
    abilityIds: [],
    victoryReason: "EconomicVictory",
    result: "win",
    vp: 105,
    objectiveId: "defeat",
    turns: 9,
    seed: 3,
    mode: "human-vs-ai",
    ...over,
  })

  it("結果モーダルに自己ベスト順位と新規解除実績を出し、未記録なら何も出さない", () => {
    const out = recordMatchResult(createEmptyPlayerProfile(), entryOf())
    const html = renderResultRecordHtml(out)
    expect(html).toContain("自己ベスト更新")
    expect(html).toContain("全島 1位")
    expect(html).toContain("お題「撃破」")
    expect(html).toContain("高得点")
    expect(renderResultRecordHtml(null)).toBe("")
    expect(renderResultRecordHtml(recordMatchResult(createEmptyPlayerProfile(), entryOf({ mode: "ai-vs-ai" as never })))).toBe("")
    expect(renderResultRecordHtml(recordMatchResult((out.recorded ? out.profile : createEmptyPlayerProfile()), entryOf()))).toContain("新しく解除した実績はありません")
  })

  it("実績一覧（解除/未解除・回数）とリーダーボード（島フィルタ・HTML エスケープ）を描く", () => {
    let profile = createEmptyPlayerProfile()
    expect(renderRecordsModalHtml(profile, null)).toContain("まだ記録がありません")
    const out = recordMatchResult(profile, entryOf())
    if (out.recorded) profile = out.profile
    const all = renderRecordsModalHtml(profile, null)
    expect(all).toContain("実績（")
    expect(all).toContain("🔒")
    expect(all).toContain("解除済み")
    expect(all).toContain("&lt;b&gt;文明&lt;/b&gt;")
    expect(all).not.toContain("<b>文明</b>")
    expect(all).toContain('data-record-id="1"')
    expect(renderRecordsModalHtml(profile, "spore_veins")).toContain("まだ記録がありません")
    expect(renderRecordsModalHtml(profile, "ferro_cogs")).toContain('data-record-id="1"')
    expect(renderRecordsModalHtml(profile, "ferro_cogs")).toContain('data-records-island="ferro_cogs" aria-pressed="true"')
  })

  it("main.ts は決着ごとに1回だけ記録・保存し、localStorage には触れず、結果ビューと実績モーダルに配線している", () => {
    const main = readFileSync(new URL("../../src/web/main.ts", import.meta.url), "utf8")
    expect(main.match(/recordMatchResult\(/g)).toHaveLength(1)
    expect(main).toMatch(/if \(recordedForCurrentFinish \|\| obs\.status !== "Finished"\) return/)
    expect(main).toMatch(/maybeRecordResult: maybeRecordMatchResult/)
    expect(main.replace(/\/\/[^\n]*/g, "")).not.toMatch(/localStorage/)
    const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")
    for (const id of ["records-modal", "records-body", "records-close", "archipelago-records", "open-records", "result-record"]) expect(html).toContain(`id="${id}"`)
  })
})
