// 条件（セル）のリストを worker スレッドで並列に回す。結果は入力と同じ順で返す。
// 並列数は環境変数 JOBS（既定: 論理コア数 − 2、最低 1）。JOBS=1 でも worker 1 本で動く。
// 重さの違う条件で最後に 1 本だけが働く時間を減らすため、各条件を CHUNK 局（既定 50）ずつの塊に分けて配り、局の順につなぎ直す。
import { availableParallelism } from "node:os"
import { Worker } from "node:worker_threads"
import type { CellSpec, GameRecord } from "./cell.ts"

export function defaultJobs(): number {
  const fromEnv = Number(process.env.JOBS)
  if (Number.isInteger(fromEnv) && fromEnv >= 1) return fromEnv
  return Math.max(1, availableParallelism() - 2)
}

export async function runCells(specs: readonly CellSpec[], jobs = defaultJobs()): Promise<GameRecord[][]> {
  const chunkSize = Number(process.env.CHUNK) >= 2 ? Number(process.env.CHUNK) : 50
  const tasks: { cell: number; spec: CellSpec }[] = []
  specs.forEach((spec, cell) => {
    const base = spec.start ?? 0
    for (let off = 0; off < spec.n; off += chunkSize) {
      tasks.push({ cell, spec: { ...spec, start: base + off, n: Math.min(chunkSize, spec.n - off) } })
    }
  })
  const parts: GameRecord[][] = new Array(tasks.length)
  let next = 0
  let done = 0
  const started = Date.now()
  const workerCount = Math.max(1, Math.min(jobs, tasks.length))
  await Promise.all(
    Array.from(
      { length: workerCount },
      () =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(new URL("./cell-worker.ts", import.meta.url))
          const feed = () => {
            if (next >= tasks.length) {
              void worker.terminate().then(() => resolve())
              return
            }
            const index = next++
            worker.postMessage({ index, spec: tasks[index].spec })
          }
          worker.on("message", ({ index, games }) => {
            parts[index] = games
            done++
            process.stderr.write(`\r  ${done}/${tasks.length} 塊（${specs.length} 条件・${workerCount} 並列、${((Date.now() - started) / 1000).toFixed(0)} 秒）`)
            feed()
          })
          worker.on("error", reject)
          feed()
        }),
    ),
  )
  process.stderr.write("\n")
  const results: GameRecord[][] = specs.map(() => [])
  tasks.forEach((task, index) => results[task.cell].push(...parts[index]))
  return results
}
