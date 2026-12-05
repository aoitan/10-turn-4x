const R = new URL("../../src", import.meta.url).pathname
const { playSimMatch } = await import(`${R}/sim/policies.ts`)
const { applyAiCommand, createVariantConfig } = await import(`${R}/sim/actions.ts`)
const { createInitialState } = await import(`${R}/core/engine.ts`)
const { BALANCE_SWEEP_VARIANTS } = await import(`${R}/sim/sweep.ts`)
console.log("情報前提: 観測のみ（霧あり遵守・fogEnabled=true / observation_only_fog_on）。noisy-heuristic 同士")
const N = Number(process.argv[2] ?? 100)
const pick = (id: string) => BALANCE_SWEEP_VARIANTS.find((v: any) => v.id === id)
for (const id of ["baseline", "econ-tiles-12", "econ-tiles-16"]) {
  const v = pick(id)
  const cfg = createVariantConfig(v.configOverrides, v.fogEnabled, 1)
  let maxTilesAll = 0, both = 0, tilesHit12 = 0, tilesHit8 = 0, tre36 = 0, endTurnSum = 0
  const hist: Record<number, number> = {}
  let sig = ""
  for (let i = 0; i < N; i++) {
    const seed = 20261205 + i
    const r = playSimMatch({ boardId: "grid7x7_hex", variant: v, seed, policyA: "noisy-heuristic", policyB: "noisy-heuristic" })
    sig += `${r.winner}${r.victoryReason}${r.totalCommands};`
    let s = createInitialState("grid7x7_hex", createVariantConfig(v.configOverrides, v.fogEnabled, seed))
    let mt = 0, h8 = false, h12 = false, t36 = false
    for (const c of r.commands) {
      s = applyAiCommand(s, c).state
      for (const p of ["A", "B"]) {
        const n = s.connectedTiles[p].length
        mt = Math.max(mt, n)
        if (n >= 8) h8 = true
        if (n >= 12) h12 = true
        if (s.treasury[p] >= 36) t36 = true
        if (n >= 12 && s.treasury[p] >= 36) both++
      }
    }
    hist[mt] = (hist[mt] ?? 0) + 1
    maxTilesAll = Math.max(maxTilesAll, mt); if (h8) tilesHit8++; if (h12) tilesHit12++; if (t36) tre36++
    endTurnSum += r.turns
  }
  console.log(id, "cfg.tiles=", cfg.economicVictoryTiles, "cfg.treasury=", cfg.economicVictoryTreasury)
  console.log("  局ごとの最大接続マス分布", JSON.stringify(hist), "全体最大", maxTilesAll)
  console.log("  接続>=8到達局", tilesHit8, " 接続>=12到達局", tilesHit12, " 国庫>=36到達局", tre36, " 12マス&36同時(状態数)", both)
  console.log("  結果シグネチャhash", sig.length, [...sig].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7))
}
