#!/usr/bin/env node
// @ts-nocheck — CDP の動的 JSON と評価用文字列が中心の撮影ツールなので、型検査の対象から外す。
/**
 * Issue #11「見やすさの確認」: 4島 × 2画面幅の同一局面スクリーンショットを再現可能に撮る。
 *
 * 使い方:
 *   npm run build && node scripts/assets/capture-readability.mjs [--seed-turn <n>] [--skip-sheets]
 *
 * 動作:
 *   1. dist/ を空きポートのローカル HTTP サーバーで配信する（public/ には何も書かない）。
 *   2. インストール済み Google Chrome をヘッドレスで起動し、Node 組み込みの WebSocket で CDP を操作する。
 *   3. 2人対戦（ローカル交代）モードで、固定の貪欲ポリシー（下記 playTurn）を数ターン進めた局面を撮る。
 *      ゲーム側に乱数は無く、AI も使わないので、同じ dist なら同じ局面になる。
 *   4. art/readability/color/<island>-<desktop|mobile>.png へ保存し、
 *      build-readability-sheets.py（Pillow）でグレースケール版とコンタクトシートを作る。
 * 出力先は art/readability/ のみ。
 */
import { createServer } from "node:http"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const DIST = join(ROOT, "dist")
const OUT = join(ROOT, "art", "readability")
const CHROME = process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const PYTHON = process.env.READABILITY_PYTHON ?? "/usr/bin/python3"

export const ISLANDS = process.env.RD_ISLANDS ? process.env.RD_ISLANDS.split(",") : ["astral_sanctuary", "ferro_cogs", "spore_veins", "classic_mediterranean"]
export const VIEWPORTS = {
  desktop: { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
  mobile: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
}
/** 撮影する局面: 2人対戦で、手番ラベルが TURN <この値> に達した時点（開始側 A の手番頭）。 */
const argTurn = process.argv.indexOf("--seed-turn")
export const TARGET_TURN = argTurn >= 0 ? Number(process.argv[argTurn + 1]) : 4
const MAX_ACTIONS_PER_TURN = 3
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".ogg": "audio/ogg", ".wav": "audio/wav" }
async function serveDist() {
  const server = createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname)
    if (p.endsWith("/")) p += "index.html"
    const file = join(DIST, p)
    if (!file.startsWith(DIST)) { res.writeHead(403); res.end(); return }
    try {
      const body = await readFile(file)
      res.writeHead(200, { "content-type": MIME[extname(p)] ?? "application/octet-stream" })
      res.end(body)
    } catch { res.writeHead(404); res.end() }
  })
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok))
  return server
}

async function launchChrome() {
  const userDataDir = mkdtempSync(join(tmpdir(), "readability-chrome-"))
  const child = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", "--mute-audio", `--user-data-dir=${userDataDir}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })
  const wsUrl = await new Promise((ok, ng) => {
    let buf = ""
    child.stderr.on("data", (d) => { buf += d; const m = buf.match(/ws:\/\/[^\s]+/); if (m) ok(m[0]) })
    child.on("exit", () => ng(new Error("Chrome が起動直後に終了した")))
    setTimeout(() => ng(new Error("Chrome の DevTools WebSocket 待ちがタイムアウト")), 20000)
  })
  return { child, wsUrl, close() { child.kill(); try { rmSync(userDataDir, { recursive: true, force: true }) } catch { /* 後始末の失敗は無視 */ } } }
}

async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((ok, ng) => { ws.onopen = ok; ws.onerror = ng })
  let seq = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id !== undefined && pending.has(m.id)) {
      const { ok, ng } = pending.get(m.id)
      pending.delete(m.id)
      if (m.error) ng(new Error(JSON.stringify(m.error))); else ok(m.result)
    }
  }
  return (method, params = {}, sessionId) => new Promise((ok, ng) => { const id = ++seq; pending.set(id, { ok, ng }); ws.send(JSON.stringify({ id, method, params, sessionId })) })
}

