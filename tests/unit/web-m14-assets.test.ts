import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import {
  ASSET_PACKS,
  resolveAssetSlot,
  resolveAssetSlotHref,
} from "../../src/web/asset-pack.ts"
import { buildBoardView, renderBoardSvg } from "../../src/web/board.ts"
import { createAppState } from "../../src/web/controller.ts"
import { renderIslandCardsHtml } from "../../src/web/screens.ts"

const ROOT = resolve(__dirname, "../..")
const PUBLIC_DIR = resolve(ROOT, "public")
const PACKS_DIR = resolve(PUBLIC_DIR, "assets/packs")
const ISLANDS = ["astral_sanctuary", "ferro_cogs", "spore_veins"] as const

const REQUIRED_IDS = [
  "terrain.mountain",
  "feature.forest",
  "feature.hill",
  "feature.ruins",
  "resource.slot_1",
  "resource.slot_2",
  "resource.slot_3",
  "facility.economic",
  "facility.science",
  "facility.defense",
  "capital",
  "unit.default",
  "icon.island_badge",
] as const

const walkFiles = (dir: string): string[] => {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkFiles(full))
    else out.push(full)
  }
  return out
}

const tileGroup = (svg: string, id: number): string => {
  const match = svg.match(new RegExp(`<g data-tile-id="${id}"[^>]*>[\\s\\S]*?</g>`))
  if (match === null) throw new Error(`tile ${id} not found`)
  return match[0]
}

