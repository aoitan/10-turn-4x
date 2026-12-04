// M5c F7（formal/f7_ruins_choice.qnt）の --mbt ITF トレースを生成する。
//   node scripts/generate-f7-traces.mjs          固定シード（npm test の pretest）→ artifacts/m5c-traces（f7_mbt 50本）と
//                                                 artifacts/m5c-choice-traces（選択フェーズの事象の補完、下記）
//   node scripts/generate-f7-traces.mjs --fresh  固定シードに加えて、毎回変わるシードの f7_mbt 50本 → artifacts/m5c-fresh-traces
// --fresh のシードは F7_SEED で指定でき、出力先の seed.json に残る。
//
// f7_mbt（3T・全6部隊・全操作・会心とファンブルあり・霧あり・選択あり）の素のランダム実行は、nondet の部隊 × 全マスがほとんど外れて
// 手番終了・解禁・追加研究に偏り、遺跡の初回領有から選択フェーズに入る場面がまれにしか起きない。その照合は
// tests/mbt/models/f7_ruins_choice_mbt.qnt（f7_mbt と同じ定数。quint run --mbt 専用で TLC・TLA+ 変換はしない、ADR-M5c-01）の
// ガイド付き step で補う:
//   台本 step 3本（multiStep・recaptureStep・mixedStep。決定的なので各1本）、探索 step（skirmishStep）30本、
//   霧なしの比較インスタンス f7_choice_mbt_nofog の台本 publicStep 1本と機械の step 10本、
//   選択なしの比較インスタンス f7_choice_mbt_nochoice の台本 immediateStep 1本と機械の step 10本。
//
// 出力先は生成の前に空にし、本数と --max-steps を確かめてから seed.json に生成条件とシードを書く。
import { spawnSync } from "node:child_process"
import { randomInt } from "node:crypto"
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
export const MODEL = "formal/f7_ruins_choice.qnt"
export const PINNED_SEED = 20261205
export const CHOICE_SEED = 20261206
export const MAX_STEPS = 50
export const TRACES = 50
export const SKIRMISH_TRACES = 30
export const BOUNDARY_TRACES = 10
/** 選択フェーズの事象の補完（formal を変えずに f7_machine を import し、step の値域だけを絞ったガイド付き step）。 */
export const CHOICE_MODEL = "tests/mbt/models/f7_ruins_choice_mbt.qnt"
export const SCRIPTED_STEPS = ["multiStep", "recaptureStep", "mixedStep"]
const MBT_SAMPLES = 100
const SKIRMISH_SAMPLES = 60

/**
 * @typedef {{ model: string, main: string, step?: string, prefix: string, seed: number, traces: number, samples: number }} Run
 * @typedef {{ dir: string, runs: Run[] }} Job
 */

function freshSeed() {
  const text = process.env["F7_SEED"]
  if (text === undefined) return randomInt(1, 2 ** 31)
  const seed = Number(text)
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error(`F7_SEED が0以上の整数ではありません: ${text}`)
  return seed
}

/** @param {string} dir @param {Run} run */
function runQuint(dir, { model, main, step, prefix, seed, traces, samples }) {
  const args = [
    "run", model, `--main=${main}`, ...(step === undefined ? [] : [`--step=${step}`]), "--mbt", `--seed=${seed}`,
    `--max-samples=${samples}`, `--max-steps=${MAX_STEPS}`, `--n-traces=${traces}`, "--invariant=allInvariants",
    `--out-itf=${dir}/${prefix}_{seq}.itf.json`, "--verbosity=1",
  ]
  const label = `${main}${step ? `/${step}` : ""}`
  const started = Date.now()
  const child = spawnSync(join(ROOT, "scripts/quint"), args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  const output = `${child.stdout ?? ""}${child.stderr ?? ""}`
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error(`${label}: quint run が終了コード ${child.status}\n${output}`)
  const files = readdirSync(join(ROOT, dir)).filter((file) => file.startsWith(`${prefix}_`) && file.endsWith(".itf.json"))
  if (files.length !== traces) throw new Error(`${label}: ${traces}本のはずが ${files.length}本でした\n${output}`)
  for (const file of files) {
    const states = JSON.parse(readFileSync(join(ROOT, dir, file), "utf8")).states
    if (!Array.isArray(states) || states.length !== MAX_STEPS + 1) {
      throw new Error(`${label}: ${file} の状態数 ${Array.isArray(states) ? states.length : "?"} が --max-steps=${MAX_STEPS}（${MAX_STEPS + 1}状態）と違います`)
    }
  }
  console.log(`${dir}: ${label} ${files.length}本（seed=${seed}、max-steps=${MAX_STEPS}、max-samples=${samples}、${Date.now() - started}ms）`)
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
  dir, runs: [{ model: MODEL, main: "f7_mbt", prefix: "trace", seed, traces: TRACES, samples: MBT_SAMPLES }],
})

/** @param {string} main @param {string} step @param {string} prefix @param {number} traces @param {number} samples @returns {Run} */
const guided = (main, step, prefix, traces, samples) => ({ model: CHOICE_MODEL, main, step, prefix, seed: CHOICE_SEED, traces, samples })

/** @type {Job[]} */
const jobs = [
  mbtJob("artifacts/m5c-traces", PINNED_SEED),
  {
    dir: "artifacts/m5c-choice-traces",
    runs: [
      ...SCRIPTED_STEPS.map((step) => guided("f7_choice_mbt", step, step.replace(/Step$/, ""), 1, 1)),
      guided("f7_choice_mbt", "skirmishStep", "skirmish", SKIRMISH_TRACES, SKIRMISH_SAMPLES),
      guided("f7_choice_mbt_nofog", "publicStep", "public", 1, 1),
      guided("f7_choice_mbt_nofog", "step", "nofog", BOUNDARY_TRACES, BOUNDARY_TRACES),
      guided("f7_choice_mbt_nochoice", "immediateStep", "immediate", 1, 1),
      guided("f7_choice_mbt_nochoice", "step", "nochoice", BOUNDARY_TRACES, BOUNDARY_TRACES),
    ],
  },
]
if (process.argv.includes("--fresh")) jobs.push(mbtJob("artifacts/m5c-fresh-traces", freshSeed()))
for (const job of jobs) generate(job)
