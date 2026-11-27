// v0.3（逐次ターン）F1 の --mbt ITFトレースを生成する。
//   node scripts/generate-f1-traces.mjs          固定シード（npm test の pretest）→ artifacts/v3-traces
//   node scripts/generate-f1-traces.mjs --fresh  固定シードに加えて、毎回変わるシード → artifacts/v3-fresh-traces
// --fresh のシードは F1_SEED で指定でき、出力先の seed.json に残る。
// quint run は1回あたり数秒で終わるので、直列に1本ずつ実行する。
import { spawnSync } from "node:child_process"
import { randomInt } from "node:crypto"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
export const MODEL = "formal/f1_turn_movement.qnt"
export const MAIN = "f1_turn_movement"
export const PINNED_SEED = 20261127
export const MAX_STEPS = 24
export const TRACES = 50
const MAX_SAMPLES = 1000

/** @typedef {{ dir: string, seed: number }} Job */

function freshSeed() {
  const text = process.env["F1_SEED"]
  if (text === undefined) return randomInt(1, 2 ** 31)
  const seed = Number(text)
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error(`F1_SEED が0以上の整数ではありません: ${text}`)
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
  const child = spawnSync(join(ROOT, "scripts/quint"), args, { cwd: ROOT, encoding: "utf8" })
  const output = `${child.stdout ?? ""}${child.stderr ?? ""}`
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error(`${MAIN}: quint run が終了コード ${child.status}\n${output}`)
  const count = readdirSync(out).filter((file) => file.endsWith(".itf.json")).length
  if (count !== TRACES) throw new Error(`${MAIN}: ${TRACES}本のはずが ${count}本でした\n${output}`)
  const meta = { model: MODEL, main: MAIN, seed, maxSamples: MAX_SAMPLES, maxSteps: MAX_STEPS, traces: TRACES }
  writeFileSync(join(out, "seed.json"), `${JSON.stringify(meta)}\n`)
  console.log(`${dir}: ${MAIN} ${count}本（seed=${seed}、max-steps=${MAX_STEPS}）`)
}

/** @type {Job[]} */
const jobs = [{ dir: "artifacts/v3-traces", seed: PINNED_SEED }]
if (process.argv.includes("--fresh")) jobs.push({ dir: "artifacts/v3-fresh-traces", seed: freshSeed() })
for (const job of jobs) generate(job)
