// M5a F6（formal/f6_hybrid_fog.qnt）の --mbt ITF トレースを生成する。
//   node scripts/generate-f6-traces.mjs          固定シード（npm test の pretest）→ artifacts/m5a-traces（f6_mbt 50本）と
//                                                 artifacts/m5a-fog-traces（霧の事象の補完、下記）
//   node scripts/generate-f6-traces.mjs --fresh  固定シードに加えて、毎回変わるシードの f6_mbt 50本 → artifacts/m5a-fresh-traces
// --fresh のシードは F6_SEED で指定でき、出力先の seed.json に残る。
//
// f6_mbt（3T・全6部隊・全操作・会心とファンブルあり・霧あり）の素のランダム実行は、nondet の部隊 × 全マスがほとんど外れて
// 手番終了・解禁・追加研究に偏り、通過→手番終了の公開・再暗転と再接近・1歩外の視認と離脱・歩く前の長距離攻撃・ADR-M5a-01 の複合手番が
// 起きにくい。その照合は、tests/mbt/models/f6_fog_mbt.qnt（f6_mbt と同じ定数）のガイド付き step で補う:
//   台本 step 4本（redarkStep・sightStep・seaStep・compositeStep。決定的なので各1本）、探索 step（skirmishStep）30本、
//   霧なしの比較インスタンス f6_fog_mbt_nofog の機械の step 10本。
//
// F6 の quint run は霧の同期で F5 より遅い（f6_mbt で毎秒7本程度）ので、標本数は F5（1000）より絞る。f6_mbt は 100 標本から 50 本、
// 探索 step は 60 標本から 30 本を出す（重複が2割未満で、非空虚カバレッジを満たすことは tests/mbt/f6-conformance.test.ts で確かめる）。
import { spawnSync } from "node:child_process"
import { randomInt } from "node:crypto"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
export const MODEL = "formal/f6_hybrid_fog.qnt"
export const PINNED_SEED = 20261203
export const FOG_SEED = 20261204
export const MAX_STEPS = 50
export const TRACES = 50
export const SKIRMISH_TRACES = 30
export const NOFOG_TRACES = 10
/** 霧の事象の補完（formal を変えずに f6_machine を import し、step の値域だけを絞ったガイド付き step）。 */
export const FOG_MODEL = "tests/mbt/models/f6_fog_mbt.qnt"
export const SCRIPTED_STEPS = ["redarkStep", "sightStep", "seaStep", "compositeStep"]
const MBT_SAMPLES = 100
const SKIRMISH_SAMPLES = 60

/**
 * @typedef {{ model: string, main: string, step?: string, prefix: string, seed: number, traces: number, samples: number }} Run
 * @typedef {{ dir: string, runs: Run[] }} Job
 */

function freshSeed() {
  const text = process.env["F6_SEED"]
  if (text === undefined) return randomInt(1, 2 ** 31)
  const seed = Number(text)
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error(`F6_SEED が0以上の整数ではありません: ${text}`)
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
  dir, runs: [{ model: MODEL, main: "f6_mbt", prefix: "trace", seed, traces: TRACES, samples: MBT_SAMPLES }],
})

/** @type {Job[]} */
const jobs = [
  mbtJob("artifacts/m5a-traces", PINNED_SEED),
  {
    dir: "artifacts/m5a-fog-traces",
    runs: [
      ...SCRIPTED_STEPS.map((step) => ({
        model: FOG_MODEL, main: "f6_fog_mbt", step, prefix: step.replace(/Step$/, ""), seed: FOG_SEED, traces: 1, samples: 1,
      })),
      { model: FOG_MODEL, main: "f6_fog_mbt", step: "skirmishStep", prefix: "skirmish", seed: FOG_SEED, traces: SKIRMISH_TRACES, samples: SKIRMISH_SAMPLES },
      { model: FOG_MODEL, main: "f6_fog_mbt_nofog", step: "step", prefix: "nofog", seed: FOG_SEED, traces: NOFOG_TRACES, samples: NOFOG_TRACES },
    ],
  },
]
if (process.argv.includes("--fresh")) jobs.push(mbtJob("artifacts/m5a-fresh-traces", freshSeed()))
for (const job of jobs) generate(job)
