#!/usr/bin/env node
/**
 * M14-WP8 配布パック・ライセンス来歴・public/ 全体衛生検証スクリプト。
 * 違反が 1 件でもあれば exit 1 で停止する。
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, "../..")
const PUBLIC_DIR = join(ROOT, "public")
const PACKS_DIR = join(PUBLIC_DIR, "assets", "packs")
const ART_DIR = join(ROOT, "art")

const TARGET_PACKS = ["astral_sanctuary", "ferro_cogs", "spore_veins"]
/** @type {readonly (readonly [string, string, boolean, boolean])[]} */
const REQUIRED_SLOTS = [
  ["terrain_mountain", "terrain.mountain", false, true],
  ["feature_forest", "feature.forest", false, true],
  ["feature_hill", "feature.hill", false, true],
  ["feature_ruins", "feature.ruins", false, true],
  ["resource_slot_1", "resource.slot_1", false, true],
  ["resource_slot_2", "resource.slot_2", false, true],
  ["resource_slot_3", "resource.slot_3", false, true],
  ["facility_economic", "facility.economic", false, true],
  ["facility_science", "facility.science", false, true],
  ["facility_defense", "facility.defense", false, true],
  ["capital", "capital", true, false],
  ["unit_default", "unit.default", true, false],
  ["icon_island_badge", "icon.island_badge", false, false],
]

const FORBIDDEN_FILENAMES = new Set([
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

const FORBIDDEN_STRINGS = ["https://", "http://", "Bearer ", "api_key", "asset_fetch", "image_small", "civ_mask", "on_tile"]
const MAX_PNG_BYTES = 80 * 1024

/** @type {string[]} */
const errors = []

/** @param {string} dir @returns {string[]} */
function walkFiles(dir) {
  /** @type {string[]} */
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkFiles(full))
    else out.push(full)
  }
  return out
}

// 1. public/ 全体の配布衛生検査
const publicFiles = walkFiles(PUBLIC_DIR)
for (const file of publicFiles) {
  const name = file.split("/").pop() ?? ""
  const rel = relative(ROOT, file)
  if (FORBIDDEN_FILENAMES.has(name)) {
    errors.push(`禁止ファイル名が public/ 配下に存在します: ${rel}`)
  }
  if (file.endsWith(".png")) {
    const size = statSync(file).size
    if (size <= 0 || size > MAX_PNG_BYTES) {
      errors.push(`PNG サイズ違反 (${size} bytes > ${MAX_PNG_BYTES}): ${rel}`)
    }
    const buf = readFileSync(file)
    if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
      errors.push(`不正な PNG ヘッダ: ${rel}`)
    }
  } else if (file.endsWith(".json") || file.endsWith(".txt") || file.endsWith(".svg")) {
    const text = readFileSync(file, "utf8")
    for (const bad of FORBIDDEN_STRINGS) {
      if (text.includes(bad)) {
        errors.push(`禁止文字列 (${bad}) が ${rel} に含まれています`)
      }
    }
  }
}

