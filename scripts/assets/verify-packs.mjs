#!/usr/bin/env node
/**
 * M14-WP8 配布パック・ライセンス来歴・public/ 全体衛生検証スクリプト（純 Node。Python / Pillow 不要）。
 * 使い方:
 *   node scripts/assets/verify-packs.mjs                      # 既定 3 島
 *   node scripts/assets/verify-packs.mjs --pack <id>[,<id>]   # 指定パック（複数回指定可）
 *   node scripts/assets/verify-packs.mjs --all                # public/assets/packs/ 内の pack.json を持つ全ディレクトリ
 * 違反が 1 件でもあれば exit 1 で停止する。
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { inflateSync } from "node:zlib"

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, "../..")
const PUBLIC_DIR = join(ROOT, "public")
const PACKS_DIR = join(PUBLIC_DIR, "assets", "packs")
const ART_DIR = join(ROOT, "art")

const DEFAULT_PACKS = ["astral_sanctuary", "ferro_cogs", "spore_veins"]
/** [スロットdir, 論理ID, civ 変種あり, memory 変種あり]
 * @type {ReadonlyArray<readonly [string, string, boolean, boolean]>} */
const REQUIRED_SLOTS = [
  ["terrain_plain", "terrain.plain", false, true],
  ["terrain_sea", "terrain.sea", false, true],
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
const ALLOWED_EXTENSIONS = new Set([".png", ".json"])
const MAX_PNG_BYTES = 80 * 1024
const PNG_SIGNATURE = "89504e470d0a1a0a"

/** @type {string[]} */
const errors = []

// ---------- CLI ----------
/** @param {string[]} argv @returns {string[]} */
function parseArgs(argv) {
  /** @type {string[]} */
  const packs = []
  let all = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--all") all = true
    else if (a === "--pack") {
      const v = argv[++i]
      if (v === undefined) throw new Error("--pack には ID が必要です")
      packs.push(...v.split(",").filter(Boolean))
    } else if (a.startsWith("--pack=")) packs.push(...a.slice(7).split(",").filter(Boolean))
    else throw new Error(`未知の引数: ${a}`)
  }
  if (all) {
    return readdirSync(PACKS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(PACKS_DIR, d.name, "pack.json")))
      .map((d) => d.name)
      .sort()
  }
  return packs.length > 0 ? [...new Set(packs)] : DEFAULT_PACKS
}

let TARGET_PACKS
try {
  TARGET_PACKS = parseArgs(process.argv.slice(2))
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(2)
}

// ---------- PNG デコード（純 Node） ----------
/** @param {Buffer} buf @param {string} label */
function decodePng(buf, label) {
  if (buf.subarray(0, 8).toString("hex") !== PNG_SIGNATURE) throw new Error(`${label}: 不正な PNG シグネチャ`)
  let pos = 8
  let ihdr = null
  /** @type {Buffer[]} */
  const idat = []
  /** @type {string[]} */
  const texts = []
  let sawIend = false
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString("latin1", pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (data.length !== len) throw new Error(`${label}: チャンク ${type} が途中で切れています`)
    pos += 12 + len
    if (type === "IHDR") {
      ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), bitDepth: data[8], colorType: data[9], interlace: data[12] }
    } else if (type === "IDAT") idat.push(data)
    else if (type === "tEXt") texts.push(data.toString("latin1"))
    else if (type === "zTXt") {
      const nul = data.indexOf(0)
      texts.push(data.toString("latin1", 0, nul), inflateSync(data.subarray(nul + 2)).toString("latin1"))
    } else if (type === "iTXt") {
      // keyword\0 flag method lang\0 translated\0 text
      const n1 = data.indexOf(0)
      const flag = data[n1 + 1]
      const n2 = data.indexOf(0, n1 + 3)
      const n3 = data.indexOf(0, n2 + 1)
      const body = data.subarray(n3 + 1)
      texts.push(data.toString("utf8", 0, n1), data.toString("utf8", n1 + 3, n3), (flag === 1 ? inflateSync(body) : body).toString("utf8"))
    } else if (type === "IEND") {
      sawIend = true
      break
    }
  }
  if (ihdr === null) throw new Error(`${label}: IHDR がありません`)
  if (!sawIend) throw new Error(`${label}: IEND がありません`)
  if (!(ihdr.width > 0 && ihdr.height > 0)) throw new Error(`${label}: 寸法が不正 ${ihdr.width}x${ihdr.height}`)
  if (ihdr.bitDepth !== 8 || ihdr.colorType !== 6) throw new Error(`${label}: 8bit RGBA ではありません (bitDepth=${ihdr.bitDepth}, colorType=${ihdr.colorType})`)
  if (ihdr.interlace !== 0) throw new Error(`${label}: インターレース PNG は未対応です`)

  const raw = inflateSync(Buffer.concat(idat))
  const bpp = 4
  const stride = ihdr.width * bpp
  if (raw.length !== (stride + 1) * ihdr.height) throw new Error(`${label}: 展開サイズ不一致 (${raw.length})`)
  const pixels = Buffer.alloc(stride * ihdr.height)
  for (let y = 0; y < ihdr.height; y++) {
    const ft = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const dst = y * stride
    for (let x = 0; x < stride; x++) {
      const cur = raw[src + x]
      const a = x >= bpp ? pixels[dst + x - bpp] : 0
      const b = y > 0 ? pixels[dst - stride + x] : 0
      const c = x >= bpp && y > 0 ? pixels[dst - stride + x - bpp] : 0
      let v
      switch (ft) {
        case 0: v = cur; break
        case 1: v = cur + a; break
        case 2: v = cur + b; break
        case 3: v = cur + ((a + b) >> 1); break
        case 4: {
          const p = a + b - c
          const pa = Math.abs(p - a)
          const pb = Math.abs(p - b)
          const pc = Math.abs(p - c)
          v = cur + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
          break
        }
        default: throw new Error(`${label}: 不明なフィルタ種別 ${ft} (行 ${y})`)
      }
      pixels[dst + x] = v & 0xff
    }
  }
  let aMin = 255
  let aMax = 0
  for (let i = 3; i < pixels.length; i += 4) {
    const al = pixels[i]
    if (al < aMin) aMin = al
    if (al > aMax) aMax = al
  }
  return { width: ihdr.width, height: ihdr.height, aMin, aMax, texts, pixels }
}

