// M3 F0（formal/f0_mvp_integrated.qnt の f0_mvp_main）の --mbt ITF トレースを生成する。
//   node scripts/generate-f0-traces.mjs          固定シード（npm test の pretest）→ artifacts/m3-traces
//   node scripts/generate-f0-traces.mjs --fresh  固定シードに加えて、毎回変わるシード → artifacts/m3-fresh-traces
// --fresh のシードは F0_SEED で指定でき、出力先の seed.json に残る。
//
// f0_mvp_main は2ターン（1ゲームは最長でも手番終了4回＋操作16回）なので、--max-steps=40 で全トレースが決着まで届き、
// 残りは決着後の stayFinished になる（首都陥落・経済勝利・2T の VP 決着・Draw を含む）。
// 10ターンの VP 決着は、通行回数の頭打ちと写しの省略をした縮約（f0_mvp_ten_turns）では TS と照合できないので、
// Witness W0-08（f0_witnesses_ten）で照合する。quint run は1回あたり数十秒で終わるので、直列に実行する。
import { spawnSync } from "node:child_process"
import { randomInt } from "node:crypto"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
export const MODEL = "formal/f0_mvp_integrated.qnt"
export const MAIN = "f0_mvp_main"
export const PINNED_SEED = 20261128
export const MAX_STEPS = 40
export const TRACES = 50
const MAX_SAMPLES = 1000

/** @typedef {{ dir: string, seed: number }} Job */

function freshSeed() {
  const text = process.env["F0_SEED"]
  if (text === undefined) return randomInt(1, 2 ** 31)
  const seed = Number(text)
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error(`F0_SEED が0以上の整数ではありません: ${text}`)
  return seed
}

/** 古いトレースを残さないよう、出力先を空にしてから生成する。 @param {Job} job */
function generate({ dir, seed }) {
  const out = join(ROOT, dir)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const args = [
    "run", MODEL, `--main=${MAIN}`, "--mbt", `--seed=${seed}`, `--max-samples=${MAX_SAMPLES}`, `--max-steps=${MAX_STEPS}`,
    `--n-traces=${TRACES}`, `--out-itf=${dir}/trace_{seq}.itf.json`, "--verbosity=1",
  ]
  const started = Date.now()
  const child = spawnSync(join(ROOT, "scripts/quint"), args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  const output = `${child.stdout ?? ""}${child.stderr ?? ""}`
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error(`${MAIN}: quint run が終了コード ${child.status}\n${output}`)
  const count = readdirSync(out).filter((file) => file.endsWith(".itf.json")).length
  if (count !== TRACES) throw new Error(`${MAIN}: ${TRACES}本のはずが ${count}本でした\n${output}`)
  const meta = { model: MODEL, main: MAIN, seed, maxSamples: MAX_SAMPLES, maxSteps: MAX_STEPS, traces: TRACES }
  writeFileSync(join(out, "seed.json"), `${JSON.stringify(meta)}\n`)
  console.log(`${dir}: ${MAIN} ${count}本（seed=${seed}、max-steps=${MAX_STEPS}、${Date.now() - started}ms）`)
}

/** @type {Job[]} */
const jobs = [{ dir: "artifacts/m3-traces", seed: PINNED_SEED }]
if (process.argv.includes("--fresh")) jobs.push({ dir: "artifacts/m3-fresh-traces", seed: freshSeed() })
for (const job of jobs) generate(job)