describe("M14-WP8 Stage 2: 39必須アセット統合・配布衛生・霧非漏洩", () => {
  it("3島×13必須スロット＋探索済遺跡が全て静的登録され、全参照先 PNG が public/ 配下に 80KB 以下で実在する", () => {
    expect(readFileSync(resolve(ROOT, "src/web/asset-pack.ts"), "utf8")).not.toMatch(/\bfetch\(/)
    for (const island of ISLANDS) {
      const manifest = ASSET_PACKS[island]
      expect(manifest.schemaVersion).toBe(1)
      for (const logicalId of [...REQUIRED_IDS, "feature.ruins_explored"] as const) {
        const entry = resolveAssetSlot(island, logicalId)
        expect(entry, `${island}/${logicalId}`).not.toBeNull()
        if (entry === null) continue
        expect(entry.camera).toBe("oblique_35")
        const paths = [
          entry.spritePath,
          ...(entry.memorySpritePath !== undefined ? [entry.memorySpritePath] : []),
          ...(entry.civVariants !== undefined ? [entry.civVariants.A, entry.civVariants.B] : []),
        ]
        for (const p of paths) {
          const rel = p.replace(/^\.\/assets\/packs\//, "")
          const abs = resolve(PACKS_DIR, rel)
          expect(existsSync(abs), `missing file ${abs}`).toBe(true)
          const size = statSync(abs).size
          expect(size).toBeGreaterThan(0)
          expect(size).toBeLessThanOrEqual(80 * 1024)
          expect(readFileSync(abs).subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
        }
      }
    }
  })

  it("civVariants の解決結果は owner だけで決まり、viewer（A / B / God）により変化しない", () => {
    for (const island of ISLANDS) {
      for (const slot of ["unit.default", "capital"] as const) {
        const aAsA = resolveAssetSlotHref(island, slot, { owner: "A", viewer: "A" })
        const aAsB = resolveAssetSlotHref(island, slot, { owner: "A", viewer: "B" })
        const aAsGod = resolveAssetSlotHref(island, slot, { owner: "A", viewer: "God" })
        const bAsA = resolveAssetSlotHref(island, slot, { owner: "B", viewer: "A" })
        expect(aAsA).toBeTruthy()
        expect(aAsA).toBe(aAsB)
        expect(aAsA).toBe(aAsGod)
        expect(bAsA).toBeTruthy()
        expect(aAsA).not.toBe(bAsA)
      }
    }
  })

  it("3島すべての盤面 SVG に <image>（ユニット・首都・地形・施設）が出力され、Unexplored 霧タイルには画像を一切含まない", () => {
    for (const island of ISLANDS) {
      const godApp = createAppState({ islandId: island, screen: "playing", viewMode: "God" })
      const godSvg = renderBoardSvg(buildBoardView(godApp))
      expect(godSvg).toContain("<image")
      expect(godSvg).toMatch(/<image [^>]*data-unit-art="A0"/)
      expect(godSvg).toMatch(/<image [^>]*data-capital-art="A"/)
      expect(godSvg).toMatch(/<image [^>]*data-terrain-art="/)

      const fogApp = createAppState({ islandId: island, screen: "playing", viewMode: "A" })
      const fogSvg = renderBoardSvg(buildBoardView(fogApp))
      const unexplored = [...fogSvg.matchAll(/<g data-tile-id="(\d+)" data-visibility="Unexplored"/g)].map((m) => Number(m[1]))
      expect(unexplored.length).toBeGreaterThan(10)
      for (const id of unexplored) {
        expect(tileGroup(fogSvg, id), `${island} #${id}`).not.toContain("<image")
      }
    }
  })

  it("3島すべてで、Unexplored かつ1歩隣接で見える敵ユニットは <image>/unit.default を出さず白抜き SVG シルエットだけを描く", () => {
    for (const island of ISLANDS) {
      const base = createAppState({ islandId: island, screen: "playing", viewMode: "A" })
      const enemyId = Object.values(base.game.units).find((u) => u.owner === "B")?.id
      expect(enemyId, `${island}: B の部隊`).toBeDefined()
      if (enemyId === undefined) continue
      const occupied = new Set(Object.values(base.game.units).map((u) => u.pos))
      let found: number | null = null
      let svg = ""
      for (const key of Object.keys(base.game.tiles)) {
        const tid = Number(key)
        if (occupied.has(tid)) continue
        const app = { ...base, game: { ...base.game, units: { ...base.game.units, [enemyId]: { ...base.game.units[enemyId], pos: tid } } } }
        const view = buildBoardView(app)
        const o = view.obs.tiles[tid]
        if (o.visibility === "Unexplored" && Object.values(view.obs.units).some((u) => u.pos === tid)) {
          found = tid
          svg = renderBoardSvg(view)
          break
        }
      }
      expect(found, `${island}: 未探索かつ敵が見える盤面を構成できる`).not.toBeNull()
      if (found === null) continue
      const group = tileGroup(svg, found)
      expect(group).toContain('data-visibility="Unexplored"')
      expect(group).toContain('data-unit-seen="true"')
      expect(group).not.toContain("<image")
      expect(group).not.toContain("data-unit-art")
      expect(group).toContain("<circle")
      expect(group).toContain("<path")
      // 対照: Visible な味方は従来どおり unit.default の <image> を描く。
      expect(renderBoardSvg(buildBoardView(base))).toMatch(/<image [^>]*data-unit-art="A0"/)
    }
  })

  it("Step 1 群島セレクトカードに3島の icon.island_badge PNG が描画され、classic_mediterranean は絵文字＋従来互換を維持する", () => {
    const cardsHtml = renderIslandCardsHtml(null)
    for (const island of ISLANDS) {
      expect(cardsHtml).toContain(`./assets/packs/${island}/icon_island_badge.png`)
    }
    const classicSvg = renderBoardSvg(buildBoardView(createAppState({ islandId: "classic_mediterranean", screen: "playing", viewMode: "God" })))
    expect(classicSvg).toContain("resource_iron.png")
    expect(classicSvg).toContain('data-capital-art="A"')
    expect(classicSvg).not.toContain("astral_sanctuary")
  })

  it("public/ 配下に禁止ファイル・URL・トークン文字列・コンタクトシートが 0 件である", () => {
    const forbiddenNames = new Set([
      "image.png",
      "image_small.png",
      "sheet.png",
      "on_tile.png",
      "civ_mask.png",
      "manifest.json",
      "request.json",
      "contact-sheet.png",
      "contact-sheet-gray.png",
    ])
    const forbiddenStrings = ["https://", "http://", "Bearer ", "api_key", "asset_fetch", "image_small", "civ_mask", "on_tile"]
    for (const file of walkFiles(PUBLIC_DIR)) {
      const name = file.split("/").pop() ?? ""
      expect(forbiddenNames.has(name), file).toBe(false)
      expect([".png", ".json"], `許可されない拡張子: ${file}`).toContain(name.slice(name.lastIndexOf(".")).toLowerCase())
      if (file.endsWith(".json") || file.endsWith(".txt") || file.endsWith(".svg")) {
        const text = readFileSync(file, "utf8")
        for (const bad of forbiddenStrings) {
          expect(text.includes(bad), `${file} contains ${bad}`).toBe(false)
        }
      }
    }
  })
})
