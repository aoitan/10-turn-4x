// F1 の --mbt ITFトレースを生成する。
//   node scripts/generate-f1-traces.mjs          固定シード（npm test の pretest）
//   node scripts/generate-f1-traces.mjs --fresh  固定シードに加えて、毎回変わるシード（npm run mbt:fresh）
// --fresh のシードは F1_SEED で指定でき、出力先の seed.json に残る。
import { spawn } from "node:child_process"
import { randomInt } from "node:crypto"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const MODEL = "formal/f1_slot_movement.qnt"
const PINNED_SEED = 20261125
const MAX_SAMPLES = 1000

/** @typedef {{ main: string, dir: string, seed: number, maxSteps: number, traces: number }} Job */

// 一列は3ターン=12ステップ。2×4は2ターン=8ステップに、決着後の停止を見る1ステップを足す。
/** @param {number} seed @param {string} suffix @returns {Job[]} */
const jobsFor = (seed, suffix) => [
  { main: "f1_slot_movement", dir: `artifacts/f1${suffix}-traces`, seed, maxSteps: 12, traces: 50 },
  { main: "f1_board_2x4", dir: `artifacts/f1-2x4${suffix}-traces`, seed, maxSteps: 9, traces: 20 },
]

function freshSeed() {
  const text = process.env["F1_SEED"]
  if (text === undefined) return randomInt(1, 2 ** 31)
  const seed = Number(text)
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error(`F1_SEED が0以上の整数ではありません: ${text}`)
  return seed
}

/** 古いトレースを残さないよう、出力先を空にしてから生成する。 @param {Job} job @returns {Promise<void>} */
function generate({ main, dir, seed, maxSteps, traces }) {
  const out = join(ROOT, dir)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const args = [
    "run", MODEL, `--main=${main}`, "--mbt", `--seed=${seed}`, `--max-samples=${MAX_SAMPLES}`, `--max-steps=${maxSteps}`,
    `--n-traces=${traces}`, `--out-itf=${dir}/trace_{seq}.itf.json`, "--verbosity=1",
  ]
  return new Promise((resolve, reject) => {
    const child = spawn(join(ROOT, "scripts/quint"), args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] })
    let output = ""
    child.stdout.on("data", (chunk) => (output += chunk))
    child.stderr.on("data", (chunk) => (output += chunk))
    child.on("error", reject)
    child.on("close", (code) => {
      const count = readdirSync(out).filter((file) => file.endsWith(".itf.json")).length
      if (code !== 0) return reject(new Error(`${main}: quint run が終了コード ${code}\n${output}`))
      if (count !== traces) return reject(new Error(`${main}: ${traces}本のはずが ${count}本でした\n${output}`))
      writeFileSync(join(out, "seed.json"), `${JSON.stringify({ main, seed, maxSamples: MAX_SAMPLES, maxSteps, traces })}\n`)
      console.log(`${dir}: ${main} ${count}本（seed=${seed}、max-steps=${maxSteps}）`)
      resolve()
    })
  })
}

const jobs = jobsFor(PINNED_SEED, "")
if (process.argv.includes("--fresh")) jobs.push(...jobsFor(freshSeed(), "-fresh"))
await Promise.all(jobs.map(generate))
