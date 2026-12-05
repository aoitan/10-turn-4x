// runCells が起動する worker。受け取った条件を runCell で回し、局の記録を返す。
import { parentPort } from "node:worker_threads"
import { runCell } from "./cell.ts"

parentPort!.on("message", ({ index, spec }) => {
  parentPort!.postMessage({ index, games: runCell(spec) })
})
