// M8a-2 F8（formal/f8_round_end_balance.qnt --main=f8_mbt）から --mbt トレースを生成する。
import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { FORMAL_ENV, QUINT, ROOT } from "./formal-checks.mjs"

const OUT_DIR = join(ROOT, "artifacts/m8a-traces")
const FILE = "formal/f8_round_end_balance.qnt"
const fresh = process.argv.includes("--fresh")
const baseSeed = fresh ? Math.max(1, Math.floor(Date.now() % 1_000_000)) : 1
const runs = fresh
  ? [
      { name: "f8-mbt-fresh-1", seed: baseSeed, samples: 12, steps: 45 },
      { name: "f8-mbt-fresh-2", seed: baseSeed + 1, samples: 12, steps: 45 },
      { name: "f8-mbt-fresh-3", seed: baseSeed + 2, samples: 12, steps: 45 },
    ]
  : [
      { name: "f8-mbt-1", seed: 1, samples: 12, steps: 45 },
      { name: "f8-mbt-2", seed: 7, samples: 12, steps: 45 },
      { name: "f8-mbt-3", seed: 13, samples: 12, steps: 45 },
      { name: "f8-mbt-4", seed: 29, samples: 12, steps: 45 },
    ]

rmSync(OUT_DIR, { recursive: true, force: true })
mkdirSync(OUT_DIR, { recursive: true })

for (const run of runs) {
  const prefix = join(OUT_DIR, run.name)
  const proc = spawnSync(
    QUINT,
    [
      "run",
      FILE,
      "--main=f8_mbt",
      "--mbt",
      `--seed=${run.seed}`,
      `--max-samples=${run.samples}`,
      `--max-steps=${run.steps}`,
      "--invariant=allInvariants",
      "--n-traces=10",
      `--out-itf=${prefix}-{seq}.itf.json`,
      "--verbosity=1",
    ],
    { cwd: ROOT, encoding: "utf8", env: FORMAL_ENV },
  )
  if (proc.status !== 0) {
    console.error(proc.stdout ?? "")
    console.error(proc.stderr ?? "")
    process.exit(proc.status ?? 1)
  }
}

writeFileSync(
  join(OUT_DIR, "seed.json"),
  `${JSON.stringify({ fresh, baseSeed, generatedAt: new Date().toISOString(), runs }, null, 2)}\n`,
)
console.log(`F8 MBT トレース生成完了（${fresh ? "fresh" : "pinned"}: baseSeed=${baseSeed}, ${runs.length} バッチ）`)