// 2. Python PIL で全生成 PNG の RGBA 透過と civ_a / civ_b 非同一性を厳密検査
const pyCheck = `
import json, sys
from pathlib import Path
from PIL import Image

root = Path(${JSON.stringify(ROOT)})
packs = json.loads(${JSON.stringify(JSON.stringify(TARGET_PACKS))})
slots = json.loads(${JSON.stringify(JSON.stringify(REQUIRED_SLOTS))})
errs = []
for p in packs:
    pdir = root / "public" / "assets" / "packs" / p
    pj = pdir / "pack.json"
    if not pj.exists():
        errs.append(f"missing {pj}")
        continue
    meta = json.loads(pj.read_text("utf-8"))
    if meta.get("license") != "Apache-2.0" or meta.get("camera") != "oblique_35":
        errs.append(f"invalid pack.json metadata in {p}")
    for sdir, lid, is_civ, has_mem in slots:
        files = [pdir / f"{sdir}.png"]
        if is_civ:
            files += [pdir / f"{sdir}_civ_a.png", pdir / f"{sdir}_civ_b.png"]
        if has_mem:
            files += [pdir / f"{sdir}_memory.png"]
        for fp in files:
            if not fp.exists():
                errs.append(f"missing {fp.relative_to(root)}")
                continue
            im = Image.open(fp)
            if im.mode != "RGBA":
                errs.append(f"non-RGBA mode {im.mode}: {fp.relative_to(root)}")
                continue
            a_min, a_max = im.getchannel("A").getextrema()
            if a_min >= 250 or a_max <= 10:
                errs.append(f"broken alpha extrema {(a_min, a_max)}: {fp.relative_to(root)}")
        if is_civ:
            fa, fb = pdir / f"{sdir}_civ_a.png", pdir / f"{sdir}_civ_b.png"
            if fa.exists() and fb.exists() and fa.read_bytes() == fb.read_bytes():
                errs.append(f"civ_a and civ_b are identical in {p}/{sdir}")
if errs:
    print("\\n".join(errs))
    sys.exit(1)
`
try {
  execFileSync("python3", ["-c", pyCheck], { encoding: "utf8" })
} catch (err) {
  const msg = err && typeof err === "object" && "stdout" in err && err.stdout ? String(err.stdout) : err instanceof Error ? err.message : String(err)
  errors.push(`PNG 画像/透過/civ検証エラー:\n${msg}`)
}

// 3. art/ の Apache-2.0 ライセンス検証 & verdict 集計
const verdictStats = { accepted: 0, rejected_vlm: 0, other: 0 }
for (const pack of TARGET_PACKS) {
  for (const [slotDir] of REQUIRED_SLOTS) {
    const mPath = join(ART_DIR, pack, slotDir, "manifest.json")
    if (!existsSync(mPath)) {
      errors.push(`原本 manifest.json が見つかりません: art/${pack}/${slotDir}/manifest.json`)
      continue
    }
    const manifest = JSON.parse(readFileSync(mPath, "utf8"))
    const models = Array.isArray(manifest.models) ? manifest.models : []
    if (models.length === 0) errors.push(`models が空です: art/${pack}/${slotDir}/manifest.json`)
    for (const model of models) {
      if (model.license !== "Apache-2.0") {
        errors.push(`Apache-2.0 以外のモデルライセンス (${model.name}: ${model.license}) in ${pack}/${slotDir}`)
      }
    }
    if (manifest.verdict === "accepted") verdictStats.accepted += 1
    else if (String(manifest.verdict ?? "").includes("REJECTED")) verdictStats.rejected_vlm += 1
    else verdictStats.other += 1
  }
}

// 4. src/web/asset-pack.ts の登録パス実在検証（登録されているパスがすべて public/ に存在すること）
const assetPackTs = readFileSync(join(ROOT, "src", "web", "asset-pack.ts"), "utf8")
const pathRefs = [...assetPackTs.matchAll(/["'`](?:\.?\/assets\/packs\/|assets\/packs\/)([^"'`]+\.png)["'`]/g)]
for (const pack of TARGET_PACKS) {
  if (!existsSync(join(PACKS_DIR, pack, "pack.json"))) {
    errors.push(`pack.json missing for ${pack}`)
  }
}
for (const match of pathRefs) {
  const relPackPath = match[1]
  if (!existsSync(join(PACKS_DIR, relPackPath))) {
    errors.push(`asset-pack.ts が未生成のパスを参照: ${relPackPath}`)
  }
}

if (errors.length > 0) {
  console.error("VERIFY_PACKS FAILED:")
  for (const e of errors) console.error(" - " + e)
  process.exit(1)
}

console.log(
  JSON.stringify(
    {
      status: "OK",
      packs: TARGET_PACKS,
      totalRequiredSlots: TARGET_PACKS.length * REQUIRED_SLOTS.length,
      publicFileCount: publicFiles.length,
      maxPngBytesFound: Math.max(...publicFiles.filter((f) => f.endsWith(".png")).map((f) => statSync(f).size)),
      manifestVerdicts: verdictStats,
    },
    null,
    2,
  ),
)
