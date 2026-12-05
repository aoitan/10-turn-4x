const R = new URL("../..", import.meta.url).pathname
const { isMirrorSymmetric } = await import(`${R}/src/core/map-graph.ts`)
const { getSimBoardPreset } = await import(`${R}/src/sim/experimental-boards.ts`)
console.log("情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）")
for (const id of ["grid4x5_hex", "grid5x5_hex", "grid6x6_hex", "grid7x7_hex", "grid10x10_hex"]) {
  const b = getSimBoardPreset(id), g = b.graph
  const c: Record<string, number> = {}
  for (const t of g.tileIds) { const k = g.getTerrain(t) === "Land" ? g.getLandFeature(t) : g.getTerrain(t); c[k] = (c[k] ?? 0) + 1 }
  // 首都間の最短距離（陸のみ）
  const dist = new Map([[b.capitals.A, 0]]); const q = [b.capitals.A]
  while (q.length) { const x = q.shift()!; for (const n of g.neighbors(x)) if (g.getTerrain(n) === "Land" && !dist.has(n)) { dist.set(n, dist.get(x)! + 1); q.push(n) } }
  console.log(id, "symmetric=", isMirrorSymmetric(b), JSON.stringify(c), "首都間距離=", dist.get(b.capitals.B), "陸の連結=", [...dist.keys()].length)
}
