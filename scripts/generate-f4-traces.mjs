// M4a F4（formal/f4_domestic_combat.qnt）の --mbt ITF トレースを生成する。
//   node scripts/generate-f4-traces.mjs          固定シード（npm test の pretest）→ artifacts/m4a-traces（f4_mbt 50本）と
//                                                 artifacts/m4a-combat-traces（戦闘・決着の補完 51本、下記）
//   node scripts/generate-f4-traces.mjs --fresh  固定シードに加えて、毎回変わるシードの f4_mbt 50本 → artifacts/m4a-fresh-traces
// --fresh のシードは F4_SEED で指定でき、出力先の seed.json に残る。
//
// f4_mbt（2T・全6部隊・両勢力が徴兵・会心あり）の素のランダム実行は、nondet の部隊 × 全マスがほとんど外れて手番終了ばかりになり、
// 50本で攻撃が1回しか起きない（M4a-T01 §8。f4_two_turns でも30本で1回だった、M4a-T03 実測）。戦闘・丘・森・防衛施設・会心・
// 首都陥落・Draw の照合は、tests/mbt/models/f4_combat_mbt.qnt（3T・全部隊・徴兵なし・会心あり）のガイド付き step で補う:
//   combatStep（実行できる移動・攻撃・防衛施設の建設だけを選び、手番終了は動けなくなってから）30本、
//   rushStep（相手首都へ近づく移動と攻撃だけ）20本、idleStep（手番終了だけ。3T 末に同点 Draw）1本。
// quint run は1回あたり数十秒で終わるので、直列に実行する。
import { spawnSync } from "node:child_process"
import { randomInt } from "node:crypto"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
export const MODEL = "formal/f4_domestic_combat.qnt"
export const PINNED_SEED = 20261129
export const COMBAT_SEED = 20261130
export const MAX_STEPS = 40
export const TRACES = 50
export const COMBAT_TRACES = 30
export const RUSH_TRACES = 20
/** 戦闘・決着の補完（formal を変えずに f4_machine を import し、step の値域だけを絞ったガイド付き step）。 */
export const COMBAT_MODEL = "tests/mbt/models/f4_combat_mbt.qnt"
const MAX_SAMPLES = 1000

/**
 * @typedef {{ model: string, main: string, step?: string, prefix: string, seed: number, traces: number }} Run
 * @typedef {{ dir: string, runs: Run[] }} Job
 */

function freshSeed() {
  const text = process.env["F4_SEED"]
  if (text === undefined) return randomInt(1, 2 ** 31)
  const seed = Number(text)
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error(`F4_SEED が0以上の整数ではありません: ${text}`)
  return seed
}

/** @param {string} dir @param {Run} run */
function runQuint(dir, { model, main, step, prefix, seed, traces }) {
  const args = [
    "run", model, `--main=${main}`, ...(step === undefined ? [] : [`--step=${step}`]), "--mbt", `--seed=${seed}`,
    `--max-samples=${MAX_SAMPLES}`, `--max-steps=${MAX_STEPS}`, `--n-traces=${traces}`, "--invariant=allInvariants",
    `--out-itf=${dir}/${prefix}_{seq}.itf.json`, "--verbosity=1",
  ]
  const started = Date.now()
  const child = spawnSync(join(ROOT, "scripts/quint"), args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  const output = `${child.stdout ?? ""}${child.stderr ?? ""}`
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error(`${main}${step ? `/${step}` : ""}: quint run が終了コード ${child.status}\n${output}`)
  const count = readdirSync(join(ROOT, dir)).filter((file) => file.startsWith(`${prefix}_`) && file.endsWith(".itf.json")).length
  if (count !== traces) throw new Error(`${main}${step ? `/${step}` : ""}: ${traces}本のはずが ${count}本でした\n${output}`)
  console.log(`${dir}: ${main}${step ? `/${step}` : ""} ${count}本（seed=${seed}、max-steps=${MAX_STEPS}、${Date.now() - started}ms）`)
}

/** 古いトレースを残さないよう、出力先を空にしてから生成する。 @param {Job} job */
function generate({ dir, runs }) {
  const out = join(ROOT, dir)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  for (const run of runs) runQuint(dir, run)
  const meta = (/** @type {Run} */ { model, main, step, prefix, seed, traces }) =>
    ({ model, main, ...(step === undefined ? {} : { step }), prefix, seed, maxSamples: MAX_SAMPLES, maxSteps: MAX_STEPS, traces })
  const record = runs.length === 1 ? meta(/** @type {Run} */ (runs[0])) : { runs: runs.map(meta) }
  writeFileSync(join(out, "seed.json"), `${JSON.stringify(record)}\n`)
}

/** @param {string} dir @param {number} seed @returns {Job} */
const mbtJob = (dir, seed) => ({ dir, runs: [{ model: MODEL, main: "f4_mbt", prefix: "trace", seed, traces: TRACES }] })

/** @type {Job[]} */
const jobs = [
  mbtJob("artifacts/m4a-traces", PINNED_SEED),
  {
    dir: "artifacts/m4a-combat-traces",
    runs: [
      { model: COMBAT_MODEL, main: "f4_combat_mbt", step: "combatStep", prefix: "combat", seed: COMBAT_SEED, traces: COMBAT_TRACES },
      { model: COMBAT_MODEL, main: "f4_combat_mbt", step: "rushStep", prefix: "rush", seed: COMBAT_SEED, traces: RUSH_TRACES },
      { model: COMBAT_MODEL, main: "f4_combat_mbt", step: "idleStep", prefix: "idle", seed: COMBAT_SEED, traces: 1 },
    ],
  },
]
if (process.argv.includes("--fresh")) jobs.push(mbtJob("artifacts/m4a-fresh-traces", freshSeed()))
for (const job of jobs) generate(job)