/** @param {string} p */
const rel = (p) => relative(ROOT, p)
/** @typedef {ReturnType<typeof decodePng>} DecodedPng */
/** @type {Map<string, DecodedPng | null>} */
const decoded = new Map()
/** @param {string} file @returns {DecodedPng | null} */
function decodeFile(file) {
  const cached = decoded.get(file)
  if (cached !== undefined) return cached
  /** @type {DecodedPng | null} */
  let result = null
  try {
    result = decodePng(readFileSync(file), rel(file))
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err))
  }
  decoded.set(file, result)
  return result
}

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

// ---------- 1. public/ 全体の衛生検査（拡張子ホワイトリスト・PNG 全件デコード・文字列） ----------
const publicFiles = walkFiles(PUBLIC_DIR)
for (const file of publicFiles) {
  const name = file.split("/").pop() ?? ""
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : ""
  if (!ALLOWED_EXTENSIONS.has(ext)) errors.push(`public/ に許可されない拡張子 (${ext || "なし"}): ${rel(file)}`)
  if (FORBIDDEN_FILENAMES.has(name)) errors.push(`禁止ファイル名が public/ 配下に存在します: ${rel(file)}`)
  if (ext === ".png") {
    const size = statSync(file).size
    if (size <= 0 || size > MAX_PNG_BYTES) errors.push(`PNG サイズ違反 (${size} bytes > ${MAX_PNG_BYTES}): ${rel(file)}`)
    const img = decodeFile(file)
    if (img !== null) {
      if (img.aMin >= 250 || img.aMax <= 10) errors.push(`アルファ範囲が不正 [${img.aMin}, ${img.aMax}]（不透過塗りつぶし or 完全透明）: ${rel(file)}`)
      for (const t of img.texts) for (const bad of FORBIDDEN_STRINGS) if (t.includes(bad)) errors.push(`PNG テキストチャンクに禁止文字列 (${bad}): ${rel(file)}`)
    }
  } else {
    const text = readFileSync(file, "utf8")
    for (const bad of FORBIDDEN_STRINGS) if (text.includes(bad)) errors.push(`禁止文字列 (${bad}) が ${rel(file)} に含まれています`)
  }
}

