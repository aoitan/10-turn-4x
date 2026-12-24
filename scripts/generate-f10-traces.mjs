// M15 F10（formal/f10_objectives.qnt）の各マシンから Quint --mbt トレースを生成する。
// 使い方: node scripts/generate-f10-traces.mjs [--fresh]
import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { FORMAL_ENV, QUINT, ROOT } from "./formal-checks.mjs"

const OUT_DIR = join(ROOT, "artifacts/f10-traces")
const FILE = "formal/f10_objectives.qnt"
const fresh = process.argv.includes("--fresh")
const baseSeed = fresh ? Math.max(1, Math.floor(Date.now() % 1_000_000)) : 1

const INSTANCES = [
  { main: "f10_choice_machine", steps: 8, nTraces: 12 },
  { main: "f10_fog_machine", steps: 3, nTraces: 10 },
  { main: "f10_vp_tiebreak_machine", steps: 5, nTraces: 12 },
]
const SEEDS = fresh ? [baseSeed, baseSeed + 1] : [1, 7]

rmSync(OUT_DIR, { recursive: true, force: true })
mkdirSync(OUT_DIR, { recursive: true })

const runs = []
for (const inst of INSTANCES) {
  for (const seed of SEEDS) {
    const prefix = join(OUT_DIR, `${inst.main}-s${seed}`)
    const proc = spawnSync(
      QUINT,
      [
        "run", FILE, `--main=${inst.main}`, "--mbt", `--seed=${seed}`, `--max-samples=${inst.nTraces * 4}`, `--max-steps=${inst.steps}`,
        "--invariant=allInvariants", `--n-traces=${inst.nTraces}`, `--out-itf=${prefix}-{seq}.itf.json`, "--verbosity=1",
      ],
      { cwd: ROOT, encoding: "utf8", env: FORMAL_ENV },
    )
    if (proc.status !== 0) {
      console.error(proc.stdout ?? "")
      console.error(proc.stderr ?? "")
      process.exit(proc.status ?? 1)
    }
    runs.push({ main: inst.main, seed, steps: inst.steps, traces: inst.nTraces })
  }
}

const files = readdirSync(OUT_DIR).filter((f) => f.endsWith(".itf.json"))
writeFileSync(join(OUT_DIR, "seed.json"), `${JSON.stringify({ fresh, baseSeed, generatedAt: new Date().toISOString(), runs, files: files.length }, null, 2)}\n`)
console.log(`F10 MBT トレース生成完了（${fresh ? "fresh" : "pinned"}: baseSeed=${baseSeed}、${INSTANCES.length} インスタンス × ${SEEDS.length} シード、${files.length} 本）`)
