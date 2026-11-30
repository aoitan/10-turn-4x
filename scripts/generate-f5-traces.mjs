// M4b F5（formal/f5_tech_ranged.qnt）の --mbt ITF トレースを生成する。
//   node scripts/generate-f5-traces.mjs          固定シード（npm test の pretest）→ artifacts/m4b-traces（f5_mbt 50本）と
//                                                 artifacts/m4b-ranged-traces（M4b 事象の補完、下記）
//   node scripts/generate-f5-traces.mjs --fresh  固定シードに加えて、毎回変わるシードの f5_mbt 50本 → artifacts/m4b-fresh-traces
// --fresh のシードは F5_SEED で指定でき、出力先の seed.json に残る。
//
// f5_mbt（3T・全6部隊・両勢力が徴兵・解禁・追加研究・会心とファンブルあり）の素のランダム実行は、nondet の部隊 × 全マスがほとんど外れて
// 手番終了・解禁・追加研究に偏り、長距離反撃・致死反撃・航路化・内政の +1・中世の科学勝利が起きにくい（M4b-T01-report.md §8）。
// その照合は、tests/mbt/models/f5_ranged_mbt.qnt（f5_mbt と同じ定数）のガイド付き step で補う:
//   台本 step 7本（lethalStep・counterStep・minDamageStep・navigationStep・domesticStep・spreadStep・medievalStep。決定的なので各1本）と、
//   探索 step（skirmishStep。実行できる引数だけに絞った無作為な操作）30本。
// quint run は1回あたり数秒〜十数秒で終わるので、直列に実行する。
import { spawnSync } from "node:child_process"
import { randomInt } from "node:crypto"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
export const MODEL = "formal/f5_tech_ranged.qnt"
export const PINNED_SEED = 20261201
export const RANGED_SEED = 20261202
export const MAX_STEPS = 50
export const TRACES = 50
export const SKIRMISH_TRACES = 30
/** M4b 事象の補完（formal を変えずに f5_machine を import し、step の値域だけを絞ったガイド付き step）。 */
export const RANGED_MODEL = "tests/mbt/models/f5_ranged_mbt.qnt"
export const SCRIPTED_STEPS = ["lethalStep", "counterStep", "minDamageStep", "navigationStep", "domesticStep", "spreadStep", "medievalStep"]
/** 無作為の実行で試す標本数（F4 と同じ）。台本 step は決定的なので1本だけ試す。 */
const MAX_SAMPLES = 1000

/**
 * @typedef {{ model: string, main: string, step?: string, prefix: string, seed: number, traces: number, samples: number }} Run
 * @typedef {{ dir: string, runs: Run[] }} Job
 */

function freshSeed() {
  const text = process.env["F5_SEED"]
  if (text === undefined) return randomInt(1, 2 ** 31)
  const seed = Number(text)
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error(`F5_SEED が0以上の整数ではありません: ${text}`)
  return seed
}

/** @param {string} dir @param {Run} run */
function runQuint(dir, { model, main, step, prefix, seed, traces, samples }) {
  const args = [
    "run", model, `--main=${main}`, ...(step === undefined ? [] : [`--step=${step}`]), "--mbt", `--seed=${seed}`,
    `--max-samples=${samples}`, `--max-steps=${MAX_STEPS}`, `--n-traces=${traces}`, "--invariant=allInvariants",
    `--out-itf=${dir}/${prefix}_{seq}.itf.json`, "--verbosity=1",
  ]
  const started = Date.now()
  const child = spawnSync(join(ROOT, "scripts/quint"), args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  const output = `${child.stdout ?? ""}${child.stderr ?? ""}`
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error(`${main}${step ? `/${step}` : ""}: quint run が終了コード ${child.status}\n${output}`)
  const count = readdirSync(join(ROOT, dir)).filter((file) => file.startsWith(`${prefix}_`) && file.endsWith(".itf.json")).length
  if (count !== traces) throw new Error(`${main}${step ? `/${step}` : ""}: ${traces}本のはずが ${count}本でした\n${output}`)
  console.log(`${dir}: ${main}${step ? `/${step}` : ""} ${count}本（seed=${seed}、max-steps=${MAX_STEPS}、max-samples=${samples}、${Date.now() - started}ms）`)
}

/** 古いトレースを残さないよう、出力先を空にしてから生成する。 @param {Job} job */
function generate({ dir, runs }) {
  const out = join(ROOT, dir)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  for (const run of runs) runQuint(dir, run)
  const meta = (/** @type {Run} */ { model, main, step, prefix, seed, traces, samples }) =>
    ({ model, main, ...(step === undefined ? {} : { step }), prefix, seed, maxSamples: samples, maxSteps: MAX_STEPS, traces })
  const record = runs.length === 1 ? meta(/** @type {Run} */ (runs[0])) : { runs: runs.map(meta) }
  writeFileSync(join(out, "seed.json"), `${JSON.stringify(record)}\n`)
}

/** @param {string} dir @param {number} seed @returns {Job} */
const mbtJob = (dir, seed) => ({
  dir, runs: [{ model: MODEL, main: "f5_mbt", prefix: "trace", seed, traces: TRACES, samples: MAX_SAMPLES }],
})

/** @type {Job[]} */
const jobs = [
  mbtJob("artifacts/m4b-traces", PINNED_SEED),
  {
    dir: "artifacts/m4b-ranged-traces",
    runs: [
      ...SCRIPTED_STEPS.map((step) => ({
        model: RANGED_MODEL, main: "f5_ranged_mbt", step, prefix: step.replace(/Step$/, ""), seed: RANGED_SEED, traces: 1, samples: 1,
      })),
      { model: RANGED_MODEL, main: "f5_ranged_mbt", step: "skirmishStep", prefix: "skirmish", seed: RANGED_SEED, traces: SKIRMISH_TRACES, samples: MAX_SAMPLES },
    ],
  },
]
if (process.argv.includes("--fresh")) jobs.push(mbtJob("artifacts/m4b-fresh-traces", freshSeed()))
for (const job of jobs) generate(job)