// ---------- 2. ASSET_PACKS の動的解決（実オブジェクトを import） ----------
const { ASSET_PACKS } = await import(pathToFileURL(join(ROOT, "src/web/asset-pack.ts")).href)
/** @param {string} spritePath */
const toAbs = (spritePath) => join(PACKS_DIR, spritePath.replace(/^\.?\/?assets\/packs\//, ""))

// 登録済み全パックの全スプライトパスの実在確認と IHDR 寸法一致
for (const [packId, manifest] of Object.entries(ASSET_PACKS)) {
  for (const [logicalId, slot] of Object.entries(manifest.slots)) {
    const paths = [slot.spritePath, slot.memorySpritePath, slot.civVariants?.A, slot.civVariants?.B].filter((p) => typeof p === "string")
    for (const p of paths) {
      const abs = toAbs(p)
      if (!existsSync(abs)) {
        errors.push(`${packId}/${logicalId}: 未生成のパスを参照 ${p}`)
        continue
      }
      const img = decodeFile(abs)
      if (img !== null && (img.width !== slot.width || img.height !== slot.height)) {
        errors.push(`${packId}/${logicalId}: ${p} の IHDR ${img.width}x${img.height} が ASSET_PACKS ${slot.width}x${slot.height} と不一致`)
      }
    }
  }
}

// ---------- 3. 対象パックごとの 15 必須契約 ----------
const verdictStats = { accepted: 0, rejected_vlm: 0, other: 0 }
for (const pack of TARGET_PACKS) {
  const pdir = join(PACKS_DIR, pack)
  const packJsonPath = join(pdir, "pack.json")
  if (!existsSync(packJsonPath)) {
    errors.push(`pack.json が見つかりません: ${rel(packJsonPath)}`)
    continue
  }
  const meta = JSON.parse(readFileSync(packJsonPath, "utf8"))
  if (meta.license !== "Apache-2.0" || meta.camera !== "oblique_35") errors.push(`${pack}: pack.json の license/camera が不正`)
  const registered = ASSET_PACKS[pack]
  if (registered === undefined) {
    errors.push(`${pack}: src/web/asset-pack.ts の ASSET_PACKS に未登録`)
    continue
  }
  for (const [slotDir, logicalId, isCiv, hasMem] of REQUIRED_SLOTS) {
    const slot = registered.slots[logicalId]
    if (slot === undefined) {
      errors.push(`${pack}/${logicalId}: ASSET_PACKS に未登録`)
      continue
    }
    const metaSlot = meta.slots?.[logicalId]
    if (metaSlot === undefined) errors.push(`${pack}/${logicalId}: pack.json に未登録`)
    // ファイル存在＋寸法一致
    /** @type {[string, string | undefined, boolean][]} */
    const expectFiles = [[`${slotDir}.png`, slot.spritePath, true]]
    if (hasMem) expectFiles.push([`${slotDir}_memory.png`, slot.memorySpritePath, false])
    if (isCiv) expectFiles.push([`${slotDir}_civ_a.png`, slot.civVariants?.A, false], [`${slotDir}_civ_b.png`, slot.civVariants?.B, false])
    for (const [fname, registeredPath, isMain] of expectFiles) {
      const abs = join(pdir, fname)
      if (!existsSync(abs)) {
        errors.push(`${pack}/${logicalId}: 実ファイルがありません ${rel(abs)}`)
        continue
      }
      if (registeredPath === undefined) {
        errors.push(`${pack}/${logicalId}: ${fname} が ASSET_PACKS に登録されていません`)
      } else if (toAbs(registeredPath) !== abs) {
        errors.push(`${pack}/${logicalId}: ASSET_PACKS のパス (${registeredPath}) が ${fname} と一致しません`)
      }
      const img = decodeFile(abs)
      if (img === null) continue
      if (img.width !== slot.width || img.height !== slot.height) {
        errors.push(`${pack}/${logicalId}: ${fname} の IHDR ${img.width}x${img.height} が ASSET_PACKS ${slot.width}x${slot.height} と不一致`)
      }
      if (isMain && metaSlot !== undefined && (img.width !== metaSlot.width || img.height !== metaSlot.height)) {
        errors.push(`${pack}/${logicalId}: IHDR ${img.width}x${img.height} が pack.json ${metaSlot.width}x${metaSlot.height} と不一致`)
      }
    }
    if (isCiv) {
      const a = decodeFile(join(pdir, `${slotDir}_civ_a.png`))
      const b = decodeFile(join(pdir, `${slotDir}_civ_b.png`))
      if (a !== null && b !== null) {
        const same = a.width === b.width && a.height === b.height && a.pixels.equals(b.pixels)
        if (same) errors.push(`${pack}/${slotDir}: civ_a と civ_b が同一です`)
      }
    }
    // 原本 manifest のライセンス・verdict（art/ は配布対象外だが来歴として検証）
    const mPath = join(ART_DIR, pack, slotDir, "manifest.json")
    if (!existsSync(mPath)) {
      errors.push(`原本 manifest.json が見つかりません: ${rel(mPath)}`)
      continue
    }
    const manifest = JSON.parse(readFileSync(mPath, "utf8"))
    const models = Array.isArray(manifest.models) ? manifest.models : []
    if (models.length === 0) errors.push(`models が空です: ${rel(mPath)}`)
    for (const model of models) if (model.license !== "Apache-2.0") errors.push(`Apache-2.0 以外のモデルライセンス (${model.name}: ${model.license}) in ${pack}/${slotDir}`)
    if (manifest.verdict === "accepted") verdictStats.accepted += 1
    else if (String(manifest.verdict ?? "").includes("REJECTED")) verdictStats.rejected_vlm += 1
    else verdictStats.other += 1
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
      pngDecoded: decoded.size,
      maxPngBytesFound: Math.max(...publicFiles.filter((f) => f.endsWith(".png")).map((f) => statSync(f).size)),
      manifestVerdicts: verdictStats,
    },
    null,
    2,
  ),
)