/** ページ内で実行する決定論的ヘルパー。DOM の data-* と aria-label だけを読む。 */
const PAGE_HELPERS = String.raw`
(() => {
  const $ = (s) => document.querySelector(s)
  const fire = (el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }))
  const tile = (id) => document.querySelector('#board [data-tile-id="' + id + '"]')
  const turnText = () => ($("#turn-label")?.textContent ?? "") + " " + ($("#turn-civ-label")?.textContent ?? "")
  const activePlayer = () => (/[●◆]\s*([AB])/.exec($("#turn-label")?.textContent ?? "") ?? [])[1] ?? "A"
  const turnNo = () => Number((/T(\d+)\s*\/\s*\d+/.exec($("#turn-label")?.textContent ?? "") ?? [])[1] ?? 0)
  const visible = (el) => el && !el.hidden && el.offsetParent !== null
  const info = (g) => ({ id: g.dataset.tileId, vis: g.dataset.visibility, owner: g.dataset.owner, feature: g.dataset.feature, resource: g.dataset.resourceSlot ?? null, fac: g.dataset.facilities ?? "", move: g.dataset.move === "true", aria: g.getAttribute("aria-label") ?? "" })
  const tiles = () => [...document.querySelectorAll("#board [data-tile-id]")].map(info)
  const unitTiles = (p) => tiles().filter((t) => t.vis === "Visible" && new RegExp("(^|、)" + p + "\\d+がいる").test(t.aria) && !t.aria.includes("この手番は行動できない"))
  const pickModals = () => {
    let n = 0
    for (const sel of ["#ruins-modal .ruins-card", "#objective-modal .objective-card", ".ruins-card", ".objective-card"]) {
      const b = [...document.querySelectorAll(sel)].find(visible)
      if (b) { fire(b); n++; break }
    }
    return n
  }
  window.__rd = { $, fire, tile, activePlayer, turnNo, info, tiles, unitTiles, pickModals, visible, turnText }
})()
`

async function openPage(send, port, viewport) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" })
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true })
  const S = (m, p) => send(m, p, sessionId)
  await S("Page.enable")
  await S("Emulation.setDeviceMetricsOverride", viewport)
  if (viewport.mobile) await S("Emulation.setTouchEmulationEnabled", { enabled: true })
  await S("Page.navigate", { url: `http://127.0.0.1:${port}/` })
  const ev = async (expression) => {
    const r = await S("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(`評価エラー: ${expression.slice(0, 80)} → ${JSON.stringify(r.exceptionDetails).slice(0, 300)}`)
    return r.result.value
  }
  for (let i = 0; i < 50; i++) { if (await ev(`document.querySelectorAll(".island-card").length`).catch(() => 0) >= 4) break; await sleep(200) }
  await ev(PAGE_HELPERS)
  return { S, ev, close: () => send("Target.closeTarget", { targetId }) }
}

/** 1手番ぶんの固定ポリシー。モーダルを先頭の選択肢で閉じ、各ユニットを「施設建設（資金があれば） > 遺跡 > 資源 > 未探索マスへ接近」の順で動かす。 */
async function playTurn(ev) {
  const settle = () => sleep(350)
  const modals = async () => { for (let k = 0; k < 4; k++) { if (!(await ev(`__rd.pickModals()`))) break; await settle() } }
  await modals()
  for (let action = 0; action < MAX_ACTIONS_PER_TURN; action++) {
    const done = await ev(`(() => {
      const R = window.__rd, p = R.activePlayer()
      const seen = (window.__rdSeen = window.__rdSeen ?? new Set())
      const center = (id) => { const r = R.tile(id).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }
      const fog = R.tiles().filter((t) => t.vis === "Unexplored").map((t) => center(t.id))
      const nearestFog = (id) => { const [x, y] = center(id); let m = 1e9; for (const [fx, fy] of fog) m = Math.min(m, Math.hypot(fx - x, fy - y)); return m }
      for (const u of R.unitTiles(p)) {
        R.fire(R.tile(u.id))
        // 資金が足りて建てられる施設があれば、移動より先に建てる（経済 > 科学 > 防衛）。
        const tileInfo = R.info(R.tile(u.id))
        if (tileInfo.fac === "") {
          for (const id of ["build-economic", "build-science", "build-defense"]) {
            const b = document.getElementById(id)
            if (b && !b.disabled) { b.click(); return "build:" + id + "@" + u.id }
          }
        }
        const moves = R.tiles().filter((t) => t.move)
        if (moves.length === 0) continue
        const score = (t) => (t.feature === "Ruins" ? 1000 : 0) + (t.resource ? 400 : 0) + (t.owner !== p ? 50 : 0) - nearestFog(t.id) / 10 - (seen.has(p + t.id) ? 500 : 0) - Number(t.id) / 1000
        moves.sort((x, y) => score(y) - score(x))
        seen.add(p + u.id)
        R.fire(R.tile(moves[0].id))
        seen.add(p + moves[0].id)
        return "move:" + u.id + "->" + moves[0].id
      }
      return ""
    })()`)
    if (process.env.RD_DEBUG) console.log("  action:", done || "(none)", await ev(`__rd.tiles().filter((t) => /がいる/.test(t.aria)).map((t) => t.id + ":" + t.vis).join(",")`))
    if (done === "") break
    await settle()
    await modals()
  }
  await ev(`(() => { const b = document.getElementById("end-turn"); if (b && !b.disabled) b.click() })()`)
  await settle()
  await modals()
}

