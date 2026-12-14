// M14-WP2 F9（formal/f9_extension_effects.qnt）の各インスタンスから Quint --mbt トレースを生成する。
// 固定シード（既定）と --fresh（時刻由来のシード）の2通り。出力は artifacts/m14-f9-traces/ と seed.json。
// 使い方: node scripts/generate-f9-traces.mjs [--fresh]
import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { FORMAL_ENV, QUINT, ROOT } from "./formal-checks.mjs"

const OUT_DIR = join(ROOT, "artifacts/m14-f9-traces")
const FILE = "formal/f9_extension_effects.qnt"
const fresh = process.argv.includes("--fresh")
const baseSeed = fresh ? Math.max(1, Math.floor(Date.now() % 1_000_000)) : 1

/** インスタンスごとの最大ステップ（終端に Idle が続くので、到達すべき深さ＋1 を目安にする）。 */
const INSTANCES = [
  { main: "f9_compose_combat", steps: 4 },
  { main: "f9_compose_keys", steps: 5 },
  { main: "f9_compose_cost", steps: 4 },
  { main: "f9_compose_threshold", steps: 4 },
  { main: "f9_compose_yield", steps: 4 },
  { main: "f9_compose_heal", steps: 4 },
  { main: "f9_compose_road", steps: 4 },
  { main: "f9_emblem", steps: 7 },
  { main: "f9_turnend", steps: 4, nTraces: 160 },
  { main: "f9_civ", steps: 1 },
  { main: "f9_fog", steps: 2 },
]
const SEEDS = fresh ? [baseSeed, baseSeed + 1] : [1, 7]
const N_TRACES = 8

rmSync(OUT_DIR, { recursive: true, force: true })
mkdirSync(OUT_DIR, { recursive: true })

const runs = []
for (const inst of INSTANCES) {
  const nTraces = inst.nTraces ?? N_TRACES
  for (const seed of SEEDS) {
    const prefix = join(OUT_DIR, `${inst.main}-s${seed}`)
    const proc = spawnSync(
      QUINT,
      [
        "run", FILE, `--main=${inst.main}`, "--mbt", `--seed=${seed}`, `--max-samples=${nTraces * 4}`, `--max-steps=${inst.steps}`,
        "--invariant=allInvariants", `--n-traces=${nTraces}`, `--out-itf=${prefix}-{seq}.itf.json`, "--verbosity=1",
      ],
      { cwd: ROOT, encoding: "utf8", env: FORMAL_ENV },
    )
    if (proc.status !== 0) {
      console.error(proc.stdout ?? "")
      console.error(proc.stderr ?? "")
      process.exit(proc.status ?? 1)
    }
    runs.push({ main: inst.main, seed, steps: inst.steps, traces: nTraces })
  }
}

const files = readdirSync(OUT_DIR).filter((f) => f.endsWith(".itf.json"))
writeFileSync(join(OUT_DIR, "seed.json"), `${JSON.stringify({ fresh, baseSeed, generatedAt: new Date().toISOString(), runs, files: files.length }, null, 2)}\n`)
console.log(`F9 MBT トレース生成完了（${fresh ? "fresh" : "pinned"}: baseSeed=${baseSeed}、${INSTANCES.length} インスタンス × ${SEEDS.length} シード、${files.length} 本）`)