async function captureIsland(send, port, island, viewportName) {
  const page = await openPage(send, port, VIEWPORTS[viewportName])
  const { S, ev } = page
  const log = []
  try {
    await ev(`__rd.fire(document.querySelector('.island-card[data-island-id="${island}"]'))`)
    await sleep(300)
    await ev(`__rd.fire(document.querySelector('[data-setup-mode="human-vs-human"]'))`)
    await sleep(200)
    await ev(`document.getElementById("island-start").click()`)
    await sleep(900)
    let guard = 0
    while ((await ev(`__rd.turnNo()`)) < TARGET_TURN || (await ev(`__rd.activePlayer()`)) !== "A") {
      if (++guard > 40) throw new Error("目標ターンに到達できなかった: " + (await ev(`document.getElementById("status").textContent`)))
      await playTurn(ev)
      if (process.env.RD_DEBUG) console.log("  turn:", await ev(`document.getElementById("turn-label").textContent + " / " + document.getElementById("status").textContent`))
    }
    for (let k = 0; k < 4; k++) { if (!(await ev(`__rd.pickModals()`))) break; await sleep(350) }
    // カーソルや選択の枠を外し、盤面だけの状態にしてから撮る。
    await ev(`(() => { const b = document.getElementById("deselect"); if (b && !b.disabled) b.click() })()`)
    await sleep(1800)
    const summary = await ev(`(() => { const t = __rd.tiles(); const c = (f) => t.filter(f).length; return { top: document.getElementById("turn-label").textContent.replace(/\s+/g, " ").trim(), visible: c((x) => x.vis === "Visible"), memory: c((x) => x.vis === "Explored"), unexplored: c((x) => x.vis === "Unexplored"), units: c((x) => /がいる/.test(x.aria)), facilities: c((x) => x.fac !== ""), resources: c((x) => x.resource), ruins: c((x) => x.feature === "Ruins") } })()`)
    log.push(summary)
    const shot = await S("Page.captureScreenshot", { format: "png" })
    const file = join(OUT, "color", `${island}-${viewportName}.png`)
    await writeFile(file, Buffer.from(shot.data, "base64"))
    return { file, summary }
  } finally {
    await page.close().catch(() => {})
  }
}

async function main() {
  await mkdir(join(OUT, "color"), { recursive: true })
  await mkdir(join(OUT, "gray"), { recursive: true })
  const server = await serveDist()
  const port = server.address().port
  const chrome = await launchChrome()
  const results = []
  try {
    const send = await connectCdp(chrome.wsUrl)
    for (const island of ISLANDS) {
      for (const vp of Object.keys(VIEWPORTS)) {
        const r = await captureIsland(send, port, island, vp)
        results.push({ island, viewport: vp, ...r.summary })
        console.log(`captured ${island}-${vp}: ${JSON.stringify(r.summary)}`)
      }
    }
  } finally {
    chrome.close()
    server.close()
  }
  await writeFile(join(OUT, "capture-summary.json"), JSON.stringify({ targetTurn: TARGET_TURN, viewports: VIEWPORTS, results }, null, 2) + "\n")
  if (!process.argv.includes("--skip-sheets")) {
    const py = spawnSync(PYTHON, [join(ROOT,"scripts/assets/build-readability-sheets.py"), OUT], { stdio: "inherit" })
    if (py.status !== 0) throw new Error("build-readability-sheets.py が失敗した（Pillow が使える python3 を READABILITY_PYTHON で指定できる）")
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
